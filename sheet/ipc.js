// Modo Planilhas no processo principal: abrir/salvar .xlsx (ExcelJS) e .csv.
// O modelo vem da janela: { sheets: [{ name, cells: { A1: { v, s, result } }, cols, rows, merges, freeze, ... }], names, page }.
const { app, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const { DOMParser } = require('@xmldom/xmldom');
const { readDrawings, placeItems, injectDrawings } = require('./drawings');
const pxAt = (px, size) => { let i = 0; let acc = 0; for (; i < 20000; i++) { const w = size(i); if (acc + w > px) return i + (w ? (px - acc) / w : 0); acc += w; } return i; };
const ATPX = {
  col: (s, px) => pxAt(px, (c) => (s.hiddenCols?.includes(c) ? 0 : s.cols?.[c] ?? s.defW ?? 72)),
  row: (s, px) => pxAt(px, (r) => (s.hiddenRows?.includes(r) ? 0 : s.rows?.[r] ?? s.defH ?? 20)),
};

const XLSX = [{ name: 'Pasta de Trabalho do Excel', extensions: ['xlsx', 'xlsm'] }, { name: 'CSV (separado por vírgulas ou ponto e vírgula)', extensions: ['csv', 'txt'] }];
const META = '_editor_meta'; // planilha oculta com o que o .xlsx não guarda (gráficos, regras completas)

// cores do tema do Office 2023 (para cores "de tema" vindas do Excel)
const OFFICE_THEME = ['FFFFFF', '000000', 'E8E8E8', '0E2841', '156082', 'E97132', '196B24', '0F9ED5', 'A02B93', '4EA72E'];
let THEME = OFFICE_THEME;
function readColor(c) {
  if (!c) return undefined;
  if (c.argb) return `#${c.argb.slice(-6).toLowerCase()}`;
  if (c.theme !== undefined) {
    let hex = THEME[c.theme] || '000000';
    if (c.tint) {
      const t = c.tint;
      hex = [0, 2, 4].map((i) => { let v = parseInt(hex.slice(i, i + 2), 16); v = t < 0 ? v * (1 + t) : v + (255 - v) * t; return Math.round(v).toString(16).padStart(2, '0'); }).join('');
    }
    return `#${hex.toLowerCase()}`;
  }
  return undefined;
}
const argb = (hex) => ({ argb: `FF${String(hex).replace('#', '').toUpperCase()}` });
const toSerial = (d) => (d.getTime() - Date.UTC(1899, 11, 30)) / 86400000;
const colLetters = (c) => { let s = ''; c++; while (c > 0) { const r = (c - 1) % 26; s = String.fromCharCode(65 + r) + s; c = Math.floor((c - 1) / 26); } return s; };
const splitAddr = (a) => { const m = /^([A-Z]+)(\d+)$/.exec(a); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return { r: +m[2] - 1, c: c - 1 }; };

// referência de gráfico ('Planilha 1'!$A$2:$B$5) -> { sheet, range }
function parseSheetRef(f) {
  const m = /^(?:'((?:[^']|'')+)'|([^'!]+))!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(String(f || '').trim().replace(/^=/, ''));
  if (!m) return null;
  const sheet = (m[1] ? m[1].replace(/''/g, "'") : m[2]);
  return { sheet, range: m[5] ? `${m[3]}${m[4]}:${m[5]}${m[6]}` : `${m[3]}${m[4]}` };
}
// posições/tamanhos em px a partir das âncoras e vínculo dos gráficos importados com o intervalo de dados
function attachDrawings(sheets, drawn, meta) {
  sheets.forEach((s, idx) => {
    const items = placeItems(s, drawn[s.name] || [], `xl${idx}_`);
    const m = meta?.sheets?.[s.name];
    const fromMeta = m?.charts?.length ? m.charts : null;
    const keep = fromMeta ? [...items.filter((i) => i.kind === 'image'), ...fromMeta.filter((c) => c.kind !== 'image')] : items;
    for (const def of keep) {
      if (def.kind !== 'chart' || def.range !== undefined) continue;
      const refs = def.series.flatMap((x) => [x.nameRef, x.cat?.f, x.val?.f]).filter(Boolean).map(parseSheetRef);
      def.range = '';
      if (!refs.length || refs.some((r) => !r)) continue;
      const names = new Set(refs.map((r) => r.sheet.toLowerCase()));
      const di = sheets.findIndex((x) => x.name.toLowerCase() === [...names][0]);
      if (names.size !== 1 || di < 0) continue;
      let r1 = 1e9; let c1 = 1e9; let r2 = -1; let c2 = -1;
      for (const r of refs) for (const a of r.range.split(':')) { const q = splitAddr(a); r1 = Math.min(r1, q.r); c1 = Math.min(c1, q.c); r2 = Math.max(r2, q.r); c2 = Math.max(c2, q.c); }
      def.range = `${colLetters(c1)}${r1 + 1}:${colLetters(c2)}${r2 + 1}`;
      def.seriesRange = def.range;
      if (di !== idx) def.sheet = di;
    }
    s.charts = keep;
  });
}

