import '../theme.js';
// Modo Planilhas: liga a grade, a pasta de trabalho, a faixa de opções, a barra de fórmulas e os arquivos.
import { hydrateIcons } from '../icons.js';
import { initShell, select as shellSelect } from '../shell/shell.js';
import { initCloud, cloudCall } from '../cloud.js';
import { initClaudeSheet } from '../claude/sheet.js';
import { initClaudeRibbon } from '../claude/ribbon.js';
import { menu, openMenu, closeMenu, menuOpenFor, dialog, alertBox, esc, dialogOpen } from '../menu.js';
import { Book, MAX_ROWS, MAX_COLS, DEFAULT_W, DEFAULT_H } from './book.js';
import { createGrid } from './grid.js';
import { createCharts, CHART_TYPES } from './charts.js';
import { openFormulaDialog } from '../formula/editor.js';
import { cfContext, cfStyle, applyFilter, currentRegion, CF_PRESETS } from './rules.js';
import { series } from './fill.js';
import { parseRange, rangeText, addr, parseAddr, colName, formatValue, FORMATS, FN_CATS, FN_HINTS, ptName, allFunctions, toEN, isDateFormat, generalNumber } from './lang.js';

const $ = (id) => document.getElementById(id);
hydrateIcons();
// shell visual (menu lateral, cabeçalho, barra de ferramentas, gaveta Arquivo, Ctrl+K): ver src/shell/shell.js
initShell({
  id: 'sheet', defaultTab: 'home',
  library: {
    kind: 'xlsx', getPath: () => S.path, getTitle: () => S.name,
    insertRef: (_items, texts) => { const { r, c } = active(); texts.forEach((t, i) => commitCell(r + i, c, t)); },
    leave: async (mode, payload) => { if (await confirmDiscard()) { window.api.setDirty(false); window.api.switchMode(mode, payload || {}); } },
  },
  onFile: (pane) => openBackstage(pane || 'home'),
  onSearchText: (q) => { lastFind = q; findDialog('find'); },
});

// ---------- estado ----------
const book = new Book();
const S = { name: 'Pasta1', path: null, dirty: false, autosave: false, showFormulas: false, page: { orientation: 'portrait', size: 'A4', margins: 'normal', area: null }, names: [] };
const undoStack = [];
const redoStack = [];
let painter = null; // estilo copiado pelo pincel
let cfCache = null;
let version = 0;

const grid = createGrid($('grid'), book, {
  onSelect: () => { syncUI(); charts.select(null); },
  onCommit: (r, c, text) => commitCell(r, c, text),
  onEditStart: (v) => { $('formulaInput').value = v; setEditUI(true); },
  onEditInput: (v, ed) => { if (document.activeElement !== $('formulaInput')) $('formulaInput').value = v; autocomplete(v, ed); },
  onEditCancel: () => { setEditUI(false); hideAC(); syncUI(); },
  onEditorKey: (e) => acKey(e),
  onResize: (axis, i, value, orig) => {
    const sh = book.sheet;
    const map = axis === 'c' ? sh.cols : sh.rows;
    map.set(i, orig);
    act(() => { applySize(axis, i, value); });
  },
  onAutoFit: (axis, i) => act(() => autoFit(axis, i)),
  onFill: (from, to) => act(() => fillRange(from, to)),
  onView: () => charts?.reposition(),
  onFilterButton: (c, rect) => filterPopup(c, rect),
  onZoomWheel: (d) => setZoom(grid.zoom * 100 + d * 10),
  cfContext: () => (cfCache ||= cfContext(book)),
  cfStyle: (r, c, ctx) => cfStyle(book, r, c, ctx),
  hasList: (r, c) => !!listAt(r, c),
  onListButton: () => validationMenu(),
});
const charts = createCharts($('charts'), book, grid, {
  onSelect: (def) => { document.querySelector('.tab[data-tab="chart"]').hidden = !def; if (!def && activeTab === 'chart') selectTab('home'); else if (def) selectTab('chart'); },
  beforeChange: () => pushUndo(),
  afterChange: () => markDirty(),
  onEdit: (def) => insertFormula(def),
});

// ---------- desfazer/refazer ----------
function pushUndo(scope = 'sheet') {
  undoStack.push(scope === 'book' ? { model: book.toModel() } : book.snapshot());
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}
// toda alteração passa por aqui: guarda o estado para desfazer, aplica e redesenha
function act(fn, scope = 'sheet') {
  pushUndo(scope);
  try { fn(); } catch (e) { undoStack.pop(); alertBox('Planilhas', e.message); }
  changed();
}
function changed() {
  version++;
  cfCache = null;
  if (book.sheet.filter) applyFilter(book);
  markDirty();
  grid.refresh();
  charts.refreshData();
  renderTabs();
  syncUI();
}
function restoreFrom(stack, other) {
  const s = stack.pop();
  if (!s) return;
  if (s.model) { other.push({ model: book.toModel() }); book.fromModel(s.model); }
  else { other.push(book.snapshot(book.sheets.findIndex((x) => x.name === s.name) >= 0 ? book.sheets.findIndex((x) => x.name === s.name) : s.i)); book.active = book.restore(s); }
  changed();
}
const undo = () => { if (grid.editing) { grid.cancelEdit(); return; } restoreFrom(undoStack, redoStack); };
const redo = () => restoreFrom(redoStack, undoStack);

// ---------- seleção efetiva (colunas/linhas inteiras ficam limitadas à área usada) ----------
function eff(g = grid.selRange()) {
  const u = book.used();
  return { r1: g.r1, c1: g.c1, r2: g.r2 >= MAX_ROWS - 1 ? Math.max(g.r1, u.rows - 1) : g.r2, c2: g.c2 >= MAX_COLS - 1 ? Math.max(g.c1, u.cols - 1) : g.c2 };
}
function eachCell(g, fn) { for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) fn(r, c); }
const active = () => ({ r: grid.sel.ar, c: grid.sel.ac });
const activeStyle = () => book.style(grid.sel.ar, grid.sel.ac) || {};

// aplica um estilo (objeto ou função) às células selecionadas
function styleSel(patch) {
  act(() => eachCell(eff(), (r, c) => book.setStyle(r, c, typeof patch === 'function' ? patch(book.style(r, c) || {}, r, c) : patch)));
}
// alterna uma propriedade com base na célula ativa (como os botões N/I/S do Excel)
const toggle = (prop) => { const on = !activeStyle()[prop]; styleSel({ [prop]: on || undefined }); };

// ---------- editar célula ----------
function commitCell(r, c, text) {
  const v = listAt(r, c);
  if (v && text !== '' && !v.list.some((o) => o.toLowerCase() === text.toLowerCase())) {
    alertBox('Validação de Dados', `Este valor não corresponde às restrições de validação de dados definidas para esta célula.\n\nValores permitidos: ${v.list.join(', ')}`);
    grid.select(r, c);
    return;
  }
  act(() => book.input(r, c, text));
  setEditUI(false);
  hideAC();
}
// lista de validação da célula (índice por planilha, refeito quando as regras mudam)
function listAt(r, c) {
  const v = book.sheet.validation;
  if (!v || !v.length) return null;
  for (const x of v) { if (x._g === undefined) x._g = parseRange(x.range); const g = x._g; if (g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) return x; }
  return null;
}
const inRange = (range, r, c) => { const g = parseRange(range); return g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2; };

// ---------- barra de fórmulas e caixa de nome ----------
const fi = $('formulaInput');
function setEditUI(on) {
  $('fbCancel').disabled = !on;
  $('fbEnter').disabled = !on;
  $('sbMode').textContent = on ? (fi.value.startsWith('=') ? 'Apontar' : 'Inserir') : 'Pronto';
}
function syncUI() {
  const s = grid.sel;
  const g = grid.selRange();
  const full = g.r1 === 0 && g.r2 >= MAX_ROWS - 1 ? `${colName(g.c1)}:${colName(g.c2)}` : g.c1 === 0 && g.c2 >= MAX_COLS - 1 ? `${g.r1 + 1}:${g.r2 + 1}` : null;
  if (document.activeElement !== $('nameBox')) $('nameBox').value = g.r1 === g.r2 && g.c1 === g.c2 || book.mergeAt(s.ar, s.ac) && rangeText(book.mergeAt(s.ar, s.ac)) === rangeText(g) ? addr(s.ar, s.ac) : (full || rangeText(g));
  if (!grid.editing) fi.value = book.editText(s.ar, s.ac);
  const st = activeStyle();
  $('fontInput').value = st.font || book.defaults.font;
  $('sizeInput').value = String(st.size || book.defaults.size).replace('.', ',');
  const fmt = st.fmt || 'General';
  $('fmtInput').value = (FORMATS.find((f) => f.id === fmt)?.label) || (isDateFormat(fmt) ? 'Data' : /%/.test(fmt) ? 'Porcentagem' : /R\$/.test(fmt) ? 'Moeda' : fmt === 'General' ? 'Geral' : 'Personalizado');
  const on = (act, v) => document.querySelectorAll(`[data-act="${act}"]`).forEach((b) => b.classList.toggle('on', !!v));
  on('bold', st.b); on('italic', st.i); on('underline', st.u); on('strike', st.s);
  on('alignLeft', st.h === 'left'); on('alignCenter', st.h === 'center'); on('alignRight', st.h === 'right');
  on('vTop', st.v === 'top'); on('vMiddle', st.v === 'center'); on('vBottom', !st.v || st.v === 'bottom');
  on('wrap', st.wrap); on('mergeCenter', !!book.mergeAt(s.ar, s.ac));
  on('filter', !!book.sheet.filter); on('showFormulas', S.showFormulas);
  updateStats();
}
function updateStats() {
  const g = eff();
  let sum = 0; let n = 0; let cnt = 0; let cells = 0;
  for (let r = g.r1; r <= g.r2 && cells < 200000; r++) for (let c = g.c1; c <= g.c2; c++) {
    cells++;
    const v = book.value(r, c);
    if (v === null || v === undefined || v === '') continue;
    cnt++;
    if (typeof v === 'number') { sum += v; n++; }
  }
  const fmt = activeStyle().fmt;
  const show = (v) => formatValue(v, fmt && fmt !== '@' ? fmt : undefined);
  $('sbStats').textContent = cnt > 1 ? (n ? `Média: ${show(sum / n)}   Contagem: ${cnt}   Soma: ${show(sum)}` : `Contagem: ${cnt}`) : '';
}
fi.addEventListener('focus', () => { if (!grid.editing) { grid.startEdit(); fi.focus(); } });
fi.addEventListener('input', () => { grid.editor.value = fi.value; grid.editor.dispatchEvent(new Event('input')); setEditUI(true); });
fi.addEventListener('keydown', (e) => {
  if (acKey(e)) return;
  if (e.key === 'Enter' && !e.altKey) { e.preventDefault(); grid.commit(e.shiftKey ? 'up' : 'down'); }
  else if (e.key === 'Tab') { e.preventDefault(); grid.commit(e.shiftKey ? 'left' : 'tab'); }
  else if (e.key === 'Escape') { e.preventDefault(); grid.cancelEdit(); $('grid').focus(); }
  e.stopPropagation();
});
$('fbCancel').onclick = () => grid.cancelEdit();
$('fbEnter').onclick = () => grid.commit(null);
$('nameBox').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); syncUI(); $('grid').focus(); return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const t = e.target.value.trim();
  const named = S.names.find((n) => n.name.toLowerCase() === t.toLowerCase());
  const g = parseRange(named ? named.ref.replace(/^.*!/, '').replace(/\$/g, '') : t.replace(/\$/g, ''));
  if (!g) { alertBox('Caixa de Nome', 'Referência inválida. Digite algo como B3 ou A1:D10.'); return; }
  grid.select(g.r1, g.c1, g.r2, g.c2, g.r1, g.c1);
  $('grid').focus();
});
$('nameBox').addEventListener('focus', (e) => e.target.select());

// ---------- autocompletar de funções ----------
const acEl = $('acList');
let acItems = []; let acIdx = 0; let acTarget = null;
const FNS = allFunctions();
function autocomplete(text, el) {
  acTarget = el;
  if (!text.startsWith('=')) { hideAC(); showHint(null); return; }
  const caret = el.selectionStart ?? text.length;
  const before = text.slice(0, caret);
  const m = /(^|[=(;,+\-*/^&<>:\s])([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9.]*)$/.exec(before);
  showHint(before);
  if (!m) { hideAC(); return; }
  const pre = m[2].toUpperCase();
  acItems = FNS.filter((f) => f.pt.startsWith(pre)).slice(0, 14);
  if (!acItems.length || (acItems.length === 1 && acItems[0].pt === pre)) { hideAC(); return; }
  acIdx = 0;
  acEl.innerHTML = acItems.map((f, i) => `<div class="${i ? '' : 'on'}" data-i="${i}">${esc(f.pt)}<small>${esc(catOf(f.en))}</small></div>`).join('');
  const r = el.getBoundingClientRect();
  const w = $('gridwrap').getBoundingClientRect();
  acEl.style.left = `${Math.max(0, r.left - w.left)}px`;
  acEl.style.top = `${Math.max(0, r.bottom - w.top + 2)}px`;
  acEl.hidden = false;
  acEl.dataset.len = String(m[2].length);
}
const catOf = (en) => Object.entries(FN_CATS).find(([, l]) => l.includes(en))?.[0] || '';
function hideAC() { acEl.hidden = true; acItems = []; }
function acKey(e) {
  if (acEl.hidden || !acItems.length) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    acIdx = (acIdx + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length;
    acEl.querySelectorAll('div').forEach((d, i) => d.classList.toggle('on', i === acIdx));
    acEl.children[acIdx]?.scrollIntoView({ block: 'nearest' });
    return true;
  }
  if (e.key === 'Tab' || (e.key === 'Enter' && !e.altKey)) { e.preventDefault(); e.stopPropagation(); pickAC(acIdx); return true; }
  if (e.key === 'Escape') { hideAC(); e.preventDefault(); return true; }
  return false;
}
function pickAC(i) {
  const f = acItems[i];
  const el = acTarget;
  if (!f || !el) return;
  const len = +acEl.dataset.len;
  const p = el.selectionStart;
  el.value = `${el.value.slice(0, p - len)}${f.pt}(${el.value.slice(p)}`;
  const np = p - len + f.pt.length + 1;
  el.setSelectionRange(np, np);
  el.dispatchEvent(new Event('input'));
  if (el === fi) { grid.editor.value = fi.value; }
  hideAC();
  el.focus();
}
acEl.addEventListener('mousedown', (e) => { e.preventDefault(); const d = e.target.closest('[data-i]'); if (d) pickAC(+d.dataset.i); });
// dica com os argumentos da função em que o cursor está
let tipEl = null;
function showHint(before) {
  tipEl?.remove();
  tipEl = null;
  if (!before) return;
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    const ch = before[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      if (depth) { depth--; continue; }
      const m = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9.]*)$/.exec(before.slice(0, i));
      if (!m) return;
      const en = toEN(`${m[1]}(`).slice(0, -1).toUpperCase();
      const hint = FN_HINTS[en];
      if (hint === undefined) return;
      tipEl = document.createElement('div');
      tipEl.className = 'fn-tip';
      tipEl.textContent = `${ptName(en)}(${hint})`;
      const r = (acTarget || grid.editor).getBoundingClientRect();
      const w = $('gridwrap').getBoundingClientRect();
      tipEl.style.left = `${Math.max(0, r.left - w.left)}px`;
      tipEl.style.top = `${Math.max(0, r.top - w.top - 24)}px`;
      $('gridwrap').appendChild(tipEl);
      return;
    }
  }
}

