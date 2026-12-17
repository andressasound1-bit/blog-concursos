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

async function readAll(sources) {
  const all = [];
  for (const src of sources || []) {
    try { all.push(...await readFeed(src)); } catch (e) { console.warn(`Fonte ${src.name} falhou: ${e.message}`); }
  }
  const seen = new Set();
  return all.filter(it => !seen.has(it.link) && seen.add(it.link));
}
const recentTopics = () => Object.entries(state.topics).filter(([, d]) => Date.now() - new Date(d) < 4 * 86400e3).map(([k]) => k);
const fresh = it => it.title && it.link && !isNaN(it.date) && Date.now() - it.date < 3 * 86400e3 && !state.used.includes(it.link) && !recentTopics().includes(topicKey(it.title));

async function pickConcurso() {
  return (await readAll(config.sources))
    .filter(fresh)
    .filter(it => /concurso|processo seletivo|edital/i.test(it.title) && NEWS.test(it.title) && !NOT_NEWS.test(it.title))
    .filter(it => it.text.length > 600)
    .sort((a, b) => score(b) - score(a));
}

// Pauta reserva: política que afeta o funcionalismo público.
const SERVICE = /servidor(es)? p[uú]blic|servidores|funcionalismo|reforma administrativa|supersal[aá]rio|teto (remunerat|constitucional|salarial)|concursos? p[uú]blic|plano de carreira|estabilidade|greve d|RPPS|previd[eê]ncia d[oe]s? servidor|piso (salarial|nacional)|magist[eé]rio|policiais|Minist[eé]rio da Gest[aã]o|cargos? (efetivo|comissionad)/i;
async function pickPolitica() {
  const count = (s, re) => (s.match(re) || []).length;
  return (await readAll(config.politicsSources))
    .filter(fresh)
    .filter(it => it.text.length > 800 && (SERVICE.test(it.title) || count(it.text, /servidor(es)?|funcionalismo/gi) >= 2))
    .map(it => ({ ...it, kind: "politica" }))
    .sort((a, b) => (SERVICE.test(b.title) - SERVICE.test(a.title)) || (b.date - a.date));
}

// ---------- IA ----------
const SYSTEM_CONCURSO = `Você é editor-chefe de um portal brasileiro de notícias sobre concursos públicos. Escreve em português do Brasil, com clareza, para quem estuda para concursos.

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
- "esfera": "Federal" (União, órgãos federais, Forças Armadas, bancos federais), "Estadual" (estados e Distrito Federal, incluindo PM, Polícia Civil, TJ, TCE, MP estadual, Assembleia) ou "Municipal" (prefeituras, câmaras municipais, guardas municipais, autarquias municipais).
- "category": escolha exatamente UMA destas categorias (a mais específica):
${config.categories.map(c => `  • ${c}: ${config.categoryGuide?.[c] || ''}`).join('\n')}
  Regras: guarda municipal → Policial; câmara municipal → Legislativo; prefeitura só com vagas de professor → Educação; prefeitura só com vagas de saúde → Saúde; prefeitura com várias áreas → Prefeituras.
- "faq": 3 ou 4 perguntas que candidatos pesquisam no Google, com respostas curtas baseadas apenas na fonte.

Responda APENAS com um objeto JSON: {"title","description","keyword","slug","category","esfera","tags","body","faq":[{"q","a"}]}`;

