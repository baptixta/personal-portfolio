import { createRenderer, parsePath, carPose } from './render.mjs';
import { agendaInit } from './agenda.js';

const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } }
};
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;

// intro "conecte o controle": só carrega quando o <head> decidiu mostrar (html.intro)
if (document.documentElement.classList.contains('intro')) {
  window.__intro = true;
  import('./intro.js').then(m => m.startIntro())
    .catch(() => document.documentElement.classList.remove('intro'));
}

/* ---------- efeitos de rolagem ----------
   1. o conteúdo central começa um pouco menor e cresce até o tamanho real nos primeiros pixels de rolagem
   2. o texto corrido fica apagado e as palavras acendem conforme passam pela linha de leitura */
const FX = { page: null, words: [], lines: [], raf: 0, ro: null, measured: false };
const FX_MIN = .9;                 // escala do conteúdo no topo da página
const FX_LINE = .62;  // linha de leitura (fração da altura da tela)
const FX_BAND = .7;   // quanto se rola para uma palavra acender, em alturas de linha
// todo texto de leitura: parágrafos, listas, títulos de seção e de bloco, itens de responsabilidades
const FX_TEXT = ['p:not(figcaption p)', 'li', '.sec > h2', 'h3:not(.chart h3)', '.resp > span', '.resp > strong']
  .map(s => '#main .page ' + s).join(', ');
const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
const easeOut = x => 1 - Math.pow(1 - x, 3);

// quebra o texto dos parágrafos em palavras (<span class="rw">), mantendo negrito, links etc.
function fxSplit(el) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walk.nextNode()) if (walk.currentNode.nodeValue.trim()) nodes.push(walk.currentNode);
  nodes.forEach(n => {
    const frag = document.createDocumentFragment();
    n.nodeValue.split(/(\s+)/).forEach(t => {
      if (!t) return;
      if (/^\s+$/.test(t)) { frag.appendChild(document.createTextNode(t)); return; }
      const s = document.createElement('span');
      s.className = 'rw';
      s.textContent = t;
      frag.appendChild(s);
    });
    n.parentNode.replaceChild(frag, n);
  });
}
// ponto de cada palavra na ordem de leitura: a linha dela + quanto ela anda para a direita na linha.
// assim, ao rolar a altura de uma linha, as palavras dessa linha acendem uma a uma, da esquerda pra direita
function fxMeasure() {
  const y = scrollY, tr = FX.page.style.transform;
  FX.page.style.transform = ''; // mede no tamanho real, sem a escala do efeito 1
  const boxes = new Map();
  FX.lines = [];
  FX.words.forEach(w => {
    const r = w.getBoundingClientRect();
    if (!r.height) return;
    const p = w.closest('.fx-read');
    const pb = boxes.get(p) || boxes.set(p, p.getBoundingClientRect()).get(p);
    const frac = clamp01((r.left - pb.left) / Math.max(1, pb.width));
    FX.lines.push({ top: r.top + y + frac * r.height, h: r.height, ws: [w], v: -1 });
  });
  FX.page.style.transform = tr;
  FX.measured = true;
  // espaço extra no fim da página para a última linha conseguir chegar à linha de leitura
  const main = $('#main');
  main.style.paddingBottom = '';
  const vh = innerHeight, l = FX.lines[FX.lines.length - 1];
  const max = document.documentElement.scrollHeight - vh;
  const extra = l ? Math.ceil(l.top + l.h * FX_BAND - vh * FX_LINE - max) : 0;
  if (extra > 0) main.style.paddingBottom = parseFloat(getComputedStyle(main).paddingBottom) + extra + 'px';
}
function fxFrame() {
  FX.raf = 0;
  if (!FX.page || !FX.page.isConnected) return;
  const vh = innerHeight, y = scrollY;
  // 1. crescimento: de FX_MIN até 1 ao longo de ~40% da altura da tela
  const g = easeOut(clamp01(y / (vh * .4)));
  const s = FX_MIN + (1 - FX_MIN) * g;
  FX.page.style.transform = s > .9995 || document.body.classList.contains('zr-open') ? '' : `scale(${s.toFixed(4)})`;
  // 2. leitura: as palavras acendem ao passar pela linha de leitura (FX_LINE da altura da tela)
  if (!FX.lines.length) return;
  if (!FX.measured) fxMeasure();
  const line = y + vh * FX_LINE;
  FX.lines.forEach(l => {
    const v = Math.round(easeOut(clamp01((line - l.top) / (l.h * FX_BAND))) * 50) / 50;
    if (v === l.v) return;
    l.v = v;
    const o = (.22 + .78 * v).toFixed(2);
    l.ws.forEach(w => { w.style.opacity = o; w.classList.toggle('lit', v > .7); });
  });
}
const fxTick = () => { if (!FX.raf) FX.raf = requestAnimationFrame(fxFrame); };
/* ---------- hero do início: a segunda linha troca de frase ----------
   as letras da frase atual caem (.out) e as da próxima entram quicando (.on); o CSS faz o movimento */
