/* agendar chamada: mostra os horários livres e marca a call no Google Agenda.
   GET  /?dur=30   → { ok, horarios: [início em ISO] }   só horários livres: nenhum compromisso sai daqui
   POST /          → marca. anti-robô (campo isca, limite por IP, Turnstile), confere os dados e, numa fila
                     (uma marcação por vez), olha as agendas de novo antes de criar o evento com Meet e convite.
   os erros vão como código; os textos ficam em content/horario.json */
import { livres, REGRAS } from './horarios.mjs';
import { ocupados, calls, criar } from './google.mjs';

const MAX_CORPO = 8 * 1024;
const json = (dados, status, cors = {}) => new Response(JSON.stringify(dados), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors } });

export default {
  async fetch(req, env, ctx) {
    const origem = req.headers.get('origin') || '';
    const ok = (env.ORIGENS || '').split(',').map(s => s.trim()).filter(Boolean).includes(origem);
    const cors = ok ? { 'access-control-allow-origin': origem, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' } : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers: cors });
    if (!ok) return json({ ok: false, erro: 'origem' }, 403);
    try {
      if (req.method === 'GET') return await ver(req, env, cors);
      if (req.method === 'POST') return await marcar(req, env, ctx, cors);
      return json({ ok: false, erro: 'metodo' }, 405, cors);
    } catch (err) {
      console.error(err && err.stack || err);
      return json({ ok: false, erro: 'fora' }, 503, cors);
    }
  }
};

const passou = async (limite, req) => !limite || (await limite.limit({ key: req.headers.get('cf-connecting-ip') || 'sem-ip' })).success;

// agendas lidas com folga nas pontas, para o intervalo também valer ali
async function agenda(env, agora) {
  const de = agora, ate = agora + REGRAS.ate + 864e5;
  const [o, c] = await Promise.all([ocupados(env, de, ate), calls(env, de, ate)]);
  return { ocupados: o, calls: c };
}

async function ver(req, env, cors) {
  if (!(await passou(env.LIMITE_VER, req))) return json({ ok: false, erro: 'limite' }, 429, cors);
  const dur = +new URL(req.url).searchParams.get('dur') || REGRAS.duracoes[0];
  if (!REGRAS.duracoes.includes(dur)) return json({ ok: false, erro: 'dados' }, 400, cors);
  const agora = Date.now(), a = await agenda(env, agora);
  const h = livres({ agora, dur, ocupados: a.ocupados, calls: a.calls.map(c => c.ini) });
  return json({ ok: true, horarios: h.map(x => new Date(x).toISOString()) }, 200, cors);
}

async function marcar(req, env, ctx, cors) {
  if (!(await passou(env.LIMITE_MARCAR, req))) return json({ ok: false, erro: 'limite' }, 429, cors);
  const bruto = await req.text();
  if (bruto.length > MAX_CORPO) return json({ ok: false, erro: 'dados' }, 413, cors);
  let f;
  try { f = JSON.parse(bruto); } catch (err) { f = null; }
  if (!f || typeof f !== 'object') return json({ ok: false, erro: 'dados' }, 400, cors);
  // campo isca: invisível para pessoas, robôs preenchem
  if (f.site) return json({ ok: false, erro: 'robo' }, 403, cors);
  const p = limpar(f);
  if (!p) return json({ ok: false, erro: 'dados' }, 422, cors);
  if (!(await turnstile(f.turnstile, req.headers.get('cf-connecting-ip'), env))) return json({ ok: false, erro: 'robo' }, 403, cors);

  const fila = env.FILA.get(env.FILA.idFromName('unica'));
  const r = await fila.fetch('https://fila/', { method: 'POST', body: JSON.stringify(p) });
  const d = await r.json();
  // avisos para o Davi: se um falhar, a call continua marcada
  if (d.ok && env.AVISO_EMAIL_URL) ctx.waitUntil(avisoEmail(env.AVISO_EMAIL_URL, p, d.meet).catch(err => console.error('aviso por e-mail', err && err.message)));
  if (d.ok && env.DISCORD_WEBHOOK) ctx.waitUntil(discord(env.DISCORD_WEBHOOK, p).catch(err => console.error('discord', err && err.message)));
  return json(d, r.status, cors);
}

// uma linha, sem caracteres de controle nem < > (a descrição do Google Agenda aceita HTML)
const linha = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const bloco = (s, n) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);

