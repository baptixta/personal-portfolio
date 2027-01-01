/* Renderização compartilhada: roda no navegador (app.js) e no Node (build.mjs, que pré-renderiza
   cada página em HTML estático para os mecanismos de busca). */

// "/en/pimbolas/" -> { lang: 'en', key: 'pimbolas' } · "/" -> { lang: 'pt', key: '' }
// páginas filhas (edições da newsletter): "/newsletter/slug/" -> { key: 'newsletter/slug' }
export const parsePath = p => {
  const m = p.split('/').filter(s => s && s !== 'index.html');
  const lang = m[0] === 'en' ? (m.shift(), 'en') : 'pt';
  return { lang, key: m.slice(0, 2).join('/') };
};

// carrossel do início: pose de um cartão a d posições do destaque (d pode ser fracionário).
// x e y em larguras de cartão; o espaço entre cartões encolhe com a distância, e eles diminuem e somem.
// o sumir é em duas partes: v (véu na cor do fundo, sem deixar ver o cartão de trás) e a (opacidade real, só no fim)
export const carPose = d => {
  const a = Math.abs(d), sg = Math.sign(d);
  const o = Math.max(0, 1 - .3 * a);
  return { x: sg * .86 * a / (1 + .18 * a), y: a * a * .025, r: d * 4, s: Math.max(.4, 1 - .16 * a), o, v: Math.min(.82, 1 - o), a: Math.min(1, o / .25) };
};