const HERO_MS = 2600;
let heroTimer = 0;
function heroInit() {
  clearInterval(heroTimer);
  const ws = [...document.querySelectorAll('.hero-w')];
  if (ws.length < 2) return;
  let i = 0;
  heroTimer = setInterval(() => {
    if (!ws[0].isConnected) { clearInterval(heroTimer); return; }
    if (document.hidden) return;
    const cur = ws[i], next = ws[i = (i + 1) % ws.length];
    cur.classList.replace('on', 'out');
    next.classList.add('on');
    setTimeout(() => cur.classList.remove('out'), 900);
  }, HERO_MS);
}

/* ---------- balão de fala do "sobre mim": troca de frase; o balão encolhe, troca o texto e volta pulando ---------- */
const BUBBLE_MS = 3800;
let bubbleTimer = 0;
function bubbleInit() {
  clearInterval(bubbleTimer);
  const b = document.querySelector('.ab-bubble[data-lines]');
  if (!b) return;
  let lines; try { lines = JSON.parse(b.dataset.lines); } catch { return; }
  if (lines.length < 2) return;
  let i = 0;
  bubbleTimer = setInterval(() => {
    if (!b.isConnected) { clearInterval(bubbleTimer); return; }
    if (document.hidden) return;
    b.classList.add('swap');
    setTimeout(() => { b.textContent = lines[i = (i + 1) % lines.length]; b.classList.remove('swap'); }, 220);
  }, BUBBLE_MS);
}

function fxInit() {
  heroInit();
  bubbleInit();
  if (FX.ro) FX.ro.disconnect();
  if ($('#main')) $('#main').style.paddingBottom = '';
  FX.page = null; FX.words = []; FX.lines = []; FX.measured = false;
  if (reduce) return;
  const page = $('#main .view > *');
  if (!page) return;
  FX.page = page;
  page.classList.add('fx-grow');
  document.querySelectorAll(FX_TEXT).forEach(p => {
    if (p.closest('.ab-top, .svc-tabs, .embeds, .z-grid, .zr, .card, .car, .alm-dlg, .ficha, .gfic, .skills, .contact') || !p.textContent.trim()) return;
    if (!p.querySelector('.rw')) fxSplit(p);
    p.classList.add('fx-read');
    FX.words.push(...p.querySelectorAll('.rw'));
  });
  if (FX.words.length) FX.lines = [{ top: 0, ws: [], v: -1 }]; // marca para medir no primeiro quadro
  // imagens carregando ou mudança de largura mexem nas linhas: mede de novo
  FX.ro = new ResizeObserver(() => { FX.measured = false; FX.lines.forEach(l => l.v = -1); fxTick(); });
  FX.ro.observe(page);
  fxFrame();
}
addEventListener('scroll', fxTick, { passive: true });
addEventListener('resize', () => { FX.measured = false; fxTick(); }, { passive: true });

/* ---------- rolagem suave da roda do mouse ----------
   a página persegue um alvo com interpolação rápida: começa na hora e assenta em ~0,3 s (suave, mas não "molenga").
   só a roda/trackpad passa por aqui; teclado, barra de rolagem, toque e scrollTo continuam nativos. */
