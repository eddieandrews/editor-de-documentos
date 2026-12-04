// Converte o JSON do editor (TipTap/ProseMirror) em um .docx (OOXML) que o Word abre sem reparo.
const JSZip = require('jszip');
const P = require('./parts');
const { DEFAULT_PAGE, HIGHLIGHTS, cmToTw, hex } = require('./common');
const { latexToOmml, encodeMeta } = require('./formula');
const CIT = require('./citations');

const esc = (s) =>
  String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ptOf = (v) => {
  const m = v == null ? null : String(v).match(/([\d.]+)\s*(pt|px)?/);
  if (!m) return null;
  return m[2] === 'px' ? +m[1] * 0.75 : +m[1];
};
const fontOf = (f) => (f ? String(f).split(',')[0].replace(/["']/g, '').trim() : null);
const HL_BY_HEX = Object.fromEntries(Object.entries(HIGHLIGHTS).map(([k, v]) => [v, k]));

const PSTYLE = { title: 'Title', subtitle: 'Subtitle', quote: 'Quote', intenseQuote: 'IntenseQuote', noSpacing: 'NoSpacing' };

// ---------- imagens ----------
function imageSize(buf) {
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
    if (buf[0] === 0x47 && buf[1] === 0x49) return [buf.readUInt16LE(6), buf.readUInt16LE(8)];
    if (buf[0] === 0x42 && buf[1] === 0x4d) return [buf.readInt32LE(18), Math.abs(buf.readInt32LE(22))];
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
  } catch { /* cabeçalho truncado */ }
  return [300, 200];
}

class Ctx {
  constructor(page) {
    this.page = page;
    this.rels = [];
    this.media = [];
    this.footnotes = [];
    this.nums = [{ id: 1, ordered: false }];
    this.docPr = 1;
    this.commentDefs = Array.isArray(page.comments) ? page.comments : [];
    this.commentMap = new Map(); // id do editor -> id no .docx
    this.commentUsed = [];
    const w = page.orientation === 'landscape' ? page.height : page.width;
    this.contentTw = cmToTw(w) - cmToTw(page.margins.left) - cmToTw(page.margins.right);
  }
  rel(type, target, external) {
    const id = `rId${this.rels.length + 10}`;
    this.rels.push({ id, type, target, external });
    return id;
  }
  commentId(id) {
    if (id == null) return null;
    if (this.commentMap.has(id)) return this.commentMap.get(id);
    const def = this.commentDefs.find((c) => String(c.id) === String(id));
    if (!def) return null;
    const n = this.commentUsed.length;
    this.commentMap.set(id, n);
    this.commentUsed.push(def);
    return n;
  }
  orderedNum(start) {
    const id = this.nums.length + 1;
    this.nums.push({ id, ordered: true, start });
    return id;
  }
}

// ---------- texto ----------
function rPr(marks = [], extra = {}) {
  const m = {};
  for (const mk of marks) m[mk.type] = mk.attrs || {};
  const ts = m.textStyle || {};
  let x = '';
  if (m.link) x += '<w:rStyle w:val="Hyperlink"/>';
  const font = fontOf(ts.fontFamily) || (m.code ? 'Consolas' : null);
  if (font) x += `<w:rFonts w:ascii="${esc(font)}" w:hAnsi="${esc(font)}" w:eastAsia="${esc(font)}" w:cs="${esc(font)}"/>`;
  if (m.bold || extra.bold) x += '<w:b/><w:bCs/>';
  if (m.italic) x += '<w:i/><w:iCs/>';
  if (m.strike) x += '<w:strike/>';
  const col = hex(ts.color);
  if (col) x += `<w:color w:val="${col}"/>`;
  const pt = ptOf(ts.fontSize);
  if (pt) x += `<w:sz w:val="${Math.round(pt * 2)}"/><w:szCs w:val="${Math.round(pt * 2)}"/>`;
  const hl = m.highlight && (hex(m.highlight.color) || 'FFFF00');
  if (hl && HL_BY_HEX[hl]) x += `<w:highlight w:val="${HL_BY_HEX[hl]}"/>`;
  if (m.underline) x += '<w:u w:val="single"/>';
  if (hl && !HL_BY_HEX[hl]) x += `<w:shd w:val="clear" w:color="auto" w:fill="${hl}"/>`;
  if (m.subscript) x += '<w:vertAlign w:val="subscript"/>';
  else if (m.superscript) x += '<w:vertAlign w:val="superscript"/>';
  return x ? `<w:rPr>${x}</w:rPr>` : '';
}

function textRun(text, marks, extra) {
  const parts = String(text).split(/(\t|\n)/);
  const body = parts
    .map((p) => (p === '\t' ? '<w:tab/>' : p === '\n' ? '<w:br/>' : p ? `<w:t xml:space="preserve">${esc(p)}</w:t>` : ''))
    .join('');
  return `<w:r>${rPr(marks, extra)}${body}</w:r>`;
}

function imageRun(node, ctx, marks) {
  const m = String(node.attrs.src || '').match(/^data:image\/(png|jpe?g|gif|bmp);base64,(.+)$/i);
  if (!m) return '';
  const ext = m[1].toLowerCase().replace('jpeg', 'jpg');
  const buf = Buffer.from(m[2], 'base64');
  const name = `image${ctx.media.length + 1}.${ext}`;
  ctx.media.push({ name, buf, ext });
  const rid = ctx.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', `media/${name}`);
  const [nw, nh] = imageSize(buf);
  let w = node.attrs.width || nw;
  let h = (w * nh) / nw;
  const maxPx = ctx.contentTw / 15; // twips -> px (96 dpi)
  if (w > maxPx) { h = (h * maxPx) / w; w = maxPx; }
  const cx = Math.round(w * 9525);
  const cy = Math.round(h * 9525);
  const id = ctx.docPr++;
  const alt = esc(node.attrs.alt || '');
  return `<w:r>${rPr(marks)}<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="Imagem ${id}" descr="${alt}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

// Fórmula: equação nativa do Word (OMML) dentro de um controle de conteúdo que guarda a fonte LaTeX;
// se a conversão falhar, vira imagem PNG com o LaTeX no texto alternativo.
function formulaXml(attrs, ctx, display) {
  const meta = encodeMeta({ ...attrs, display });
  try {
    const omml = latexToOmml(attrs.latex, { display, color: attrs.color, size: attrs.size });
    return `<w:sdt><w:sdtPr><w:alias w:val="Fórmula LaTeX"/><w:tag w:val="${esc(meta)}"/></w:sdtPr><w:sdtContent>${omml}</w:sdtContent></w:sdt>`;
  } catch {
    if (attrs.png) return imageRun({ attrs: { src: attrs.png, width: attrs.w || null, alt: meta } }, ctx, []);
    return textRun(attrs.latex, []);
  }
}

// campo complexo do Word: begin / instrução / separate / resultado / end
const fieldXml = (code, result) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${esc(code)} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const htmlRuns = (html, marks = [], extra) => CIT.htmlToRuns(html).map((r) => textRun(r.text, [...marks, ...CIT.marksOf(r)], extra)).join('');
// Citação: campo ADDIN CSL_CITATION (compatível com Mendeley/Zotero), com o texto formatado como resultado.
function citationXml(attrs, marks, extra) {
  const json = CIT.citationJson(attrs || {});
  return fieldXml('ADDIN CSL_CITATION ' + JSON.stringify(json), htmlRuns(attrs.html || '', marks, extra) || textRun('[?]', marks, extra));
}
// Bibliografia: bloco com o campo ADDIN Mendeley Bibliography CSL_BIBLIOGRAPHY; o Editor guarda estilo e entradas na etiqueta.
function bibliographyXml(node) {
  const a = node.attrs || {};
  const entries = Array.isArray(a.entries) ? a.entries : [];
  const tag = 'bib:' + JSON.stringify({ s: a.style || '', t: a.title == null ? 'Referências' : a.title, h: a.hanging ? 1 : 0, e: entries });
  const hang = a.hanging ? '<w:ind w:left="720" w:hanging="720"/>' : '';
  const begin = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ADDIN Mendeley Bibliography CSL_BIBLIOGRAPHY </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>';
  const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
  let body = '';
  const title = a.title == null ? 'Referências' : a.title;
  if (title) body += `<w:p><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/></w:pPr>${textRun(title, [{ type: 'bold' }, { type: 'textStyle', attrs: { fontSize: '16pt' } }])}</w:p>`;
  const list = entries.length ? entries : [''];
  list.forEach((html, i) => {
    body += `<w:p><w:pPr><w:spacing w:after="120"/>${hang}</w:pPr>${i === 0 ? begin : ''}${htmlRuns(html)}${i === list.length - 1 ? end : ''}</w:p>`;
  });
  return `<w:sdt><w:sdtPr><w:alias w:val="Bibliografia"/><w:tag w:val="${esc(tag)}"/></w:sdtPr><w:sdtContent>${body}</w:sdtContent></w:sdt>`;
}

function inlines(nodes = [], ctx, extra = {}) {
  let out = '';
  let open = null;
  const closeComment = () => {
    if (open == null) return;
    out += `<w:commentRangeEnd w:id="${open}"/><w:r><w:commentReference w:id="${open}"/></w:r>`;
    open = null;
  };
  for (const n of nodes) {
    const marks = n.marks || [];
    const cm = marks.find((m) => m.type === 'comment');
    const cid = cm ? ctx.commentId(cm.attrs && cm.attrs.id) : null;
    if (cid !== open) {
      closeComment();
      if (cid != null) { out += `<w:commentRangeStart w:id="${cid}"/>`; open = cid; }
    }
    let run = '';
    if (n.type === 'text') run = textRun(n.text, marks, extra);
    else if (n.type === 'hardBreak') run = '<w:r><w:br/></w:r>';
    else if (n.type === 'image') run = imageRun(n, ctx, marks);
    else if (n.type === 'formula') run = formulaXml(n.attrs || {}, ctx, false);
    else if (n.type === 'footnote') { ctx.footnotes.push(String((n.attrs && n.attrs.text) || '')); run = `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${ctx.footnotes.length}"/></w:r>`; }
    else if (n.type === 'citation') run = citationXml(n.attrs || {}, marks, extra);
    const link = marks.find((m) => m.type === 'link');
    if (link && link.attrs && link.attrs.href && run) {
      const rid = ctx.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink', link.attrs.href, true);
      run = `<w:hyperlink r:id="${rid}" w:history="1">${run}</w:hyperlink>`;
    }
    out += run;
  }
  closeComment();
  return out;
}

// ---------- parágrafos ----------
function pPr(a = {}, o = {}) {
  let x = '';
  const style = o.style || PSTYLE[a.pstyle];
  if (style) x += `<w:pStyle w:val="${style}"/>`;
  if (o.numId) x += `<w:numPr><w:ilvl w:val="${o.ilvl || 0}"/><w:numId w:val="${o.numId}"/></w:numPr>`;
  if (o.border) x += '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>';
  const shd = hex(a.shading);
  if (shd) x += `<w:shd w:val="clear" w:color="auto" w:fill="${shd}"/>`;
  const sp = [];
  if (a.spaceBefore != null) sp.push(`w:before="${Math.round(a.spaceBefore * 20)}"`);
  if (a.spaceAfter != null) sp.push(`w:after="${Math.round(a.spaceAfter * 20)}"`);
  if (a.lineHeight) sp.push(`w:line="${Math.round(parseFloat(a.lineHeight) * 240)}" w:lineRule="auto"`);
  if (sp.length) x += `<w:spacing ${sp.join(' ')}/>`;
  const left = o.indentTw != null ? o.indentTw : a.indentLeft ? cmToTw(a.indentLeft) : null;
  if (left != null || a.indentRight) {
    x += `<w:ind${left != null ? ` w:left="${left}"` : ''}${a.indentRight ? ` w:right="${cmToTw(a.indentRight)}"` : ''}/>`;
  }
  const jc = { left: 'left', center: 'center', right: 'right', justify: 'both' }[a.textAlign];
  if (jc && jc !== 'left') x += `<w:jc w:val="${jc}"/>`;
  return x ? `<w:pPr>${x}</w:pPr>` : '';
}

const para = (node, ctx, o = {}) => `<w:p>${pPr(node.attrs, o)}${o.prefix || ''}${inlines(node.content, ctx, o)}</w:p>`;

function list(node, ctx, level, o) {
  const ordered = node.type === 'orderedList';
  const task = node.type === 'taskList';
  const numId = task ? null : ordered ? ctx.orderedNum(node.attrs && node.attrs.start) : 1;
  let out = '';
  for (const item of node.content || []) {
    let first = true;
    for (const child of item.content || []) {
      if (['bulletList', 'orderedList', 'taskList'].includes(child.type)) {
        out += list(child, ctx, level + 1, o);
      } else if (child.type === 'paragraph' || child.type === 'heading') {
        const prefix = task && first ? textRun(item.attrs && item.attrs.checked ? '☑ ' : '☐ ', [{ type: 'textStyle', attrs: { fontFamily: 'Segoe UI Symbol' } }]) : '';
        const opts = { ...o, style: 'ListParagraph', prefix };
        if (first && numId) Object.assign(opts, { numId, ilvl: level });
        else opts.indentTw = 720 * (level + 1);
        out += para(child, ctx, opts);
      } else {
        out += blocks([child], ctx, o);
      }
      first = false;
    }
  }
  return out;
}

function table(node, ctx) {
  const rows = node.content || [];
  // número de colunas da grade
  let cols = 0;
  for (const c of (rows[0] && rows[0].content) || []) cols += (c.attrs && c.attrs.colspan) || 1;
  const widths = Array(cols).fill(null);
  let ci = 0;
  for (const c of (rows[0] && rows[0].content) || []) {
    const cw = (c.attrs && c.attrs.colwidth) || [];
    for (let k = 0; k < ((c.attrs && c.attrs.colspan) || 1); k++) widths[ci + k] = cw[k] ? cw[k] * 15 : null;
    ci += (c.attrs && c.attrs.colspan) || 1;
  }
  const known = widths.filter(Boolean).reduce((s, v) => s + v, 0);
  const missing = widths.filter((v) => !v).length;
  const each = missing ? Math.max(400, Math.round((ctx.contentTw - known) / missing)) : 0;
  const grid = widths.map((v) => v || each);
  const total = grid.reduce((s, v) => s + v, 0);

  // ocupação por mesclagem vertical: col -> linhas restantes
  const pending = Array(cols).fill(0);
  const pendingSpan = Array(cols).fill(1);
  let out = `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${total}" w:type="dxa"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${grid.map((g) => `<w:gridCol w:w="${g}"/>`).join('')}</w:tblGrid>`;
  for (const row of rows) {
    const header = (row.content || []).every((c) => c.type === 'tableHeader');
    out += `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`;
    const cells = [...(row.content || [])];
    let col = 0;
    const cont = (c) => {
      const span = pendingSpan[c];
      const w = grid.slice(c, c + span).reduce((s, v) => s + v, 0);
      pending[c]--;
      return [`<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}<w:vMerge/></w:tcPr><w:p/></w:tc>`, span];
    };
    while (col < cols) {
      if (pending[col] > 0) { const [x, s] = cont(col); out += x; col += s; continue; }
      const cell = cells.shift();
      if (!cell) break;
      const a = cell.attrs || {};
      const span = a.colspan || 1;
      const rs = a.rowspan || 1;
      const w = grid.slice(col, col + span).reduce((s, v) => s + v, 0);
      if (rs > 1) { pending[col] = rs - 1; pendingSpan[col] = span; }
      let inner = blocks(cell.content || [], ctx, { bold: cell.type === 'tableHeader' });
      if (!inner.endsWith('</w:p>')) inner += '<w:p/>';
      const shd = hex(a.background);
      out += `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${rs > 1 ? '<w:vMerge w:val="restart"/>' : ''}${shd ? `<w:shd w:val="clear" w:color="auto" w:fill="${shd}"/>` : ''}</w:tcPr>${inner}</w:tc>`;
      col += span;
    }
    out += '</w:tr>';
  }
  return out + '</w:tbl>';
}

// Sumário: título + uma linha por entrada (texto, tabulação com pontilhado, página); as entradas
// também ficam no w:tag para o Editor recriar o bloco atualizável.
function tocXml(node, ctx) {
  const entries = (node.attrs && node.attrs.entries) || [];
  const tag = 'toc:' + JSON.stringify(entries.map((e) => ({ t: e.text, l: e.level, p: e.page })));
  const title = textRun('Sumário', [{ type: 'bold' }, { type: 'textStyle', attrs: { fontSize: '16pt' } }]);
  let body = `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr>${title}</w:p>`;
  for (const e of entries) {
    body += `<w:p><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${ctx.contentTw}"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="${Math.max(0, (e.level || 1) - 1) * 220}"/></w:pPr>${textRun(e.text || '', [])}<w:r><w:tab/></w:r>${textRun(String(e.page || ''), [])}</w:p>`;
  }
  return `<w:sdt><w:sdtPr><w:alias w:val="Sumário"/><w:tag w:val="${esc(tag)}"/></w:sdtPr><w:sdtContent>${body}</w:sdtContent></w:sdt>`;
}

function blocks(nodes = [], ctx, o = {}) {
  let out = '';
  for (const n of nodes) {
    switch (n.type) {
      case 'paragraph': out += para(n, ctx, o); break;
      case 'heading': out += para(n, ctx, { ...o, style: `Heading${Math.min(6, n.attrs.level || 1)}` }); break;
      case 'bulletList': case 'orderedList': case 'taskList': out += list(n, ctx, 0, o); break;
      case 'blockquote': out += blocks(n.content, ctx, { ...o, style: 'Quote' }); break;
      case 'codeBlock': {
        const text = (n.content || []).map((t) => t.text || '').join('');
        out += text.split('\n').map((l) => `<w:p><w:pPr><w:pStyle w:val="Codigo"/></w:pPr>${l ? textRun(l, []) : ''}</w:p>`).join('');
        break;
      }
      case 'horizontalRule': out += `<w:p>${pPr({}, { border: true })}</w:p>`; break;
      case 'pageBreak': out += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'; break;
      case 'table': out += table(n, ctx); break;
      case 'formulaBlock': out += `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${formulaXml(n.attrs || {}, ctx, true)}</w:p>`; break;
      case 'toc': out += tocXml(n, ctx); break;
      case 'bibliography': out += bibliographyXml(n); break;
      default: if (n.content) out += blocks(n.content, ctx, o);
    }
  }
  return out;
}

function hdrFtr(tag, text, pageNumbers) {
  const lines = String(text || '').split('\n');
  const style = tag === 'hdr' ? 'Header' : 'Footer';
  let body = text ? lines.map((l) => `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr>${l ? textRun(l, []) : ''}</w:p>`).join('') : '';
  if (pageNumbers) body += `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr=" PAGE   \\* MERGEFORMAT "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:${tag} ${P.W_NS}>${body || '<w:p/>'}</w:${tag}>`;
}

async function exportDocx(doc, pageIn = {}, title = '') {
  const page = { ...DEFAULT_PAGE, ...pageIn, margins: { ...DEFAULT_PAGE.margins, ...(pageIn.margins || {}) } };
  const ctx = new Ctx(page);
  const body = blocks((doc && doc.content) || [], ctx);

  const hasHeader = !!page.header;
  const hasFooter = !!page.footer || !!page.pageNumbers;
  const hdrId = hasHeader ? ctx.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/header', 'header1.xml') : null;
  const ftrId = hasFooter ? ctx.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer', 'footer1.xml') : null;
  const land = page.orientation === 'landscape';
  const [w, h] = land ? [page.height, page.width] : [page.width, page.height];
  const m = page.margins;
  const sect = `<w:sectPr>${hdrId ? `<w:headerReference w:type="default" r:id="${hdrId}"/>` : ''}${ftrId ? `<w:footerReference w:type="default" r:id="${ftrId}"/>` : ''}<w:pgSz w:w="${cmToTw(w)}" w:h="${cmToTw(h)}"${land ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${cmToTw(m.top)}" w:right="${cmToTw(m.right)}" w:bottom="${cmToTw(m.bottom)}" w:left="${cmToTw(m.left)}" w:header="${cmToTw(page.headerDist)}" w:footer="${cmToTw(page.footerDist)}" w:gutter="0"/><w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${P.W_NS} xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}${sect}</w:body></w:document>`;

  const hasFootnotes = ctx.footnotes.length > 0;
  if (hasFootnotes) ctx.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes', 'footnotes.xml');
  const hasComments = ctx.commentUsed.length > 0;
  if (hasComments) ctx.rel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments', 'comments.xml');
  const rels = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>',
    ...ctx.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`),
  ];

  const zip = new JSZip();
  zip.file('[Content_Types].xml', P.contentTypes([...new Set(ctx.media.map((x) => x.ext))], hasHeader, hasFooter, hasComments, hasFootnotes));
  zip.file('_rels/.rels', P.ROOT_RELS);
  zip.file('docProps/core.xml', P.core(esc(title)));
  zip.file('docProps/app.xml', P.APP);
  zip.file('word/document.xml', documentXml);
  zip.file('word/styles.xml', P.STYLES);
  zip.file('word/numbering.xml', P.numbering(ctx.nums));
  zip.file('word/settings.xml', P.SETTINGS);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`);
  if (hasHeader) zip.file('word/header1.xml', hdrFtr('hdr', page.header, false));
  if (hasFooter) zip.file('word/footer1.xml', hdrFtr('ftr', page.footer, page.pageNumbers));
  if (hasComments) zip.file('word/comments.xml', P.comments(ctx.commentUsed, esc));
  if (hasFootnotes) zip.file('word/footnotes.xml', P.footnotes(ctx.footnotes, esc));
  for (const md of ctx.media) zip.file(`word/media/${md.name}`, md.buf);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = { exportDocx, imageSize };
