/* Google Agenda: só o necessário. livre/ocupado das agendas e criar a call na agenda principal */
const API = 'https://www.googleapis.com/calendar/v3';
let acesso = { token: '', ate: 0 };

async function token(env) {
  if (acesso.token && Date.now() < acesso.ate) return acesso.token;
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token' })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(`google token ${r.status} ${d.error || ''}`);
  acesso = { token: d.access_token, ate: Date.now() + (d.expires_in - 120) * 1000 };
  return acesso.token;
}

async function chama(env, caminho, corpo) {
  const r = await fetch(API + caminho, {
    method: corpo ? 'POST' : 'GET', signal: AbortSignal.timeout(10000),
    headers: { authorization: `Bearer ${await token(env)}`, 'content-type': 'application/json' },
    body: corpo && JSON.stringify(corpo)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`google ${caminho.split('?')[0]} ${r.status} ${d.error && d.error.message || ''}`);
  return d;
}

// períodos ocupados de todas as agendas, sem nome nem detalhe. se uma agenda não puder ser lida, falha:
// melhor não mostrar horários do que oferecer um que está ocupado
export async function ocupados(env, de, ate) {
  const ids = ['primary', ...String(env.AGENDAS || '').split(',').map(s => s.trim()).filter(Boolean)];
  const d = await chama(env, '/freeBusy', { timeMin: new Date(de).toISOString(), timeMax: new Date(ate).toISOString(), items: ids.map(id => ({ id })) });
  return ids.flatMap((id, i) => {
    const c = d.calendars && d.calendars[id];
    if (!c || (c.errors && c.errors.length)) throw new Error(`agenda ${i} não pôde ser lida: ${c ? c.errors[0].reason : 'sem resposta'}`);
    return c.busy || [];
  });
}

// calls futuras marcadas pelo site
export async function calls(env, de, ate) {
  const q = new URLSearchParams({ privateExtendedProperty: 'origem=agendar', singleEvents: 'true', maxResults: '250', timeMin: new Date(de).toISOString(), timeMax: new Date(ate).toISOString() });
  const d = await chama(env, `/calendars/primary/events?${q}`);
  return (d.items || []).filter(e => e.status !== 'cancelled' && e.start && e.start.dateTime)
    .map(e => ({ ini: Date.parse(e.start.dateTime), emails: (e.attendees || []).map(a => String(a.email).toLowerCase()) }));
}

export const criar = (env, evento) => chama(env, '/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all', evento);
