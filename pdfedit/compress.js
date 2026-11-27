// Compactação de PDF: reamostra/recodifica imagens (JPEG e RGB/cinza "cru" Flate), remove miniaturas, metadados XMP e
// objetos sem referência, e grava com object streams. A recodificação de pixels é injetada (`recode`), de modo que o
// módulo é testável em Node puro; no Electron o callback usa nativeImage (ver ipc-compress.js).
const zlib = require('zlib');
const {
  PDFDocument, PDFName, PDFRef, PDFDict, PDFArray, PDFStream, PDFRawStream, PDFNumber,
} = require('pdf-lib');

const QUALITY = {
  high: { jpeg: 85, maxDpi: 220 },
  medium: { jpeg: 68, maxDpi: 150 },
  low: { jpeg: 45, maxDpi: 96 },
};
const N = (s) => PDFName.of(s);

function nameOf(v) { return v instanceof PDFName ? v.decodeText() : null; }
function filtersOf(stream) {
  const f = stream.dict.lookup(N('Filter'));
  if (!f) return [];
  if (f instanceof PDFArray) return f.asArray().map((x) => nameOf(stream.dict.context.lookup(x)));
  return [nameOf(f)];
}
const num = (v, d = 0) => (v instanceof PDFNumber ? v.asNumber() : d);

// ---- tamanho de exibição das imagens (pontos) a partir dos content streams ----
function mul(m, n) { return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]; }

function contentText(ctx, page) {
  const c = page.node.lookup(N('Contents'));
  const parts = [];
  const add = (s) => {
    if (!(s instanceof PDFRawStream) && !(s instanceof PDFStream)) return;
    try {
      const fl = filtersOf(s);
      let buf = Buffer.from(s.getContents());
      if (fl.length === 1 && fl[0] === 'FlateDecode') buf = zlib.inflateSync(buf);
      else if (fl.length) return;
      parts.push(buf.toString('latin1'));
    } catch { /* stream ilegível */ }
  };
  if (c instanceof PDFArray) for (let i = 0; i < c.size(); i++) add(ctx.lookup(c.get(i)));
  else add(c);
  return parts.join('\n');
}

// devolve Map(tag da imagem -> { w, h } maiores dimensões exibidas em pontos)
function displaySizes(doc) {
  const ctx = doc.context;
  const out = new Map();
  for (const page of doc.getPages()) {
    let res = page.node.lookup(N('Resources'));
    if (!(res instanceof PDFDict)) { const r = page.node.Resources?.(); res = r instanceof PDFDict ? r : null; }
    const xo = res?.lookup(N('XObject'));
    if (!(xo instanceof PDFDict)) continue;
    const refs = new Map();
    for (const [k, v] of xo.entries()) if (v instanceof PDFRef) refs.set(k.decodeText(), v);
    if (!refs.size) continue;
    const text = contentText(ctx, page).replace(/BI[\s\S]*?\sEI(?=\s)/g, ' ');
    const re = /(-?\d*\.?\d+(?:\s+-?\d*\.?\d+){5})\s+cm\b|(?:^|\s)q(?=\s)|(?:^|\s)Q(?=\s)|\/([^\s/<>[\]()]+)\s+Do\b/g;
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    let m;
    while ((m = re.exec(text))) {
      if (m[1]) ctm = mul(m[1].trim().split(/\s+/).map(Number), ctm);
      else if (m[2]) {
        const ref = refs.get(m[2].replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))));
        if (!ref) continue;
        const w = Math.hypot(ctm[0], ctm[1]); const hh = Math.hypot(ctm[2], ctm[3]);
        const cur = out.get(ref.tag) || { w: 0, h: 0 };
        out.set(ref.tag, { w: Math.max(cur.w, w), h: Math.max(cur.h, hh) });
      } else if (/q$/.test(m[0])) stack.push(ctm);
      else if (/Q$/.test(m[0])) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    }
  }
  return out;
}

function collectGarbage(doc) {
  const ctx = doc.context;
  const seen = new Set();
  const stack = [ctx.trailerInfo.Root, ctx.trailerInfo.Info, ctx.trailerInfo.Encrypt].filter(Boolean);
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PDFRef) { if (seen.has(o.tag)) continue; seen.add(o.tag); stack.push(ctx.lookup(o)); } else if (o instanceof PDFDict) { for (const v of o.values()) stack.push(v); } else if (o instanceof PDFArray) { for (let i = 0; i < o.size(); i++) stack.push(o.get(i)); } else if (o instanceof PDFStream) stack.push(o.dict);
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
}

