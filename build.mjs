/* Gera o site final em dist/: uma página HTML estática por rota e idioma (para SEO), sitemap.xml e robots.txt.
   Uso:  node build.mjs   (precisa de Node 18+, sem dependências) */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRenderer } from './render.mjs';
import { validar } from './radar/validar.mjs';

const OUT = 'dist';

/* guia do game designer: o conteúdo mora no repo baptixta/guia-do-game-designer.
   No GitHub Actions ele é baixado em guia/ pelo workflow; localmente, se a pasta não existir, é clonada aqui. */
const GUIA = 'guia';
const GUIA_REPO = 'https://github.com/baptixta/guia-do-game-designer.git';
if (!fs.existsSync(GUIA)) {
  try { execSync(`git clone --depth 1 ${GUIA_REPO} ${GUIA}`, { stdio: 'inherit' }); }
  catch (e) { console.error(`\n❌ não consegui baixar o guia (${GUIA_REPO}). Clone o repo na pasta ${GUIA}/ e rode de novo.\n`); process.exit(1); }
}
const read = p => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { console.error(`\n❌ JSON inválido em ${p}: ${e.message}\n`); process.exit(1); }
};

const D = read('content/site.json');
if (!D.site.url) { console.error('❌ falta "site.url" em content/site.json (ex.: "https://baptixta.com")'); process.exit(1); }
// sem a agenda ligada (site.agenda.api), o calendário ainda não vai ao ar
if (!(D.site.agenda && D.site.agenda.api)) delete D.pages['agendar/horario'];
const pages = Object.fromEntries(Object.entries(D.pages).map(([k, p]) => [k, read(p)]));
// fichas do almanaque ficam num JSON à parte (o app.js faz o mesmo no navegador)
for (const p of Object.values(pages))
  if (p.almanaque && p.almanaque.file) Object.assign(p.almanaque, read(p.almanaque.file));

// "coisas que eu fiz": números e capas dos projetos saem do próprio conteúdo ("live" em content/projetos.json)
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const live = {
  guia: () => ({ n: pages['guia-game-designer'].levels.length }),
  zines: () => {
    const zs = pages.zines.zines.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    return { n: zs.length, covers: zs.slice(0, 3).map(z => `assets/zines/${z.id}/capa.jpg`) };
  },
  newsletter: () => {
    const ps = pages.newsletter.posts, { title, date } = ps[0];
    return { n: ps.length, last: { title, date } };
  },
  radar: () => {
    const es = read('radar/eventos.json').eventos.filter(e => (e.ate || e.d) >= hoje).sort((a, b) => a.d.localeCompare(b.d));
    return { n: es.length, next: es.slice(0, 3).map(({ d, a, c, uf }) => ({ d, a, c, uf })) };
  }
};
for (const c of pages.projetos.projects) if (c.live) c.live = { kind: c.live, ...live[c.live]() };
const keys = ['', ...Object.keys(pages)];
const base = D.site.url.replace(/\/$/, '');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const f of ['assets', 'content', 'styles.css', 'app.js', 'agenda.js', 'intro.js', 'render.mjs', 'CNAME'])
  if (fs.existsSync(f)) fs.cpSync(f, path.join(OUT, f), { recursive: true });
// o app.js lê a mesma versão, já com os números
fs.writeFileSync(path.join(OUT, D.pages.projetos), JSON.stringify(pages.projetos));
// do guia, só os dados e as imagens (o resto do repo não vai para o site)
for (const f of ['guia.json', 'almanaque.json', 'images/cover.png'])
  if (fs.existsSync(path.join(GUIA, f))) fs.cpSync(path.join(GUIA, f), path.join(OUT, GUIA, f), { recursive: true });
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

const verify = (D.site.seo && D.site.seo.googleVerification)
  ? `<meta name="google-site-verification" content="${D.site.seo.googleVerification}">` : '';
// cloudflare web analytics (sem cookies). "spa": true conta também as trocas de página feitas pelo app.js
const cfToken = D.site.analytics && D.site.analytics.cloudflare;
const analytics = cfToken
  ? `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='${JSON.stringify({ token: cfToken, spa: true })}'></script>` : '';