// ---------- teclado da grade ----------
$('grid').addEventListener('keydown', (e) => {
  if (grid.editing || dialogOpen()) return;
  const k = e.key;
  const ctrl = e.ctrlKey || e.metaKey;
  const nav = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[k];
  if (nav) { e.preventDefault(); grid.cycle = false; grid.moveActive(nav, e.shiftKey, ctrl); return; }
  if (k === 'Enter') { e.preventDefault(); grid.cycle = true; grid.moveActive(e.shiftKey ? 'up' : 'down'); return; }
  if (k === 'Tab') { e.preventDefault(); grid.cycle = true; grid.moveActive(e.shiftKey ? 'left' : 'tab'); return; }
  if (k === 'PageDown' || k === 'PageUp') {
    e.preventDefault();
    const rows = Math.floor($('grid').clientHeight / (DEFAULT_H * grid.zoom)) - 1;
    if (e.altKey) { const s = grid.sel; grid.select(s.ar, Math.max(0, s.ac + (k === 'PageDown' ? 10 : -10))); }
    else { const s = grid.sel; grid.select(Math.max(0, s.ar + (k === 'PageDown' ? rows : -rows)), s.ac); }
    return;
  }
  if (k === 'Home') { e.preventDefault(); const s = grid.sel; if (ctrl) grid.select(0, 0); else grid.select(s.ar, 0); return; }
  if (k === 'End' && ctrl) { e.preventDefault(); const u = book.used(); grid.select(Math.max(0, u.rows - 1), Math.max(0, u.cols - 1)); return; }
  if (k === 'F2') { e.preventDefault(); grid.startEdit(); return; }
  if (k === 'Delete') { e.preventDefault(); act(() => book.clear(eff(), 'contents')); return; }
  if (k === 'Backspace') { e.preventDefault(); act(() => book.clear(eff(), 'contents')); grid.startEdit(''); return; }
  if (k === 'Escape') { grid.setCopyRange(null); return; }
  if (k === 'F4' && !ctrl) { e.preventDefault(); return; }
  if (k === 'F9') { e.preventDefault(); actions.recalc(); return; }
  if (k === 'F11' && e.shiftKey) { e.preventDefault(); actions.addSheet(); return; }
  if (k === 'F3' && e.shiftKey) { e.preventDefault(); actions.insertFunction(); return; }
  if (k === 'ArrowDown' && e.altKey) { e.preventDefault(); validationMenu(); return; }
  if (e.altKey && (k === '=' || e.code === 'Equal')) { e.preventDefault(); actions.autoSum(); return; }
  if (ctrl && e.shiftKey && (k === '%' || e.code === 'Digit5')) { e.preventDefault(); actions.percent(); return; }
  if (ctrl && !e.altKey) {
    const map = {
      n: actions.bold, i: actions.italic, s: actions.underline, 5: actions.strike, b: () => save(false), z: undo, y: redo, r: redo,
      t: () => grid.select(0, 0, MAX_ROWS - 1, MAX_COLS - 1, grid.sel.ar, grid.sel.ac), l: actions.find, u: actions.replace, g: actions.goto,
      1: actions.formatCells, k: actions.insertLink, d: actions.fillDown, a: actions.openFile, o: actions.newBook, p: actions.print,
      ';': () => insertNow('date'), ':': () => insertNow('time'), '-': () => actions.deleteMenu?.(), '+': () => actions.insertMenu?.(),
    };
    const fn = map[k.toLowerCase()] || (k === ' ' ? () => grid.select(0, grid.sel.c1, MAX_ROWS - 1, grid.sel.c2, grid.sel.ar, grid.sel.ac) : null);
    if (k === ' ' && e.shiftKey) { e.preventDefault(); grid.select(0, 0, MAX_ROWS - 1, MAX_COLS - 1); return; }
    if (fn) { e.preventDefault(); fn(); }
    return; // Ctrl+C/X/V ficam para os eventos de copiar/colar
  }
  if (e.shiftKey && k === ' ') { e.preventDefault(); grid.select(grid.sel.r1, 0, grid.sel.r2, MAX_COLS - 1, grid.sel.ar, grid.sel.ac); return; }
  // digitar começa a editar (substitui o conteúdo, como no Excel)
  if (k.length === 1 && !e.altKey) { e.preventDefault(); grid.startEdit(k); }
});
function insertNow(kind) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const text = kind === 'date' ? `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}` : `${p(d.getHours())}:${p(d.getMinutes())}`;
  const { r, c } = active();
  act(() => book.input(r, c, text));
}

// ---------- área de transferência ----------
let clip = null; // { sheet, range, cut, styles, tsv }
function tsvOf(g) {
  const lines = [];
  for (let r = g.r1; r <= g.r2; r++) { if (book.rowH(r) === 0) continue; const cells = []; for (let c = g.c1; c <= g.c2; c++) cells.push(book.display(r, c).replace(/\t/g, ' ')); lines.push(cells.join('\t')); }
  return lines.join('\r\n');
}
function htmlOf(g) {
  let h = '<table>';
  for (let r = g.r1; r <= g.r2; r++) {
    h += '<tr>';
    for (let c = g.c1; c <= g.c2; c++) {
      const st = book.style(r, c) || {};
      const css = [st.b && 'font-weight:bold', st.i && 'font-style:italic', st.color && `color:${st.color}`, st.fill && `background:${st.fill}`].filter(Boolean).join(';');
      h += `<td${css ? ` style="${css}"` : ''}>${esc(book.display(r, c))}</td>`;
    }
    h += '</tr>';
  }
  return `${h}</table>`;
}
function doCopy(cut) {
  const g = eff();
  const sid = book.sid();
  const range = { start: { sheet: sid, row: g.r1, col: g.c1 }, end: { sheet: sid, row: g.r2, col: g.c2 } };
  if (cut) book.hf.cut(range); else book.hf.copy(range);
  const styles = [];
  for (let r = g.r1; r <= g.r2; r++) { const row = []; for (let c = g.c1; c <= g.c2; c++) row.push(book.style(r, c)); styles.push(row); }
  clip = { sheet: book.active, g, cut, styles, tsv: tsvOf(g) };
  grid.setCopyRange(g);
  return clip;
}
document.addEventListener('copy', (e) => {
  if (!gridFocused()) return;
  e.preventDefault();
  const c = doCopy(false);
  e.clipboardData.setData('text/plain', c.tsv);
  e.clipboardData.setData('text/html', htmlOf(c.g));
});
document.addEventListener('cut', (e) => {
  if (!gridFocused()) return;
  e.preventDefault();
  const c = doCopy(true);
  e.clipboardData.setData('text/plain', c.tsv);
});
document.addEventListener('paste', (e) => {
  if (!gridFocused()) return;
  e.preventDefault();
  const text = e.clipboardData.getData('text/plain');
  pasteAt(text, 'all');
});
const gridFocused = () => !grid.editing && !dialogOpen() && (document.activeElement === $('grid') || $('grid').contains(document.activeElement) || document.activeElement === document.body);

function pasteAt(text, mode = 'all') {
  const s = grid.sel;
  const internal = clip && (text === undefined || text.replace(/\r/g, '') === clip.tsv.replace(/\r/g, ''));
  act(() => {
    if (internal) {
      const { g, styles } = clip;
      const h = g.r2 - g.r1 + 1; const w = g.c2 - g.c1 + 1;
      // colar repetido numa seleção maior (múltipla do tamanho copiado)
      const sel = eff();
      const reps = { r: Math.max(1, Math.floor((sel.r2 - sel.r1 + 1) / h)), c: Math.max(1, Math.floor((sel.c2 - sel.c1 + 1) / w)) };
      if (mode === 'transpose') {
        const vals = [];
        for (let c = 0; c < w; c++) { const row = []; for (let r = 0; r < h; r++) row.push(book.value(g.r1 + r, g.c1 + c, clip.sheet)); vals.push(row.map(plainValue)); }
        book.setBlock(s.ar, s.ac, vals);
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) book.sheet.styles.delete(`${s.ar + c},${s.ac + r}`), styles[r][c] && book.setStyle(s.ar + c, s.ac + r, styles[r][c]);
        return;
      }
      for (let i = 0; i < reps.r; i++) for (let j = 0; j < reps.c; j++) {
        const r0 = s.r1 + i * h; const c0 = s.c1 + j * w;
        if (mode === 'all' || mode === 'formulas') book.hf.paste({ sheet: book.sid(), row: r0, col: c0 });
        if (mode === 'values') {
          const vals = [];
          for (let r = 0; r < h; r++) { const row = []; for (let c = 0; c < w; c++) row.push(plainValue(book.value(g.r1 + r, g.c1 + c, clip.sheet))); vals.push(row); }
          book.setBlock(r0, c0, vals);
        }
        if (mode === 'all' || mode === 'formats') for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const k = `${r0 + r},${c0 + c}`; if (styles[r][c]) book.sheet.styles.set(k, { ...styles[r][c] }); else book.sheet.styles.delete(k); }
        if (mode === 'values') for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const f = styles[r][c]?.fmt; if (f) book.setStyle(r0 + r, c0 + c, { fmt: f }); }
      }
      if (clip.cut) {
        if (clip.sheet === book.active) for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) { const rr = g.r1 + r; const cc = g.c1 + c; if (rr < s.r1 || rr >= s.r1 + h || cc < s.c1 || cc >= s.c1 + w) book.sheet.styles.delete(`${rr},${cc}`); }
        clip = null;
        grid.setCopyRange(null);
      }
      grid.select(s.r1, s.c1, s.r1 + h * reps.r - 1, s.c1 + w * reps.c - 1, s.r1, s.c1, false);
      return;
    }
    // texto de outro programa: linhas e tabulações (como o Excel faz)
    if (!text) return;
    const rows = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    rows.forEach((row, i) => row.forEach((cell, j) => book.input(s.ar + i, s.ac + j, cell)));
    grid.select(s.ar, s.ac, s.ar + rows.length - 1, s.ac + Math.max(...rows.map((x) => x.length)) - 1, s.ar, s.ac, false);
  });
}
const plainValue = (v) => (v && typeof v === 'object' ? null : v);

// ---------- preenchimento ----------
function fillRange(from, to) {
  const sid = book.sid();
  const vertical = to.c1 === from.c1 && to.c2 === from.c2;
  const back = vertical ? to.r1 < from.r1 : to.c1 < from.c1;
  const n = vertical ? (to.r2 - to.r1) - (from.r2 - from.r1) : (to.c2 - to.c1) - (from.c2 - from.c1);
  if (n <= 0) return;
  const lines = vertical ? range(from.c1, from.c2) : range(from.r1, from.r2);
  for (const line of lines) {
    const cells = vertical ? range(from.r1, from.r2).map((r) => [r, line]) : range(from.c1, from.c2).map((c) => [line, c]);
    const raws = cells.map(([r, c]) => book.raw(r, c));
    const styles = cells.map(([r, c]) => book.style(r, c));
    const targets = [];
    for (let k = 1; k <= n; k++) {
      if (vertical) targets.push(back ? [from.r1 - k, line] : [from.r2 + k, line]);
      else targets.push(back ? [line, from.c1 - k] : [line, from.c2 + k]);
    }
    if (back) targets.reverse();
    const hasFormula = raws.some((v) => typeof v === 'string' && v.startsWith('='));
    if (hasFormula) {
      // fórmulas: copia e cola cada célula de origem (o HyperFormula ajusta as referências)
      targets.forEach(([r, c], k) => {
        const idx = back ? (cells.length - 1 - ((targets.length - 1 - k) % cells.length)) : k % cells.length;
        const [sr, sc] = cells[idx];
        book.hf.copy({ start: { sheet: sid, row: sr, col: sc }, end: { sheet: sid, row: sr, col: sc } });
        book.hf.paste({ sheet: sid, row: r, col: c });
      });
    } else {
      let src = raws.map((v) => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v));
      const fmt = styles[0]?.fmt;
      // número sozinho: copia (data: avança um dia), como o Excel
      if (src.length === 1 && typeof src[0] === 'number') src = isDateFormat(fmt) ? (back ? [src[0], src[0] + 1] : [src[0] - 1, src[0]]) : [src[0], src[0]];
      const vals = series(src.filter((v) => v !== null && v !== undefined).length ? src : [null], n, back);
      book.batch(() => targets.forEach(([r, c], k) => book.setRaw(r, c, vals[k] ?? null)));
    }
    targets.forEach(([r, c], k) => { const st = styles[back ? (styles.length - 1 - ((targets.length - 1 - k) % styles.length)) : k % styles.length]; if (st) book.sheet.styles.set(`${r},${c}`, { ...st }); else book.sheet.styles.delete(`${r},${c}`); });
  }
  grid.select(to.r1, to.c1, to.r2, to.c2, to.r1, to.c1, false);
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// ---------- tamanhos ----------
function applySize(axis, i, value) {
  const g = grid.selRange();
  const sh = book.sheet;
  const full = axis === 'c' ? g.r1 === 0 && g.r2 >= MAX_ROWS - 1 && i >= g.c1 && i <= g.c2 : g.c1 === 0 && g.c2 >= MAX_COLS - 1 && i >= g.r1 && i <= g.r2;
  const list = full ? (axis === 'c' ? range(g.c1, Math.min(g.c2, g.c1 + 500)) : range(g.r1, Math.min(g.r2, g.r1 + 5000))) : [i];
  for (const k of list) (axis === 'c' ? sh.cols : sh.rows).set(k, value);
}
function autoFit(axis, i) {
  const u = book.used();
  const g = grid.selRange();
  const list = axis === 'c' && g.r1 === 0 && g.r2 >= MAX_ROWS - 1 && i >= g.c1 && i <= g.c2 ? range(g.c1, Math.min(g.c2, u.cols)) : [i];
  for (const k of list) {
    if (axis === 'c') {
      let w = 0;
      for (let r = 0; r < Math.min(u.rows, 5000); r++) { const t = book.display(r, k); if (t && !book.mergeAt(r, k)) w = Math.max(w, grid.measure(t, book.style(r, k)) + 10); }
      if (w) book.sheet.cols.set(k, Math.ceil(Math.min(w, 600))); else book.sheet.cols.delete(k);
    } else {
      let h = DEFAULT_H;
      for (let c = 0; c < u.cols; c++) { const st = book.style(k, c); if (st?.size) h = Math.max(h, Math.ceil(st.size * 1.35 * 96 / 72) + 4); if (st?.wrap) { const t = book.display(k, c); const lines = Math.ceil(grid.measure(t, st) / Math.max(10, book.colW(c) - 6)) + (t.split('\n').length - 1); h = Math.max(h, lines * Math.ceil((st.size || 11) * 1.25 * 96 / 72) + 6); } }
      if (h !== DEFAULT_H) book.sheet.rows.set(k, h); else book.sheet.rows.delete(k);
    }
  }
}

// ---------- ações da faixa de opções ----------
const FONTS_DEFAULT = ['Aptos Narrow', 'Aptos', 'Calibri', 'Arial', 'Times New Roman', 'Cambria', 'Consolas', 'Segoe UI', 'Verdana', 'Georgia', 'Tahoma', 'Courier New'];
let lastFill = '#ffff00';
let lastFont = '#c00000';
const decimalsOf = (fmt) => { const m = /0[.,](0+)/.exec(fmt || ''); return m ? m[1].length : 0; };
function changeDecimals(d) {
  styleSel((st, r, c) => {
    let fmt = st.fmt || 'General';
    if (fmt === 'General') { const v = book.value(r, c); const s = typeof v === 'number' ? generalNumber(v) : '0'; const dec = (s.split(',')[1] || '').length; fmt = dec ? `0.${'0'.repeat(dec)}` : '0'; }
    const cur = decimalsOf(fmt);
    const next = Math.max(0, cur + d);
    if (/0[.,]0+/.test(fmt)) fmt = fmt.replace(/0[.,]0+/g, next ? `0.${'0'.repeat(next)}` : '0');
    else fmt = fmt.replace(/0(?![.,0])/, next ? `0.${'0'.repeat(next)}` : '0');
    return { fmt };
  });
}
function setBorder(kind) {
  const line = { s: 'thin', c: '#000' };
  act(() => {
    const g = eff();
    eachCell(g, (r, c) => {
      const b = { ...(book.style(r, c)?.border || {}) };
      const top = r === g.r1; const bottom = r === g.r2; const left = c === g.c1; const right = c === g.c2;
      if (kind === 'none') { book.setStyle(r, c, { border: undefined }); return; }
      if (kind === 'all') Object.assign(b, { t: line, b: line, l: line, r: line });
      if (kind === 'outside' || kind === 'thickOutside') { const L = kind === 'thickOutside' ? { s: 'medium', c: '#000' } : line; if (top) b.t = L; if (bottom) b.b = L; if (left) b.l = L; if (right) b.r = L; }
      if (kind === 'bottom' && bottom) b.b = line;
      if (kind === 'top' && top) b.t = line;
      if (kind === 'left' && left) b.l = line;
      if (kind === 'right' && right) b.r = line;
      if (kind === 'doubleBottom' && bottom) b.b = { s: 'double', c: '#000' };
      if (kind === 'thickBottom' && bottom) b.b = { s: 'medium', c: '#000' };
      if (kind === 'topBottom') { if (top) b.t = line; if (bottom) b.b = line; }
      book.setStyle(r, c, { border: Object.keys(b).length ? b : undefined });
    });
  });
}
function mergeSel(kind) {
  act(() => {
    const g = eff();
    if (book.mergeAt(g.r1, g.c1) && rangeText(book.mergeAt(g.r1, g.c1)) === rangeText(g)) { book.unmerge(g); return; }
    let lost = false;
    eachCell(g, (r, c) => { if ((r !== g.r1 || c !== g.c1) && !book.isEmpty(r, c)) lost = true; });
    if (lost && !confirm('A mesclagem das células só mantém o valor do canto superior esquerdo e descarta os outros valores.')) throw new Error('Mesclagem cancelada.');
    if (kind === 'across') { for (let r = g.r1; r <= g.r2; r++) book.merge({ r1: r, c1: g.c1, r2: r, c2: g.c2 }); }
    else { book.merge(g); if (kind === 'center') book.setStyle(g.r1, g.c1, { h: 'center' }); }
    if (kind === 'unmerge') book.unmerge(g);
  });
}

