/* regras dos horários das calls. funções puras: recebem "agora" e os períodos ocupados, devolvem os inícios livres */
const MIN = 60e3, DIA = 864e5;

export const REGRAS = {
  fuso: 'America/Sao_Paulo',
  dias: [1, 2, 3, 4, 5],   // segunda a sexta
  abre: 9 * 60,            // em minutos do dia, no fuso acima
  fecha: 18 * 60,          // a call precisa terminar até aqui
  passo: 30,
  duracoes: [30],          // em minutos; a primeira é a padrão
  antecedencia: DIA,
  ate: 30 * DIA,
  intervalo: 15 * MIN,     // respiro antes e depois de cada compromisso
  maxPorDia: 2
};

const partes = new Map();
const fmt = fuso => {
  if (!partes.has(fuso)) partes.set(fuso, new Intl.DateTimeFormat('en-CA', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  return partes.get(fuso);
};
// diferença entre o relógio do fuso e o UTC naquele instante
const desvio = (ms, fuso) => {
  const p = Object.fromEntries(fmt(fuso).formatToParts(ms).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
};
// "AAAA-MM-DD" do instante, no fuso
export const diaDe = (ms, fuso = REGRAS.fuso) => new Date(ms + desvio(ms, fuso)).toISOString().slice(0, 10);

/* ocupados: [{ start, end }] · calls: inícios das calls já marcadas pelo site (para o máximo por dia) */
export function livres({ agora, dur, ocupados, calls = [], R = REGRAS }) {
  const de = agora + R.antecedencia, ate = agora + R.ate;
  const cheios = ocupados.map(o => [Date.parse(o.start) - R.intervalo, Date.parse(o.end) + R.intervalo]);
  const porDia = new Map();
  calls.forEach(c => { const d = diaDe(c, R.fuso); porDia.set(d, (porDia.get(d) || 0) + 1); });
  const out = [];
  for (let d = Date.parse(diaDe(de, R.fuso)); d <= Date.parse(diaDe(ate, R.fuso)); d += DIA) {
    const dia = new Date(d);
    if (!R.dias.includes(dia.getUTCDay()) || (porDia.get(dia.toISOString().slice(0, 10)) || 0) >= R.maxPorDia) continue;
    for (let m = R.abre; m + dur <= R.fecha; m += R.passo) {
      const parede = d + m * MIN, ini = parede - desvio(parede, R.fuso), fim = ini + dur * MIN;
      if (ini >= de && ini <= ate && !cheios.some(([a, b]) => ini < b && fim > a)) out.push(ini);
    }
  }
  return out;
}
