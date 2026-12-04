// Grade da planilha desenhada em canvas (como o Excel): só o que está visível é desenhado,
// então funciona com milhares de linhas. Seleção, edição na célula, redimensionar, alça de preenchimento,
// painéis congelados, mesclagens, bordas, formatação condicional e botões de filtro.
import { DEFAULT_W, DEFAULT_H, MAX_ROWS, MAX_COLS, key } from './book.js';
import { colName, parseRange, addr } from './lang.js';

const HW = 46;  // largura do cabeçalho de linhas
const HH = 22;  // altura do cabeçalho de colunas
let GREEN = '#217346'; let GRID_SEL = 'rgba(33,115,70,0.12)'; let GRID_HDR = '#d2e4d8'; let GRID_HDR2 = '#c6e0cf';
// Cores da planilha: vêm das variáveis CSS do modo (paleta ativa); os padrões são o verde tradicional.
let palOk = false;
function loadPalette() {
  const cs = getComputedStyle(document.body);
  const v = (n, d) => cs.getPropertyValue(n).trim() || d;
  GREEN = v('--accent', '#217346'); GRID_SEL = v('--grid-sel', 'rgba(33,115,70,0.12)'); GRID_HDR = v('--grid-hdr', '#d2e4d8'); GRID_HDR2 = v('--grid-hdr2', '#c6e0cf');
}