const actions = {
  // arquivo
  save: () => save(false), newBook: () => newBook(), openFile: () => openFile(), print: () => openBackstage('print'), exportSheet: () => openBackstage('export'),
  undo, redo,
  closeBackstage: () => closeBackstage(),
  closeBook: () => newBook(),
  goStart: () => leave('start'), goWord: () => leave('word'), goLatex: () => leave('latex'), goSlides: () => leave('slides'), goPdf: () => leave('pdf'), goBoard: () => leave('board'),
  // área de transferência
  copy: () => { document.execCommand('copy'); },
  cut: () => { document.execCommand('cut'); },
  paste: () => (clip ? pasteAt(undefined, 'all') : navigator.clipboard.readText().then((t) => pasteAt(t, 'all')).catch(() => alertBox('Colar', 'Use Ctrl+V para colar de outro programa.'))),
  painter: () => { painter = { ...activeStyle() }; document.querySelector('[data-act="painter"]').classList.add('on'); flash('Selecione as células onde aplicar a formatação.'); },
  // fonte
  bold: () => toggle('b'), italic: () => toggle('i'), underline: () => toggle('u'), strike: () => toggle('s'),
  grow: () => styleSel((st) => ({ size: nextSize(st.size || 11, 1) })), shrink: () => styleSel((st) => ({ size: nextSize(st.size || 11, -1) })),
  fill: () => styleSel({ fill: lastFill }), fontColor: () => styleSel({ color: lastFont }),
  borderBottom: () => setBorder('bottom'),
  // alinhamento
  alignLeft: () => styleSel((st) => ({ h: st.h === 'left' ? undefined : 'left' })), alignCenter: () => styleSel((st) => ({ h: st.h === 'center' ? undefined : 'center' })), alignRight: () => styleSel((st) => ({ h: st.h === 'right' ? undefined : 'right' })),
  vTop: () => styleSel({ v: 'top' }), vMiddle: () => styleSel({ v: 'center' }), vBottom: () => styleSel({ v: undefined }),
  wrap: () => { const on = !activeStyle().wrap; styleSel({ wrap: on || undefined }); },
  indent: () => styleSel((st) => ({ indent: Math.min(15, (st.indent || 0) + 1), h: st.h === 'right' ? 'right' : 'left' })),
  outdent: () => styleSel((st) => ({ indent: Math.max(0, (st.indent || 0) - 1) || undefined })),
  mergeCenter: () => mergeSel('center'),
  // número
  currency: () => styleSel({ fmt: '"R$" #,##0.00' }), percent: () => styleSel({ fmt: '0%' }), thousands: () => styleSel({ fmt: '#,##0.00' }),
  decInc: () => changeDecimals(1), decDec: () => changeDecimals(-1),
  formatCells: () => formatCellsDialog(),
  // edição
  autoSum: () => autoFn('SUM'),
  fillDown: () => act(() => { const g = eff(); if (g.r1 === g.r2) return; fillRange({ ...g, r2: g.r1 }, g); }),
  fillRight: () => act(() => { const g = eff(); if (g.c1 === g.c2) return; fillRange({ ...g, c2: g.c1 }, g); }),
  find: () => findDialog('find'), replace: () => findDialog('replace'), goto: () => gotoDialog(),
  // inserir
  formatAsTable: () => tableFormat(TABLE_STYLES[0]),
  insertFormula: () => insertFormula(), chartColumn: () => addChart('column'), chartBar: () => addChart('bar'), chartLine: () => addChart('line'), chartPie: () => addChart('pie'),
  chartArea: () => addChart('area'), chartScatter: () => addChart('scatter'), chartDoughnut: () => addChart('doughnut'),
  insertFunction: () => functionDialog(), insertLink: () => linkDialog(), insertSymbol: () => symbolMenu(document.querySelector('[data-act="insertSymbol"]')),
  // fórmulas
  showFormulas: () => { S.showFormulas = !S.showFormulas; book.showFormulas = S.showFormulas; grid.refresh(); syncUI(); },
  recalc: () => { book.hf.rebuildAndRecalculate(); changed(); },
  defineName: () => defineNameDialog(), nameManager: () => nameManagerDialog(),
  functionsHelp: () => functionsHelpDialog(),
  // dados
  sortAsc: () => sortQuick(true), sortDesc: () => sortQuick(false), sortDialog: () => sortDialog(),
  filter: () => toggleFilter(), clearFilter: () => act(() => { const f = book.sheet.filter; if (f) { f.cols = {}; applyFilter(book); } }), reapplyFilter: () => act(() => applyFilter(book)),
  removeDuplicates: () => removeDuplicates(), textToColumns: () => textToColumnsDialog(), validation: () => validationDialog(),
  importCsv: () => importCsv(),
  // exibir
  zoomIn: () => setZoom(Math.round(grid.zoom * 100) + 10), zoomOut: () => setZoom(Math.round(grid.zoom * 100) - 10), zoom100: () => setZoom(100),
  zoomDialog: () => zoomDialog(), zoomSel: () => zoomToSelection(),
  // planilhas
  addSheet: () => act(() => { book.active = book.addSheet(undefined, book.active + 1); }, 'book'),
  prevSheet: () => switchSheet(Math.max(0, book.active - 1)), nextSheet: () => switchSheet(Math.min(book.sheets.length - 1, book.active + 1)),
  // gráfico
  chartData: () => chartDataDialog(), chartTitle: () => chartTitleDialog(), chartSwap: () => { const d = charts.selected; if (d) act(() => { d.byRow = !d.byRow; }); },
  chartDelete: () => { const d = charts.selected; if (d) act(() => { book.sheet.charts = book.sheet.charts.filter((x) => x.id !== d.id); charts.select(null); }); },
  shortcuts: () => shortcutsDialog(),
};
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
const nextSize = (s, d) => (d > 0 ? SIZES.find((x) => x > s) || s + 2 : [...SIZES].reverse().find((x) => x < s) || Math.max(1, s - 1));

// AutoSoma: escolhe o intervalo de números acima (ou à esquerda), como o Excel
function autoFn(en) {
  const g = eff();
  const name = ptName(en);
  if (g.r1 !== g.r2 || g.c1 !== g.c2) {
    // seleção com números: resultado embaixo de cada coluna
    act(() => { for (let c = g.c1; c <= g.c2; c++) book.input(g.r2 + 1, c, `=${name}(${addr(g.r1, c)}:${addr(g.r2, c)})`); });
    return;
  }
  const { r, c } = active();
  let r1 = r - 1;
  while (r1 >= 0 && typeof book.value(r1, c) === 'number') r1--;
  let text;
  if (r1 < r - 1) text = `=${name}(${addr(r1 + 1, c)}:${addr(r - 1, c)})`;
  else {
    let c1 = c - 1;
    while (c1 >= 0 && typeof book.value(r, c1) === 'number') c1--;
    text = c1 < c - 1 ? `=${name}(${addr(r, c1 + 1)}:${addr(r, c - 1)})` : `=${name}()`;
  }
  grid.startEdit(text);
  if (text.endsWith('()')) { const p = text.length - 1; grid.editor.setSelectionRange(p, p); }
}