const SS = { y: 0, target: 0, raf: 0, last: 0, wrote: -1 };
const SS_EASE = .18;  // fração da distância percorrida por quadro (60 fps); maior = mais "snappy"
const ssMax = () => document.documentElement.scrollHeight - innerHeight;
// a roda deve rolar um elemento interno (modal, lista com scroll próprio)? então não mexe
function ssInner(el, dy) {
  for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.nodeType !== 1) continue;
    const s = getComputedStyle(el), oy = s.overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
      if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
    }
  }
  return false;
}
function ssStep(t) {
  const dt = SS.last ? Math.min(64, t - SS.last) : 16.7;
  SS.last = t;
  const k = 1 - Math.pow(1 - SS_EASE, dt / 16.7);
  SS.y += (SS.target - SS.y) * k;
  if (Math.abs(SS.target - SS.y) < .5) SS.y = SS.target;
  SS.wrote = Math.round(SS.y);
  window.scrollTo(0, SS.y);
  if (SS.y !== SS.target) SS.raf = requestAnimationFrame(ssStep);
  else { SS.raf = 0; SS.last = 0; }
}
function ssStop() { if (SS.raf) cancelAnimationFrame(SS.raf); SS.raf = 0; SS.last = 0; }
if (!reduce && matchMedia('(pointer: fine)').matches) {
  addEventListener('wheel', e => {
    if (e.defaultPrevented || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (document.body.classList.contains('zr-open') || document.querySelector('dialog[open], .intro-ov')) return;
    if (ssInner(e.target, e.deltaY)) return;
    e.preventDefault();
    const d = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? innerHeight : 1);
    if (!SS.raf) SS.y = SS.target = scrollY;
    SS.target = Math.max(0, Math.min(ssMax(), SS.target + d));
    if (!SS.raf) SS.raf = requestAnimationFrame(ssStep);
  }, { passive: false });
  // rolagem vinda de outro lugar (teclado, barra, scrollTo da troca de página): para a animação e segue dali
  addEventListener('scroll', () => {
    if (SS.raf && Math.abs(scrollY - SS.wrote) > 2) { ssStop(); SS.y = SS.target = scrollY; }
  }, { passive: true });
}

/* ---------- contato: a palavra do título troca a cada CT_EVERY ms ----------
   a atual some num fade enquanto a próxima já aparece no lugar (sem tela vazia),
   e a largura desliza até o tamanho da nova */
const CT_EVERY = 2000;
function ctRoles() {
  const box = $('.ct-roles');
  if (!box || document.hidden) return;
  const ws = [...box.querySelectorAll('.ct-role')];
  const cur = ws.find(w => w.classList.contains('is-on'));
  const next = ws[(ws.indexOf(cur) + 1) % ws.length];
  if (!cur || cur === next) return;
  box.style.width = cur.offsetWidth + 'px';       // trava a largura atual para animar até a nova
  cur.classList.remove('is-on');                  // sai e entra ao mesmo tempo
  next.classList.add('is-on');
  box.style.width = next.offsetWidth + 'px';
}
if (!reduce) setInterval(ctRoles, CT_EVERY);

