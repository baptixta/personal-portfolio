/* ---------- agendar: calendário, formulário e confirmação (/agendar/horario/) ----------
   o HTML vem de render.mjs (agenda); os horários livres vêm do worker-agenda. tudo no fuso de quem visita.
   três telas no mesmo lugar: escolher (pick), preencher (form) e pronto (ok) */
const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
const pad = n => String(n).padStart(2, '0');
const chave = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const mesDe = k => k.slice(0, 7);

export function agendaInit() {
  const box = document.querySelector('.ag');
  if (!box) return;
  const $ = s => box.querySelector(s);
  const { api, sitekey, lang, t } = JSON.parse(box.dataset.cfg);
  const fmt = (d, o) => new Intl.DateTimeFormat(lang, o).format(d);
  const hora = d => fmt(d, { hour: '2-digit', minute: '2-digit' });
  const longo = d => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
  let dur = 30, dias = new Map(), dia = '', mes = '', inicio = null, pedido = 0, ts = null, tsToken = '';

  const tela = n => box.querySelectorAll('[data-tela]').forEach(e => { e.hidden = e.dataset.tela !== n; });
  const aviso = (el, msg) => { el.textContent = msg || ''; el.hidden = !msg; };

  async function carregar(manter) {
    const n = ++pedido;
    const st = $('.ag-status');
    $('.ag-cal').hidden = true; $('.ag-retry').hidden = true;
    st.hidden = false; st.firstElementChild.textContent = t.loading; st.classList.add('wait');
    let d = null;
    try {
      const r = await fetch(`${api}?dur=${dur}`, { signal: AbortSignal.timeout(20000) });
      d = await r.json();
    } catch (e) { }
    if (n !== pedido || !box.isConnected) return;
    st.classList.remove('wait');
    if (!d || !d.ok) { st.firstElementChild.textContent = (d && d.erro === 'limite' && t.errors.limite) || t.down; $('.ag-retry').hidden = false; return; }
    dias = new Map();
    d.horarios.forEach(h => { const x = new Date(h), k = chave(x); dias.has(k) || dias.set(k, []); dias.get(k).push(x); });
    if (!dias.size) { st.firstElementChild.textContent = t.none; return; }
    st.hidden = true; $('.ag-cal').hidden = false;
    if (!manter || !dias.has(dia)) dia = [...dias.keys()][0];
    mes = mesDe(dia);
    desenhar();
  }

  function desenhar() {
    const [a, m] = mes.split('-').map(Number), ks = [...dias.keys()];
    $('.ag-mes').textContent = fmt(new Date(a, m - 1, 1), { month: 'long', year: 'numeric' });
    $('[data-mes="-1"]').disabled = mes <= mesDe(ks[0]);
    $('[data-mes="1"]').disabled = mes >= mesDe(ks[ks.length - 1]);
    const vazios = new Date(a, m - 1, 1).getDay(), total = new Date(a, m, 0).getDate();
    let h = '<span></span>'.repeat(vazios);
    for (let i = 1; i <= total; i++) {
      const k = `${mes}-${pad(i)}`;
      h += dias.has(k)
        ? `<button type="button" class="ag-d" data-dia="${k}" aria-pressed="${k === dia}" aria-label="${longo(new Date(a, m - 1, i))}">${i}</button>`
        : `<span class="ag-d off">${i}</span>`;
    }
    $('.ag-dias').innerHTML = h;
    const hs = dias.get(dia) || [];
    $('.ag-dia').textContent = hs.length ? longo(hs[0]) : '';
    $('.ag-horas').innerHTML = hs.map(x => `<button type="button" class="ag-h" data-h="${x.toISOString()}">${hora(x)}</button>`).join('');
  }

  function escolher(iso) {
    inicio = new Date(iso);
    const fim = new Date(+inicio + dur * 60e3);
    box.querySelectorAll('.ag-quando').forEach(e => { e.innerHTML = `<strong>${longo(inicio)}</strong><span>${hora(inicio)} – ${hora(fim)} · ${dur} ${t.min}</span>`; });
    aviso($('.ag-erro'));
    tela('form');
    subir();
    $('[name=nome]').focus({ preventScroll: true });
    robo();
  }
  const subir = () => { if (box.getBoundingClientRect().top < 0) window.scrollTo(0, 0); };

  // Turnstile: só carrega quando a pessoa chega ao formulário
  function robo() {
    tsToken = '';
    if (ts !== null) { window.turnstile.reset(ts); return; }
    const render = () => {
      if (!box.isConnected || ts !== null) return;
      ts = window.turnstile.render($('.ag-ts'), {
        sitekey, language: lang.toLowerCase(), size: 'flexible', theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
        callback: x => { tsToken = x; }, 'expired-callback': () => { tsToken = ''; }, 'error-callback': () => { tsToken = ''; }
      });
    };
    if (window.turnstile) return render();
    window.agendaTurnstile = render;
    if (document.querySelector('script[data-agenda-ts]')) return;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=agendaTurnstile';
    s.async = true; s.dataset.agendaTs = '';
    document.head.append(s);
  }

  async function enviar(f) {
    const b = $('.ag-send'), v = Object.fromEntries(new FormData(f));
    if (b.disabled) return;
    if (!tsToken) { aviso($('.ag-erro'), t.errors.robo); return; }
    b.disabled = true; b.textContent = t.sending; aviso($('.ag-erro'));
    let d = null;
    try {
      const r = await fetch(api, {
        method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(40000),
        body: JSON.stringify({ nome: v.nome, email: v.email, link: v.link, assunto: v.assunto, site: v.site, inicio: inicio.toISOString(), dur, lang: lang.slice(0, 2), turnstile: tsToken })
      });
      d = await r.json();
    } catch (e) { }
    if (!box.isConnected) return;
    b.disabled = false; b.textContent = t.send;
    if (d && d.ok) {
      $('.ag-ok-t').textContent = t.doneText.replace('{email}', v.email.trim());
      f.reset(); tela('ok'); subir(); $('.ag-ok h2').focus({ preventScroll: true });
      return;
    }
    const erro = (d && d.erro) || 'fora';
    robo(); // cada verificação só vale para um envio
    if (erro === 'ocupado') { tela('pick'); aviso($('.ag-aviso'), t.errors.ocupado); subir(); carregar(true); return; }
    aviso($('.ag-erro'), t.errors[erro] || t.errors.fora);
  }

  box.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.dur) {
      if (+b.dataset.dur === dur) return;
      dur = +b.dataset.dur;
      box.querySelectorAll('[data-dur]').forEach(x => x.setAttribute('aria-pressed', x === b));
      carregar(true);
    } else if (b.dataset.mes) {
      const [a, m] = mes.split('-').map(Number), d = new Date(a, m - 1 + +b.dataset.mes, 1);
      mes = mesDe(chave(d));
      dia = [...dias.keys()].find(k => mesDe(k) === mes) || '';
      desenhar();
    } else if (b.dataset.dia) {
      dia = b.dataset.dia; aviso($('.ag-aviso')); desenhar();
      $(`[data-dia="${dia}"]`).focus({ preventScroll: true });
    } else if (b.dataset.h) { aviso($('.ag-aviso')); escolher(b.dataset.h); }
    else if (b.matches('.ag-change')) { tela('pick'); subir(); $(`[data-dia="${dia}"]`)?.focus({ preventScroll: true }); }
    else if (b.matches('.ag-retry')) carregar();
  });
  $('form').addEventListener('submit', e => { e.preventDefault(); enviar(e.target); });

  const off = fmt(new Date(), { timeZoneName: 'shortOffset' }).split(' ').pop();
  $('.ag-tz').textContent = `${t.tz}: ${fuso.split('/').pop().replace(/_/g, ' ')} (${off})`;
  carregar();
}