export function createRenderer(D, lang) {
  // qualquer texto no JSON pode ser "string" ou { "pt": "...", "en": "..." }
  const t = v => v && typeof v === 'object' && !Array.isArray(v) && ('pt' in v || 'en' in v) ? (v[lang] ?? v.pt ?? v.en) : v;
  const esc = s => String(t(s) ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // **texto** vira negrito (aplicado depois do escape, então é seguro)
  const rich = s => esc(s).replace(/\*\*(.+?)\*\*/gs, '<strong>$1</strong>');
  const nl = s => rich(s).replace(/\n/g, '<br>');
  const isText = b => typeof b === 'string' || (b && ('pt' in b || 'en' in b));
  const arr = x => Array.isArray(x) ? x : x ? [x] : [];
  // caminhos relativos do JSON ("assets/x.png") viram absolutos ("/assets/x.png"), pois as páginas ficam em /en/jogo/
  const u = p => { p = String(t(p) ?? ''); return /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(p) ? p : '/' + p; };
  const site = D.site;
  const base = (site.url || '').replace(/\/$/, '');
  const fullName = site.name.map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  const href = (k = '', l = lang) => (l === 'en' ? '/en/' : '/') + (k ? k + '/' : '');
  const htmlLang = l => (l === 'en' ? 'en' : 'pt-BR');

  /* ---------- blocos ---------- */
  const social = () => site.social.map(s =>
    `<a href="${esc(s.url)}" target="_blank" rel="${/^https?:/.test(s.url) ? 'me noopener' : 'noopener'}" aria-label="${esc(s.name)}"><i style="--i:url(${esc(u('assets/' + s.icon))})"></i></a>`).join('');

  /* mão de cartas (animação Balatro): { img | src, alt | title, page?: "slug", url?: "https://..." } */
  const hand = list => {
    const cs = arr(list).filter(c => c && (c.img || c.src));
    if (!cs.length) return '';
    return `<div class="hand" style="--n:${cs.length}">${cs.map(c => {
      const alt = esc(c.alt || c.title || '');
      const img = `<img src="${esc(u(c.img || c.src))}" alt="${alt}" draggable="false">`;
      if (c.url) return `<a class="card" href="${esc(c.url)}" target="_blank" rel="noopener" aria-label="${alt}">${img}</a>`;
      if (c.page) return `<a class="card" href="${href(c.page)}" aria-label="${alt}">${img}</a>`;
      return `<div class="card nolink">${img}</div>`;
    }).join('')}</div>`;
  };

  /* card de jogo (carrossel do início e página de jogos): nome e ano em cima, loop de gameplay (gif ou mp4) no meio,
     plataforma e função embaixo — { title, page, img (pôster), gif, year?, platform?, role?, pixel? } */
  const gameCard = (c, cls, attrs, lazy) => {
    const media = /\.(mp4|webm)$/i.test(c.gif)
      ? `<video src="${esc(u(c.gif))}" poster="${esc(u(c.img))}" muted loop playsinline autoplay preload="${lazy ? 'none' : 'auto'}" aria-hidden="true" disablepictureinpicture></video>`
      : `<img src="${esc(u(c.gif))}" alt="" draggable="false"${lazy ? ' loading="lazy"' : ''}>`;
    const tags = [c.platform, c.role].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');
    return `<a class="${cls}${c.pixel ? ' pixel' : ''}" href="${href(c.page)}" aria-label="${esc(c.title)}" ${attrs} draggable="false"><span class="gc-top"><span class="gc-t">${esc(c.title)}</span>${c.year ? `<span class="gc-y">${esc(c.year)}</span>` : ''}</span><span class="gc-m">${media}</span>${tags ? `<span class="gc-tags">${tags}</span>` : ''}</a>`;
  };

  /* carrossel infinito do início: { carousel: [{ title, img, page, crop?, pixel? }] }
     o app.js posiciona os cartões e cuida do arrastar; aqui já sai a posição inicial (o 1º no destaque),
     com a mesma conta (carPose) que o app.js usa, em unidades de largura do cartão (--cw), para não pular ao carregar */
  const carousel = list => {
    const cs = arr(list).filter(c => c && c.img);
    if (!cs.length) return '';
    const n = cs.length;
    return `<div class="car" role="region" aria-roledescription="${lang === 'pt' ? 'carrossel' : 'carousel'}" aria-label="${lang === 'pt' ? 'jogos em que trabalhei' : "games I've worked on"}" tabindex="0" data-n="${n}">${cs.map((c, i) => {
      const d = i > n / 2 ? i - n : i, p = carPose(d), far = p.o < .05;
      const st = `transform:translate(calc(${p.x.toFixed(3)} * var(--cw)), calc(${p.y.toFixed(3)} * var(--cw))) rotate(${p.r.toFixed(2)}deg) scale(${p.s.toFixed(3)});opacity:${p.a.toFixed(3)};--v:${p.v.toFixed(3)};z-index:${100 - Math.round(Math.abs(d) * 10)}${far ? ';visibility:hidden' : ''}`;
      if (c.gif) return gameCard(c, `car-card gc`, `data-i="${i}" style="${st}" tabindex="${d ? -1 : 0}"`, Math.abs(d) > 2);
      return `<a class="car-card${c.crop ? ' crop' : ''}${c.pixel ? ' pixel' : ''}" href="${href(c.page)}" data-i="${i}" aria-label="${esc(c.title)}" style="${st}" tabindex="${d ? -1 : 0}" draggable="false"><img src="${esc(u(c.img))}" alt="" draggable="false"${Math.abs(d) > 2 ? ' loading="lazy"' : ''}>${c.crop ? `<span class="car-t" aria-hidden="true">${esc(c.title)}</span>` : ''}</a>`;
    }).join('')}</div>`;
  };

  /* imagem estática: { img | src, alt?, caption?, url?, width? } */
  const fig = c => {
    const src = c.img || c.src;
    if (!src) return '';
    const im = `<img src="${esc(u(src))}" alt="${esc(c.alt || '')}" loading="lazy">`;
    const body = c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">${im}</a>` : im;
    return `<figure class="fig"${c.width ? ` style="max-width:${esc(c.width)}"` : ''}>${body}${c.caption ? `<figcaption>${rich(c.caption)}</figcaption>` : ''}</figure>`;
  };
  const gallery = list => {
    const g = arr(list).filter(c => c && (c.img || c.src));
    return g.length ? `<div class="gallery">${g.map(fig).join('')}</div>` : '';
  };

  /* serviços: painel de ajustes animado (services.json → anim: "ajuste"). o cursor arruma pulo, velocidade e dificuldade,
     um de cada vez, e as barras de diversão sobem até o pico; depois tudo volta e o ciclo recomeça (styles.css: .aj) */
  const ajuste = () => {
    const L = lang === 'pt' ? ['pulo', 'velocidade', 'dificuldade', 'diversão'] : ['jump', 'speed', 'difficulty', 'fun'];
    const row = (i, y) => `<text class="aj-l" x="0" y="${y + 6}">${L[i]}</text><rect class="aj-tr" x="130" y="${y - 3}" width="200" height="6" rx="3"/>`
      + `<rect class="aj-f aj-f${i}" x="130" y="${y - 3}" width="200" height="6" rx="3"/><circle class="aj-k aj-k${i}" cx="0" cy="${y}" r="11"/>`;
    const bars = [.5, .66, .8, .92, 1, .86].map((h, i) => `<rect x="${396 + i * 28}" y="${176 - 140 * h}" width="18" height="${140 * h}" rx="5"/>`).join('');
    const label = lang === 'pt' ? 'painel de ajustes: o designer mexe no pulo, na velocidade e na dificuldade até a diversão chegar no máximo'
      : 'tuning panel: the designer adjusts jump, speed and difficulty until fun reaches its peak';
    return `<div class="aj"><svg viewBox="0 0 560 214" role="img" aria-label="${label}">`
      + row(0, 46) + row(1, 106) + row(2, 166)
      + `<g class="aj-b">${bars}</g><rect class="aj-tr" x="390" y="178" width="170" height="4" rx="2"/><text class="aj-l aj-fun" x="475" y="206" text-anchor="middle">${L[3]}</text>`
      + `<g class="aj-s"><path d="M528 18l4 10 10 4-10 4-4 10-4-10-10-4 10-4z"/><path d="M402 22l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z"/></g>`
      + `<path class="aj-c" d="M0 0V26L7 20L12 31L17 29L12 18H21Z"/></svg></div>`;
  };

  /* carrossel horizontal (app.js: sliders): rola com o dedo, arrasta com o mouse, setas e pontinhos */
  const slider = (items, cls, label) => items.length ? `<div class="slider ${cls}" role="region" aria-roledescription="${lang === 'pt' ? 'carrossel' : 'carousel'}"${label ? ` aria-label="${esc(label)}"` : ''}>`
    + `<div class="sl-track" tabindex="0">${items.map(x => `<div class="sl-it">${x}</div>`).join('')}</div>`
    + `<div class="sl-nav"><button type="button" class="sl-prev" aria-label="${lang === 'pt' ? 'anterior' : 'previous'}">←</button>`
    + `<span class="sl-dots" aria-hidden="true">${items.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</span>`
    + `<button type="button" class="sl-next" aria-label="${lang === 'pt' ? 'próximo' : 'next'}">→</button></div></div>` : '';

  /* grid de logos: { img | src, alt | name, url?, art? } — sem img (ou se a imagem falhar) mostra o nome
     art: logo ilustrado e colorido (fica maior, em cinza sem inverter no tema escuro, e ganha cor no hover) */
  // color: true mostra os logos maiores, em cinza sem inverter no tema escuro e com cantos arredondados (marcas do media kit)
  const logos = (list, color) => {
    const g = arr(list).filter(Boolean);
    if (!g.length) return '';
    return `<div class="gallery logos${color ? ' color' : ''}">${g.map(c => {
      const name = esc(c.alt || c.name || ''), src = c.img || c.src;
      const inner = src
        ? `<img src="${esc(u(src))}" alt="${name}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{textContent:this.alt}))">`
        : `<span>${name}</span>`;
      const cls = c.art ? "logo art" : "logo";
      return c.url
        ? `<a class="${cls}" href="${esc(c.url)}" target="_blank" rel="noopener" aria-label="${name}">${inner}</a>`
        : `<div class="${cls}">${inner}</div>`;
    }).join('')}</div>`;
  };

  // título do contato com palavra que troca sozinha: "{roles}" vira uma pilha de palavras (app.js anima).
  // leitores de tela e buscadores leem a primeira; as outras ficam aria-hidden
  const ctTitle = C => {
    const h = String(t(C.headline || C.title)), roles = arr(t(C.roles));
    if (!h.includes('{roles}') || !roles.length) return rich(h.replace('{roles}', roles[0] || ''));
    const [a, b] = h.split('{roles}');
    const words = roles.map((r, i) => `<span class="ct-role${i ? '' : ' is-on'}"${i ? ' aria-hidden="true"' : ''}>${esc(r)}</span>`).join('');
    // linhas fixas: "precisa de um [palavra]" sempre na 1ª, o resto sempre na 2ª — a troca não muda a quebra
    return `<span class="ct-l1">${esc(a)}<span class="ct-roles">${words}</span></span>${b.trim() ? `<br>${esc(b.trim())}` : ''}`;
  };
  // contato em bloco: e-mail como ação principal, redes como botões secundários, rodapé com nome e "voltar ao topo"
  const contact = () => {
    const C = D.contact, mail = site.social.find(s => /^mailto:/.test(s.url));
    // quais redes aparecem no bloco (content/site.json → contact.links); sem a lista, todas
    const shown = s => !C.links || C.links.includes(s.name);
    const ext = s => `<a class="ct-btn" href="${esc(s.url)}" target="_blank" rel="me noopener"><i style="--i:url(${esc(u('assets/' + s.icon))})" aria-hidden="true"></i>${esc(s.name)} <span class="ct-ext" aria-hidden="true">↗</span></a>`;
    // e-mail: botão que copia o endereço (app.js: ctCopy); os dois rótulos ocupam o mesmo lugar, então a largura não pula
    const copy = m => `<button type="button" class="ct-btn ct-main ct-copy" data-email="${esc(m.url.replace(/^mailto:/, ''))}"><i style="--i:url(${esc(u('assets/' + m.icon))})" aria-hidden="true"></i><span class="ct-lbl"><span class="ct-l">${rich(C.email || m.name)}</span><span class="ct-ok" aria-hidden="true">${rich(C.copied || '✓')}</span></span><span class="sr-only" aria-live="polite"></span></button>`;
    const handle = (site.social.find(s => /instagram\.com/.test(s.url)) || {}).url;
    return `<section class="sec contact" aria-labelledby="ct-t">
      <p class="ct-eyebrow">${rich(C.title)}</p>
      <h2 id="ct-t" class="ct-title">${ctTitle(C)}</h2>
      ${C.text ? `<p class="ct-text">${nl(C.text)}</p>` : ''}
      <div class="ct-actions">${mail ? copy(mail) : ''}${site.social.filter(s => s !== mail && shown(s)).map(ext).join('')}</div>
      <div class="ct-foot"><span>${esc(fullName)}${handle ? ` · @${esc(handle.replace(/\/$/, '').split('/').pop())}` : ''}</span><button type="button" class="ct-top">${rich(C.top || '↑')} <span aria-hidden="true">↑</span></button></div>
    </section>`;
  };
  const arrow = '<svg viewBox="0 0 10 14" width="10" height="14" aria-hidden="true"><path d="M7.5 1.5 2 7l5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const chevron = '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ---------- estrutura fixa: cabeça (leva ao "sobre") e menu de ícones no topo ----------
     menu: content/site.json → dock: [{ icon, label, page, match?: [páginas que também acendem o ícone], cta? }]
     o ícone mostra o nome num balão ao passar o mouse; com cta (agendar chamada), é uma pílula com o nome */
  const dockOn = (it, key) => {
    if (it.page == null) return false;
    const root = key.split('/')[0];
    return it.page === '' ? key === '' : root === it.page || arr(it.match).includes(root);
  };
  // no celular (como no poulo.site): botão de menu + pílula de agendar no topo; o menu abre um painel
  // com ícone e nome de cada página, e idioma e tema no fim. No desktop o painel é a fileira de ícones
  const shell = key => {
    const about = lang === 'pt' ? 'sobre mim' : 'about me';
    const icon = it => `<i style="--i:url(${esc(u(it.icon))})" aria-hidden="true"></i>`;
    const pages = arr(D.dock).filter(it => !it.cta).map(it => {
      const on = dockOn(it, key), label = esc(it.label);
      return `<a class="dk${on ? ' on' : ''}" href="${href(it.page)}" aria-label="${label}"${on ? ' aria-current="page"' : ''}>${icon(it)}<span class="dk-tip" aria-hidden="true">${label}</span></a>`;
    }).join('');
    // agendar: a pílula cresce para a direita por cima do espaço do link, sem empurrar os outros ícones
    const cta = arr(D.dock).filter(it => it.cta).map(it =>
      `<a class="dk dk-cta${dockOn(it, key) ? ' on' : ''}" href="${href(it.page)}" aria-label="${esc(it.label)}"${dockOn(it, key) ? ' aria-current="page"' : ''}><span class="dk-pill">${icon(it)}<span class="dk-l">${esc(it.label)}</span></span></a>`).join('');
    const menu = lang === 'pt' ? 'abrir menu' : 'open menu';
    // no celular, o "início" sai do painel e fica ao lado da cabeça (no desktop continua na fileira de ícones)
    const homeIt = arr(D.dock).find(it => it.page === '');
    const homeM = homeIt ? `<a class="home-m${key === '' ? ' on' : ''}" href="${href('')}" aria-label="${esc(homeIt.label)}"${key === '' ? ' aria-current="page"' : ''}>${icon(homeIt)}</a>` : '';
    return `<a class="head${key === 'sobre' ? ' on' : ''}" href="${href('sobre')}" aria-label="${about}"><img id="avatar" src="${esc(u(site.avatar))}" alt=""><span class="dk-tip" aria-hidden="true">${about}</span></a>${homeM}
    <button type="button" id="menu-btn" aria-expanded="false" aria-controls="nav" aria-label="${menu}"><span></span><span></span></button>
    <nav id="nav" class="dock" aria-label="${esc(D.ui.menu)}">${pages}<div class="dk-ctrl">${ctrl(key, true)}</div></nav>${cta}`;
  };

  // idioma e tema; inPanel: a cópia de dentro do painel do celular (sem id, para não repetir o do canto)
  const ctrl = (key, inPanel) => ['pt', 'en'].map(l =>
    `<a class="flag${lang === l ? ' on' : ''}" data-lang="${l}" href="${href(key, l)}" hreflang="${htmlLang(l)}" lang="${htmlLang(l)}" aria-label="${l === 'pt' ? 'Português' : 'English'}"${lang === l ? ' aria-current="true"' : ''}><img src="/assets/flag-${l === 'pt' ? 'br' : 'us'}.svg" alt=""></a>`).join('')
    + `<button ${inPanel ? 'class="theme-btn"' : 'id="theme" class="theme-btn"'} aria-label="tema / theme"><i></i></button>`;

  /* ---------- linha do tempo (participações) ----------
     seção com "timeline": true e rows { cols: [onde, o quê, data], url, kind: podcast | interview | event }
     agrupa por ano (o ano sai do fim da data, ex.: "Nov 2026"), na ordem do arquivo; chips filtram por tipo.
     só os TL_MAX primeiros aparecem; o botão "carregar mais" (app.js: tlApply) mostra o resto */
  const TL_MAX = 4;
  const TL = {
    podcast: { pt: ['podcast', 'podcasts'], en: ['podcast', 'podcasts'] },
    interview: { pt: ['entrevista', 'entrevistas'], en: ['interview', 'interviews'] },
    event: { pt: ['evento', 'eventos'], en: ['event', 'events'] },
  };
  const TL_ICON = {
    podcast: '<path d="M8 1.5a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0V4A2.5 2.5 0 0 0 8 1.5ZM3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5"/>',
    interview: '<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/>',
    event: '<path d="M8 14.5s4.5-4.2 4.5-7.8a4.5 4.5 0 0 0-9 0c0 3.6 4.5 7.8 4.5 7.8Z"/><circle cx="8" cy="6.7" r="1.6"/>',
  };
  const tlIcon = k => `<svg class="tl-ic" viewBox="0 0 16 16" aria-hidden="true">${TL_ICON[k]}</svg>`;
  const timeline = (s, bare) => {
    const items = s.rows.map(r => {
      const [src, title, date] = r.cols.map(x => String(t(x) ?? ''));
      const m = date.match(/^(.*?)\s*(\d{4})$/) || [, date, ''];
      return { src, title, month: m[1].toLowerCase(), year: m[2], url: r.url, kind: TL[r.kind] ? r.kind : 'podcast' };
    });
    items.forEach((it, i) => { it.i = i; });
    const years = [];
    for (const it of items) {
      const y = years.at(-1);
      if (y && y.year === it.year) y.items.push(it); else years.push({ year: it.year, items: [it] });
    }
    const L = lang === 'en' ? 'en' : 'pt';
    const count = k => items.filter(i => i.kind === k).length;
    const chip = (k, label, n, on) => `<button type="button" class="chip tl-f" data-tl="${k}" aria-pressed="${on}">${label} <small>${n}</small></button>`;
    const chips = `<div class="chips tl-chips" role="group" aria-label="${L === 'pt' ? 'filtrar por tipo' : 'filter by type'}">`
      + chip('all', L === 'pt' ? 'tudo' : 'all', items.length, true)
      + Object.keys(TL).filter(count).map(k => chip(k, TL[k][L][1], count(k), false)).join('') + '</div>';
    const card = it => {
      const inner = `<span class="tl-meta"><span class="tl-kind">${tlIcon(it.kind)}${TL[it.kind][L][0]}</span><span class="tl-when">${esc(it.month)}</span></span>`
        + `<strong class="tl-t">${esc(it.title)}</strong><span class="tl-src">${esc(it.src)}</span>`;
      const body = it.url
        ? `<a class="tl-card" href="${esc(it.url)}" target="_blank" rel="noopener">${inner}<span class="tl-go" aria-hidden="true">${ext}</span></a>`
        : `<div class="tl-card">${inner}</div>`;
      return `<div class="tl-it k-${it.kind}" role="listitem" data-kind="${it.kind}"${it.i >= TL_MAX ? ' hidden' : ''}>${body}</div>`;
    };
    const body = years.map(y =>
      `<div class="tl-year"${y.items[0].i >= TL_MAX ? ' hidden' : ''}><div class="tl-y"><b>${esc(y.year)}</b></div><div class="tl-list" role="list">${y.items.map(card).join('')}</div></div>`).join('');
    const rest = items.length - TL_MAX;
    const more = rest > 0 ? `<button type="button" class="chip tl-more" data-max="${TL_MAX}" aria-expanded="false">${L === 'pt' ? 'carregar mais' : 'load more'} <small>${rest}</small></button>` : '';
    return `<section class="sec tl-sec">${bare ? '' : `<h2>${rich(s.title)}</h2>`}${chips}<div class="tl">${body}</div>${more}</section>`;
  };

  /* ---------- páginas ---------- */
  const home = () => {
    const h = D.home;
    // logo quadrado ao lado do nome: por linha ("logo") ou pelo nome da empresa em home.logos
    const secs = h.sections.map(s => {
      if (s.timeline) return { s, html: timeline(s, true) };
      const rows = s.rows.map(r => {
        r = Array.isArray(r) ? { cols: r } : r;
        const name = String(t(r.cols[0]) ?? '');
        return { ...r, name, logo: r.logo || (h.logos || {})[name] };
      });
      const has = rows.some(r => r.logo); // reserva o espaço do logo em todas as linhas da seção
      const body = rows.map(r => {
        const cells = r.cols.map((x, i) => {
          if (i || !has) return `<span>${rich(x)}</span>`;
          const sq = r.logo
            ? `<img class="sq" src="${esc(u(r.logo))}" alt="${esc(r.name)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'sq',textContent:this.alt.charAt(0)}))">`
            : '<span class="sq ghost" aria-hidden="true"></span>';
          return `<span class="co">${sq}<span>${rich(x)}</span></span>`;
        }).join('');
        return r.url
          ? `<a class="row c${r.cols.length}" href="${esc(r.url)}" target="_blank" rel="noopener">${cells}</a>`
          : `<div class="row c${r.cols.length}">${cells}</div>`;
      }).join('');
      return { s, html: `<section class="sec${has ? ' has-logo' : ''}">${body}</section>` };
    });
    // as seções viram abas: os títulos ficam lado a lado e só a escolhida aparece (app.js: tab)
    const slug = x => plain(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const hs = secs.map(x => ({ ...x, id: slug(t(x.s.title)) }));
    const htabs = hs.length ? `<section class="sec hsec"><div class="gtabs" style="--n:${hs.length}" role="tablist" aria-label="${lang === 'pt' ? 'trajetória' : 'background'}">${hs.map((x, i) =>
      `<button type="button" role="tab" id="tab-${x.id}" aria-controls="aba-${x.id}" aria-selected="${!i}" data-tab="${x.id}"${i ? ' tabindex="-1"' : ''}>${rich(x.s.title)}</button>`).join('')}</div>`
      + hs.map((x, i) => `<div class="aba hpanel" id="aba-${x.id}" role="tabpanel" aria-labelledby="tab-${x.id}"${i ? ' hidden' : ''}>${x.html}</div>`).join('') + '</section>' : '';
    return `<div class="page"><h1 class="sr-only">${esc((h.seo && h.seo.h1) || fullName)}</h1>${hero(h.hero)}${h.carousel ? carousel(h.carousel) : hand(h.cards)}${htabs}${contact()}</div>`;
  };

  /* ---------- hero do início: "eu crio e desenvolvo jogos" + segunda linha que troca de frase ----------
     home.hero: { line, words: [{ pt/en com {i} no lugar do ícone, icon }] }
     todas as frases ficam empilhadas no mesmo lugar (a linha tem a largura da maior, sem pular);
     cada letra é um <span class="ch"> com atraso e giro próprios — app.js (heroInit) troca a frase da vez */
  const hero = H => {
    if (!H) return '';
    const words = arr(H.words);
    const phrase = (w, n) => {
      let d = 0;
      const ch = c => `<span class="ch" style="--d:${d};--r:${((d++ * 37) % 13) - 6}deg">${esc(c)}</span>`;
      const html = String(t(w)).split(/(\{i\})/).map(part => part === '{i}'
        ? `<i class="ch hi" style="--d:${d++};--i:url(${esc(u(w.icon))})"></i>`
        : part.split(/(\s+)/).map(s => /^\s+$/.test(s) ? ' ' : `<span class="hw">${[...s].map(ch).join('')}</span>`).join('')).join('');
      return `<span class="hero-w${n ? '' : ' on'}">${html}</span>`;
    };
    const plain = words.map(w => String(t(w)).replace(/\s*\{i\}\s*/, ' ').trim());
    return `<div class="hero"><span class="sr-only">${esc(H.line)} ${esc(plain.join(', '))}</span>
    <div class="hero-1" aria-hidden="true">${esc(H.line)}</div>
    <div class="hero-2" aria-hidden="true">${words.map(phrase).join('')}</div></div>`;
  };

  /* ---------- blocos do media kit ---------- */
  const ext = '<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M3 7l4-4M3.5 3H7v3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const yt = 'allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy"';

  // números: { stats: [{ value, label?, note?, accent? }], note?, small? }
  const stats = b => `<div class="stats${b.small ? ' small' : ''}">${arr(b.stats).map(s =>
    `<div${s.accent ? ' class="on"' : ''}><b>${esc(s.value)}</b>${s.label ? `<span>${rich(s.label)}</span>` : ''}${s.note ? `<small>${rich(s.note)}</small>` : ''}</div>`).join('')}</div>${b.note ? `<p class="stats-note">${rich(b.note)}</p>` : ''}`;

  // gráficos (público, horários): { charts: [painel], note? }
  // painel: { title, note?, wide?, split: [{ label, pct }] }            → barra única dividida (ex.: gênero)
  //       | { title, note?, wide?, bars: [{ label, pct, value? }] }    → barras horizontais (largura relativa ao maior)
  //       | { title, note?, wide?, cols: [n], axis: [rótulo], peak? }  → colunas (ex.: horários de atividade)
  const pct = n => new Intl.NumberFormat(htmlLang(lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(+n) + '%';
  const chart = c => {
    let body = '';
    if (c.split) {
      const ps = arr(c.split);
      body = `<div class="split" role="img" aria-label="${ps.map(p => `${esc(p.label)} ${pct(p.pct)}`).join(', ')}">${ps.map((p, i) => `<i class="c${i}" style="flex:${+p.pct}"></i>`).join('')}</div>`
        + `<div class="split-l">${ps.map((p, i) => `<span class="c${i}"><b>${pct(p.pct)}</b>${rich(p.label)}</span>`).join('')}</div>`;
    } else if (c.bars) {
      const bs = arr(c.bars), max = Math.max(...bs.map(b => +b.pct)) || 1;
      body = `<div class="bars">${bs.map(b => `<div class="bar${+b.pct === max ? ' on' : ''}"><span>${rich(b.label)}</span><i><s style="width:${(+b.pct / max * 100).toFixed(1)}%"></s></i><b>${b.value != null ? esc(b.value) : pct(b.pct)}</b></div>`).join('')}</div>`;
    } else if (c.cols) {
      const cs = arr(c.cols), max = Math.max(...cs) || 1, peak = c.peak ?? cs.indexOf(max);
      body = `<div class="cols" aria-hidden="true">${cs.map((n, i) => `<i${i === peak ? ' class="on"' : ''} style="height:${(n / max * 100).toFixed(1)}%"></i>`).join('')}</div>`
        + `<div class="axis" aria-hidden="true">${arr(c.axis).map(a => `<span>${esc(a)}</span>`).join('')}</div>`;
    }
    return `<div class="chart${c.wide ? ' wide' : ''}"><h3>${rich(c.title)}</h3>${body}${c.note ? `<small>${rich(c.note)}</small>` : ''}</div>`;
  };
  const charts = b => `<div class="charts">${arr(b.charts).map(chart).join('')}</div>${b.note ? `<p class="stats-note">${rich(b.note)}</p>` : ''}`;

  // legenda de vídeo/post: posição, número (opcional), título com link
  const cap = (c, i) => {
    const title = c.url ? `<a class="kit-title" href="${esc(c.url)}" target="_blank" rel="noopener">${rich(c.title)}</a>` : `<span class="kit-title">${rich(c.title)}</span>`;
    const date = c.date ? `<small>${rich(c.date)}</small>` : '';
    return c.num == null
      ? `<span class="kit-num"><i>${i + 1}</i>${title}</span>${date}`
      : `<span class="kit-num"><i>${i + 1}</i>${esc(c.num)} <small>${rich(c.meta)}</small></span>${title}${date}`;
  };

  // vídeos: { embeds: [{ youtube: "id" | instagram: "url do reel" + img: "capa", short?, num, meta, title, url }]
  // cada um vira uma capa 16:9 (o primeiro maior) e só carrega o player no clique; vertical aparece em pé no meio da capa
  const embeds = list => {
    const es = arr(list);
    if (!es.length) return '';
    return `<div class="embeds">${es.map((e, i) => {
      const ig = e.instagram ? String(e.instagram).split('?')[0].replace(/\/$/, '') + '/' : '';
      const tall = !!(ig || e.short);
      const img = ig ? esc(u(e.img)) : `https://i.ytimg.com/vi/${esc(e.youtube)}/${e.short ? 'oar2' : 'maxresdefault'}.jpg`;
      const poster = tall
        ? `<img class="blur" src="${img}" alt="" loading="lazy"><img class="tall" src="${img}" alt="" loading="lazy">`
        : `<img src="${img}" alt="" loading="lazy">`;
      const data = ig ? `data-ig="${esc(ig)}"` : `data-yt="${esc(e.youtube)}"`;
      return `<figure><button class="embed play" ${data} aria-label="${lang === 'pt' ? 'assistir' : 'play'}: ${esc(e.title)}">${poster}<span class="play-i" aria-hidden="true"></span></button><figcaption>${cap(e, i)}</figcaption></figure>`;
    }).join('')}</div>`;
  };

  // posts com capa: { posts: [{ img, num, meta, title, date?, url }] }
  // capa inteira no centro, com ela mesma desfocada preenchendo o 16:9 (igual aos shorts)
  const posts = list => `<div class="embeds">${arr(list).map((c, i) =>
    `<figure><a class="embed thumb" href="${esc(c.url)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true"><img class="blur" src="${esc(u(c.img))}" alt="" loading="lazy"><img class="fit" src="${esc(u(c.img))}" alt="" loading="lazy"></a><figcaption>${cap(c, i)}</figcaption></figure>`).join('')}</div>`;

  // linhas como na home: { rows: [[col, col, col] | { cols, url }] }
  const rows = list => arr(list).map(r => {
    r = Array.isArray(r) ? { cols: r } : r;
    const cells = r.cols.map(x => `<span>${rich(x)}</span>`).join('');
    return r.url ? `<a class="row c${r.cols.length}" href="${esc(r.url)}" target="_blank" rel="noopener">${cells}</a>` : `<div class="row c${r.cols.length}">${cells}</div>`;
  }).join('');

  // botões-pílula: { links: [{ label, url } | { label, page }] }
  const pills = list => `<div class="links">${arr(list).map(l => 'page' in l
    ? `<a href="${href(l.page)}">${rich(l.label)}</a>`
    : `<a href="${esc(l.url)}" target="_blank" rel="noopener">${rich(l.label)} ${ext}</a>`).join('')}</div>`;

  const shotsOf = (list, T) => arr(list).map((s, i) => `<a href="${esc(u(s))}" target="_blank" rel="noopener"><img src="${esc(u(s))}" alt="${T} — ${lang === 'pt' ? 'captura de tela' : 'screenshot'} ${i + 1}" loading="lazy"></a>`).join('');

  // cartões da página de serviços: { features: [{ title, text }] } (com número)
  const svcCards = (cls, list, num) => `<div class="${cls}">${arr(list).map((c, i) =>
    `<article class="svc-card">${num ? `<span class="svc-n" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>` : ''}<h3>${rich(c.title)}</h3><p>${nl(c.text)}</p></article>`).join('')}</div>`;

  // título → id de aba ("jogos de game jam" → "jogos-de-game-jam")
  const slug = s => String(t(s)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // formatos de trabalho da página de serviços: { plans: [{ title, text }] }, um por aba (mesma barra da página de jogos; app.js: tab)
  const planTabs = list => {
    const ps = arr(list), id = x => 'f-' + slug(x.title);
    return `<div class="svc-tabs"><div class="gtabs" style="--n:${ps.length}" role="tablist" aria-label="${lang === 'pt' ? 'formatos de trabalho' : 'ways to work together'}">${ps.map((x, i) =>
      `<button type="button" role="tab" id="tab-${id(x)}" aria-controls="aba-${id(x)}" aria-selected="${!i}" data-tab="${id(x)}"${i ? ' tabindex="-1"' : ''}>${rich(x.title)}</button>`).join('')}</div>`
      + ps.map((x, i) => `<div class="aba hpanel svc-card" id="aba-${id(x)}" role="tabpanel" aria-labelledby="tab-${id(x)}"${i ? ' hidden' : ''}><p>${nl(x.text)}</p></div>`).join('') + '</div>';
  };

  /* biblioteca de jogos (estilo grid da Steam): { library: [{ page, title, img, crop? }] }
     capa vertical que leva à página do jogo; crop: true recorta um print na vertical e escreve o nome por cima */
  // estantes: { shelves: [{ title, wide?, games }] } — várias seções na mesma página.
  // wide: capas horizontais (itch.io, 16:9) com o nome embaixo, em vez das capas verticais
  const library = (list, title, wide, noHead) => {
    const gs = arr(list);
    if (!gs.length) return '';
    const name = title ? rich(title) : (lang === 'pt' ? 'jogos' : 'games');
    const fromHome = g => ({ ...arr(D.home && D.home.carousel).find(c => c.page === g.page), ...g });
    const card = g0 => { const g = fromHome(g0); return g.gif ? gameCard(g, 'gc lib-gc', 'role="listitem"', true) : wide
      ? `<a class="lib-card wide${g.pixel ? ' pixel' : ''}" role="listitem" href="${href(g.page)}"><span class="lib-img"><img src="${esc(u(g.img))}" alt="" loading="lazy" draggable="false"></span><span class="lib-n">${esc(g.title)}</span></a>`
      : `<a class="lib-card${g.crop ? ' crop' : ''}" role="listitem" href="${href(g.page)}" aria-label="${esc(g.title)}">
      ${g.img ? `<img src="${esc(u(g.img))}" alt="" loading="lazy" draggable="false">` : ''}${g.crop ?`<span class="lib-t" aria-hidden="true">${esc(g.title)}</span>` : ''}</a>` };
    return `${noHead ? '' : `<h2 class="lib-head"><span>${name} <small>(${gs.length})</small></span></h2>`}
    <div class="lib${gs.every(g => fromHome(g).gif) ? ' lib-gc-grid' : wide ? ' lib-wide' : ''}" role="list">${gs.map(card).join('')}</div>`;
  };
  // com mais de uma estante, cada uma vira uma aba (mesmas abas do início; app.js: tab)
  const shelves = list => {
    const ss = arr(list).filter(s => arr(s.games).length);
    if (ss.length < 2) return ss.map(s => library(s.games, s.title, s.wide)).join('');
    const id = s => 'j-' + slug(s.title);
    return `<section class="sec gsec"><div class="gtabs" style="--n:${ss.length}" role="tablist" aria-label="${lang === 'pt' ? 'jogos' : 'games'}">${ss.map((s, i) =>
      `<button type="button" role="tab" id="tab-${id(s)}" aria-controls="aba-${id(s)}" aria-selected="${!i}" data-tab="${id(s)}"${i ? ' tabindex="-1"' : ''}>${rich(s.title)} <small>${arr(s.games).length}</small></button>`).join('')}</div>`
      + ss.map((s, i) => `<div class="aba hpanel" id="aba-${id(s)}" role="tabpanel" aria-labelledby="tab-${id(s)}"${i ? ' hidden' : ''}>${library(s.games, s.title, s.wide, true)}</div>`).join('') + '</section>';
  };

  /* projetos ("coisas que eu fiz"): { projects: [{ title, meta?, text, go, img, live?, page | url }] }
     mesmo visual dos cards de jogo; o primeiro ocupa a linha inteira. url de fora abre em nova aba, "/..." é página à parte do site.
     live (preenchido pelo build.mjs) troca a imagem por uma capa feita do conteúdo; {n} em "meta" vira o total de itens */
  // capa do guia: minimapa de HUD, com a rota do logo (largada) até a bandeira (chegada) e um marcador por nível.
  // o mapa é desenhado reto e girado 12°; os marcadores giram de volta para ficarem em pé
  const minimap = n => {
    const pts = [[36, 106], [92, 106], [92, 58], [168, 58], [168, 122], [232, 122], [232, 80], [263, 80]];
    const seg = pts.slice(1).map((p, i) => Math.abs(p[0] - pts[i][0]) + Math.abs(p[1] - pts[i][1]));
    const at = f => {
      let d = f * seg.reduce((a, b) => a + b), i = 0;
      while (d > seg[i]) d -= seg[i++];
      return pts[i].map((v, k) => v + (pts[i + 1][k] - v) * d / seg[i]);
    };
    const pin = ([x, y], body, cls = '') => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(12)"${cls && ` class="${cls}"`}>${body}</g>`;
    // rota com as esquinas arredondadas
    const r = 9, route = pts.map((p, i) => {
      if (!i) return `M${p}`;
      const q = pts[i + 1];
      if (!q) return `L${p}`;
      const to = o => p.map((v, k) => v + Math.sign(o[k] - v) * r);
      return `L${to(pts[i - 1])}Q${p} ${to(q)}`;
    }).join('');
    const block = (x, y, w, h, c = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4"${c && ` class="${c}"`}/>`;
    const checks = Array.from({ length: 12 }, (_, i) => (i + (i >> 2)) % 2 ? '' : `<rect x="${i % 4 * 7}" y="${(i >> 2) * 7 - 40}" width="7" height="7"/>`).join('');
    return `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice"><defs><radialGradient id="mm-v" r=".72"><stop offset=".55" stop-color="#141414" stop-opacity="0"/><stop offset="1" stop-color="#141414" stop-opacity=".9"/></radialGradient></defs>
      <g transform="rotate(-12 160 90)">
        <g class="mm-roads"><path d="M-40 106H92M-40 58H360M-40 10H360M92 122H360M232 80H360M-40 166H360M36 -40V220M92 -40V220M168 -40V220M232 -40V220M292 -40V220"/></g>
        <g class="mm-b">${block(45, 19, 38, 30)}${block(101, 19, 24, 30)}${block(131, 19, 28, 30)}${block(177, 19, 46, 30, 'park')}${block(241, 19, 42, 30)}${block(45, 67, 38, 14)}${block(45, 85, 38, 12)}${block(101, 67, 58, 46, 'park')}${block(177, 67, 20, 46)}${block(203, 67, 20, 46)}${block(241, 89, 42, 24)}${block(45, 115, 38, 42, 'park')}${block(101, 131, 26, 26)}${block(133, 131, 26, 26)}${block(177, 131, 46, 26)}${block(241, 131, 42, 26, 'park')}${block(-12, 67, 39, 30)}${block(-12, 115, 39, 42)}${block(-12, 19, 39, 30)}${block(301, 19, 40, 30)}${block(301, 89, 40, 24)}${block(301, 131, 40, 26)}${block(45, 175, 38, 30)}${block(101, 175, 58, 30)}${block(177, 175, 46, 30)}${block(177, -29, 46, 30)}${block(241, -29, 42, 30)}${block(101, -29, 58, 30)}${block(301, -29, 40, 30)}</g>
        <path class="mm-case" d="${route}"/><path class="mm-route" d="${route}"/><path class="mm-flow" d="${route}"/>
      </g>
      <rect width="320" height="180" fill="url(#mm-v)"/>
      <g transform="rotate(-12 160 90)">
        ${Array.from({ length: n }, (_, i) => pin(at((i + 1) / (n + 1)), `<circle r="11"/><text y="4.8">${i + 1}</text>`, 'mm-lv')).join('')}
        ${pin(pts[pts.length - 1], `<ellipse rx="11" ry="5"/><g class="mm-wave"><rect x="-1" y="-41" width="30" height="23" rx="1.5" fill="#fff"/><g fill="#191919">${checks}</g></g><path d="M0 0V-43"/>`, 'mm-end')}
        ${pin(pts[0], `<circle class="mm-ping" r="21"/><circle class="mm-disc" r="21"/><image href="/assets/logo.svg" x="-16" y="-16" width="32" height="32"/>`)}
      </g>
      <g class="mm-hud"><path d="M10 24V10H24M296 10H310V24M310 156V170H296M24 170H10V156"/><path class="mm-n" d="M28 20l5 13-5-3-5 3z"/></g></svg>`;
  };
  const projCover = c => {
    const V = c.live || {};
    if (arr(V.covers).length) return `<span class="proj-m zn">${V.covers.map(x => `<img src="${esc(u(x))}" alt="" loading="lazy" draggable="false">`).join('')}</span>`;
    if (V.last) return `<span class="proj-m nl"><span class="proj-nl-t">bom dia, gedê!</span><span class="proj-nl-l"><small>${lang === 'pt' ? 'última edição' : 'latest issue'} · ${day(V.last.date, { day: 'numeric', month: 'short' })}</small>${esc(V.last.title)}</span></span>`;
    if (arr(V.next).length) return `<span class="proj-m rd">${V.next.map(e => `<span class="proj-ev"><span class="proj-ev-d"><b>${+e.d.slice(8)}</b>${day(e.d + 'T12:00:00Z', { month: 'short' })}</span><span class="proj-ev-n">${esc(e.a)}<small>${esc(e.c)}, ${esc(e.uf)}</small></span></span>`).join('')}</span>`;
    if (V.kind === 'guia') return `<span class="proj-m mm">${minimap(V.n)}</span>`;
    return `<span class="proj-m"><img src="${esc(u(c.img))}" alt="" loading="lazy" draggable="false"></span>`;
  };
  const projects = list => {
    const ps = arr(list);
    if (!ps.length) return '';
    return `<div class="proj" role="list">${ps.map(c => {
      const out = c.url && !c.url.startsWith('/'), n = c.live ? c.live.n : 0;
      const meta = c.meta && (n || !String(t(c.meta)).includes('{n}')) ? `<span class="gc-y">${rich(c.meta).replace('{n}', n)}</span>` : '';
      const attrs = c.page != null ? `href="${href(c.page)}"` : out ? `href="${esc(c.url)}" target="_blank" rel="noopener"` : `href="${esc(c.url)}" data-full`;
      return `<div class="proj-i" role="listitem"><a class="proj-card gc" ${attrs} draggable="false"><span class="proj-c" aria-hidden="true">${projCover(c)}</span><span class="gc-top"><strong class="gc-t">${rich(c.title)}</strong>${meta}</span><span class="proj-d">${rich(c.text)}</span><span class="proj-go">${rich(c.go)} <span aria-hidden="true">${out ? '↗' : '→'}</span></span></a></div>`;
    }).join('')}</div>`;
  };

  /* ---------- topo do "sobre mim": cabeça com balão de fala, nome, frase; pontos fortes e ferramentas ----------
     sobre.json → hello: { bubble, name, line }, strengths: { title, items }, tools: { title, items: [{ name, icon? }] }, mediakit?: { label, title, text, button, page } */
  const hello = p => {
    const H = p.hello, S = p.strengths, F = p.tools;
    // recomendações (sobre.json → recs: { title, source: { label, url }, items: [{ name, role?, year?, text }] }): o texto vem igual ao do LinkedIn, no idioma original
    const ini = n => String(n).split(/\s+/).filter(Boolean).map(w => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase();
    const rec = x => `<figure class="rec"><span class="rec-q" aria-hidden="true">“</span><blockquote class="rec-t">${nl(x.text)}</blockquote>`
      + `<button type="button" class="rec-more" data-l="${lang === 'pt' ? 'ler menos' : 'read less'}" hidden>${lang === 'pt' ? 'ler mais' : 'read more'}</button>`
      + `<figcaption class="rec-who"><span class="rec-ini" aria-hidden="true">${esc(ini(x.name))}</span><span><strong>${esc(x.name)}</strong>${x.role ? `<small>${esc(x.role)}</small>` : ''}${x.year ? `<small class="rec-y">${esc(x.year)}</small>` : ''}</span></figcaption></figure>`;
    const recs = R => `<section class="sec ab-sec ab-recs"><h2>${rich(R.title)}</h2>${slider(arr(R.items).map(rec), 'sl-recs', String(t(R.title)))}`
      + `${R.source ? `<p class="rec-src"><a href="${esc(R.source.url)}" target="_blank" rel="noopener">${rich(R.source.label)} <span aria-hidden="true">↗</span></a></p>` : ''}</section>`;
    const tool = x => `<span class="ab-tool" role="listitem">${x.icon ? `<i style="--i:url(${esc(u(x.icon))})" aria-hidden="true"></i>` : ''}${esc(x.name)}</span>`;
    return `<header class="ab-top">
      <div class="ab-me"><img src="${esc(u(site.avatar))}" alt=""><p class="ab-bubble" data-lines="${esc(JSON.stringify(arr(H.bubble).map(x => String(t(x)))))}">${esc(arr(H.bubble)[0])}</p></div>
      <h1 class="ab-name">${rich(H.name)}</h1>
      <p class="ab-line">${rich(H.line)}</p>
    </header>
    ${p.mediakit ? (M => `<a class="ab-mk" href="${href(M.page)}"><span class="ab-mk-k">${rich(M.label)}</span><strong class="ab-mk-t">${rich(M.title)}</strong><span class="ab-mk-d">${rich(M.text)}</span><span class="ab-mk-b">${rich(M.button)} <span aria-hidden="true">→</span></span></a>`)(p.mediakit) : ""}
    ${S ? `<section class="sec ab-sec"><h2>${rich(S.title)}</h2><div class="ab-strengths" role="list">${arr(S.items).map(i => `<span role="listitem">${rich(i)}</span>`).join('')}</div></section>` : ''}
    ${F ? `<section class="sec ab-sec"><h2>${rich(F.title)}</h2><div class="ab-tools" role="list">${arr(F.items).map(tool).join('')}</div></section>` : ''}
    ${p.recs ? recs(p.recs) : ''}`;
  };

  /* ---------- agendar chamada: conversa em balões, explicação curta e botão para escolher o horário ----------
     agendar.json → call: { chat: [visitante, Davi], title, text, facts, button, url }. sem o bloco de contato: a página já é o convite */
  // com a agenda própria ativa (site.agenda.ativa), o botão abre /agendar/horario/; sem ela, a url de fora
  const ownCal = !!(site.agenda && site.agenda.api && site.agenda.ativa);
  const callBtn = (C, body, cls) => `<a class="${cls}" ${ownCal ? `href="${href('agendar/horario')}"` : `href="${esc(C.url)}" target="_blank" rel="noopener"`}>${body}</a>`;
  const callArrow = `<span aria-hidden="true">${ownCal ? '→' : '↗'}</span>`;
  const call = C => `<header class="call">
      <div class="call-chat" aria-hidden="true"><span class="call-me you"><span class="call-b">${rich(C.chat[0])}</span><img src="/assets/visitante.svg" alt=""></span><span class="call-me"><img src="${esc(u(site.avatar))}" alt=""><span class="call-b">${rich(C.chat[1])}</span></span></div>
      <h2 class="call-t">${rich(C.title)}</h2>
      <p class="call-d">${nl(C.text)}</p>
      ${callBtn(C, `${rich(C.button)} ${callArrow}`, 'call-go')}
      <div class="call-f" role="list">${arr(C.facts).map(x => `<span role="listitem">${rich(x)}</span>`).join('')}</div>
    </header>`;

  /* calendário e formulário de /agendar/horario/ (horario.json → agenda: textos). o agenda.js preenche e troca as telas */
  const agenda = G => {
    const C = site.agenda || {}, T = k => rich(G[k]);
    const plano = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, isText(v) ? String(t(v)) : plano(v)]));
    const cfg = { api: C.api || '', sitekey: C.turnstile || '', lang: htmlLang(lang), t: plano(G) };
    const mail = (site.social.find(s => /^mailto:/.test(s.url)) || {}).url;
    // semana começando no domingo, com a inicial no idioma da página
    const sem = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(htmlLang(lang), { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + i)).replace('.', '').slice(0, 3));
    const campo = (n, label, input, hint) => `<label class="ag-f"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
    return `<section class="ag" data-cfg="${esc(JSON.stringify(cfg))}">
      <div data-tela="pick">
        <div class="ag-dur" role="group" aria-label="${esc(G.dur)}">${[30, 45].map((n, i) => `<button type="button" data-dur="${n}" aria-pressed="${!i}">${n} ${T('min')}</button>`).join('')}</div>
        <div class="ag-aviso" role="alert" hidden></div>
        <div class="ag-status wait" role="status"><span>${T('loading')}</span><button type="button" class="ag-retry" hidden>${T('retry')}</button></div>
        <div class="ag-cal" hidden>
          <div class="ag-m">
            <div class="ag-nav"><button type="button" data-mes="-1" aria-label="${esc(G.prev)}">←</button><strong class="ag-mes" aria-live="polite"></strong><button type="button" data-mes="1" aria-label="${esc(G.next)}">→</button></div>
            <div class="ag-sem" aria-hidden="true">${sem.map(s => `<span>${esc(s)}</span>`).join('')}</div>
            <div class="ag-dias"></div>
          </div>
          <div class="ag-t"><strong class="ag-dia" aria-live="polite"></strong><div class="ag-horas"></div></div>
        </div>
        <div class="ag-foot"><span class="ag-tz"></span>${mail ? `<span>${T('other')} <a href="${esc(mail)}">${T('mail')}</a></span>` : ''}</div>
      </div>
      <form data-tela="form" hidden>
        <div class="ag-sel"><div class="ag-quando"></div><button type="button" class="ag-change">${T('change')}</button></div>
        <div class="ag-duo">${campo('nome', T('name'), '<input name="nome" autocomplete="name" required minlength="2" maxlength="80">')}${campo('email', T('email'), '<input name="email" type="email" autocomplete="email" required maxlength="160">', T('emailHint'))}</div>
        ${campo('assunto', T('need'), '<textarea name="assunto" rows="5" required minlength="5" maxlength="1500"></textarea>', T('needHint'))}
        ${campo('link', `${T('link')} <i>(${T('optional')})</i>`, '<input name="link" inputmode="url" autocomplete="off" maxlength="300" placeholder="itch.io, steam, drive…">')}
        <div class="ag-isca" aria-hidden="true"><input name="site" tabindex="-1" autocomplete="off"></div>
        <div class="ag-ts"></div>
        <div class="ag-erro" role="alert" hidden></div>
        <button class="call-go ag-send">${T('send')}</button>
        <small class="ag-priv">${T('privacy')} <a href="${href('privacidade')}" target="_blank">${T('policy')}</a></small>
      </form>
      <div data-tela="ok" class="ag-ok" hidden>
        <img src="${esc(u(site.avatar))}" alt="">
        <h2 class="call-t" tabindex="-1">${T('done')}</h2>
        <div class="ag-quando"></div>
        <div class="ag-ok-t"></div><div>${T('doneSoon')}</div>
        <a class="up" href="${href('jogos')}">${T('games')} <span aria-hidden="true">→</span></a>
      </div>
    </section>`;
  };

  const page = p => {
    const T = esc(p.title);
    const vid = id => id ? `<div class="video"><iframe src="${/^https?:/.test(id) ? esc(id) : 'https://www.youtube-nocookie.com/embed/' + esc(id)}" allowfullscreen loading="lazy" title="${T} — video"></iframe></div>` : '';
    // abas: { tabs: [{ id, label, blocks }] } — mesma navegação das abas do guia
    const tabs = list => {
      const ts = arr(list);
      return `<div class="tabs" role="tablist">${ts.map((x, i) => `<button role="tab" id="tab-${esc(x.id)}" aria-controls="aba-${esc(x.id)}" aria-selected="${!i}" data-tab="${esc(x.id)}"${i ? ' tabindex="-1"' : ''}>${rich(x.label)}</button>`).join('')}</div>`
        + ts.map((x, i) => `<div class="aba" id="aba-${esc(x.id)}" role="tabpanel" aria-labelledby="tab-${esc(x.id)}"${i ? ' hidden' : ''}>${arr(x.blocks).map(blk).join('')}</div>`).join('');
    };
    const blk = b => isText(b) ? `<p>${nl(b)}</p>`
      : b.cards ? hand(b.cards)
      : b.list ? `<div class="resp list">${b.list.map(i => `<span>${rich(i)}</span>`).join('')}</div>`
      : b.logos ? logos(b.logos, b.color)
      : b.gallery ? (b.slider ? slider(arr(b.gallery).filter(c => c && (c.img || c.src)).map(fig), 'sl-fig') : gallery(b.gallery))
      : b.stats ? stats(b)
      : b.charts ? charts(b)
      : b.tabs ? tabs(b.tabs)
      : b.embeds ? embeds(b.embeds)
      : b.posts ? posts(b.posts)
      : b.features ? svcCards('svc-grid', b.features, true)
      : b.plans ? planTabs(b.plans)
      : b.steps ? `<div class="svc-steps" role="list">${b.steps.map((s, i) => `<div class="svc-step" role="listitem"><span class="svc-n" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span><div><h3>${rich(s.title)}</h3><p>${nl(s.text)}</p></div></div>`).join('')}</div>`
      : b.compare ? `<div class="call-vs">${b.compare.map(c => `<div class="svc-card${c.ok ? ' ok' : ''}"><h3>${rich(c.title)}</h3><div role="list">${arr(c.items).map(i => `<span role="listitem">${rich(i)}</span>`).join('')}</div></div>`).join('')}</div>`
      : b.points ? `<div class="ab-strengths" role="list">${b.points.map(i => `<span role="listitem">${rich(i)}</span>`).join('')}</div>`
      : b.cta ? callBtn(p.call, `<span class="ab-mk-k">${rich(b.cta.label)}</span><strong class="ab-mk-t">${rich(b.cta.title)}</strong><span class="ab-mk-d">${rich(b.cta.text)}</span><span class="ab-mk-b">${rich(p.call.button)} ${callArrow}</span>`, 'ab-mk call-end')
      : b.note ? `<p class="svc-note">${nl(b.note)}</p>`
      : b.rows ? rows(b.rows)
      : b.links ? pills(b.links)
      : b.shots ? `<div class="shots">${shotsOf(b.shots, T)}</div>`
      : b.instagramProfile ? `<div class="ig-profile"><iframe src="https://www.instagram.com/${esc(b.instagramProfile)}/embed/" title="@${esc(b.instagramProfile)} — Instagram" loading="lazy"></iframe></div>`
      : (b.img || b.src) ? fig(b) : vid(b.video);
    const links = arr(p.links).map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${rich(l.label)} ↗</a>`).join('');
    const shots = shotsOf(p.screenshots, T);
    // responsabilidades: cada área vira um título com as tarefas em etiquetas (tira o "•" e o negrito do texto)
    const bare = x => String(t(x) ?? '').replace(/^\s*•\s*/, '').replace(/\*\*/g, '');
    // responsabilidades: { title, items } = área com etiquetas;
    // { title, text?, tags? } = cartão com uma frase curta e etiquetas (grade de 2 colunas)
    const asCards = arr(p.responsabilidades).some(r => r.text || r.tags);
    const tagsOf = l => arr(l).length ? `<div class="sk-tags" role="list">${arr(l).map(i => `<span role="listitem">${esc(bare(i))}</span>`).join('')}</div>` : '';
    const resp = arr(p.responsabilidades).map(r => asCards
      ? `<article class="sk-card"><h3 class="sk-t">${esc(bare(r.title))}</h3>${r.text ? `<p class="sk-p">${rich(r.text)}</p>` : ''}${tagsOf(r.tags)}</article>`
      : `<div class="sk"><h3 class="sk-t">${esc(bare(r.title))}</h3>${tagsOf(r.items)}</div>`).join('');
    // ficha do jogo, como uma ficha de personagem de RPG: { ficha: { classe?, rows: [[rótulo, valor]] } }
    const f = p.ficha;
    const ficha = f ? `<aside class="gfic" aria-label="${lang === 'pt' ? 'ficha do jogo' : 'game sheet'}">
      <div class="gfic-top"><span>${lang === 'pt' ? 'ficha do jogo' : 'game sheet'}</span><span class="gfic-star" aria-hidden="true">✦</span></div>
      <p class="gfic-name">${rich(p.title)}</p>
      ${f.classe ? `<p class="gfic-class"><span>${lang === 'pt' ? 'classe' : 'class'}</span>${rich(f.classe)}</p>` : ''}
      <div class="gfic-rows" role="list">${arr(f.rows).map(([k, v]) => `<div class="gfic-row" role="listitem"><span class="gfic-k">${rich(k)}</span><span class="gfic-dots" aria-hidden="true"></span><span class="gfic-v">${rich(v)}</span></div>`).join('')}</div>
    </aside>` : '';
    const head = p.hello ? hello(p) : `<h1 class="back"><span>${rich(p.title)}</span></h1>`;
    // sem vídeo no YouTube: um GIF de gameplay no lugar do trailer ({ gameplay: "src" | { src, pixel } })
    const gp = p.gameplay && (typeof p.gameplay === 'string' ? { src: p.gameplay } : p.gameplay);
    // .mp4: vídeo mudo em loop, com controles para ligar o som ({ gameplay: { src, poster?, vertical? } })
    const gameplay = !gp ? '' : /\.mp4$/i.test(gp.src)
      ? `<video class="media gameplay${gp.vertical ? ' vertical' : ''}" src="${esc(u(gp.src))}"${gp.poster ? ` poster="${esc(u(gp.poster))}"` : ''} autoplay muted loop playsinline controls preload="metadata" aria-label="${T} — gameplay"></video>`
      : `<img class="media gameplay${gp.pixel ? ' pixel' : ''}" src="${esc(u(gp.src))}" alt="${T} — gameplay" loading="lazy">`;
    return `<div class="page">${head}${p.call ? call(p.call) : ''}${p.agenda ? agenda(p.agenda) : ''}${library(p.library)}${shelves(p.shelves)}${projects(p.projects)}${hand(p.cards)}${p.anim === 'ajuste' ? ajuste() : ''}${gallery(p.gallery)}${logos(p.logos)}${vid(p.trailer)}${gameplay}
    ${links ? `<div class="links">${links}</div>` : ''}
    ${shots ? `<div class="shots">${shots}</div>` : ''}
    ${p.description ? `<p class="desc">${nl(p.description)}</p>` : ''}
    ${ficha}
    ${resp ? `<section class="sec"><h2 class="sub">${rich(D.ui.resp)}</h2>${p.respIntro ? `<p class="sk-intro">${rich(p.respIntro)}</p>` : ''}<div class="skills${asCards ? ' cards' : ''}">${resp}</div></section>` : ''}
    ${arr(p.sections).map(s => `<section class="sec"><h2${s.lined ? '' : ' class="sub"'}>${rich(s.title)}</h2>${arr(s.blocks).map(blk).join('')}${gallery(s.gallery)}${logos(s.logos)}${hand(s.cards || s.images)}</section>`).join('')}
    ${p.call || p.agenda ? '' : contact()}</div>`;
  };

  /* ---------- guia do game designer (conteúdo vem do repo baptixta/guia-do-game-designer) ---------- */
  // lista aninhada: [ "texto" | { text, list: [...] } ]
  const ulist = l => `<ul>${arr(l).map(i => typeof i === 'object' && !isText(i)
    ? `<li>${rich(i.text)}${i.list ? ulist(i.list) : ''}</li>` : `<li>${rich(i)}</li>`).join('')}</ul>`;
  // notas das fichas: "## título" vira subtítulo, "- item" vira lista, o resto vira parágrafo
  const prose = s => {
    let h = '', ul = false, para = [];
    const flush = () => { if (para.length) { h += `<p>${rich(para.join(' '))}</p>`; para = []; } };
    const close = () => { if (ul) { h += '</ul>'; ul = false; } };
    for (const raw of String(t(s) ?? '').split(/\r?\n/)) {
      const l = raw.trim();
      if (!l) { flush(); close(); }
      else if (l.startsWith('## ')) { flush(); close(); h += `<h4>${rich(l.slice(3))}</h4>`; }
      else if (/^[-*•] /.test(l)) { flush(); if (!ul) { h += '<ul>'; ul = true; } h += `<li>${rich(l.slice(2))}</li>`; }
      else { close(); para.push(l); }
    }
    flush(); close();
    return h;
  };
  const host = x => { try { return new URL(x).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const norm = s => String(t(s) ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const guia = p => {
    const L = Object.assign({
      guia: lang === 'pt' ? 'guia' : 'guide', almanaque: lang === 'pt' ? 'referências' : 'references', related: lang === 'pt' ? 'conteúdos relacionados' : 'related content',
      search: lang === 'pt' ? 'buscar por jogo, canal, podcast, livro, artigo…' : 'search by game, channel, podcast, book, article…',
      all: lang === 'pt' ? 'todas' : 'all', empty: lang === 'pt' ? 'nada encontrado. tente outro termo ou limpe os filtros.' : 'nothing found. try another term or clear the filters.',
      links: lang === 'pt' ? 'vídeos, artigos e prints' : 'videos, articles and screenshots', close: lang === 'pt' ? 'voltar' : 'back'
    }, p.ui, p.tabs);
    const topic = tp => `<details class="topic"><summary><span>${rich(tp.title)}</span>${chevron}</summary><div class="topic-body">
      ${arr(tp.text).map(x => `<p>${nl(x)}</p>`).join('')}${tp.list ? ulist(tp.list) : ''}
      ${arr(tp.links).length ? `<h3>${rich(L.related)}</h3><div class="reflinks">${arr(tp.links).map(l =>
        `<a class="row c2" href="${esc(l.url)}" target="_blank" rel="noopener"><span>${rich(l.label)}</span><span>${rich(l.type || host(l.url))}</span></a>`).join('')}</div>` : ''}
    </div></details>`;
    // cada nível é um dropdown (fechado), com os tópicos dentro
    const levels = arr(p.levels).map(lv => `<section class="nivel"><details><summary><h2>${rich(lv.title)}${lv.subtitle ? ` <span>· ${rich(lv.subtitle)}</span>` : ''}</h2>${chevron}</summary><div class="nivel-body">${arr(lv.topics).map(topic).join('')}</div></details></section>`).join('');
    const c = p.cta;
    const cta = c ? `<section class="sec"><h2>${rich(c.title)}</h2>${c.text ? `<p>${nl(c.text)}</p>` : ''}${c.video ? `<div class="video"><iframe src="${/^https?:/.test(c.video) ? esc(c.video) : 'https://www.youtube-nocookie.com/embed/' + esc(c.video)}" allowfullscreen loading="lazy" title="${esc(c.title)}"></iframe></div>` : ''}${c.button ? `<div class="links"><a href="${esc(c.button.url)}" target="_blank" rel="noopener">${rich(c.button.label)} ↗</a></div>` : ''}</section>` : '';

    const A = p.almanaque || {};
    // categoria e tags também podem vir como { pt, en } (tags: { pt: [...], en: [...] })
    const cat = r => String(t(r.category) || '—'), tagsOf = r => arr(t(r.tags));
    const refs = arr(A.refs).slice().sort((a, b) => norm(a.category).localeCompare(norm(b.category)) || norm(a.title).localeCompare(norm(b.title)));
    const count = (list, f) => list.reduce((m, r) => (arr(f(r)).forEach(k => m.set(k, (m.get(k) || 0) + 1)), m), new Map());
    const cats = [...count(refs, cat)].sort((a, b) => a[0].localeCompare(b[0]));
    const tags = [...count(refs, tagsOf)].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    // descrições: lista [{ name, text }] ou objeto { "nome": "texto" }
    const catdesc = Array.isArray(A.categories) ? A.categories.map(c => [String(t(c.name)), c.text]) : Object.entries(A.categories || {});
    const ficha = r => {
      const links = arr(r.links).filter(l => /^https?:\/\//i.test(l.url || ''));
      const tg = tagsOf(r).map(x => `<span class="tag">#${esc(x)}</span>`).join('');
      return `<article class="ficha" tabindex="0" role="button" aria-haspopup="dialog" data-cat="${esc(cat(r))}" data-tags="${esc(tagsOf(r).join(' '))}" data-q="${esc(norm([t(r.title), t(r.game), cat(r), t(r.summary), t(r.body), tagsOf(r).join(' ')].join(' ')))}">
        <span class="cap">${esc(r.game || r.category || '')}</span><h3>${rich(r.title)}</h3>${r.summary ? `<p>${rich(r.summary)}</p>` : ''}<span class="tags">${tg}</span>
        <div class="ficha-full" hidden><span class="cap">${esc(r.category || '')}</span><h2 class="ficha-t">${rich(r.title)}</h2>${r.game ? `<span class="cap">${esc(r.game)}</span>` : ''}
          <div class="tags">${tg}</div>${r.summary ? `<p class="summary">${rich(r.summary)}</p>` : ''}<div class="prose">${prose(r.body)}</div>
          ${links.length ? `<div class="reflinks"><h4>${rich(L.links)}</h4>${links.map(l => `<a class="row c2" href="${esc(l.url)}" target="_blank" rel="noopener"><span>${rich(l.label || host(l.url))}</span><span>${esc(host(l.url))}</span></a>`).join('')}</div>` : ''}
        </div></article>`;
    };
    const chip = (kind, val, label, n, on) => `<button class="chip" data-${kind}="${esc(val)}" aria-pressed="${!!on}">${label}${n != null ? ` <small>${n}</small>` : ''}</button>`;
    const alm = `<div class="alm">${A.intro ? `<p class="desc">${nl(A.intro)}</p>` : ''}
      <input class="alm-q" type="search" placeholder="${esc(L.search)}" aria-label="${esc(L.search)}">
      <div class="chips">${chip('cat', '', esc(L.all), refs.length, true)}${cats.map(([k, n]) => chip('cat', k, esc(k), n)).join('')}</div>
      ${tags.length ? `<details class="tagbox"><summary>tags ${chevron}</summary><div class="chips tagchips">${tags.map(([k]) => chip('tag', k, '#' + esc(k))).join('')}</div></details>` : ''}
      ${catdesc.map(([k, v]) => `<p class="alm-catdesc" data-for="${esc(k)}" hidden>${nl(v)}</p>`).join('')}
      <div class="alm-grid">${refs.map(ficha).join('')}</div>
      <p class="alm-empty" hidden>${rich(L.empty)}</p>
      <dialog class="alm-dlg" aria-label="${esc(L.almanaque)}"><div class="alm-bar"><button class="alm-close">${arrow}<span>${rich(L.close)}</span></button></div><div class="alm-body"></div></dialog></div>`;

    const tab = (id, label, on) => `<button role="tab" id="tab-${id}" aria-controls="aba-${id}" aria-selected="${on}" data-tab="${id}"${on ? '' : ' tabindex="-1"'}>${rich(label)}</button>`;
    return `<div class="page guia"><h1 class="back"><span>${rich(p.title)}</span></h1>
    ${p.intro ? `<p class="desc">${nl(p.intro)}</p>` : ''}
    <div class="tabs" role="tablist">${tab('guia', L.guia, true)}${refs.length ? tab('almanaque', L.almanaque, false) : ''}</div>
    <div class="aba" id="aba-guia" role="tabpanel" aria-labelledby="tab-guia">${levels}${cta}</div>
    ${refs.length ? `<div class="aba" id="aba-almanaque" role="tabpanel" aria-labelledby="tab-almanaque" hidden>${alm}</div>` : ''}
    ${contact()}</div>`;
  };

  /* ---------- zines: carrosséis do Instagram como livretos (páginas em assets/zines/<id>/NN.html) ---------- */
  // { zines: [{ id, pages, title, date, instagram? }] } — uma grade só, da mais nova pra mais antiga · a capa é assets/zines/<id>/capa.jpg
  // contagem automática (sai da própria lista): zines feitas, páginas e quantas já estão no Instagram
  const zstats = p => {
    const zs = arr(p.zines), U = p.ui || {};
    return stats({ stats: [
      { value: zs.length, note: U.count },
      { value: zs.reduce((n, z) => n + (+z.pages || 0), 0), note: U.pagesTotal },
      { value: zs.filter(z => z.instagram).length, note: U.posted }
    ] });
  };
  const zines = p => {
    const U = p.ui || {};
    const month = d => d ? day(d, { month: 'short', year: 'numeric' }) : '';
    const zine = z => `<li><button class="zine" data-zine="${esc(z.id)}" data-pages="${+z.pages}" data-title="${esc(z.title)}"${z.instagram ? ` data-ig="${esc(z.instagram)}"` : ''} aria-label="${esc(U.open)}: ${esc(z.title)}">
      <span class="z-cover" aria-hidden="true"><span class="z-under"></span><img class="z-top" src="${u(`assets/zines/${z.id}/capa.jpg`)}" alt="" loading="lazy" width="540" height="675"></span>
      <span class="z-meta"><span class="z-t">${rich(z.title)}</span><small>${+z.pages} ${rich(U.pages)}${z.date ? ` · ${month(z.date)}` : ''}</small></span></button></li>`;
    const L = k => esc(U[k]);
    return `<div class="page zines"><h1 class="back"><span>${rich(p.title)}</span></h1>
    ${p.intro ? `<p class="desc">${nl(p.intro)}</p>` : ''}
    ${zstats(p)}
    <ul class="z-grid">${arr(p.zines).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map(zine).join('')}</ul>
    <div class="zr" hidden role="dialog" aria-modal="true" aria-labelledby="zr-t" data-l-cover="${L('cover')}" data-l-back="${L('back')}" data-l-page="${L('page')}">
      <div class="zr-bar"><h2 id="zr-t"></h2><div class="zr-acts"><a class="zr-ig" target="_blank" rel="noopener" hidden>${rich(U.instagram)} ${ext}</a><button class="zr-close">${rich(U.close)}</button></div></div>
      <div class="zr-stage"><div class="zr-book" aria-live="polite"></div><span class="zr-hint">${rich(U.hint)}</span></div>
      <div class="zr-pager"><button class="zr-prev">← ${rich(U.prev)}</button><span class="zr-where"></span><button class="zr-next">${rich(U.next)} →</button></div>
    </div>
    ${contact()}</div>`;
  };

  /* ---------- newsletter (edições vêm do Substack via sync-newsletter.mjs) ---------- */
  const day = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
    new Intl.DateTimeFormat(htmlLang(lang), { ...opts, timeZone: 'America/Sao_Paulo' }).format(new Date(d)).replace(/\.|de /g, '');
  const mins = w => Math.max(1, Math.round((w || 0) / 200));
  const subscribe = N => `<div class="links"><a href="${esc(N.substack)}/subscribe" target="_blank" rel="noopener">${rich(N.ui.subscribe)} ${ext}</a></div>`;

  // lista de edições, agrupada por ano, com busca
  const newsletter = N => {
    const years = new Map();
    arr(N.posts).forEach(e => { const y = e.date.slice(0, 4); years.has(y) || years.set(y, []); years.get(y).push(e); });
    const row = e => `<a class="row c2 nl-row" href="${href('newsletter/' + e.slug)}" data-q="${esc(norm(e.title + ' ' + e.subtitle))}"><span>${esc(e.title)}${e.subtitle ? `<small>${esc(e.subtitle)}</small>` : ''}</span><span>${day(e.date, { day: 'numeric', month: 'short' })}</span></a>`;
    return `<div class="page nl"><h1 class="back"><span>${rich(N.title)}</span></h1>
    <p class="desc">${nl(N.intro)}</p>${subscribe(N)}
    <input class="nl-q" type="search" placeholder="${esc(N.ui.search)}" aria-label="${esc(N.ui.search)}">
    ${[...years].map(([y, es]) => `<section class="sec nl-year"><h2>${y} <small>${es.length}</small></h2>${es.map(row).join('')}</section>`).join('')}
    <p class="nl-empty" hidden>${rich(N.ui.empty)}</p>
    ${contact()}</div>`;
  };

  // uma edição; p.parent é o índice da newsletter (textos da interface e ordem das edições)
  const edition = p => {
    const N = p.parent, list = arr(N.posts), i = list.findIndex(e => e.slug === p.slug);
    const newer = list[i - 1], older = list[i + 1];
    const nav = (e, label, cls) => e ? `<a class="${cls}" href="${href('newsletter/' + e.slug)}"><small>${rich(label)}</small><span>${esc(e.title)}</span></a>` : '<span></span>';
    return `<div class="page nl"><h1 class="back"><a href="${href('newsletter')}" data-back>${arrow}<span>${rich(N.title)}</span></a></h1>
    <article class="nl-post" lang="pt-BR">
      <header><span class="cap">${day(p.date)} · ${mins(p.words)} ${rich(N.ui.read)}</span><h2 class="nl-title">${esc(p.title)}</h2>${p.subtitle ? `<p class="desc">${esc(p.subtitle)}</p>` : ''}
      ${t(N.ui.lang) ? `<p class="nl-note">${rich(N.ui.lang)}</p>` : ''}</header>
      <div class="nl-body">${p.html}</div>
    </article>
    <p class="nl-note"><a href="${esc(p.url)}" target="_blank" rel="noopener">${rich(N.ui.original)} ${ext}</a></p>
    ${subscribe(N)}
    <nav class="nl-nav">${nav(older, N.ui.prev, 'prev')}${nav(newer, N.ui.next, 'next')}</nav>
    ${contact()}</div>`;
  };

  // subpáginas (cada jogo, guia, zines): pílula acima do título que volta para a seção do menu a que pertencem
  // (o item do dock cujo "match" inclui a página; ou, fora do dock, "up": { page, label } no JSON da página, com a cabeça)
  const up = (key, p) => {
    const root = String(key || '').split('/')[0];
    const it = root && arr(D.dock).find(d => d.page != null && d.page !== root && arr(d.match).includes(root));
    if (it) return `<a class="up" href="${href(it.page)}"><span class="up-a" aria-hidden="true">←</span><i style="--i:url(${esc(u(it.icon))})" aria-hidden="true"></i>${esc(it.label)}</a>`;
    const U = p && p.up;
    return U ? `<a class="up" href="${href(U.page)}"><span class="up-a" aria-hidden="true">←</span><img class="up-av" src="${esc(u(site.avatar))}" alt="">${esc(U.label)}</a>` : '';
  };
  const view = (key, p) => {
    const html = p ? (p.parent ? edition(p) : p.newsletter ? newsletter(p) : p.levels ? guia(p) : Array.isArray(p.zines) ? zines(p) : page(p)) : home();
    const back = p ? up(key, p) : '';
    return `<div class="view">${back ? html.replace(/^(<div class="page[^"]*">)/, (m) => m + back) : html}</div>`;
  };

  /* ---------- SEO ---------- */
  const plain = x => String(t(x) ?? '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  const clip = (s, n = 160) => s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';

  const seo = (key, p) => {
    const S = (key ? p && p.seo : D.home.seo) || {};
    const ss = site.seo || {};
    const firstText = () => { if (p && p.intro) return plain(p.intro); for (const s of arr(p && p.sections)) for (const b of arr(s.blocks)) if (isText(b)) return plain(b); return ''; };
    const ed = p && p.parent; // edição da newsletter: o original fica no Substack (canonical aponta para lá)
    const title = ed ? `${plain(p.title)} - ${plain(ed.title)}` : plain(S.title) || (key ? `${plain(p.title)} | ${fullName}` : fullName);
    const desc = clip(ed ? plain(p.subtitle) || plain(String(p.html).replace(/<[^>]+>/g, ' ')) : plain(S.description) || plain(p && p.description) || firstText() || plain(site.bio));
    const url = ed ? p.url : base + href(key);
    const card = arr(D.home.carousel || D.home.cards).find(c => c.page === key && !c.crop);
    const image = ed && /^https?:/.test(p.cover) ? p.cover : base + u(S.image || (card && card.img) || ss.image || site.avatar);
    const inLanguage = htmlLang(lang);
    const personId = base + '/#person';
    const sameAs = site.social.map(s => s.url).filter(x => /^https?:/.test(x) && !/SEU-/i.test(x));
    const g = [{
      '@type': 'Person', '@id': personId, name: fullName, alternateName: ss.alternateNames, url: base + '/',
      image: base + u(site.avatar), jobTitle: 'Game designer', description: plain(D.home.seo && D.home.seo.description) || plain(site.bio),
      worksFor: { '@type': 'Organization', name: 'Nano Knight Studio' },
      affiliation: { '@type': 'CollegeOrUniversity', name: 'FIAP' },
      knowsAbout: ss.knowsAbout, sameAs
    }];
    if (ed) {
      g.push({ '@type': 'BlogPosting', headline: plain(p.title), description: desc, url, image, datePublished: p.date, inLanguage: 'pt-BR', author: { '@id': personId }, isPartOf: { '@type': 'Blog', name: plain(ed.title), url: ed.substack } });
    } else if (!key) {
      g.push({ '@type': 'WebSite', '@id': base + '/#website', url: base + '/', name: fullName, inLanguage, publisher: { '@id': personId } });
    } else {
      g.push({ '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: lang === 'pt' ? 'início' : 'home', item: base + href() },
        { '@type': 'ListItem', position: 2, name: plain(p.title), item: url }] });
      if (S.type === 'service') g.push({ '@type': 'ProfessionalService', name: plain(p.title), description: desc, url, image, inLanguage, provider: { '@id': personId }, serviceType: 'Game design consulting', areaServed: 'Worldwide' });
      else if (p && 'trailer' in p) g.push({ '@type': 'VideoGame', name: plain(p.title), description: desc, url, image, inLanguage, contributor: { '@id': personId }, sameAs: arr(p.links).map(l => l.url) });
      else if (p && p.levels) g.push({ '@type': 'LearningResource', name: plain(p.title), description: desc, url, image, inLanguage: 'pt-BR', isAccessibleForFree: true, learningResourceType: 'guide', teaches: 'game design', author: { '@id': personId } });
      else if (key === 'sobre') g.push({ '@type': 'ProfilePage', url, name: title, inLanguage, mainEntity: { '@id': personId } });
    }
    return { title, desc, url, image, ld: { '@context': 'https://schema.org', '@graph': g } };
  };

  // tags do <head> geridas por nós (data-seo): o app.js troca todas elas a cada navegação
  const headHTML = (key, p) => {
    const i = seo(key, p), a = x => esc(x);
    const alt = l => base + href(key, l);
    const ed = p && p.parent;
    return [
      `<title data-seo>${a(i.title)}</title>`,
      `<meta data-seo name="description" content="${a(i.desc)}">`,
      `<link data-seo rel="canonical" href="${a(i.url)}">`,
      // edições: o canonical é o Substack, então não há versões de idioma para anunciar
      ...(ed ? [] : [
        `<link data-seo rel="alternate" hreflang="pt-BR" href="${a(alt('pt'))}">`,
        `<link data-seo rel="alternate" hreflang="en" href="${a(alt('en'))}">`,
        `<link data-seo rel="alternate" hreflang="x-default" href="${a(alt('pt'))}">`]),
      `<meta data-seo property="og:type" content="${ed ? 'article' : 'website'}">`,
      `<meta data-seo property="og:site_name" content="${a(fullName)}">`,
      `<meta data-seo property="og:title" content="${a(i.title)}">`,
      `<meta data-seo property="og:description" content="${a(i.desc)}">`,
      `<meta data-seo property="og:url" content="${a(i.url)}">`,
      `<meta data-seo property="og:image" content="${a(i.image)}">`,
      `<meta data-seo property="og:locale" content="${lang === 'pt' ? 'pt_BR' : 'en_US'}">`,
      `<meta data-seo property="og:locale:alternate" content="${lang === 'pt' ? 'en_US' : 'pt_BR'}">`,
      `<meta data-seo name="twitter:card" content="summary_large_image">`,
      `<meta data-seo name="twitter:title" content="${a(i.title)}">`,
      `<meta data-seo name="twitter:description" content="${a(i.desc)}">`,
      `<meta data-seo name="twitter:image" content="${a(i.image)}">`,
      `<script data-seo type="application/ld+json">${JSON.stringify(i.ld).replace(/</g, '\\u003c')}</script>`
    ].join('\n');
  };

  return { lang, t, esc, href, htmlLang, shell, ctrl, home, page, view, seo, headHTML, fullName, base };
}