/* contato: copia o e-mail e troca o rótulo por "e-mail copiado!" por alguns segundos */
async function ctCopy(btn) {
  const mail = btn.dataset.email;
  try { await navigator.clipboard.writeText(mail); }
  catch {                                         // navegador sem a API (ou sem permissão): cópia à moda antiga
    const t = Object.assign(document.createElement('textarea'), { value: mail });
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(t); t.select();
    const ok = document.execCommand('copy');
    t.remove();
    if (!ok) { location.href = 'mailto:' + mail; return; } // não deu para copiar: abre o e-mail
  }
  btn.classList.add('is-copied');
  btn.querySelector('[aria-live]').textContent = btn.querySelector('.ct-ok').textContent + ' ' + mail;
  clearTimeout(btn._t);
  btn._t = setTimeout(() => { btn.classList.remove('is-copied'); btn.querySelector('[aria-live]').textContent = ''; }, 2200);
}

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
    if (sub && !D.pages[k]) {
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

  /* ---------- carrossel infinito do início ----------
     pos é o índice (fracionário) do cartão no destaque. arrastar move pos na hora; ao soltar,
     o embalo decide em qual cartão parar e uma mola leva até lá. parado, ele desliza devagar sozinho.
     cada cartão se posiciona pela distância até o destaque (carPose, em render.mjs):
     longe = menor, mais transparente e mais inclinado. */
  let cRaf = 0;
  function carousel() {
    cancelAnimationFrame(cRaf);
    const el = $('.car');
    if (!el) return;
    const els = [...el.querySelectorAll('.car-card')], n = els.length;
    const C = { pos: 0, target: 0, drag: null, vel: 0, hover: false, idle: performance.now(), last: 0, drift: false, center: 0 };
    const DRIFT = .14;      // cartões por segundo no deslize automático
    const WAIT = 2600;      // ms parado (sem arrastar nem mouse em cima) até voltar a deslizar
    const wrap = d => ((d % n) + n * 1.5) % n - n / 2; // distância mais curta no círculo, em [-n/2, n/2)
    const step = () => els[0].offsetWidth * .8;          // px de arraste para andar um cartão
    const touch = () => { C.idle = performance.now(); if (C.drift) { C.drift = false; C.target = Math.round(C.pos); } };

    const draw = () => {
      const cw = els[0].offsetWidth;
      let best = 0, bd = 9;
      els.forEach((c, i) => {
        const d = wrap(i - C.pos), p = carPose(d), a = Math.abs(d);
        if (a < bd) { bd = a; best = i; }
        c.style.transform = `translate(${(p.x * cw).toFixed(1)}px, ${(p.y * cw).toFixed(1)}px) rotate(${p.r.toFixed(2)}deg) scale(${p.s.toFixed(3)})`;
        c.style.opacity = p.a.toFixed(3);
        c.style.setProperty('--v', p.v.toFixed(3));
        c.style.zIndex = 100 - Math.round(a * 10);
        c.style.visibility = p.o < .02 ? 'hidden' : '';
      });
      if (best !== C.center) {
        els[C.center].tabIndex = -1;
        els[best].tabIndex = 0;
        C.center = best;
      }
      el.classList.toggle('settled', !C.drag && Math.abs(C.pos - Math.round(C.pos)) < .02);
    };

    const loop = now => {
      const dt = Math.min(.05, (now - (C.last || now)) / 1e3);
      C.last = now;
      if (!C.drag) {
        if (!reduce && !C.hover && !document.hidden && now - C.idle > WAIT) C.drift = true;
        if (C.drift) { C.pos += DRIFT * dt; C.target = C.pos; }
        else C.pos += (C.target - C.pos) * (1 - Math.exp(-dt * (reduce ? 60 : 9)));
      }
      draw();
      cRaf = requestAnimationFrame(loop);
    };

    el.onpointerdown = e => {
      if (e.button) return;
      touch();
      C.drag = { id: e.pointerId, x0: e.clientX, x: e.clientX, t: performance.now(), pos0: C.pos, moved: 0 };
      C.vel = 0;
    };
    el.onpointermove = e => {
      const g = C.drag;
      if (!g || g.id !== e.pointerId) return;
      const now = performance.now(), dx = e.clientX - g.x;
      g.moved = Math.max(g.moved, Math.abs(e.clientX - g.x0));
      if (g.moved > 6 && !el.classList.contains('drag')) {
        try { el.setPointerCapture(e.pointerId); } catch (err) { }
        el.classList.add('drag');
      }
      const v = -dx / step() / Math.max(1, now - g.t) * 1e3; // cartões por segundo
      C.vel = C.vel * .7 + v * .3;
      g.x = e.clientX; g.t = now;
      C.pos = g.pos0 - (e.clientX - g.x0) / step();
      C.target = C.pos;
    };
    const release = e => {
      const g = C.drag;
      if (!g || g.id !== e.pointerId) return;
      C.drag = null;
      el.classList.remove('drag');
      if (g.moved > 6) {
        // embalo: quanto mais rápido o gesto, mais cartões ele passa (no máximo 4)
        const fling = performance.now() - g.t > 90 ? 0 : Math.max(-4, Math.min(4, C.vel * .28));
        C.target = Math.round(C.pos + fling);
        C.dragged = true; // o click que vem depois do arraste não abre nada
      }
      touch();
    };
    el.onpointerup = release;
    el.onpointercancel = release;
    el.onpointerenter = e => { if (e.pointerType === 'mouse') { C.hover = true; touch(); } };
    el.onpointerleave = e => { if (e.pointerType === 'mouse') { C.hover = false; touch(); } };
    // clique: um cartão do lado vem para o destaque; o do destaque abre a página do jogo
    el.addEventListener('click', e => {
      const a = e.target.closest('.car-card');
      if (!a) return;
      const i = +a.dataset.i, d = wrap(i - C.pos);
      if (C.dragged || Math.abs(d) > .35) {
        e.preventDefault();
        e.stopPropagation();
        if (!C.dragged) { touch(); C.target = C.pos + d; }
      }
      C.dragged = false;
    }, true);
    el.onkeydown = e => {
      const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!k) return;
      e.preventDefault();
      touch();
      C.target = Math.round(C.target) + k;
      els[((Math.round(C.target) % n) + n) % n].focus({ preventScroll: true });
    };
    el.addEventListener('focusin', touch);
    draw();
    cRaf = requestAnimationFrame(loop);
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
    document.body.classList.add('zr-open'); fxFrame(); // tira a escala do efeito de rolagem enquanto o leitor está aberto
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
    document.body.classList.remove('zr-open'); fxTick();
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

  function tlApply(sec) {
    const k = sec.querySelector('.tl-f[aria-pressed=true]').dataset.tl;
    const more = sec.querySelector('.tl-more');
    const open = !more || more.getAttribute('aria-expanded') === 'true';
    const max = more ? +more.dataset.max : Infinity;
    let n = 0;
    sec.querySelectorAll('.tl-it').forEach(it => {
      const match = k === 'all' || it.dataset.kind === k;
      it.hidden = !match || (!open && n >= max);
      if (match) n++;
    });
    sec.querySelectorAll('.tl-year').forEach(y => { y.hidden = !y.querySelector('.tl-it:not([hidden])'); });
    if (more) {
      more.hidden = open || n <= max;
      more.querySelector('small').textContent = n - max;
    }
  }

  /* ---------- carrosséis horizontais (render.mjs: slider) ----------
     rolagem nativa com encaixe (dedo e trackpad), arrastar com o mouse, setas e pontinhos;
     nas recomendações, "ler mais" só aparece quando o texto não cabe no card */
  function sliders() {
    document.querySelectorAll('.slider').forEach(el => {
      const tr = el.querySelector('.sl-track'), its = [...tr.children], dots = [...el.querySelectorAll('.sl-dots i')];
      const prev = el.querySelector('.sl-prev'), next = el.querySelector('.sl-next');
      const near = () => its.reduce((b, it, i) => Math.abs(it.offsetLeft - tr.scrollLeft) < Math.abs(its[b].offsetLeft - tr.scrollLeft) ? i : b, 0);
      const end = () => tr.scrollLeft >= tr.scrollWidth - tr.clientWidth - 2;
      // "ler mais" aberto num card que saiu da vista fecha sozinho: senão o card alto deixa um vão enorme embaixo dos outros
      const fecha = r => {
        const b = r.querySelector('.rec-more');
        r.classList.remove('open');
        if (b.dataset.open) { [b.textContent, b.dataset.l] = [b.dataset.l, b.textContent]; delete b.dataset.open; }
        tr.classList.toggle('has-open', !!tr.querySelector('.rec.open'));
      };
      const ui = () => {
        const i = end() ? its.length - 1 : near();
        dots.forEach((d, k) => d.classList.toggle('on', k === i));
        its.forEach((it, k) => { const r = it.querySelector('.rec.open'); if (r && k !== i) fecha(r); });
        prev.disabled = tr.scrollLeft < 2;
        next.disabled = end();
      };
      const goTo = i => tr.scrollTo({ left: its[Math.max(0, Math.min(its.length - 1, i))].offsetLeft, behavior: reduce ? 'auto' : 'smooth' });
      prev.onclick = () => goTo((end() ? its.length - 1 : near()) - 1);
      next.onclick = () => goTo(near() + 1);
      dots.forEach((d, k) => { d.onclick = () => goTo(k); });
      tr.addEventListener('scroll', ui, { passive: true });
      ui();

      // arrastar com o mouse (no toque, a rolagem nativa já faz isso)
      let g = null;
      tr.onpointerdown = e => {
        if (e.pointerType !== 'mouse' || e.button) return;
        g = { id: e.pointerId, x: e.clientX, s: tr.scrollLeft, moved: 0 };
      };
      tr.onpointermove = e => {
        if (!g) return;
        const dx = e.clientX - g.x;
        g.moved = Math.max(g.moved, Math.abs(dx));
        if (g.moved > 6 && !tr.classList.contains('drag')) { tr.classList.add('drag'); tr.setPointerCapture(g.id); }
        if (tr.classList.contains('drag')) tr.scrollLeft = g.s - dx;
      };
      const up = () => {
        if (!g) return;
        const s0 = g.s, dir = Math.sign(tr.scrollLeft - s0), dragged = tr.classList.contains('drag');
        g = null;
        if (!dragged) return;
        tr.classList.remove('drag');
        tr.dataset.dragged = '1';
        setTimeout(() => { delete tr.dataset.dragged; });
        // solta: mesmo num arraste curto, anda um card na direção do arraste
        let i = near();
        if (dir > 0 && its[i].offsetLeft <= s0 + 2) i++;
        if (dir < 0 && its[i].offsetLeft >= s0 - 2) i--;
        goTo(i);
      };
      tr.onpointerup = up;
      tr.onpointercancel = up;
      tr.addEventListener('click', e => { if (tr.dataset.dragged) { e.preventDefault(); e.stopPropagation(); } }, true);
      tr.addEventListener('dragstart', e => e.preventDefault());

      el.querySelectorAll('.rec').forEach(r => {
        const t = r.querySelector('.rec-t'), b = r.querySelector('.rec-more');
        b.hidden = t.scrollHeight <= t.clientHeight + 2;
        b.onclick = () => {
          if (r.classList.contains('open')) return fecha(r);
          r.classList.add('open');
          b.dataset.open = '1';
          tr.classList.add('has-open');
          [b.textContent, b.dataset.l] = [b.dataset.l, b.textContent];
        };
      });
    });
  }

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
    carousel();
    sliders();
    tabs();
    guia();
    zines();
    agendaInit();
  fxInit();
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

  function menuOpen(on) {
    document.body.classList.toggle('menu', on);
    const b = $('#menu-btn');
    if (b) b.setAttribute('aria-expanded', on);
  }
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.classList.contains('menu')) { menuOpen(false); $('#menu-btn')?.focus(); }
  });

  /* ---------- eventos (delegados, funcionam depois de cada troca de página) ---------- */
  document.addEventListener('click', e => {
    // menu do celular: o botão abre e fecha o painel; tocar fora dele fecha
    const mb = e.target.closest('#menu-btn');
    if (mb) { menuOpen(!document.body.classList.contains('menu')); return; }
    if (document.body.classList.contains('menu') && !e.target.closest('#nav')) menuOpen(false);
    const theme = e.target.closest('.theme-btn');
    if (theme) {
      const r = document.documentElement;
      const n = r.dataset.theme === 'dark' ? 'light' : 'dark';
      r.dataset.theme = n;
      store.set('theme', n);
      return;
    }
    const cp = e.target.closest('.ct-copy');
    if (cp) { ctCopy(cp); return; }
    if (e.target.closest('.ct-top')) { window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); return; }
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
    // linha do tempo das participações: filtra por tipo, mostra só os primeiros até "carregar mais"
    // e esconde os anos que ficam vazios
    const tf = e.target.closest('.tl-f');
    if (tf) {
      const sec = tf.closest('.tl-sec');
      sec.querySelectorAll('.tl-f').forEach(c => c.setAttribute('aria-pressed', c === tf));
      tlApply(sec);
      return;
    }
    const tm = e.target.closest('.tl-more');
    if (tm) {
      const sec = tm.closest('.tl-sec');
      const before = sec.querySelectorAll('.tl-it:not([hidden])').length;
      tm.setAttribute('aria-expanded', 'true');
      tlApply(sec);
      // o foco vai para o primeiro item que apareceu (teclado e leitor de tela seguem dali)
      const first = sec.querySelectorAll('.tl-it:not([hidden])')[before];
      const link = first && first.querySelector('a');
      if (link) link.focus({ preventScroll: true });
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
  carousel();
  sliders();
  tabs();
  guia();
  zines();
  agendaInit();
  fxInit();
}