// ---------- menus ----------
const PALETTE = [
  ['#ffffff', '#000000', '#e8e8e8', '#0e2841', '#156082', '#e97132', '#196b24', '#0f9ed5', '#a02b93', '#4ea72e'],
  ['#f2f2f2', '#7f7f7f', '#d0d0d0', '#a6c9ec', '#c0e4f5', '#fbe2d5', '#c1f0c8', '#caeefb', '#f2cfee', '#daf2d0'],
  ['#d9d9d9', '#595959', '#aeaeae', '#4e95d9', '#83cbeb', '#f7c7ac', '#84e291', '#94dcf8', '#e59edd', '#b5e6a2'],
  ['#bfbfbf', '#404040', '#757575', '#215f9a', '#0f4761', '#c04f15', '#124f1a', '#0b76a0', '#78206e', '#3a7d22'],
  ['#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0'],
];
function colorMenu(anchor, onPick, noneLabel) {
  openMenu(anchor, (el, close) => {
    el.innerHTML = `${noneLabel ? `<button class="mi" data-none><span class="ck"></span><span class="lbl">${esc(noneLabel)}</span></button><div class="msep"></div>` : ''}<div class="mhead">Cores do Tema</div><div class="swatches">${PALETTE.flat().map((c) => `<button data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div><div class="msep"></div><button class="mi" data-more><span class="ck"></span><span class="lbl">Mais Cores...</span></button>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.more !== undefined) { const inp = document.createElement('input'); inp.type = 'color'; inp.onchange = () => onPick(inp.value); inp.click(); }
      else onPick(b.dataset.none !== undefined ? null : b.dataset.c);
      close();
    });
  });
}
let fontList = null;
// a lista de fontes do sistema pode demorar (registro do Windows): carrega em segundo plano e o menu abre na hora
const fontsLoading = new Promise((res) => setTimeout(res, 300)).then(() => window.api.listFonts()).catch(() => null).then((r) => {
  fontList = Array.isArray(r) ? r : [...(r?.cloud || []), ...(r?.system || [])].map((f) => (typeof f === 'string' ? f : f?.family || f?.name)).filter(Boolean);
});
const menus = {
  font: (a) => {
    const render = () => menu(a, [{ head: 'Fontes do Tema' }, ...[...new Set([book.defaults.font, 'Aptos Narrow', 'Aptos'])].map(fontItem), '-', { head: 'Todas as Fontes' }, ...[...new Set([...FONTS_DEFAULT, ...(fontList || [])])].slice(0, 300).map(fontItem)]);
    render();
    if (!fontList) fontsLoading.then(() => { if (menuOpenFor(a)) render(); });
  },
  size: (a) => menu(a, SIZES.map((s) => ({ label: String(s), run: () => styleSel({ size: s }) }))),
  fill: (a) => colorMenu(a, (c) => { if (c) lastFill = c; $('fillBar').style.background = c || 'transparent'; styleSel({ fill: c || undefined }); }, 'Sem Preenchimento'),
  fontColor: (a) => colorMenu(a, (c) => { if (c) lastFont = c; $('fcBar').style.background = c || '#000'; styleSel({ color: c || undefined }); }, 'Automático'),
  borders: (a) => menu(a, [
    { head: 'Bordas' },
    { label: 'Borda Inferior', icon: 'borders', run: () => setBorder('bottom') }, { label: 'Borda Superior', run: () => setBorder('top') },
    { label: 'Borda Esquerda', run: () => setBorder('left') }, { label: 'Borda Direita', run: () => setBorder('right') }, '-',
    { label: 'Sem Borda', run: () => setBorder('none') }, { label: 'Todas as Bordas', run: () => setBorder('all') },
    { label: 'Bordas Externas', run: () => setBorder('outside') }, { label: 'Borda Externa Espessa', run: () => setBorder('thickOutside') }, '-',
    { label: 'Borda Inferior Dupla', run: () => setBorder('doubleBottom') }, { label: 'Borda Inferior Espessa', run: () => setBorder('thickBottom') },
    { label: 'Borda Superior e Inferior', run: () => setBorder('topBottom') },
  ]),
  merge: (a) => menu(a, [
    { label: 'Mesclar e Centralizar', icon: 'merge', run: () => mergeSel('center') },
    { label: 'Mesclar através', run: () => mergeSel('across') },
    { label: 'Mesclar Células', run: () => mergeSel('merge') },
    { label: 'Desfazer Mesclagem de Células', run: () => act(() => book.unmerge(eff())) },
  ]),
  numfmt: (a) => {
    const { r, c } = active();
    const v = book.value(r, c);
    menu(a, [...FORMATS.map((f) => ({ label: f.label, sub: typeof v === 'number' ? formatValue(v, f.id) : '', run: () => styleSel({ fmt: f.id === 'General' ? undefined : f.id }) })), '-', { label: 'Mais Formatos de Número...', run: formatCellsDialog }]);
  },
  currency: (a) => menu(a, [
    { label: 'R$ Português (Brasil)', run: () => styleSel({ fmt: '"R$" #,##0.00' }) },
    { label: '$ Inglês (Estados Unidos)', run: () => styleSel({ fmt: '"$" #,##0.00' }) },
    { label: '€ Euro', run: () => styleSel({ fmt: '#,##0.00 "€"' }) },
    { label: '£ Inglês (Reino Unido)', run: () => styleSel({ fmt: '"£" #,##0.00' }) },
  ]),
  condFormat: (a) => menu(a, [
    { head: 'Realçar Regras das Células' },
    { label: 'É Maior do que...', run: () => cfDialog('gt', 'Formatar células que são MAIORES DO QUE:') },
    { label: 'É Menor do que...', run: () => cfDialog('lt', 'Formatar células que são MENORES DO QUE:') },
    { label: 'Está Entre...', run: () => cfDialog('between', 'Formatar células que estão ENTRE:') },
    { label: 'É Igual a...', run: () => cfDialog('eq', 'Formatar células que são IGUAIS A:') },
    { label: 'Texto que Contém...', run: () => cfDialog('text', 'Formatar células que contêm o texto:') },
    { label: 'Valores Duplicados', run: () => addCF({ type: 'dup', style: CF_PRESETS.red }) },
    { label: 'Valores Exclusivos', run: () => addCF({ type: 'unique', style: CF_PRESETS.green }) },
    { head: 'Regras de Primeiros/Últimos' },
    { label: '10 Primeiros Itens', run: () => addCF({ type: 'top', n: 10, style: CF_PRESETS.green }) },
    { label: '10 Últimos Itens', run: () => addCF({ type: 'bottom', n: 10, style: CF_PRESETS.red }) },
    { label: 'Acima da Média', run: () => addCF({ type: 'above', style: CF_PRESETS.green }) },
    { label: 'Abaixo da Média', run: () => addCF({ type: 'below', style: CF_PRESETS.red }) },
    { head: 'Barras de Dados e Escalas de Cor' },
    { label: 'Barras de Dados (Azul)', run: () => addCF({ type: 'bar', colors: ['#638ec6'] }) },
    { label: 'Barras de Dados (Verde)', run: () => addCF({ type: 'bar', colors: ['#63be7b'] }) },
    { label: 'Escala Verde - Amarelo - Vermelho', run: () => addCF({ type: 'scale3', colors: ['#f8696b', '#ffeb84', '#63be7b'] }) },
    { label: 'Escala Vermelho - Amarelo - Verde', run: () => addCF({ type: 'scale3', colors: ['#63be7b', '#ffeb84', '#f8696b'] }) },
    { label: 'Escala Branco - Verde', run: () => addCF({ type: 'scale2', colors: ['#ffffff', '#63be7b'] }) },
    '-',
    { label: 'Limpar Regras das Células Selecionadas', run: () => act(() => { const g = rangeText(eff()); book.sheet.cf = book.sheet.cf.filter((x) => x.range !== g); }) },
    { label: 'Limpar Regras da Planilha Inteira', run: () => act(() => { book.sheet.cf = []; }) },
    { label: 'Gerenciar Regras...', run: () => cfManager() },
  ]),
  tableFormat: (a) => menu(a, TABLE_STYLES.map((t) => ({ label: t.name, style: `border-left:14px solid ${t.head};padding-left:6px`, run: () => tableFormat(t) }))),
  cellStyles: (a) => menu(a, [
    { head: 'Bom, Ruim e Neutro' },
    { label: 'Normal', run: () => styleSel(() => ({ fill: undefined, color: undefined, b: undefined, i: undefined, size: undefined, border: undefined })) },
    { label: 'Bom', style: 'background:#c6efce;color:#006100', run: () => styleSel(CF_PRESETS.green) },
    { label: 'Ruim', style: 'background:#ffc7ce;color:#9c0006', run: () => styleSel(CF_PRESETS.red) },
    { label: 'Neutro', style: 'background:#ffeb9c;color:#9c5700', run: () => styleSel(CF_PRESETS.yellow) },
    { head: 'Títulos e Cabeçalhos' },
    { label: 'Título', style: 'font-size:18px;color:#0e2841', run: () => styleSel({ size: 18, color: '#0e2841', font: 'Aptos Display' }) },
    { label: 'Título 1', style: 'font-weight:bold;color:#0e2841;border-bottom:3px solid #156082', run: () => styleSel({ size: 15, b: true, color: '#0e2841', border: { b: { s: 'thick', c: '#156082' } } }) },
    { label: 'Título 2', style: 'font-weight:bold;color:#0e2841;border-bottom:2px solid #a6c9ec', run: () => styleSel({ size: 13, b: true, color: '#0e2841', border: { b: { s: 'thick', c: '#a6c9ec' } } }) },
    { label: 'Total', style: 'font-weight:bold;border-top:1px solid #156082;border-bottom:3px double #156082', run: () => styleSel({ b: true, border: { t: { s: 'thin', c: '#156082' }, b: { s: 'double', c: '#156082' } } }) },
    { head: 'Formato de Número' },
    { label: 'Moeda', run: actions.currency }, { label: 'Porcentagem', run: actions.percent }, { label: 'Vírgula', run: actions.thousands },
  ]),
  insertCells: (a) => menu(a, [
    { label: 'Inserir Células...', run: () => insertCellsDialog() },
    { label: 'Inserir Linhas na Planilha', icon: 'rowAbove', run: () => insertRows() },
    { label: 'Inserir Colunas na Planilha', icon: 'colLeft', run: () => insertCols() },
    { label: 'Inserir Planilha', run: actions.addSheet },
  ]),
  deleteCells: (a) => menu(a, [
    { label: 'Excluir Linhas da Planilha', run: () => deleteRows() },
    { label: 'Excluir Colunas da Planilha', run: () => deleteCols() },
    { label: 'Excluir Planilha', run: () => deleteSheet(book.active) },
  ]),
  formatMenu: (a) => menu(a, [
    { head: 'Tamanho da Célula' },
    { label: 'Altura da Linha...', run: () => sizeDialog('r') }, { label: 'AutoAjuste da Altura da Linha', run: () => act(() => { const g = eff(); for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 2000); r++) autoFit('r', r); }) },
    { label: 'Largura da Coluna...', run: () => sizeDialog('c') }, { label: 'AutoAjuste da Largura da Coluna', run: () => act(() => { const g = eff(); for (let c = g.c1; c <= Math.min(g.c2, g.c1 + 300); c++) autoFit('c', c); }) },
    { label: 'Largura Padrão...', run: () => sizeDialog('c', true) },
    { head: 'Visibilidade' },
    { label: 'Ocultar Linhas', run: () => act(() => { const g = eff(); for (let r = g.r1; r <= g.r2; r++) book.sheet.hiddenRows.add(r); }) },
    { label: 'Ocultar Colunas', run: () => act(() => { const g = eff(); for (let c = g.c1; c <= g.c2; c++) book.sheet.hiddenCols.add(c); }) },
    { label: 'Reexibir Linhas', run: () => act(() => { const g = grid.selRange(); for (const r of [...book.sheet.hiddenRows]) if (r >= g.r1 - 1 && r <= g.r2 + 1 || g.r2 >= MAX_ROWS - 1) book.sheet.hiddenRows.delete(r); }) },
    { label: 'Reexibir Colunas', run: () => act(() => { const g = grid.selRange(); for (const c of [...book.sheet.hiddenCols]) if (c >= g.c1 - 1 && c <= g.c2 + 1 || g.c2 >= MAX_COLS - 1) book.sheet.hiddenCols.delete(c); }) },
    { head: 'Organizar Planilhas' },
    { label: 'Renomear Planilha', run: () => renameSheetInline(book.active) },
    { label: 'Cor da Guia', run: () => colorMenu(a, (c) => act(() => { book.sheet.tab = c; }), 'Sem Cor') },
    { head: 'Proteção' },
    { label: 'Formatar Células...', run: formatCellsDialog },
  ]),
  autoSum: (a) => menu(a, [['SUM', 'Soma'], ['AVERAGE', 'Média'], ['COUNT', 'Contar Números'], ['MAX', 'Máx'], ['MIN', 'Mín']].map(([en, l]) => ({ label: l, run: () => autoFn(en) })).concat(['-', { label: 'Mais Funções...', run: functionDialog }])),
  fillMenu: (a) => menu(a, [
    { label: 'Para Baixo', run: actions.fillDown, sub: 'Ctrl+D' }, { label: 'À Direita', run: actions.fillRight },
    { label: 'Para Cima', run: () => act(() => { const g = eff(); if (g.r1 !== g.r2) fillRange({ ...g, r1: g.r2 }, g); }) },
    { label: 'À Esquerda', run: () => act(() => { const g = eff(); if (g.c1 !== g.c2) fillRange({ ...g, c1: g.c2 }, g); }) },
    '-', { label: 'Série...', run: () => seriesDialog() },
  ]),
  clearMenu: (a) => menu(a, [
    { label: 'Limpar Tudo', run: () => act(() => book.clear(eff(), 'all')) },
    { label: 'Limpar Formatos', run: () => act(() => book.clear(eff(), 'formats')) },
    { label: 'Limpar Conteúdo', run: () => act(() => book.clear(eff(), 'contents')) },
  ]),
  sortFilter: (a) => menu(a, [
    { label: 'Classificar de A a Z', icon: 'sortAZ', run: actions.sortAsc }, { label: 'Classificar de Z a A', icon: 'sortZA', run: actions.sortDesc },
    { label: 'Personalizar Classificação...', run: sortDialog }, '-',
    { label: 'Filtro', icon: 'filter', checked: !!book.sheet.filter, run: toggleFilter, sub: 'Ctrl+Shift+L' }, { label: 'Limpar', run: actions.clearFilter }, { label: 'Reaplicar', run: actions.reapplyFilter },
  ]),
  findMenu: (a) => menu(a, [
    { label: 'Localizar...', icon: 'find', run: actions.find, sub: 'Ctrl+L' }, { label: 'Substituir...', icon: 'replace', run: actions.replace, sub: 'Ctrl+U' },
    { label: 'Ir para...', run: actions.goto, sub: 'Ctrl+G' }, '-',
    { label: 'Fórmulas', run: () => selectWhere((r, c) => book.isFormula(r, c)) },
    { label: 'Constantes', run: () => selectWhere((r, c) => !book.isEmpty(r, c) && !book.isFormula(r, c)) },
    { label: 'Formatação Condicional', run: () => { const f = book.sheet.cf[0]; if (f) { const g = parseRange(f.range); grid.select(g.r1, g.c1, g.r2, g.c2); } } },
  ]),
  freeze: (a) => menu(a, [
    { label: 'Congelar Painéis', sub: 'Mantém as linhas acima e as colunas à esquerda da seleção visíveis', run: () => act(() => { const s = grid.sel; book.sheet.freeze = { r: s.ar, c: s.ac }; grid.resetScroll(); }) },
    { label: 'Congelar Linha Superior', run: () => act(() => { book.sheet.freeze = { r: 1, c: 0 }; grid.resetScroll(); }) },
    { label: 'Congelar Primeira Coluna', run: () => act(() => { book.sheet.freeze = { r: 0, c: 1 }; grid.resetScroll(); }) },
    { label: 'Descongelar Painéis', disabled: !book.sheet.freeze.r && !book.sheet.freeze.c, run: () => act(() => { book.sheet.freeze = { r: 0, c: 0 }; }) },
  ]),
  paste: (a) => menu(a, [
    { label: 'Colar', icon: 'paste', run: actions.paste }, { label: 'Colar Valores', run: () => pasteAt(undefined, 'values') },
    { label: 'Colar Fórmulas', run: () => pasteAt(undefined, 'formulas') }, { label: 'Colar Formatação', run: () => pasteAt(undefined, 'formats') },
    { label: 'Transpor', run: () => pasteAt(undefined, 'transpose') },
  ].map((x) => (x.label === 'Colar' || clip ? x : { ...x, disabled: true }))),
  margins: (a) => menu(a, [['normal', 'Normal', '1,91 / 1,78 cm'], ['wide', 'Larga', '2,54 cm'], ['narrow', 'Estreita', '1,91 / 0,64 cm']].map(([k, l, s]) => ({ label: l, sub: s, checked: S.page.margins === k, run: () => { S.page.margins = k; markDirty(); } }))),
  orientation: (a) => menu(a, [['portrait', 'Retrato'], ['landscape', 'Paisagem']].map(([k, l]) => ({ label: l, checked: S.page.orientation === k, run: () => { S.page.orientation = k; markDirty(); } }))),
  pageSize: (a) => menu(a, ['A4', 'Letter', 'Legal', 'A3'].map((k) => ({ label: k === 'Letter' ? 'Carta' : k === 'Legal' ? 'Ofício' : k, checked: S.page.size === k, run: () => { S.page.size = k; markDirty(); } }))),
  printArea: (a) => menu(a, [
    { label: 'Definir Área de Impressão', run: () => { S.page.area = rangeText(eff()); markDirty(); flash(`Área de impressão: ${S.page.area}`); } },
    { label: 'Limpar Área de Impressão', run: () => { S.page.area = null; markDirty(); } },
  ]),
  chartType: (a) => menu(a, Object.entries(CHART_TYPES).map(([k, l]) => ({ label: l, checked: charts.selected?.type === k, run: () => { const d = charts.selected; if (d) act(() => { d.type = k; }); } }))),
  names: (a) => menu(a, S.names.length ? S.names.map((n) => ({ label: n.name, sub: n.ref, run: () => { $('nameBox').value = n.name; $('nameBox').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); } })) : [{ label: '(Nenhum nome definido)', disabled: true }]),
};
const fontItem = (f) => ({ label: f, style: `font-family:"${f}"`, run: () => styleSel({ font: f === book.defaults.font ? undefined : f }) });
for (const cat of Object.keys(FN_CATS)) menus[`fn:${cat}`] = (a) => menu(a, FN_CATS[cat].map((en) => ({ label: ptName(en), sub: FN_HINTS[en] !== undefined ? `(${FN_HINTS[en]})` : '', run: () => insertFn(en) })));
function insertFn(en) {
  const { r, c } = active();
  const cur = book.isEmpty(r, c) ? '' : book.editText(r, c);
  grid.startEdit(cur.startsWith('=') ? `${cur}${ptName(en)}(` : `=${ptName(en)}(`);
}
function selectWhere(test) {
  const u = book.used();
  let g = null;
  for (let r = 0; r < u.rows; r++) for (let c = 0; c < u.cols; c++) if (test(r, c)) g = g ? { r1: Math.min(g.r1, r), c1: Math.min(g.c1, c), r2: Math.max(g.r2, r), c2: Math.max(g.c2, c) } : { r1: r, c1: c, r2: r, c2: c };
  if (g) grid.select(g.r1, g.c1, g.r2, g.c2); else alertBox('Ir para Especial', 'Nenhuma célula foi encontrada.');
}

// ---------- estilos de tabela ----------
const TABLE_STYLES = [
  { name: 'Azul, Estilo de Tabela Médio 2', head: '#156082', band: '#c0e4f5', text: '#fff' },
  { name: 'Laranja, Estilo de Tabela Médio 3', head: '#e97132', band: '#fbe2d5', text: '#fff' },
  { name: 'Verde, Estilo de Tabela Médio 7', head: '#196b24', band: '#c1f0c8', text: '#fff' },
  { name: 'Cinza, Estilo de Tabela Médio 1', head: '#404040', band: '#e8e8e8', text: '#fff' },
  { name: 'Roxo, Estilo de Tabela Médio 5', head: '#a02b93', band: '#f2cfee', text: '#fff' },
  { name: 'Azul-Claro, Estilo de Tabela Claro 9', head: '#0f9ed5', band: '#caeefb', text: '#fff' },
];
function tableFormat(t) {
  let g = eff();
  if (g.r1 === g.r2 && g.c1 === g.c2) g = currentRegion(book, g.r1, g.c1);
  act(() => {
    eachCell(g, (r, c) => {
      const head = r === g.r1;
      book.setStyle(r, c, head ? { fill: t.head, color: t.text, b: true, border: { b: { s: 'thin', c: t.head } } } : { fill: (r - g.r1) % 2 ? t.band : undefined, border: { b: { s: 'thin', c: t.band } } });
    });
    book.sheet.filter = { range: rangeText(g), cols: {} };
  });
  grid.select(g.r1, g.c1, g.r2, g.c2, g.r1, g.c1);
}

// ---------- formatação condicional ----------
function addCF(rule) {
  const g = eff();
  act(() => book.sheet.cf.push({ range: rangeText(g), ...rule }));
}
function cfDialog(type, label) {
  const g = eff();
  const sample = typeof book.value(g.r1, g.c1) === 'number' ? generalNumber(book.value(g.r1, g.c1)) : '';
  dialog({
    title: { gt: 'É Maior do que', lt: 'É Menor do que', between: 'Está Entre', eq: 'É Igual a', text: 'Texto que Contém' }[type],
    width: 460,
    body: `<div style="display:flex;flex-direction:column;gap:10px"><div>${esc(label)}</div>
      <div style="display:flex;gap:8px;align-items:center"><input id="cfA" value="${esc(sample)}" style="flex:1;height:28px">${type === 'between' ? 'e <input id="cfB" style="flex:1;height:28px">' : ''}
      com <select id="cfStyle" style="height:28px"><option value="red">Preenchimento Vermelho Claro e Texto Vermelho Escuro</option><option value="yellow">Preenchimento Amarelo e Texto Amarelo Escuro</option><option value="green">Preenchimento Verde e Texto Verde Escuro</option><option value="redFill">Preenchimento Vermelho Claro</option><option value="redText">Texto Vermelho</option></select></div></div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => {
      const n = (v) => { const x = String(v).trim().replace(/\./g, '').replace(',', '.'); return type === 'text' || type === 'eq' && isNaN(+x) ? String(v) : +x; };
      addCF({ type, a: n(d.$('#cfA').value), b: type === 'between' ? n(d.$('#cfB').value) : undefined, style: CF_PRESETS[d.$('#cfStyle').value] });
    } }, { label: 'Cancelar', cancel: true }],
  });
}
function cfManager() {
  const list = book.sheet.cf;
  const names = { gt: 'Maior que', lt: 'Menor que', between: 'Entre', eq: 'Igual a', text: 'Contém', dup: 'Duplicados', unique: 'Exclusivos', top: 'Primeiros', bottom: 'Últimos', above: 'Acima da média', below: 'Abaixo da média', scale2: 'Escala de 2 cores', scale3: 'Escala de 3 cores', bar: 'Barra de dados', blank: 'Vazias' };
  dialog({
    title: 'Gerenciador de Regras de Formatação Condicional',
    width: 560,
    body: list.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px">${list.map((x, i) => `<tr style="border-bottom:1px solid #eee"><td style="padding:5px">${esc(names[x.type] || x.type)} ${x.a !== undefined ? esc(String(x.a)) : ''}${x.b !== undefined ? ` e ${esc(String(x.b))}` : ''}</td><td>${esc(x.range)}</td><td style="width:90px;background:${x.style?.fill || (x.colors ? `linear-gradient(90deg,${x.colors.join(',')})` : '#fff')};color:${x.style?.color || '#000'}">AaBbCc</td><td><button class="btn" data-del="${i}" style="min-width:0">Excluir</button></td></tr>`).join('')}</table>` : '<p>Não há regras nesta planilha.</p>',
    buttons: [{ label: 'Fechar', primary: true, cancel: true }],
    onOpen: (d) => d.el.addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (b) { act(() => list.splice(+b.dataset.del, 1)); d.close(); cfManager(); } }),
  });
}

