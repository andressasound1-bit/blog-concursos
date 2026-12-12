// Escolhe uma notícia nova de concurso nas fontes e escreve um artigo original com IA.
// Uso: node scripts/generate.mjs          (publica 1 artigo)
//      node scripts/generate.mjs --dry    (só mostra qual notícia seria escolhida)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config, slugify, serializeFrontmatter, readPosts, brazilNowIso } from './lib.mjs';

const DRY = process.argv.includes('--dry');
const POSTS_DIR = path.join(ROOT, 'content', 'posts');
const STATE_FILE = path.join(ROOT, 'data', 'state.json');
const state = fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : { used: [], topics: {} };

// ---------- leitura dos feeds ----------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#'
    ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1))
    : ENT[e] ?? m);
const tag = (item, name) => { const m = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]).trim() : ''; };
const htmlToText = h => decode(h.replace(/<(script|style|figure)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|h\d|li|tr|div)>|<br\s*\/?>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]+>/g, ' '))
  .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

async function readFeed(src) {
  const r = await fetch(src.url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; BlogConcursosBot/1.0)' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const xml = await r.text();
  return xml.split(/<item[\s>]/).slice(1).map(it => ({
    title: tag(it, 'title'), link: tag(it, 'link'), date: new Date(tag(it, 'pubDate')),
    text: htmlToText(tag(it, 'content:encoded') || tag(it, 'description')), source: src.name,
  }));
}

// ---------- escolha da pauta ----------
const NEWS = /edital|inscri|vagas?\b|autoriza|banca|contratad|iminente|publicad|prorroga|resultado|gabarito|convoca|nomea|sal[aá]rio|retifica|suspens|homolog|previsto|solicita/i;
const NOT_NEWS = /aprovad[ao] |conhe[cç]a|dicas?\b|simulado|resumo|quest(ões|ao)|aula|mapa mental|como estudar|o que estudar|o que esperar|qual o melhor|cronograma de estudo|recursos? para|vale a pena|^\s*(sujeito|incorpora)/i;
const topicKey = title => slugify((title.match(/concurso\s+([^:;,!?|–-]+)/i) || [])[1] || title).split('-').slice(0, 4).join('-');

function score(it) {
  let s = 0;
  if (/edital (publicado|sai|saiu|aberto)|inscri[cç][oõ]es abertas/i.test(it.title)) s += 5;
  if (/autoriza|banca (definida|contratada)|iminente|contratad/i.test(it.title)) s += 3;
  if (/\d[\d.]* vagas|R\$ ?\d/i.test(it.title)) s += 2;
  s -= (Date.now() - it.date) / 3600e3 / 12; // perde 1 ponto a cada 12h
  return s;
}

async function pickCandidate() {
  const all = [];
  for (const src of config.sources) {
    try { all.push(...await readFeed(src)); } catch (e) { console.warn(`Fonte ${src.name} falhou: ${e.message}`); }
  }
  const recentTopics = Object.entries(state.topics).filter(([, d]) => Date.now() - new Date(d) < 4 * 86400e3).map(([k]) => k);
  return all
    .filter(it => it.title && it.link && !isNaN(it.date) && Date.now() - it.date < 3 * 86400e3)
    .filter(it => /concurso|processo seletivo|edital/i.test(it.title) && NEWS.test(it.title) && !NOT_NEWS.test(it.title))
    .filter(it => it.text.length > 600 && !state.used.includes(it.link) && !recentTopics.includes(topicKey(it.title)))
    .sort((a, b) => score(b) - score(a));
}

