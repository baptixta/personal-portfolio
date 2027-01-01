/* ---------- intro: conecte o controle para "ligar" o site ----------
   Uma tela escura pede para conectar o controle. O fio é uma corda com física (verlet) e a ponta
   segue o mouse (ou o dedo) até a porta do console. Ao encaixar, a tela liga, o logo aparece e a
   tela cresce até virar o próprio site. Toca sempre que o site é aberto (carregamento da página);
   html.intro (posto no <head> por build.mjs) esconde o site até a intro cobrir a tela. */

const root = document.documentElement;
const pt = !/^en/.test(root.lang);
const T = pt
  ? { screen: 'conecte o controle', hint: 'leve o fio até o console', skip: 'pular intro', kb: 'conectar o controle', label: 'introdução: conecte o controle ao console para entrar no site' }
  : { screen: 'plug in the controller', hint: 'bring the cable to the console', skip: 'skip intro', kb: 'plug in the controller', label: 'intro: plug the controller into the console to enter the site' };

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
};

// controle (silhueta com direcional e botões vazados), desenhado em 64 x 44
const PAD = 'M15 3h34c8 0 12.5 5.5 13.7 13.5l1.2 11.2C64.8 35.6 60.6 41 55 41c-4.2 0-6.6-2.3-8.4-5.6L44.8 32H19.2l-1.8 3.4C15.6 38.7 13.2 41 9 41 3.4 41-.8 35.6.1 27.7l1.2-11.2C2.5 8.5 7 3 15 3Z'
  + 'M15.5 13.5v4.5H11v5h4.5v4.5h5V23H25v-5h-4.5v-4.5Z'
  + 'M44.5 14.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6ZM51 20.6a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z';

