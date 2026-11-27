// Busca no texto do documento (Ctrl+F): realces, próximo/anterior.
import { $ } from './util.js';

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function installSearch(ctx, { bar }) {
  const input = $('#fbq', bar); const count = $('#fbcount', bar); const cs = $('#fbcase', bar);
  let matches = []; let cur = -1; let token = 0; let lastQ = '';

  async function pageIndexText(i) {
    const items = await ctx.pageText(i);
    let s = '';
    const segs = [];
    let prev = null;
    for (const it of items) {
      if (prev) {
        const newLine = Math.abs(it.baseline - prev.baseline) > it.size * 0.4;
        const gap = it.x - (prev.x + prev.w);
        if (newLine || gap > it.size * 0.15) { if (!/\s$/.test(s) && !/^\s/.test(it.str)) s += ' '; }
      }
      segs.push({ start: s.length, end: s.length + it.str.length, it });
      s += it.str;
      prev = it;
    }
    return { s, segs };
  }

  async function run(q, resetCur = true) {
    const my = ++token;
    lastQ = q;
    matches = []; cur = -1;
    ctx.setHighlights(null, null);
    if (!q) { count.textContent = ''; return; }
    count.textContent = 'Buscando...';
    const nq = cs.classList.contains('on') ? q : norm(q);
    const map = new Map();
    for (let i = 0; i < ctx.doc.pages.length; i++) {
      if (my !== token) return;
      const { s, segs } = await pageIndexText(i);
      const hay = cs.classList.contains('on') ? s : norm(s);
      let from = 0;
      while (nq) {
        const at = hay.indexOf(nq, from);
        if (at < 0) break;
        from = at + Math.max(1, nq.length);
        const rects = [];
        for (const sg of segs) {
          if (sg.end <= at || sg.start >= at + nq.length) continue;
          const len = Math.max(1, sg.end - sg.start);
          const a = Math.max(at, sg.start) - sg.start; const b = Math.min(at + nq.length, sg.end) - sg.start;
          rects.push({ x: sg.it.x + (sg.it.w * a) / len, y: sg.it.y, w: (sg.it.w * (b - a)) / len, h: sg.it.h });
        }
        if (rects.length) { const m = matches.length; matches.push({ page: i, rects, m }); if (!map.has(i)) map.set(i, []); for (const r of rects) map.get(i).push({ ...r, m }); }
      }
      if (i % 8 === 7) await new Promise((r) => setTimeout(r, 0));
    }
    if (my !== token) return;
    ctx.setHighlights(map, null);
    if (!matches.length) { count.textContent = 'Nenhum resultado'; return; }
    if (resetCur) { const start = matches.findIndex((m) => m.page >= ctx.S.cur); go(start < 0 ? 0 : start); }
  }
  function go(k) {
    if (!matches.length) return;
    cur = (k + matches.length) % matches.length;
    const m = matches[cur];
    count.textContent = `${cur + 1} de ${matches.length}`;
    ctx.setHighlights(rebuild(), { m: cur });
    ctx.goTo(m.page, { y: Math.max(0, m.rects[0].y - 120) });
  }
  function rebuild() { const map = new Map(); for (const m of matches) { if (!map.has(m.page)) map.set(m.page, []); for (const r of m.rects) map.get(m.page).push({ ...r, m: m.m }); } return map; }

  let t = 0;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => run(input.value), 160); });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); if (input.value !== lastQ) run(input.value); else go(cur + (e.shiftKey ? -1 : 1)); }
    if (e.key === 'Escape') ctx.closeFind();
  });
  $('#fbprev', bar).addEventListener('click', () => go(cur - 1));
  $('#fbnext', bar).addEventListener('click', () => go(cur + 1));
  $('#fbclose', bar).addEventListener('click', () => ctx.closeFind());
  cs.addEventListener('click', () => { cs.classList.toggle('on'); run(input.value); });
  ctx.openFind = (q) => { bar.hidden = false; if (q != null) input.value = q; input.focus(); input.select(); if (q) run(q); };
  ctx.closeFind = () => { bar.hidden = true; token++; matches = []; ctx.setHighlights(null, null); };
  ctx.find = async (q) => { bar.hidden = false; input.value = q; await run(q); return { count: matches.length, matches }; };
  ctx.findNext = () => go(cur + 1);
  ctx.findPrev = () => go(cur - 1);
  ctx.on('open', () => { if (!bar.hidden) run(input.value); });
  ctx.on('close', () => ctx.closeFind());
}
