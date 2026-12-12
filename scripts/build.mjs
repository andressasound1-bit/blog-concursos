// Gera o site estático em dist/ a partir de content/.
// PREVIEW_ADS=1 node scripts/build.mjs  -> mostra caixas no lugar dos anúncios (só para testar o visual)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config, esc, slugify, markdown, readPosts, parseFrontmatter } from './lib.mjs';

const DIST = path.join(ROOT, 'dist');
const site = new URL(config.siteUrl.replace(/\/?$/, '/'));
const BASE = site.pathname.replace(/\/$/, '');          // ex.: /blog-concursos
const url = p => `${BASE}${p}`;                          // link interno
const abs = p => `${site.origin}${BASE}${p}`;            // URL completa (SEO)
const PREVIEW_ADS = process.env.PREVIEW_ADS === '1';

const posts = readPosts();
const postUrl = p => `/${p.slug}/`;
const capa = p => fs.existsSync(path.join(ROOT, 'content', 'capas', `${p.slug}.png`)) ? `/capas/${p.slug}.png` : null;
const catUrl = c => `/categoria/${slugify(c)}/`;
const tagUrl = t => `/tag/${slugify(t)}/`;
const catOf = p => config.categories.includes(p.category) ? p.category : 'Outros';
const activeCats = config.categories.filter(c => posts.some(p => catOf(p) === c));
const CAT_COLORS = {
  Prefeituras: "#7a4fd1", Federal: "#0b5cad", Estadual: "#0f7b6c", Policial: "#1f2a44", Militar: "#4b5d23",
  Tribunais: "#8a5a00", "Ministério Público": "#7c2d5b", Fiscal: "#0e7490", Legislativo: "#2f4ea1", Controle: "#5b4636",
  "Bancos e Estatais": "#0a7f3f", "Saúde": "#c23b3b", "Educação": "#d1640f", "Conselhos Profissionais": "#6d28d9",
  "Cartórios": "#475569", Outros: "#5d6878",
};
const catColor = c => CAT_COLORS[c] || "#0b5cad";
const ESFERAS = Object.keys(config.esferas || {});
const esferaName = e => `Concursos ${config.esferas[e]}`;
const esferaUrl = e => `/concursos-${slugify(config.esferas[e])}/`;
const esferaOf = p => (config.esferas || {})[p.esfera] ? p.esfera : null;
const catHeading = c => c === "Serviço Público" ? "Notícias do serviço público" : `Concursos: ${c}`;
const PAGE_ORDER = ["sobre", "politica-editorial", "contato", "politica-de-privacidade", "termos-de-uso"];
const PAGES = fs.readdirSync(path.join(ROOT, "content", "pages")).filter(f => f.endsWith(".md")).map(f => {
  const { data } = parseFrontmatter(fs.readFileSync(path.join(ROOT, "content", "pages", f), "utf8"));
  return { slug: f.replace(/\.md$/, ""), menu: data.menu || data.title };
}).sort((a, b) => (PAGE_ORDER.indexOf(a.slug) + 1 || 99) - (PAGE_ORDER.indexOf(b.slug) + 1 || 99));