export function createGrid(host, book, hooks) {
  host.innerHTML = '<canvas class="sg-canvas"></canvas><div class="sg-scroll"><div class="sg-spacer"></div></div><textarea class="sg-editor" spellcheck="false" hidden></textarea>';
  const canvas = host.querySelector('canvas');
  const scroller = host.querySelector('.sg-scroll');
  const spacer = host.querySelector('.sg-spacer');
  const editor = host.querySelector('.sg-editor');
  const ctx = canvas.getContext('2d');

  const G = {
    sel: { r1: 0, c1: 0, r2: 0, c2: 0, ar: 0, ac: 0 },
    zoom: 1,
    editing: null,      // { r, c, original }
    copyRange: null,    // intervalo copiado (contorno tracejado)
    extent: { rows: 1000, cols: 52 },
    fillPreview: null,
    refPick: null,      // intervalo sendo apontado enquanto se digita uma fórmula
  };
  let W = 0; let H = 0; let dpr = 1;
  const sh = () => book.sheet;
  const z = (v) => v * G.zoom;

  // ---------- posições (com larguras/alturas personalizadas e ocultas) ----------
  function sizesSorted(map, hidden, def) {
    const list = [];
    for (const [i, v] of map) list.push([i, v - def]);
    for (const i of hidden) list.push([i, -(map.get(i) ?? def)]);
    return list.sort((a, b) => a[0] - b[0]);
  }
  let cacheR = null; let cacheC = null;
  const invalidateSizes = () => { cacheR = null; cacheC = null; };
  const defH = () => sh().defH || DEFAULT_H;
  const defW = () => sh().defW || DEFAULT_W;
  const deltasR = () => (cacheR ||= sizesSorted(sh().rows, sh().hiddenRows, defH()));
  const deltasC = () => (cacheC ||= sizesSorted(sh().cols, sh().hiddenCols, defW()));
  const posFrom = (deltas, def) => (i) => { let p = i * def(); for (const [k, d] of deltas()) { if (k >= i) break; p += d; } return p; };
  const rowPos = posFrom(deltasR, defH);  // y lógico (sem zoom) do topo da linha
  const colPos = posFrom(deltasC, defW);
  const rowH = (r) => book.rowH(r);
  const colW = (c) => book.colW(c);
  const indexAt = (pos, max) => (p) => { let lo = 0; let hi = max - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pos(m) <= p) lo = m; else hi = m - 1; } return lo; };
  const rowAt = indexAt(rowPos, MAX_ROWS);
  const colAt = indexAt(colPos, MAX_COLS);

  const frozen = () => sh().freeze || { r: 0, c: 0 };
  // posição na tela (px, já com zoom) da borda esquerda da coluna / topo da linha
  function colX(c) { const f = frozen().c; return HW + z(colPos(c)) - (c >= f ? scroller.scrollLeft : 0); }
  function rowY(r) { const f = frozen().r; return HH + z(rowPos(r)) - (r >= f ? scroller.scrollTop : 0); }
  const frozenW = () => z(colPos(frozen().c));
  const frozenH = () => z(rowPos(frozen().r));
  function cellAtPoint(x, y) {
    const f = frozen();
    const lx = x - HW;
    const ly = y - HH;
    const c = lx < frozenW() ? colAt(lx / G.zoom) : colAt((lx + scroller.scrollLeft) / G.zoom);
    const r = ly < frozenH() ? rowAt(ly / G.zoom) : rowAt((ly + scroller.scrollTop) / G.zoom);
    return { r: Math.max(0, f.r && ly >= frozenH() ? Math.max(r, f.r) : r), c: Math.max(0, f.c && lx >= frozenW() ? Math.max(c, f.c) : c) };
  }
  // retângulo na tela de uma célula (ou mesclagem)
  function cellRect(r, c) {
    const m = book.mergeAt(r, c);
    const g = m || { r1: r, c1: c, r2: r, c2: c };
    const x = colX(g.c1);
    const y = rowY(g.r1);
    return { x, y, w: colX(g.c2) + z(colW(g.c2)) - x, h: rowY(g.r2) + z(rowH(g.r2)) - y, g };
  }

  // ---------- tamanho ----------
  function updateExtent() {
    const u = book.used();
    const visR = rowAt((scroller.scrollTop + H) / G.zoom) + 50;
    const visC = colAt((scroller.scrollLeft + W) / G.zoom) + 10;
    G.extent.rows = Math.min(MAX_ROWS, Math.max(1000, u.rows + 100, visR + 200, G.sel.r2 + 100));
    G.extent.cols = Math.min(MAX_COLS, Math.max(52, u.cols + 20, visC + 20, G.sel.c2 + 20));
    spacer.style.width = `${HW + z(colPos(G.extent.cols))}px`;
    spacer.style.height = `${HH + z(rowPos(G.extent.rows))}px`;
  }
  function resize() {
    const b = host.getBoundingClientRect();
    W = Math.max(1, Math.floor(b.width));
    H = Math.max(1, Math.floor(b.height));
    dpr = window.devicePixelRatio || 1;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    updateExtent();
    draw();
  }
  new ResizeObserver(() => requestAnimationFrame(resize)).observe(host);
  scroller.addEventListener('scroll', () => { updateExtent(); draw(); hooks.onView?.(); });

  // ---------- desenho ----------
  let raf = 0;
  window.addEventListener('palettechange', () => { palOk = false; draw(); });
  function draw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  function fontOf(st) {
    const size = (st?.size || book.defaults.size) * (96 / 72) * G.zoom;
    return { css: `${st?.i ? 'italic ' : ''}${st?.b ? 'bold ' : ''}${size}px "${st?.font || book.defaults.font}", "Aptos", Calibri, "Segoe UI", sans-serif`, size };
  }
  function visibleRange(pos, at, frozenN, scroll, viewport) {
    const list = [];
    for (let i = 0; i < frozenN; i++) list.push(i);
    const start = Math.max(frozenN, at((scroll + z(pos(frozenN))) / G.zoom));
    // só as linhas/colunas que aparecem na tela (antes desenhava até 2000 fora da tela)
    for (let i = start; i < start + 2000; i++) { if (z(pos(i)) - scroll > viewport) break; list.push(i); }
    return list;
  }

  function paint() {
    if (!palOk) { loadPalette(); palOk = true; }
    const S = sh();
    const f = frozen();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    const rows = visibleRange(rowPos, rowAt, f.r, scroller.scrollTop, H - HH).filter((r) => rowH(r) > 0);
    const cols = visibleRange(colPos, colAt, f.c, scroller.scrollLeft, W - HW).filter((c) => colW(c) > 0);
    const cfCtx = hooks.cfContext?.() || null;
    const fRight = HW + frozenW();
    const fBottom = HH + frozenH();

    // quatro quadrantes (congelado/rolável): cada um recortado no seu pedaço da tela
    const quads = [
      { rows: rows.filter((r) => r >= f.r), cols: cols.filter((c) => c >= f.c), clip: [fRight, fBottom, W - fRight, H - fBottom] },
      { rows: rows.filter((r) => r < f.r), cols: cols.filter((c) => c >= f.c), clip: [fRight, HH, W - fRight, fBottom - HH] },
      { rows: rows.filter((r) => r >= f.r), cols: cols.filter((c) => c < f.c), clip: [HW, fBottom, fRight - HW, H - fBottom] },
      { rows: rows.filter((r) => r < f.r), cols: cols.filter((c) => c < f.c), clip: [HW, HH, fRight - HW, fBottom - HH] },
    ];
    for (const q of quads) {
      if (!q.rows.length || !q.cols.length || q.clip[2] <= 0 || q.clip[3] <= 0) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(...q.clip);
      ctx.clip();
      paintCells(q.rows, q.cols, cfCtx);
      ctx.restore();
    }
    paintHeaders(rows, cols);
    // linhas do congelamento
    ctx.strokeStyle = '#9e9e9e';
    ctx.lineWidth = 1;
    if (f.r) { ctx.beginPath(); ctx.moveTo(0, fBottom + 0.5); ctx.lineTo(W, fBottom + 0.5); ctx.stroke(); }
    if (f.c) { ctx.beginPath(); ctx.moveTo(fRight + 0.5, 0); ctx.lineTo(fRight + 0.5, H); ctx.stroke(); }
    // canto
    ctx.fillStyle = '#f3f3f3';
    ctx.fillRect(0, 0, HW, HH);
    ctx.fillStyle = '#b8b8b8';
    ctx.beginPath(); ctx.moveTo(HW - 4, HH - 14); ctx.lineTo(HW - 4, HH - 4); ctx.lineTo(HW - 14, HH - 4); ctx.fill();
    ctx.strokeStyle = '#d4d4d4';
    ctx.beginPath(); ctx.moveTo(HW - 0.5, 0); ctx.lineTo(HW - 0.5, H); ctx.moveTo(0, HH - 0.5); ctx.lineTo(W, HH - 0.5); ctx.stroke();
  }

  function paintCells(rows, cols, cfCtx) {
    const S = sh();
    const showGrid = S.gridlines !== false;
    const merged = [];
    const seenMerge = new Set();
    // fundos
    for (const r of rows) {
      const y = rowY(r); const h = z(rowH(r));
      for (const c of cols) {
        const st = book.style(r, c);
        const m = book.mergeAt(r, c);
        if (m) { const k = `${m.r1},${m.c1}`; if (!seenMerge.has(k)) { seenMerge.add(k); merged.push(m); } continue; }
        const cf = cfCtx ? hooks.cfStyle(r, c, cfCtx) : null;
        const fill = cf?.fill || st?.fill;
        if (fill) { ctx.fillStyle = fill; ctx.fillRect(colX(c), y, z(colW(c)), h); }
        if (cf?.bar) drawBar(colX(c), y, z(colW(c)), h, cf.bar);
        if (st?.note) { const nx = colX(c) + z(colW(c)); ctx.fillStyle = '#d13438'; ctx.beginPath(); ctx.moveTo(nx - 6, y); ctx.lineTo(nx, y); ctx.lineTo(nx, y + 6); ctx.closePath(); ctx.fill(); }
      }
    }
    // linhas de grade
    if (showGrid) {
      ctx.strokeStyle = '#e1e1e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const x0 = colX(cols[0]); const x1 = colX(cols.at(-1)) + z(colW(cols.at(-1)));
      const y0 = rowY(rows[0]); const y1 = rowY(rows.at(-1)) + z(rowH(rows.at(-1)));
      for (const r of rows) { const y = Math.round(rowY(r) + z(rowH(r))) - 0.5; ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      for (const c of cols) { const x = Math.round(colX(c) + z(colW(c))) - 0.5; ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
      ctx.stroke();
    }
    // mesclagens: fundo branco por cima da grade interna
    for (const m of merged) {
      const R = cellRect(m.r1, m.c1);
      const st = book.style(m.r1, m.c1);
      const cf = cfCtx ? hooks.cfStyle(m.r1, m.c1, cfCtx) : null;
      ctx.fillStyle = cf?.fill || st?.fill || '#fff';
      ctx.fillRect(R.x, R.y, R.w - 1, R.h - 1);
    }
    // textos
    const rowSet = new Set(rows);
    for (const r of rows) for (const c of cols) { if (!book.mergeAt(r, c)) drawText(r, c, cfCtx, cols); }
    for (const m of merged) drawText(m.r1, m.c1, cfCtx, cols, cellRect(m.r1, m.c1));
    // bordas
    for (const r of rows) for (const c of cols) { const st = book.style(r, c); if (st?.border) drawBorders(r, c, st.border); }
    // botões de filtro
    const flt = S.filter && parseRange(S.filter.range);
    if (flt && rowSet.has(flt.r1)) for (const c of cols) if (c >= flt.c1 && c <= flt.c2) drawFilterButton(flt.r1, c, !!S.filter.cols?.[c]);
    paintSelection();
  }

  function drawBar(x, y, w, h, bar) {
    ctx.fillStyle = bar.color;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(x + 2, y + 3, Math.max(0, (w - 4) * bar.ratio), h - 6);
    ctx.globalAlpha = 1;
  }

  function drawText(r, c, cfCtx, cols, rect) {
    const v = book.value(r, c);
    if (v === null || v === undefined || v === '') return;
    const st = book.style(r, c) || {};
    const cf = cfCtx ? hooks.cfStyle(r, c, cfCtx) : null;
    let text = book.display(r, c);
    if (text === '') return;
    const R = rect || { x: colX(c), y: rowY(r), w: z(colW(c)), h: z(rowH(r)) };
    const font = fontOf({ ...st, b: st.b || cf?.b, i: st.i || cf?.i });
    ctx.font = font.css;
    const isNum = typeof v === 'number';
    const isErr = typeof v === 'object';
    let align = st.h || (isNum ? 'right' : typeof v === 'boolean' || isErr ? 'center' : 'left');
    if (align === 'general') align = isNum ? 'right' : 'left';
    const pad = 3 * G.zoom;
    let maxW = R.w - pad * 2;
    // texto longo sem quebra "invade" as células vazias ao lado (como no Excel)
    let left = R.x;
    if (!st.wrap && !isNum && !rect) {
      const tw = ctx.measureText(text).width;
      if (tw > maxW) {
        if (align === 'left' || align === 'center') {
          let k = c + 1;
          while (tw > maxW && k < c + 30 && book.isEmpty(r, k) && !book.mergeAt(r, k)) { maxW += z(colW(k)); k++; }
        }
        if (align === 'right' || align === 'center') {
          let k = c - 1;
          while (tw > maxW && k >= 0 && book.isEmpty(r, k) && !book.mergeAt(r, k)) { maxW += z(colW(k)); left -= z(colW(k)); k--; }
        }
      }
    }
    if (isNum && !st.wrap && ctx.measureText(text).width > maxW) text = '#'.repeat(Math.max(1, Math.floor(maxW / ctx.measureText('#').width)));
    ctx.fillStyle = cf?.color || st.color || (isErr ? '#c00000' : '#000');
    ctx.textBaseline = 'alphabetic';
    const runs = sh().rich.get(key(r, c));
    if (runs && typeof v === 'string' && !book.showFormulas && runs.map((x) => x.t).join('') === text) { drawRich(runs, st, cf, R, left, maxW, align, pad); return; }
    const lineH = font.size * 1.25;
    let lines = [text];
    if (st.wrap) lines = wrapLines(text, maxW);
    else if (text.includes('\n')) lines = text.split('\n');
    const blockH = lines.length * lineH;
    const vAlign = st.v || 'bottom';
    let y0 = vAlign === 'top' ? R.y + pad : vAlign === 'center' ? R.y + (R.h - blockH) / 2 : R.y + R.h - blockH - pad * 0.6;
    ctx.save();
    ctx.beginPath();
    const clipW = Math.max(maxW + pad * 2, R.w);
    ctx.rect(left, R.y, clipW, R.h);
    ctx.clip();
    for (const line of lines) {
      const tw = ctx.measureText(line).width;
      const areaX = left + pad;
      const areaW = Math.max(maxW, R.w - pad * 2);
      const x = align === 'right' ? left + clipW - pad - tw : align === 'center' ? areaX + (areaW - tw) / 2 : areaX + (st.indent || 0) * 9 * G.zoom;
      const baseY = y0 + lineH * 0.8;
      ctx.fillText(line, x, baseY);
      if (st.u || cf?.u) ctx.fillRect(x, baseY + 1.5 * G.zoom, tw, Math.max(1, G.zoom));
      if (st.s) ctx.fillRect(x, baseY - font.size * 0.3, tw, Math.max(1, G.zoom));
      y0 += lineH;
    }
    ctx.restore();
  }
  // trechos com formatos diferentes, com quebra de linha por palavras
  function drawRich(runs, st, cf, R, left, maxW, align, pad) {
    const base = { ...st, b: st.b || cf?.b, i: st.i || cf?.i };
    const toks = [];
    for (const run of runs) {
      const f = fontOf({ ...base, b: base.b || run.b, i: base.i || run.i, size: run.size || base.size, font: run.font || base.font });
      for (const part of String(run.t).split(/(\s+|\n)/)) if (part) toks.push({ t: part, f, color: run.color || cf?.color || st.color || '#000', u: run.u || st.u, s: run.s || st.s });
    }
    const lines = [[]];
    let w = 0;
    for (const tk of toks) {
      if (tk.t === '\n') { lines.push([]); w = 0; continue; }
      ctx.font = tk.f.css;
      tk.w = ctx.measureText(tk.t).width;
      if (st.wrap && w + tk.w > maxW && lines.at(-1).length && !/^\s+$/.test(tk.t)) { lines.push([]); w = 0; }
      if (!lines.at(-1).length && /^\s+$/.test(tk.t) && st.wrap) continue;
      lines.at(-1).push(tk); w += tk.w;
    }
    const lineH = Math.max(...toks.map((t) => t.f.size), 1) * 1.25;
    const blockH = lines.length * lineH;
    const vAlign = st.v || 'bottom';
    let y = vAlign === 'top' ? R.y + pad : vAlign === 'center' ? R.y + (R.h - blockH) / 2 : R.y + R.h - blockH - pad * 0.6;
    ctx.save();
    ctx.beginPath();
    const clipW = Math.max(maxW + pad * 2, R.w);
    ctx.rect(left, R.y, clipW, R.h);
    ctx.clip();
    for (const line of lines) {
      const lw = line.reduce((a, t) => a + t.w, 0);
      let x = align === 'right' ? left + clipW - pad - lw : align === 'center' ? left + pad + (Math.max(maxW, R.w - pad * 2) - lw) / 2 : left + pad;
      const baseY = y + lineH * 0.8;
      for (const tk of line) {
        ctx.font = tk.f.css;
        ctx.fillStyle = tk.color;
        ctx.fillText(tk.t, x, baseY);
        if (tk.u) ctx.fillRect(x, baseY + 1.5 * G.zoom, tk.w, Math.max(1, G.zoom));
        if (tk.s) ctx.fillRect(x, baseY - tk.f.size * 0.3, tk.w, Math.max(1, G.zoom));
        x += tk.w;
      }
      y += lineH;
    }
    ctx.restore();
  }
  function wrapLines(text, maxW) {
    const out = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        const t = line + word;
        if (ctx.measureText(t).width > maxW && line.trim()) { out.push(line.trimEnd()); line = word.trimStart(); } else line = t;
      }
      out.push(line);
    }
    return out;
  }
  const BORDER_W = { thin: 1, hair: 1, dotted: 1, dashed: 1, medium: 2, thick: 3, double: 3 };
  function drawBorders(r, c, b) {
    const R = cellRect(r, c);
    const line = (side, x1, y1, x2, y2) => {
      const s = b[side];
      if (!s) return;
      ctx.strokeStyle = s.c || '#000';
      ctx.lineWidth = BORDER_W[s.s] || 1;
      ctx.setLineDash(s.s === 'dotted' ? [1, 2] : s.s === 'dashed' ? [4, 2] : []);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (s.s === 'double') { ctx.lineWidth = 1; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
      ctx.setLineDash([]);
    };
    const x1 = Math.round(R.x) - 0.5; const y1 = Math.round(R.y) - 0.5;
    const x2 = Math.round(R.x + R.w) - 0.5; const y2 = Math.round(R.y + R.h) - 0.5;
    line('t', x1, y1, x2, y1); line('b', x1, y2, x2, y2); line('l', x1, y1, x1, y2); line('r', x2, y1, x2, y2);
  }
  function drawFilterButton(r, c, active) {
    const R = cellRect(r, c);
    const s = Math.min(16 * G.zoom, R.h - 2);
    const x = R.x + R.w - s - 2; const y = R.y + (R.h - s) / 2;
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#a0a0a0'; ctx.lineWidth = 1;
    ctx.fillRect(x, y, s, s); ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
    ctx.fillStyle = active ? GREEN : '#555';
    ctx.beginPath(); ctx.moveTo(x + s * 0.28, y + s * 0.4); ctx.lineTo(x + s * 0.72, y + s * 0.4); ctx.lineTo(x + s * 0.5, y + s * 0.65); ctx.fill();
    if (active) { ctx.fillRect(x + s * 0.3, y + s * 0.72, s * 0.4, 1.5); }
  }
  // posição do botão de filtro (para cliques)
  function filterButtonAt(x, y) {
    const S = sh();
    const flt = S.filter && parseRange(S.filter.range);
    if (!flt) return null;
    const { r, c } = cellAtPoint(x, y);
    if (r !== flt.r1 || c < flt.c1 || c > flt.c2) return null;
    const R = cellRect(r, c);
    const s = Math.min(16 * G.zoom, R.h - 2);
    return x >= R.x + R.w - s - 3 && x <= R.x + R.w ? { r, c, rect: R } : null;
  }

  function paintSelection() {
    const s = G.sel;
    const g = expandForMerges(s);
    const a = cellRect(g.r1, g.c1);
    const b = cellRect(g.r2, g.c2);
    const x = a.x; const y = a.y; const w = b.x + b.w - a.x; const h = b.y + b.h - a.y;
    // fundo da seleção (menos a célula ativa)
    if (g.r1 !== g.r2 || g.c1 !== g.c2) {
      ctx.fillStyle = GRID_SEL;
      ctx.fillRect(x, y, w, h);
      const A = cellRect(s.ar, s.ac);
      const st = book.style(s.ar, s.ac);
      ctx.fillStyle = st?.fill || '#fff';
      ctx.fillRect(A.x, A.y, A.w - 1, A.h - 1);
      drawText(A.g.r1, A.g.c1, hooks.cfContext?.() || null, [], A.g.r1 !== A.g.r2 || A.g.c1 !== A.g.c2 ? A : undefined);
    }
    ctx.strokeStyle = GREEN;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w - 1, h - 1);
    // alça de preenchimento
    if (!G.editing) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(x + w - 5, y + h - 5, 7, 7);
      ctx.fillStyle = GREEN;
      ctx.fillRect(x + w - 4, y + h - 4, 5, 5);
    }
    if (!G.editing && hooks.hasList?.(s.ar, s.ac)) {
      const A = cellRect(s.ar, s.ac);
      const bw = Math.min(18 * G.zoom, A.h);
      const bx = A.x + A.w + 1; const by = A.y + A.h - bw;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#a0a0a0'; ctx.lineWidth = 1;
      ctx.fillRect(bx, by, bw, bw); ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bw - 1);
      ctx.fillStyle = '#444';
      ctx.beginPath(); ctx.moveTo(bx + bw * 0.28, by + bw * 0.4); ctx.lineTo(bx + bw * 0.72, by + bw * 0.4); ctx.lineTo(bx + bw * 0.5, by + bw * 0.65); ctx.fill();
      G.listBtn = { x: bx, y: by, w: bw, h: bw };
    } else G.listBtn = null;
    if (G.fillPreview) {
      const p = G.fillPreview;
      const A = cellRect(p.r1, p.c1); const B = cellRect(p.r2, p.c2);
      ctx.setLineDash([3, 3]); ctx.strokeStyle = '#666'; ctx.lineWidth = 1;
      ctx.strokeRect(A.x + 0.5, A.y + 0.5, B.x + B.w - A.x - 1, B.y + B.h - A.y - 1);
      ctx.setLineDash([]);
    }
    if (G.copyRange && G.copyRange.sheet === book.active) {
      const p = G.copyRange;
      const A = cellRect(p.r1, p.c1); const B = cellRect(p.r2, p.c2);
      ctx.setLineDash([5, 3]); ctx.strokeStyle = GREEN; ctx.lineWidth = 2;
      ctx.strokeRect(A.x + 1, A.y + 1, B.x + B.w - A.x - 2, B.y + B.h - A.y - 2);
      ctx.setLineDash([]);
    }
    if (G.refPick) {
      const p = G.refPick;
      const A = cellRect(p.r1, p.c1); const B = cellRect(p.r2, p.c2);
      ctx.setLineDash([4, 2]); ctx.strokeStyle = '#1a73e8'; ctx.lineWidth = 2;
      ctx.strokeRect(A.x + 1, A.y + 1, B.x + B.w - A.x - 2, B.y + B.h - A.y - 2);
      ctx.setLineDash([]);
    }
  }
  function expandForMerges(s) {
    const g = { r1: Math.min(s.r1, s.r2), c1: Math.min(s.c1, s.c2), r2: Math.max(s.r1, s.r2), c2: Math.max(s.c1, s.c2) };
    for (let pass = 0; pass < 3; pass++) {
      for (const m of sh().merges) {
        const h = parseRange(m);
        if (h.r2 < g.r1 || h.r1 > g.r2 || h.c2 < g.c1 || h.c1 > g.c2) continue;
        g.r1 = Math.min(g.r1, h.r1); g.c1 = Math.min(g.c1, h.c1); g.r2 = Math.max(g.r2, h.r2); g.c2 = Math.max(g.c2, h.c2);
      }
    }
    return g;
  }

  function paintHeaders(rows, cols) {
    const g = expandForMerges(G.sel);
    const S = sh();
    const fullCols = g.r1 === 0 && g.r2 >= MAX_ROWS - 1;
    const fullRows = g.c1 === 0 && g.c2 >= MAX_COLS - 1;
    ctx.font = `${11 * G.zoom * 96 / 72}px "Segoe UI", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    // colunas
    ctx.save();
    ctx.beginPath(); ctx.rect(HW, 0, W - HW, HH); ctx.clip();
    for (const c of cols) {
      const x = colX(c); const w = z(colW(c));
      const on = c >= g.c1 && c <= g.c2;
      ctx.fillStyle = on ? (fullCols ? GRID_HDR2 : GRID_HDR) : '#f3f3f3';
      ctx.fillRect(x, 0, w, HH);
      ctx.fillStyle = on ? GREEN : '#444';
      ctx.fillText(colName(c), x + w / 2, HH / 2 + 1);
      ctx.fillStyle = '#d4d4d4';
      ctx.fillRect(Math.round(x + w) - 1, 0, 1, HH);
      if (on) { ctx.fillStyle = GREEN; ctx.fillRect(x, HH - 2, w, 2); }
    }
    ctx.restore();
    // linhas
    ctx.save();
    ctx.beginPath(); ctx.rect(0, HH, HW, H - HH); ctx.clip();
    for (const r of rows) {
      const y = rowY(r); const h = z(rowH(r));
      const on = r >= g.r1 && r <= g.r2;
      ctx.fillStyle = on ? (fullRows ? GRID_HDR2 : GRID_HDR) : '#f3f3f3';
      ctx.fillRect(0, y, HW, h);
      ctx.fillStyle = on ? GREEN : (S.hiddenRows.has(r - 1) ? '#1a73e8' : '#444');
      ctx.fillText(String(r + 1), HW / 2, y + h / 2 + 1);
      ctx.fillStyle = '#d4d4d4';
      ctx.fillRect(0, Math.round(y + h) - 1, HW, 1);
      if (on) { ctx.fillStyle = GREEN; ctx.fillRect(HW - 2, y, 2, h); }
    }
    ctx.restore();
    ctx.textAlign = 'start';
  }

  // ---------- seleção ----------
  function select(r1, c1, r2 = r1, c2 = c1, ar = r1, ac = c1, scroll = true) {
    const R = G.extent;
    r1 = clamp(r1, 0, MAX_ROWS - 1); r2 = clamp(r2, 0, MAX_ROWS - 1); c1 = clamp(c1, 0, MAX_COLS - 1); c2 = clamp(c2, 0, MAX_COLS - 1);
    G.sel = { r1, c1, r2, c2, ar, ac };
    if (r2 + 50 > R.rows || c2 + 10 > R.cols) updateExtent();
    if (scroll) scrollIntoView(r2 !== r1 && G.lastMove === 'r1' ? r1 : r2, c2 !== c1 && G.lastMove === 'c1' ? c1 : c2);
    draw();
    hooks.onSelect?.(G.sel);
  }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function scrollIntoView(r, c) {
    const f = frozen();
    if (r >= f.r) {
      const top = z(rowPos(r)) - frozenH();
      const bottom = z(rowPos(r) + rowH(r)) - frozenH();
      const view = H - HH - frozenH();
      if (top < scroller.scrollTop) scroller.scrollTop = top;
      else if (bottom > scroller.scrollTop + view) scroller.scrollTop = bottom - view + 2;
    }
    if (c >= f.c) {
      const left = z(colPos(c)) - frozenW();
      const right = z(colPos(c) + colW(c)) - frozenW();
      const view = W - HW - frozenW();
      if (left < scroller.scrollLeft) scroller.scrollLeft = left;
      else if (right > scroller.scrollLeft + view) scroller.scrollLeft = right - view + 2;
    }
  }
  const selRange = () => { const s = G.sel; return expandForMerges(s); };

  // ---------- edição na célula ----------
  function startEdit(initial, keepCaret = false) {
    const s = G.sel;
    const r = s.ar; const c = s.ac;
    const R = cellRect(r, c);
    const st = book.style(r, c) || {};
    const original = book.editText(r, c);
    G.editing = { r, c, original };
    editor.hidden = false;
    editor.value = initial ?? original;
    const font = fontOf(st);
    Object.assign(editor.style, {
      left: `${R.x}px`, top: `${R.y}px`, minWidth: `${R.w}px`, minHeight: `${R.h}px`, height: `${R.h}px`, width: `${R.w}px`,
      font: font.css, color: st.color || '#000', background: st.fill || '#fff', textAlign: st.h === 'right' || st.h === 'center' ? st.h : 'left',
    });
    autosizeEditor();
    editor.focus();
    const len = editor.value.length;
    editor.setSelectionRange(len, len);
    if (!keepCaret && initial === undefined) editor.setSelectionRange(len, len);
    draw();
    hooks.onEditStart?.(editor.value);
    if (initial !== undefined) hooks.onEditInput?.(editor.value, editor);
  }
  function autosizeEditor() {
    if (!G.editing) return;
    const R = cellRect(G.editing.r, G.editing.c);
    ctx.font = editor.style.font;
    const longest = Math.max(...editor.value.split('\n').map((l) => ctx.measureText(l).width));
    editor.style.width = `${Math.min(W - R.x - 4, Math.max(R.w, longest + 14))}px`;
    editor.style.height = `${Math.max(R.h, editor.scrollHeight)}px`;
  }
  editor.addEventListener('input', () => { autosizeEditor(); G.refPick = null; hooks.onEditInput?.(editor.value, editor); });
  function commit(move = 'down') {
    if (!G.editing) return;
    const { r, c, original } = G.editing;
    const text = editor.value;
    G.editing = null;
    G.refPick = null;
    editor.hidden = true;
    if (text !== original) hooks.onCommit?.(r, c, text);
    host.focus();
    if (move) moveActive(move);
    draw();
  }
  function cancelEdit() {
    if (!G.editing) return;
    G.editing = null;
    G.refPick = null;
    editor.hidden = true;
    host.focus();
    hooks.onEditCancel?.();
    draw();
  }
  // a fórmula aceita uma referência na posição do cursor?
  function wantsRef() {
    if (!G.editing || !editor.value.startsWith('=')) return false;
    const before = editor.value.slice(0, editor.selectionStart);
    return /[=(;,+\-*/^&<>:]\s*$/.test(before) || G.refPick;
  }
  function insertRef(g) {
    const text = g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}`;
    const ref = G.refSheet !== undefined && G.refSheet !== G.editSheet ? `${quoteSheet(book.sheets[book.active].name)}!${text}` : text;
    const start = G.refPick ? G.refPick.start : editor.selectionStart;
    const end = editor.selectionEnd;
    editor.value = editor.value.slice(0, start) + ref + editor.value.slice(end);
    editor.setSelectionRange(start + ref.length, start + ref.length);
    G.refPick = { ...g, start };
    autosizeEditor();
    hooks.onEditInput?.(editor.value, editor);
    draw();
  }
  const quoteSheet = (n) => (/^[A-Za-z_][\w.]*$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`);

  editor.addEventListener('keydown', (e) => {
    if (hooks.onEditorKey?.(e)) return;
    if (e.key === 'Enter' && !e.altKey) { e.preventDefault(); commit(e.shiftKey ? 'up' : 'down'); }
    else if (e.key === 'Enter' && e.altKey) { e.preventDefault(); const p = editor.selectionStart; editor.setRangeText('\n', p, editor.selectionEnd, 'end'); autosizeEditor(); }
    else if (e.key === 'Tab') { e.preventDefault(); commit(e.shiftKey ? 'left' : 'tab'); }
    else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
    else if (G.editStartedByTyping && /^Arrow/.test(e.key) && !wantsRef()) { e.preventDefault(); commit({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key]); }
    else if (/^Arrow/.test(e.key) && wantsRef()) {
      // setas apontam células para a fórmula
      e.preventDefault();
      const base = G.refPick || { r1: G.editing.r, c1: G.editing.c, r2: G.editing.r, c2: G.editing.c };
      const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      const r = clamp((e.shiftKey ? base.r2 : base.r1) + d[0], 0, MAX_ROWS - 1);
      const c = clamp((e.shiftKey ? base.c2 : base.c1) + d[1], 0, MAX_COLS - 1);
      insertRef(e.shiftKey ? { r1: base.r1, c1: base.c1, r2: r, c2: c } : { r1: r, c1: c, r2: r, c2: c });
    }
    e.stopPropagation();
  });

  // ---------- movimento ----------
  function moveActive(dir, extend = false, jump = false) {
    const s = G.sel;
    if (dir === 'tab') { if (G.tabStart === undefined || G.tabStart === null) G.tabStart = s.ac; dir = 'right'; }
    else if (dir === 'down' && G.tabStart !== undefined && G.tabStart !== null && (s.r1 === s.r2 && s.c1 === s.c2)) { const col = G.tabStart; G.tabStart = null; select(s.ar + 1, col); return; }
    else G.tabStart = null;
    let r = extend ? (G.lastMove === 'r1' ? s.r1 : s.r2) : s.ar;
    let c = extend ? (G.lastMove === 'c1' ? s.c1 : s.c2) : s.ac;
    const d = typeof dir === 'string' ? { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[dir] : dir;
    if (!d) return;
    // dentro de uma seleção, Enter/Tab percorrem só a seleção
    const multi = !extend && !jump && (s.r1 !== s.r2 || s.c1 !== s.c2) && (dir === 'down' || dir === 'up' || dir === 'right' || dir === 'left') && G.cycle;
    if (multi) {
      let nr = s.ar + d[0]; let nc = s.ac + d[1];
      if (nr > s.r2) { nr = s.r1; nc = nc + 1 > s.c2 ? s.c1 : nc + 1; } else if (nr < s.r1) { nr = s.r2; nc = nc - 1 < s.c1 ? s.c2 : nc - 1; }
      if (nc > s.c2) { nc = s.c1; nr = nr + 1 > s.r2 ? s.r1 : nr + 1; } else if (nc < s.c1) { nc = s.c2; nr = nr - 1 < s.r1 ? s.r2 : nr - 1; }
      G.sel = { ...s, ar: nr, ac: nc };
      scrollIntoView(nr, nc);
      draw();
      hooks.onSelect?.(G.sel);
      return;
    }
    if (jump) [r, c] = jumpEdge(r, c, d);
    else {
      // pula mesclagens e linhas/colunas ocultas
      const m = book.mergeAt(r, c);
      if (m && !extend) { if (d[0] > 0) r = m.r2; if (d[1] > 0) c = m.c2; if (d[0] < 0) r = m.r1; if (d[1] < 0) c = m.c1; }
      r += d[0]; c += d[1];
      while (r > 0 && r < MAX_ROWS - 1 && rowH(r) === 0) r += d[0] || 1;
      while (c > 0 && c < MAX_COLS - 1 && colW(c) === 0) c += d[1] || 1;
    }
    r = clamp(r, 0, MAX_ROWS - 1); c = clamp(c, 0, MAX_COLS - 1);
    if (extend) {
      G.lastMove = d[0] ? (r < s.ar ? 'r1' : 'r2') : (c < s.ac ? 'c1' : 'c2');
      if (d[0]) select(Math.min(r, s.ar), s.c1, Math.max(r, s.ar), s.c2, s.ar, s.ac);
      else select(s.r1, Math.min(c, s.ac), s.r2, Math.max(c, s.ac), s.ar, s.ac);
    } else {
      G.lastMove = null;
      const m = book.mergeAt(r, c);
      if (m) select(m.r1, m.c1, m.r2, m.c2, m.r1, m.c1); else select(r, c);
    }
  }
  // Ctrl+seta: vai até a borda do bloco de dados (como no Excel)
  function jumpEdge(r, c, d) {
    const filled = (rr, cc) => !book.isEmpty(rr, cc);
    const u = book.used();
    const limR = Math.max(u.rows, r + 1); const limC = Math.max(u.cols, c + 1);
    const step = () => { r += d[0]; c += d[1]; };
    const inside = () => r >= 0 && c >= 0 && r < limR && c < limC;
    const startFilled = filled(r, c);
    step();
    if (!inside()) { if (d[0] > 0) return [Math.max(r - 1, limR - 1) >= r ? r : MAX_ROWS - 1, c]; if (d[1] > 0) return [r, MAX_COLS - 1]; return [Math.max(0, r), Math.max(0, c)]; }
    if (startFilled && filled(r, c)) { while (inside() && filled(r, c)) step(); return [r - d[0], c - d[1]]; }
    while (inside() && !filled(r, c)) step();
    if (!inside()) return d[0] > 0 ? [MAX_ROWS - 1, c] : d[1] > 0 ? [r, MAX_COLS - 1] : [Math.max(0, r), Math.max(0, c)];
    return [r, c];
  }

  // ---------- mouse ----------
  let drag = null;
  host.tabIndex = 0;
  function hitResize(x, y) {
    if (y < HH && x > HW) {
      const { c } = cellAtPoint(x, HH + 1);
      const right = colX(c) + z(colW(c));
      if (Math.abs(x - right) <= 4) return { axis: 'c', i: c };
      const left = colX(c);
      if (Math.abs(x - left) <= 4 && c > 0) return { axis: 'c', i: c - 1 };
    }
    if (x < HW && y > HH) {
      const { r } = cellAtPoint(HW + 1, y);
      const bottom = rowY(r) + z(rowH(r));
      if (Math.abs(y - bottom) <= 3) return { axis: 'r', i: r };
      if (Math.abs(y - rowY(r)) <= 3 && r > 0) return { axis: 'r', i: r - 1 };
    }
    return null;
  }
  function onFillHandle(x, y) {
    const g = expandForMerges(G.sel);
    const b = cellRect(g.r2, g.c2);
    return Math.abs(x - (b.x + b.w)) <= 5 && Math.abs(y - (b.y + b.h)) <= 5;
  }
  const local = (e) => { const b = host.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };

  host.addEventListener('pointermove', (e) => {
    if (drag) return;
    const { x, y } = local(e);
    const rz = hitResize(x, y);
    host.style.cursor = rz ? (rz.axis === 'c' ? 'col-resize' : 'row-resize') : onFillHandle(x, y) ? 'crosshair' : x < HW && y > HH ? 'e-resize' : y < HH && x > HW ? 's-resize' : 'cell';
    if (filterButtonAt(x, y)) host.style.cursor = 'default';
    if (x > HW && y > HH) { const p = cellAtPoint(x, y); const nt = book.style(p.r, p.c)?.note || ''; if (host.title !== nt) host.title = nt; } else if (host.title) host.title = '';
  });
  host.addEventListener('pointerdown', (e) => {
    if (e.target === editor) return;
    const { x, y } = local(e);
    if (x > W - 17 || y > H - 17) return; // barras de rolagem
    if (e.button === 2) {
      // botão direito dentro da seleção mantém a seleção
      const { r, c } = cellAtPoint(x, y);
      const g = selRange();
      if (!(r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2)) {
        if (y < HH && x > HW) select(0, c, MAX_ROWS - 1, c, rowAtTop(), c, false);
        else if (x < HW && y > HH) select(r, 0, r, MAX_COLS - 1, r, 0, false);
        else if (x > HW && y > HH) select(r, c);
      }
      return;
    }
    e.preventDefault();
    host.setPointerCapture(e.pointerId);
    const fb = filterButtonAt(x, y);
    if (fb) { hooks.onFilterButton?.(fb.c, fb.rect); return; }
    const lb = G.listBtn;
    if (lb && x >= lb.x && x <= lb.x + lb.w && y >= lb.y && y <= lb.y + lb.h) { hooks.onListButton?.(); return; }
    const rz = hitResize(x, y);
    if (rz) { drag = { type: 'resize', ...rz, start: rz.axis === 'c' ? x : y, orig: rz.axis === 'c' ? colW(rz.i) : rowH(rz.i) }; return; }
    if (x < HW && y < HH) { if (G.editing) commit(null); select(0, 0, MAX_ROWS - 1, MAX_COLS - 1, 0, 0, false); return; }
    const { r, c } = cellAtPoint(x, y);
    // apontando células enquanto digita uma fórmula
    if (G.editing && wantsRef() && x > HW && y > HH) {
      e.preventDefault();
      drag = { type: 'ref', r, c };
      insertRef({ r1: r, c1: c, r2: r, c2: c });
      return;
    }
    if (G.editing) commit(null);
    if (onFillHandle(x, y)) { drag = { type: 'fill', from: { ...selRange() } }; return; }
    if (y < HH) { // cabeçalho de coluna
      const ac = e.shiftKey ? G.sel.ac : c;
      drag = { type: 'cols', anchor: ac };
      select(0, Math.min(ac, c), MAX_ROWS - 1, Math.max(ac, c), rowAtTop(), ac, false);
      return;
    }
    if (x < HW) {
      const ar = e.shiftKey ? G.sel.ar : r;
      drag = { type: 'rows', anchor: ar };
      select(Math.min(ar, r), 0, Math.max(ar, r), MAX_COLS - 1, ar, 0, false);
      return;
    }
    if (e.shiftKey) { const s = G.sel; select(Math.min(s.ar, r), Math.min(s.ac, c), Math.max(s.ar, r), Math.max(s.ac, c), s.ar, s.ac, false); }
    else { const m = book.mergeAt(r, c); if (m) select(m.r1, m.c1, m.r2, m.c2, m.r1, m.c1, false); else select(r, c, r, c, r, c, false); }
    drag = { type: 'cells' };
    host.focus();
  });
  const rowAtTop = () => Math.max(frozen().r, rowAt(scroller.scrollTop / G.zoom + rowPos(frozen().r)));
  host.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { x, y } = local(e);
    // rolagem automática ao arrastar para fora
    if (drag.type !== 'resize') {
      if (y > H - 20) scroller.scrollTop += 20; else if (y < HH + 5 && scroller.scrollTop > 0) scroller.scrollTop -= 20;
      if (x > W - 20) scroller.scrollLeft += 20; else if (x < HW + 5 && scroller.scrollLeft > 0) scroller.scrollLeft -= 20;
    }
    const { r, c } = cellAtPoint(Math.max(HW + 1, x), Math.max(HH + 1, y));
    if (drag.type === 'resize') {
      const v = Math.max(drag.axis === 'c' ? 2 : 4, drag.orig + ((drag.axis === 'c' ? x : y) - drag.start) / G.zoom);
      drag.value = Math.round(v);
      hooks.onResizePreview?.(drag);
      const S = sh();
      (drag.axis === 'c' ? S.cols : S.rows).set(drag.i, drag.value);
      invalidateSizes(); updateExtent(); draw();
    } else if (drag.type === 'cells') {
      const s = G.sel;
      select(Math.min(s.ar, r), Math.min(s.ac, c), Math.max(s.ar, r), Math.max(s.ac, c), s.ar, s.ac, false);
    } else if (drag.type === 'cols') select(0, Math.min(drag.anchor, c), MAX_ROWS - 1, Math.max(drag.anchor, c), G.sel.ar, drag.anchor, false);
    else if (drag.type === 'rows') select(Math.min(drag.anchor, r), 0, Math.max(drag.anchor, r), MAX_COLS - 1, drag.anchor, 0, false);
    else if (drag.type === 'ref') insertRef({ r1: Math.min(drag.r, r), c1: Math.min(drag.c, c), r2: Math.max(drag.r, r), c2: Math.max(drag.c, c) });
    else if (drag.type === 'fill') {
      const f = drag.from;
      // estende na direção de maior distância
      const dr = r > f.r2 ? r - f.r2 : r < f.r1 ? r - f.r1 : 0;
      const dc = c > f.c2 ? c - f.c2 : c < f.c1 ? c - f.c1 : 0;
      if (Math.abs(dr) >= Math.abs(dc) && dr) G.fillPreview = dr > 0 ? { r1: f.r1, c1: f.c1, r2: r, c2: f.c2 } : { r1: r, c1: f.c1, r2: f.r2, c2: f.c2 };
      else if (dc) G.fillPreview = dc > 0 ? { r1: f.r1, c1: f.c1, r2: f.r2, c2: c } : { r1: f.r1, c1: c, r2: f.r2, c2: f.c2 };
      else G.fillPreview = null;
      draw();
    }
  });
  host.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.type === 'resize' && d.value !== undefined) hooks.onResize?.(d.axis, d.i, d.value, d.orig);
    if (d.type === 'fill' && G.fillPreview) { const to = G.fillPreview; G.fillPreview = null; hooks.onFill?.(d.from, to); }
    if (d.type === 'ref') editor.focus();
    draw();
  });
  host.addEventListener('dblclick', (e) => {
    const { x, y } = local(e);
    const rz = hitResize(x, y);
    if (rz) { hooks.onAutoFit?.(rz.axis, rz.i); return; }
    if (x > HW && y > HH && !G.editing) { G.editStartedByTyping = false; startEdit(); }
  });
  host.addEventListener('wheel', (e) => {
    if (e.ctrlKey) { e.preventDefault(); hooks.onZoomWheel?.(e.deltaY < 0 ? 1 : -1); return; }
    e.preventDefault();
    if (e.shiftKey) scroller.scrollLeft += e.deltaY; else { scroller.scrollTop += e.deltaY; scroller.scrollLeft += e.deltaX; }
  }, { passive: false });

  // ---------- API ----------
  const api = {
    host, editor,
    get sel() { return G.sel; },
    get editing() { return !!G.editing; },
    get zoom() { return G.zoom; },
    set cycle(v) { G.cycle = v; },
    selRange,
    select,
    moveActive,
    startEdit: (initial) => { G.editStartedByTyping = initial !== undefined; startEdit(initial); },
    commit,
    cancelEdit,
    insertRef,
    setCopyRange(g) { G.copyRange = g ? { ...g, sheet: book.active } : null; draw(); },
    get copyRange() { return G.copyRange; },
    setZoom(v) { G.zoom = Math.max(0.1, Math.min(4, v)); updateExtent(); draw(); hooks.onView?.(); },
    refresh() { invalidateSizes(); updateExtent(); draw(); hooks.onView?.(); },
    redraw: draw,
    paintNow: () => paint(),
    cellRect,
    cellAtPoint,
    scrollTo(r, c) { scrollIntoView(r, c); draw(); },
    origin: () => ({ HW, HH }),
    viewTopLeft: () => ({ r: rowAtTop(), c: Math.max(frozen().c, colAt(scroller.scrollLeft / G.zoom + colPos(frozen().c))) }),
    resetScroll() { scroller.scrollTop = 0; scroller.scrollLeft = 0; },
    measure(text, st) { ctx.font = fontOf(st).css; return ctx.measureText(text).width / G.zoom; },
  };
  resize();
  return api;
}
export { HW, HH };