// ---------- ler ----------
let DEF = { font: 'Aptos Narrow', size: 11 };
function readStyle(cell) {
  const st = {};
  const f = cell.font || {};
  if (f.name && f.name !== DEF.font) st.font = f.name;
  if (f.size && f.size !== DEF.size) st.size = f.size;
  if (f.bold) st.b = true;
  if (f.italic) st.i = true;
  if (f.underline) st.u = true;
  if (f.strike) st.s = true;
  const fc = readColor(f.color);
  if (fc && fc !== '#000000') st.color = fc;
  const fill = cell.fill;
  if (fill && fill.type === 'pattern' && fill.pattern === 'solid') { const c = readColor(fill.fgColor); if (c) st.fill = c; }
  const a = cell.alignment || {};
  if (['left', 'center', 'right'].includes(a.horizontal)) st.h = a.horizontal;
  if (a.vertical === 'top') st.v = 'top';
  if (a.vertical === 'middle') st.v = 'center';
  if (a.wrapText) st.wrap = true;
  if (a.indent) st.indent = a.indent;
  if (cell.numFmt && cell.numFmt !== 'General') st.fmt = cell.numFmt;
  const b = cell.border || {};
  const side = (s) => (b[s] && b[s].style ? { s: b[s].style, c: readColor(b[s].color) || '#000000' } : null);
  const border = {};
  for (const [k, s] of [['t', 'top'], ['b', 'bottom'], ['l', 'left'], ['r', 'right']]) { const x = side(s); if (x) border[k] = x; }
  if (Object.keys(border).length) st.border = border;
  return Object.keys(st).length ? st : null;
}
function readValue(cell) {
  const v = cell.value;
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return toSerial(v);
  if (typeof v === 'object') {
    if (v.formula || v.sharedFormula) { const f = cell.formula || v.formula; return f ? `=${f}` : (v.result instanceof Date ? toSerial(v.result) : v.result ?? null); }
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.text !== undefined && v.hyperlink) return typeof v.text === 'object' && v.text.richText ? v.text.richText.map((t) => t.text).join('') : v.text;
    if (v.error) return v.error;
    return null;
  }
  return v;
}
// partes do arquivo que o ExcelJS não interpreta: tema, fonte padrão, estilos de tabela (dxf)
async function readExtras(buf) {
  const out = { theme: OFFICE_THEME, def: { font: 'Calibri', size: 11 }, dxfs: [], tableStyles: {}, tables: {} };
  try {
    const z = await JSZip.loadAsync(buf);
    const parse = async (p) => { const f = z.file(p); return f ? new DOMParser().parseFromString(await f.async('string'), 'text/xml') : null; };
    const kids = (el, name) => (el ? Array.from(el.childNodes).filter((n) => n.nodeType === 1 && n.localName === name) : []);
    const first = (el, name) => (el ? el.getElementsByTagNameNS('*', name)[0] : null);
    const th = await parse('xl/theme/theme1.xml');
    if (th) {
      const cs = first(th, 'clrScheme');
      const hex = (name) => { const e = first(cs, name); if (!e) return null; const c = Array.from(e.childNodes).find((n) => n.nodeType === 1); return c ? (c.getAttribute('val') || c.getAttribute('lastClr')) : null; };
      // índices do tema no Excel: 0 = lt1, 1 = dk1, 2 = lt2, 3 = dk2, 4..9 = accent1..6
      const list = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map(hex);
      if (list.every(Boolean)) out.theme = list.map((x) => x.toUpperCase());
    }
    const st = await parse('xl/styles.xml');
    if (st) {
      const f0 = kids(first(st, 'fonts'), 'font')[0];
      if (f0) {
        const sz = first(f0, 'sz'); const nm = first(f0, 'name');
        out.def = { font: nm ? nm.getAttribute('val') : 'Calibri', size: sz ? +sz.getAttribute('val') : 11 };
      }
      const colorOf = (el) => { if (!el) return undefined; const rgb = el.getAttribute('rgb'); if (rgb) return `#${rgb.slice(-6).toLowerCase()}`; const t = el.getAttribute('theme'); if (t !== null && t !== '') return readColor({ theme: +t, tint: +(el.getAttribute('tint') || 0) }); return undefined; };
      out.dxfs = kids(first(st, 'dxfs'), 'dxf').map((d) => {
        const r = {};
        const font = first(d, 'font');
        if (font) { const c = colorOf(first(font, 'color')); if (c) r.color = c; if (first(font, 'b')) r.b = true; if (first(font, 'i')) r.i = true; }
        const pf = first(d, 'patternFill');
        if (pf && pf.getAttribute('patternType') !== 'none') { const c = colorOf(first(pf, 'bgColor')) || colorOf(first(pf, 'fgColor')); if (c) r.fill = c; }
        const border = first(d, 'border');
        if (border) for (const [k, s] of [['t', 'top'], ['b', 'bottom'], ['l', 'left'], ['r', 'right'], ['h', 'horizontal'], ['v', 'vertical']]) { const e = kids(border, s)[0]; if (e && e.getAttribute('style')) (r.border ||= {})[k] = { s: e.getAttribute('style'), c: colorOf(first(e, 'color')) || '#000000' }; }
        return r;
      });
      for (const ts of kids(first(st, 'tableStyles'), 'tableStyle')) {
        const els = {};
        for (const e of kids(ts, 'tableStyleElement')) els[e.getAttribute('type')] = out.dxfs[+e.getAttribute('dxfId')] || {};
        out.tableStyles[ts.getAttribute('name')] = els;
      }
    }
    for (const p of Object.keys(z.files).filter((f) => /^xl\/tables\/[^/]+\.xml$/.test(f))) {
      const t = await parse(p);
      const el = t && t.documentElement;
      if (el) out.tables[el.getAttribute('displayName') || el.getAttribute('name')] = { header: el.getAttribute('headerRowCount') !== '0', totals: +(el.getAttribute('totalsRowCount') || 0) };
    }
  } catch { /* arquivo diferente do esperado: segue com o básico */ }
  return out;
}
// estilos de tabela prontos do Excel (aproximados pela cor de destaque do tema)
function builtinTableStyle(name) {
  const m = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(name || '');
  if (!m) return null;
  const n = +m[2];
  const idx = (n - 1) % 7; // 0 = preto/cinza, 1..6 = destaques
  const base = idx === 0 ? '404040' : THEME[3 + idx];
  const tint = (hex, t) => readColor({ argb: `FF${hex}` }) && `#${[0, 2, 4].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(v + (255 - v) * t).toString(16).padStart(2, '0'); }).join('')}`;
  const c = `#${base.toLowerCase()}`;
  if (m[1] === 'Light') return { headerRow: { b: true, border: { b: { s: 'thin', c } } }, firstRowStripe: { fill: tint(base, 0.8) }, wholeTable: { border: { t: { s: 'thin', c }, b: { s: 'thin', c } } } };
  if (m[1] === 'Dark') return { headerRow: { fill: '#000000', color: '#ffffff', b: true }, firstRowStripe: { fill: tint(base, 0.2), color: '#ffffff' }, secondRowStripe: { fill: c, color: '#ffffff' } };
  return { headerRow: { fill: c, color: '#ffffff', b: true }, firstRowStripe: { fill: tint(base, 0.8) }, wholeTable: { border: { h: { s: 'thin', c: tint(base, 0.6) } } } };
}
// texto claro em fundo escuro (o Google Planilhas e o Excel mostram assim nos cabeçalhos de tabela)
const isDark = (hex) => { if (!hex) return false; const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return (v[0] * 299 + v[1] * 587 + v[2] * 114) / 1000 < 120; };
function applyTable(s, ref, styleName, opts, extras) {
  const els = extras.tableStyles[styleName] || builtinTableStyle(styleName);
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref || '');
  if (!m) return;
  const a = splitAddr(`${m[1]}${m[2]}`); const b = splitAddr(`${m[3]}${m[4]}`);
  if (!s.filter) s.filter = { range: ref, cols: {} };
  if (!els) return;
  const header = opts.header !== false;
  for (let r = a.r; r <= b.r; r++) {
    for (let c = a.c; c <= b.c; c++) {
      const key = `${colLetters(c)}${r + 1}`;
      const cell = (s.cells[key] ||= {});
      const own = cell.s || {};
      let t = { ...(els.wholeTable || {}) };
      const border = { ...(els.wholeTable?.border || {}) };
      // bordas da tabela inteira: externas em volta, h/v por dentro
      const tb = {};
      if (border.t && r === a.r) tb.t = border.t;
      if (border.b && r === b.r) tb.b = border.b;
      if (border.l && c === a.c) tb.l = border.l;
      if (border.r && c === b.c) tb.r = border.r;
      if (border.h && r < b.r) tb.b = tb.b || border.h;
      if (border.v && c < b.c) tb.r = tb.r || border.v;
      delete t.border;
      const isHeader = header && r === a.r;
      const isTotal = opts.totals && r === b.r;
      const band = r - a.r - (header ? 1 : 0);
      if (isHeader) t = { ...t, ...els.headerRow };
      else if (isTotal) t = { ...t, ...(els.totalRow || { b: true }) };
      else if (opts.showRowStripes !== false && band >= 0) t = { ...t, ...(band % 2 === 0 ? els.firstRowStripe : els.secondRowStripe) };
      if (opts.showFirstColumn && c === a.c && !isHeader && els.firstColumn) t = { ...t, ...els.firstColumn };
      if (opts.showLastColumn && c === b.c && !isHeader && els.lastColumn) t = { ...t, ...els.lastColumn };
      const tBorder = { ...tb, ...(t.border || {}) };
      delete t.border;
      // o estilo próprio da célula vence o da tabela
      const next = { ...t, ...own };
      if (!own.fill && t.fill) next.fill = t.fill;
      if (isHeader && next.fill && isDark(next.fill) && (!own.color || own.color === '#000000')) next.color = '#ffffff';
      if (Object.keys(tBorder).length) next.border = { ...tBorder, ...(own.border || {}) };
      if (!next.fill) delete next.fill;
      cell.s = next;
    }
  }
}