// ---------- classificar e filtrar ----------
function sortRegion() {
  let g = eff();
  if (g.r1 === g.r2 && g.c1 === g.c2) g = currentRegion(book, g.r1, g.c1);
  const header = g.r2 > g.r1 && [...Array(g.c2 - g.c1 + 1)].every((_, j) => typeof book.value(g.r1, g.c1 + j) === 'string') && [...Array(g.c2 - g.c1 + 1)].some((_, j) => typeof book.value(g.r1 + 1, g.c1 + j) === 'number' || g.r2 > g.r1);
  return { g, header };
}
function sortQuick(asc) {
  const { g, header } = sortRegion();
  const col = Math.min(Math.max(grid.sel.ac, g.c1), g.c2);
  act(() => book.sort(g, col, asc, header && grid.selRange().r1 === grid.selRange().r2));
}
function sortDialog() {
  const { g, header } = sortRegion();
  const colsOpt = (hdr) => range(g.c1, g.c2).map((c) => `<option value="${c}">${esc(hdr && book.display(g.r1, c) ? book.display(g.r1, c) : `Coluna ${colName(c)}`)}</option>`).join('');
  dialog({
    title: 'Classificar', width: 440,
    body: `<div style="display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:center">
      <span>Classificar por</span><select id="sCol" style="height:28px">${colsOpt(header)}</select>
      <span>Ordem</span><select id="sOrd" style="height:28px"><option value="1">Do Menor para o Maior (A a Z)</option><option value="0">Do Maior para o Menor (Z a A)</option></select>
      <span></span><label class="ck"><input type="checkbox" id="sHead"${header ? ' checked' : ''}> Meus dados contêm cabeçalhos</label>
      <span>Intervalo</span><b>${rangeText(g)}</b></div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => act(() => book.sort(g, +d.$('#sCol').value, d.$('#sOrd').value === '1', d.$('#sHead').checked)) }, { label: 'Cancelar', cancel: true }],
    onOpen: (d) => { d.$('#sHead').onchange = () => { d.$('#sCol').innerHTML = colsOpt(d.$('#sHead').checked); }; },
  });
}
function toggleFilter() {
  if (book.sheet.filter) { act(() => { const f = book.sheet.filter; for (const r of f.hidden || []) book.sheet.hiddenRows.delete(r); book.sheet.filter = null; }); return; }
  let g = eff();
  if (g.r1 === g.r2) g = currentRegion(book, g.r1, g.c1);
  act(() => { book.sheet.filter = { range: rangeText(g), cols: {} }; });
}
function filterPopup(c, rect) {
  const f = book.sheet.filter;
  const g = parseRange(f.range);
  const vals = new Map();
  for (let r = g.r1 + 1; r <= g.r2; r++) { const t = book.display(r, c); vals.set(t, (vals.get(t) || 0) + 1); }
  const list = [...vals.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  const allowed = f.cols?.[c]?.values;
  const anchor = { getBoundingClientRect: () => { const b = $('grid').getBoundingClientRect(); return { left: b.left + rect.x, top: b.top + rect.y, right: b.left + rect.x + rect.w, bottom: b.top + rect.y + rect.h, width: rect.w, height: rect.h }; } };
  openMenu(anchor, (el, close) => {
    el.classList.add('filter-pop');
    el.innerHTML = `<button class="mi" data-s="1"><span class="ck"></span><i data-icon="sortAZ"></i><span class="lbl">Classificar de A a Z</span></button>
      <button class="mi" data-s="0"><span class="ck"></span><i data-icon="sortZA"></i><span class="lbl">Classificar de Z a A</span></button>
      <div class="msep"></div>
      <button class="mi" data-clear ${allowed ? '' : 'disabled style="opacity:.45"'}><span class="ck"></span><span class="lbl">Limpar Filtro de "${esc(book.display(g.r1, c) || colName(c))}"</span></button>
      <input type="search" placeholder="Pesquisar">
      <div class="vals"><label><input type="checkbox" data-all checked> (Selecionar Tudo)</label>${list.map((v, i) => `<label><input type="checkbox" data-v="${i}"${!allowed || allowed.includes(v) ? ' checked' : ''}> ${esc(v === '' ? '(Vazias)' : v)}</label>`).join('')}</div>
      <div class="acts"><button class="btn primary" data-ok>OK</button><button class="btn" data-cancel>Cancelar</button></div>`;
    hydrateIcons(el);
    const boxes = [...el.querySelectorAll('[data-v]')];
    el.querySelector('[data-all]').checked = boxes.every((b) => b.checked);
    el.querySelector('[data-all]').onchange = (e) => boxes.forEach((b) => { if (b.parentElement.style.display !== 'none') b.checked = e.target.checked; });
    el.querySelector('input[type=search]').oninput = (e) => { const q = e.target.value.toLowerCase(); boxes.forEach((b) => { b.parentElement.style.display = list[+b.dataset.v].toLowerCase().includes(q) ? '' : 'none'; }); };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.s !== undefined) { close(); act(() => book.sort(g, c, b.dataset.s === '1', true)); }
      else if (b.dataset.clear !== undefined) { close(); act(() => { delete f.cols[c]; applyFilter(book); }); }
      else if (b.dataset.ok !== undefined) {
        const keep = boxes.filter((x) => x.checked && x.parentElement.style.display !== 'none').map((x) => list[+x.dataset.v]);
        close();
        act(() => { f.cols ||= {}; if (keep.length === list.length) delete f.cols[c]; else f.cols[c] = { values: keep }; applyFilter(book); });
      } else if (b.dataset.cancel !== undefined) close();
    });
  });
}
function removeDuplicates() {
  let g = eff();
  if (g.r1 === g.r2) g = currentRegion(book, g.r1, g.c1);
  const header = typeof book.value(g.r1, g.c1) === 'string';
  dialog({
    title: 'Remover Duplicatas', width: 420,
    body: `<p>Para excluir valores duplicados, selecione as colunas que contêm duplicatas.</p><label class="ck"><input type="checkbox" id="rdHead"${header ? ' checked' : ''}> Meus dados contêm cabeçalhos</label><div style="max-height:200px;overflow:auto;border:1px solid #ddd;padding:6px;margin-top:8px">${range(g.c1, g.c2).map((c) => `<label class="ck"><input type="checkbox" data-c="${c}" checked> ${esc(header ? book.display(g.r1, c) || `Coluna ${colName(c)}` : `Coluna ${colName(c)}`)}</label>`).join('')}</div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => {
      const cols = d.$$('[data-c]').filter((x) => x.checked).map((x) => +x.dataset.c);
      const r0 = g.r1 + (d.$('#rdHead').checked ? 1 : 0);
      const seen = new Set(); const keep = []; let removed = 0;
      for (let r = r0; r <= g.r2; r++) { const k = cols.map((c) => book.display(r, c)).join('\u0001'); if (seen.has(k)) { removed++; continue; } seen.add(k); keep.push(r); }
      act(() => {
        const rows = keep.map((r) => ({ vals: range(g.c1, g.c2).map((c) => book.raw(r, c)), sts: range(g.c1, g.c2).map((c) => book.style(r, c)) }));
        book.batch(() => { for (let r = r0; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) book.setRaw(r, c, null); rows.forEach((row, i) => row.vals.forEach((v, j) => book.setRaw(r0 + i, g.c1 + j, v ?? null))); });
        for (let r = r0; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) book.sheet.styles.delete(`${r},${c}`);
        rows.forEach((row, i) => row.sts.forEach((s, j) => s && book.setStyle(r0 + i, g.c1 + j, s)));
      });
      alertBox('Remover Duplicatas', `${removed} valor(es) duplicado(s) encontrado(s) e removido(s); ${keep.length} valor(es) exclusivo(s) permanece(m).`);
    } }, { label: 'Cancelar', cancel: true }],
  });
}
function textToColumnsDialog() {
  const g = eff();
  dialog({
    title: 'Converter Texto em Colunas', width: 380,
    body: `<p>Separar o texto das células selecionadas usando o delimitador:</p><div style="display:flex;flex-direction:column;gap:6px">${[['\t', 'Tabulação'], [';', 'Ponto e vírgula'], [',', 'Vírgula'], [' ', 'Espaço'], ['|', 'Barra vertical']].map(([v, l], i) => `<label class="ck"><input type="radio" name="tcd" value="${esc(v)}"${i === 1 ? ' checked' : ''}> ${l}</label>`).join('')}<label class="ck"><input type="radio" name="tcd" value="other"> Outro: <input id="tcdOther" maxlength="3" style="width:40px"></label></div>`,
    buttons: [{ label: 'Concluir', primary: true, run: (d) => {
      let sep = d.$('input[name=tcd]:checked').value;
      if (sep === 'other') sep = d.$('#tcdOther').value || ';';
      act(() => { for (let r = g.r1; r <= g.r2; r++) { const t = book.display(r, g.c1); if (!t) continue; t.split(sep).forEach((part, j) => book.input(r, g.c1 + j, part.trim())); } });
    } }, { label: 'Cancelar', cancel: true }],
  });
}
function validationDialog() {
  const g = eff();
  const cur = book.sheet.validation?.find((v) => v.range === rangeText(g));
  dialog({
    title: 'Validação de Dados', width: 420,
    body: `<p>Permitir: <b>Lista</b></p><label>Fonte (separe os itens com ponto e vírgula):<br><input id="vdList" style="width:100%;height:28px" value="${esc(cur ? cur.list.join(';') : '')}" placeholder="Sim;Não;Talvez"></label><p class="cl-small" style="color:#666">Nas células com lista, use Alt+↓ (ou o clique direito) para escolher um valor.</p>`,
    buttons: [
      { label: 'OK', primary: true, run: (d) => act(() => { const list = d.$('#vdList').value.split(';').map((s) => s.trim()).filter(Boolean); book.sheet.validation = (book.sheet.validation || []).filter((v) => v.range !== rangeText(g)); if (list.length) book.sheet.validation.push({ range: rangeText(g), list }); }) },
      { label: 'Limpar Tudo', run: () => act(() => { book.sheet.validation = (book.sheet.validation || []).filter((v) => v.range !== rangeText(g)); }) },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
function validationMenu() {
  const { r, c } = active();
  const v = listAt(r, c);
  if (!v) return;
  const R = grid.cellRect(r, c);
  const anchor = { getBoundingClientRect: () => { const b = $('grid').getBoundingClientRect(); return { left: b.left + R.x, top: b.top + R.y, right: b.left + R.x + R.w, bottom: b.top + R.y + R.h, width: R.w, height: R.h }; } };
  menu(anchor, v.list.map((o) => ({ label: o, run: () => act(() => book.input(r, c, o)) })));
}

// ---------- inserir/excluir ----------
function insertRows() { const g = grid.selRange(); act(() => book.insertRows(g.r1, g.r2 - g.r1 + 1 > 1000 ? 1 : g.r2 - g.r1 + 1)); }
function insertCols() { const g = grid.selRange(); act(() => book.insertCols(g.c1, g.c2 - g.c1 + 1 > 200 ? 1 : g.c2 - g.c1 + 1)); }
function deleteRows() { const g = eff(); act(() => book.deleteRows(g.r1, g.r2 - g.r1 + 1)); }
function deleteCols() { const g = eff(); act(() => book.deleteCols(g.c1, g.c2 - g.c1 + 1)); }
function insertCellsDialog() {
  dialog({
    title: 'Inserir', width: 300,
    body: '<div style="display:flex;flex-direction:column;gap:6px"><label class="ck"><input type="radio" name="ins" value="row" checked> Linha inteira</label><label class="ck"><input type="radio" name="ins" value="col"> Coluna inteira</label></div>',
    buttons: [{ label: 'OK', primary: true, run: (d) => (d.$('input[name=ins]:checked').value === 'row' ? insertRows() : insertCols()) }, { label: 'Cancelar', cancel: true }],
  });
}
actions.insertMenu = insertCellsDialog;
actions.deleteMenu = () => dialog({
  title: 'Excluir', width: 300,
  body: '<div style="display:flex;flex-direction:column;gap:6px"><label class="ck"><input type="radio" name="del" value="row" checked> Linha inteira</label><label class="ck"><input type="radio" name="del" value="col"> Coluna inteira</label></div>',
  buttons: [{ label: 'OK', primary: true, run: (d) => (d.$('input[name=del]:checked').value === 'row' ? deleteRows() : deleteCols()) }, { label: 'Cancelar', cancel: true }],
});

// ---------- diálogos ----------
function sizeDialog(axis, standard = false) {
  const { r, c } = active();
  const cur = standard ? DEFAULT_W : axis === 'c' ? book.colW(c) : book.rowH(r);
  // o Excel mede largura em caracteres e altura em pontos
  const shown = axis === 'c' ? (cur / 7).toFixed(2) : (cur * 0.75).toFixed(2);
  dialog({
    title: axis === 'c' ? (standard ? 'Largura Padrão' : 'Largura da Coluna') : 'Altura da Linha', width: 300,
    body: `<label>${axis === 'c' ? 'Largura da coluna (caracteres)' : 'Altura da linha (pontos)'}: <input id="szV" value="${shown.replace('.', ',')}" style="width:80px;height:26px"></label>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => {
      const v = parseFloat(d.$('#szV').value.replace(',', '.'));
      if (!(v >= 0)) return false;
      const px = Math.round(axis === 'c' ? v * 7 : v / 0.75);
      act(() => { const g = eff(); if (axis === 'c') for (let k = g.c1; k <= Math.min(g.c2, g.c1 + 500); k++) book.sheet.cols.set(k, px); else for (let k = g.r1; k <= Math.min(g.r2, g.r1 + 5000); k++) book.sheet.rows.set(k, px); });
    } }, { label: 'Cancelar', cancel: true }],
  });
}
function formatCellsDialog() {
  const { r, c } = active();
  const st = { ...activeStyle() };
  const v = book.value(r, c);
  const CATS = [
    ['Geral', 'General'], ['Número', '0.00'], ['Moeda', '"R$" #,##0.00'], ['Contábil', FORMATS[3].id], ['Data', 'dd/mm/yyyy'], ['Hora', 'hh:mm:ss'],
    ['Porcentagem', '0.00%'], ['Fração', '# ?/?'], ['Científico', '0.00E+00'], ['Texto', '@'], ['Personalizado', st.fmt || 'General'],
  ];
  let fmt = st.fmt || 'General';
  dialog({
    title: 'Formatar Células', width: 560,
    body: `<div class="dlg-tabs"><button class="on" data-t="num">Número</button><button data-t="align">Alinhamento</button><button data-t="font">Fonte</button><button data-t="fill">Preenchimento</button></div>
      <div data-p="num" style="display:flex;gap:14px"><div class="fmt-list" id="fcCats">${CATS.map(([l, f], i) => `<div data-i="${i}">${l}</div>`).join('')}</div>
        <div style="flex:1;display:flex;flex-direction:column;gap:10px"><div>Exemplo</div><div class="fmt-sample" id="fcSample"></div>
        <label id="fcDecL">Casas decimais: <input type="number" id="fcDec" min="0" max="30" style="width:60px"></label>
        <label class="ck" id="fcThouL"><input type="checkbox" id="fcThou"> Usar separador de 1000 (.)</label>
        <label>Tipo (código de formato do Excel):<br><input id="fcCode" style="width:100%;height:26px"></label></div></div>
      <div data-p="align" hidden style="display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:center">
        <span>Horizontal</span><select id="fcH"><option value="">Geral</option><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select>
        <span>Vertical</span><select id="fcV"><option value="top">Superior</option><option value="center">Centro</option><option value="">Inferior</option></select>
        <span>Recuo</span><input type="number" id="fcInd" min="0" max="15" style="width:60px">
        <span></span><label class="ck"><input type="checkbox" id="fcWrap"> Quebrar texto automaticamente</label></div>
      <div data-p="font" hidden style="display:grid;grid-template-columns:auto 1fr;gap:10px;align-items:center">
        <span>Fonte</span><input id="fcFont" style="height:26px">
        <span>Tamanho</span><input id="fcSize" type="number" min="1" max="409" style="width:70px">
        <span>Estilo</span><span><label class="ck" style="display:inline-flex"><input type="checkbox" id="fcB"> Negrito</label> <label class="ck" style="display:inline-flex"><input type="checkbox" id="fcI"> Itálico</label> <label class="ck" style="display:inline-flex"><input type="checkbox" id="fcU"> Sublinhado</label> <label class="ck" style="display:inline-flex"><input type="checkbox" id="fcS"> Tachado</label></span>
        <span>Cor</span><input type="color" id="fcColor"></div>
      <div data-p="fill" hidden><label class="ck"><input type="checkbox" id="fcNoFill"> Sem cor</label><br><input type="color" id="fcFill"></div>`,
    onOpen: (d) => {
      const q = d.$;
      d.$$('.dlg-tabs button').forEach((b) => (b.onclick = () => { d.$$('.dlg-tabs button').forEach((x) => x.classList.toggle('on', x === b)); d.$$('[data-p]').forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t)); }));
      const cat = Math.max(0, CATS.findIndex(([, f]) => f === fmt));
      const pick = (i) => {
        d.$$('#fcCats div').forEach((x) => x.classList.toggle('on', +x.dataset.i === i));
        if (i !== 10) fmt = CATS[i][1];
        q('#fcCode').value = fmt;
        const numeric = [1, 2, 3, 6, 8].includes(i);
        q('#fcDecL').hidden = !numeric; q('#fcThouL').hidden = i !== 1;
        q('#fcDec').value = decimalsOf(fmt);
        q('#fcThou').checked = /#,##/.test(fmt);
        upd();
      };
      const upd = () => { q('#fcSample').textContent = formatValue(typeof v === 'number' ? v : v ?? 1234.5678, fmt) || ' '; };
      q('#fcCats').onclick = (e) => { const x = e.target.closest('[data-i]'); if (x) pick(+x.dataset.i); };
      q('#fcDec').oninput = () => { const n = +q('#fcDec').value; fmt = /0[.,]0+|0(?![.,0])/.test(fmt) ? fmt.replace(/0[.,]0+|0(?![.,0%])/, n ? `0.${'0'.repeat(n)}` : '0') : fmt; q('#fcCode').value = fmt; upd(); };
      q('#fcThou').onchange = () => { fmt = q('#fcThou').checked ? fmt.replace(/^#?,?#*0/, '#,##0') : fmt.replace('#,##0', '0'); q('#fcCode').value = fmt; upd(); };
      q('#fcCode').oninput = () => { fmt = q('#fcCode').value; upd(); };
      pick(cat === 0 && fmt !== 'General' ? 10 : cat);
      q('#fcH').value = st.h || ''; q('#fcV').value = st.v === undefined ? '' : st.v; q('#fcInd').value = st.indent || 0; q('#fcWrap').checked = !!st.wrap;
      q('#fcFont').value = st.font || book.defaults.font; q('#fcSize').value = st.size || book.defaults.size;
      q('#fcB').checked = !!st.b; q('#fcI').checked = !!st.i; q('#fcU').checked = !!st.u; q('#fcS').checked = !!st.s;
      q('#fcColor').value = st.color || '#000000'; q('#fcFill').value = st.fill || '#ffffff'; q('#fcNoFill').checked = !st.fill;
    },
    buttons: [{ label: 'OK', primary: true, run: (d) => {
      const q = d.$;
      const patch = {
        fmt: fmt === 'General' ? undefined : fmt, h: q('#fcH').value || undefined, v: q('#fcV').value || undefined, indent: +q('#fcInd').value || undefined, wrap: q('#fcWrap').checked || undefined,
        font: q('#fcFont').value === book.defaults.font ? undefined : q('#fcFont').value, size: +q('#fcSize').value === book.defaults.size ? undefined : +q('#fcSize').value,
        b: q('#fcB').checked || undefined, i: q('#fcI').checked || undefined, u: q('#fcU').checked || undefined, s: q('#fcS').checked || undefined,
        color: q('#fcColor').value === '#000000' ? undefined : q('#fcColor').value, fill: q('#fcNoFill').checked ? undefined : q('#fcFill').value,
      };
      styleSel(patch);
    } }, { label: 'Cancelar', cancel: true }],
  });
}
let lastFind = '';
function findDialog(mode) {
  dialog({
    title: 'Localizar e Substituir', width: 460,
    body: `<div class="dlg-tabs"><button data-m="find" class="${mode === 'find' ? 'on' : ''}">Localizar</button><button data-m="replace" class="${mode === 'replace' ? 'on' : ''}">Substituir</button></div>
      <div style="display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:center"><span>Localizar:</span><input id="fdQ" value="${esc(lastFind)}" style="height:28px">
      <span class="fdR"${mode === 'replace' ? '' : ' hidden'}>Substituir por:</span><input id="fdR" class="fdR" style="height:28px"${mode === 'replace' ? '' : ' hidden'}>
      <span></span><span><label class="ck" style="display:inline-flex"><input type="checkbox" id="fdCase"> Diferenciar maiúsculas</label> <label class="ck" style="display:inline-flex"><input type="checkbox" id="fdWhole"> Célula inteira</label> <label class="ck" style="display:inline-flex"><input type="checkbox" id="fdAll"> Todas as planilhas</label></span></div><div id="fdMsg" style="margin-top:8px;color:#555;min-height:18px"></div>`,
    onOpen: (d) => {
      d.$$('.dlg-tabs button').forEach((b) => (b.onclick = () => { d.$$('.dlg-tabs button').forEach((x) => x.classList.toggle('on', x === b)); d.$$('.fdR').forEach((x) => (x.hidden = b.dataset.m !== 'replace')); }));
    },
    buttons: [
      { label: 'Localizar Próxima', primary: true, keepOpen: true, run: (d) => { findNext(d); return false; } },
      { label: 'Substituir Tudo', keepOpen: true, run: (d) => { replaceAll(d); return false; } },
      { label: 'Fechar', cancel: true },
    ],
  });
}
function matcher(d) {
  const q = d.$('#fdQ').value;
  lastFind = q;
  const cs = d.$('#fdCase').checked; const whole = d.$('#fdWhole').checked;
  return (t) => { const a = cs ? t : t.toLowerCase(); const b = cs ? q : q.toLowerCase(); return whole ? a === b : a.includes(b); };
}
function findNext(d) {
  const m = matcher(d);
  if (!lastFind) return;
  const sheets = d.$('#fdAll').checked ? range(0, book.sheets.length - 1) : [book.active];
  const order = [...sheets.slice(sheets.indexOf(book.active)), ...sheets.slice(0, sheets.indexOf(book.active))];
  for (const [k, si] of order.entries()) {
    const u = book.used(si);
    const start = k === 0 ? grid.sel.ar * u.cols + grid.sel.ac + 1 : 0;
    for (let i = 0; i < u.rows * u.cols; i++) {
      const idx = (start + i) % Math.max(1, u.rows * u.cols);
      const r = Math.floor(idx / u.cols); const c = idx % u.cols;
      const t = formatValue(book.value(r, c, si), book.sheets[si].styles.get(`${r},${c}`)?.fmt);
      const raw = String(book.raw(r, c, si) ?? '');
      if (t && (m(t) || raw.startsWith('=') && m(raw))) {
        if (si !== book.active) switchSheet(si);
        grid.select(r, c);
        d.$('#fdMsg').textContent = `Encontrado em ${book.sheets[si].name}!${addr(r, c)}`;
        return;
      }
    }
  }
  d.$('#fdMsg').textContent = 'Não foi possível encontrar o que você está procurando.';
}
function replaceAll(d) {
  const q = d.$('#fdQ').value; const rep = d.$('#fdR').value;
  if (!q) return;
  const cs = d.$('#fdCase').checked;
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cs ? 'g' : 'gi');
  let n = 0;
  act(() => {
    const u = book.used();
    for (let r = 0; r < u.rows; r++) for (let c = 0; c < u.cols; c++) {
      const raw = book.raw(r, c);
      if (typeof raw !== 'string' || raw.startsWith('=')) { const t = book.display(r, c); if (typeof raw === 'number' && re.test(t)) { re.lastIndex = 0; book.input(r, c, t.replace(re, rep)); n++; } re.lastIndex = 0; continue; }
      const text = raw.startsWith("'") ? raw.slice(1) : raw;
      if (re.test(text)) { re.lastIndex = 0; book.input(r, c, text.replace(re, rep)); n++; }
      re.lastIndex = 0;
    }
  });
  d.$('#fdMsg').textContent = `Tudo pronto. ${n} substituição(ões) feita(s).`;
}
function gotoDialog() {
  dialog({
    title: 'Ir para', width: 320,
    body: `<label>Referência:<br><input id="gtR" style="width:100%;height:28px" placeholder="Ex.: B3 ou A1:D10"></label>${S.names.length ? `<div style="margin-top:8px">${S.names.map((n) => `<button class="btn" data-n="${esc(n.name)}" style="min-width:0;margin:2px">${esc(n.name)}</button>`).join('')}</div>` : ''}`,
    onOpen: (d) => d.el.addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b) d.$('#gtR').value = b.dataset.n; }),
    buttons: [{ label: 'OK', primary: true, run: (d) => { $('nameBox').value = d.$('#gtR').value; $('nameBox').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); } }, { label: 'Cancelar', cancel: true }],
  });
}
function functionDialog() {
  const all = allFunctions();
  let sel = all.find((f) => f.en === 'SUM') || all[0];
  dialog({
    title: 'Inserir Função', width: 520,
    body: `<div style="display:flex;flex-direction:column;gap:8px"><input id="ifQ" placeholder="Procure uma função (ex.: PROCV, SOMA, SE)" style="height:28px">
      <select id="ifCat" style="height:28px"><option value="">Todas</option>${Object.keys(FN_CATS).map((c) => `<option>${c}</option>`).join('')}</select>
      <div class="fn-dlg-list" id="ifList"></div><div id="ifHint" style="min-height:36px;font-family:Consolas,monospace;font-size:13px;background:#f6f6f6;padding:6px"></div></div>`,
    onOpen: (d) => {
      const render = () => {
        const q = d.$('#ifQ').value.trim().toUpperCase(); const cat = d.$('#ifCat').value;
        const list = all.filter((f) => (!q || f.pt.includes(q) || f.en.includes(q)) && (!cat || FN_CATS[cat].includes(f.en))).slice(0, 400);
        d.$('#ifList').innerHTML = list.map((f) => `<div data-en="${f.en}" class="${f.en === sel.en ? 'on' : ''}">${esc(f.pt)}</div>`).join('');
      };
      const hint = () => { d.$('#ifHint').textContent = `${sel.pt}(${FN_HINTS[sel.en] ?? '...'})`; };
      d.$('#ifQ').oninput = render; d.$('#ifCat').onchange = render;
      d.$('#ifList').onclick = (e) => { const x = e.target.closest('[data-en]'); if (!x) return; sel = all.find((f) => f.en === x.dataset.en); render(); hint(); };
      d.$('#ifList').ondblclick = () => { d.close(); insertFn(sel.en); };
      render(); hint();
    },
    buttons: [{ label: 'OK', primary: true, run: () => insertFn(sel.en) }, { label: 'Cancelar', cancel: true }],
  });
}
function functionsHelpDialog() {
  dialog({
    title: 'Funções Disponíveis', width: 640,
    body: `<p>${allFunctions().length} funções, com os nomes do Excel em português. Use ponto e vírgula entre os argumentos e vírgula como separador decimal: <code>=SOMA(A1:A10;2,5)</code>.</p><div style="max-height:380px;overflow:auto;columns:3;font-size:12px">${allFunctions().map((f) => `<div>${esc(f.pt)}</div>`).join('')}</div>`,
    buttons: [{ label: 'Fechar', primary: true, cancel: true }],
  });
}
function linkDialog() {
  const { r, c } = active();
  const st = activeStyle();
  dialog({
    title: 'Inserir Link', width: 420,
    body: `<div style="display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:center"><span>Texto para exibição:</span><input id="lkT" value="${esc(book.display(r, c))}" style="height:28px"><span>Endereço:</span><input id="lkU" value="${esc(st.link || 'https://')}" style="height:28px"></div><p style="color:#666;font-size:12px">Ctrl+clique na célula abre o link.</p>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => act(() => { const u = d.$('#lkU').value.trim(); const t = d.$('#lkT').value || u; book.input(r, c, t); book.setStyle(r, c, { link: u, color: '#0563c1', u: true }); }) }, { label: 'Remover Link', run: () => act(() => book.setStyle(r, c, { link: undefined, color: undefined, u: undefined })) }, { label: 'Cancelar', cancel: true }],
  });
}
$('grid').addEventListener('click', (e) => {
  if (!e.ctrlKey) return;
  const { r, c } = active();
  const l = book.style(r, c)?.link;
  if (l && /^https?:|^mailto:/i.test(l)) window.api.openExternal(l);
});
function symbolMenu(a) {
  const SYM = '€£¥¢©®™§¶°±×÷≠≈≤≥∞√∑∏∫πΩαβγδλμσ←→↑↓↔⇒✓✔✗★☆♥♦♣♠•…–—«»¹²³½¼¾‰'.split('');
  openMenu(a, (el, close) => {
    el.innerHTML = `<div class="swatches" style="grid-template-columns:repeat(10,26px)">${SYM.map((s) => `<button data-s="${esc(s)}" style="width:26px;height:26px;font-size:15px;background:#fff">${esc(s)}</button>`).join('')}</div>`;
    el.onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; close(); const { r, c } = active(); grid.startEdit(`${book.isEmpty(r, c) ? '' : book.editText(r, c)}${b.dataset.s}`); };
  });
}
function seriesDialog() {
  const g = eff();
  dialog({
    title: 'Série', width: 360,
    body: `<div style="display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:center"><span>Série em</span><select id="srDir"><option value="col">Colunas</option><option value="row">Linhas</option></select><span>Incremento</span><input id="srStep" value="1" style="height:26px"><span>Limite</span><input id="srStop" placeholder="(opcional)" style="height:26px"></div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => {
      const step = +d.$('#srStep').value.replace(',', '.') || 1;
      const stop = d.$('#srStop').value ? +d.$('#srStop').value.replace(',', '.') : Infinity;
      const col = d.$('#srDir').value === 'col';
      act(() => {
        const start = book.value(g.r1, g.c1);
        if (typeof start !== 'number') throw new Error('A primeira célula precisa ter um número.');
        const n = col ? g.r2 - g.r1 : g.c2 - g.c1;
        let v = start;
        for (let k = 1; k <= Math.max(n, stop < Infinity ? 100000 : 0); k++) { v += step; if (stop < Infinity ? (step > 0 ? v > stop : v < stop) : k > n) break; book.setRaw(col ? g.r1 + k : g.r1, col ? g.c1 : g.c1 + k, v); }
      });
    } }, { label: 'Cancelar', cancel: true }],
  });
}
function defineNameDialog() {
  const g = eff();
  dialog({
    title: 'Novo Nome', width: 380,
    body: `<div style="display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:center"><span>Nome:</span><input id="dnN" style="height:28px"><span>Refere-se a:</span><input id="dnR" value="${esc(`${book.sheet.name}!${rangeText(g).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}`)}" style="height:28px"></div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => {
      const name = d.$('#dnN').value.trim();
      if (!/^[A-Za-zÀ-ÿ_][\w.À-ÿ]*$/.test(name) || parseAddr(name)) { alertBox('Novo Nome', 'Nome inválido. Use letras, números e _ (sem espaços e sem parecer uma célula).'); return false; }
      const ref = d.$('#dnR').value.trim();
      const sheetRef = ref.includes('!') ? ref.replace(/^([^!]+)!/, (m, s) => (/^[A-Za-z_][\w.]*$/.test(s) ? `${s}!` : `'${s.replace(/^'|'$/g, '')}'!`)) : ref;
      try { book.hf.addNamedExpression(name, `=${sheetRef}`); } catch (e) { alertBox('Novo Nome', e.message); return false; }
      S.names.push({ name, ref: sheetRef });
      changed();
    } }, { label: 'Cancelar', cancel: true }],
  });
}
function nameManagerDialog() {
  dialog({
    title: 'Gerenciador de Nomes', width: 480,
    body: S.names.length ? `<table style="width:100%;font-size:13px">${S.names.map((n, i) => `<tr><td><b>${esc(n.name)}</b></td><td>${esc(n.ref)}</td><td><button class="btn" data-del="${i}" style="min-width:0">Excluir</button></td></tr>`).join('')}</table>` : '<p>Nenhum nome definido. Use Fórmulas > Definir Nome.</p>',
    buttons: [{ label: 'Fechar', primary: true, cancel: true }],
    onOpen: (d) => d.el.addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (!b) return; const n = S.names.splice(+b.dataset.del, 1)[0]; try { book.hf.removeNamedExpression(n.name); } catch { /* já removido */ } changed(); d.close(); nameManagerDialog(); }),
  });
}
function zoomDialog() {
  dialog({
    title: 'Zoom', width: 260,
    body: `<div style="display:flex;flex-direction:column;gap:6px">${[200, 100, 75, 50, 25].map((z) => `<label class="ck"><input type="radio" name="zm" value="${z}"${Math.round(grid.zoom * 100) === z ? ' checked' : ''}> ${z}%</label>`).join('')}<label class="ck"><input type="radio" name="zm" value="custom"> Personalizado: <input id="zmC" value="${Math.round(grid.zoom * 100)}" style="width:60px"> %</label></div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => { const v = d.$('input[name=zm]:checked'); setZoom(v.value === 'custom' ? +d.$('#zmC').value : +v.value); } }, { label: 'Cancelar', cancel: true }],
  });
}
function zoomToSelection() {
  const g = eff();
  let w = 0; let h = 0;
  for (let c = g.c1; c <= Math.min(g.c2, g.c1 + 200); c++) w += book.colW(c);
  for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 500); r++) h += book.rowH(r);
  const box = $('grid').getBoundingClientRect();
  setZoom(Math.floor(Math.min((box.width - 60) / w, (box.height - 40) / h) * 100));
  grid.scrollTo(g.r1, g.c1);
}
function setZoom(pct) {
  pct = Math.max(10, Math.min(400, Math.round(pct)));
  grid.setZoom(pct / 100);
  $('zoom').value = pct;
  $('zoomPct').textContent = `${pct}%`;
}
$('zoom').addEventListener('input', (e) => setZoom(+e.target.value));
function shortcutsDialog() {
  const L = [['Ctrl+N / I / S', 'Negrito / Itálico / Sublinhado'], ['Ctrl+B', 'Salvar'], ['Ctrl+Z / Ctrl+Y', 'Desfazer / Refazer'], ['Ctrl+C / X / V', 'Copiar / Recortar / Colar'], ['F2', 'Editar a célula'], ['Alt+Enter', 'Nova linha dentro da célula'], ['Ctrl+Setas', 'Ir até a borda dos dados'], ['Ctrl+Shift+Setas', 'Selecionar até a borda dos dados'], ['Ctrl+Home / Ctrl+End', 'Primeira / última célula usada'], ['Ctrl+Espaço / Shift+Espaço', 'Selecionar coluna / linha'], ['Ctrl+T', 'Selecionar tudo'], ['Alt+=', 'AutoSoma'], ['Ctrl+;', 'Data de hoje'], ['Ctrl+D', 'Preencher para baixo'], ['Ctrl+1', 'Formatar Células'], ['Ctrl+L / Ctrl+U', 'Localizar / Substituir'], ['Ctrl+G', 'Ir para'], ['Ctrl+K', 'Inserir link'], ['Shift+F11', 'Nova planilha'], ['Shift+F3', 'Inserir função'], ['F9', 'Calcular agora'], ['Ctrl+roda do mouse', 'Zoom']];
  dialog({ title: 'Atalhos de Teclado', width: 520, body: `<table style="width:100%;font-size:13px">${L.map(([k, v]) => `<tr><td style="padding:3px 10px 3px 0"><b>${k}</b></td><td>${v}</td></tr>`).join('')}</table>`, buttons: [{ label: 'Fechar', primary: true, cancel: true }] });
}

// ---------- gráficos ----------
function addChart(type) {
  let g = eff();
  if (g.r1 === g.r2 && g.c1 === g.c2) g = currentRegion(book, g.r1, g.c1);
  if (g.r1 === g.r2 && g.c1 === g.c2 && book.isEmpty(g.r1, g.c1)) { alertBox('Gráfico', 'Selecione os dados (com os títulos) antes de inserir um gráfico.'); return; }
  pushUndo();
  charts.add(type, rangeText(g));
  changed();
}
// fórmula LaTeX: imagem flutuante na camada dos gráficos, com o LaTeX guardado junto (duplo clique reabre)
async function insertFormula(def) {
  const r = await openFormulaDialog(def?.formula || {});
  if (!r) return;
  pushUndo();
  if (def) {
    const k = def.fw ? def.w / def.fw : 1;
    Object.assign(def, { png: r.png, formula: { latex: r.latex, display: r.display, color: r.color, size: r.size }, w: r.width * k, h: r.height * k, fw: r.width });
    charts.render();
  } else charts.addFormula(r);
  changed();
}
function chartDataDialog() {
  const d0 = charts.selected;
  if (!d0) return;
  dialog({
    title: 'Selecionar Fonte de Dados', width: 380,
    body: `<label>Intervalo de dados do gráfico:<br><input id="cdR" value="${esc(d0.range)}" style="width:100%;height:28px"></label>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => { const v = d.$('#cdR').value.replace(/\$/g, '').trim(); if (!parseRange(v)) return false; act(() => { d0.range = v; }); } }, { label: 'Cancelar', cancel: true }],
  });
}
function chartTitleDialog() {
  const d0 = charts.selected;
  if (!d0) return;
  dialog({ title: 'Título do Gráfico', width: 360, body: `<input id="ctT" value="${esc(d0.title || '')}" style="width:100%;height:28px">`, buttons: [{ label: 'OK', primary: true, run: (d) => act(() => { d0.title = d.$('#ctT').value; }) }, { label: 'Cancelar', cancel: true }] });
}
$('grid').addEventListener('pointerdown', () => { if (charts.selected) charts.select(null); if (painter) { const p = painter; painter = null; document.querySelector('[data-act="painter"]').classList.remove('on'); setTimeout(() => styleSel(() => ({ ...p })), 0); } }, true);