const SYSTEM_POLITICA = `Você é editor de um portal brasileiro de notícias sobre concursos e serviço público. Escreve em português do Brasil para concurseiros e servidores públicos.

Sua tarefa: transformar uma notícia de política em uma matéria sobre o que ela significa para SERVIDORES PÚBLICOS e para quem quer entrar no serviço público.

REGRAS OBRIGATÓRIAS:
1. Use SOMENTE fatos presentes no texto-fonte. Nunca invente números, datas, valores, nomes, votações ou declarações.
2. Seja NEUTRO e APARTIDÁRIO: não opine, não elogie nem critique políticos, partidos ou governos. Atribua toda declaração a quem a fez ("segundo o ministro...", "de acordo com o texto aprovado...").
3. Se a fonte não disser como o tema afeta servidores ou concursos, NÃO invente efeitos: diga apenas o que foi informado.
4. Texto 100% original, sem copiar frases da fonte.
5. Tom jornalístico, frases curtas, sem sensacionalismo.

ESTRUTURA DO ARTIGO (campo "body", em Markdown, sem título H1):
- 1º parágrafo: o que aconteceu e por que importa para servidores/concurseiros.
- "## Entenda": contexto, só com dados da fonte.
- "## O que muda para os servidores" (ou "para os concursos", conforme o caso).
- "## Próximos passos": tramitação, prazos ou o que ainda precisa acontecer, se a fonte informar.
- Entre 500 e 800 palavras. **Negrito** em números e datas importantes.

SEO:
- "title": até 65 caracteres, claro e informativo, com o tema principal (ex.: "Reforma administrativa: o que muda para servidores").
- "description": 140 a 160 caracteres.
- "keyword": palavra-chave principal (ex.: "reajuste servidores federais").
- "slug": curto, sem acentos, separado por hífens.
- "tags": 2 a 4 itens (ex.: "Servidores federais", "Câmara dos Deputados", "Reforma administrativa").
- "esfera": "Federal", "Estadual" ou "Municipal", conforme os servidores afetados; "" se não se aplicar.
- "category": "Serviço Público".
- "faq": 3 perguntas que servidores e concurseiros pesquisam, com respostas curtas baseadas apenas na fonte.

Responda APENAS com um objeto JSON: {"title","description","keyword","slug","category","esfera","tags","body","faq":[{"q","a"}]}`;
let SYSTEM = SYSTEM_CONCURSO;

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
  // O Gemini às vezes fica sobrecarregado (erro 503) ou lento: tenta todos os modelos,
  // espera e repete até 3 vezes antes de desistir.
  const models = [...new Set([preferred, ...(await geminiModels())].filter(Boolean))].slice(0, 8);
  const errors = [];
  const sem = new Set();
  const limite = Date.now() + 25 * 60e3; // no máximo 25 minutos tentando
  for (let rodada = 1; rodada <= 3; rodada++) {
    if (rodada > 1) { console.warn(`Gemini ocupado; nova tentativa em ${rodada * 45}s.`); await new Promise(ok => setTimeout(ok, rodada * 45000)); }
    for (const model of models) {
      if (sem.has(model)) continue;
      if (Date.now() > limite) break;
      try {
        const r = await fetch(`${GEMINI}/models/${model}:generateContent`, {
          method: 'POST', headers: geminiHeaders(), signal: AbortSignal.timeout(150000),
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
        if (r.status === 404 || r.status === 400) sem.add(model);
        errors.push(`${model} -> HTTP ${r.status}: ${text.slice(0, 200)}`);
        console.warn(`Gemini ${model} falhou (HTTP ${r.status}); tentando outro modelo.`);
      } catch (e) {
        errors.push(`${model} -> ${e.name}: ${e.message}`);
        console.warn(`Gemini ${model} não respondeu (${e.name}); tentando outro modelo.`);
      }
    }
  }
  throw new Error(`Nenhum modelo Gemini funcionou:\n${errors.slice(-8).join('\n')}`);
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
let candidates = process.argv.includes("--politica") ? [] : await pickConcurso();
if (!candidates.length) {
  console.log("Nenhuma notícia nova de concurso; buscando notícia de política sobre o serviço público.");
  candidates = await pickPolitica();
  SYSTEM = SYSTEM_POLITICA;
}
if (!candidates.length) { console.log("Nenhuma notícia nova para publicar agora."); process.exit(0); }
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
const category = it.kind === 'politica' ? 'Serviço Público' : config.categories.includes(a.category) ? a.category : 'Outros';
const esfera = (config.esferas || {})[a.esfera] ? a.esfera : '';
const data = {
  title: a.title.trim(), description: String(a.description || '').trim(), date: today, slug, category, esfera,
  tags: (a.tags || []).filter(Boolean).slice(0, 4), keyword: a.keyword || '',
  faq: (a.faq || []).filter(f => f.q && f.a).slice(0, 4), sourceName: it.source, sourceUrl: it.link,
};
fs.mkdirSync(POSTS_DIR, { recursive: true });
const file = path.join(POSTS_DIR, `${today.slice(0, 10)}-${slug.slice(0, 50).replace(/-+$/, '')}.md`);
fs.writeFileSync(file, serializeFrontmatter(data, a.body));

state.used = [it.link, ...state.used].slice(0, 1000);
state.topics[topicKey(it.title)] = today;
for (const [k, d] of Object.entries(state.topics)) if (Date.now() - new Date(d) > 30 * 86400e3) delete state.topics[k];
fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
console.log(`Artigo salvo: ${path.relative(ROOT, file)}`);
