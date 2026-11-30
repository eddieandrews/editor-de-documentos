// Pasta de trabalho: conteúdo e cálculo no HyperFormula; estilos, larguras, mesclagens etc. aqui.
import { HyperFormula, FunctionPlugin, FunctionArgumentType, CellError, ErrorType } from 'hyperformula';

// N() do HyperFormula só lê o primeiro valor de um intervalo; o Excel 365 e o Google aplicam a cada célula
class VectorN extends FunctionPlugin {
  n(ast, state) {
    return this.runFunction(ast.args, state, this.metadata('N'), (v) => (typeof v === 'number' ? v : typeof v === 'boolean' ? +v : 0));
  }
}
VectorN.implementedFunctions = { N: { method: 'n', parameters: [{ argumentType: FunctionArgumentType.SCALAR }] } };
// TEXT() do HyperFormula não entende o formato brasileiro (0,00 / #.##0,00 / aaaa) nem multiplica por 100 em %
class PtText extends FunctionPlugin {
  text(ast, state) {
    return this.runFunction(ast.args, state, this.metadata('TEXT'), (v, f) => { try { return textFn(v, f); } catch { return new CellError(ErrorType.VALUE); } });
  }
}
PtText.implementedFunctions = { TEXT: { method: 'text', parameters: [{ argumentType: FunctionArgumentType.SCALAR }, { argumentType: FunctionArgumentType.STRING }] } };
try { HyperFormula.unregisterFunction('TEXT'); HyperFormula.registerFunction('TEXT', PtText, { enGB: 'TEXT', ptPT: 'TEXTO' }); } catch { /* já registrado */ }
try { HyperFormula.unregisterFunction('N'); HyperFormula.registerFunction('N', VectorN, { enGB: 'N', ptPT: 'N' }); } catch { /* já registrado */ }
import { parseInput, formatValue, textFn, editText, colName, parseRange, rangeText, addr, shiftRows } from './lang.js';

export const DEFAULT_W = 72;   // largura padrão de coluna (px), como no Excel 100%
export const DEFAULT_H = 20;   // altura padrão de linha (px)
export const MAX_ROWS = 1048576;
export const MAX_COLS = 16384;
const key = (r, c) => `${r},${c}`;

function newSheet(name) {
  return { name, defW: DEFAULT_W, defH: DEFAULT_H, rich: new Map(), styles: new Map(), cols: new Map(), rows: new Map(), hiddenRows: new Set(), hiddenCols: new Set(), merges: [], freeze: { r: 0, c: 0 }, cf: [], filter: null, charts: [], tab: null, gridlines: true };
}

export class Book {
  constructor() {
    this.hf = HyperFormula.buildEmpty({ licenseKey: 'gpl-v3', maxRows: MAX_ROWS, maxColumns: MAX_COLS, useArrayArithmetic: true, dateFormats: ['DD/MM/YYYY', 'DD/MM/YY'], nullDate: { year: 1899, month: 12, day: 30 }, leapYear1900: false, smartRounding: true });
    this.cver = 0; // muda sempre que o conteúdo (valores/fórmulas) muda
    for (const m of ['setCellContents', 'setSheetContent', 'paste', 'cut', 'addRows', 'removeRows', 'addColumns', 'removeColumns', 'setRowOrder', 'moveCells', 'moveRows', 'moveColumns', 'clearSheet', 'addNamedExpression', 'removeNamedExpression']) {
      const orig = this.hf[m]?.bind(this.hf);
      if (orig) this.hf[m] = (...a) => { this.cver++; return orig(...a); };
    }
    this.sheets = [];
    this.active = 0;
    this.defaults = { font: 'Aptos Narrow', size: 11 };
    this.listeners = new Set();
    this.addSheet();
  }
  on(fn) { this.listeners.add(fn); }
  emit(what) { for (const f of this.listeners) f(what); }

