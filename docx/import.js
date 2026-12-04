// Lê um .docx e devolve { doc (JSON do editor), page (configuração de página) }.
const JSZip = require('jszip');
const { DOMParser } = require('@xmldom/xmldom');
const { PAGE_SIZES, DEFAULT_PAGE, HIGHLIGHTS, twToCm } = require('./common');
const { decodeMeta } = require('./formula');
const CIT = require('./citations');

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';

const kids = (el, name) => {
  const out = [];
  if (!el) return out;
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && (!name || n.localName === name)) out.push(n);
  return out;
};
const kid = (el, name) => kids(el, name)[0] || null;
const attr = (el, name) => (el ? el.getAttributeNS(W, name) || el.getAttribute(`w:${name}`) || null : null);
const on = (el) => !!el && !['0', 'false', 'off', 'none'].includes(String(attr(el, 'val')));
const parse = (xml) => new DOMParser({ onError: () => {} }).parseFromString(xml, 'text/xml');
const deep = (el, name) => (el ? Array.from(el.getElementsByTagNameNS(W, name)) : []);

async function loadRels(zip, path) {
  const f = zip.file(path);
  const map = {};
  if (!f) return map;
  const doc = parse(await f.async('string'));
  for (const r of Array.from(doc.getElementsByTagName('Relationship'))) {
    map[r.getAttribute('Id')] = { target: r.getAttribute('Target'), external: r.getAttribute('TargetMode') === 'External' };
  }
  return map;
}

