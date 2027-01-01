/* liga o worker-agenda ao Google Agenda. rode uma vez (e de novo se trocar de conta ou de agendas):
     cd worker-agenda && npx wrangler@4.172.1 deploy      (antes, para o Worker existir)
     node autorizar.mjs
   pede as chaves aqui no terminal, abre o navegador para você autorizar com a conta principal, confere se todas
   as agendas podem ser lidas e guarda tudo como segredo no Cloudflare. nada é gravado no computador nem no repo. */
import http from 'node:http';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';

// só o necessário: ver livre/ocupado e criar eventos nas agendas da própria conta
const ESCOPOS = ['calendar.events.freebusy', 'calendar.events.owned'].map(s => 'https://www.googleapis.com/auth/' + s);
const WRANGLER = 'wrangler@4.172.1'; // roda em Node 22.14; as mais novas pedem 22.19
const aqui = new URL('.', import.meta.url).pathname;

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const linhas = rl[Symbol.asyncIterator]();
let oculto = false;
const eco = rl._writeToOutput && rl._writeToOutput.bind(rl);
if (eco) rl._writeToOutput = s => { if (!oculto) eco(s); };
async function pergunta(texto, segredo) {
  process.stdout.write(texto);
  oculto = !!segredo;
  const { value = '' } = await linhas.next();
  if (segredo) process.stdout.write('\n');
  oculto = false;
  return value.trim();
}
const sai = msg => { console.error('\n✗ ' + msg); process.exit(1); };

function autoriza(id) {
  const verif = randomBytes(48).toString('base64url'), state = randomBytes(16).toString('hex');
  return new Promise((ok, erro) => {
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/' || u.searchParams.get('state') !== state) { res.writeHead(404).end(); return; }
      const code = u.searchParams.get('code');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
      res.end(`<meta charset="utf-8"><p style="font:20px sans-serif;padding:40px">${code ? 'Pronto! Pode fechar esta aba e voltar ao terminal.' : 'A autorização foi cancelada.'}</p>`);
      srv.close();
      code ? ok({ code, verif, volta }) : erro(new Error('autorização cancelada no navegador'));
    });
    let volta;
    srv.listen(0, '127.0.0.1', () => {
      volta = `http://127.0.0.1:${srv.address().port}`;
      const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: id, redirect_uri: volta, response_type: 'code', scope: ESCOPOS.join(' '), access_type: 'offline', prompt: 'consent select_account',
        state, code_challenge: createHash('sha256').update(verif).digest('base64url'), code_challenge_method: 'S256'
      });
      console.log('\nabrindo o navegador. entre com a sua conta PRINCIPAL. se não abrir, copie este endereço:\n' + url + '\n');
      spawn('open', [url], { stdio: 'ignore' }).on('error', () => {});
    });
  });
}

const guarda = (nome, valor) => new Promise((ok, erro) => {
  const p = spawn('npx', ['--yes', WRANGLER, 'secret', 'put', nome], { cwd: aqui, stdio: ['pipe', 'ignore', 'inherit'] });
  p.on('error', erro);
  p.on('close', c => c ? erro(new Error(`o Cloudflare não aceitou ${nome}`)) : (console.log('  ✓ ' + nome), ok()));
  p.stdin.end(valor);
});

try {
  const id = await pergunta('Client ID do Google: ');
  const secret = await pergunta('Client secret do Google (não aparece ao colar): ', true);
  if (!/\.apps\.googleusercontent\.com$/.test(id) || !secret) sai('o Client ID termina em .apps.googleusercontent.com, e o secret não pode ficar vazio.');
  const agendas = (await pergunta('e-mails das OUTRAS contas que bloqueiam horários, separados por vírgula: ')).split(',').map(s => s.trim()).filter(Boolean);
  const turnstile = await pergunta('Secret key do Turnstile (não aparece; Enter só se ela já estiver guardada no Worker): ', true);

  const { code, verif, volta } = await autoriza(id);
  const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, code, code_verifier: verif, grant_type: 'authorization_code', redirect_uri: volta }) })).json();
  if (!t.refresh_token) sai('o Google não devolveu a autorização: ' + (t.error_description || t.error || 'sem refresh token'));
  if (ESCOPOS.some(e => !String(t.scope).split(' ').includes(e))) sai('faltou marcar as duas permissões na tela do Google. rode de novo e marque todas as caixas.');

  const ids = ['primary', ...agendas], agora = Date.now();
  const r = await (await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST', headers: { authorization: 'Bearer ' + t.access_token, 'content-type': 'application/json' },
    body: JSON.stringify({ timeMin: new Date(agora).toISOString(), timeMax: new Date(agora + 30 * 864e5).toISOString(), items: ids.map(i => ({ id: i })) })
  })).json();
  if (!r.calendars) sai('não consegui ler as agendas: ' + (r.error && r.error.message || 'sem resposta'));
  console.log('agendas, próximos 30 dias:');
  const ruins = ids.filter(i => {
    const c = r.calendars[i] || {}, mal = !c.busy || (c.errors || []).length > 0;
    console.log(`  ${mal ? '✗' : '✓'} ${i === 'primary' ? 'conta principal' : i}: ${mal ? 'sem acesso' : c.busy.length + ' períodos ocupados'}`);
    return mal;
  });
  if (ruins.length) sai('confira o e-mail e se a agenda foi compartilhada com a conta principal. nada foi guardado.');

  console.log('\nguardando no Cloudflare:');
  const segredos = { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, GOOGLE_REFRESH_TOKEN: t.refresh_token, ...(agendas.length && { AGENDAS: agendas.join(',') }), ...(turnstile && { TURNSTILE_SECRET: turnstile }) };
  for (const [n, v] of Object.entries(segredos)) await guarda(n, v);
  console.log(turnstile ? '\n✓ tudo ligado.' : '\n✓ Google ligado. sem a TURNSTILE_SECRET no Worker, ninguém consegue marcar: confira com  npx wrangler@4.172.1 secret list');
  process.exit(0);
} catch (err) { sai(err.message); }