const doc = (R, key, p) => `<!doctype html>
<html lang="${R.htmlLang(R.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index,follow,max-image-preview:large">
${verify}
${R.headHTML(key, p)}
<link rel="icon" href="/assets/logo.svg" type="image/svg+xml">
<script>
/* tema inicial: escolha salva ou padrão do sistema (evita "flash") */
try { document.documentElement.dataset.theme = localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') } catch (e) { }
/* intro "conecte o controle" (intro.js): toca sempre que o site é aberto; fora para movimento reduzido e robôs.
   html.intro esconde o site até a intro cobrir a tela; se ela não montar em 4s, o site aparece mesmo assim */
try {
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches
    && !navigator.webdriver && !/bot|crawl|spider|slurp|lighthouse|preview/i.test(navigator.userAgent)) {
    document.documentElement.classList.add('intro');
    setTimeout(() => { if (!window.__intro) document.documentElement.classList.remove('intro') }, 4000);
  }
} catch (e) { }
</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:ital,wght@0,300;0,400;0,500;0,700;1,700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css">
<link rel="modulepreload" href="/render.mjs">
</head>
<body>
<img class="bg-logo" src="/assets/logo.svg" alt="" aria-hidden="true">
<div class="ctrl" id="ctrl">${R.ctrl(key)}</div>
<div class="layout">
<aside class="side" id="side">${R.shell(key)}</aside>
<main id="main">${R.view(key, p)}</main>
</div>
<script type="module" src="/app.js"></script>
${analytics}
</body>
</html>
`;

// páginas filhas (edições da newsletter): /<pagina>/<slug>/, com o JSON de content/.../posts/<slug>.json
const children = Object.entries(pages).filter(([, p]) => p.children)
  .flatMap(([k, p]) => (p.posts || []).map(e => [`${k}/${e.slug}`, { ...read(p.children + e.slug + '.json'), parent: p }]));

// páginas: / , /<pagina>/ , /en/ , /en/<pagina>/
for (const lang of ['pt', 'en']) {
  const R = createRenderer(D, lang);
  for (const [key, p] of [...keys.map(k => [k, pages[k]]), ...children]) {
    const dir = path.join(OUT, lang === 'en' ? 'en' : '', key);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), doc(R, key, p));
  }
}

// radar de eventos: página à parte, com layout próprio; os dados de radar/eventos.json entram no HTML
const RADAR = 'radar-de-eventos-games-br';
const radar = read('radar/eventos.json');
// eventos enviados pelo formulário: o worker já conferiu, mas o build confere de novo (nada fora das regras vai para o ar).
// a data não é checada aqui: eventos que já passaram continuam no arquivo e a página só esconde
const recusados = radar.eventos.filter(e => e.via === 'comunidade')
  .map(e => [e, validar(e, '2000-01-01').filter(m => !/próximos 2 anos/.test(m))]).filter(([, erros]) => erros.length);
if (recusados.length) {
  recusados.forEach(([e, erros]) => console.error(`❌ radar/eventos.json: "${e.a}" (${e.d}): ${erros.join('; ')}`));
  process.exit(1);
}
const radarData = JSON.stringify(radar).replace(/</g, '\\u003c');
// formulário "cadastrar evento": endereço do worker e chave pública do Turnstile (site.radar em content/site.json)
const radarConfig = JSON.stringify({ api: (D.site.radar && D.site.radar.api) || '', turnstile: (D.site.radar && D.site.radar.turnstile) || '' }).replace(/</g, '\\u003c');
fs.mkdirSync(path.join(OUT, RADAR), { recursive: true });
fs.writeFileSync(path.join(OUT, RADAR, 'index.html'), fs.readFileSync('radar/index.html', 'utf8').replace('__RADAR_DATA__', () => radarData)
  .replace('__RADAR_CONFIG__', () => radarConfig)
  .replace('</body>', () => analytics + '\n</body>'));

// sitemap com alternativas de idioma (hreflang)
const loc = (key, lang) => base + (lang === 'en' ? '/en/' : '/') + (key ? key + '/' : '');
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${['pt', 'en'].flatMap(lang => keys.map(key => `  <url>
    <loc>${loc(key, lang)}</loc>
    <xhtml:link rel="alternate" hreflang="pt-BR" href="${loc(key, 'pt')}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${loc(key, 'en')}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${loc(key, 'pt')}"/>
  </url>`)).join('\n')}
  <url>
    <loc>${base}/${RADAR}/</loc>
  </url>
</urlset>
`;
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), sitemap);
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${base}/sitemap.xml\n`);

// 404 simples (fora do índice)
fs.writeFileSync(path.join(OUT, '404.html'), `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>404</title><link rel="stylesheet" href="/styles.css"></head>
<body><main style="padding:12vh 24px;text-align:center"><h1 class="back" style="border:0"><a href="/">404 · página não encontrada / page not found</a></h1></main></body></html>
`);

// as edições da newsletter não entram no sitemap: o canonical delas é o Substack
console.log(`✅ ${(keys.length + children.length) * 2} páginas geradas em ${OUT}/ (+ sitemap.xml, robots.txt)`);