async function importDocx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const docXml = zip.file('word/document.xml');
  if (!docXml) throw new Error('Arquivo .docx inválido (sem word/document.xml).');
  const rels = await loadRels(zip, 'word/_rels/document.xml.rels');
  let foreignMath = 0; // equações do Word (OMML) que não vieram do Editor: importadas como texto simples
  const sdtTag = (el) => attr(kid(kid(el, 'sdtPr'), 'tag'), 'val');
  const formulaNode = (m, png) => ({ type: 'formula', attrs: { latex: m.latex, display: !!m.display, color: m.color, size: m.size, png: png || null, w: null } });
  // comentários (word/comments.xml): id -> { id, author, date, text }
  const commentDefs = {};
  const commentsF = zip.file('word/comments.xml');
  if (commentsF) {
    const cx = parse(await commentsF.async('string'));
    for (const c of deep(cx.documentElement, 'comment')) {
      const id = attr(c, 'id');
      const text = deep(c, 'p').map((p) => deep(p, 't').map((t) => t.textContent).join('')).join('\n');
      commentDefs[id] = { id: String(id), author: attr(c, 'author') || 'Autor', date: attr(c, 'date') || '', text };
    }
  }
  // notas de rodapé (word/footnotes.xml): id -> texto
  const footnoteDefs = {};
  const fnF = zip.file('word/footnotes.xml');
  if (fnF) {
    const fx = parse(await fnF.async('string'));
    for (const f of deep(fx.documentElement, 'footnote')) {
      const ty = attr(f, 'type');
      if (ty && ty !== 'normal') continue;
      footnoteDefs[attr(f, 'id')] = deep(f, 'p').map((p) => deep(p, 't').map((t) => t.textContent).join('')).join('\n').trim();
    }
  }
  const activeComments = new Set();
  let droppedImages = 0; // imagens em formatos que o editor não mostra (EMF, WMF, TIFF...)

  // ---------- tema (fontes) ----------
  const theme = { major: 'Aptos Display', minor: 'Aptos' };
  const themeF = zip.file('word/theme/theme1.xml');
  if (themeF) {
    const t = parse(await themeF.async('string'));
    const major = t.getElementsByTagName('a:majorFont')[0];
    const minor = t.getElementsByTagName('a:minorFont')[0];
    const latin = (el) => el && el.getElementsByTagName('a:latin')[0] && el.getElementsByTagName('a:latin')[0].getAttribute('typeface');
    theme.major = latin(major) || theme.major;
    theme.minor = latin(minor) || theme.minor;
  }

  // ---------- estilos ----------
  const styles = {};
  const stylesF = zip.file('word/styles.xml');
  if (stylesF) {
    const s = parse(await stylesF.async('string'));
    for (const st of deep(s.documentElement, 'style')) {
      const id = attr(st, 'styleId');
      const name = (attr(kid(st, 'name'), 'val') || '').toLowerCase();
      const pPr = kid(st, 'pPr');
      styles[id] = {
        name,
        type: attr(st, 'type'),
        basedOn: attr(kid(st, 'basedOn'), 'val'),
        outline: pPr && kid(pPr, 'outlineLvl') ? +attr(kid(pPr, 'outlineLvl'), 'val') : null,
        numPr: pPr && kid(pPr, 'numPr'),
      };
    }
  }
  const styleChain = (id) => {
    const out = [];
    for (let s = styles[id], i = 0; s && i < 10; s = styles[s.basedOn], i++) out.push(s);
    return out;
  };
  function classify(styleId) {
    for (const s of styleChain(styleId)) {
      let m = s.name.match(/^heading (\d)$/);
      if (m) return { heading: Math.min(6, +m[1]) };
      if (s.outline != null && s.outline < 6) return { heading: s.outline + 1 };
      if (s.name === 'title') return { pstyle: 'title' };
      if (s.name === 'subtitle') return { pstyle: 'subtitle' };
      if (s.name === 'quote') return { pstyle: 'quote' };
      if (s.name === 'intense quote') return { pstyle: 'intenseQuote' };
      if (s.name === 'no spacing') return { pstyle: 'noSpacing' };
      if (/html preformatted|código|codigo|^code$|source code/.test(s.name)) return { code: true };
    }
    return {};
  }

  // ---------- numeração ----------
  const numFmt = {}; // numId -> ilvl -> fmt
  const numStart = {};
  const numF = zip.file('word/numbering.xml');
  if (numF) {
    const n = parse(await numF.async('string'));
    const abs = {};
    for (const a of deep(n.documentElement, 'abstractNum')) {
      const lv = {};
      for (const l of kids(a, 'lvl')) lv[attr(l, 'ilvl')] = { fmt: attr(kid(l, 'numFmt'), 'val') || 'bullet', start: +(attr(kid(l, 'start'), 'val') || 1) };
      abs[attr(a, 'abstractNumId')] = lv;
    }
    for (const num of deep(n.documentElement, 'num')) {
      const id = attr(num, 'numId');
      numFmt[id] = abs[attr(kid(num, 'abstractNumId'), 'val')] || {};
      const ov = kids(num, 'lvlOverride').find((o) => attr(o, 'ilvl') === '0');
      if (ov && kid(ov, 'startOverride')) numStart[id] = +attr(kid(ov, 'startOverride'), 'val');
    }
  }

  // ---------- mídia ----------
  async function imageNode(blipId, extentEl) {
    const rel = rels[blipId];
    if (!rel || rel.external) return null;
    const path = rel.target.startsWith('/') ? rel.target.slice(1) : `word/${rel.target}`;
    const f = zip.file(path.replace(/\/\.\//g, '/'));
    if (!f) return null;
    const ext = path.split('.').pop().toLowerCase();
    const mime = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', gif: 'gif', bmp: 'bmp', webp: 'webp', svg: 'svg+xml' }[ext];
    if (!mime) { droppedImages++; return null; }
    const b64 = await f.async('base64');
    const attrs = { src: `data:image/${mime};base64,${b64}` };
    const cx = extentEl && +extentEl.getAttribute('cx');
    if (cx) attrs.width = Math.round(cx / 9525);
    return { type: 'image', attrs };
  }

  // ---------- runs ----------
  function marksOf(rPr) {
    const marks = [];
    if (!rPr) return marks;
    if (on(kid(rPr, 'b'))) marks.push({ type: 'bold' });
    if (on(kid(rPr, 'i'))) marks.push({ type: 'italic' });
    const u = kid(rPr, 'u');
    if (u && attr(u, 'val') !== 'none') marks.push({ type: 'underline' });
    if (on(kid(rPr, 'strike')) || on(kid(rPr, 'dstrike'))) marks.push({ type: 'strike' });
    const va = attr(kid(rPr, 'vertAlign'), 'val');
    if (va === 'superscript') marks.push({ type: 'superscript' });
    if (va === 'subscript') marks.push({ type: 'subscript' });
    const ts = {};
    const color = attr(kid(rPr, 'color'), 'val');
    if (color && color !== 'auto' && /^[0-9a-f]{6}$/i.test(color)) ts.color = `#${color.toUpperCase()}`;
    const sz = attr(kid(rPr, 'sz'), 'val');
    if (sz) ts.fontSize = `${+sz / 2}pt`;
    const rf = kid(rPr, 'rFonts');
    if (rf) {
      const t = attr(rf, 'asciiTheme');
      const f = attr(rf, 'ascii') || attr(rf, 'hAnsi') || (t ? (t.startsWith('major') ? theme.major : theme.minor) : null);
      if (f) ts.fontFamily = f;
    }
    if (Object.keys(ts).length) marks.push({ type: 'textStyle', attrs: { color: null, fontFamily: null, fontSize: null, ...ts } });
    const hl = attr(kid(rPr, 'highlight'), 'val');
    const shd = attr(kid(rPr, 'shd'), 'fill');
    if (hl && HIGHLIGHTS[hl]) marks.push({ type: 'highlight', attrs: { color: `#${HIGHLIGHTS[hl]}` } });
    else if (shd && /^[0-9a-f]{6}$/i.test(shd) && shd.toUpperCase() !== 'FFFFFF') marks.push({ type: 'highlight', attrs: { color: `#${shd.toUpperCase()}` } });
    return marks;
  }

  // Devolve uma lista de "peças": inline nodes ou { break: 'page' }
  async function runsOf(container, link, state) {
    const out = [];
    for (const el of kids(container)) {
      const ln = el.localName;
      if (ln === 'r') {
        // campos complexos: mostra apenas o resultado (entre separate e end)
        const fc = kid(el, 'fldChar');
        if (fc) {
          const t = attr(fc, 'fldCharType');
          if (t === 'begin') { state.field = 'code'; state.code = ''; }
          else if (t === 'separate') {
            state.field = 'result';
            const hf = /^\s*HYPERLINK\s+"([^"]+)"/i.exec(state.code);
            if (hf && !/\\l\s/i.test(state.code)) state.fieldLink = hf[1];
            const f = CIT.parseFieldCode(state.code);
            if (f && f.kind === 'citation') { out.push({ type: 'citation', attrs: CIT.citationAttrs(f.json) }); state.field = 'skip'; }
          } else if (t === 'end') { state.field = null; state.fieldLink = null; }
          continue;
        }
        if (state.field === 'code') { for (const c of kids(el, 'instrText')) state.code += c.textContent; continue; }
        if (state.field === 'skip') continue;
        let marks = marksOf(kid(el, 'rPr'));
        const lk = link || state.fieldLink;
        if (lk) marks = [...marks, { type: 'link', attrs: { href: lk, target: '_blank' } }];
        if (activeComments.size) marks = [...marks, { type: 'comment', attrs: { id: [...activeComments][0] } }];
        for (const c of kids(el)) {
          const cn = c.localName;
          if (cn === 't' && c.textContent) out.push({ type: 'text', text: c.textContent, marks });
          else if (cn === 'tab') out.push({ type: 'text', text: '\t', marks });
          else if (cn === 'noBreakHyphen') out.push({ type: 'text', text: '‑', marks });
          else if (cn === 'sym') {
            const ch = parseInt(attr(c, 'char') || '0', 16);
            if (ch) out.push({ type: 'text', text: String.fromCharCode(ch > 0xf000 ? ch - 0xf000 : ch), marks });
          } else if (cn === 'footnoteReference' && footnoteDefs[attr(c, 'id')] !== undefined) {
            out.push({ type: 'footnote', attrs: { text: footnoteDefs[attr(c, 'id')] } });
          } else if (cn === 'cr') {
            out.push({ type: 'hardBreak' });
          } else if (cn === 'br') {
            const t = attr(c, 'type');
            if (t === 'page') out.push({ break: 'page' });
            else out.push({ type: 'hardBreak' });
          } else if (cn === 'lastRenderedPageBreak') {
            // só uma marca de layout; ignora
          } else if (cn === 'drawing' || cn === 'pict' || cn === 'object') {
            const blip = c.getElementsByTagName('a:blip')[0] || c.getElementsByTagName('v:imagedata')[0];
            const id = blip && (blip.getAttributeNS(R, 'embed') || blip.getAttribute('r:embed') || blip.getAttribute('r:id'));
            if (id) {
              const img = await imageNode(id, c.getElementsByTagName('wp:extent')[0]);
              if (img) {
                const pr = c.getElementsByTagName('wp:docPr')[0];
                const fm = pr && decodeMeta(pr.getAttribute('descr'));
                out.push(fm ? formulaNode({ ...fm, display: false }, img.attrs.src) : img);
              }
            }
          }
        }
      } else if (ln === 'hyperlink') {
        const rid = el.getAttributeNS(R, 'id') || el.getAttribute('r:id');
        const href = rid && rels[rid] ? rels[rid].target : null;
        out.push(...(await runsOf(el, href || link, state)));
      } else if (['ins', 'moveTo', 'smartTag', 'customXml', 'fldSimple', 'sdtContent', 'bdo', 'dir'].includes(ln)) {
        out.push(...(await runsOf(el, link, state)));
      } else if (ln === 'sdt') {
        const fm = decodeMeta(sdtTag(el));
        if (fm) out.push(formulaNode(fm, null));
        else out.push(...(await runsOf(kid(el, 'sdtContent'), link, state)));
      } else if (ln === 'oMath' || ln === 'oMathPara') {
        // equação do Word que não é do Editor: mantém só o texto (sem a estrutura)
        foreignMath++;
        const t = Array.from(el.getElementsByTagNameNS(M, 't')).map((x) => x.textContent).join('');
        if (t) out.push({ type: 'text', text: t, marks: [{ type: 'italic' }] });
      } else if (ln === 'commentRangeStart') {
        if (commentDefs[attr(el, 'id')]) activeComments.add(attr(el, 'id'));
      } else if (ln === 'commentRangeEnd') {
        activeComments.delete(attr(el, 'id'));
      }
      // del, commentRangeStart, bookmarkStart etc. são ignorados
    }
    return out;
  }

  // Junta textos vizinhos com as mesmas marcas.
  function merge(nodes) {
    const out = [];
    for (const n of nodes) {
      const p = out[out.length - 1];
      if (p && p.type === 'text' && n.type === 'text' && JSON.stringify(p.marks) === JSON.stringify(n.marks)) p.text += n.text;
      else out.push(n);
    }
    return out.map((n) => (n.type === 'text' && !n.marks.length ? { type: 'text', text: n.text } : n));
  }

  function paraAttrs(pPr) {
    const a = {};
    if (!pPr) return a;
    const jc = attr(kid(pPr, 'jc'), 'val');
    const align = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' }[jc];
    if (align) a.textAlign = align;
    const sp = kid(pPr, 'spacing');
    if (sp) {
      const line = attr(sp, 'line');
      const rule = attr(sp, 'lineRule');
      if (line && (!rule || rule === 'auto')) a.lineHeight = String(Math.round((+line / 240) * 100) / 100);
      if (attr(sp, 'before') != null) a.spaceBefore = +attr(sp, 'before') / 20;
      if (attr(sp, 'after') != null) a.spaceAfter = +attr(sp, 'after') / 20;
    }
    const ind = kid(pPr, 'ind');
    if (ind) {
      const l = attr(ind, 'left') || attr(ind, 'start');
      const r = attr(ind, 'right') || attr(ind, 'end');
      if (l && +l > 0) a.indentLeft = twToCm(l);
      if (r && +r > 0) a.indentRight = twToCm(r);
    }
    const shd = attr(kid(pPr, 'shd'), 'fill');
    if (shd && /^[0-9a-f]{6}$/i.test(shd) && shd.toUpperCase() !== 'FFFFFF') a.shading = `#${shd.toUpperCase()}`;
    return a;
  }

  // ---------- parágrafo -> blocos ----------
  async function paragraph(p) {
    const pPr = kid(p, 'pPr');
    const styleId = attr(kid(pPr, 'pStyle'), 'val');
    const cls = classify(styleId);
    const attrs = paraAttrs(pPr);
    let numPr = pPr && kid(pPr, 'numPr');
    if (!numPr) for (const s of styleChain(styleId)) if (s.numPr) { numPr = s.numPr; break; }
    const numId = numPr && attr(kid(numPr, 'numId'), 'val');
    const ilvl = numPr ? +(attr(kid(numPr, 'ilvl'), 'val') || 0) : 0;
    const pieces = await runsOf(p, null, {});

    const out = [];
    if (pPr && on(kid(pPr, 'pageBreakBefore'))) out.push({ type: 'pageBreak' });
    const make = (content) => {
      content = merge(content);
      if (cls.heading) return { type: 'heading', attrs: { level: cls.heading, ...attrs }, content };
      return { type: 'paragraph', attrs: { ...attrs, ...(cls.pstyle ? { pstyle: cls.pstyle } : {}) }, content };
    };
    let cur = [];
    let emitted = false;
    for (const pc of pieces) {
      if (pc.break === 'page') {
        if (cur.length) out.push(make(cur));
        out.push({ type: 'pageBreak' });
        cur = [];
        emitted = true;
      } else cur.push(pc);
    }
    if (cur.length || !emitted) out.push(make(cur));
    for (const n of out) if (n.content && !n.content.length) delete n.content;

    const listInfo = numId && numId !== '0' && numFmt[numId]
      ? { numId, ilvl, ordered: ((numFmt[numId][ilvl] || {}).fmt || 'bullet') !== 'bullet' && ((numFmt[numId][ilvl] || {}).fmt !== 'none') }
      : null;
    if (!listInfo) {
      out.forEach((n, i) => {
        if (n.type === 'paragraph' && n.content && n.content.length === 1 && n.content[0].type === 'formula' && n.content[0].attrs.display) out[i] = { type: 'formulaBlock', attrs: n.content[0].attrs };
      });
    }
    for (const n of out) if (n.content) for (const c of n.content) if (c.type === 'formula') c.attrs.display = false;
    return { blocks: out, list: listInfo, code: cls.code, text: pieces.map((x) => x.text || '').join('') };
  }

  // ---------- tabela ----------
  async function tableNode(tbl) {
    const rows = [];
    const open = {}; // col -> cell node aguardando continuação de mesclagem vertical
    for (const tr of kids(tbl, 'tr')) {
      const trPr = kid(tr, 'trPr');
      const isHeader = trPr && on(kid(trPr, 'tblHeader'));
      const cells = [];
      let col = 0;
      const gridBefore = trPr && attr(kid(trPr, 'gridBefore'), 'val');
      if (gridBefore) col += +gridBefore;
      for (const tc of kids(tr, 'tc')) {
        const tcPr = kid(tc, 'tcPr');
        const span = +(attr(kid(tcPr, 'gridSpan'), 'val') || 1);
        const vm = tcPr && kid(tcPr, 'vMerge');
        const vmVal = vm ? attr(vm, 'val') || 'continue' : null;
        if (vmVal === 'continue' && open[col]) {
          open[col].attrs.rowspan++;
          col += span;
          continue;
        }
        const content = await body(tc);
        const w = attr(kid(tcPr, 'tcW'), 'w');
        const wType = attr(kid(tcPr, 'tcW'), 'type');
        const px = w && (!wType || wType === 'dxa') ? Math.round(+w / 15) : null;
        const shd = attr(kid(tcPr, 'shd'), 'fill');
        const cell = {
          type: isHeader ? 'tableHeader' : 'tableCell',
          attrs: {
            colspan: span, rowspan: 1,
            colwidth: px ? Array(span).fill(Math.round(px / span)) : null,
            ...(shd && /^[0-9a-f]{6}$/i.test(shd) && shd.toUpperCase() !== 'FFFFFF' ? { background: `#${shd.toUpperCase()}` } : {}),
          },
          content: content.length ? content : [{ type: 'paragraph' }],
        };
        if (vmVal === 'restart') open[col] = cell;
        else delete open[col];
        cells.push(cell);
        col += span;
      }
      if (cells.length) rows.push({ type: 'tableRow', content: cells });
    }
    return rows.length ? { type: 'table', content: rows } : null;
  }

  // ---------- corpo (documento, célula, sdt) ----------
  async function body(container) {
    const out = [];
    let stack = []; // [{ level, node }]
    let code = null;
    const flushList = () => { stack = []; };
    const flushCode = () => {
      if (code) out.push({ type: 'codeBlock', attrs: { language: null }, content: code.length ? [{ type: 'text', text: code.join('\n') }] : undefined });
      code = null;
    };
    const elements = [];
    const collect = (el) => {
      for (const c of kids(el)) {
        if (c.localName === 'sdt') {
          const tag = sdtTag(c);
          if (tag && tag.startsWith('bib:')) {
            try { elements.push({ bib: JSON.parse(tag.slice(4)) }); continue; } catch { /* segue como texto comum */ }
          }
          if (tag && tag.startsWith('toc:')) {
            try { elements.push({ toc: JSON.parse(tag.slice(4)) }); continue; } catch { /* segue como texto comum */ }
          }
          collect(kid(c, 'sdtContent'));
        }
        else if (['customXml', 'ins'].includes(c.localName)) collect(c);
        else elements.push(c);
      }
    };
    collect(container);

    // bibliografia de outro programa (Mendeley/Zotero): campo que atravessa vários parágrafos
    let bibDepth = 0; let bibEntries = [];
    const fieldInfo = (p) => {
      const codes = deep(p, 'instrText').map((x) => x.textContent).join('');
      let begins = 0; let ends = 0;
      for (const fc of deep(p, 'fldChar')) { const ty = attr(fc, 'fldCharType'); if (ty === 'begin') begins++; else if (ty === 'end') ends++; }
      return { codes, begins, ends };
    };
    const pText = (p) => deep(p, 't').map((x) => x.textContent).join('');
    const esc2 = (x) => String(x).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const pushForeignBib = () => { out.push({ type: 'bibliography', attrs: { style: '', title: '', hanging: false, entries: bibEntries.filter(Boolean).map(esc2) } }); bibEntries = []; };
    for (const el of elements) {
      if (bibDepth > 0 && el.localName === 'p') {
        const f = fieldInfo(el);
        bibEntries.push(pText(el));
        bibDepth += f.begins - f.ends;
        if (bibDepth <= 0) { bibDepth = 0; flushList(); flushCode(); pushForeignBib(); }
        continue;
      }
      if (el.localName === 'p' && !el.toc && !el.bib) {
        const f = fieldInfo(el);
        if (f.begins && /CSL_BIBLIOGRAPHY|ZOTERO_BIBL|Mendeley Bibliography/i.test(f.codes) && !/CSL_CITATION/.test(f.codes)) {
          flushList(); flushCode();
          bibEntries = [pText(el)];
          bibDepth = f.begins - f.ends;
          if (bibDepth <= 0) { bibDepth = 0; pushForeignBib(); }
          continue;
        }
      }
      if (el.bib) {
        flushList(); flushCode();
        out.push({ type: 'bibliography', attrs: { style: el.bib.s || '', title: el.bib.t == null ? 'Referências' : el.bib.t, hanging: !!el.bib.h, entries: Array.isArray(el.bib.e) ? el.bib.e : [] } });
      } else if (el.toc) {
        flushList(); flushCode();
        out.push({ type: 'toc', attrs: { entries: el.toc.map((e, i) => ({ text: e.t, level: e.l || 1, page: e.p || 1, idx: i })) } });
      } else if (el.localName === 'p') {
        const p = await paragraph(el);
        if (p.code) { flushList(); code = code || []; code.push(p.text); continue; }
        flushCode();
        if (p.list) {
          const type = p.list.ordered ? 'orderedList' : 'bulletList';
          const item = { type: 'listItem', content: p.blocks.map((b) => (b.type === 'heading' ? { ...b, type: 'paragraph', attrs: {} } : b)).filter((b) => b.type === 'paragraph') };
          if (!item.content.length) item.content = [{ type: 'paragraph' }];
          while (stack.length && stack[stack.length - 1].level > p.list.ilvl) stack.pop();
          let top = stack[stack.length - 1];
          if (top && top.level === p.list.ilvl && (top.node.type !== type || top.numId !== p.list.numId)) {
            stack.pop();
            top = stack[stack.length - 1];
          }
          if (!top || top.level < p.list.ilvl) {
            const node = { type, content: [] };
            if (type === 'orderedList') node.attrs = { start: (stack.length ? 1 : numStart[p.list.numId]) || 1 };
            if (top) {
              const lastItem = top.node.content[top.node.content.length - 1];
              if (lastItem) lastItem.content.push(node);
              else out.push(node);
            } else out.push(node);
            stack.push({ level: p.list.ilvl, node, numId: p.list.numId });
            top = stack[stack.length - 1];
          }
          top.node.content.push(item);
          continue;
        }
        flushList();
        out.push(...p.blocks);
      } else if (el.localName === 'tbl') {
        flushList(); flushCode();
        const t = await tableNode(el);
        if (t) out.push(t);
      }
    }
    flushCode();
    return out;
  }

  const docXmlText = await docXml.async('string');
  const doc = parse(docXmlText);
  const bodyEl = deep(doc.documentElement, 'body')[0];
  const content = await body(bodyEl);

  // ---------- página / cabeçalho / rodapé ----------
  const page = JSON.parse(JSON.stringify(DEFAULT_PAGE));
  const sect = kids(bodyEl, 'sectPr').pop() || deep(bodyEl, 'sectPr').pop();
  if (sect) {
    const sz = kid(sect, 'pgSz');
    if (sz) {
      let w = twToCm(attr(sz, 'w'));
      let h = twToCm(attr(sz, 'h'));
      page.orientation = attr(sz, 'orient') === 'landscape' || w > h ? 'landscape' : 'portrait';
      if (w > h) [w, h] = [h, w];
      page.width = w; page.height = h;
      const match = Object.entries(PAGE_SIZES).find(([, [pw, ph]]) => Math.abs(pw - w) < 0.15 && Math.abs(ph - h) < 0.15);
      page.size = match ? match[0] : 'Personalizado';
    }
    const mg = kid(sect, 'pgMar');
    if (mg) {
      for (const k of ['top', 'right', 'bottom', 'left']) if (attr(mg, k) != null) page.margins[k] = Math.abs(twToCm(attr(mg, k)));
      if (attr(mg, 'header')) page.headerDist = twToCm(attr(mg, 'header'));
      if (attr(mg, 'footer')) page.footerDist = twToCm(attr(mg, 'footer'));
    }
    async function hfText(tag) {
      const refs = kids(sect, `${tag}Reference`);
      const ref = refs.find((r) => attr(r, 'type') === 'default') || refs[0];
      const rid = ref && (ref.getAttributeNS(R, 'id') || ref.getAttribute('r:id'));
      if (!rid || !rels[rid]) return { text: '', pageNumbers: false };
      const f = zip.file(`word/${rels[rid].target.replace(/^\//, '')}`);
      if (!f) return { text: '', pageNumbers: false };
      const xml = await f.async('string');
      const x = parse(xml);
      const pageNumbers = /\bPAGE\b/.test(Array.from(x.getElementsByTagNameNS(W, 'instrText')).map((n) => n.textContent).join(' ') + ' ' + Array.from(x.getElementsByTagNameNS(W, 'fldSimple')).map((n) => attr(n, 'instr')).join(' '));
      const lines = [];
      for (const p of deep(x.documentElement, 'p')) {
        let t = '';
        let field = null;
        for (const r of deep(p, 'r')) {
          const fc = kid(r, 'fldChar');
          if (fc) { const ft = attr(fc, 'fldCharType'); field = ft === 'begin' ? 'code' : ft === 'separate' ? 'result' : null; continue; }
          if (field) continue; // não copia o número de página como texto
          if (r.parentNode && r.parentNode.localName === 'fldSimple') continue;
          for (const c of kids(r)) {
            if (c.localName === 't') t += c.textContent;
            else if (c.localName === 'tab') t += '\t';
          }
        }
        lines.push(t);
      }
      while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
      return { text: lines.join('\n').replace(/^\s*\n/, ''), pageNumbers };
    }
    const hdr = await hfText('header');
    const ftr = await hfText('footer');
    page.header = hdr.text;
    page.footer = ftr.text;
    page.pageNumbers = hdr.pageNumbers || ftr.pageNumbers;
  }

  const used = new Set();
  JSON.stringify(content, (k, v) => { if (v && v.type === 'comment') used.add(v.attrs.id); return v; });
  const list = Object.values(commentDefs).filter((c) => used.has(c.id));
  if (list.length) page.comments = list;
  return { doc: { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }, page, warnings: detectUnsupported(docXmlText, droppedImages, foreignMath) };
}

