// Gráficos flutuantes sobre a grade (Chart.js): colunas, barras, linhas, pizza, rosca, área e dispersão.
// Ficam guardados na planilha: { id, type, range, title, x, y, w, h, byRow } (x/y/w/h em px lógicos, sem zoom).
// Fórmulas LaTeX usam a mesma camada flutuante: { id, kind: 'formula', png, formula: { latex, display, color, size }, x, y, w, h }.
import { Chart, registerables } from 'chart.js';
import { parseRange } from './lang.js';

Chart.register(...registerables);
Chart.defaults.font.family = '"Aptos Narrow", Aptos, Calibri, "Segoe UI", sans-serif';
Chart.defaults.color = '#444';
const PALETTE = ['#156082', '#e97132', '#196b24', '#0f9ed5', '#a02b93', '#4ea72e', '#7f7f7f', '#f2aa84', '#0e2841', '#d86ecc'];
export const CHART_TYPES = { column: 'Colunas', bar: 'Barras', line: 'Linhas', pie: 'Pizza', doughnut: 'Rosca', area: 'Área', scatter: 'Dispersão' };

export function createCharts(layer, book, grid, hooks) {
  const live = new Map(); // id -> { el, chart, key }
  let selected = null;

  // monta séries a partir do intervalo: 1ª linha = nomes das séries (se for texto), 1ª coluna = categorias
  // gráfico vindo de um .xlsx: séries com referências (valores ao vivo da planilha) e o último valor salvo como reserva
  function resolve(ref, cache, host) {
    const m = /^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(String(ref || '').replace(/\$/g, '').replace(/^=/, ''));
    const g = m && parseRange(m[3]);
    const idx = m ? book.sheets.findIndex((s) => s.name.toLowerCase() === (m[1] ? m[1].replace(/''/g, "'") : m[2]).toLowerCase()) : -1;
    if (!g || idx < 0) return cache || [];
    const out = [];
    for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) out.push(book.value(r, c, idx));
    return out;
  }
  function seriesData(def) {
    const txt = (v) => (v === null || v === undefined || typeof v === 'object' ? '' : String(v));
    const first = def.series[0];
    const labels = (first.cat ? resolve(first.cat.f, first.cat.cache) : first.val.cache.map((_, i) => i + 1)).map((v, i) => (v === null || v === undefined ? String(i + 1) : txt(v)));
    const sets = def.series.map((s, i) => ({ label: s.nameRef ? txt(resolve(s.nameRef, [s.name])[0]) || s.name : s.name || `Série${i + 1}`, color: s.color, data: resolve(s.val.f, s.val.cache).map(num) }));
    return { labels, sets };
  }
  function dataOf(def) {
    if (def.series?.length && def.range === def.seriesRange) return seriesData(def);
    const g = def.range ? parseRange(def.range) : null;
    if (!g) return { labels: [], sets: [] };
    const sheetIdx = def.sheet ?? book.active;
    const val = (r, c) => book.value(r, c, sheetIdx);
    const txt = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? '' : String(v));
    const headRow = [...Array(g.c2 - g.c1 + 1)].some((_, j) => typeof val(g.r1, g.c1 + j) === 'string');
    const headCol = [...Array(g.r2 - g.r1 + 1)].some((_, i) => typeof val(g.r1 + i, g.c1) === 'string' && i > 0) || (g.c2 > g.c1 && typeof val(g.r1 + (headRow ? 1 : 0), g.c1) === 'string');
    const r0 = g.r1 + (headRow ? 1 : 0);
    const c0 = g.c1 + (headCol ? 1 : 0);
    let labels = []; let sets = [];
    if (!def.byRow) {
      for (let r = r0; r <= g.r2; r++) labels.push(headCol ? txt(val(r, g.c1)) : String(r - r0 + 1));
      for (let c = c0; c <= g.c2; c++) sets.push({ label: headRow ? txt(val(g.r1, c)) : `Série${c - c0 + 1}`, data: labels.map((_, i) => num(val(r0 + i, c))) });
    } else {
      for (let c = c0; c <= g.c2; c++) labels.push(headRow ? txt(val(g.r1, c)) : String(c - c0 + 1));
      for (let r = r0; r <= g.r2; r++) sets.push({ label: headCol ? txt(val(r, g.c1)) : `Série${r - r0 + 1}`, data: labels.map((_, i) => num(val(r, c0 + i))) });
    }
    return { labels, sets };
  }
  const num = (v) => (typeof v === 'number' ? v : typeof v === 'boolean' ? +v : null);

  function config(def) {
    const { labels, sets } = dataOf(def);
    const t = def.type;
    const pie = t === 'pie' || t === 'doughnut';
    const datasets = (pie ? sets.slice(0, 1) : sets).map((s, i) => ({
      label: s.label,
      data: t === 'scatter' ? s.data.map((y, k) => ({ x: num(+labels[k]) ?? k + 1, y })) : s.data,
      backgroundColor: pie ? labels.map((_, k) => PALETTE[k % PALETTE.length]) : t === 'area' ? `${s.color || PALETTE[i % 10]}66` : s.color || PALETTE[i % 10],
      borderColor: pie ? '#fff' : s.color || PALETTE[i % 10],
      borderWidth: pie ? 2 : t === 'line' || t === 'area' || t === 'scatter' ? 2.5 : 0,
      fill: t === 'area',
      tension: 0.15,
      pointRadius: t === 'scatter' ? 4 : 3,
    }));
    return {
      type: t === 'column' || t === 'bar' ? 'bar' : t === 'area' ? 'line' : t,
      data: { labels, datasets },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
        indexAxis: t === 'bar' ? 'y' : 'x',
        locale: 'pt-BR',
        plugins: {
          title: { display: !!def.title, text: def.title, font: { size: 16, weight: 'normal' }, color: '#333' },
          legend: { display: def.legend === undefined ? pie || datasets.length > 1 : !!def.legend, position: 'bottom' },
        },
        scales: pie ? {} : { x: { stacked: !!def.stacked, grid: { display: t === 'bar' || t === 'scatter' } }, y: { stacked: !!def.stacked, beginAtZero: true, grid: { color: '#e6e6e6' } } },
      },
    };
  }

  function place(def, el) {
    const o = grid.cellRect(0, 0);
    const zm = grid.zoom;
    Object.assign(el.style, { left: `${o.x + def.x * zm}px`, top: `${o.y + def.y * zm}px`, width: `${def.w * zm}px`, height: `${def.h * zm}px` });
  }

  function render() {
    const defs = book.sheet.charts;
    const ids = new Set(defs.map((d) => d.id));
    for (const [id, l] of live) if (!ids.has(id) || l.sheet !== book.active) { l.chart?.destroy(); l.el.remove(); live.delete(id); }
    for (const def of defs) {
      let l = live.get(def.id);
      if (!l && def.kind === 'shape') {
        const el = document.createElement('div');
        el.className = 'chart-box shape-box';
        el.innerHTML = '<div class="shape-text"></div><span class="h se"></span>';
        layer.appendChild(el);
        l = { el, chart: null, key: '', sheet: book.active };
        live.set(def.id, l);
        bindDrag(def, el);
      }
      if (def.kind === 'shape') {
        Object.assign(l.el.style, { background: def.fill || 'transparent', borderColor: def.line || 'transparent', borderRadius: /ellipse/.test(def.geom || '') ? '50%' : /roundRect/.test(def.geom || '') ? '10px' : '0', color: def.color || '#000', fontSize: `${(def.size || 11) * (96 / 72) * grid.zoom}px`, fontWeight: def.b ? 'bold' : 'normal', textAlign: def.h === 'ctr' ? 'center' : def.h === 'r' ? 'right' : 'left' });
        l.el.firstChild.textContent = def.text || '';
        l.el.classList.toggle('sel', selected === def.id);
        place(def, l.el);
        continue;
      }
      if (!l && (def.kind === 'formula' || def.kind === 'image')) {
        const el = document.createElement('div');
        el.className = 'chart-box formula-box';
        el.innerHTML = '<img draggable="false" alt=""><span class="h se"></span>';
        layer.appendChild(el);
        l = { el, chart: null, key: '', sheet: book.active };
        live.set(def.id, l);
        bindDrag(def, el);
        if (def.kind === 'formula') el.addEventListener('dblclick', () => hooks.onEdit?.(book.sheet.charts.find((d) => d.id === def.id)));
      }
      if (def.kind === 'formula' || def.kind === 'image') {
        const im = l.el.querySelector('img');
        if (im.getAttribute('src') !== def.png) im.src = def.png;
        l.el.classList.toggle('sel', selected === def.id);
        place(def, l.el);
        continue;
      }
      if (!l) {
        const el = document.createElement('div');
        el.className = 'chart-box';
        el.innerHTML = '<canvas></canvas><span class="h se"></span><span class="h e"></span><span class="h s"></span>';
        layer.appendChild(el);
        l = { el, chart: new Chart(el.querySelector('canvas'), config(def)), key: '', sheet: book.active };
        live.set(def.id, l);
        bindDrag(def, el);
      }
      const k = JSON.stringify([def.type, def.range, def.title, def.byRow, def.legend, def.stacked]);
      if (k !== l.key) { const cfg = config(def); l.chart.config.type = cfg.type; l.chart.data = cfg.data; l.chart.options = cfg.options; l.chart.update('none'); l.key = k; }
      l.el.classList.toggle('sel', selected === def.id);
      place(def, l.el);
    }
  }
  // dados mudaram: recalcula todos
  function refreshData() { for (const [id, l] of live) { if (!l.chart) continue; const def = book.sheet.charts.find((d) => d.id === id); if (def) { l.chart.data = config(def).data; l.chart.update('none'); } } render(); }
  function reposition() { for (const [id, l] of live) { const def = book.sheet.charts.find((d) => d.id === id); if (def) place(def, l.el); } }

  function bindDrag(def0, el) {
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const def = book.sheet.charts.find((d) => d.id === def0.id);
      if (!def) return;
      select(def.id);
      const handle = e.target.classList.contains('h') ? [...e.target.classList].find((c) => c !== 'h') : null;
      const sx = e.clientX; const sy = e.clientY;
      const orig = { ...def };
      const zm = grid.zoom;
      hooks.beforeChange?.();
      el.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = (ev.clientX - sx) / zm; const dy = (ev.clientY - sy) / zm;
        if (!handle) { def.x = Math.max(0, orig.x + dx); def.y = Math.max(0, orig.y + dy); }
        else { if (def.kind === 'formula' || def.kind === 'image') { const w = Math.max(20, orig.w + dx); def.h = orig.h * (w / orig.w); def.w = w; } else { if (handle.includes('e')) def.w = Math.max(120, orig.w + dx); if (handle.includes('s')) def.h = Math.max(90, orig.h + dy); } }
        place(def, el);
      };
      const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); hooks.afterChange?.(); live.get(def.id)?.chart?.resize(); };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    });
  }
  function select(id) {
    selected = id;
    for (const [k, l] of live) l.el.classList.toggle('sel', k === id);
    const d = id ? book.sheet.charts.find((x) => x.id === id) : null;
    hooks.onSelect?.(d && (d.kind === 'formula' || d.kind === 'image' || d.kind === 'shape') ? null : d);
  }

  function add(type, range) {
    const g = parseRange(range);
    const R = grid.cellRect(g.r1, g.c2 + 1);
    const o = grid.cellRect(0, 0);
    const def = { id: `ch${Date.now().toString(36)}`, type, range, title: '', x: (R.x - o.x) / grid.zoom + 20, y: (R.y - o.y) / grid.zoom, w: 480, h: 290 };
    book.sheet.charts.push(def);
    render();
    select(def.id);
    return def;
  }
  // imagem de cada gráfico (para imprimir/PDF)
  function images() { return [...live.values()].map((l) => (l.chart ? l.chart.toBase64Image('image/png', 1) : l.el.querySelector('img')?.src)).filter(Boolean); }

  function addFormula(r) {
    const def = { id: `fx${Date.now().toString(36)}`, kind: 'formula', png: r.png, formula: { latex: r.latex, display: r.display, color: r.color, size: r.size }, x: 40, y: 40, w: r.width, h: r.height, fw: r.width };
    book.sheet.charts.push(def);
    render();
    select(def.id);
    return def;
  }
  return { render, addFormula, refreshData, reposition, add, select, get selected() { return selected && book.sheet.charts.find((d) => d.id === selected); }, images };
}