// ---------- guias das planilhas ----------
function renderTabs() {
  $('sheetTabs').innerHTML = book.sheets.map((s, i) => `<button data-sheet="${i}" class="${i === book.active ? 'active' : ''}" title="${esc(s.name)}">${esc(s.name)}${s.tab ? `<span class="tabcolor" style="background:${s.tab}"></span>` : ''}</button>`).join('');
}
function switchSheet(i) {
  if (i === book.active || i < 0 || i >= book.sheets.length) return;
  if (grid.editing) grid.commit(null);
  book.active = i;
  cfCache = null;
  grid.resetScroll();
  grid.select(0, 0);
  grid.refresh();
  charts.render();
  renderTabs();
  syncUI();
}
$('sheetTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-sheet]'); if (b && !b.querySelector('input')) switchSheet(+b.dataset.sheet); });
$('sheetTabs').addEventListener('dblclick', (e) => { const b = e.target.closest('[data-sheet]'); if (b) renameSheetInline(+b.dataset.sheet); });
$('sheetTabs').addEventListener('contextmenu', (e) => {
  const b = e.target.closest('[data-sheet]');
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  const i = +b.dataset.sheet;
  switchSheet(i);
  menu(null, [
    { label: 'Inserir', run: actions.addSheet },
    { label: 'Excluir', disabled: book.sheets.length < 2, run: () => deleteSheet(i) },
    { label: 'Renomear', run: () => renameSheetInline(i) },
    { label: 'Duplicar', run: () => duplicateSheet(i) },
    { label: 'Mover para a Esquerda', disabled: i === 0, run: () => act(() => book.moveSheet(i, i - 1), 'book') },
    { label: 'Mover para a Direita', disabled: i === book.sheets.length - 1, run: () => act(() => book.moveSheet(i, i + 1), 'book') },
    { label: 'Cor da Guia', run: () => colorMenu(b, (c) => act(() => { book.sheets[i].tab = c; }), 'Sem Cor') },
  ], { x: e.clientX, y: e.clientY, onClose: () => setTimeout(() => { if (!document.querySelector('#sheetTabs input') && !dialogOpen() && !document.querySelector('#layer .menu')) $('grid').focus(); }, 0) });
}, true);
function renameSheetInline(i) {
  renderTabs();
  const b = $('sheetTabs').querySelector(`[data-sheet="${i}"]`);
  const inp = document.createElement('input');
  inp.value = book.sheets[i].name;
  b.textContent = '';
  b.appendChild(inp);
  inp.focus();
  inp.select();
  const done = (ok) => { if (ok && inp.value.trim() && inp.value !== book.sheets[i].name) act(() => book.renameSheet(i, inp.value), 'book'); else renderTabs(); setTimeout(() => { if (!document.querySelector('#sheetTabs input') && (document.activeElement === document.body || !document.activeElement)) $('grid').focus(); }, 0); };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { inp.onblur = null; done(true); } if (e.key === 'Escape') { inp.onblur = null; renderTabs(); $('grid').focus(); } });
  inp.onblur = () => done(true);
}
function deleteSheet(i) {
  if (book.sheets.length < 2) { alertBox('Excluir Planilha', 'Uma pasta de trabalho precisa ter pelo menos uma planilha.'); return; }
  const empty = book.used(i).rows === 0;
  if (!empty && !confirm(`Excluir a planilha "${book.sheets[i].name}"? Os dados dela serão apagados.`)) return;
  act(() => book.removeSheet(i), 'book');
  grid.select(0, 0);
  $('grid').focus();
}
function duplicateSheet(i) {
  act(() => {
    const m = book.toModel();
    const copy = JSON.parse(JSON.stringify(m.sheets[i]));
    let n = 2; while (book.sheets.some((s) => s.name === `${copy.name} (${n})`)) n++;
    copy.name = `${copy.name} (${n})`;
    copy.charts = (copy.charts || []).map((c) => ({ ...c, id: `${c.id}x${n}` }));
    m.sheets.splice(i + 1, 0, copy);
    m.active = i + 1;
    book.fromModel(m);
  }, 'book');
}

