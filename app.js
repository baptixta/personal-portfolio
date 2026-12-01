import { createRenderer, parsePath } from './render.mjs';

const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } }
};
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;

/* links antigos (/#/pimbolas) -> URLs novas (/pimbolas/) */
const legacy = location.hash.match(/^#\/(.*)$/);
if (legacy) location.replace('/' + (legacy[1] ? legacy[1].replace(/\/$/, '') + '/' : ''));

/* idioma automático: só em URLs em português, só para quem não escolheu idioma e nunca para robôs de busca */
let { lang, key } = parsePath(location.pathname);
const bot = /bot|crawl|spider|slurp|lighthouse|pagespeed|headless/i.test(navigator.userAgent);
const saved = store.get('lang');
const wantsEn = saved === 'en' || (!saved && !(navigator.language || 'en').toLowerCase().startsWith('pt'));
const redirecting = !legacy && lang === 'pt' && !bot && wantsEn;
if (redirecting) location.replace('/en' + location.pathname + location.search);

if (!legacy && !redirecting) {
  let D, R, raf, busy = false, queued = false, cur = 0;
  const closed = new Set(), cache = {};

  // o HTML já veio pré-renderizado: os grupos fechados do menu refletem o que está na página
  const ready = fetch('/content/site.json').then(r => r.json()).then(d => {
    D = d; R = createRenderer(D, lang);
    document.querySelectorAll('#nav .grp.closed').forEach(g => closed.add(+g.dataset.i));
  });

  async function load(k) {
    // página filha (edição da newsletter): o JSON fica na pasta "children" da página mãe
    const [root, sub] = k.split('/');
    if (sub) {
      const parent = await load(root);
      if (!parent || !parent.children || !(parent.posts || []).some(e => e.slug === sub)) return null;
      if (!cache[k]) {
        try { cache[k] = { ...(await (await fetch('/' + parent.children + sub + '.json')).json()), parent }; }
        catch (e) { return null; }
      }
      return cache[k];
    }
    if (!k || !D.pages[k]) return null;
    if (!cache[k]) {
      try {
        const p = await (await fetch('/' + D.pages[k])).json();
        // guia: as fichas do almanaque ficam num JSON à parte
        if (p.almanaque && p.almanaque.file) Object.assign(p.almanaque, await (await fetch('/' + p.almanaque.file)).json());
        cache[k] = p;
      } catch (e) { return null; }
    }
    return cache[k];
  }

  /* ---------- abas (guia, media kit): a primeira aba não tem #, as outras ficam no endereço ---------- */
  function tab(id, push) {
    const t = document.getElementById('tab-' + id);
    if (!t) return;
    const all = [...t.closest('[role=tablist]').querySelectorAll('[role=tab]')];
    all.forEach(b => {
      const on = b === t;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
      document.getElementById(b.getAttribute('aria-controls')).hidden = !on;
    });
    if (push) history.replaceState(history.state, '', location.pathname + (t === all[0] ? '' : '#' + id));
  }
  function tabs() {
    const h = location.hash.slice(1);
    document.querySelectorAll('.page [role=tablist]').forEach(l => {
      const b = (h && l.querySelector(`[data-tab="${CSS.escape(h)}"]`)) || l.querySelector('[role=tab]');
      if (b) tab(b.dataset.tab);
    });
  }

  /* ---------- guia do game designer: busca e filtros do almanaque, gaveta da ficha ---------- */
  const alm = { cat: '', tags: new Set(), q: '' };
  function filter() {
    const g = $('.alm-grid');
    if (!g) return;
    const words = alm.q.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    g.querySelectorAll('.ficha').forEach(f => {
      const tags = f.dataset.tags.split(' ');
      const ok = (!alm.cat || f.dataset.cat === alm.cat) && [...alm.tags].every(x => tags.includes(x)) && words.every(w => f.dataset.q.includes(w));
      f.hidden = !ok;
      n += ok;
    });
    $('.alm-empty').hidden = n > 0;
    document.querySelectorAll('.alm-catdesc').forEach(p => p.hidden = p.dataset.for !== alm.cat);
    document.querySelectorAll('.alm .chip[data-cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === alm.cat));
    document.querySelectorAll('.alm .chip[data-tag]').forEach(b => b.setAttribute('aria-pressed', alm.tags.has(b.dataset.tag)));
  }
  function openFicha(f) {
    const d = $('.alm-dlg');
    d.querySelector('.alm-body').innerHTML = f.querySelector('.ficha-full').innerHTML;
    d.showModal();
    d.querySelector('.alm-body').scrollTop = 0;
  }
  function guia() {
    if (!$('.guia')) return;
    alm.cat = ''; alm.tags.clear(); alm.q = '';
    const q = $('.alm-q');
    if (q) q.oninput = () => { alm.q = q.value; filter(); };
    const d = $('.alm-dlg');
    if (d) d.onclick = e => { if (e.target === d || e.target.closest('.alm-close')) d.close(); };
    // tilt leve nas fichas, seguindo o mouse
    if (!reduce) document.querySelectorAll('.ficha').forEach(f => {
      f.onpointermove = e => {
        const r = f.getBoundingClientRect();
        f.style.setProperty('--ry', ((e.clientX - r.left) / r.width - .5) * 8 + 'deg');
        f.style.setProperty('--rx', ((e.clientY - r.top) / r.height - .5) * -8 + 'deg');
      };
      f.onpointerleave = () => { f.style.removeProperty('--rx'); f.style.removeProperty('--ry'); };
    });
  }

  /* ---------- cartas estilo Balatro: flutuação idle + hover com tilt, escala e "juice" ---------- */
  function cards() {
    cancelAnimationFrame(raf);
    const a = reduce ? 0 : 1;
    const S = [];
    document.querySelectorAll('.hand').forEach((h, hi) => {
      const els = [...h.querySelectorAll('.card')];
      els.forEach((el, i) => S.push({ el, i, n: els.length, ph: i * 1.9 + hi * 3.1, hv: 0, over: 0, mx: 0, my: 0, rx: 0, ry: 0, t0: -1e9 }));
    });
    if (!S.length) return;
    S.forEach(c => {
      c.el.onpointerenter = () => { c.over = 1; c.t0 = performance.now(); };
      c.el.onpointerleave = () => { c.over = 0; c.mx = c.my = 0; };
      c.el.onpointermove = ev => {
        const r = c.el.getBoundingClientRect();
        c.mx = (ev.clientX - r.left) / r.width * 2 - 1;
        c.my = (ev.clientY - r.top) / r.height * 2 - 1;
      };
    });
    const loop = now => {
      const tt = now / 1e3;
      S.forEach(c => {
        const m = c.i - (c.n - 1) / 2;
        c.hv += (c.over - c.hv) * .2;
        c.rx += (-c.my * 14 * c.over - c.rx) * .2;
        c.ry += (c.mx * 14 * c.over - c.ry) * .2;
        const w = (now - c.t0) / 1e3, wob = Math.sin(w * 20) * Math.exp(-w * 5) * 5 * a;
        const rz = (m * 3 + Math.sin(tt * 1.1 + c.ph) * 2 * a) * (1 - c.hv) + wob;
        const y = (m * m * 4 + Math.sin(tt * .9 + c.ph) * 5 * a) * (1 - c.hv) - 16 * c.hv;
        const x = Math.cos(tt * .7 + c.ph) * 2 * a * (1 - c.hv);
        c.el.style.transform = `translate(${x}px,${y}px) rotate(${rz}deg) scale(${1 + .2 * c.hv}) perspective(600px) rotateX(${c.rx}deg) rotateY(${c.ry}deg)`;
        c.el.style.filter = `drop-shadow(${-m * 2 * (1 - c.hv)}px ${6 + 16 * c.hv}px ${8 + 14 * c.hv}px rgba(0,0,0,.22))`;
        c.el.style.zIndex = c.over ? 10 : c.i;
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }

  /* ---------- zines: leitor em forma de livreto (adaptado do "Arquivo de zines") ----------
     cada folha (.zr-leaf) tem frente e verso; virar a folha i mostra o verso dela à esquerda.
     as páginas são iframes (com animação e vídeo), carregados só perto da página atual. */
  const Z = { cur: null, s: 0, q: 0, L: 0, N: 0, pw: 0, ph: 0, single: false, timers: {}, ro: null };
  const ZT = 420; // duração da virada em ms (igual à transição .zr-leaf no CSS)
  const zr = () => $('.zr');
  const sOf = k => k % 2 ? (k + 1) / 2 : k / 2;
  function zLabel() {
    const r = zr(), d = r.dataset, n = Z.cur.pages;
    const pg = i => `${d.lPage} ${i}/${n}`;
    let t;
    if (Z.single) t = Z.q === 0 ? `${d.lCover} · 1/${n}` : Z.q >= n - 1 ? `${d.lBack} · ${n}/${n}` : pg(Z.q + 1);
    else t = Z.s === 0 ? `${d.lCover} · 1/${n}` : Z.s === Z.L ? `${d.lBack} · ${n}/${n}` : `${d.lPage} ${2 * Z.s}–${Math.min(2 * Z.s + 1, n)}/${n}`;
    $('.zr-where').textContent = t;
    $('.zr-prev').disabled = Z.single ? Z.q === 0 : Z.s === 0;
    $('.zr-next').disabled = Z.single ? Z.q >= Z.N - 1 : Z.s === Z.L;
  }
  // carrega as páginas visíveis e as vizinhas; descarrega as distantes (vídeos e animações param)
  function zHydrate() {
    const vis = Z.single ? [Z.q] : [2 * Z.s - 1, 2 * Z.s];
    const lo = Math.min(...vis) - 2, hi = Math.max(...vis) + 2;
    zr().querySelectorAll('.zr-face').forEach(f => {
      const i = +f.dataset.i, src = f.dataset.src;
      const want = src && i >= lo && i <= hi;
      const fr = f.querySelector('iframe');
      if (want && !fr) f.insertAdjacentHTML('beforeend', `<iframe src="${src}" title="${i + 1}" loading="eager" tabindex="-1" scrolling="no"></iframe>`);
      else if (!want && fr) fr.remove();
    });
  }
  function zLayout() {
    [...$('.zr-book').children].forEach((leaf, i) => {
      leaf.classList.toggle('flipped', i < Z.s);
      if (!Z.timers[i]) leaf.style.zIndex = i < Z.s ? i + 1 : Z.L - i;
    });
    // só ficam visíveis as páginas na tela e a folha que está virando: as outras do bloco não vazam
    // pelas bordas no celular, e no Safari do iPhone o iframe do verso não aparece por cima
    const vis = new Set(Z.single ? [Z.q] : [2 * Z.s - 1, 2 * Z.s]);
    zr().querySelectorAll('.zr-face').forEach(f => {
      const i = +f.dataset.i;
      f.classList.toggle('off', !vis.has(i) && !Z.timers[i >> 1]);
    });
  }
  function zPlace() {
    const shift = Z.single ? (Z.q % 2 === 0 ? -Z.pw / 2 : Z.pw / 2) : (Z.s === 0 ? -Z.pw / 2 : Z.s === Z.L ? Z.pw / 2 : 0);
    $('.zr-book').style.transform = `translateX(${shift}px)`;
  }
  function zSize() {
    if (!Z.cur) return;
    const r = $('.zr-stage').getBoundingClientRect(), ratio = 1080 / 1350;
    const was = Z.single;
    Z.single = r.width < r.height * 1.1;
    if (Z.single) { Z.pw = Math.min(r.width * .92, (r.height - 28) * ratio); Z.ph = Z.pw / ratio; }
    else { Z.ph = Math.min(r.height - 36, (r.width - 32) / 2 / ratio); Z.pw = Z.ph * ratio; }
    if (Z.single !== was) { if (Z.single) Z.q = Z.s === 0 ? 0 : 2 * Z.s - 1; else Z.s = sOf(Z.q); zLayout(); }
    zr().classList.toggle('single', Z.single);
    const b = $('.zr-book');
    Object.assign(b.style, { width: Z.pw * 2 + 'px', height: Z.ph + 'px', marginLeft: -Z.pw + 'px', marginTop: -Z.ph / 2 + 'px' });
    zPlace(); zLabel(); zHydrate();
  }
  function zTurn(i) {
    const leaf = $('.zr-book').children[i];
    if (!leaf) return;
    clearTimeout(Z.timers[i]); leaf.style.zIndex = Z.L + 10; leaf.classList.add('turning');
    Z.timers[i] = setTimeout(() => { delete Z.timers[i]; leaf.classList.remove('turning'); zLayout(); }, reduce ? 0 : ZT);
  }
  function zGo(d) {
    if (!Z.cur) return;
    if (Z.single) {
      const nq = Z.q + d; if (nq < 0 || nq > Z.N - 1) return;
      const ns = sOf(nq); if (ns !== Z.s) zTurn(d > 0 ? Z.s : Z.s - 1);
      Z.q = nq; Z.s = ns;
    } else {
      const ns = Z.s + d; if (ns < 0 || ns > Z.L) return;
      zTurn(d > 0 ? Z.s : Z.s - 1); Z.s = ns; Z.q = Z.s === 0 ? 0 : 2 * Z.s - 1;
    }
    zLayout(); zPlace(); zLabel(); zHydrate();
    $('.zr-hint').style.opacity = 0;
  }
  function zOpen(btn, push) {
    const r = zr();
    if (!r || !btn) return;
    const d = btn.dataset, n = +d.pages;
    Z.cur = { id: d.zine, pages: n };
    const pages = Array.from({ length: n }, (_, i) => `/assets/zines/${d.zine}/${String(i + 1).padStart(2, '0')}.html`);
    if (n % 2) pages.push('');
    Z.N = pages.length; Z.L = Z.N / 2; Z.s = 0; Z.q = 0;
    const face = (i, cls) => `<div class="zr-face ${cls}" data-i="${i}"${pages[i] ? ` data-src="${pages[i]}"` : ''}></div>`;
    const b = $('.zr-book');
    b.innerHTML = Array.from({ length: Z.L }, (_, k) => `<div class="zr-leaf">${face(2 * k, 'front')}${face(2 * k + 1, 'back')}</div>`).join('');
    $('#zr-t').textContent = d.title;
    const ig = $('.zr-ig');
    ig.hidden = !d.ig; if (d.ig) ig.href = d.ig;
    b.classList.add('still');
    r.hidden = false;
    document.body.classList.add('zr-open');
    zLayout(); zSize();
    requestAnimationFrame(() => requestAnimationFrame(() => b.classList.remove('still')));
    $('.zr-hint').style.opacity = 1;
    Z.opener = btn;
    if (push !== false && location.hash !== '#' + d.zine) history.replaceState(history.state, '', '#' + d.zine);
    $('.zr-close').focus({ preventScroll: true });
    if (!Z.ro) { Z.ro = new ResizeObserver(zSize); }
    Z.ro.observe($('.zr-stage'));
  }
  function zClose() {
    const r = zr();
    if (!r || r.hidden) return;
    r.hidden = true;
    document.body.classList.remove('zr-open');
    $('.zr-book').innerHTML = ''; // descarrega todos os iframes
    if (Z.ro) Z.ro.disconnect();
    Z.cur = null;
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    if (Z.opener) Z.opener.focus({ preventScroll: true });
  }
  // abre direto pela URL (/zines/#a-short-hike)
  function zines() {
    Z.cur = null;
    document.body.classList.remove('zr-open');
    if (!zr() || !location.hash) return;
    const btn = document.querySelector(`.zine[data-zine="${CSS.escape(location.hash.slice(1))}"]`);
    if (btn) zOpen(btn, false);
  }
  // arrastar para virar
  let zx = null, zMoved = false;
  document.addEventListener('pointerdown', e => { if (Z.cur && e.target.closest('.zr-stage')) { zx = e.clientX; zMoved = false; } });
  addEventListener('pointerup', e => {
    if (zx === null) return;
    const dx = e.clientX - zx; zx = null;
    if (Math.abs(dx) > 28) { zMoved = true; zGo(dx < 0 ? 1 : -1); }
  });

  /* ---------- troca de página ---------- */
  function paint(k, p) {
    key = k;
    $('#side').innerHTML = R.shell(k, closed);
    $('#ctrl').innerHTML = R.ctrl(k);
    $('#main').innerHTML = R.view(k, p);
    document.documentElement.lang = R.htmlLang(lang);
    document.head.querySelectorAll('[data-seo]').forEach(e => e.remove());
    document.head.insertAdjacentHTML('beforeend', R.headHTML(k, p));
    document.body.classList.remove('menu');
    cards();
    tabs();
    guia();
    zines();
  }

  /* transição: a página atual sai para a direita e a nova entra vindo da direita */
  async function slideOut() {
    const v = $('#main .view');
    if (!v || reduce) return;
    v.style.transition = 'transform .45s cubic-bezier(.7,0,.84,0), opacity .45s ease-in';
    v.style.transform = 'translateX(110%)';
    v.style.opacity = '0';
    await sleep(460);
  }

  async function slideIn() {
    const v = $('#main .view');
    if (!v || reduce) return;
    v.style.transition = 'none';
    v.style.transform = 'translateX(110%)';
    v.style.opacity = '0';
    v.offsetWidth; // força reflow
    v.style.transition = 'transform .6s cubic-bezier(.16,1,.3,1), opacity .5s ease-out';
    v.style.transform = 'none';
    v.style.opacity = '1';
    await sleep(620);
    v.style.cssText = ''; // não deixa transform/opacity residuais no layout
  }

  async function go() {
    if (busy) { queued = true; return; }
    busy = true;
    if (history.state == null) history.replaceState({ i: 0 }, '');
    cur = history.state.i;
    await ready;
    const { lang: l, key: k } = parsePath(location.pathname);
    if (l !== lang) { lang = l; R = createRenderer(D, lang); }
    const [p] = await Promise.all([load(k), slideOut()]);
    paint(p ? k : '', p);
    window.scrollTo(0, 0);
    await slideIn();
    busy = false;
    if (queued) { queued = false; go(); }
  }

  const navigate = path => {
    if (path === location.pathname) return;
    history.pushState({ i: cur + 1 }, '', path);
    go();
  };

  /* ---------- eventos (delegados, funcionam depois de cada troca de página) ---------- */
  document.addEventListener('click', e => {
    const theme = e.target.closest('#theme');
    if (theme) {
      const r = document.documentElement;
      const n = r.dataset.theme === 'dark' ? 'light' : 'dark';
      r.dataset.theme = n;
      store.set('theme', n);
      return;
    }
    if (e.target.closest('#burger')) { document.body.classList.toggle('menu'); return; }
    // zines: abrir, fechar, virar (botões ou toque nas laterais do livreto)
    const zb = e.target.closest('.zine');
    if (zb) { zOpen(zb); return; }
    if (Z.cur) {
      if (e.target.closest('.zr-close')) { zClose(); return; }
      if (e.target.closest('.zr-next')) { zGo(1); return; }
      if (e.target.closest('.zr-prev')) { zGo(-1); return; }
      if (e.target.closest('.zr-stage')) {
        if (zMoved) { zMoved = false; return; }
        let mid;
        if (Z.single) { const r = $('.zr-stage').getBoundingClientRect(); mid = r.left + r.width / 2; }
        else { const r = $('.zr-book').getBoundingClientRect(); mid = Z.s === 0 ? r.left : Z.s === Z.L ? r.right : r.left + r.width / 2; }
        zGo(e.clientX >= mid ? 1 : -1);
        return;
      }
    }
    const b = e.target.closest('#nav .t');
    if (b) {
      const g = b.parentElement, i = +g.dataset.i;
      g.classList.toggle('closed');
      g.classList.contains('closed') ? closed.add(i) : closed.delete(i);
      b.setAttribute('aria-expanded', !g.classList.contains('closed'));
      return;
    }
    const tb = e.target.closest('.page [role=tab]');
    if (tb) { tab(tb.dataset.tab, true); return; }
    // capa de vídeo: troca pelo player (YouTube ou Instagram) só quando clica
    const pl = e.target.closest('.play[data-yt], .play[data-ig]');
    if (pl) {
      const title = pl.getAttribute('aria-label').replace(/"/g, '&quot;');
      pl.outerHTML = pl.dataset.ig
        ? `<div class="embed ig-live"><iframe src="${pl.dataset.ig.replace(/"/g, '')}embed/" title="${title}" allowfullscreen></iframe></div>`
        : `<div class="embed"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(pl.dataset.yt)}?autoplay=1" title="${title}" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>`;
      return;
    }
    const chip = e.target.closest('.alm .chip');
    if (chip) {
      if ('cat' in chip.dataset) alm.cat = chip.dataset.cat;
      else alm.tags.has(chip.dataset.tag) ? alm.tags.delete(chip.dataset.tag) : alm.tags.add(chip.dataset.tag);
      filter();
      return;
    }
    const f = e.target.closest('.ficha');
    if (f && !e.target.closest('a')) { openFicha(f); return; }
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target === '_blank' || a.origin !== location.origin || a.hasAttribute('download') || a.hasAttribute('data-full')) return;
    if (a.dataset.lang) store.set('lang', a.dataset.lang);
    e.preventDefault();
    if (a.hasAttribute('data-back') && cur > 0) { history.back(); return; }
    navigate(a.pathname);
  });
  // teclado: Enter/Espaço abrem a ficha, setas trocam de aba
  document.addEventListener('keydown', e => {
    if (Z.cur) {
      if (e.key === 'ArrowRight') { e.preventDefault(); zGo(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); zGo(-1); }
      else if (e.key === 'Escape') zClose();
      return;
    }
    const f = e.target.closest && e.target.closest('.ficha');
    if (f && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openFicha(f); return; }
    const tb = e.target.closest && e.target.closest('.page [role=tab]');
    if (tb && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const all = [...tb.closest('[role=tablist]').querySelectorAll('[role=tab]')];
      const n = all[(all.indexOf(tb) + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
      tab(n.dataset.tab, true); n.focus();
    }
  });
  // busca na lista de edições da newsletter (todas as palavras, sem acento)
  document.addEventListener('input', e => {
    if (!e.target.matches || !e.target.matches('.nl-q')) return;
    const words = e.target.value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    document.querySelectorAll('.nl-year').forEach(s => {
      let k = 0;
      s.querySelectorAll('.nl-row').forEach(r => { const ok = words.every(w => r.dataset.q.includes(w)); r.hidden = !ok; k += ok; });
      s.hidden = !k; n += k;
    });
    $('.nl-empty').hidden = n > 0;
  });
  addEventListener('popstate', go);

  // voltar/avançar do cache do navegador: garante que nada fique preso no meio da animação
  addEventListener('pageshow', e => { if (e.persisted) { const v = $('#main .view'); if (v) v.style.cssText = ''; busy = false; } });
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (history.state == null) history.replaceState({ i: 0 }, '');
  cur = history.state.i;
  cards(); // o conteúdo já está na página (pré-renderizado)
  tabs();
  guia();
  zines();
}
