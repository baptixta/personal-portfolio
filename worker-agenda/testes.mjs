/* testes do agendamento, com o Google e o Turnstile simulados:  node --test worker-agenda/testes.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { livres, diaDe } from './src/horarios.mjs';
import worker, { Fila, limpar } from './src/index.js';

const H = 36e5, brt = s => Date.parse(s + ':00-03:00');
const AGORA = brt('2027-01-04T10:10'); // segunda
const hora = ms => new Date(ms - 3 * H).toISOString().slice(0, 16);
const ver = (x = {}) => livres({ agora: AGORA, dur: 30, ocupados: [], ...x }).map(hora);
const ocupa = (a, b) => [{ start: new Date(brt(a)).toISOString(), end: new Date(brt(b)).toISOString() }];

test('24h de antecedência, 30 dias à frente, só seg. a sex., das 9h às 18h', () => {
  const h = ver();
  assert.equal(h[0], '2027-01-05T10:30');
  assert.ok(h.at(-1) <= '2027-02-03T10:10');
  assert.ok(h.every(x => ![0, 6].includes(new Date(x + 'Z').getUTCDay())));
  const dia = h.filter(x => x.startsWith('2027-01-06'));
  assert.equal(dia[0].slice(11), '09:00');
  assert.equal(dia.at(-1).slice(11), '17:30');
  assert.equal(ver({ dur: 45 }).filter(x => x.startsWith('2027-01-06')).at(-1).slice(11), '17:00');
});
test('compromisso bloqueia o horário com 15 min de respiro', () => {
  const h = ver({ ocupados: ocupa('2027-01-06T11:00', '2027-01-06T12:00') }).filter(x => x.startsWith('2027-01-06')).map(x => x.slice(11));
  for (const x of ['10:30', '11:00', '11:30', '12:00']) assert.ok(!h.includes(x), x);
  assert.ok(h.includes('10:00') && h.includes('12:30'));
});
test('dia inteiro ocupado e máximo de 2 calls por dia', () => {
  assert.ok(!ver({ ocupados: ocupa('2027-01-06T00:00', '2027-01-07T00:00') }).some(x => x.startsWith('2027-01-06')));
  const c = brt('2027-01-06T09:00');
  assert.ok(ver({ calls: [c] }).some(x => x.startsWith('2027-01-06')));
  assert.ok(!ver({ calls: [c, c + 5 * H] }).some(x => x.startsWith('2027-01-06')));
});
test('fuso com horário de verão', () => {
  assert.equal(diaDe(Date.parse('2027-07-01T03:30:00Z'), 'America/New_York'), '2027-06-30');
});
test('dados do formulário', () => {
  const ok = { inicio: '2027-01-06T12:00:00Z', dur: 30, nome: 'Ana', email: 'Ana@x.com', assunto: 'ajuda <b>aqui</b>', link: 'x.itch.io/jogo' };
  assert.equal(limpar(ok).link, 'https://x.itch.io/jogo');
  assert.ok(!/[<>]/.test(limpar(ok).assunto));
  for (const ruim of [{ email: 'a@b' }, { email: 'a@b.com,c@d.com' }, { dur: 45 }, { dur: 60 }, { nome: '' }, { inicio: 'x' }, { link: 'javascript:alert(1)' }]) assert.equal(limpar({ ...ok, ...ruim }), null, JSON.stringify(ruim));
});

// ---------- API ----------
function ambiente() {
  const eventos = [], g = { erro: false, avisos: [], espera: [], resposta: 'ok' };
  const env = { ORIGENS: 'https://baptixta.com', AGENDAS: 'outra@x.com', TURNSTILE_SECRET: 's' };
  const fila = new Fila({}, env);
  env.FILA = { idFromName: x => x, get: () => ({ fetch: (u, i) => fila.fetch(new Request(u, i)) }) };
  globalThis.fetch = async (url, init) => {
    url = String(url);
    const R = x => new Response(JSON.stringify(x));
    if (url.includes('siteverify')) return R({ success: init.body.get('response') === 'humano' });
    if (url.includes('script.google')) { g.avisos.push(JSON.parse(init.body)); return new Response(g.resposta); }
    if (url.includes('/token')) return R({ access_token: 't', expires_in: 3600 });
    await new Promise(r => setTimeout(r, 5));
    if (url.includes('/freeBusy')) return R({ calendars: {
      primary: { busy: eventos.map(e => ({ start: e.start.dateTime, end: e.end.dateTime })) },
      'outra@x.com': g.erro ? { errors: [{ reason: 'notFound' }], busy: [] } : { busy: [] } } });
    if (init.method === 'POST') { const e = { ...JSON.parse(init.body), hangoutLink: 'https://meet.google.com/abc' }; eventos.push(e); return R(e); }
    return R({ items: eventos });
  };
  const pede = (corpo, origin = 'https://baptixta.com') => worker.fetch(new Request('https://w/?dur=30', { method: corpo ? 'POST' : 'GET', headers: { origin }, body: corpo && JSON.stringify(corpo) }), env, { waitUntil: x => g.espera.push(x) });
  return { eventos, g, pede, env };
}
const pessoa = (inicio, email = 'ana@x.com') => ({ inicio, dur: 30, nome: 'Ana', email, assunto: 'preciso de ajuda', turnstile: 'humano' });

test('API: vê, marca, e o horário some', async () => {
  const { pede, eventos } = ambiente();
  const h = (await (await pede()).json()).horarios;
  const r = await (await pede(pessoa(h[3]))).json();
  assert.equal(r.ok, true);
  assert.equal(r.meet, 'https://meet.google.com/abc');
  assert.equal(eventos[0].attendees[0].email, 'ana@x.com');
  assert.ok(!(await (await pede()).json()).horarios.includes(h[3]));
  assert.equal((await (await pede(pessoa(h[9]))).json()).erro, 'repetida');
});
test('API: duas pessoas no mesmo horário ao mesmo tempo, só uma marca', async () => {
  const { pede, eventos } = ambiente();
  const h = (await (await pede()).json()).horarios;
  const rs = await Promise.all(['a@x.com', 'b@x.com', 'c@x.com'].map(async e => (await pede(pessoa(h[3], e))).json()));
  assert.deepEqual(rs.map(r => r.ok ? 'ok' : r.erro).sort(), ['ocupado', 'ocupado', 'ok']);
  assert.equal(eventos.length, 1);
});
test('API: robô, origem estranha, horário inventado e agenda ilegível', async () => {
  const { pede, g, eventos } = ambiente();
  const h = (await (await pede()).json()).horarios;
  assert.equal((await pede({ ...pessoa(h[0]), turnstile: 'x' })).status, 403);
  assert.equal((await pede({ ...pessoa(h[0]), site: 'x' })).status, 403);
  assert.equal((await pede(null, 'https://outro.com')).status, 403);
  assert.equal((await (await pede(pessoa('2027-01-03T03:00:00Z'))).json()).erro, 'ocupado');
  console.error = () => {};
  g.erro = true;
  assert.equal((await pede()).status, 503);
  assert.equal(eventos.length, 0);
});

test('aviso por e-mail: vai só quando a call é marcada, e uma falha nele não desfaz a marcação', async () => {
  const { pede, g, env, eventos } = ambiente();
  env.AVISO_EMAIL_URL = 'https://script.google.com/macros/s/x/exec';
  const h = (await (await pede()).json()).horarios;
  await pede({ ...pessoa(h[0]), turnstile: 'x' });
  assert.equal(g.avisos.length, 0);
  await pede(pessoa(h[0]));
  await Promise.all(g.espera);
  assert.equal(g.avisos.length, 1);
  assert.equal(g.avisos[0].email, 'ana@x.com');
  for (const x of ['Ana (ana@x.com)', 'preciso de ajuda', 'https://meet.google.com/abc']) assert.ok(g.avisos[0].texto.includes(x), x);
  const erros = []; console.error = (...a) => erros.push(a.join(' '));
  g.resposta = '<html>erro</html>';
  const r = await (await pede(pessoa(h[8], 'b@x.com'))).json();
  await Promise.all(g.espera);
  assert.equal(r.ok, true);
  assert.equal(eventos.length, 2);
  assert.ok(erros.some(e => e.includes('aviso por e-mail')));
});
