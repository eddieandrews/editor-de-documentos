// Motor do modo PDF (processo principal, sem Electron): monta o PDF final a partir do modelo de pdfedit/MODELO.md.
const {
  PDFDocument, PDFName, PDFNumber, PDFArray, PDFDict, PDFRef, PDFHexString, PDFString, PDFStream,
  PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList,
  degrees, pushGraphicsState, popGraphicsState, drawObject,
} = require('pdf-lib');
const { loadPdfLib, encryptDocument } = require('./crypto');
const { createFontManager, isWinAnsi } = require('./fonts');

const A4 = { w: 595.28, h: 841.89 };
const N = (v) => String(+Number(v).toFixed(3));
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// ---------- utilidades ----------
function rgb(hex, dflt) {
  if (hex === null || hex === false) return null;
  let s = String(hex || dflt || '').trim();
  if (!s || s === 'transparent' || s === 'none') return null;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (!m) return dflt ? rgb(dflt) : [0, 0, 0];
  s = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
}
const fillOp = (c) => (c ? `${c.map(N).join(' ')} rg` : '');
const strokeOp = (c) => (c ? `${c.map(N).join(' ')} RG` : '');
const hexStr = (s) => PDFHexString.of(Buffer.from(String(s), 'utf8').toString('hex'));
const textStr = (s) => PDFHexString.fromText(String(s));
const pdfDate = (d) => PDFString.fromDate(d instanceof Date && !isNaN(d) ? d : new Date());

function dataUrl(u) {
  const m = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(String(u || ''));
  if (!m) throw new Error('Imagem inválida.');
  const b64 = /;base64/.test(m[2]);
  return { mime: m[1].toLowerCase(), bytes: b64 ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'binary') };
}

// Superfície de desenho: acumula operadores e recursos para virar um XObject de formulário.
class Fm {
  constructor() { this.ops = []; this.fonts = {}; this.xobj = {}; this.gs = {}; this.n = 0; }
  add(...s) { for (const x of s) if (x) this.ops.push(x); }
  opacity(a, blend) {
    if ((a === undefined || a === null || a >= 1) && !blend) return;
    const o = clamp01(a === undefined || a === null ? 1 : a);
    const name = `G${++this.n}`;
    this.gs[name] = { Type: 'ExtGState', ca: o, CA: o, ...(blend ? { BM: blend } : {}) };
    this.add(`/${name} gs`);
  }
  font(f) {
    for (const k of Object.keys(this.fonts)) if (this.fonts[k] === f.ref) return k;
    const name = `F${++this.n}`; this.fonts[name] = f.ref; return name;
  }
  image(img) {
    for (const k of Object.keys(this.xobj)) if (this.xobj[k] === img.ref) return k;
    const name = `I${++this.n}`; this.xobj[name] = img.ref; return name;
  }
}

function makeForm(ctx, fm, bbox, compress) {
  const res = {};
  if (Object.keys(fm.fonts).length) res.Font = fm.fonts;
  if (Object.keys(fm.xobj).length) res.XObject = fm.xobj;
  if (Object.keys(fm.gs).length) res.ExtGState = fm.gs;
  const dict = { Type: 'XObject', Subtype: 'Form', BBox: bbox.map(N).map(Number), Resources: res };
  const s = fm.ops.join('\n');
  return ctx.register(compress ? ctx.flateStream(s, dict) : ctx.stream(s, dict));
}

// ---------- texto ----------
const ASC = 0.9, DESC = 0.22;
const BAD = new RegExp("[" + [[0, 8], [11, 31], [0x200b, 0x200f], [0x2028, 0x202e], [0xfeff, 0xfeff]].map(([x, y]) => String.fromCharCode(x) + "-" + String.fromCharCode(y)).join("") + "]", "g");
const cleanText = (t) => String(t == null ? "" : t).replace(/\r\n?/g, "\n").replace(/\t/g, "    ").replace(BAD, "");

function wrapText(font, text, size, maxW, sf) {
  const wd = (s) => font.widthOfTextAtSize(sf(s), size);
  const out = [];
  for (const para of cleanText(text).split('\n')) {
    if (!maxW || maxW <= 0) { out.push(para); continue; }
    let line = '';
    const words = para.split(/( +)/);
    for (const w of words) {
      if (w === '') continue;
      const cand = line + w;
      if (wd(cand) <= maxW || line === '') {
        if (wd(cand) > maxW && line === '' && !/^ +$/.test(w)) { // palavra maior que a largura: quebra por caractere
          let part = '';
          for (const ch of w) { if (wd(part + ch) > maxW && part) { out.push(part); part = ch; } else part += ch; }
          line = part;
        } else line = cand;
      } else { out.push(line.replace(/ +$/, '')); line = /^ +$/.test(w) ? '' : w; }
    }
    out.push(line.replace(/ +$/, ''));
  }
  return out;
}