  // ---------- planilhas ----------
  get sheet() { return this.sheets[this.active]; }
  sid(i = this.active) { return this.hf.getSheetId(this.sheets[i].name); }
  uniqueName(base = 'Planilha') {
    for (let n = this.sheets.length + 1; ; n++) { const name = `${base}${n}`; if (!this.sheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) return name; }
  }
  addSheet(name, at = this.sheets.length) {
    name = name || this.uniqueName();
    this.hf.addSheet(name);
    this.sheets.splice(at, 0, newSheet(name));
    return at;
  }
  removeSheet(i) {
    if (this.sheets.length < 2) throw new Error('Uma pasta de trabalho precisa ter pelo menos uma planilha visível.');
    this.hf.removeSheet(this.sid(i));
    this.sheets.splice(i, 1);
    this.active = Math.min(this.active, this.sheets.length - 1);
  }
  renameSheet(i, name) {
    name = String(name).trim();
    if (!name || /[\\/?*[\]:]/.test(name) || name.length > 31) throw new Error('Nome de planilha inválido (até 31 caracteres, sem \\ / ? * [ ] :).');
    if (this.sheets.some((s, k) => k !== i && s.name.toLowerCase() === name.toLowerCase())) throw new Error('Já existe uma planilha com esse nome.');
    this.hf.renameSheet(this.sid(i), name);
    this.sheets[i].name = name;
  }
  moveSheet(from, to) {
    const [s] = this.sheets.splice(from, 1);
    this.sheets.splice(to, 0, s);
    this.active = to;
  }