const tz = { timeZone: 'America/Sao_Paulo' };
const fmtDate = d => new Intl.DateTimeFormat('pt-BR', { ...tz, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(d)).replace(',', ' às');
const fmtShort = d => new Intl.DateTimeFormat('pt-BR', { ...tz, day: '2-digit', month: 'short' }).format(new Date(d)).replace('.', '');
const today = new Intl.DateTimeFormat('pt-BR', { ...tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
const readingTime = md => Math.max(1, Math.round(md.split(/\s+/).length / 200));
const wordmark = (() => { const w = esc(config.siteName).split(' '); return w.length > 1 ? `${w.slice(0, -1).join(' ')} <em>${w.at(-1)}</em>` : w[0]; })();
const initials = config.siteName.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();

function write(rel, content) {
  const file = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// ---------- anúncios ----------
// Cada posição tem espaço reservado (min-height) para não "pular" a página (bom para Core Web Vitals e SEO).
function ad(pos) {
  const slot = config.adSlots?.[pos];
  if (PREVIEW_ADS) return `<div class="ad ad-${pos}"><span class="ad-label">Publicidade</span><div class="ad-fake">Anúncio · ${pos}</div></div>`;
  if (!config.adsenseClient || !slot) return '';
  return `<div class="ad ad-${pos}"><span class="ad-label">Publicidade</span><ins class="adsbygoogle" style="display:block" data-ad-client="${esc(config.adsenseClient)}" data-ad-slot="${esc(slot)}" data-ad-format="${pos === 'lateral' ? 'vertical' : 'auto'}" data-full-width-responsive="true"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({});</script></div>`;
}

const publisher = {
  '@type': 'Organization', name: config.siteName, url: abs('/'),
  logo: { '@type': 'ImageObject', url: abs('/logo.png'), width: 512, height: 512 },
};

function sidebar(exclude) {
  const latest = posts.filter(p => p !== exclude).slice(0, 6);
  return `<aside class="sidebar">
${latest.length ? `<section class="box"><h2 class="box-title">Últimas notícias</h2><ol class="latest">${latest.map(p => `<li><a href="${url(postUrl(p))}">${esc(p.title)}</a><time datetime="${p.date}">${fmtShort(p.date)}</time></li>`).join('')}</ol></section>` : ''}
${activeCats.length ? `<section class="box"><h2 class="box-title">Categorias</h2><div class="chips">${activeCats.map(c => `<a class="chip" style="--c:${catColor(c)}" href="${url(catUrl(c))}">${esc(c)} <b>${posts.filter(p => catOf(p) === c).length}</b></a>`).join('')}</div></section>` : ''}
<div class="sticky">${ad('lateral')}</div>
</aside>`;
}

function layout({ title, description, canonical, body, jsonld = [], ogType = 'website', robots = 'index,follow,max-image-preview:large', extraHead = '', current = '', ogImage = null }) {
  const img = ogImage ? { src: ogImage, w: 1200, h: 675 } : { src: '/og-image.png', w: 1200, h: 630 };
  const fullTitle = title === config.siteName ? `${title}: notícias de concursos públicos` : `${title} | ${config.siteName}`;
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${robots}">
<meta name="theme-color" content="#0a2a5c">
${config.googleVerification ? `<meta name="google-site-verification" content="${esc(config.googleVerification)}">\n` : ''}
<link rel="canonical" href="${abs(canonical)}">
<meta property="og:locale" content="pt_BR">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${esc(config.siteName)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${abs(canonical)}">
<meta property="og:image" content="${abs(img.src)}">
<meta property="og:image:width" content="${img.w}">
<meta property="og:image:height" content="${img.h}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${url('/favicon.svg')}" type="image/svg+xml">
<link rel="apple-touch-icon" href="${url('/logo.png')}">
<link rel="alternate" type="application/rss+xml" title="${esc(config.siteName)}" href="${url('/rss.xml')}">
<link rel="stylesheet" href="${url('/style.css')}">
${config.adsenseClient ? `<link rel="preconnect" href="https://pagead2.googlesyndication.com" crossorigin>\n<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(config.adsenseClient)}" crossorigin="anonymous"></script>\n` : ''}${extraHead}${jsonld.map(j => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...j })}</script>`).join('\n')}
</head>
<body>
<div class="topbar"><div class="wrap"><span>${esc(today)}</span><span class="topbar-tag">Atualizado 5 vezes ao dia</span></div></div>
<header class="site-header"><div class="wrap header-row">
<a class="logo" href="${url('/')}"><img class="logo-mark" src="${url('/logo.svg')}" width="42" height="42" alt=""><span><strong>${wordmark}</strong><small>Concursos públicos</small></span></a>
</div>
<nav class="catnav" aria-label="Categorias"><div class="wrap"><a href="${url('/')}"${current === 'home' ? ' aria-current="page"' : ''}>Início</a>${ESFERAS.map(e => `<a href="${url(esferaUrl(e))}"${current === e ? ' aria-current="page"' : ''}>${esc(esferaName(e))}</a>`).join('')}<span class="nav-sep"></span>${activeCats.map(c => `<a href="${url(catUrl(c))}"${current === c ? ' aria-current="page"' : ''}>${esc(c)}</a>`).join('')}</div></nav>
</header>
${ad('topo')}
<main class="wrap">${body}</main>
<footer class="site-footer"><div class="wrap footer-grid">
<div><a class="logo logo-light" href="${url('/')}"><img class="logo-mark" src="${url('/logo.svg')}" width="42" height="42" alt=""><span><strong>${wordmark}</strong><small>Concursos públicos</small></span></a>
<p>${esc(config.tagline)}.</p></div>
<div><h2>Institucional</h2>${PAGES.map(p => `<a href="${url(`/${p.slug}/`)}">${esc(p.menu)}</a>`).join('')}<a href="${url('/rss.xml')}">RSS</a></div>
<div><h2>Categorias</h2>${activeCats.slice(0, 8).map(c => `<a href="${url(catUrl(c))}">${esc(c)}</a>`).join('')}</div>
</div>
<div class="wrap footer-bottom"><p>${esc(config.siteName)} não é um site oficial e não tem ligação com órgãos públicos ou bancas. Confira sempre as informações no edital oficial.</p><p>© ${new Date().getFullYear()} ${esc(config.siteName)}</p></div>
</footer>
<div class="cookie" id="cookie" hidden><p>Usamos cookies para exibir anúncios e entender a audiência do site. Saiba mais na <a href="${url("/politica-de-privacidade/")}">Política de Privacidade</a>.</p><button type="button" onclick="localStorage.setItem('cookies-ok','1');this.parentNode.hidden=true">Entendi</button></div>
<script>if(!localStorage.getItem('cookies-ok'))document.getElementById('cookie').hidden=false</script>
</body>
</html>`;
}

const catBadge = c => `<a class="badge" style="--c:${catColor(c)}" href="${url(catUrl(c))}">${esc(c)}</a>`;

function card(p) {
  const c = catOf(p);
  const im = capa(p);
  return `<article class="card" style="--c:${catColor(c)}">
${im ? `<a class="card-img" href="${url(postUrl(p))}" tabindex="-1" aria-hidden="true"><img src="${url(im)}" width="1200" height="675" alt="" loading="lazy" decoding="async"></a>` : ''}${catBadge(c)}
<h3><a href="${url(postUrl(p))}">${esc(p.title)}</a></h3>
<p>${esc(p.description)}</p>
<time datetime="${p.date}">${fmtDate(p.date)}</time>
</article>`;
}

function hero(p) {
  const c = catOf(p);
  const im = capa(p);
  return `<article class="hero${im ? ' hero-img' : ''}" style="--c:${catColor(c)}">
${im ? `<a class="hero-capa" href="${url(postUrl(p))}" tabindex="-1" aria-hidden="true"><img src="${url(im)}" width="1200" height="675" alt="" fetchpriority="high"></a>` : ''}<div class="hero-body">
<span class="kicker">Destaque</span>${catBadge(c)}
<h2><a href="${url(postUrl(p))}">${esc(p.title)}</a></h2>
<p>${esc(p.description)}</p>
<time datetime="${p.date}">${fmtDate(p.date)}</time>
</div>
</article>`;
}

function cardList(items) {
  const out = [];
  items.forEach((p, i) => { out.push(card(p)); if (i === 5 && items.length > 8) out.push(`<div class="grid-ad">${ad('lista')}</div>`); });
  return `<div class="grid">${out.join('\n')}</div>`;
}

function listPage({ heading, intro = '', items, basePath, title, description, robots, crumbs, current, isHome = false }) {
  const per = config.postsPerPage;
  const pages = Math.max(1, Math.ceil(items.length / per));
  for (let n = 1; n <= pages; n++) {
    let slice = items.slice((n - 1) * per, n * per);
    const canonical = n === 1 ? basePath : `${basePath}pagina/${n}/`;
    const pager = pages > 1 ? `<nav class="pager">${n > 1 ? `<a href="${url(n === 2 ? basePath : `${basePath}pagina/${n - 1}/`)}">← Mais recentes</a>` : '<span></span>'}<span>Página ${n} de ${pages}</span>${n < pages ? `<a href="${url(`${basePath}pagina/${n + 1}/`)}">Mais antigas →</a>` : '<span></span>'}</nav>` : '';
    let top = '';
    if (isHome && n === 1 && slice.length) { top = hero(slice[0]); slice = slice.slice(1); }
    const main = `${crumbs ? breadcrumbHtml(crumbs) : ''}
<div class="page-head"><h1>${esc(heading)}${n > 1 ? ` <span class="muted">– página ${n}</span>` : ''}</h1>${n === 1 && intro ? `<p>${esc(intro)}</p>` : ''}</div>
${top}
${items.length ? (slice.length ? `<h2 class="section-title">Últimas notícias</h2>${cardList(slice)}` : '') : '<div class="empty"><p><strong>As primeiras notícias chegam em breve.</strong></p><p>Novos artigos são publicados todos os dias às 7h, 10h, 13h, 16h e 19h.</p></div>'}
${pager}`;
    const body = `<div class="layout"><div class="main-col">${main}</div>${sidebar()}</div>`;
    const jsonld = crumbs ? [breadcrumbLd(crumbs)] : [];
    if (isHome && n === 1) jsonld.push({ '@type': 'WebSite', name: config.siteName, url: abs('/'), inLanguage: 'pt-BR', publisher }, publisher);
    write(path.join(canonical, 'index.html'), layout({
      title: n > 1 ? `${title} – página ${n}` : title, description, canonical, body, jsonld, robots, current,
    }));
  }
}

function breadcrumbHtml(crumbs) {
  return `<nav class="crumbs" aria-label="Navegação">${crumbs.map((c, i) => i < crumbs.length - 1 ? `<a href="${url(c.path)}">${esc(c.name)}</a>` : `<span>${esc(c.name)}</span>`).join('<span class="sep">›</span>')}</nav>`;
}
function breadcrumbLd(crumbs) {
  return { '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: abs(c.path) })) };
}

function related(p) {
  const tags = new Set((p.tags || []).map(slugify));
  const scored = posts.filter(o => o !== p)
    .map(o => ({ o, s: (o.tags || []).filter(t => tags.has(slugify(t))).length * 2 + (catOf(o) === catOf(p) ? 1 : 0) }))
    .sort((a, b) => b.s - a.s || new Date(b.o.date) - new Date(a.o.date));
  return scored.slice(0, 4).map(x => x.o);
}

// Insere anúncios dentro do texto: depois do 2º parágrafo e antes da seção do meio.
function withInContentAds(html) {
  let count = 0;
  html = html.replace(/<\/p>/g, m => (++count === 2 ? `</p>\n${ad('artigo1')}` : m));
  const h2s = [...html.matchAll(/<h2 /g)];
  if (h2s.length >= 3) {
    const at = h2s[Math.ceil(h2s.length / 2)].index;
    html = html.slice(0, at) + ad('artigo2') + '\n' + html.slice(at);
  }
  return html;
}

function postPage(p) {
  const cat = catOf(p);
  const crumbs = [{ name: 'Início', path: '/' }, { name: cat, path: catUrl(cat) }, { name: p.title, path: postUrl(p) }];
  let html = markdown(p.body, BASE);
  const toc = [...html.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)];
  const tocHtml = toc.length >= 3 ? `<nav class="toc" aria-label="Neste artigo"><strong>Neste artigo</strong><ol>${toc.map(m => `<li><a href="#${m[1]}">${m[2]}</a></li>`).join('')}</ol></nav>` : '';
  html = html.replace('</p>', `</p>\n${tocHtml}`);
  html = withInContentAds(html);
  const faq = Array.isArray(p.faq) ? p.faq.filter(f => f.q && f.a) : [];
  const rel = related(p);
  const aff = config.affiliate?.url ? `<aside class="cta"><div><strong>Vai prestar este concurso?</strong><p>${esc(config.affiliate.text)}</p></div><a class="btn" href="${esc(config.affiliate.url)}" target="_blank" rel="sponsored noopener">${esc(config.affiliate.button)} →</a></aside>` : '';
  const shareUrl = encodeURIComponent(abs(postUrl(p)));
  const shareTxt = encodeURIComponent(p.title);
  const share = `<div class="share"><span>Compartilhe:</span><a class="s-wa" href="https://api.whatsapp.com/send?text=${shareTxt}%20${shareUrl}" target="_blank" rel="noopener">WhatsApp</a><a class="s-tg" href="https://t.me/share/url?url=${shareUrl}&text=${shareTxt}" target="_blank" rel="noopener">Telegram</a><a class="s-fb" href="https://www.facebook.com/sharer/sharer.php?u=${shareUrl}" target="_blank" rel="noopener">Facebook</a></div>`;
  const article = `${breadcrumbHtml(crumbs)}
<article class="post" style="--c:${catColor(cat)}">
<header class="post-head">
${catBadge(cat)}${esferaOf(p) ? ` <a class="badge badge-esfera" href="${url(esferaUrl(p.esfera))}">${esc(esferaName(p.esfera))}</a>` : ''}
<h1>${esc(p.title)}</h1>
<p class="lead">${esc(p.description)}</p>
<p class="meta"><span>Por <strong>Redação ${esc(config.siteName)}</strong></span><span>Publicado em <time datetime="${p.date}">${fmtDate(p.date)}</time></span>${p.updated ? `<span>Atualizado em <time datetime="${p.updated}">${fmtDate(p.updated)}</time></span>` : ''}<span>${readingTime(p.body)} min de leitura</span></p>
${share}
</header>
${capa(p) ? `<img class="capa" src="${url(capa(p))}" width="1200" height="675" alt="${esc(p.title)}" fetchpriority="high">` : ''}
<div class="content">
${html}
</div>
${aff}
${faq.length ? `<section class="faq"><h2 id="perguntas-frequentes">Perguntas frequentes</h2>${faq.map((f, i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</section>` : ''}
<div class="notice"><strong>Atenção:</strong> as informações podem mudar (retificações, prorrogações e suspensões). Confira sempre o edital oficial antes de se inscrever.</div>
<p class="source">Fonte consultada: ${p.sourceUrl ? `<a href="${esc(p.sourceUrl)}" target="_blank" rel="nofollow noopener">${esc(p.sourceName || 'link')}</a>` : esc(p.sourceName || '')}</p>
${(p.tags || []).length ? `<p class="tags">${p.tags.map(t => `<a href="${url(tagUrl(t))}">#${esc(t)}</a>`).join('')}</p>` : ''}
${share}
</article>
${ad('fimArtigo')}
${rel.length ? `<section class="related"><h2 class="section-title">Leia também</h2><div class="grid">${rel.map(card).join('')}</div></section>` : ''}`;
  const jsonld = [{
    '@type': 'NewsArticle',
    headline: p.title.slice(0, 110), description: p.description,
    datePublished: p.date, dateModified: p.updated || p.date,
    mainEntityOfPage: abs(postUrl(p)), url: abs(postUrl(p)), inLanguage: 'pt-BR',
    image: [abs(capa(p) || '/og-image.png')], articleSection: cat, keywords: [p.keyword, ...(p.tags || [])].filter(Boolean).join(', '),
    author: { '@type': 'Organization', name: `Redação ${config.siteName}`, url: abs('/sobre/') }, publisher,
  }, breadcrumbLd(crumbs)];
  if (faq.length) jsonld.push({ '@type': 'FAQPage', mainEntity: faq.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });
  write(path.join(p.slug, 'index.html'), layout({
    title: p.title, description: p.description, canonical: postUrl(p), jsonld, ogType: 'article', current: cat, ogImage: capa(p),
    body: `<div class="layout"><div class="main-col">${article}</div>${sidebar(p)}</div>`,
    extraHead: `<meta property="article:published_time" content="${p.date}">\n<meta property="article:modified_time" content="${p.updated || p.date}">\n<meta property="article:section" content="${esc(cat)}">\n`,
  }));
}

function staticPages() {
  const dir = path.join(ROOT, 'content', 'pages');
  const fill = s => String(s).replaceAll('{{siteName}}', config.siteName).replaceAll('{{contactEmail}}', config.contactEmail).replaceAll('{{responsavel}}', config.owner || `a equipe do ${config.siteName}`).replaceAll('{{siteUrl}}', abs('/'));
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.md'))) {
    const { data, body } = parseFrontmatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    const slug = f.replace(/\.md$/, '');
    write(path.join(slug, 'index.html'), layout({
      title: fill(data.title), description: fill(data.description || data.title), canonical: `/${slug}/`,
      body: `<div class="layout"><div class="main-col"><article class="post"><header class="post-head"><h1>${esc(fill(data.title))}</h1></header><div class="content">${markdown(fill(body), BASE)}</div></article></div>${sidebar()}</div>`,
    }));
  }
}

function xmlEsc(s) { return esc(s).replace(/'/g, '&apos;'); }

function feeds(tagIndex) {
  const urls = [
    { loc: '/', lastmod: posts[0]?.date },
    ...activeCats.map(c => ({ loc: catUrl(c), lastmod: posts.find(p => catOf(p) === c).date })),
    ...ESFERAS.filter(e => posts.some(p => esferaOf(p) === e)).map(e => ({ loc: esferaUrl(e), lastmod: posts.find(p => esferaOf(p) === e).date })),
    ...[...tagIndex.values()].filter(t => t.posts.length >= 3).map(t => ({ loc: tagUrl(t.name), lastmod: t.posts[0].date })),
    ...posts.map(p => ({ loc: postUrl(p), lastmod: p.updated || p.date })),
    ...PAGES.map(p => ({ loc: `/${p.slug}/` })),
  ];
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `<url><loc>${abs(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>`);

  const recent = posts.filter(p => Date.now() - new Date(p.date) < 2 * 86400e3);
  write('news-sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${recent.map(p => `<url><loc>${abs(postUrl(p))}</loc><news:news><news:publication><news:name>${xmlEsc(config.siteName)}</news:name><news:language>pt</news:language></news:publication><news:publication_date>${p.date}</news:publication_date><news:title>${xmlEsc(p.title)}</news:title></news:news></url>`).join('\n')}
</urlset>`);

  write('rss.xml', `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${xmlEsc(config.siteName)}</title>
<link>${abs('/')}</link>
<description>${xmlEsc(config.tagline)}</description>
<language>pt-BR</language>
<atom:link href="${abs('/rss.xml')}" rel="self" type="application/rss+xml"/>
${posts.slice(0, 30).map(p => `<item><title>${xmlEsc(p.title)}</title><link>${abs(postUrl(p))}</link><guid>${abs(postUrl(p))}</guid><pubDate>${new Date(p.date).toUTCString()}</pubDate><category>${xmlEsc(catOf(p))}</category><description>${xmlEsc(p.description)}</description></item>`).join('\n')}
</channel>
</rss>`);

  write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${abs('/sitemap.xml')}\nSitemap: ${abs('/news-sitemap.xml')}\n`);
  // ads.txt: exigido pelo AdSense. Só funciona na raiz de um domínio próprio.
  if (config.adsenseClient) write('ads.txt', `google.com, ${config.adsenseClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
  // CNAME: domínio próprio no GitHub Pages
  if (!site.hostname.endsWith('github.io') && !site.hostname.endsWith('pages.dev')) write('CNAME', site.hostname + '\n');
}

// ---------- build ----------
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'assets'))) fs.copyFileSync(path.join(ROOT, 'assets', f), path.join(DIST, f));
const CAPAS = path.join(ROOT, 'content', 'capas');
if (fs.existsSync(CAPAS)) { fs.mkdirSync(path.join(DIST, 'capas'), { recursive: true }); for (const f of fs.readdirSync(CAPAS)) fs.copyFileSync(path.join(CAPAS, f), path.join(DIST, 'capas', f)); }

listPage({
  heading: 'Notícias de concursos públicos', intro: `${config.tagline}.`, items: posts, basePath: '/', isHome: true, current: 'home',
  title: config.siteName, description: `${config.tagline}. Atualizado todos os dias.`,
});

for (const e of ESFERAS) {
  const items = posts.filter(p => esferaOf(p) === e);
  listPage({
    heading: esferaName(e), intro: `Editais, inscrições, vagas e salários de concursos ${config.esferas[e].toLowerCase()}: todas as áreas em um só lugar.`,
    items, basePath: esferaUrl(e), current: e,
    title: `${esferaName(e)}: editais e inscrições abertas`,
    description: `Notícias de ${esferaName(e).toLowerCase()}: editais publicados, inscrições abertas, vagas, salários e bancas.`,
    robots: items.length ? undefined : "noindex,follow",
    crumbs: [{ name: "Início", path: "/" }, { name: esferaName(e), path: esferaUrl(e) }],
  });
}

for (const c of activeCats) {
  listPage({
    heading: catHeading(c), intro: `Editais, inscrições, vagas e salários de concursos ${config.categoryGuide?.[c] ? `de ${config.categoryGuide[c]}` : `na categoria ${c}`}.`,
    items: posts.filter(p => catOf(p) === c), basePath: catUrl(c), title: `Concursos ${c}: editais e inscrições abertas`, current: c,
    description: `Notícias de concursos ${c.toLowerCase()}: editais publicados, inscrições abertas, vagas, salários e bancas.`,
    crumbs: [{ name: 'Início', path: '/' }, { name: c, path: catUrl(c) }],
  });
}

const tagIndex = new Map();
for (const p of posts) for (const t of p.tags || []) {
  const k = slugify(t);
  if (!k) continue;
  if (!tagIndex.has(k)) tagIndex.set(k, { name: t, posts: [] });
  tagIndex.get(k).posts.push(p);
}
for (const t of tagIndex.values()) {
  listPage({
    heading: `${t.name}: notícias de concursos`, items: t.posts, basePath: tagUrl(t.name),
    title: `${t.name}: concursos, editais e inscrições`, description: `Notícias sobre ${t.name}: editais, inscrições, vagas e salários.`,
    robots: t.posts.length >= 3 ? undefined : 'noindex,follow',
    crumbs: [{ name: 'Início', path: '/' }, { name: t.name, path: tagUrl(t.name) }],
  });
}

posts.forEach(postPage);
staticPages();
feeds(tagIndex);
write('404.html', layout({
  title: 'Página não encontrada', description: 'Página não encontrada.', canonical: '/404.html', robots: 'noindex',
  body: `<div class="empty"><h1>Página não encontrada</h1><p><a href="${url('/')}">Ver as últimas notícias de concursos</a></p></div>`,
}));

console.log(`Site gerado em dist/ com ${posts.length} artigo(s).${PREVIEW_ADS ? ' (caixas de anúncio de teste ativadas)' : ''}`);