// lê o .xlsx; se o ExcelJS não conseguir (arquivos do Google Planilhas, LibreOffice, sistemas que geram
// planilhas), cai para um leitor simples que traz valores, fórmulas, mesclagens e larguras
async function readXlsx(buf) {
  const sig = buf.slice(0, 4).toString('hex');
  if (sig === 'd0cf11e0') {
    // contêiner OLE: .xlsx com senha de abertura ou .xls antigo renomeado
    const raw = buf.toString('latin1');
    if (/E\0n\0c\0r\0y\0p\0t\0i\0o\0n\0I\0n\0f\0o/.test(raw)) throw new Error('Esta planilha está protegida por senha para abrir. Remova a senha no Excel ou no Google Planilhas e tente de novo.');
    throw new Error('Este arquivo está no formato antigo do Excel (.xls), apesar da extensão. Abra-o no Excel ou no Google Planilhas e salve como .xlsx.');
  }
  if (sig !== '504b0304') {
    if (/^\s*</.test(buf.slice(0, 200).toString('utf8'))) throw new Error('Este arquivo não é um .xlsx de verdade (parece uma página HTML ou XML). Se veio de um sistema ou do navegador, baixe de novo escolhendo o formato Microsoft Excel (.xlsx).');
    throw new Error('Este arquivo não é um .xlsx válido (pode estar incompleto ou corrompido). Se estiver no Google Drive, espere a sincronização terminar ou baixe-o de novo.');
  }
  try {
    return await readXlsxFull(buf);
  } catch (e) {
    console.error('ExcelJS falhou, usando leitor simples:', e);
    const r = await readXlsxBasic(buf);
    r.warnings.unshift('Esta planilha foi aberta em modo simplificado: valores, fórmulas e mesclagens foram mantidos, mas parte da formatação pode não aparecer.');
    return r;
  }
}