// Desenha linhas de texto a partir de uma origem (x,y topo-esquerdo em coordenadas já convertidas pelo chamador).
// pos: { px, py (baseline da 1ª linha em coordenadas PDF), angle (graus anti-horário) }
function showLine(fm, font, size, str, px, py, angle) {
  const name = fm.font(font);
  const a = ((angle || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  fm.add(`BT /${name} ${N(size)} Tf ${N(c)} ${N(s)} ${N(-s)} ${N(c)} ${N(px)} ${N(py)} Tm ${font.encodeText(str).toString()} Tj ET`);
}

// ---------- imagens ----------
function imageOps(fm, img, cx, cy, w, h, rotDeg) {
  const a = (-(rotDeg || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const name = fm.image(img);
  const e = cx - (w / 2) * c + (h / 2) * s, f = cy - (w / 2) * s - (h / 2) * c;
  fm.add(`q ${N(w * c)} ${N(w * s)} ${N(-h * s)} ${N(h * c)} ${N(e)} ${N(f)} cm /${name} Do Q`);
}

// ---------- caminhos ----------
const K = 0.5522847498;
function ellipsePath(cx, cy, rx, ry) {
  return [`${N(cx + rx)} ${N(cy)} m`,
    `${N(cx + rx)} ${N(cy + K * ry)} ${N(cx + K * rx)} ${N(cy + ry)} ${N(cx)} ${N(cy + ry)} c`,
    `${N(cx - K * rx)} ${N(cy + ry)} ${N(cx - rx)} ${N(cy + K * ry)} ${N(cx - rx)} ${N(cy)} c`,
    `${N(cx - rx)} ${N(cy - K * ry)} ${N(cx - K * rx)} ${N(cy - ry)} ${N(cx)} ${N(cy - ry)} c`,
    `${N(cx + K * rx)} ${N(cy - ry)} ${N(cx + rx)} ${N(cy - K * ry)} ${N(cx + rx)} ${N(cy)} c h`].join(' ');
}
function roundRectPath(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  const k = r * (1 - K);
  return [`${N(x + r)} ${N(y)} m ${N(x + w - r)} ${N(y)} l`,
    `${N(x + w - k)} ${N(y)} ${N(x + w)} ${N(y + k)} ${N(x + w)} ${N(y + r)} c ${N(x + w)} ${N(y + h - r)} l`,
    `${N(x + w)} ${N(y + h - k)} ${N(x + w - k)} ${N(y + h)} ${N(x + w - r)} ${N(y + h)} c ${N(x + r)} ${N(y + h)} l`,
    `${N(x + k)} ${N(y + h)} ${N(x)} ${N(y + h - k)} ${N(x)} ${N(y + h - r)} c ${N(x)} ${N(y + r)} l`,
    `${N(x)} ${N(y + k)} ${N(x + k)} ${N(y)} ${N(x + r)} ${N(y)} c h`].join(' ');
}
const paintOp = (fill, stroke) => (fill && stroke ? 'B' : fill ? 'f' : stroke ? 'S' : 'n');

// ---------- anotações: referências de objeto ----------
function parseRefStr(s) {
  const t = String(s).trim();
  let m = /^(\d+)R(\d*)$/.exec(t) || /^(\d+)\s+(\d+)\s+R$/.exec(t);
  if (!m) return null;
  return `${+m[1]}:${m[2] ? +m[2] : 0}`;
}
function annotIndicesToRemove(pageNode, refStrs) {
  const annots = pageNode.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (!annots || !refStrs || !refStrs.length) return [];
  const want = new Set(refStrs.map(parseRefStr).filter(Boolean));
  const idx = new Set(), tags = new Set();
  for (let i = 0; i < annots.size(); i++) {
    const e = annots.get(i);
    if (e instanceof PDFRef && want.has(`${e.objectNumber}:${e.generationNumber}`)) { idx.add(i); tags.add(e.tag); }
  }
  for (let i = 0; i < annots.size(); i++) {
    const d = annots.lookupMaybe(i, PDFDict);
    if (d && d.get(PDFName.of('Subtype')) === PDFName.of('Popup')) {
      const par = d.get(PDFName.of('Parent'));
      if (par instanceof PDFRef && tags.has(par.tag)) idx.add(i);
    }
  }
  return [...idx].sort((a, b) => b - a);
}

// ---------- coleta de lixo: objetos que ficaram sem referência (páginas apagadas, conteúdo substituído) ----------
function collectGarbage(pdfDoc) {
  const ctx = pdfDoc.context;
  const seen = new Set();
  const stack = [];
  const push = (o) => { if (o) stack.push(o); };
  push(ctx.trailerInfo.Root); push(ctx.trailerInfo.Info); push(ctx.trailerInfo.Encrypt);
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue;
      seen.add(o.tag);
      push(ctx.lookup(o));
    } else if (o instanceof PDFDict) { for (const v of o.values()) push(v); }
    else if (o instanceof PDFArray) { for (let i = 0; i < o.size(); i++) push(o.get(i)); }
    else if (o instanceof PDFStream) push(o.dict);
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
}

function friendlyLoad(e, key) {
  if (/^SENHA:/.test(e.message) || /Senha incorreta/.test(e.message)) return e;
  const err = new Error(`Não foi possível ler o PDF${key && key !== 'main' ? ' inserido' : ''}: ${e.message}`);
  err.code = e.code;
  return err;
}

// ---------- montagem ----------
// Devolve { pdfDoc, pages, warnings }: o documento do pdf-lib com tudo aplicado, mas ainda não salvo.
async function buildDocument(doc, options = {}) {
  const warnings = [];
  const opts = options || {};
  const compress = opts.compress !== false;
  if (!doc || !Array.isArray(doc.pages) || !doc.pages.length) throw new Error('O documento não tem páginas.');
  const sources = doc.sources || {};
  const pwds = doc.passwords || {};
  const loaded = {};
  const getSource = async (key) => {
    if (!loaded[key]) {
      if (!sources[key]) throw new Error(`Fonte de PDF desconhecida: ${key}`);
      try { loaded[key] = await loadPdfLib(sources[key], pwds[key], { updateMetadata: false }); } catch (e) { throw friendlyLoad(e, key); }
    }
    return loaded[key];
  };

  const base = sources.main ? await getSource('main') : await PDFDocument.create();
  const origPages = sources.main ? base.getPages() : [];
  // páginas que herdam atributos do nó pai (MediaBox, CropBox, Resources, Rotate) precisam levá-los consigo
  for (const pg of origPages) {
    for (const k of ['MediaBox', 'CropBox', 'Resources', 'Rotate']) {
      const key = PDFName.of(k);
      if (!pg.node.has(key)) { const v = pg.node.getInheritableAttribute(key); if (v) pg.node.set(key, v); }
    }
  }

  // 1) páginas de cada entrada do modelo
  const entries = [];
  const usedOrig = new Set();
  for (let n = 0; n < doc.pages.length; n++) {
    const p = doc.pages[n] || {};
    let page = null, removeIdx = [], srcDoc = null, srcPage = null;
    if (p.src) {
      srcDoc = await getSource(p.src);
      const sp = srcDoc.getPages();
      if (!(p.index >= 0 && p.index < sp.length)) throw new Error(`Página ${n + 1}: a fonte "${p.src}" não tem a página ${(p.index | 0) + 1}.`);
      srcPage = sp[p.index];
    }
    const hasRaster = !!p.raster;
    if (!srcPage || hasRaster) {
      const { PDFPage } = require('pdf-lib');
      let w = A4.w, h = A4.h;
      if (srcPage) { const cb = srcPage.getCropBox(); w = cb.width; h = cb.height; } else if (p.size) { w = p.size.w || w; h = p.size.h || h; }
      page = PDFPage.create(base);
      page.setSize(w, h);
    } else {
      removeIdx = annotIndicesToRemove(srcPage.node, p.removeAnnots);
      if (srcDoc === base && !usedOrig.has(p.index)) { page = srcPage; usedOrig.add(p.index); } else page = (await base.copyPages(srcDoc, [p.index]))[0];
    }
    if (removeIdx.length) {
      const an = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
      if (an) for (const i of removeIdx) an.remove(i);
    }
    entries.push({ page, p });
  }

  // 2) nova árvore de páginas
  const unused = [];
  origPages.forEach((pg, i) => { if (!usedOrig.has(i)) unused.push(pg); });
  while (base.getPageCount()) base.removePage(0);
  for (const e of entries) base.addPage(e.page);
  for (const pg of unused) base.context.assign(pg.ref, base.context.obj({ Type: 'Page' }));
  const pages = entries.map((e) => e.page);
  if (unused.length || entries.some((e) => e.p.raster)) pruneFields(base, pages);

  // 3) rotação
  entries.forEach(({ page, p }) => {
    if (typeof p.rotate === 'number' && isFinite(p.rotate)) page.setRotation(degrees((((Math.round(p.rotate / 90) * 90) % 360) + 360) % 360));
  });

  const fonts = createFontManager(base);

  // 4) campos de formulário
  const hasAcro = base.catalog.has(PDFName.of('AcroForm'));
  const fieldVals = doc.fields && Object.keys(doc.fields).length ? doc.fields : null;
  if (hasAcro && (fieldVals || opts.flattenForms)) await applyForm(base, fieldVals, !!opts.flattenForms, fonts, warnings);

  // 5) objetos de cada página
  const imgCache = new Map();
  for (let i = 0; i < entries.length; i++) {
    const { page, p } = entries[i];
    const env = { pdfDoc: base, page, pages, fonts, imgCache, compress, flatten: !!opts.flatten, warnings };
    const cb = page.getCropBox();
    env.cb = cb;
    env.P = (x, y) => [cb.x + x, cb.y + cb.height - y];
    if (p.raster) await drawRaster(env, p.raster);
    for (const obj of p.objs || []) {
      try { await applyObject(env, obj); } catch (e) { throw new Error(`Página ${i + 1}: ${e.message}`); }
    }
  }

  // 6) marca d'água, cabeçalho e rodapé
  if (doc.decor) await applyDecor(base, entries.map((e) => e.page), doc, fonts, compress);

  // 7) metadados
  const m = doc.meta || {};
  const info = (k, v, set) => { if (typeof v === 'string') { if (v) set(v); else base.getInfoDict().delete(PDFName.of(k)); } };
  info('Title', m.title, (v) => base.setTitle(v));
  info('Author', m.author, (v) => base.setAuthor(v));
  info('Subject', m.subject, (v) => base.setSubject(v));
  info('Keywords', m.keywords, (v) => base.setKeywords(v.split(/[,;]/).map((s) => s.trim()).filter(Boolean)));
  base.setProducer('Editor de PDF');
  base.setModificationDate(new Date());
  return { pdfDoc: base, pages, warnings };
}

// remove dos campos os widgets cujas páginas foram apagadas/substituídas
function pruneFields(pdfDoc, pages) {
  const ctx = pdfDoc.context;
  const acro = pdfDoc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (!acro) return;
  const live = new Set();
  for (const pg of pages) {
    const an = pg.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (an) for (let i = 0; i < an.size(); i++) { const e = an.get(i); if (e instanceof PDFRef) live.add(e.tag); }
  }
  const prune = (arr) => {
    for (let i = arr.size() - 1; i >= 0; i--) {
      const e = arr.get(i);
      const d = arr.lookupMaybe(i, PDFDict);
      if (!d) { arr.remove(i); continue; }
      const kids = d.lookupMaybe(PDFName.of('Kids'), PDFArray);
      if (kids) {
        prune(kids);
        if (kids.size() === 0) arr.remove(i);
      } else if (d.get(PDFName.of('Subtype')) === PDFName.of('Widget') && e instanceof PDFRef && !live.has(e.tag)) arr.remove(i);
    }
  };
  const fields = acro.lookupMaybe(PDFName.of('Fields'), PDFArray);
  if (fields) prune(fields);
  void ctx;
}

async function applyForm(pdfDoc, vals, flatten, fonts, warnings) {
  const form = pdfDoc.getForm();
  let needFont = false;
  if (vals) {
    for (const [name, val] of Object.entries(vals)) {
      let f;
      try { f = form.getField(name); } catch { warnings.push(`Campo não encontrado: ${name}`); continue; }
      try {
        if (f instanceof PDFTextField) {
          const t = val == null ? '' : String(val);
          if (!isWinAnsi(t)) needFont = true;
          if (f.getMaxLength() !== undefined && t.length > f.getMaxLength()) f.setMaxLength(t.length);
          if (t) f.setText(t); else f.setText(undefined);
        } else if (f instanceof PDFCheckBox) {
          if (val === true || /^(true|sim|yes|on|1)$/i.test(String(val))) f.check(); else f.uncheck();
        } else if (f instanceof PDFRadioGroup) {
          if (val === false || val == null || val === '') f.clear(); else f.select(String(val));
        } else if (f instanceof PDFDropdown) {
          const arr = (Array.isArray(val) ? val : [val]).filter((x) => x !== '' && x != null).map(String);
          if (!arr.length) f.clear(); else {
            const opts = f.getOptions();
            const missing = arr.filter((o) => !opts.includes(o));
            if (missing.length) { if (!f.isEditable()) f.enableEditing(); f.addOptions(missing); }
            f.select(arr);
          }
        } else if (f instanceof PDFOptionList) {
          const arr = (Array.isArray(val) ? val : [val]).filter((x) => x !== '' && x != null).map(String);
          if (!arr.length) f.clear(); else f.select(arr.filter((o) => f.getOptions().includes(o)));
        }
      } catch (e) { warnings.push(`Campo "${name}": ${e.message}`); }
    }
  }
  const font = needFont ? await fonts.get('Arial', false, false, 'Ā') : undefined;
  try { form.updateFieldAppearances(font); } catch (e) { warnings.push(`Aparência dos campos: ${e.message}`); }
  if (flatten) { try { form.flatten({ updateFieldAppearances: false }); } catch (e) { warnings.push(`Achatar formulário: ${e.message}`); } }
}

// ---------- desenho dos objetos ----------
async function embedImage(env, data) {
  if (env.imgCache.has(data)) return env.imgCache.get(data);
  const { mime, bytes } = dataUrl(data);
  const isPng = mime.includes('png') || (bytes[0] === 0x89 && bytes[1] === 0x50);
  const isJpg = mime.includes('jp') || (bytes[0] === 0xff && bytes[1] === 0xd8);
  if (!isPng && !isJpg) throw new Error('Formato de imagem não suportado (use PNG ou JPEG).');
  const img = isPng ? await env.pdfDoc.embedPng(bytes) : await env.pdfDoc.embedJpg(bytes);
  env.imgCache.set(data, img);
  return img;
}

function drawFormInPage(env, fm, bbox) {
  const ctx = env.pdfDoc.context;
  const ref = makeForm(ctx, fm, bbox, env.compress);
  const name = env.page.node.newXObject('Fm', ref);
  env.page.pushOperators(pushGraphicsState(), drawObject(name), popGraphicsState());
}
function addAnnot(env, dict) {
  const ctx = env.pdfDoc.context;
  const ref = ctx.register(ctx.obj({ Type: 'Annot', F: 4, P: env.page.ref, ...dict }));
  let annots = env.page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (!annots) { annots = ctx.obj([]); env.page.node.set(PDFName.of('Annots'), annots); }
  annots.push(ref);
  return ref;
}
const pageBBox = (cb) => [cb.x, cb.y, cb.x + cb.width, cb.y + cb.height];

async function drawRaster(env, data) {
  const img = await embedImage(env, data);
  const fm = new Fm();
  imageOps(fm, img, env.cb.x + env.cb.width / 2, env.cb.y + env.cb.height / 2, env.cb.width, env.cb.height, 0);
  drawFormInPage(env, fm, pageBBox(env.cb));
}

async function drawTextBlock(env, fm, o) {
  const { P } = env;
  const text = cleanText(o.text);
  const size = +o.size || 12;
  const lh = +o.lineHeight || 1.2;
  const font = await env.fonts.get(o.font, !!o.bold, !!o.italic, text);
  const sf = (s) => env.fonts.safe(font, s);
  const lines = wrapText(font, text, size, +o.w > 0 ? +o.w : 0, sf);
  const widths = lines.map((l) => font.widthOfTextAtSize(sf(l), size));
  const w = +o.w > 0 ? +o.w : Math.max(0, ...widths);
  const lineH = size * lh;
  const hTxt = lines.length * lineH;
  const h = +o.h > 0 ? Math.max(+o.h, 0) : hTxt;
  if (o.cover && o.cover.w > 0) {
    const [cx, cy] = P(o.cover.x, o.cover.y + o.cover.h);
    fm.add('q', fillOp(rgb(o.cover.color, '#ffffff')), `${N(cx)} ${N(cy)} ${N(o.cover.w)} ${N(o.cover.h)} re f`, 'Q');
  }
  const bg = rgb(o.bg);
  if (bg) { const [bx, by] = P(o.x, o.y + h); fm.add('q', fillOp(bg), `${N(bx)} ${N(by)} ${N(w)} ${N(h)} re f`, 'Q'); }
  const color = rgb(o.color, '#000000');
  fm.add('q'); fm.opacity(o.opacity);
  fm.add(fillOp(color), strokeOp(color));
  lines.forEach((l, i) => {
    if (!l) return;
    const off = o.align === 'center' ? (w - widths[i]) / 2 : o.align === 'right' ? w - widths[i] : 0;
    const base = o.y + i * lineH + (lineH - (ASC + DESC) * size) / 2 + ASC * size;
    const [px, py] = P(o.x + off, base);
    showLine(fm, font, size, sf(l), px, py, 0);
    if (o.underline) {
      const uy = py - size * 0.12;
      fm.add(`${N(size * 0.06)} w ${N(px)} ${N(uy)} m ${N(px + widths[i])} ${N(uy)} l S`);
    }
  });
  fm.add('Q');
  return { w, h };
}

function boundsOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}

// Cada tipo vira { fm, rect (PDF), annot|null }. Anotação: vai para /Annots com /AP (ou vira conteúdo se achatar).
async function applyObject(env, o) {
  const { P, cb } = env;
  const fm = new Fm();
  let annot = null, rect = null;
  const op = o.opacity;
  const common = () => {
    const d = {};
    if (o.id) d.NM = textStr(o.id);
    if (o.author) d.T = textStr(o.author);
    d.M = pdfDate(o.date ? new Date(o.date) : new Date());
    if (o.comment) d.Contents = textStr(o.comment);
    return d;
  };
  const colorArr = (c) => (c ? c : []);

  switch (o.type) {
    case 'text': {
      await drawTextBlock(env, fm, o);
      break;
    }
    case 'image': case 'signature': {
      if (!o.data) return;
      const img = await embedImage(env, o.data);
      const [cx, cy] = P(o.x + o.w / 2, o.y + o.h / 2);
      fm.add('q'); fm.opacity(op);
      imageOps(fm, img, cx, cy, o.w, o.h, o.rotation || 0);
      fm.add('Q');
      break;
    }
    case 'whiteout': case 'redact': {
      const [x, y] = P(o.x, o.y + o.h);
      fm.add('q', fillOp(rgb(o.color, o.type === 'redact' ? '#000000' : '#ffffff')), `${N(x)} ${N(y)} ${N(o.w)} ${N(o.h)} re f`, 'Q');
      break;
    }
    case 'stamp': {
      const color = rgb(o.color, '#a4133c');
      const font = await env.fonts.get('Helvetica', true, false, `${o.label || ''}${o.sub || ''}`);
      const sf = (s) => env.fonts.safe(font, s);
      const label = sf(cleanText(o.label || '').replace(/\n/g, ' ')), sub = sf(cleanText(o.sub || '').replace(/\n/g, ' '));
      const [x, y] = P(o.x, o.y + o.h);
      const bw = Math.max(1.5, Math.min(o.w, o.h) * 0.06);
      fm.add('q'); fm.opacity(op);
      fm.add(strokeOp(color), fillOp(color), `${N(bw)} w`, `${roundRectPath(x + bw / 2, y + bw / 2, o.w - bw, o.h - bw, Math.min(10, o.h * 0.2))} S`);
      const fit = (str, maxSize) => { const w1 = font.widthOfTextAtSize(str, 1); return Math.max(4, Math.min(maxSize, w1 ? (o.w - 16 - bw * 2) / w1 : maxSize)); };
      const lsz = fit(label, o.h * (sub ? 0.42 : 0.52));
      const lw = font.widthOfTextAtSize(label, lsz);
      const cyL = o.y + o.h * (sub ? 0.4 : 0.5);
      const [lx, ly] = P(o.x + (o.w - lw) / 2, cyL + lsz * 0.36);
      if (label) showLine(fm, font, lsz, label, lx, ly, 0);
      if (sub) {
        const ssz = fit(sub, o.h * 0.2);
        const sw = font.widthOfTextAtSize(sub, ssz);
        const [sx, sy] = P(o.x + (o.w - sw) / 2, o.y + o.h * 0.78);
        showLine(fm, font, ssz, sub, sx, sy, 0);
      }
      fm.add('Q');
      break;
    }
    case 'check': {
      const color = rgb(o.color, '#000000');
      const m = Math.min(o.w, o.h);
      const pt = (u, v) => P(o.x + u * o.w, o.y + v * o.h).map(N).join(' ');
      fm.add('q', strokeOp(color), fillOp(color), `${N(Math.max(1, m * 0.13))} w 1 J 1 j`);
      if (o.glyph === 'x') fm.add(`${pt(0.2, 0.2)} m ${pt(0.8, 0.8)} l S ${pt(0.8, 0.2)} m ${pt(0.2, 0.8)} l S`);
      else if (o.glyph === 'dot') { const [cx, cy] = P(o.x + o.w / 2, o.y + o.h / 2); fm.add(`${ellipsePath(cx, cy, m * 0.28, m * 0.28)} f`); }
      else if (o.glyph === 'line') fm.add(`${pt(0.15, 0.5)} m ${pt(0.85, 0.5)} l S`);
      else fm.add(`${pt(0.15, 0.55)} m ${pt(0.4, 0.8)} l ${pt(0.85, 0.2)} l S`);
      fm.add('Q');
      break;
    }
    case 'rect': case 'ellipse': {
      const sw = o.width === undefined ? 2 : +o.width;
      const stroke = sw > 0 ? rgb(o.stroke, '#000000') : null;
      const fill = rgb(o.fill);
      const [x, y] = P(o.x, o.y + o.h);
      fm.add('q'); fm.opacity(op);
      fm.add(strokeOp(stroke), fillOp(fill), stroke ? `${N(sw)} w` : '');
      if (o.type === 'rect') fm.add(`${N(x)} ${N(y)} ${N(o.w)} ${N(o.h)} re ${paintOp(fill, stroke)}`);
      else fm.add(`${ellipsePath(x + o.w / 2, y + o.h / 2, o.w / 2, o.h / 2)} ${paintOp(fill, stroke)}`);
      fm.add('Q');
      const e = stroke ? sw / 2 : 0;
      rect = [x - e, y - e, x + o.w + e, y + o.h + e];
      annot = { Subtype: o.type === 'rect' ? 'Square' : 'Circle', C: colorArr(stroke), ...(fill ? { IC: fill } : {}), BS: { W: sw, S: 'S' }, CA: op === undefined ? 1 : op };
      break;
    }
    case 'line': case 'arrow': {
      const sw = o.width === undefined ? 2 : +o.width;
      const stroke = rgb(o.stroke, '#000000');
      const [x1, y1] = P(o.x1, o.y1), [x2, y2] = P(o.x2, o.y2);
      fm.add('q'); fm.opacity(op);
      fm.add(strokeOp(stroke), `${N(sw)} w 1 J 1 j`, `${N(x1)} ${N(y1)} m ${N(x2)} ${N(y2)} l S`);
      let pad = sw / 2;
      if (o.type === 'arrow') {
        const len = Math.max(9, sw * 4.5), ang = Math.atan2(y2 - y1, x2 - x1), sp = 0.45;
        const ax = x2 - len * Math.cos(ang - sp), ay = y2 - len * Math.sin(ang - sp), bx = x2 - len * Math.cos(ang + sp), by = y2 - len * Math.sin(ang + sp);
        fm.add(`${N(ax)} ${N(ay)} m ${N(x2)} ${N(y2)} l ${N(bx)} ${N(by)} l S`);
        pad = sw / 2 + len * 0.5;
      }
      fm.add('Q');
      const b = boundsOf([[x1, y1], [x2, y2]]);
      rect = [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
      annot = { Subtype: 'Line', L: [x1, y1, x2, y2], LE: ['None', o.type === 'arrow' ? 'OpenArrow' : 'None'], C: colorArr(stroke), BS: { W: sw, S: 'S' }, CA: op === undefined ? 1 : op };
      break;
    }
    case 'ink': {
      const sw = o.width === undefined ? 2 : +o.width;
      const stroke = rgb(o.stroke, '#000000');
      const strokes = (o.strokes || []).filter((s) => s && s.length);
      if (!strokes.length) return;
      fm.add('q'); fm.opacity(op);
      fm.add(strokeOp(stroke), `${N(sw)} w 1 J 1 j`);
      const list = [], all = [];
      for (const s of strokes) {
        const pts = s.map(([x, y]) => P(x, y));
        all.push(...pts);
        list.push(pts.flat());
        fm.add(pts.length === 1 ? `${N(pts[0][0])} ${N(pts[0][1])} m ${N(pts[0][0] + 0.01)} ${N(pts[0][1])} l S` : `${pts.map((p, i) => `${N(p[0])} ${N(p[1])} ${i ? 'l' : 'm'}`).join(' ')} S`);
      }
      fm.add('Q');
      const b = boundsOf(all);
      rect = [b[0] - sw, b[1] - sw, b[2] + sw, b[3] + sw];
      annot = { Subtype: 'Ink', InkList: list, C: colorArr(stroke), BS: { W: sw, S: 'S' }, CA: op === undefined ? 1 : op };
      break;
    }
    case 'highlight': case 'underline': case 'strike': case 'squiggly': {
      const rects = (o.rects || []).filter((r) => r && r.w > 0);
      if (!rects.length) return;
      const color = rgb(o.color, o.type === 'highlight' ? '#ffeb3b' : '#ff0000');
      const quads = [], all = [];
      fm.add('q');
      if (o.type === 'highlight') fm.opacity(op, 'Multiply'); else fm.opacity(op);
      fm.add(fillOp(color), strokeOp(color));
      for (const r of rects) {
        const [x0, y0] = P(r.x, r.y), [x1, y1] = P(r.x + r.w, r.y + r.h);
        quads.push(x0, y0, x1, y0, x0, y1, x1, y1);
        all.push([x0, y0], [x1, y1]);
        const th = Math.max(0.8, r.h * 0.07);
        if (o.type === 'highlight') fm.add(`${N(x0)} ${N(y1)} ${N(r.w)} ${N(r.h)} re f`);
        else if (o.type === 'underline') fm.add(`${N(th)} w ${N(x0)} ${N(y1 + th)} m ${N(x1)} ${N(y1 + th)} l S`);
        else if (o.type === 'strike') fm.add(`${N(th)} w ${N(x0)} ${N((y0 + y1) / 2 + r.h * 0.05)} m ${N(x1)} ${N((y0 + y1) / 2 + r.h * 0.05)} l S`);
        else {
          const amp = Math.max(1, r.h * 0.07), step = Math.max(2, r.h * 0.2);
          let s = `${N(th * 0.8)} w ${N(x0)} ${N(y1 + amp * 1.5)} m`, up = true;
          for (let x = x0 + step; x < x1 + step; x += step) { s += ` ${N(Math.min(x, x1))} ${N(y1 + amp * 1.5 + (up ? amp : -amp))} l`; up = !up; }
          fm.add(`${s} S`);
        }
      }
      fm.add('Q');
      const b = boundsOf(all);
      rect = b;
      annot = { Subtype: { highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut', squiggly: 'Squiggly' }[o.type], QuadPoints: quads, C: colorArr(color), CA: op === undefined ? 1 : op };
      break;
    }
    case 'note': {
      const color = rgb(o.color, '#ffd54f');
      const [x, ytop] = P(o.x, o.y);
      const s = 20;
      rect = [x, ytop - s, x + s, ytop];
      fm.add('q', fillOp(color), '0.35 0.28 0 RG 0.8 w', `${roundRectPath(x + 1, ytop - s + 1, s - 2, s - 2, 3)} B`, '0.35 0.28 0 RG 1 w 1 J');
      for (const k of [0.3, 0.5, 0.7]) fm.add(`${N(x + 5)} ${N(ytop - s * k - 1)} m ${N(x + s - 5)} ${N(ytop - s * k - 1)} l S`);
      fm.add('Q');
      annot = { Subtype: 'Text', Name: 'Comment', Open: false, C: colorArr(color), F: 28, ...(o.text ? { Contents: textStr(o.text) } : {}) };
      break;
    }
    case 'comment': {
      const bg = rgb(o.bg), bcol = o.border ? rgb(typeof o.border === 'string' ? o.border : '#000000') : null;
      const [x, y] = P(o.x, o.y + o.h);
      rect = [x, y, x + o.w, y + o.h];
      fm.add('q');
      if (bg) fm.add(fillOp(bg), `${N(x)} ${N(y)} ${N(o.w)} ${N(o.h)} re f`);
      if (bcol) fm.add(strokeOp(bcol), `1 w ${N(x + 0.5)} ${N(y + 0.5)} ${N(o.w - 1)} ${N(o.h - 1)} re S`);
      fm.add('Q');
      await drawTextBlock(env, fm, { text: o.text, font: 'Helvetica', size: o.size || 12, color: o.color || '#000000', x: o.x + 3, y: o.y + 3, w: Math.max(1, o.w - 6) });
      const c = rgb(o.color, '#000000');
      annot = { Subtype: 'FreeText', DA: PDFString.of(`${c.map(N).join(' ')} rg /Helv ${N(o.size || 12)} Tf`), ...(bg ? { C: bg } : {}), Contents: textStr(o.text || ''), ...(bcol ? { BS: { W: 1 } } : { BS: { W: 0 } }) };
      break;
    }
    case 'link': {
      const [x, y] = P(o.x, o.y + o.h);
      let action;
      const ctx = env.pdfDoc.context;
      if (o.url) action = { A: ctx.obj({ Type: 'Action', S: 'URI', URI: hexStr(o.url) }) };
      else if (typeof o.page === 'number' && env.pages[o.page]) action = { Dest: ctx.obj([env.pages[o.page].ref, 'Fit']) };
      else return;
      addAnnot(env, { Subtype: 'Link', Rect: [x, y, x + o.w, y + o.h], Border: [0, 0, 0], ...action, ...(o.id ? { NM: textStr(o.id) } : {}) });
      return;
    }
    default: return;
  }

  const ctx = env.pdfDoc.context;
  if (annot && !env.flatten) {
    const ref = makeForm(ctx, fm, rect, env.compress);
    const d = { ...common(), ...annot, Rect: rect.map((v) => +N(v)), AP: { N: ref } };
    if (annot.Contents) d.Contents = annot.Contents;
    addAnnot(env, d);
  } else drawFormInPage(env, fm, pageBBox(cb));
}

// ---------- marca d'água, cabeçalho e rodapé ----------
function parseRange(r, total) {
  if (!r) return null;
  const set = new Set();
  if (Array.isArray(r)) r.forEach((n) => set.add(+n));
  else for (const part of String(r).split(/[,;]/)) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(i);
  }
  return set.size ? set : null;
}
const pad2 = (n) => String(n).padStart(2, '0');

async function applyDecor(pdfDoc, pages, doc, fonts, compress) {
  const d = doc.decor || {};
  const wm = d.watermark && (d.watermark.text || d.watermark.image) ? d.watermark : null;
  const hasHF = (s) => s && (s.left || s.center || s.right);
  const header = hasHF(d.header) ? d.header : null, footer = hasHF(d.footer) ? d.footer : null;
  const bg = d.background && rgb(d.background.color || null) ? d.background : null;
  if (!wm && !header && !footer && !bg) return;
  const range = parseRange(d.range, pages.length);
  const now = new Date();
  const date = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`;
  const hfSize = +d.hfSize || 10, hfColor = rgb(d.hfColor, '#000000'), hfMargin = d.hfMargin === undefined ? 28 : +d.hfMargin;
  const imgCache = new Map();
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i], po = (doc.pages[i] || {});
    if (po.noDecor || (range && !range.has(i + 1))) continue;
    const cb = page.getCropBox();
    const rot = (((page.getRotation().angle % 360) + 360) % 360);
    const vw = rot % 180 ? cb.height : cb.width, vh = rot % 180 ? cb.width : cb.height;
    // visual (topo-esquerdo da página girada, y para baixo) -> PDF
    const V = (x, y) => {
      let px, py;
      if (rot === 90) { px = y; py = x; } else if (rot === 180) { px = cb.width - x; py = y; } else if (rot === 270) { px = cb.width - y; py = cb.height - x; } else { px = x; py = cb.height - y; }
      return [cb.x + px, cb.y + py];
    };
    if (bg) {
      // cor de fundo: um retângulo desenhado ANTES do conteúdo original (fica atrás de tudo)
      const col = rgb(bg.color);
      const ops = `q ${fillOp(col)} ${N(cb.x)} ${N(cb.y)} ${N(cb.width)} ${N(cb.height)} re f Q\n`;
      const sref = pdfDoc.context.register(pdfDoc.context.flateStream(ops));
      const cur = page.node.get(PDFName.of('Contents'));
      const curObj = cur instanceof PDFRef ? pdfDoc.context.lookup(cur) : cur;
      if (curObj instanceof PDFArray) {
        const arr = pdfDoc.context.obj([sref, ...curObj.asArray()]);
        page.node.set(PDFName.of('Contents'), arr);
      } else if (cur) page.node.set(PDFName.of('Contents'), pdfDoc.context.obj([sref, cur]));
      else page.node.set(PDFName.of('Contents'), sref);
    }
    const fm = new Fm();
    const env = { pdfDoc, page, compress, imgCache };
    if (wm) {
      const ang = +(wm.angle === undefined ? 45 : wm.angle) + rot;
      // posição: center (padrão), top, bottom, left, right, top-left, top-right, bottom-left, bottom-right
      const pos = String(wm.position || 'center');
      const wmMargin = 36;
      const place = (w, h) => {
        const a = ((ang - rot) * Math.PI) / 180;
        const hw = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2;
        const hh = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
        const x = /left/.test(pos) ? wmMargin + hw : /right/.test(pos) ? vw - wmMargin - hw : vw / 2;
        const y = /top/.test(pos) ? wmMargin + hh : /bottom/.test(pos) ? vh - wmMargin - hh : vh / 2;
        return V(x, y);
      };
      fm.add('q'); fm.opacity(wm.opacity === undefined ? 0.15 : wm.opacity);
      if (wm.image) {
        const img = await embedImage(env, wm.image);
        const sc = Math.min(1, ((+wm.scale || 0.7) * Math.min(vw, vh)) / Math.max(img.width, img.height));
        const [cx, cy] = place(img.width * sc, img.height * sc);
        imageOps(fm, img, cx, cy, img.width * sc, img.height * sc, -ang);
      }
      if (wm.text) {
        const txt = cleanText(wm.text).replace(/\n/g, ' ');
        const size = +wm.size || 60;
        const font = await fonts.get('Helvetica', true, false, txt);
        const sf = (s) => fonts.safe(font, s);
        const tw = font.widthOfTextAtSize(sf(txt), size);
        const [cx, cy] = place(tw, size);
        const a = (ang * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
        const vx = -tw / 2, vy = -size * 0.35;
        const col = rgb(wm.color, '#a4133c');
        fm.add(fillOp(col));
        showLine(fm, font, size, sf(txt), cx + vx * c - vy * s, cy + vx * s + vy * c, ang);
      }
      fm.add('Q');
    }
    const tok = (s) => String(s || '').replace(/<<page>>/gi, String(i + (Number.isFinite(+d.pageStart) ? +d.pageStart : 1))).replace(/<<total>>/gi, String(pages.length)).replace(/<<date>>/gi, date).replace(/<<name>>/gi, String(doc.name || ''));
    for (const [where, spec] of [['header', header], ['footer', footer]]) {
      if (!spec) continue;
      for (const pos of ['left', 'center', 'right']) {
        const txt = cleanText(tok(spec[pos])).replace(/\n/g, ' ');
        if (!txt) continue;
        const font = await fonts.get('Helvetica', false, false, txt);
        const sf = (s) => fonts.safe(font, s);
        const tw = font.widthOfTextAtSize(sf(txt), hfSize);
        const vx = pos === 'left' ? hfMargin : pos === 'center' ? (vw - tw) / 2 : vw - hfMargin - tw;
        const vy = where === 'header' ? hfMargin + hfSize * 0.8 : vh - hfMargin;
        const [px, py] = V(vx, vy);
        fm.add('q', fillOp(hfColor));
        showLine(fm, font, hfSize, sf(txt), px, py, rot);
        fm.add('Q');
      }
    }
    const ref = makeForm(pdfDoc.context, fm, [cb.x, cb.y, cb.x + cb.width, cb.y + cb.height], compress);
    const name = page.node.newXObject('Fm', ref);
    page.pushOperators(pushGraphicsState(), drawObject(name), popGraphicsState());
  }
}

// ---------- saída ----------
async function finalize(pdfDoc, options = {}, forceClassic = false) {
  const opts = options || {};
  await pdfDoc.flush();
  collectGarbage(pdfDoc);
  const enc = opts.encrypt && !forceClassic ? opts.encrypt : null;
  if (enc) encryptDocument(pdfDoc, enc);
  const useObjectStreams = opts.compress !== false && !enc && !forceClassic;
  return pdfDoc.save({ useObjectStreams, updateFieldAppearances: false });
}

async function buildPdf(doc, options = {}) {
  const { pdfDoc } = await buildDocument(doc, options);
  return finalize(pdfDoc, options);
}

// Páginas escolhidas (índices 0-based do modelo) em um PDF, ou um PDF por página.
async function extractPages(doc, pages, each, options = {}) {
  const idx = (pages && pages.length ? pages : doc.pages.map((_, i) => i)).filter((i) => doc.pages[i]);
  if (!idx.length) throw new Error('Nenhuma página selecionada.');
  const groups = each ? idx.map((i) => [i]) : [idx];
  const out = [];
  for (const g of groups) out.push(await buildPdf({ ...doc, pages: g.map((i) => doc.pages[i]), decor: doc.decor }, options));
  return out;
}

module.exports = {
  buildPdf, buildDocument, finalize, extractPages, collectGarbage,
  signDigital: (...a) => require('./sign').signDigital(...a),
  verify: (...a) => require('./sign').verify(...a),
  toDocx: (...a) => require('./docx').toDocx(...a),
  loadPdfLib,
  // internos úteis para sign.js
  _internal: { Fm, makeForm, imageOps, wrapText, cleanText, rgb, fillOp, strokeOp, N, dataUrl },
};