// ---------- faixa de opções: guias e cliques ----------
let activeTab = 'home';
function selectTab(name) {
  if (name === 'file') { openBackstage('home'); return; }
  activeTab = name;
  shellSelect(name);
}
document.addEventListener('mousedown', (e) => {
  if (e.target instanceof Element && e.target.closest('#ribbon button, #titlebar button, #statusbar button, #sheetbar button, #fbar button, #fmtInput, .menu button') && !e.target.closest('.dialog')) e.preventDefault();
});
document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element)) return;
  const b = e.target.closest('[data-act], [data-menu]');
  if (!b || b.closest('.dialog') || b.closest('#sheetTabs')) return;
  if (b.dataset.menu && menus[b.dataset.menu]) { if (menuOpenFor(b)) { closeMenu(); return; } menus[b.dataset.menu](b); return; }
  const fn = actions[b.dataset.act];
  if (fn) { closeMenu(); if (grid.editing && !['insertFunction', 'undo'].includes(b.dataset.act)) grid.commit(null); fn(); if (!dialogOpen() && !/^(paste|cut|copy)$/.test(b.dataset.act)) $('grid').focus(); }
});
$('fontInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); styleSel({ font: e.target.value.trim() || undefined }); $('grid').focus(); } });
$('sizeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = parseFloat(e.target.value.replace(',', '.')); if (v > 0 && v < 410) styleSel({ size: v }); $('grid').focus(); } });
$('showGrid').addEventListener('change', (e) => act(() => { book.sheet.gridlines = e.target.checked; }));
$('showFormulaBar').addEventListener('change', (e) => { $('fbar').hidden = !e.target.checked; });
// menu de contexto da grade
window.api.onContextMenu((p) => {
  if (dialogOpen() || !$('backstage').hidden) return;
  const el = document.elementFromPoint(p.x, p.y);
  if (!el || !el.closest('#grid')) return;
  const g = grid.selRange();
  const cols = g.r1 === 0 && g.r2 >= MAX_ROWS - 1; const rows = g.c1 === 0 && g.c2 >= MAX_COLS - 1;
  const { r, c } = active();
  const v = listAt(r, c);
  menu(null, [
    ...(v ? [{ label: 'Escolher na Lista Suspensa...', run: validationMenu }, '-'] : []),
    { label: 'Recortar', icon: 'cut', run: actions.cut }, { label: 'Copiar', icon: 'copy', run: actions.copy },
    { label: 'Colar', icon: 'paste', run: actions.paste }, { label: 'Colar Especial', disabled: !clip, run: () => menus.paste({ getBoundingClientRect: () => ({ left: p.x, top: p.y, right: p.x, bottom: p.y, width: 0, height: 0 }) }) }, '-',
    { label: cols ? 'Inserir Colunas' : rows ? 'Inserir Linhas' : 'Inserir...', run: cols ? insertCols : rows ? insertRows : insertCellsDialog },
    { label: cols ? 'Excluir Colunas' : rows ? 'Excluir Linhas' : 'Excluir...', run: cols ? deleteCols : rows ? deleteRows : actions.deleteMenu },
    { label: 'Limpar Conteúdo', run: () => act(() => book.clear(eff(), 'contents')) }, '-',
    { label: 'Classificar de A a Z', icon: 'sortAZ', run: actions.sortAsc }, { label: 'Classificar de Z a A', icon: 'sortZA', run: actions.sortDesc },
    { label: 'Filtro', icon: 'filter', run: toggleFilter }, '-',
    { label: 'Formatar Células...', run: formatCellsDialog },
    ...(cols ? [{ label: 'Largura da Coluna...', run: () => sizeDialog('c') }, { label: 'Ocultar', run: () => act(() => { for (let k = g.c1; k <= g.c2; k++) book.sheet.hiddenCols.add(k); }) }, { label: 'Reexibir', run: () => act(() => { for (const k of [...book.sheet.hiddenCols]) if (k >= g.c1 - 1 && k <= g.c2 + 1) book.sheet.hiddenCols.delete(k); }) }] : []),
    ...(rows ? [{ label: 'Altura da Linha...', run: () => sizeDialog('r') }, { label: 'Ocultar', run: () => act(() => { for (let k = g.r1; k <= g.r2; k++) book.sheet.hiddenRows.add(k); }) }, { label: 'Reexibir', run: () => act(() => { for (const k of [...book.sheet.hiddenRows]) if (k >= g.r1 - 1 && k <= g.r2 + 1) book.sheet.hiddenRows.delete(k); }) }] : []),
    { label: 'Link...', icon: 'link', run: linkDialog },
  ], { x: p.x, y: p.y });
});

// ---------- arquivos ----------
function flash(msg, ms = 4000) { $('sbMsg').textContent = msg; clearTimeout(flash.t); flash.t = setTimeout(() => ($('sbMsg').textContent = ''), ms); }
function updateTitle() {
  const t = `${S.name}${S.dirty ? '*' : ''} - Planilhas`;
  $('doctitle').textContent = S.name;
  $('doctitle').title = S.path || 'Pasta de trabalho ainda não salva';
  const ss = $('saveState');
  const state = S.dirty ? 'dirty' : S.path ? (S.autosave ? 'auto' : 'saved') : 'new';
  ss.dataset.state = state;
  ss.title = ss.textContent = { dirty: 'Alterações não salvas', auto: 'Salvo automaticamente', saved: 'Salvo', new: 'Novo' }[state];
  document.title = t;
}
let draftTimer = 0;
function markDirty() {
  S.dirty = true;
  window.api.setDirty(true);
  updateTitle();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { if (S.autosave && S.path) save(false, true); else saveDraft(); }, 1500);
}
function saveDraft() { try { localStorage.setItem('sheet-draft', JSON.stringify({ model: modelOut(), name: S.name, at: Date.now() })); } catch { /* cheio */ } }
const modelOut = () => ({ ...book.toModel(), names: S.names, page: S.page });
function loadModel(m, name, path) {
  book.fromModel(m);
  S.names = [];
  for (const n of m.names || []) { try { book.hf.addNamedExpression(n.name, `=${n.ref}`); S.names.push(n); } catch { /* nome inválido */ } }
  S.page = { ...S.page, ...(m.page || {}) };
  S.name = name; S.path = path; S.dirty = false;
  undoStack.length = 0; redoStack.length = 0;
  window.api.setDirty(false);
  grid.resetScroll();
  grid.select(0, 0);
  cfCache = null;
  for (const sh of book.sheets) { if (sh.filter) { const a = book.active; book.active = book.sheets.indexOf(sh); applyFilter(book); book.active = a; } }
  grid.refresh();
  charts.render();
  renderTabs();
  syncUI();
  updateTitle();
  $('showGrid').checked = book.sheet.gridlines !== false;
  cloud?.setPath(path);
}
async function confirmDiscard() {
  if (!S.dirty) return true;
  return new Promise((resolve) => dialog({
    title: 'Planilhas', width: 420,
    body: `<p>Deseja salvar as alterações feitas em "${esc(S.name)}"?</p>`,
    buttons: [{ label: 'Salvar', primary: true, run: () => { save(false).then((ok) => resolve(!!ok)); } }, { label: 'Não Salvar', run: () => resolve(true) }, { label: 'Cancelar', cancel: true, run: () => resolve(false) }],
  }));
}
let untitled = 1;
async function newBook() {
  if (!(await confirmDiscard())) return;
  closeBackstage();
  loadModel({ sheets: [{ name: 'Planilha1', cells: {} }] }, `Pasta${++untitled}`, null);
  try { localStorage.removeItem('sheet-draft'); } catch { /* ignora */ }
}
async function openFile(path) {
  if (!path && !(await confirmDiscard())) return;
  const r = await window.api.call(path ? 'sheet:open-path' : 'sheet:open', path ? { path } : {});
  if (!r.ok) { alertBox('Abrir', r.error); return; }
  if (!r.value) return;
  closeBackstage();
  loadModel(r.value.model, r.value.name, r.value.path);
  pushRecent(r.value.path);
  if (r.value.warnings?.length) flash(r.value.warnings.join(' '), 8000);
}
async function save(saveAs = false, silent = false, format, dir) {
  if (grid.editing) grid.commit(null);
  const csv = format === 'csv' ? csvOut() : undefined;
  const r = await window.api.call('sheet:save', { model: format === 'csv' ? null : modelOut(), saveAs: saveAs || !!dir, path: S.path, suggested: `${S.name}.${format || 'xlsx'}`, format, csv, dir });
  if (!r.ok) { alertBox('Salvar', r.error); return false; }
  if (!r.value) return false;
  if (r.value.format === 'csv') { flash(`Salvo como CSV: ${r.value.path} (só a planilha ativa, sem formatação)`); return true; }
  S.path = r.value.path; S.name = r.value.name; S.dirty = false;
  window.api.setDirty(false);
  updateTitle();
  pushRecent(r.value.path);
  try { localStorage.removeItem('sheet-draft'); } catch { /* ignora */ }
  if (!silent) flash(`Salvo em ${r.value.path}`);
  cloud?.afterSave(r.value.path);
  return true;
}
// CSV como o Excel em português: ponto e vírgula, valores como aparecem na tela
function csvOut() {
  const u = book.used();
  const q = (t) => (/[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
  const lines = [];
  for (let r = 0; r < u.rows; r++) { const row = []; for (let c = 0; c < u.cols; c++) row.push(q(book.display(r, c))); lines.push(row.join(';')); }
  return lines.join('\r\n');
}
async function importCsv() {
  const r = await window.api.call('sheet:pick-csv', {});
  if (!r.ok) { alertBox('Importar', r.error); return; }
  if (!r.value) return;
  const { text } = r.value;
  const sep = (text.split('\n')[0].match(/;/g) || []).length >= (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rows = parseCsv(text, sep);
  const s = grid.sel;
  act(() => rows.forEach((row, i) => row.forEach((cell, j) => book.input(s.ar + i, s.ac + j, cell))));
}
export function parseCsv(text, sep) {
  const out = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
const RECENT = 'sheet-recent';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } };
function pushRecent(p) { if (!p) return; try { localStorage.setItem(RECENT, JSON.stringify([p, ...recent().filter((x) => x !== p)].slice(0, 15))); } catch { /* ignora */ } }
function leave(mode) { confirmDiscard().then((ok) => { if (ok) { window.api.setDirty(false); window.api.switchMode(mode); } }); }
$('autosave').addEventListener('click', () => {
  if (!S.path) { save(true).then((ok) => { if (ok) { S.autosave = true; $('autosave').setAttribute('aria-checked', 'true'); } }); return; }
  S.autosave = !S.autosave;
  $('autosave').setAttribute('aria-checked', String(S.autosave));
  updateTitle();
});

// ---------- impressão ----------
function buildPrint() {
  const u = book.used();
  const g = S.page.area ? parseRange(S.page.area) : { r1: 0, c1: 0, r2: Math.max(0, u.rows - 1), c2: Math.max(0, u.cols - 1) };
  const showGrid = $('printGrid').checked; const heads = $('printHeadings').checked;
  let h = `<table${showGrid ? '' : ''}><colgroup>${heads ? '<col style="width:34px">' : ''}${range(g.c1, g.c2).map((c) => `<col style="width:${book.colW(c)}px">`).join('')}</colgroup>`;
  if (heads) h += `<tr><th></th>${range(g.c1, g.c2).map((c) => `<th>${colName(c)}</th>`).join('')}</tr>`;
  for (let r = g.r1; r <= g.r2; r++) {
    if (book.rowH(r) === 0) continue;
    h += `<tr style="height:${book.rowH(r)}px">${heads ? `<th>${r + 1}</th>` : ''}`;
    for (let c = g.c1; c <= g.c2; c++) {
      const m = book.mergeAt(r, c);
      if (m && (m.r1 !== r || m.c1 !== c)) continue;
      const st = book.style(r, c) || {};
      const v = book.value(r, c);
      const bd = (s) => (st.border?.[s] ? `${st.border[s].s === 'medium' || st.border[s].s === 'thick' ? 2 : 1}px ${st.border[s].s === 'double' ? 'double' : st.border[s].s === 'dashed' ? 'dashed' : 'solid'} ${st.border[s].c || '#000'}` : '');
      const css = [st.b && 'font-weight:bold', st.i && 'font-style:italic', st.u && 'text-decoration:underline', st.color && `color:${st.color}`, st.fill && `background:${st.fill}`,
        st.size && `font-size:${st.size}pt`, st.font && `font-family:'${st.font}'`, `text-align:${st.h || (typeof v === 'number' ? 'right' : 'left')}`, st.v && `vertical-align:${st.v === 'center' ? 'middle' : 'top'}`,
        st.wrap && 'white-space:pre-wrap', ...['t', 'b', 'l', 'r'].map((s) => bd(s) && `border-${{ t: 'top', b: 'bottom', l: 'left', r: 'right' }[s]}:${bd(s)}`)].filter(Boolean).join(';');
      h += `<td${m ? ` rowspan="${m.r2 - m.r1 + 1}" colspan="${m.c2 - m.c1 + 1}"` : ''} style="${css}">${esc(book.display(r, c))}</td>`;
    }
    h += '</tr>';
  }
  h += '</table>';
  h += charts.images().map((src) => `<img src="${src}">`).join('');
  $('printArea').className = showGrid ? 'grid' : '';
  $('printArea').innerHTML = h;
  const M = { normal: '1.9cm 1.8cm', wide: '2.54cm', narrow: '1.9cm 0.64cm' }[S.page.margins];
  let style = document.getElementById('printPage');
  if (!style) { style = document.createElement('style'); style.id = 'printPage'; document.head.appendChild(style); }
  style.textContent = `@page { size: ${S.page.size} ${S.page.orientation}; margin: ${M}; } ${$('fitWidth').checked ? '#printArea table { zoom: var(--fitz, 1); }' : ''}`;
  if ($('fitWidth').checked) {
    const pageW = ({ A4: 21, Letter: 21.59, Legal: 21.59, A3: 29.7 }[S.page.size] * (S.page.orientation === 'landscape' ? 1.414 : 1) - 3.6) * 37.8;
    const tw = range(g.c1, g.c2).reduce((a, c) => a + book.colW(c), heads ? 34 : 0);
    $('printArea').style.setProperty('--fitz', String(Math.min(1, pageW / tw)));
  }
}
async function doPrint() { buildPrint(); await window.api.print({}); }
async function doPdf(open) { buildPrint(); const r = await window.api.exportPdf({ open, suggested: `${S.name}.pdf` }); if (r) flash(`PDF salvo em ${r}`); }

// ---------- Arquivo (backstage) ----------
function openBackstage(pane) {
  $('backstage').hidden = false;
  document.querySelectorAll('.bs-nav [data-bs]').forEach((b) => b.classList.toggle('active', b.dataset.bs === pane));
  const c = $('bsContent');
  const rec = recent();
  if (pane === 'home' || pane === 'new' || pane === 'open') {
    c.innerHTML = `<h1>${pane === 'open' ? 'Abrir' : 'Planilhas'}</h1>
      ${pane !== 'open' ? `<div class="bs-cards"><button class="bs-card" data-do="new"><div class="thumb sheet-thumb"></div><span>Pasta de trabalho em branco</span></button></div>` : ''}
      <div style="display:flex;gap:8px;margin:16px 0"><button class="btn primary" data-do="open">Procurar arquivo (.xlsx, .csv)...</button></div>
      ${draft() ? `<div style="background:#fff4ce;border:1px solid #f0d58c;padding:10px 14px;border-radius:6px;max-width:560px;margin-bottom:14px">Há uma pasta de trabalho não salva: <b>${esc(draft().name)}</b> (${new Date(draft().at).toLocaleString('pt-BR')}). <button class="btn" data-do="recover" style="margin-left:8px">Recuperar</button></div>` : ''}
      <h2>Recentes</h2><div class="bs-list">${rec.length ? rec.map((p) => `<button data-path="${esc(p)}"><i data-icon="sheetApp"></i><span><b>${esc(p.split(/[\\/]/).pop())}</b><br><small>${esc(p)}</small></span></button>`).join('') : '<p style="color:#666">Nenhuma pasta de trabalho aberta recentemente.</p>'}</div>`;
  } else if (pane === 'saveas') {
    c.innerHTML = `<h1>Salvar Como</h1><div style="display:flex;flex-direction:column;gap:10px;max-width:420px"><button class="btn primary" data-do="saveXlsx">Pasta de Trabalho do Excel (.xlsx)</button><button class="btn" data-do="saveCsv">CSV UTF-8 (separado por ponto e vírgula) (.csv)</button><button class="btn" data-do="pdf">PDF (.pdf)</button></div>`;
  } else if (pane === 'print') {
    c.innerHTML = `<h1>Imprimir</h1><div style="display:flex;flex-direction:column;gap:10px;max-width:420px"><button class="btn primary" data-do="print">Imprimir...</button><button class="btn" data-do="pdfOpen">Visualizar como PDF</button>
      <p style="color:#555">Orientação: <b>${S.page.orientation === 'landscape' ? 'Paisagem' : 'Retrato'}</b> · Papel: <b>${S.page.size}</b> · ${S.page.area ? `Área: <b>${S.page.area}</b>` : 'Toda a área usada'}<br>Mude em <b>Layout da Página</b>.</p></div>`;
  } else if (pane === 'export') {
    c.innerHTML = '<h1>Exportar</h1><div style="display:flex;flex-direction:column;gap:10px;max-width:420px"><button class="btn primary" data-do="pdf">Criar PDF</button><button class="btn" data-do="saveCsv">Alterar o Tipo de Arquivo: CSV</button></div>';
  }
  hydrateIcons(c);
}
function draft() { try { return JSON.parse(localStorage.getItem('sheet-draft') || 'null'); } catch { return null; } }
function closeBackstage() { $('backstage').hidden = true; $('grid').focus(); }
document.querySelector('.bs-nav').addEventListener('click', (e) => { const b = e.target.closest('[data-bs]'); if (b) openBackstage(b.dataset.bs); });
$('bsContent').addEventListener('click', (e) => {
  const b = e.target.closest('[data-do], [data-path]');
  if (!b) return;
  if (b.dataset.path) { openFile(b.dataset.path); return; }
  const k = b.dataset.do;
  if (k === 'new') newBook();
  if (k === 'recover') { const d = draft(); if (d) { closeBackstage(); loadModel(d.model, d.name, null); markDirty(); } }
  if (k === 'open') openFile();
  if (k === 'saveXlsx') save(true).then((ok) => ok && closeBackstage());
  if (k === 'saveCsv') save(true, false, 'csv').then((ok) => ok && closeBackstage());
  if (k === 'pdf') doPdf(false);
  if (k === 'pdfOpen') doPdf(true);
  if (k === 'print') { closeBackstage(); doPrint(); }
});

// ---------- início ----------
window.api.onSaveThenClose(async () => { if (await save(false)) window.api.closeNow(); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('backstage').hidden) { closeBackstage(); return; }
  if (dialogOpen()) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (e.key === 'F12') { e.preventDefault(); save(true); }
  if (ctrl && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); toggleFilter(); }
  if (ctrl && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); actions.claudeToggle(); }
  if (ctrl && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y') && document.activeElement?.closest?.('#ribbon, #titlebar')) { e.preventDefault(); (e.key.toLowerCase() === 'z' ? undo : redo)(); }
  if ((e.key === 'Delete' || e.key === 'Backspace') && charts.selected && !grid.editing && document.activeElement?.tagName !== 'INPUT') { e.preventDefault(); actions.chartDelete(); }
});
// ---------- nuvem (Google Drive para computador) ----------
var cloud = initCloud({
  getPath: () => S.path,
  isDirty: () => S.dirty,
  reload: () => openFile(S.path),
  saveMine: () => save(false),
  saveAsIn: (dir) => save(true, false, undefined, dir || undefined),
  makePdf: (target) => { buildPrint(); return cloudCall('cloud:pdf', { target }); },
  flash: (m) => flash(m, 6000),
});
// ---------- Claude ----------
const claude = initClaudeSheet({
  book, grid, charts, act, changed, switchSheet,
  name: () => S.name,
  restoreModel: (m) => { book.fromModel(m); changed(); },
}, $('sheetMain'));
claude.onToggle((open) => document.querySelectorAll('[data-act="claudeToggle"]').forEach((b) => b.classList.toggle('on', open)));
Object.assign(actions, {
  claudeToggle: () => claude.toggle(),
  claudeOpen: () => claude.open(),
  claudeNew: () => { claude.open(); claude.reset(); },
  claudeSettings: () => claude.settings(),
  claudeModel: () => { claude.open(); claude.el.querySelector('.cl-model').click(); },
  claudeFixErrors: () => claude.ask('Encontre todas as células com erro de fórmula nesta pasta de trabalho, descubra a causa de cada uma e corrija as fórmulas. No fim, liste o que estava errado e o que mudou.'),
  claudeExplain: () => claude.ask('Explique em português simples o que faz a fórmula da célula ativa (ou das células selecionadas), passo a passo. Não edite nada.'),
  claudeFormula: () => claude.prefill('Crie na célula ativa uma fórmula que: '),
  claudeAnalyze: () => claude.ask('Analise os dados da seleção (ou da planilha ativa, se não houver seleção): totais, médias, máximos/mínimos, tendências e o que chamar atenção. Não edite nada.'),
  claudeChart: () => claude.ask('Crie o gráfico mais adequado para os dados selecionados (ou para a tabela principal da planilha), com um título claro.'),
});
window.__claude = claude;
initClaudeRibbon(claude);
window.__sheet = { book, grid, actions, S, save, openFile, loadModel, modelOut, pasteAt, fillRange };
renderTabs();
updateTitle();
grid.select(0, 0);
$('grid').focus();
window.api.getLaunch().then((l) => {
  if (!l) return;
  if (l.open) openFile(l.open);
  else if (l.action === 'open') openFile();
  else if (l.recover) { try { const d = JSON.parse(localStorage.getItem('sheet-draft')); if (d) loadModel(d.model, d.name, null); } catch { /* sem rascunho */ } }
});
// rascunho recuperável de uma sessão anterior
try {
  const d = JSON.parse(localStorage.getItem('sheet-draft') || 'null');
  if (d && Date.now() - d.at < 7 * 864e5) flash(`Há uma pasta de trabalho não salva ("${d.name}"). Arquivo > Página Inicial para recuperar.`, 9000);
} catch { /* ignora */ }
