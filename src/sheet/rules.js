// Formatação condicional e filtro automático.
import { parseRange } from './lang.js';

// ---------- formatação condicional ----------
// regra: { range, type: gt|lt|between|eq|text|dup|unique|top|bottom|above|below|blank|scale2|scale3|bar, a, b, n, style: {fill,color,b,i,u}, colors: [...] }
export const CF_PRESETS = {
  red: { fill: '#ffc7ce', color: '#9c0006' },
  yellow: { fill: '#ffeb9c', color: '#9c5700' },
  green: { fill: '#c6efce', color: '#006100' },
  redText: { color: '#c00000' },
  redFill: { fill: '#ff9999' },
};
const isNum = (v) => typeof v === 'number';
const text = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? '' : String(v));

// pré-calcula o que as regras precisam (mínimo/máximo, repetidos...) para o desenho de uma tela
export function cfContext(book) {
  const sh = book.sheet;
  if (!sh.cf.length) return null;
  return sh.cf.map((rule) => {
    const g = parseRange(rule.range);
    if (!g) return null;
    const ctx = { rule, g };
    const needsAll = /^(scale2|scale3|bar|dup|unique|top|bottom|above|below)$/.test(rule.type);
    if (needsAll) {
      const nums = [];
      const counts = new Map();
      const r2 = Math.min(g.r2, book.used().rows - 1);
      const c2 = Math.min(g.c2, book.used().cols - 1);
      for (let r = g.r1; r <= r2; r++) for (let c = g.c1; c <= c2; c++) {
        const v = book.value(r, c);
        if (isNum(v)) nums.push(v);
        const t = text(v).toLowerCase();
        if (t) counts.set(t, (counts.get(t) || 0) + 1);
      }
      nums.sort((a, b) => a - b);
      ctx.min = nums[0]; ctx.max = nums.at(-1);
      ctx.mid = nums.length ? nums[Math.floor(nums.length / 2)] : 0;
      ctx.avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
      ctx.counts = counts;
      const n = Math.max(1, rule.n || 10);
      ctx.topCut = nums.length ? nums[Math.max(0, nums.length - n)] : Infinity;
      ctx.bottomCut = nums.length ? nums[Math.min(nums.length - 1, n - 1)] : -Infinity;
    }
    return ctx;
  }).filter(Boolean);
}

export function cfStyle(book, r, c, list) {
  let out = null;
  for (const k of list) {
    const { rule, g } = k;
    if (r < g.r1 || r > g.r2 || c < g.c1 || c > g.c2) continue;
    const v = book.value(r, c);
    let hit = false;
    switch (rule.type) {
      case 'gt': hit = isNum(v) && v > +rule.a; break;
      case 'lt': hit = isNum(v) && v < +rule.a; break;
      case 'between': hit = isNum(v) && v >= Math.min(+rule.a, +rule.b) && v <= Math.max(+rule.a, +rule.b); break;
      case 'eq': hit = isNum(v) ? v === +rule.a : text(v).toLowerCase() === String(rule.a).toLowerCase(); break;
      case 'text': hit = text(v).toLowerCase().includes(String(rule.a).toLowerCase()) && text(v) !== ''; break;
      case 'blank': hit = v === null || v === ''; break;
      case 'dup': hit = !!text(v) && k.counts.get(text(v).toLowerCase()) > 1; break;
      case 'unique': hit = !!text(v) && k.counts.get(text(v).toLowerCase()) === 1; break;
      case 'top': hit = isNum(v) && v >= k.topCut; break;
      case 'bottom': hit = isNum(v) && v <= k.bottomCut; break;
      case 'above': hit = isNum(v) && v > k.avg; break;
      case 'below': hit = isNum(v) && v < k.avg; break;
      case 'scale2': case 'scale3':
        if (isNum(v) && k.max !== k.min) {
          const t = (v - k.min) / (k.max - k.min);
          const cols = rule.colors || (rule.type === 'scale3' ? ['#f8696b', '#ffeb84', '#63be7b'] : ['#ffffff', '#63be7b']);
          out = { ...out, fill: rule.type === 'scale3' ? (t < 0.5 ? mix(cols[0], cols[1], t * 2) : mix(cols[1], cols[2], (t - 0.5) * 2)) : mix(cols[0], cols[1], t) };
        }
        continue;
      case 'bar':
        if (isNum(v)) { const lo = Math.min(0, k.min); const span = (k.max - lo) || 1; out = { ...out, bar: { ratio: Math.max(0, (v - lo) / span), color: rule.colors?.[0] || '#638ec6' } }; }
        continue;
      default:
    }
    if (hit) out = { ...out, ...rule.style };
  }
  return out;
}
function mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = p(a); const y = p(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * Math.max(0, Math.min(1, t))).toString(16).padStart(2, '0')).join('')}`;
}

// ---------- filtro automático ----------
// sheet.filter = { range: 'A1:D20', cols: { [c]: { values: [textos permitidos] } }, hidden: [linhas escondidas pelo filtro] }
export function applyFilter(book) {
  const sh = book.sheet;
  const f = sh.filter;
  if (!f) return;
  for (const r of f.hidden || []) sh.hiddenRows.delete(r);
  const g = parseRange(f.range);
  const hidden = [];
  const active = Object.entries(f.cols || {}).filter(([, v]) => v && v.values);
  if (active.length) {
    for (let r = g.r1 + 1; r <= g.r2; r++) {
      const ok = active.every(([c, v]) => v.values.includes(book.display(r, +c)));
      if (!ok) { hidden.push(r); sh.hiddenRows.add(r); }
    }
  }
  f.hidden = hidden;
}
// intervalo de dados contíguo em volta de uma célula (como o Excel faz ao filtrar/classificar)
export function currentRegion(book, r, c) {
  const filled = (rr, cc) => rr >= 0 && cc >= 0 && !book.isEmpty(rr, cc);
  const g = { r1: r, c1: c, r2: r, c2: c };
  let grew = true;
  while (grew) {
    grew = false;
    const tryGrow = (side) => {
      const t = { ...g };
      if (side === 'up') t.r1--; if (side === 'down') t.r2++; if (side === 'left') t.c1--; if (side === 'right') t.c2++;
      const line = side === 'up' || side === 'down' ? [t.r1 === g.r1 ? t.r2 : t.r1, 'r'] : [t.c1 === g.c1 ? t.c2 : t.c1, 'c'];
      let any = false;
      if (line[1] === 'r') { for (let cc = g.c1 - 1; cc <= g.c2 + 1; cc++) if (filled(line[0], cc)) any = true; }
      else for (let rr = g.r1 - 1; rr <= g.r2 + 1; rr++) if (filled(rr, line[0])) any = true;
      if (any && t.r1 >= 0 && t.c1 >= 0) { Object.assign(g, t); grew = true; }
    };
    ['up', 'down', 'left', 'right'].forEach(tryGrow);
  }
  return g;
}
