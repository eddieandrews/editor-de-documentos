// Assinatura digital (PKCS#7 destacado, estilo Adobe.PPKLite) e verificação de assinaturas.
const forge = require('node-forge');

// ---------- assinar ----------
// args: { doc, options, p12 (Uint8Array|Buffer), password, reason, location, name, contact, page (0-based), rect: {x,y,w,h} | null, appearance: dataURL | null }
async function signDigital(args) {
  const engine = require('./engine');
  const { Fm, makeForm, imageOps, wrapText, cleanText, rgb, N, dataUrl } = engine._internal;
  const { PDFName, PDFArray, PDFDict } = require('pdf-lib');
  const { pdflibAddPlaceholder } = require('@signpdf/placeholder-pdf-lib');
  const { P12Signer } = require('@signpdf/signer-p12');
  const signpdfMod = require('@signpdf/signpdf');
  const signpdf = signpdfMod.default || signpdfMod;

  const { doc, p12, password, reason, location, contact } = args;
  if (!p12 || !p12.length) throw new Error('Escolha o certificado digital (.p12 / .pfx).');
  const p12Buf = Buffer.from(p12);

  // valida o certificado antes de montar o PDF e descobre o nome do assinante
  let cert;
  try {
    const p12Asn1 = forge.asn1.fromDer(forge.util.createBuffer(p12Buf.toString('binary')));
    const p12Obj = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password || '');
    const bags = p12Obj.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
    cert = bags.map((b) => b.cert).find(Boolean);
  } catch (e) {
    if (/password|MAC/i.test(e.message)) throw new Error('Senha do certificado incorreta.');
    throw new Error('Não foi possível ler o certificado digital (esperado um arquivo .p12 ou .pfx).');
  }
  const cn = cert && cert.subject.getField('CN') ? cert.subject.getField('CN').value : '';
  const name = args.name || cn || 'Assinante';

  const { pdfDoc, pages } = await engine.buildDocument(doc, { ...(args.options || {}), encrypt: null });
  const pageIdx = Math.max(0, Math.min(pages.length - 1, args.page | 0));
  const page = pages[pageIdx];
  const cb = page.getCropBox();
  const r = args.rect && args.rect.w > 0 && args.rect.h > 0 ? args.rect : null;
  const x1 = r ? cb.x + r.x : 0, y2 = r ? cb.y + cb.height - r.y : 0;
  const widgetRect = r ? [x1, y2 - r.h, x1 + r.w, y2] : [0, 0, 0, 0];
  const when = new Date();
  pdflibAddPlaceholder({ pdfDoc, pdfPage: page, reason: reason || '', contactInfo: contact || '', name, location: location || '', signingTime: when, signatureLength: 16384, widgetRect, appName: 'Editor de PDF' });

  if (r) {
    // aparência visível: imagem (opcional) + texto
    const fonts = require('./fonts').createFontManager(pdfDoc);
    const dt = `${String(when.getDate()).padStart(2, '0')}/${String(when.getMonth() + 1).padStart(2, '0')}/${when.getFullYear()} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
    const lines = [`Assinado digitalmente por ${name}`, `Data: ${dt}`];
    if (reason) lines.push(`Motivo: ${reason}`);
    if (location) lines.push(`Local: ${location}`);
    const text = lines.join('\n');
    const font = await fonts.get('Helvetica', false, false, text);
    const sf = (s) => fonts.safe(font, s);
    const fm = new Fm();
    let textX = 3, textW = r.w - 6;
    fm.add('q', '1 1 1 rg', `${N(widgetRect[0])} ${N(widgetRect[1])} ${N(r.w)} ${N(r.h)} re f`, '0.55 0.55 0.55 RG 0.75 w', `${N(widgetRect[0] + 0.4)} ${N(widgetRect[1] + 0.4)} ${N(r.w - 0.8)} ${N(r.h - 0.8)} re S`, 'Q');
    if (args.appearance) {
      try {
        const { mime, bytes } = dataUrl(args.appearance);
        const img = /png/.test(mime) ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
        const aw = r.w * 0.4 - 4, ah = r.h - 6;
        const sc = Math.min(aw / img.width, ah / img.height);
        const iw = img.width * sc, ih = img.height * sc;
        imageOps(fm, img, widgetRect[0] + 3 + iw / 2, widgetRect[1] + r.h / 2, iw, ih, 0);
        textX = 3 + iw + 4; textW = r.w - textX - 3;
      } catch { /* aparência inválida: só o texto */ }
    }
    let size = Math.min(10, (r.h - 6) / (lines.length * 1.25));
    let wrapped;
    for (; ; size -= 0.5) {
      wrapped = [];
      for (const l of lines) wrapped.push(...wrapText(font, cleanText(l), size, textW, sf));
      if (size <= 5 || (wrapped.length * size * 1.25 <= r.h - 4)) break;
    }
    const fname = fm.font(font);
    let y = widgetRect[3] - 3 - size;
    fm.add('q 0 0 0 rg');
    for (const l of wrapped) {
      fm.add(`BT /${fname} ${N(size)} Tf 1 0 0 1 ${N(widgetRect[0] + textX)} ${N(y)} Tm ${font.encodeText(sf(l)).toString()} Tj ET`);
      y -= size * 1.25;
    }
    fm.add('Q');
    await pdfDoc.flush();
    const ctx = pdfDoc.context;
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    const widget = annots.lookup(annots.size() - 1, PDFDict);
    const ap = makeForm(ctx, fm, widgetRect, false);
    widget.set(PDFName.of('AP'), ctx.obj({ N: ap }));
  }
  void rgb;

  const bytes = await engine.finalize(pdfDoc, { compress: false }, true);
  let signed;
  try {
    signed = await signpdf.sign(Buffer.from(bytes), new P12Signer(p12Buf, { passphrase: password || '' }), when);
  } catch (e) {
    if (/password|MAC/i.test(e.message)) throw new Error('Senha do certificado incorreta.');
    throw e;
  }
  return new Uint8Array(signed);
}

// ---------- verificar ----------
const OID_HASH = { '1.3.14.3.2.26': 'sha1', '2.16.840.1.101.3.4.2.1': 'sha256', '2.16.840.1.101.3.4.2.2': 'sha384', '2.16.840.1.101.3.4.2.3': 'sha512', '1.2.840.113549.2.5': 'md5' };

function derLen(buf) {
  if (buf[0] !== 0x30) return buf.length;
  if (buf[1] < 0x80) return 2 + buf[1];
  const n = buf[1] & 0x7f;
  let len = 0;
  for (let i = 0; i < n; i++) len = len * 256 + buf[2 + i];
  return 2 + n + len;
}
function pdfString(s) {
  if (!s) return '';
  if (s[0] === '<') {
    const b = Buffer.from(s.slice(1, -1).replace(/\s+/g, ''), 'hex');
    return b[0] === 0xfe && b[1] === 0xff ? Buffer.from(b.subarray(2)).swap16().toString('utf16le') : b.toString('latin1');
  }
  let out = '';
  const body = s.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') { out += c; continue; }
    const n = body[++i];
    if (n === 'n') out += '\n'; else if (n === 'r') out += '\r'; else if (n === 't') out += '\t'; else if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(body[i + 1] || '')) o += body[++i]; out += String.fromCharCode(parseInt(o, 8)); } else out += n;
  }
  if (out.charCodeAt(0) === 0xfe && out.charCodeAt(1) === 0xff) return Buffer.from(out, 'latin1').subarray(2).swap16().toString('utf16le');
  return out;
}
function pdfDateToIso(s) {
  const m = /^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?([Zz]|[+-]\d\d'?(?:\d\d'?)?)?/.exec(s || '');
  if (!m) return null;
  const [, Y, Mo = '01', D = '01', H = '00', Mi = '00', S = '00', tz = 'Z'] = m;
  let off = 'Z';
  if (/^[+-]/.test(tz)) { const d = tz.replace(/'/g, '').match(/^([+-])(\d\d)(\d\d)?/); off = `${d[1]}${d[2]}:${d[3] || '00'}`; }
  const dt = new Date(`${Y}-${Mo}-${D}T${H}:${Mi}:${S}${off}`);
  return isNaN(dt) ? null : dt.toISOString();
}

function verify(data) {
  const buf = Buffer.from(data);
  const txt = buf.toString('latin1');
  const out = [];
  const re = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
  let m;
  while ((m = re.exec(txt))) {
    const br = [+m[1], +m[2], +m[3], +m[4]];
    const res = { name: '', reason: '', location: '', date: null, valid: false, coversWholeDocument: false, digestOk: false, signatureOk: false, signer: '', issuer: '', error: null };
    try {
      res.coversWholeDocument = br[0] === 0 && br[2] + br[3] === buf.length;
      // dicionário da assinatura
      const start = Math.max(txt.lastIndexOf(' obj', m.index), txt.lastIndexOf('\nobj', m.index), 0);
      let end = txt.indexOf('endobj', br[2]); if (end < 0) end = Math.min(txt.length, br[2] + 2000);
      const d = txt.slice(start, br[1]) + txt.slice(br[2], end);
      const get = (k) => { const mm = new RegExp(`/${k}\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[0-9a-fA-F\\s]*>)`).exec(d); return mm ? pdfString(mm[1]) : ''; };
      res.reason = get('Reason'); res.location = get('Location'); res.name = get('Name');
      const mm = /\/M\s*(\((?:\\.|[^\\)])*\))/.exec(d);
      if (mm) res.date = pdfDateToIso(pdfString(mm[1]));
      // /Contents entre os dois intervalos
      const gap = txt.slice(br[0] + br[1], br[2]).trim();
      const hex = /^<([0-9a-fA-F\s]*)>$/.exec(gap);
      if (!hex) throw new Error('Assinatura sem /Contents.');
      const der = Buffer.from(hex[1].replace(/\s+/g, ''), 'hex');
      const sigDer = der.subarray(0, derLen(der));
      const signed = Buffer.concat([buf.subarray(br[0], br[0] + br[1]), buf.subarray(br[2], br[2] + br[3])]);
      const p7 = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(forge.util.createBuffer(sigDer.toString('binary'))));
      const rc = p7.rawCapture;
      const hashAlg = OID_HASH[forge.asn1.derToOid(rc.digestAlgorithm)] || 'sha256';
      const digest = require('node:crypto').createHash(hashAlg).update(signed).digest();
      const attrs = rc.authenticatedAttributes || [];
      let md = null, signingTime = null;
      for (const a of attrs) {
        const oid = forge.asn1.derToOid(a.value[0].value);
        const v = a.value[1].value[0];
        if (oid === '1.2.840.113549.1.9.4') md = Buffer.from(v.value, 'binary');
        if (oid === '1.2.840.113549.1.9.5') signingTime = v.type === forge.asn1.Type.UTCTIME ? forge.asn1.utcTimeToDate(v.value) : forge.asn1.generalizedTimeToDate(v.value);
      }
      res.digestOk = attrs.length ? !!md && md.equals(digest) : false;
      const serial = forge.util.bytesToHex(rc.serialNumber).replace(/^0+/, '');
      const cert = (p7.certificates || []).find((c) => c.serialNumber.replace(/^0+/, '').toLowerCase() === serial.toLowerCase()) || (p7.certificates || [])[0];
      if (cert) {
        const cnf = cert.subject.getField('CN');
        res.signer = cnf ? cnf.value : '';
        const icn = cert.issuer.getField('CN');
        res.issuer = icn ? icn.value : '';
        if (attrs.length) {
          const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attrs);
          const mdf = forge.md[hashAlg].create();
          mdf.update(forge.asn1.toDer(set).getBytes());
          try { res.signatureOk = cert.publicKey.verify(mdf.digest().getBytes(), rc.signature); } catch { res.signatureOk = false; }
        }
      }
      if (!res.date && signingTime) res.date = signingTime.toISOString();
      if (!res.name) res.name = res.signer;
      res.valid = res.digestOk && res.signatureOk;
    } catch (e) { res.error = e.message; res.name = res.name || 'Assinatura'; }
    out.push(res);
  }
  return out;
}

module.exports = { signDigital, verify };