// ---------- IA ----------
const SYSTEM = `Você é editor-chefe de um portal brasileiro de notícias sobre concursos públicos. Escreve em português do Brasil, com clareza, para quem estuda para concursos.

REGRAS OBRIGATÓRIAS:
1. Use SOMENTE fatos presentes no texto-fonte. Nunca invente números, datas, salários, vagas, cargos, bancas ou links.
2. Se uma informação não estiver na fonte, escreva "não divulgado" ou simplesmente não mencione.
3. Escreva um texto 100% original: não copie frases da fonte. Não mencione nem faça propaganda da empresa que publicou a fonte, de seus cursos ou professores.
4. Ignore trechos promocionais, chamadas para cursos, cupons e assinaturas da fonte.
5. Tom jornalístico, frases curtas, sem exageros ou clickbait enganoso.

ESTRUTURA DO ARTIGO (campo "body", em Markdown, sem título H1):
- 1º parágrafo: responda logo o principal (qual concurso, o que aconteceu, vagas/salário se houver).
- "## Resumo do concurso": tabela Markdown de 2 colunas (Item | Detalhe) só com os dados conhecidos: órgão, banca, cargos, vagas, escolaridade, salário, inscrições, taxa, data da prova.
- 2 a 4 seções "##" com subtítulos descritivos que contenham a palavra-chave (ex.: cargos e salários, requisitos, inscrições, etapas, próximos passos).
- Feche com uma seção curta de próximos passos para o candidato.
- Entre 600 e 900 palavras. Use **negrito** em datas e números importantes. Listas quando ajudar.

SEO:
- "title": até 65 caracteres, começando com "Concurso <nome>", com o gancho principal (edital, vagas, salário, inscrições). Inclua o ano se for relevante.
- "description": 140 a 160 caracteres, atraente, com a palavra-chave.
- "keyword": a palavra-chave principal (ex.: "concurso sefaz ba").
- "slug": curto, só palavras-chave, sem acentos, separado por hífens.
- "tags": 2 a 4 itens: nome curto do órgão, sigla do estado (se houver), nome da banca (se houver).
- "category": escolha exatamente UMA destas categorias (a mais específica):
${config.categories.map(c => `  • ${c}: ${config.categoryGuide?.[c] || ''}`).join('\n')}
  Regras: guarda municipal → Policial; câmara municipal → Legislativo; prefeitura só com vagas de professor → Educação; prefeitura só com vagas de saúde → Saúde; prefeitura com várias áreas → Prefeituras.
- "faq": 3 ou 4 perguntas que candidatos pesquisam no Google, com respostas curtas baseadas apenas na fonte.

Responda APENAS com um objeto JSON: {"title","description","keyword","slug","category","tags","body","faq":[{"q","a"}]}`;

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const geminiHeaders = () => ({ 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY });

// Lista os modelos "flash" que a chave pode usar, do mais novo para o mais antigo
// (versões estáveis antes de preview; versão "lite" por último).
async function geminiModels() {
  const r = await fetch(`${GEMINI}/models?pageSize=200`, { headers: geminiHeaders() });
  if (!r.ok) return [];
  const ver = n => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  return ((await r.json()).models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, ''))
    .filter(n => /^gemini-[\d.]+-flash/.test(n) && !/image|tts|audio|live|thinking|exp/.test(n))
    .sort((a, b) => (/lite/.test(a) - /lite/.test(b)) || (/preview/.test(a) - /preview/.test(b)) || ver(b) - ver(a));
}

async function askGemini(user) {
  const preferred = process.env.AI_MODEL || config.ai.geminiModel;
  const models = [...new Set([preferred, ...(await geminiModels())].filter(Boolean))].slice(0, 6);
  const errors = [];
  for (const model of models) {
    const r = await fetch(`${GEMINI}/models/${model}:generateContent`, {
      method: 'POST', headers: geminiHeaders(), signal: AbortSignal.timeout(180000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
      }),
    });
    const text = await r.text();
    if (r.ok) {
      const parts = JSON.parse(text).candidates?.[0]?.content?.parts || [];
      const out = parts.filter(p => !p.thought).map(p => p.text || '').join('');
      if (out) { console.log(`IA usada: Gemini ${model}`); return out; }
    }
    errors.push(`${model} -> HTTP ${r.status}: ${text.slice(0, 300)}`);
    console.warn(`Gemini ${model} falhou (HTTP ${r.status}); tentando outro modelo.`);
  }
  throw new Error(`Nenhum modelo Gemini funcionou:\n${errors.join('\n')}`);
}