export function startIntro() {
  // ---------- montagem ----------
  const ov = document.createElement('div');
  ov.className = 'intro-ov';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', T.label);
  const svg = el('svg', { class: 'intro-svg', 'aria-hidden': 'true' }, ov);
  const scene = el('g', {}, svg);
  // monitor
  const mon = el('g', { class: 'intro-mon' }, scene);
  const scr = el('rect', { class: 'intro-scr' }, mon);
  const flash = el('rect', { class: 'intro-flash' }, mon);
  const txt = el('text', { class: 'intro-txt', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, mon);
  txt.textContent = T.screen;
  const logo = el('image', { class: 'intro-logo', href: '/assets/logo.svg' }, mon);
  const frame = el('rect', { class: 'intro-frame' }, mon);
  // brilho suave em volta da porta: mostra onde encaixar o controle
  const grad = el('radialGradient', { id: 'intro-glow-g' }, el('defs', {}, svg));
  el('stop', { offset: '0' }, grad);
  el('stop', { offset: '1', 'stop-opacity': '0' }, grad);
  const glow = el('ellipse', { class: 'intro-glow', fill: 'url(#intro-glow-g)' }, scene);
  // console: barra com leds e a porta embaixo, no meio
  const con = el('g', { class: 'intro-con' }, scene);
  const conBody = el('rect', { class: 'intro-con-body' }, con);
  const leds = [0, 1, 2].map(() => el('circle', { class: 'intro-led' }, con));
  const port = el('rect', { class: 'intro-port' }, con);
  // fio, controle e plugue (o plugue fica por cima do fio)
  const cable = el('path', { class: 'intro-cable' }, scene);
  const ctl = el('g', { class: 'intro-ctl' }, scene);
  el('path', { d: PAD, 'fill-rule': 'evenodd' }, ctl);
  const plug = el('g', { class: 'intro-plug' }, scene);
  const plugBody = el('rect', {}, plug);
  const prongs = [el('rect', {}, plug), el('rect', {}, plug)];

  const hint = document.createElement('p');
  hint.className = 'intro-hint';
  hint.textContent = T.hint;
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.className = 'intro-skip';
  skip.textContent = T.skip;
  const kb = document.createElement('button'); // atalho de teclado: Enter conecta sozinho
  kb.type = 'button';
  kb.className = 'intro-kb';
  kb.setAttribute('aria-label', T.kb);
  ov.append(hint, kb, skip);
  document.body.appendChild(ov);

  // ---------- medidas (tudo em px da tela; o svg tem o tamanho da janela) ----------
  const G = {};
  function layout() {
    const vw = innerWidth, vh = innerHeight;
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    const W = Math.min(560, vw * .8, vh * .56), H = W * .675;
    const mx = vw / 2 - W / 2, my = Math.max(24, vh * .08);
    Object.assign(G, { vw, vh, W, H, mx, my, r: W * .035 });
    for (const n of [scr, flash, frame]) {
      n.setAttribute('x', mx); n.setAttribute('y', my);
      n.setAttribute('width', W); n.setAttribute('height', H);
      n.setAttribute('rx', G.r);
    }
    txt.setAttribute('x', vw / 2); txt.setAttribute('y', my + H / 2);
    const ls = H * .62;
    logo.setAttribute('width', ls); logo.setAttribute('height', ls);
    logo.setAttribute('x', vw / 2 - ls / 2); logo.setAttribute('y', my + H / 2 - ls / 2);
    // console
    const cw = W * .6, ch = W * .085, cx = vw / 2 - cw / 2, cy = my + H + W * .05;
    conBody.setAttribute('x', cx); conBody.setAttribute('y', cy);
    conBody.setAttribute('width', cw); conBody.setAttribute('height', ch);
    conBody.setAttribute('rx', ch * .22);
    leds.forEach((l, i) => {
      l.setAttribute('cx', cx + ch * .45 + i * ch * .36); l.setAttribute('cy', cy + ch * .42);
      l.setAttribute('r', ch * .1);
    });
    // plugue: corpo + dois pinos, apontando para +x a partir da ponta do fio
    G.pl = W * .075; G.pt = W * .048; G.pr = W * .028;
    // a porta tem a largura do plugue: encaixado, o corpo dele a preenche por inteiro
    const pw = G.pt, ph = W * .022, py = cy + ch - ph;
    port.setAttribute('x', vw / 2 - pw / 2); port.setAttribute('y', py);
    port.setAttribute('width', pw); port.setAttribute('height', ph); port.setAttribute('rx', ph * .3);
    glow.setAttribute('cx', vw / 2); glow.setAttribute('cy', cy + ch);
    glow.setAttribute('rx', W * .13); glow.setAttribute('ry', W * .09);
    plugBody.setAttribute('x', 0); plugBody.setAttribute('y', -G.pt / 2);
    plugBody.setAttribute('width', G.pl); plugBody.setAttribute('height', G.pt); plugBody.setAttribute('rx', G.pt * .22);
    prongs.forEach((p, i) => {
      p.setAttribute('x', G.pl - 1); p.setAttribute('y', (i ? 1 : -1) * G.pt * .2 - G.pt * .07);
      p.setAttribute('width', G.pr + 1); p.setAttribute('height', G.pt * .14); p.setAttribute('rx', G.pt * .05);
    });
    // onde o plugue fica encaixado: apontando para cima, com o corpo entrando até o topo da porta
    // (os pinos somem dentro do console e o espaço da porta fica todo da cor do console)
    G.dock = { x: vw / 2, y: py + G.pl };
    // controle no "chão"
    const ctw = W * .24, cth = ctw * 44 / 64;
    G.floor = vh - Math.max(10, vh * .02);
    const ctx = vw / 2 - ctw / 2, cty = Math.min(vh * .8, G.floor - cth - vh * .05);
    ctl.setAttribute('transform', `translate(${ctx} ${cty}) scale(${ctw / 64})`);
    G.anchor = { x: vw / 2, y: cty + cth * .08 };
    G.cable = Math.max(2.5, W * .024);
    cable.style.strokeWidth = G.cable;
    G.len = Math.hypot(G.dock.x - G.anchor.x, G.dock.y - G.anchor.y) * 1.22; // folga: encaixado, o fio faz só uma barriguinha
    G.snap = Math.max(36, W * .1);
    hint.style.top = ((cy + ch + cty) / 2 - 7).toFixed(0) + 'px'; // entre o console e o controle
  }

  // ---------- corda (verlet) ----------
  const N = 30;
  const X = new Float32Array(N), Y = new Float32Array(N), PX = new Float32Array(N), PY = new Float32Array(N);
  const GRAV = 2600, DAMP = .988, ITER = 24, DT = 1 / 120;
  let grab = -1, target = null, docked = false, dockT = 0, dockFrom = null, done = false, touched = false;

  function seed() { // fio largado no chão, saindo do controle para a direita
    const seg = G.len / (N - 1);
    for (let i = 0; i < N; i++) {
      const a = Math.min(i * seg, G.vw * .32);
      const x = G.anchor.x + a + Math.max(0, i * seg - G.vw * .32) * -.3;
      X[i] = PX[i] = x;
      Y[i] = PY[i] = G.anchor.y + i * 2;
    }
    for (let k = 0; k < 360; k++) step(); // deixa assentar antes de aparecer
  }
  function rescale(old) { // janela mudou de tamanho: leva a corda junto com o controle
    const s = G.W / old.W;
    for (let i = 0; i < N; i++) {
      X[i] = G.anchor.x + (X[i] - old.anchor.x) * s; Y[i] = G.anchor.y + (Y[i] - old.anchor.y) * s;
      PX[i] = X[i]; PY[i] = Y[i];
    }
  }

  function step() {
    const seg = G.len / (N - 1), floor = G.floor - G.cable / 2;
    for (let i = 1; i < N; i++) {
      if (i === grab || (docked && i === N - 1)) continue;
      const vx = (X[i] - PX[i]) * DAMP, vy = (Y[i] - PY[i]) * DAMP;
      PX[i] = X[i]; PY[i] = Y[i];
      X[i] += vx; Y[i] += vy + GRAV * DT * DT;
      if (Y[i] > floor) { Y[i] = floor; PX[i] = X[i] - vx * .5; } // atrito no chão
    }
    X[0] = G.anchor.x; Y[0] = G.anchor.y;
    // a ponta persegue o ponteiro com uma mola curta (não teletransporta quando o mouse entra na tela);
    // guardar a posição anterior mantém o embalo quando o ponteiro solta o fio
    if (grab > 0 && target) {
      PX[grab] = X[grab]; PY[grab] = Y[grab];
      X[grab] += (target.x - X[grab]) * .32; Y[grab] += (target.y - Y[grab]) * .32;
    }
    if (docked) {
      const k = Math.min(1, dockT), e = 1 - Math.pow(1 - k, 3);
      X[N - 1] = dockFrom.x + (G.dock.x - dockFrom.x) * e;
      Y[N - 1] = dockFrom.y + (G.dock.y - dockFrom.y) * e;
    }
    for (let it = 0; it < ITER; it++) {
      for (let i = 0; i < N - 1; i++) {
        const j = i + 1;
        const dx = X[j] - X[i], dy = Y[j] - Y[i], d = Math.hypot(dx, dy) || 1e-6;
        const diff = (d - seg) / d;
        const fi = i === 0 || i === grab ? 0 : 1;
        const fj = j === grab || (docked && j === N - 1) ? 0 : 1;
        const w = fi + fj;
        if (!w) continue;
        X[i] += dx * diff * fi / w; Y[i] += dy * diff * fi / w;
        X[j] -= dx * diff * fj / w; Y[j] -= dy * diff * fj / w;
      }
    }
  }

  // caminho suave pelos pontos (catmull-rom -> bézier)
  function draw() {
    let d = `M${X[0].toFixed(1)} ${Y[0].toFixed(1)}`;
    for (let i = 0; i < N - 1; i++) {
      const a = Math.max(0, i - 1), c = i + 1, e = Math.min(N - 1, i + 2);
      const c1x = X[i] + (X[c] - X[a]) / 6, c1y = Y[i] + (Y[c] - Y[a]) / 6;
      const c2x = X[c] - (X[e] - X[i]) / 6, c2y = Y[c] - (Y[e] - Y[i]) / 6;
      d += `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${X[c].toFixed(1)} ${Y[c].toFixed(1)}`;
    }
    cable.setAttribute('d', d);
    // o plugue segue a direção do último trecho do fio (encaixado: sempre para cima)
    const ang = docked ? -90 : Math.atan2(Y[N - 1] - Y[N - 3], X[N - 1] - X[N - 3]) * 180 / Math.PI;
    plug.setAttribute('transform', `translate(${X[N - 1].toFixed(1)} ${Y[N - 1].toFixed(1)}) rotate(${ang.toFixed(1)})`);
    // o botão de teclado (invisível até ganhar foco) fica em cima do plugue
    kb.style.transform = `translate(${(X[N - 1] - 28).toFixed(0)}px, ${(Y[N - 1] - 28).toFixed(0)}px)`;
  }

  let raf = 0, last = 0, acc = 0, idle = 0;
  function frameLoop(t) {
    raf = requestAnimationFrame(frameLoop);
    const dt = Math.min(.05, last ? (t - last) / 1000 : DT);
    last = t; acc += dt;
    if (docked) dockT += dt / .16;
    // dica: enquanto ninguém mexe, o plugue dá um pulinho de vez em quando
    if (!touched && !docked) {
      idle += dt;
      if (idle > 2.4) { idle = 0; PY[N - 1] = Y[N - 1] + G.W * .045; PX[N - 1] = X[N - 1] + G.W * .01; }
    }
    while (acc >= DT) { step(); acc -= DT; }
    if (grab === N - 1 && Math.hypot(X[N - 1] - G.dock.x, Y[N - 1] - G.dock.y) < G.snap) connect();
    draw();
  }

  // ---------- seguir o ponteiro ----------
  // mouse/caneta: a ponta do fio segue o ponteiro o tempo todo, sem clicar. Toque: segue o dedo enquanto encosta na tela.
  // se o ponteiro sai da janela (ou o dedo solta), o fio cai com o embalo que tinha
  const clampToCable = (x, y) => { // não deixa esticar o fio além do comprimento
    const max = G.len * .985, dx = x - G.anchor.x, dy = y - G.anchor.y, d = Math.hypot(dx, dy);
    return d > max ? { x: G.anchor.x + dx * max / d, y: G.anchor.y + dy * max / d } : { x, y };
  };
  const follow = e => {
    if (docked || done) return;
    grab = N - 1; touched = true;
    target = clampToCable(e.clientX, e.clientY);
    ov.classList.add('is-follow');
    hint.classList.add('is-hidden');
  };
  const release = () => {
    if (grab < 0) return;
    grab = -1; target = null;
    ov.classList.remove('is-follow');
    // soltou pertinho da porta (comum no toque): encaixa mesmo assim
    if (Math.hypot(X[N - 1] - G.dock.x, Y[N - 1] - G.dock.y) < G.snap * 1.8) connect();
  };
  ov.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' && !e.buttons && e.pressure === 0) return;
    follow(e);
  });
  ov.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    if (e.pointerType === 'touch') { e.preventDefault(); ov.setPointerCapture(e.pointerId); }
    follow(e);
  });
  ov.addEventListener('pointerup', e => { if (e.pointerType === 'touch') release(); });
  ov.addEventListener('pointercancel', release);
  ov.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') release(); });
  ov.addEventListener('wheel', e => e.preventDefault(), { passive: false }); // a página não rola por trás

  // ---------- encaixou: liga a tela e entra no site ----------
  function connect() {
    if (docked) return;
    docked = true; dockT = 0; dockFrom = { x: X[N - 1], y: Y[N - 1] };
    grab = -1; target = null;
    ov.classList.remove('is-follow');
    hint.classList.add('is-hidden');
    kb.disabled = true;
    if (navigator.vibrate) try { navigator.vibrate(18); } catch (e) { }
    setTimeout(() => ov.classList.add('is-plugged'), 150);  // console sacode e os leds acendem
    setTimeout(() => ov.classList.add('is-on'), 400);       // a tela liga: flash e logo
    setTimeout(enter, 1550);                                // a tela cresce até virar o site
  }
  function enter() {
    // a tela (já na cor de fundo do site) cresce até ocupar a janela inteira; o resto some
    ov.classList.add('is-zoom');
    const from = { x: G.mx, y: G.my, w: G.W, h: G.H, r: G.r }, t0 = performance.now(), D = 720;
    const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const grow = now => {
      const k = Math.min(1, (now - t0) / D), e = ease(k);
      const x = from.x * (1 - e), y = from.y * (1 - e);
      const w = from.w + (innerWidth - from.w) * e, h = from.h + (innerHeight - from.h) * e;
      scr.setAttribute('x', x); scr.setAttribute('y', y);
      scr.setAttribute('width', w); scr.setAttribute('height', h);
      scr.setAttribute('rx', from.r * (1 - e));
      if (k > .45) ov.classList.add('is-out'); // da metade em diante a tela já vai deixando o site aparecer
      if (k < 1) requestAnimationFrame(grow); else finish();
    };
    requestAnimationFrame(grow);
  }
  function finish() {
    if (done) return;
    done = true;
    root.classList.remove('intro', 'intro-lock');   // site visível e rolagem liberada
    ov.classList.add('is-out');                     // a tela, já do tamanho da janela, se desfaz por cima do site
    setTimeout(() => { cancelAnimationFrame(raf); removeEventListener('resize', onResize); removeEventListener('keydown', onKey); ov.remove(); }, 600);
  }
  skip.addEventListener('click', finish);
  kb.addEventListener('click', () => { touched = true; connect(); });
  const onKey = e => { if (e.key === 'Escape') finish(); };
  addEventListener('keydown', onKey);
  const onResize = () => { const old = { W: G.W, anchor: { ...G.anchor } }; layout(); if (!docked) rescale(old); };
  addEventListener('resize', onResize);

  layout();
  seed();
  draw();
  raf = requestAnimationFrame(frameLoop);
  requestAnimationFrame(() => ov.classList.add('is-in'));
  // apareceu: não toca mais hoje, mesmo se a pessoa pular ou recarregar (quem confere é o <head>, em build.mjs)
  try { localStorage.setItem('intro', new Date().toDateString()); } catch (e) { }
  // com a intro já cobrindo a tela, o site é desenhado por baixo agora (e não na saída, onde travaria a animação);
  // a rolagem continua presa por html.intro-lock até o fim
  root.classList.add('intro-lock');
  setTimeout(() => root.classList.remove('intro'), 450);
  ov.tabIndex = -1; // foco no diálogo; Tab leva ao atalho do plugue e ao "pular intro"
  ov.focus({ preventScroll: true });
}