export function limpar(f) {
  const p = {
    inicio: Date.parse(f.inicio), dur: +f.dur, lang: f.lang === 'en' ? 'en' : 'pt',
    nome: linha(f.nome, 80), email: linha(f.email, 160).toLowerCase(), link: linha(f.link, 300), assunto: bloco(f.assunto, 1500)
  };
  if (p.link && !/^https?:\/\//i.test(p.link)) p.link = 'https://' + p.link;
  try { if (p.link && !new URL(p.link).hostname.includes('.')) return null; } catch (err) { return null; }
  const valido = Number.isFinite(p.inicio) && REGRAS.duracoes.includes(p.dur) && p.nome.length > 1 && p.assunto.length > 4
    && /^[^\s@,;"]+@[^\s@,;"]+\.[^\s@,;".]{2,}$/.test(p.email);
  return valido ? p : null;
}

export class Fila {
  constructor(state, env) { this.env = env; this.vez = Promise.resolve(); }
  fetch(req) {
    const r = this.vez.then(async () => {
      try { return await reservar(await req.json(), this.env); }
      catch (err) { console.error(err && err.stack || err); return json({ ok: false, erro: 'fora' }, 503); }
    });
    this.vez = r.then(() => {}, () => {});
    return r;
  }
}

async function reservar(p, env) {
  const agora = Date.now(), a = await agenda(env, agora);
  if (a.calls.some(c => c.emails.includes(p.email))) return json({ ok: false, erro: 'repetida' }, 409);
  if (!livres({ agora, dur: p.dur, ocupados: a.ocupados, calls: a.calls.map(c => c.ini) }).includes(p.inicio)) return json({ ok: false, erro: 'ocupado' }, 409);
  const pt = p.lang === 'pt', hora = ms => ({ dateTime: new Date(ms).toISOString(), timeZone: REGRAS.fuso });
  const e = await criar(env, {
    summary: pt ? `call: ${p.nome} e Davi Baptixta` : `call: ${p.nome} and Davi Baptixta`,
    description: [
      pt ? 'conversa inicial sobre o seu jogo: você me conta do projeto e do que precisa, e a gente vê se faz sentido trabalhar junto.'
        : 'First conversation about your game: you tell me about the project and what you need, and we see if working together makes sense.',
      `${pt ? 'do que você precisa' : 'what you need'}:\n${p.assunto}`,
      p.link && `${pt ? 'link do jogo' : 'game link'}: ${p.link}`,
      pt ? 'precisa remarcar ou cancelar? é só responder ao e-mail do convite.' : 'Need to reschedule or cancel? Just reply to the invite e-mail.'
    ].filter(Boolean).join('\n\n'),
    start: hora(p.inicio), end: hora(p.inicio + p.dur * 60e3),
    attendees: [{ email: p.email, displayName: p.nome }],
    guestsCanInviteOthers: false,
    conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    extendedProperties: { private: { origem: 'agendar' } }
  });
  return json({ ok: true, inicio: new Date(p.inicio).toISOString(), dur: p.dur, meet: e.hangoutLink || '' }, 200);
}

async function turnstile(token, ip, env) {
  if (!env.TURNSTILE_SECRET || typeof token !== 'string' || !token || token.length > 2048) return false;
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const d = await r.json().catch(() => ({}));
  return d.success === true;
}

const quando = ms => new Intl.DateTimeFormat('pt-BR', { timeZone: REGRAS.fuso, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(ms);

/* aviso por e-mail, enviado pelo Google Apps Script (aviso-email.gs). responder ao aviso fala com quem marcou */
async function avisoEmail(url, p, meet) {
  const r = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      email: p.email,
      titulo: `call marcada: ${p.nome}, ${quando(p.inicio)}`,
      texto: [
        `quem: ${p.nome} (${p.email})`, `quando: ${quando(p.inicio)} · ${p.dur} min`, `do que precisa:\n${p.assunto}`,
        p.link && `link do jogo: ${p.link}`, meet && `Google Meet: ${meet}`, 'para falar com a pessoa, é só responder a este e-mail.'
      ].filter(Boolean).join('\n\n')
    })
  });
  // o Apps Script responde 200 até quando falha: só vale o "ok" do script
  const t = (await r.text()).trim();
  if (!r.ok || t !== 'ok') throw new Error(`apps script ${r.status}`);
}

/* aviso no Discord. o texto vem de quem marcou: nada de menções (@everyone) */
async function discord(webhook, p) {
  const r = await fetch(webhook, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      username: 'agenda', allowed_mentions: { parse: [] },
      embeds: [{ title: '📅 call marcada pelo site', color: 0xff2b58, description: p.assunto.slice(0, 1000), fields: [
        { name: 'quem', value: p.nome, inline: true }, { name: 'quando', value: `${quando(p.inicio)} · ${p.dur} min`, inline: true },
        ...(p.link ? [{ name: 'link', value: p.link }] : [])] }]
    })
  });
  if (!r.ok) throw new Error(`discord ${r.status}`);
}