async function askAI(user) {
  if (process.env.GEMINI_API_KEY) return askGemini(user);
  if (!process.env.GITHUB_TOKEN) throw new Error('Defina GEMINI_API_KEY ou GITHUB_TOKEN.');
  const model = process.env.AI_MODEL || config.ai.githubModel;
  const attempts = [
    { url: 'https://models.github.ai/inference/chat/completions', model },
    { url: 'https://models.inference.ai.azure.com/chat/completions', model: model.replace(/^[^/]+\//, '') },
  ];
  const errors = [];
  for (const a of attempts) {
    try {
      const r = await fetch(a.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json', accept: 'application/json',
          authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'x-github-api-version': '2022-11-28',
        },
        body: JSON.stringify({
          model: a.model, temperature: 0.4,
          messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
        }),
        signal: AbortSignal.timeout(180000),
      });
      const text = await r.text();
      let j;
      try { j = JSON.parse(text); } catch { throw new Error(`resposta não é JSON (HTTP ${r.status}): ${text.slice(0, 300)}`); }
      if (!r.ok || !j.choices?.[0]?.message?.content) throw new Error(`HTTP ${r.status}: ${text.slice(0, 300)}`);
      return j.choices[0].message.content;
    } catch (e) {
      errors.push(`${a.url} -> ${e.message}`);
      console.warn(`IA falhou em ${a.url}: ${e.message}`);
    }
  }
  throw new Error(`GitHub Models falhou. Para usar o Gemini grátis, crie o segredo GEMINI_API_KEY.\n${errors.join('\n')}`);
}

function parseJson(s) {
  const m = s.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('A IA não devolveu JSON.');
  return JSON.parse(m[0]);
}

// ---------- principal ----------
const candidates = await pickCandidate();
if (!candidates.length) { console.log('Nenhuma notícia nova para publicar agora.'); process.exit(0); }
const it = candidates[0];
console.log(`Pauta escolhida: ${it.title}\n  ${it.link} (${it.source})`);
if (DRY) { console.log(`\nOutras ${candidates.length - 1} candidatas:\n` + candidates.slice(1, 8).map(c => `  - ${c.title}`).join('\n')); process.exit(0); }

const today = brazilNowIso();
const a = parseJson(await askAI(
  `Data de hoje: ${today.slice(0, 10)}.\n\nTÍTULO DA FONTE: ${it.title}\nDATA DA FONTE: ${it.date.toISOString()}\n\nTEXTO-FONTE:\n${it.text.slice(0, 12000)}`,
));
if (!a.title || !a.body || a.body.length < 1500) throw new Error('Artigo gerado incompleto; nada publicado.');

const existing = new Set(readPosts().map(p => p.slug));
let slug = slugify(a.slug || a.title);
if (existing.has(slug)) slug = `${slug}-${today.slice(0, 10)}`;
const category = config.categories.includes(a.category) ? a.category : 'Outros';
const data = {
  title: a.title.trim(), description: String(a.description || '').trim(), date: today, slug, category,
  tags: (a.tags || []).filter(Boolean).slice(0, 4), keyword: a.keyword || '',
  faq: (a.faq || []).filter(f => f.q && f.a).slice(0, 4), sourceName: it.source, sourceUrl: it.link,
};
fs.mkdirSync(POSTS_DIR, { recursive: true });
const file = path.join(POSTS_DIR, `${today.slice(0, 10)}-${slug}.md`);
fs.writeFileSync(file, serializeFrontmatter(data, a.body));

state.used = [it.link, ...state.used].slice(0, 1000);
state.topics[topicKey(it.title)] = today;
for (const [k, d] of Object.entries(state.topics)) if (Date.now() - new Date(d) > 30 * 86400e3) delete state.topics[k];
fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
console.log(`Artigo salvo: ${path.relative(ROOT, file)}`);