/**
 * compressPdf(bytes, { quality: 'high'|'medium'|'low', jpegQuality, maxDpi, recode, removeMetadata = true })
 * recode(img) -> { data: Uint8Array (JPEG), width, height } | null, com
 *   img = { kind: 'jpeg'|'raw', data, width, height, comps, targetWidth, targetHeight, quality }
 * Devolve { bytes, before, after, images, recoded, saved }. Se não houver ganho, devolve os bytes originais.
 */
async function compressPdf(bytes, opts = {}) {
  const q = QUALITY[opts.quality] || QUALITY.medium;
  const jpegQ = opts.jpegQuality || q.jpeg;
  const maxDpi = opts.maxDpi || q.maxDpi;
  const before = bytes.length;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: false });
  const ctx = doc.context;
  const sizes = displaySizes(doc);
  let images = 0; let recoded = 0;

  if (opts.recode) {
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream) && !(obj instanceof PDFStream)) continue;
      const d = obj.dict;
      if (nameOf(d.lookup(N('Subtype'))) !== 'Image') continue;
      images++;
      if (d.has(N('Mask')) || d.lookup(N('ImageMask'))?.toString() === 'true') continue;
      const width = num(d.lookup(N('Width'))); const height = num(d.lookup(N('Height')));
      if (!width || !height || width * height < 10000) continue;
      const fl = filtersOf(obj);
      const cs = d.lookup(N('ColorSpace'));
      const csName = nameOf(cs) || (cs instanceof PDFArray ? nameOf(ctx.lookup(cs.get(0))) : null);
      let kind = null; let comps = 3; let data = null;
      if (fl.length === 1 && fl[0] === 'DCTDecode') {
        kind = 'jpeg'; data = obj.getContents();
        comps = csName === 'DeviceGray' ? 1 : csName === 'DeviceCMYK' ? 4 : 3;
        if (csName === 'ICCBased' || csName === 'CalRGB') comps = 3;
        if (comps === 4 || d.has(N('Decode'))) continue;
      } else if (fl.length === 1 && fl[0] === 'FlateDecode' && num(d.lookup(N('BitsPerComponent'))) === 8 && (csName === 'DeviceRGB' || csName === 'DeviceGray')) {
        const dp = d.lookup(N('DecodeParms'));
        const pred = dp instanceof PDFDict ? num(dp.lookup(N('Predictor')), 1) : 1;
        if (pred !== 1 || d.has(N('Decode'))) continue;
        comps = csName === 'DeviceGray' ? 1 : 3;
        try { data = zlib.inflateSync(Buffer.from(obj.getContents())); } catch { continue; }
        if (data.length < width * height * comps) continue;
        kind = 'raw';
      } else continue;
      const disp = sizes.get(ref.tag);
      let tw = width; let th = height;
      if (disp && disp.w > 0 && disp.h > 0) {
        const maxW = Math.max(16, Math.ceil((disp.w / 72) * maxDpi)); const maxH = Math.max(16, Math.ceil((disp.h / 72) * maxDpi));
        const k = Math.min(1, maxW / width, maxH / height);
        if (k < 0.95) { tw = Math.max(1, Math.round(width * k)); th = Math.max(1, Math.round(height * k)); }
      }
      let r = null;
      try { r = await opts.recode({ kind, data, width, height, comps, targetWidth: tw, targetHeight: th, quality: jpegQ }); } catch { r = null; }
      if (!r || !r.data) continue;
      const old = kind === 'jpeg' ? data.length : obj.getContents().length;
      if (r.data.length >= old * 0.95) continue;
      const nd = PDFDict.withContext(ctx);
      for (const [k, v] of d.entries()) nd.set(k, v);
      nd.set(N('Width'), PDFNumber.of(r.width)); nd.set(N('Height'), PDFNumber.of(r.height));
      nd.set(N('Filter'), N('DCTDecode')); nd.set(N('BitsPerComponent'), PDFNumber.of(8)); nd.delete(N('DecodeParms')); nd.delete(N('Length'));
      if (comps === 1) nd.set(N('ColorSpace'), N('DeviceRGB'));
      ctx.assign(ref, PDFRawStream.of(nd, r.data));
      recoded++;
    }
  }

  if (opts.removeMetadata !== false) {
    doc.catalog.delete(N('Metadata'));
    doc.catalog.delete(N('PieceInfo'));
    for (const page of doc.getPages()) { page.node.delete(N('Thumb')); page.node.delete(N('PieceInfo')); page.node.delete(N('Metadata')); }
  }
  collectGarbage(doc);
  const out = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  if (out.length >= before) return { bytes, before, after: before, images, recoded, saved: 0, noGain: true };
  return { bytes: out, before, after: out.length, images, recoded, saved: before - out.length };
}

module.exports = { compressPdf, QUALITY };