  // ---------- células ----------
  style(r, c, sh = this.sheet) { return sh.styles.get(key(r, c)) || null; }
  setStyle(r, c, patch, sh = this.sheet) {
    const cur = sh.styles.get(key(r, c)) || {};
    const next = { ...cur, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === null || next[k] === false || next[k] === '') delete next[k];
    if (Object.keys(next).length) sh.styles.set(key(r, c), next); else sh.styles.delete(key(r, c));
  }
  raw(r, c, i = this.active) { return this.hf.getCellSerialized({ sheet: this.sid(i), row: r, col: c }); }
  value(r, c, i = this.active) { return this.hf.getCellValue({ sheet: this.sid(i), row: r, col: c }); }
  isFormula(r, c) { return this.hf.doesCellHaveFormula({ sheet: this.sid(), row: r, col: c }); }
  display(r, c, sh = this.sheet, i = this.active) {
    if (this.showFormulas && i === this.active && this.isFormula(r, c)) return this.editText(r, c);
    const v = this.value(r, c, i);
    return formatValue(v, sh.styles.get(key(r, c))?.fmt);
  }
  editText(r, c) { return editText(this.raw(r, c), this.style(r, c)?.fmt); }
  // texto digitado pelo usuário
  input(r, c, text) {
    this.sheet.rich.delete(key(r, c));
    const st = this.style(r, c);
    const p = st?.fmt === '@' ? { value: text === '' ? null : `'${text}` } : parseInput(text);
    this.hf.setCellContents({ sheet: this.sid(), row: r, col: c }, [[p.value]]);
    if (p.format && (!st?.fmt || st.fmt === 'General')) this.setStyle(r, c, { fmt: p.format });
    else if (typeof p.value === 'string' && p.value[0] === '=' && (!st?.fmt || st.fmt === 'General')) {
      // como o Excel: fórmulas que devolvem data ganham formato de data
      const m = /^=\s*(TODAY|NOW|DATE|DATEVALUE|EDATE|EOMONTH|WORKDAY|TIME)\s*\(/i.exec(p.value);
      if (m) this.setStyle(r, c, { fmt: /^(NOW)$/i.test(m[1]) ? 'dd/mm/yyyy hh:mm' : /^TIME$/i.test(m[1]) ? 'hh:mm' : 'dd/mm/yyyy' });
    }
  }
  setRaw(r, c, v, i = this.active) { this.hf.setCellContents({ sheet: this.sid(i), row: r, col: c }, [[v]]); }
  // vários valores de uma vez (colar, preencher): matriz de valores brutos
  setBlock(r, c, matrix) { this.hf.setCellContents({ sheet: this.sid(), row: r, col: c }, matrix); }
  batch(fn) { this.hf.batch(fn); }
  clear(g, what = 'all') {
    const sh = this.sheet;
    if (what !== 'formats') { this.batch(() => { for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) this.setRaw(r, c, null); }); for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) sh.rich.delete(key(r, c)); }
    if (what !== 'contents') for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) sh.styles.delete(key(r, c));
  }
  // última linha/coluna com conteúdo ou estilo
  used(i = this.active) {
    const dim = this.hf.getSheetDimensions(this.sid(i));
    const sh0 = this.sheets[i];
    const k = `${dim.width}x${dim.height}|${sh0.styles.size}|${sh0.merges.length}`;
    if (sh0._uKey === k && sh0._uMap === sh0.styles) return sh0._used;
    let rows = dim.height;
    let cols = dim.width;
    for (const k of this.sheets[i].styles.keys()) { const [r, c] = k.split(',').map(Number); rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); }
    for (const m of this.sheets[i].merges) { const g = parseRange(m); rows = Math.max(rows, g.r2 + 1); cols = Math.max(cols, g.c2 + 1); }
    sh0._uKey = k; sh0._uMap = sh0.styles; sh0._used = { rows, cols };
    return sh0._used;
  }
  isEmpty(r, c) { const v = this.raw(r, c); return v === null || v === undefined || v === ''; }

  // ---------- tamanhos ----------
  colW(c, sh = this.sheet) { return sh.hiddenCols.has(c) ? 0 : sh.cols.get(c) ?? sh.defW ?? DEFAULT_W; }
  rowH(r, sh = this.sheet) { return sh.hiddenRows.has(r) ? 0 : sh.rows.get(r) ?? sh.defH ?? DEFAULT_H; }

  // ---------- mesclar ----------
  mergeList(sh = this.sheet) {
    if (sh._mArr !== sh.merges || sh._mLen !== sh.merges.length) { sh._mArr = sh.merges; sh._mLen = sh.merges.length; sh._ml = sh.merges.map(parseRange).filter(Boolean); }
    return sh._ml;
  }
  mergeAt(r, c, sh = this.sheet) {
    if (!sh.merges.length) return null;
    for (const g of this.mergeList(sh)) if (r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) return g;
    return null;
  }
  merge(g) {
    const sh = this.sheet;
    sh.merges = sh.merges.filter((m) => { const h = parseRange(m); return h.r2 < g.r1 || h.r1 > g.r2 || h.c2 < g.c1 || h.c1 > g.c2; });
    if (g.r1 === g.r2 && g.c1 === g.c2) return;
    // como o Excel: só fica o valor do canto superior esquerdo
    this.batch(() => { for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (r !== g.r1 || c !== g.c1) this.setRaw(r, c, null); });
    sh.merges.push(rangeText(g));
  }
  unmerge(g) {
    const sh = this.sheet;
    sh.merges = sh.merges.filter((m) => { const h = parseRange(m); return h.r2 < g.r1 || h.r1 > g.r2 || h.c2 < g.c1 || h.c1 > g.c2; });
  }

  // ---------- inserir/excluir linhas e colunas (fórmulas são ajustadas pelo HyperFormula) ----------
  insertRows(at, n = 1) { this.hf.addRows(this.sid(), [at, n]); this.shift('r', at, n); }
  deleteRows(at, n = 1) { this.hf.removeRows(this.sid(), [at, n]); this.shift('r', at, -n); }
  insertCols(at, n = 1) { this.hf.addColumns(this.sid(), [at, n]); this.shift('c', at, n); }
  deleteCols(at, n = 1) { this.hf.removeColumns(this.sid(), [at, n]); this.shift('c', at, -n); }
  shift(axis, at, n) {
    const sh = this.sheet;
    const move = (map) => {
      const out = new Map();
      for (const [k, v] of map) {
        let [r, c] = k.split(',').map(Number);
        const p = axis === 'r' ? r : c;
        if (n < 0 && p >= at && p < at - n) continue;
        if (p >= at) { if (axis === 'r') r += n; else c += n; }
        out.set(key(r, c), v);
      }
      return out;
    };
    sh.styles = move(sh.styles);
    sh.rich = move(sh.rich);
    const sizes = axis === 'r' ? sh.rows : sh.cols;
    const moved = new Map();
    for (const [p, v] of sizes) { if (n < 0 && p >= at && p < at - n) continue; moved.set(p >= at ? p + n : p, v); }
    if (axis === 'r') sh.rows = moved; else sh.cols = moved;
    const hid = axis === 'r' ? sh.hiddenRows : sh.hiddenCols;
    const nh = new Set();
    for (const p of hid) { if (n < 0 && p >= at && p < at - n) continue; nh.add(p >= at ? p + n : p); }
    if (axis === 'r') sh.hiddenRows = nh; else sh.hiddenCols = nh;
    sh.merges = sh.merges.map((m) => {
      const g = parseRange(m);
      const a1 = axis === 'r' ? 'r1' : 'c1';
      const a2 = axis === 'r' ? 'r2' : 'c2';
      if (n < 0 && g[a1] >= at && g[a2] < at - n) return null;
      if (g[a1] >= at) g[a1] = Math.max(at, g[a1] + n);
      if (g[a2] >= at) g[a2] = Math.max(g[a1], g[a2] + n);
      return rangeText(g);
    }).filter(Boolean);
  }

  // ---------- ordenar (por uma coluna, dentro de um intervalo) ----------
  // linhas inteiras (o caso comum): o HyperFormula reordena e ajusta as referências das fórmulas;
  // só parte das colunas: grava o bloco de uma vez
  sort(g, col, asc = true, header = false) {
    const sh = this.sheet;
    const sid = this.sid();
    const r0 = g.r1 + (header ? 1 : 0);
    if (r0 >= g.r2) return;
    const idx = [];
    for (let r = r0; r <= g.r2; r++) idx.push({ r, k: this.value(r, col) });
    const coll = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
    idx.sort((a, b) => {
      const x = a.k; const y = b.k;
      const ex = x === null || x === undefined || x === '' || typeof x === 'object';
      const ey = y === null || y === undefined || y === '' || typeof y === 'object';
      if (ex || ey) return ex === ey ? a.r - b.r : ex ? 1 : -1; // vazios sempre no fim
      const tx = typeof x === 'number' ? 0 : typeof x === 'string' ? 1 : 2;
      const ty = typeof y === 'number' ? 0 : typeof y === 'string' ? 1 : 2;
      if (tx !== ty) return (tx - ty) * (asc ? 1 : -1);
      const d = typeof x === 'string' ? coll.compare(x, y) : (x > y) - (x < y);
      return (asc ? d : -d) || a.r - b.r;
    });
    const order = idx.map((x) => x.r); // order[i] = linha antiga que vai para r0 + i
    const used = this.used();
    const fullRows = g.c1 === 0 && g.c2 >= used.cols - 1;
    // estilos e cores internas acompanham as linhas
    const moveMap = (map, cFrom, cTo) => {
      const out = new Map();
      const newRow = new Map(order.map((old, i) => [old, r0 + i]));
      for (const [k, v] of map) {
        const [r, c] = k.split(',').map(Number);
        if (r >= r0 && r <= g.r2 && c >= cFrom && c <= cTo) out.set(key(newRow.get(r), c), v);
        else out.set(k, v);
      }
      return out;
    };
    const cTo = fullRows ? Math.max(g.c2 >= used.cols ? used.cols - 1 : g.c2, 0) : g.c2;
    const block = order.map((old, i) => { const row = []; for (let c = g.c1; c <= cTo; c++) row.push(shiftRows(this.raw(old, c) ?? null, r0 + i - old)); return row; });
    this.hf.setCellContents({ sheet: sid, row: r0, col: g.c1 }, block);
    sh.styles = moveMap(sh.styles, fullRows ? 0 : g.c1, fullRows ? Infinity : g.c2);
    sh.rich = moveMap(sh.rich, fullRows ? 0 : g.c1, fullRows ? Infinity : g.c2);
  }

  // ---------- desfazer: fotografia de uma planilha ----------
  snapshot(i = this.active) {
    const sh = this.sheets[i];
    const sid = this.sid(i);
    return {
      i, name: sh.name, cver: this.cver,
      content: this.hf.getSheetSerialized(sid),
      styles: new Map([...sh.styles].map(([k, v]) => [k, { ...v }])), rich: new Map(sh.rich),
      cols: new Map(sh.cols), rows: new Map(sh.rows), hiddenRows: new Set(sh.hiddenRows), hiddenCols: new Set(sh.hiddenCols),
      merges: [...sh.merges], freeze: { ...sh.freeze }, cf: JSON.parse(JSON.stringify(sh.cf)), filter: sh.filter && { ...sh.filter }, charts: JSON.parse(JSON.stringify(sh.charts)), tab: sh.tab,
    };
  }
  restore(s) {
    let i = this.sheets.findIndex((x) => x.name === s.name);
    if (i < 0) i = Math.min(s.i, this.sheets.length - 1);
    const sh = this.sheets[i];
    if (s.cver !== this.cver) this.hf.setSheetContent(this.sid(i), s.content); // só formatação mudou: não regrava os valores
    Object.assign(sh, { styles: s.styles, rich: s.rich || new Map(), cols: s.cols, rows: s.rows, hiddenRows: s.hiddenRows, hiddenCols: s.hiddenCols, merges: s.merges, freeze: s.freeze, cf: s.cf, filter: s.filter, charts: s.charts, tab: s.tab });
    return i;
  }

  // ---------- arquivo: modelo simples (fórmulas em inglês, como no .xlsx) ----------
  toModel() {
    return {
      active: this.active,
      defaults: this.defaults,
      sheets: this.sheets.map((sh, i) => {
        const content = this.hf.getSheetSerialized(this.sid(i));
        const cells = {};
        content.forEach((row, r) => row.forEach((v, c) => { if (v !== null && v !== undefined && v !== '') (cells[addr(r, c)] ||= {}).v = v; }));
        for (const [k, s] of sh.styles) { const [r, c] = k.split(',').map(Number); (cells[addr(r, c)] ||= {}).s = s; }
        for (const [k, rt] of sh.rich) { const [r, c] = k.split(',').map(Number); if (cells[addr(r, c)]?.v !== undefined) cells[addr(r, c)].rt = rt; }
        // valores calculados (para o Excel mostrar sem recalcular)
        for (const a of Object.keys(cells)) {
          const v = cells[a].v;
          if (typeof v === 'string' && v.startsWith('=')) {
            const m = /^([A-Z]+)(\d+)$/.exec(a);
            const val = this.hf.getCellValue({ sheet: this.sid(i), row: +m[2] - 1, col: colIdx(m[1]) });
            cells[a].result = val && typeof val === 'object' ? { error: val.value } : val;
          }
        }
        return {
          name: sh.name, cells, defW: sh.defW, defH: sh.defH,
          cols: Object.fromEntries(sh.cols), rows: Object.fromEntries(sh.rows),
          hiddenRows: [...sh.hiddenRows], hiddenCols: [...sh.hiddenCols],
          merges: sh.merges, freeze: sh.freeze, cf: sh.cf, filter: sh.filter, charts: sh.charts, tab: sh.tab, gridlines: sh.gridlines,
        };
      }),
    };
  }
  fromModel(m) {
    for (let i = this.sheets.length - 1; i >= 0; i--) this.hf.removeSheet(this.sid(i));
    this.sheets = [];
    this.defaults = { font: 'Aptos Narrow', size: 11, ...(m.defaults || {}) };
    for (const s of m.sheets) {
      this.hf.addSheet(s.name);
      const sh = newSheet(s.name);
      sh.cols = new Map(Object.entries(s.cols || {}).map(([k, v]) => [+k, v]));
      sh.rows = new Map(Object.entries(s.rows || {}).map(([k, v]) => [+k, v]));
      sh.hiddenRows = new Set(s.hiddenRows || []);
      sh.hiddenCols = new Set(s.hiddenCols || []);
      if (s.defW) sh.defW = s.defW;
      if (s.defH) sh.defH = s.defH;
      Object.assign(sh, { merges: s.merges || [], freeze: s.freeze || { r: 0, c: 0 }, cf: s.cf || [], filter: s.filter || null, charts: s.charts || [], tab: s.tab || null, gridlines: s.gridlines !== false });
      this.sheets.push(sh);
    }
    // conteúdo depois de todas as planilhas existirem (fórmulas entre planilhas)
    this.hf.batch(() => {
      m.sheets.forEach((s, i) => {
        const sid = this.sid(i);
        for (const [a, cell] of Object.entries(s.cells || {})) {
          const mm = /^([A-Z]+)(\d+)$/.exec(a);
          if (!mm) continue;
          const r = +mm[2] - 1;
          const c = colIdx(mm[1]);
          if (cell.s) this.sheets[i].styles.set(key(r, c), cell.s);
          if (cell.rt) this.sheets[i].rich.set(key(r, c), cell.rt);
          if (cell.input !== undefined) {
            // CSV: interpreta como se tivesse sido digitado (1.234,56 / datas / R$)
            const p = parseInput(cell.input);
            this.hf.setCellContents({ sheet: sid, row: r, col: c }, [[p.value]]);
            if (p.format) this.sheets[i].styles.set(key(r, c), { fmt: p.format });
            continue;
          }
          if (cell.v !== undefined && cell.v !== null) {
            let v = cell.v;
            if (typeof v === 'string' && !v.startsWith('=') && !v.startsWith("'") && (/^[+-]?\d/.test(v.trim()) || /^(true|false)$/i.test(v.trim()))) v = `'${v}`;
            this.hf.setCellContents({ sheet: sid, row: r, col: c }, [[v]]);
          }
        }
      });
    });
    this.active = Math.min(m.active || 0, this.sheets.length - 1);
  }
}
const colIdx = (s) => { let c = 0; for (const ch of s) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
export { key, colName };