async function readXlsxBasic(buf) {
  const z = await JSZip.loadAsync(buf);
  const files = Object.keys(z.files);
  const find = (p) => z.file(p) || z.file(files.find((f) => f.toLowerCase() === p.toLowerCase()) || '');
  const parse = async (p) => { const f = find(p); return f ? new DOMParser().parseFromString(await f.async('string'), 'text/xml') : null; };
  const all = (el, name) => (el ? Array.from(el.getElementsByTagNameNS('*', name)) : []);
  const kids = (el, name) => (el ? Array.from(el.childNodes).filter((n) => n.nodeType === 1 && n.localName === name) : []);
  const text = (el) => (el ? all(el, 't').map((t) => t.textContent).join('') : '');
  const attrR = (el, n) => el.getAttribute(n) || el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', n.split(':').pop()) || el.getAttribute(`r:${n.split(':').pop()}`);
  const shared = all(await parse('xl/sharedStrings.xml'), 'si').map((si) => kids(si, 't').length ? kids(si, 't').map((t) => t.textContent).join('') : text(si));
  const extras = await readExtras(buf);
  THEME = extras.theme; DEF = extras.def;
  const wbx = await parse('xl/workbook.xml');
  if (!wbx) throw new Error('Este arquivo não é uma planilha do Excel (.xlsx).');
  const rels = {};
  for (const r of all(await parse('xl/_rels/workbook.xml.rels'), 'Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target');
  const target = (t) => { if (!t) return null; if (t.startsWith('/')) return t.slice(1); return `xl/${t}`.replace(/[^/]+\/\.\.\//g, ''); };

  // estilos básicos (formato de número, fonte, preenchimento, alinhamento) para o leitor simples
  const BUILTIN_FMT = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 14: 'dd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'hh:mm', 21: 'hh:mm:ss', 22: 'dd/mm/yyyy hh:mm', 49: '@' };
  const stx = await parse('xl/styles.xml');
  const customFmt = {};
  for (const n of all(stx, 'numFmt')) customFmt[n.getAttribute('numFmtId')] = n.getAttribute('formatCode');
  const rgb = (el) => { const a = el && el.getAttribute('rgb'); if (a) return `#${a.slice(-6).toLowerCase()}`; const th = el && el.getAttribute('theme'); return th !== null && th !== undefined && th !== '' ? readColor({ theme: +th, tint: +(el.getAttribute('tint') || 0) }) : undefined; };
  const fontsEl = all(stx, 'fonts')[0]; const fillsEl = all(stx, 'fills')[0]; const xfsEl = all(stx, 'cellXfs')[0];
  const fonts = kids(fontsEl, 'font').map((f) => ({ b: kids(f, 'b').length > 0 && kids(f, 'b')[0].getAttribute('val') !== '0', i: kids(f, 'i').length > 0, u: kids(f, 'u').length > 0, s: kids(f, 'strike').length > 0, color: rgb(kids(f, 'color')[0]), size: +(kids(f, 'sz')[0]?.getAttribute('val') || 0), name: kids(f, 'name')[0]?.getAttribute('val') }));
  const fills = kids(fillsEl, 'fill').map((f) => { const p = kids(f, 'patternFill')[0]; return p && p.getAttribute('patternType') === 'solid' ? rgb(kids(p, 'fgColor')[0]) : undefined; });
  const xfStyles = kids(xfsEl, 'xf').map((xf) => {
    const st = {};
    const fid = xf.getAttribute('numFmtId'); const code = customFmt[fid] || BUILTIN_FMT[fid];
    if (code && code !== 'General') st.fmt = code;
    const f = fonts[+xf.getAttribute('fontId')];
    if (f) { if (f.b) st.b = true; if (f.i) st.i = true; if (f.u) st.u = true; if (f.s) st.s = true; if (f.color && f.color !== '#000000') st.color = f.color; if (f.size && f.size !== DEF.size) st.size = f.size; if (f.name && f.name !== DEF.font) st.font = f.name; }
    const fill = fills[+xf.getAttribute('fillId')]; if (fill) st.fill = fill;
    const al = kids(xf, 'alignment')[0];
    if (al) { if (['left', 'center', 'right'].includes(al.getAttribute('horizontal'))) st.h = al.getAttribute('horizontal'); if (/^(1|true)$/.test(al.getAttribute('wrapText') || '')) st.wrap = true; }
    return Object.keys(st).length ? st : null;
  });

  const sheets = [];
  let i = 0;
  for (const se of all(wbx, 'sheet')) {
    i++;
    const name = se.getAttribute('name') || `Planilha${i}`;
    if (name === META || se.getAttribute('state') === 'veryHidden') continue;
    const p = target(rels[attrR(se, 'r:id')]) || `xl/worksheets/sheet${i}.xml`;
    const doc = await parse(p);
    if (!doc) continue;
    const s = { name, cells: {}, cols: {}, rows: {}, hiddenRows: [], hiddenCols: [], merges: [], freeze: { r: 0, c: 0 }, cf: [], filter: null, charts: [], tab: null, gridlines: true };
    const fmt = all(doc, 'sheetFormatPr')[0];
    const defRowPt = +(fmt?.getAttribute('defaultRowHeight') || 15); const defColCh = +(fmt?.getAttribute('defaultColWidth') || 8.43);
    s.defH = Math.round(defRowPt / 0.75); s.defW = Math.round(defColCh * 7 + 5);
    for (const col of all(doc, 'col')) {
      const a = +col.getAttribute('min') - 1; const b = Math.min(+col.getAttribute('max') - 1, a + 300); const w = +col.getAttribute('width');
      for (let c = a; c <= b; c++) { if (w && Math.abs(w - defColCh) > 0.2) s.cols[c] = Math.round(w * 7 + 5); if (/^(1|true)$/.test(col.getAttribute('hidden') || '')) s.hiddenCols.push(c); }
    }
    let rn = 0;
    for (const row of all(doc, 'row')) {
      rn = +(row.getAttribute('r') || rn + 1);
      const ht = +row.getAttribute('ht'); if (ht && Math.abs(ht - defRowPt) > 0.3) s.rows[rn - 1] = Math.round(ht / 0.75);
      if (/^(1|true)$/.test(row.getAttribute('hidden') || '')) s.hiddenRows.push(rn - 1);
      let cn = 0;
      for (const c of kids(row, 'c')) {
        let ref = c.getAttribute('r');
        if (ref) cn = splitAddr(ref.replace(/\$/g, '')).c; else ref = `${colLetters(cn)}${rn}`;
        cn++;
        const t = c.getAttribute('t'); const fEl = kids(c, 'f')[0]; const vEl = kids(c, 'v')[0];
        let v = null;
        if (fEl && fEl.textContent) v = `=${fEl.textContent}`;
        else if (t === 's') v = shared[+(vEl?.textContent)] ?? null;
        else if (t === 'inlineStr') v = text(kids(c, 'is')[0]);
        else if (t === 'str' || t === 'e') v = vEl ? vEl.textContent : null;
        else if (t === 'b') v = vEl ? vEl.textContent === '1' : null;
        else if (vEl && vEl.textContent !== '') v = isNaN(+vEl.textContent) ? vEl.textContent : +vEl.textContent;
        const xs = xfStyles[+(c.getAttribute('s') || 0)];
        if (v !== null && v !== '') s.cells[ref] = xs ? { v, s: { ...xs } } : { v };
        else if (xs && (xs.fill || xs.b)) s.cells[ref] = { s: { ...xs } };
      }
    }
    s.merges = all(doc, 'mergeCell').map((m) => m.getAttribute('ref')).filter(Boolean);
    const pane = all(doc, 'pane')[0];
    if (pane && /frozen/.test(pane.getAttribute('state') || '')) s.freeze = { r: +(pane.getAttribute('ySplit') || 0), c: +(pane.getAttribute('xSplit') || 0) };
    for (const h of all(doc, 'hyperlink')) {
      const loc = h.getAttribute('location'); const ref = (h.getAttribute('ref') || '').split(':')[0];
      if (loc && ref) { const c = (s.cells[ref] ||= {}); c.s = { ...(c.s || {}), link: `#${loc}`, color: '#0563c1', u: true }; }
    }
    sheets.push(s);
  }
  if (!sheets.length) throw new Error('O arquivo não tem planilhas.');
  const dr = await readDrawings(buf, extras.theme).catch(() => ({ out: {}, warnings: [] }));
  attachDrawings(sheets, dr.out, null);
  return { model: { sheets, active: 0, names: [], defaults: { font: DEF.font, size: DEF.size } }, warnings: dr.warnings };
}

async function readXlsxFull(buf) {
  const extras = await readExtras(buf);
  THEME = extras.theme;
  DEF = extras.def;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const warnings = [];
  let meta = null;
  const metaWs = wb.getWorksheet(META);
  if (metaWs) { try { let t = ''; metaWs.getColumn(1).eachCell((c) => { t += String(c.value || ''); }); meta = JSON.parse(t); } catch { meta = null; } }
  const sheets = [];
  wb.eachSheet((ws) => {
    if (ws.name === META) return;
    const s = { name: ws.name, cells: {}, cols: {}, rows: {}, hiddenRows: [], hiddenCols: [], merges: [], freeze: { r: 0, c: 0 }, cf: [], filter: null, charts: [], tab: null, gridlines: true };
    const arrays = []; // fórmulas de matriz: { master, ref }
    const defRowPt = ws.properties?.defaultRowHeight || 15;
    const defColCh = ws.properties?.defaultColWidth || 8.43;
    s.defH = Math.round(defRowPt / 0.75);
    s.defW = Math.round(defColCh * 7 + 5);
    ws.eachRow({ includeEmpty: true }, (row, rn) => {
      if (row.height && Math.abs(row.height - defRowPt) > 0.3) s.rows[rn - 1] = Math.round(row.height / 0.75);
      if (row.hidden) s.hiddenRows.push(rn - 1);
      row.eachCell({ includeEmpty: true }, (cell) => {
        if (cell.type === ExcelJS.ValueType.Merge) { const st = readStyle(cell); if (st) (s.cells[cell.address] ||= {}).s = st; return; }
        const v = readValue(cell);
        if (cell.value && cell.value.shareType === 'array' && cell.value.ref && /:/.test(cell.value.ref)) arrays.push({ master: cell.address, ref: cell.value.ref });
        const st = readStyle(cell);
        if (cell.value && cell.value.hyperlink && st) st.link = cell.value.hyperlink;
        else if (cell.value && cell.value.hyperlink) { (s.cells[cell.address] ||= {}).s = { link: cell.value.hyperlink, color: '#0563c1', u: true }; }
        if (v !== null && v !== undefined && v !== '') (s.cells[cell.address] ||= {}).v = v;
        const rich = cell.value && (cell.value.richText || (cell.value.text && cell.value.text.richText));
        if (rich && rich.some((x) => x.font && (x.font.color || x.font.bold || x.font.italic || x.font.underline))) {
          (s.cells[cell.address] ||= {}).rt = rich.map((x) => { const f = x.font || {}; const run = { t: x.text }; const c = readColor(f.color); if (c && c !== '#000000') run.color = c; if (f.bold) run.b = true; if (f.italic) run.i = true; if (f.underline) run.u = true; if (f.strike) run.s = true; if (f.size && f.size !== DEF.size) run.size = f.size; if (f.name && f.name !== DEF.font) run.font = f.name; return run; });
        }
        const note = cell.note && (typeof cell.note === 'string' ? cell.note : (cell.note.texts || []).map((x) => x.text).join(''));
        if (note) { const ss = (s.cells[cell.address] ||= {}); ss.s = { ...(ss.s || {}), ...(st || {}), note: String(note).split(String.fromCharCode(13)).join('') }; }
        else if (st) (s.cells[cell.address] ||= {}).s = { ...(s.cells[cell.address]?.s || {}), ...st };
      });
    });
    (ws.columns || []).forEach((col, i) => {
      if (col.width && Math.abs(col.width - defColCh) > 0.2) s.cols[i] = Math.round(col.width * 7 + 5);
      if (col.hidden) s.hiddenCols.push(i);
    });
    // a área onde a fórmula de matriz derrama vem com os valores já calculados pelo Google/Excel:
    // fica só a fórmula na primeira célula, para o resultado derramar (senão dá #DESPEJAR!)
    for (const a of arrays) {
      const m = /^([A-Z]+\d+):([A-Z]+\d+)$/.exec(a.ref);
      if (!m) continue;
      const p = splitAddr(m[1]); const q = splitAddr(m[2]);
      if ((q.r - p.r + 1) * (q.c - p.c + 1) > 200000) continue;
      for (let r = p.r; r <= q.r; r++) for (let c = p.c; c <= q.c; c++) {
        const k = `${colLetters(c)}${r + 1}`;
        if (k === a.master || !s.cells[k]) continue;
        delete s.cells[k].v; delete s.cells[k].rt;
        if (!s.cells[k].s) delete s.cells[k];
      }
    }
    s.merges = (ws.model.merges || []).slice();
    const view = (ws.views || [])[0];
    if (view) {
      if (view.state === 'frozen') s.freeze = { r: view.ySplit || 0, c: view.xSplit || 0 };
      if (view.showGridLines === false) s.gridlines = false;
    }
    if (ws.properties?.tabColor) s.tab = readColor(ws.properties.tabColor);
    if (ws.autoFilter) s.filter = { range: typeof ws.autoFilter === 'string' ? ws.autoFilter : `${ws.autoFilter.from}:${ws.autoFilter.to}`, cols: {} };
    // formatação condicional nativa (os tipos mais comuns)
    for (const cf of ws.conditionalFormattings || []) {
      for (const rule of cf.rules || []) {
        const style = { fill: readColor(rule.style?.fill?.bgColor || rule.style?.fill?.fgColor), color: readColor(rule.style?.font?.color), b: rule.style?.font?.bold || undefined };
        const num = (x) => (x === undefined ? undefined : isNaN(+x) ? String(x).replace(/^"|"$/g, '') : +x);
        if (rule.type === 'cellIs') {
          const t = { greaterThan: 'gt', lessThan: 'lt', between: 'between', equal: 'eq' }[rule.operator];
          if (t) s.cf.push({ range: cf.ref, type: t, a: num(rule.formulae?.[0]), b: num(rule.formulae?.[1]), style });
        } else if (rule.type === 'containsText') s.cf.push({ range: cf.ref, type: 'text', a: rule.text, style });
        else if (rule.type === 'colorScale') s.cf.push({ range: cf.ref, type: rule.color?.length === 3 ? 'scale3' : 'scale2', colors: (rule.color || []).map(readColor) });
        else if (rule.type === 'dataBar') s.cf.push({ range: cf.ref, type: 'bar', colors: [readColor(rule.color) || '#638ec6'] });
        else if (rule.type === 'top10') s.cf.push({ range: cf.ref, type: rule.bottom ? 'bottom' : 'top', n: rule.rank || 10, style });
        else if (rule.type === 'aboveAverage') s.cf.push({ range: cf.ref, type: rule.aboveAverage === false ? 'below' : 'above', style });
      }
    }
    // validação de dados (listas)
    const lists = new Map();
    const rangeLists = [];
    s._rangeLists = rangeLists;
    for (const [a, dv] of Object.entries(ws.dataValidations?.model || {})) {
      if (dv.type !== 'list' || !dv.formulae?.[0]) continue;
      if (!/^"/.test(dv.formulae[0])) { rangeLists.push([a, dv.formulae[0]]); continue; }
      const list = dv.formulae[0].replace(/^"|"$/g, '').split(',');
      for (const ref of a.split(' ')) lists.set(ref, list);
    }
    if (lists.size) s.validation = [...lists].map(([range, list]) => ({ range, list }));
    for (const t of Object.values(ws.tables || {})) {
      const tm = t.table || t;
      const info = extras.tables[tm.displayName || tm.name] || {};
      applyTable(s, tm.tableRef || tm.ref, tm.style?.theme, { header: info.header !== false, totals: info.totals, showRowStripes: tm.style?.showRowStripes !== false, showFirstColumn: tm.style?.showFirstColumn, showLastColumn: tm.style?.showLastColumn }, extras);
    }
    sheets.push(s);
  });
  if (!sheets.length) throw new Error('O arquivo não tem planilhas.');
  // completa com o que só o editor guarda
  if (meta) {
    for (const s of sheets) {
      const m = meta.sheets?.[s.name];
      if (!m) continue;
      if (m.cf) s.cf = m.cf;
      if (m.filter) s.filter = m.filter;
      if (m.validation) s.validation = m.validation;
    }
  }
  const names = [];
  try {
    for (const d of wb.definedNames.model || []) {
      if (!d.name || d.name.startsWith('_xlnm') || !d.ranges?.[0]) continue;
      names.push({ name: d.name, ref: d.ranges[0] });
    }
  } catch { /* sem nomes */ }
  const dr = await readDrawings(buf, extras.theme).catch(() => { warnings.push('Não foi possível ler as imagens e os gráficos desta planilha.'); return { out: {}, warnings: [] }; });
  warnings.push(...dr.warnings);
  attachDrawings(sheets, dr.out, meta);
  // listas de validação que apontam para um intervalo: traz os valores das células
  for (const s of sheets) {
    for (const [a, f] of s._rangeLists || []) {
      const ref = parseSheetRef(/!/.test(f) ? f : `'${s.name.replace(/'/g, "''")}'!${f}`) || parseSheetRef(`${s.name}!${f.replace(/\$/g, '')}`);
      const src = ref && sheets.find((x) => x.name === ref.sheet);
      const [q1, q2 = q1] = ref ? ref.range.split(':') : [];
      if (!src) continue;
      const p = splitAddr(q1); const q = splitAddr(q2); const list = [];
      for (let r = p.r; r <= q.r && list.length < 500; r++) for (let c = p.c; c <= q.c; c++) { const v = src.cells[`${colLetters(c)}${r + 1}`]?.v; if (v !== undefined && v !== null && v !== '') list.push(String(v)); }
      if (list.length) (s.validation ||= []).push(...a.split(' ').map((range) => ({ range, list })));
    }
    delete s._rangeLists;
  }
  return { model: { sheets, active: 0, names, page: meta?.page, defaults: { font: DEF.font, size: DEF.size } }, warnings };
}

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0];
  const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length && first.includes(';') ? ';' : first.includes('\t') ? '\t' : ',';
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return { rows, sep };
}
function readCsv(text, name) {
  const { rows, sep } = parseCsv(text);
  const cells = {};
  rows.forEach((row, r) => row.forEach((v, c) => { if (v !== '') cells[`${colLetters(c)}${r + 1}`] = { input: v }; }));
  return { model: { sheets: [{ name: name.slice(0, 31) || 'Planilha1', cells }], active: 0, csvInput: true, sep }, warnings: [] };
}

// ---------- gravar ----------
function writeStyle(cell, st, def = { font: 'Aptos Narrow', size: 11 }) {
  if (!st) st = {};
  const font = {};
  if (st.font) font.name = st.font;
  if (st.size) font.size = st.size;
  if (st.b) font.bold = true;
  if (st.i) font.italic = true;
  if (st.u) font.underline = true;
  if (st.s) font.strike = true;
  if (st.color) font.color = argb(st.color);
  cell.font = { name: def.font, size: def.size, ...font };
  if (st.note) cell.note = String(st.note);
  if (st.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: argb(st.fill) };
  const al = {};
  if (st.h) al.horizontal = st.h;
  if (st.v) al.vertical = st.v === 'center' ? 'middle' : st.v;
  if (st.wrap) al.wrapText = true;
  if (st.indent) al.indent = st.indent;
  if (Object.keys(al).length) cell.alignment = al;
  if (st.fmt) cell.numFmt = st.fmt;
  if (st.border) {
    const b = {};
    for (const [k, s] of [['t', 'top'], ['b', 'bottom'], ['l', 'left'], ['r', 'right']]) if (st.border[k]) b[s] = { style: st.border[k].s, color: argb(st.border[k].c || '#000000') };
    cell.border = b;
  }
}
async function writeXlsx(model) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Editor de Documentos';
  wb.created = new Date();
  const meta = { sheets: {}, page: model.page };
  for (const s of model.sheets) {
    const ws = wb.addWorksheet(s.name, { properties: s.tab ? { tabColor: argb(s.tab) } : {} });
    ws.properties.defaultRowHeight = s.defH ? s.defH * 0.75 : 15;
    if (s.defW) ws.properties.defaultColWidth = Math.max(1, (s.defW - 5) / 7);
    for (const [a, cell] of Object.entries(s.cells || {})) {
      const c = ws.getCell(a);
      const v = cell.v;
      if (typeof v === 'string' && v.startsWith('=')) {
        const res = cell.result;
        c.value = { formula: v.slice(1), result: res && typeof res === 'object' ? { error: res.error } : res ?? undefined };
      } else if (typeof v === 'string' && v.startsWith("'")) c.value = v.slice(1);
      else if (v !== undefined && v !== null) c.value = v;
      if (cell.s?.link && c.value !== null && c.value !== undefined && typeof c.value !== 'object') c.value = { text: String(c.value), hyperlink: cell.s.link };
      if (cell.rt && typeof c.value === 'string') c.value = { richText: cell.rt.map((r) => ({ text: r.t, font: { name: r.font || model.defaults?.font || 'Aptos Narrow', size: r.size || model.defaults?.size || 11, ...(r.b ? { bold: true } : {}), ...(r.i ? { italic: true } : {}), ...(r.u ? { underline: true } : {}), ...(r.s ? { strike: true } : {}), ...(r.color ? { color: argb(r.color) } : {}) } })) };
      writeStyle(c, cell.s, model.defaults);
    }
    for (const [i, px] of Object.entries(s.cols || {})) ws.getColumn(+i + 1).width = Math.max(0, (px - 5) / 7);
    for (const i of s.hiddenCols || []) ws.getColumn(+i + 1).hidden = true;
    for (const [i, px] of Object.entries(s.rows || {})) ws.getRow(+i + 1).height = px * 0.75;
    for (const i of s.hiddenRows || []) if (!(s.filter?.hidden || []).includes(i)) ws.getRow(+i + 1).hidden = true;
    for (const m of s.merges || []) { try { ws.mergeCells(m); } catch { /* sobreposta */ } }
    const view = {};
    if (s.freeze && (s.freeze.r || s.freeze.c)) Object.assign(view, { state: 'frozen', xSplit: s.freeze.c, ySplit: s.freeze.r, topLeftCell: `${colLetters(s.freeze.c)}${s.freeze.r + 1}` });
    if (s.gridlines === false) view.showGridLines = false;
    if (Object.keys(view).length) ws.views = [view];
    if (s.filter?.range) ws.autoFilter = s.filter.range;
    // formatação condicional nativa (o Excel mostra), e a lista completa vai também na planilha oculta
    for (const rule of s.cf || []) {
      const style = { fill: rule.style?.fill ? { type: 'pattern', pattern: 'solid', bgColor: argb(rule.style.fill) } : undefined, font: rule.style?.color || rule.style?.b ? { color: rule.style.color ? argb(rule.style.color) : undefined, bold: rule.style.b } : undefined };
      const f = (x) => (typeof x === 'number' ? String(x) : `"${String(x).replace(/"/g, '""')}"`);
      let r = null;
      if (rule.type === 'gt' || rule.type === 'lt' || rule.type === 'eq') r = { type: 'cellIs', operator: { gt: 'greaterThan', lt: 'lessThan', eq: 'equal' }[rule.type], formulae: [f(rule.a)], style };
      else if (rule.type === 'between') r = { type: 'cellIs', operator: 'between', formulae: [f(rule.a), f(rule.b)], style };
      else if (rule.type === 'text') r = { type: 'containsText', operator: 'containsText', text: String(rule.a), style };
      else if (rule.type === 'top' || rule.type === 'bottom') r = { type: 'top10', rank: rule.n || 10, bottom: rule.type === 'bottom', style };
      else if (rule.type === 'above' || rule.type === 'below') r = { type: 'aboveAverage', aboveAverage: rule.type === 'above', style };
      else if (rule.type === 'scale2' || rule.type === 'scale3') r = { type: 'colorScale', cfvo: rule.type === 'scale3' ? [{ type: 'min' }, { type: 'percentile', value: 50 }, { type: 'max' }] : [{ type: 'min' }, { type: 'max' }], color: (rule.colors || []).map(argb) };
      else if (rule.type === 'bar') r = { type: 'dataBar', cfvo: [{ type: 'min' }, { type: 'max' }], color: argb(rule.colors?.[0] || '#638ec6') };
      if (r) { try { ws.addConditionalFormatting({ ref: rule.range, rules: [{ priority: 1, ...r }] }); } catch { /* regra não suportada */ } }
    }
    for (const v of s.validation || []) {
      const m = /^([A-Z]+\d+)(?::([A-Z]+\d+))?$/.exec(v.range);
      if (!m) continue;
      const a = splitAddr(m[1]); const b = splitAddr(m[2] || m[1]);
      if ((b.r - a.r + 1) * (b.c - a.c + 1) > 5000) continue;
      for (let r = a.r; r <= b.r; r++) for (let c = a.c; c <= b.c; c++) ws.getCell(r + 1, c + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${v.list.join(',')}"`] };
    }
    // imagens vão como imagens de verdade no .xlsx (o Excel mostra); gráficos e formas ficam na planilha oculta
    const colW = (c) => (s.hiddenCols?.includes(c) ? 0 : s.cols?.[c] ?? s.defW ?? 72);
    const rowH = (r) => (s.hiddenRows?.includes(r) ? 0 : s.rows?.[r] ?? s.defH ?? 20);
    const at = (px, size) => { let i = 0; let acc = 0; for (; i < 20000; i++) { const w = size(i); if (acc + w > px) return i + (w ? (px - acc) / w : 0); acc += w; } return i; };
    for (const im of (s.charts || []).filter((c) => c.kind === 'image' && /^data:image\/(png|jpeg|gif);base64,/.test(c.png || ''))) {
      const ext = /image\/(png|jpeg|gif)/.exec(im.png)[1];
      const id = wb.addImage({ base64: im.png.replace(/^data:[^,]*,/, ''), extension: ext });
      ws.addImage(id, { tl: { col: at(im.x, colW), row: at(im.y, rowH) }, ext: { width: im.w, height: im.h } });
    }
    meta.sheets[s.name] = { cf: s.cf, charts: (s.charts || []).filter((c) => c.kind !== 'image' || !/^data:image\/(png|jpeg|gif);base64,/.test(c.png || '')), filter: s.filter, validation: s.validation };
  }
  for (const n of model.names || []) { try { wb.definedNames.add(n.ref.replace(/^=/, ''), n.name); } catch { /* nome inválido */ } }
  // planilha oculta com os extras do editor (gráficos etc.), em pedaços de até 30 mil caracteres
  const json = JSON.stringify(meta);
  if (json.length > 40) {
    const m = wb.addWorksheet(META, { state: 'veryHidden' });
    for (let i = 0; i * 30000 < json.length; i++) m.getCell(i + 1, 1).value = json.slice(i * 30000, (i + 1) * 30000);
  }
  let out = Buffer.from(await wb.xlsx.writeBuffer());
  // a fonte padrão da pasta (primeira fonte de styles.xml) acompanha a do editor, para células sem fonte própria
  const d = model.defaults;
  const finish = async (b) => { try { return await injectDrawings(b, model, ATPX); } catch (e) { console.error('gráficos não gravados:', e); return b; } };
  if (!d || !d.font) return finish(out);
  try {
    const z = await JSZip.loadAsync(out);
    let st = await z.file('xl/styles.xml').async('string');
    const esc = String(d.font).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    st = st.replace(/(<fonts[^>]*>\s*<font>)([\s\S]*?)(<\/font>)/, (m, o, body, c) => o + body.replace(/<name val="[^"]*"\/>/, `<name val="${esc}"/>`).replace(/<sz val="[^"]*"\/>/, `<sz val="${d.size || 11}"/>`) + c);
    z.file('xl/styles.xml', st);
    return await finish(await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  } catch { return finish(out); }
}

module.exports = function register(ipcMain, getWin, state) {
  const handle = (ch, fn) => ipcMain.handle(ch, async (_e, arg) => {
    try { return { ok: true, value: await fn(arg || {}) }; } catch (e) { return { ok: false, error: friendly(e) }; }
  });
  const friendly = (e) => (e.code === 'EBUSY' || e.code === 'EPERM' ? 'O arquivo está aberto em outro programa (feche-o no Excel e tente de novo).' : e.message || String(e));
  async function openPath(p) {
    const buf = fs.readFileSync(p);
    const ext = path.extname(p).toLowerCase();
    const name = path.basename(p, ext);
    const r = ext === '.csv' || ext === '.txt' ? readCsv(buf.toString('utf8'), name) : await readXlsx(buf);
    state.sheetPath = ext === '.csv' || ext === '.txt' ? null : p; // CSV abre como pasta nova (salvar pede .xlsx)
    return { ...r, name, path: state.sheetPath };
  }
  handle('sheet:open', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title: 'Abrir', filters: [{ name: 'Planilhas', extensions: ['xlsx', 'xlsm', 'csv', 'txt'] }, ...XLSX], properties: ['openFile'] });
    if (canceled || !filePaths[0]) return null;
    return openPath(filePaths[0]);
  });
  handle('sheet:open-path', ({ path: p }) => openPath(p));
  handle('sheet:pick-csv', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title: 'Importar Texto/CSV', filters: [{ name: 'Texto/CSV', extensions: ['csv', 'txt', 'tsv'] }], properties: ['openFile'] });
    if (canceled || !filePaths[0]) return null;
    return { text: fs.readFileSync(filePaths[0], 'utf8').replace(/^﻿/, '') };
  });
  handle('sheet:save', async ({ model, saveAs, path: cur, suggested, format, csv, dir }) => {
    let target = format === 'csv' ? null : cur;
    if (process.env.SMOKE_SAVE_SHEET) target = format === 'csv' ? process.env.SMOKE_SAVE_SHEET.replace(/\.xlsx$/, '.csv') : process.env.SMOKE_SAVE_SHEET;
    else if (!target || saveAs) {
      const { canceled, filePath } = await dialog.showSaveDialog(getWin(), {
        title: 'Salvar Como',
        defaultPath: path.join(dir || (cur ? path.dirname(cur) : app.getPath('documents')), suggested || 'Pasta1.xlsx'),
        filters: format === 'csv' ? [XLSX[1]] : [XLSX[0]],
      });
      if (canceled || !filePath) return null;
      target = filePath;
    }
    if (format === 'csv') { fs.writeFileSync(target, `﻿${csv}`, 'utf8'); return { path: target, format: 'csv' }; }
    fs.writeFileSync(target, Buffer.from(await writeXlsx(model)));
    state.sheetPath = target;
    return { path: target, name: path.basename(target, path.extname(target)), format: 'xlsx' };
  });
};
module.exports.readXlsx = readXlsx;
module.exports.writeXlsx = writeXlsx;
