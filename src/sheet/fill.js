// Alça de preenchimento: repete, continua séries (1,2,3 / datas / "Item 1" / jan, fev...) e ajusta fórmulas.
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS3 = MONTHS.map((m) => m.slice(0, 3));
const DAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const DAYS3 = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const LISTS = [MONTHS, MONTHS3, DAYS, DAYS3];

function cycleList(s) {
  const low = s.toLowerCase();
  for (const L of LISTS) { const i = L.indexOf(low); if (i >= 0) return { L, i, cap: s[0] === s[0].toUpperCase() ? (s === s.toUpperCase() && s.length > 1 ? 'up' : 'cap') : 'low' }; }
  return null;
}
const applyCase = (s, cap) => (cap === 'up' ? s.toUpperCase() : cap === 'cap' ? s[0].toUpperCase() + s.slice(1) : s);

// src: valores brutos (na direção do preenchimento); n: quantos gerar depois deles (ou antes, se back)
export function series(src, n, back = false) {
  const out = [];
  const nums = src.every((v) => typeof v === 'number');
  if (nums && src.length >= 2) {
    // progressão linear pela média dos passos
    const step = (src.at(-1) - src[0]) / (src.length - 1);
    for (let k = 1; k <= n; k++) out.push(back ? src[0] - step * k : src.at(-1) + step * k);
    return back ? out.reverse() : out;
  }
  if (src.length === 1 && typeof src[0] === 'string') {
    const s = src[0];
    const cl = cycleList(s);
    if (cl) { for (let k = 1; k <= n; k++) { const j = ((cl.i + (back ? -k : k)) % cl.L.length + cl.L.length) % cl.L.length; out.push(applyCase(cl.L[j], cl.cap)); } return back ? out.reverse() : out; }
    const m = /^(.*?)(\d+)(\D*)$/.exec(s);
    if (m && !s.startsWith('=')) {
      for (let k = 1; k <= n; k++) { const v = +m[2] + (back ? -k : k); out.push(`${m[1]}${String(Math.abs(v)).padStart(m[2].length, '0')}${m[3]}`); }
      return back ? out.reverse() : out;
    }
  }
  // repete o padrão
  for (let k = 0; k < n; k++) out.push(back ? src[(src.length - 1 - (k % src.length))] : src[k % src.length]);
  return back ? out.reverse() : out;
}