// Recursos do Word que o Editor ainda não reproduz: o usuário é avisado ao abrir,
// porque salvar por cima do arquivo original faria esses itens se perderem.
function detectUnsupported(xml, droppedImages, foreignMath) {
  const w = [];
  const has = (re) => re.test(xml);
  if (foreignMath) w.push('equações do Word (viram apenas texto simples, sem a estrutura)');
  if (has(/<w:endnoteReference/)) w.push('notas de fim');
  if (has(/<w:ins\s|<w:del\s/)) w.push('alterações controladas (as inserções foram aceitas e as exclusões descartadas)');
  if (has(/<w:txbxContent/)) w.push('caixas de texto e formas');
  if (has(/<c:chart|<dgm:/)) w.push('gráficos e SmartArt');
  if (has(/<wp:anchor/)) w.push('imagens com posição livre (viraram imagens na linha do texto)');
  if ((xml.match(/<w:sectPr/g) || []).length > 1) w.push('várias seções (apenas as configurações de página da última foram mantidas)');
  if (has(/<w:cols [^>]*w:num="[2-9]/)) w.push('texto em colunas');
  if (has(/<w:instrText[^>]*>\s*TOC\b|w:instr="\s*TOC\b/)) w.push('sumário automático (vira texto comum)');
  if (droppedImages) w.push(`${droppedImages} imagem(ns) em formato não suportado (EMF/WMF/TIFF)`);
  return w;
}

module.exports = { importDocx };
