// Criptografia do PDF (Standard Security Handler): criptografar (AES-128 / AES-256) e abrir PDFs protegidos
// (RC4 40/128, AES-128, AES-256). O pdf-lib não faz nenhum dos dois, então isto trabalha no nível dos objetos dele:
//  - descriptografar: um gancho no parser troca strings e streams de cada objeto indireto antes de o pdf-lib usá-los
//  - criptografar: antes de salvar, strings e streams de todos os objetos viram dados criptografados
const crypto = require('node:crypto');

const PAD = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex');

const md5 = (...b) => crypto.createHash('md5').update(Buffer.concat(b.map((x) => Buffer.from(x)))).digest();
const sha = (alg, ...b) => crypto.createHash(alg).update(Buffer.concat(b.map((x) => Buffer.from(x)))).digest();

function rc4(key, data) {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  const out = Buffer.alloc(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]];
    out[n] = data[n] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}
const xorKey = (key, n) => Buffer.from(key.map((b) => b ^ n));

function aesCbcEncrypt(key, iv, data, pad = true) {
  const c = crypto.createCipheriv(`aes-${key.length * 8}-cbc`, key, iv); c.setAutoPadding(pad);
  return Buffer.concat([c.update(data), c.final()]);
}
function aesCbcDecrypt(key, iv, data, pad = true) {
  const c = crypto.createDecipheriv(`aes-${key.length * 8}-cbc`, key, iv); c.setAutoPadding(pad);
  return Buffer.concat([c.update(data), c.final()]);
}

// ---------- senhas ----------
const pwLatin = (pw) => { const b = (Buffer.isBuffer(pw) ? pw : Buffer.from(String(pw || ''), 'latin1')).subarray(0, 32); return Buffer.concat([b, PAD]).subarray(0, 32); };
const pwUtf8 = (pw) => Buffer.from(String(pw || ''), 'utf8').subarray(0, 127);

// Algoritmo 2.B (revisão 6)
function hash2B(pw, salt, udata) {
  let k = sha('sha256', pw, salt, udata);
  let e = Buffer.alloc(0);
  for (let i = 0; i < 64 || e[e.length - 1] > i - 32; i++) {
    const k1 = Buffer.concat(Array(64).fill(Buffer.concat([pw, k, udata])));
    e = aesCbcEncrypt(k.subarray(0, 16), k.subarray(16, 32), k1, false);
    let m = 0; for (let j = 0; j < 16; j++) m += e[j];
    k = sha(['sha256', 'sha384', 'sha512'][m % 3], e);
  }
  return k.subarray(0, 32);
}
const hashR5 = (pw, salt, udata) => sha('sha256', pw, salt, udata);

// ---------- chave (R2-R4) ----------
function fileKeyLegacy(pw, enc) {
  const n = enc.R === 2 ? 5 : enc.keyBytes;
  const parts = [pwLatin(pw), enc.O, Buffer.from([enc.P & 255, (enc.P >> 8) & 255, (enc.P >> 16) & 255, (enc.P >> 24) & 255]), enc.id0];
  if (enc.R >= 4 && !enc.encryptMetadata) parts.push(Buffer.from([255, 255, 255, 255]));
  let h = md5(...parts);
  if (enc.R >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n));
  return h.subarray(0, n);
}
function computeU(key, enc) {
  if (enc.R === 2) return rc4(key, PAD);
  let x = rc4(key, md5(PAD, enc.id0));
  for (let i = 1; i <= 19; i++) x = rc4(xorKey(key, i), x);
  return Buffer.concat([x, Buffer.alloc(16)]);
}
function ownerKey(ownerPw, enc) {
  let h = md5(pwLatin(ownerPw));
  if (enc.R >= 3) for (let i = 0; i < 50; i++) h = md5(h);
  return h.subarray(0, enc.R === 2 ? 5 : enc.keyBytes);
}
function userPwFromOwner(ownerPw, enc) {
  const k = ownerKey(ownerPw, enc);
  let x = enc.O;
  if (enc.R === 2) return rc4(k, x);
  for (let i = 19; i >= 0; i--) x = rc4(xorKey(k, i), x);
  return x;
}
function checkUserLegacy(pw, enc) {
  const key = fileKeyLegacy(pw, enc);
  const u = computeU(key, enc);
  const len = enc.R === 2 ? 32 : 16;
  return u.subarray(0, len).equals(enc.U.subarray(0, len)) ? key : null;
}

// ---------- análise do dicionário /Encrypt ----------
// enc = { V, R, P, O, U, OE, UE, keyBytes, method: 'RC4'|'AESV2'|'AESV3'|'None', id0, encryptMetadata }
function parseEncryptInfo(d, id0) {
  const V = d.V || 0, R = d.R || 2;
  const enc = { V, R, P: d.P | 0, O: d.O, U: d.U, OE: d.OE, UE: d.UE, id0: id0 || Buffer.alloc(0), encryptMetadata: d.EncryptMetadata !== false, method: 'RC4', stmMethod: 'RC4', strMethod: 'RC4' };
  enc.keyBytes = V === 1 ? 5 : V >= 5 ? 32 : Math.max(5, Math.min(16, Math.floor((d.Length || 40) / 8)));
  if (V >= 4) {
    const cf = d.CF || {};
    const m = (name) => { if (!name || name === 'Identity') return 'None'; const f = cf[name] || {}; return f.CFM === 'AESV2' ? 'AESV2' : f.CFM === 'AESV3' ? 'AESV3' : f.CFM === 'V2' ? 'RC4' : 'None'; };
    enc.stmMethod = m(d.StmF); enc.strMethod = m(d.StrF);
    if (V === 4) enc.keyBytes = 16;
  } else enc.stmMethod = enc.strMethod = 'RC4';
  return enc;
}

// Devolve a chave de arquivo se a senha (de usuário ou de proprietário) confere; senão null.
function authenticate(enc, password) {
  const pw = password || '';
  if (enc.R >= 5) {
    const h = enc.R === 5 ? hashR5 : hash2B;
    const p = pwUtf8(pw);
    const U = enc.U, O = enc.O;
    if (h(p, U.subarray(32, 40), Buffer.alloc(0)).equals(U.subarray(0, 32))) {
      const ik = h(p, U.subarray(40, 48), Buffer.alloc(0));
      return aesCbcDecrypt(ik, Buffer.alloc(16), enc.UE.subarray(0, 32), false);
    }
    const U48 = U.subarray(0, 48);
    if (h(p, O.subarray(32, 40), U48).equals(O.subarray(0, 32))) {
      const ik = h(p, O.subarray(40, 48), U48);
      return aesCbcDecrypt(ik, Buffer.alloc(16), enc.OE.subarray(0, 32), false);
    }
    return null;
  }
  const k = checkUserLegacy(pw, enc);
  if (k) return k;
  return checkUserLegacy(userPwFromOwner(pw, enc), enc);
}

// ---------- criptografia de objetos ----------
function objKey(fileKey, num, gen, aes) {
  const ext = Buffer.from([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255]);
  const parts = [fileKey, ext];
  if (aes) parts.push(Buffer.from('sAlT'));
  return md5(...parts).subarray(0, Math.min(fileKey.length + 5, 16));
}
function makeCipher(enc, fileKey) {
  const run = (method, decrypt) => (num, gen, data) => {
    data = Buffer.from(data);
    if (method === 'None') return data;
    if (method === 'RC4') return rc4(objKey(fileKey, num, gen, false), data);
    const key = method === 'AESV3' ? fileKey : objKey(fileKey, num, gen, true);
    if (decrypt) {
      if (data.length < 32) return Buffer.alloc(0);
      const body = data.subarray(16, data.length - (data.length - 16) % 16);
      try { return aesCbcDecrypt(key, data.subarray(0, 16), body, true); } catch { return aesCbcDecrypt(key, data.subarray(0, 16), body, false); }
    }
    const iv = crypto.randomBytes(16);
    return Buffer.concat([iv, aesCbcEncrypt(key, iv, data, true)]);
  };
  return {
    decStr: run(enc.strMethod, true), decStm: run(enc.stmMethod, true),
    encStr: run(enc.strMethod, false), encStm: run(enc.stmMethod, false),
  };
}

// ---------- integração com o pdf-lib ----------
let PL = null;
const pl = () => PL || (PL = require('pdf-lib'));

// converte o dicionário /Encrypt do pdf-lib num objeto JS simples
function dictToJs(dict, ctx) {
  const { PDFName, PDFNumber, PDFString, PDFHexString, PDFBool, PDFDict, PDFArray, PDFRef } = pl();
  const conv = (o) => {
    if (o instanceof PDFRef) o = ctx.lookup(o);
    if (o instanceof PDFName) return o.decodeText();
    if (o instanceof PDFNumber) return o.asNumber();
    if (o instanceof PDFBool) return o === PDFBool.True;
    if (o instanceof PDFString || o instanceof PDFHexString) return Buffer.from(o.asBytes());
    if (o instanceof PDFArray) return o.asArray().map(conv);
    if (o instanceof PDFDict) { const r = {}; for (const [k, v] of o.entries()) r[k.decodeText()] = conv(v); return r; }
    return undefined;
  };
  return conv(dict);
}

// Procura o /Encrypt e o /ID nos bytes (a tabela de referências e o trailer não são criptografados).
function sniffEncrypt(bytes) {
  const { PDFObjectParser, PDFContext } = pl();
  const txt = Buffer.from(bytes).toString('latin1');
  let m, last = null;
  const re = /\/Encrypt\s*(\d+)\s+(\d+)\s+R/g;
  while ((m = re.exec(txt))) last = { num: +m[1], gen: +m[2] };
  let dictPos = -1, ref = null;
  if (last) {
    ref = last;
    const reObj = new RegExp(`(?:^|[\\r\\n\\s>])${last.num}\\s+${last.gen}\\s+obj`, 'g');
    let mm, pos = -1;
    while ((mm = reObj.exec(txt))) pos = mm.index + mm[0].length;
    if (pos < 0) return null;
    dictPos = pos;
  } else {
    const di = txt.lastIndexOf('/Encrypt');
    if (di < 0) return null;
    const after = /\/Encrypt\s*(?=<<)/g; after.lastIndex = di;
    const mm = after.exec(txt);
    if (!mm) return null;
    dictPos = mm.index + mm[0].length;
  }
  const ctx = PDFContext.create();
  const parser = PDFObjectParser.forBytes(Buffer.from(bytes).subarray(dictPos), ctx);
  const d = parser.parseObject();
  const info = dictToJs(d, ctx);
  const idm = /\/ID\s*\[\s*<([0-9a-fA-F\s]*)>/.exec(txt);
  const id0 = idm ? Buffer.from(idm[1].replace(/\s+/g, ''), 'hex') : Buffer.alloc(0);
  return { ref, info, id0 };
}

function isEncrypted(bytes) {
  const txt = Buffer.from(bytes).toString('latin1');
  return /\/Encrypt\b/.test(txt) && !!sniffEncrypt(bytes);
}

let lock = Promise.resolve();
let activeDec = null;
let patched = false;

function walkReplace(obj, fn) {
  const { PDFDict, PDFArray, PDFString, PDFHexString, PDFHexString: HS } = pl();
  const one = (v) => {
    if (v instanceof PDFString || v instanceof PDFHexString) return HS.of(fn(Buffer.from(v.asBytes())).toString('hex'));
    if (v instanceof PDFDict) { for (const [k, x] of v.entries()) { const r = one(x); if (r !== x) v.set(k, r); } return v; }
    if (v instanceof PDFArray) { for (let i = 0; i < v.size(); i++) { const x = v.get(i); const r = one(x); if (r !== x) v.set(i, r); } return v; }
    return v;
  };
  return one(obj);
}

function patchParser() {
  if (patched) return;
  patched = true;
  const { PDFParser, PDFRawStream, PDFName, PDFObjectStreamParser } = pl();
  const XRefParser = require('pdf-lib/cjs/core/parser/PDFXRefStreamParser').default;
  const proto = PDFParser.prototype;
  const orig = proto.parseIndirectObject;
  proto.parseIndirectObject = async function () {
    if (!activeDec) return orig.call(this);
    const dec = activeDec;
    const ref = this.parseIndirectObjectHeader();
    this.skipWhitespaceAndComments();
    let object = this.parseObject();
    this.skipWhitespaceAndComments();
    this.matchKeyword(require('pdf-lib/cjs/core/syntax/Keywords').Keywords.endobj);
    const isEncDict = dec.ref && ref.objectNumber === dec.ref.num;
    if (!isEncDict) {
      const num = ref.objectNumber, gen = ref.generationNumber;
      const type = object instanceof PDFRawStream ? object.dict.lookup(PDFName.of('Type')) : null;
      if (object instanceof PDFRawStream) {
        walkReplace(object.dict, (b) => dec.cipher.decStr(num, gen, b));
        const skip = type === PDFName.of('XRef') || (type === PDFName.of('Metadata') && !dec.enc.encryptMetadata) || hasIdentityCrypt(object.dict);
        if (!skip) object = PDFRawStream.of(object.dict, new Uint8Array(dec.cipher.decStm(num, gen, object.contents)));
      } else {
        object = walkReplace(object, (b) => dec.cipher.decStr(num, gen, b));
      }
    }
    if (object instanceof PDFRawStream && object.dict.lookup(PDFName.of('Type')) === PDFName.of('ObjStm')) {
      await PDFObjectStreamParser.forStream(object, this.shouldWaitForTick).parseIntoContext();
    } else if (object instanceof PDFRawStream && object.dict.lookup(PDFName.of('Type')) === PDFName.of('XRef')) {
      XRefParser.forStream(object).parseIntoContext();
    } else this.context.assign(ref, object);
    return ref;
  };
  function hasIdentityCrypt(dict) {
    const f = dict.lookup(PDFName.of('Filter'));
    const s = f && f.toString();
    return !!s && /\/Crypt/.test(s);
  }
}

// Carrega um PDF (criptografado ou não) com o pdf-lib. Erros: 'SENHA:' (precisa de senha), 'Senha incorreta.'
async function loadPdfLib(bytes, password, loadOpts = {}) {
  const { PDFDocument, PDFName } = pl();
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const info = isEncrypted(u8) ? sniffEncrypt(u8) : null;
  if (!info) return PDFDocument.load(u8, { ignoreEncryption: false, ...loadOpts });
  const enc = parseEncryptInfo(info.info, info.id0);
  if (info.info.Filter && info.info.Filter !== 'Standard') throw new Error('Este PDF usa um tipo de proteção não suportado.');
  const key = authenticate(enc, password || '');
  if (!key) throw new Error(password ? 'Senha incorreta.' : 'SENHA: este PDF está protegido por senha.');
  patchParser();
  const run = async () => {
    activeDec = { enc, cipher: makeCipher(enc, key), ref: info.ref };
    try {
      const d = await PDFDocument.load(u8, { ignoreEncryption: true, ...loadOpts });
      // o documento aberto já está em claro: remove o /Encrypt para que ele não seja gravado de volta
      d.context.trailerInfo.Encrypt = undefined;
      if (info.ref) d.context.delete(require('pdf-lib').PDFRef.of(info.ref.num, info.ref.gen));
      d.isEncrypted = false;
      return d;
    } finally { activeDec = null; }
  };
  const p = lock.then(run, run);
  lock = p.catch(() => {});
  return p;
}

// ---------- criptografar ----------
function permBits(p = {}) {
  const on = (k) => p[k] !== false;
  let bits = 0xFFFFF0C0 | 0; // bits reservados
  if (on('print')) bits |= 4 | 2048;
  if (on('modify')) bits |= 8 | 1024;
  if (on('copy')) bits |= 16;
  if (on('annotate')) bits |= 32;
  if (on('fillForms')) bits |= 256;
  bits |= 512; // leitura por tecnologias assistivas
  return bits | 0;
}

// Criptografa o documento do pdf-lib (precisa ser salvo SEM object streams e com os campos já atualizados).
// opts: { userPassword, ownerPassword, permissions, algorithm: 'aes256' (padrão) | 'aes128' }
function encryptDocument(pdfDoc, opts = {}) {
  const { PDFName, PDFNumber, PDFHexString, PDFRawStream, PDFStream, PDFRef } = pl();
  const ctx = pdfDoc.context;
  const alg = ['aes128', 'rc4-128', 'rc4-40'].includes(opts.algorithm) ? opts.algorithm : 'aes256'; // rc4-* só existem para testes de compatibilidade
  const userPw = opts.userPassword || '';
  const ownerPw = opts.ownerPassword || crypto.randomBytes(12).toString('hex');
  const P = permBits(opts.permissions);
  const id0 = crypto.randomBytes(16), id1 = crypto.randomBytes(16);
  let fileKey, dict;
  if (alg === 'aes256') {
    fileKey = crypto.randomBytes(32);
    const up = pwUtf8(userPw), op = pwUtf8(ownerPw);
    const vs = crypto.randomBytes(8), ks = crypto.randomBytes(8);
    const U = Buffer.concat([hash2B(up, vs, Buffer.alloc(0)), vs, ks]);
    const UE = aesCbcEncrypt(hash2B(up, ks, Buffer.alloc(0)), Buffer.alloc(16), fileKey, false);
    const ovs = crypto.randomBytes(8), oks = crypto.randomBytes(8);
    const O = Buffer.concat([hash2B(op, ovs, U), ovs, oks]);
    const OE = aesCbcEncrypt(hash2B(op, oks, U), Buffer.alloc(16), fileKey, false);
    const perms = Buffer.concat([Buffer.from([P & 255, (P >> 8) & 255, (P >> 16) & 255, (P >> 24) & 255, 255, 255, 255, 255, 0x54, 0x61, 0x64, 0x62]), crypto.randomBytes(4)]);
    const ec = crypto.createCipheriv('aes-256-ecb', fileKey, null); ec.setAutoPadding(false);
    const Perms = Buffer.concat([ec.update(perms), ec.final()]);
    dict = ctx.obj({
      Filter: 'Standard', V: 5, R: 6, Length: 256, P,
      O: PDFHexString.of(O.toString('hex')), U: PDFHexString.of(U.toString('hex')),
      OE: PDFHexString.of(OE.toString('hex')), UE: PDFHexString.of(UE.toString('hex')), Perms: PDFHexString.of(Perms.toString('hex')),
      CF: { StdCF: { AuthEvent: 'DocOpen', CFM: 'AESV3', Length: 32 } }, StmF: 'StdCF', StrF: 'StdCF',
    });
  } else {
    const R = alg === 'aes128' ? 4 : alg === 'rc4-128' ? 3 : 2;
    const enc = { R, keyBytes: R === 2 ? 5 : 16, P, id0, encryptMetadata: true };
    const ok = ownerKey(ownerPw, enc);
    let O = rc4(ok, pwLatin(userPw));
    if (R >= 3) for (let i = 1; i <= 19; i++) O = rc4(xorKey(ok, i), O);
    enc.O = O;
    fileKey = fileKeyLegacy(userPw, enc);
    const U = computeU(fileKey, enc);
    dict = ctx.obj({
      Filter: 'Standard', V: R === 4 ? 4 : R === 3 ? 2 : 1, R, Length: R === 2 ? 40 : 128, P,
      O: PDFHexString.of(O.toString('hex')), U: PDFHexString.of(U.toString('hex')),
      ...(R === 4 ? { CF: { StdCF: { AuthEvent: 'DocOpen', CFM: 'AESV2', Length: 16 } }, StmF: 'StdCF', StrF: 'StdCF' } : {}),
    });
  }
  const method = alg === 'aes256' ? 'AESV3' : alg === 'aes128' ? 'AESV2' : 'RC4';
  const cipher = makeCipher({ strMethod: method, stmMethod: method }, fileKey);
  const encRef = ctx.register(dict);
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (ref === encRef) continue;
    const num = ref.objectNumber, gen = ref.generationNumber;
    if (obj instanceof PDFStream) {
      walkReplace(obj.dict, (b) => cipher.encStr(num, gen, b));
      if (typeof obj.updateDict === 'function') obj.updateDict();
      const plain = obj.getContents();
      const raw = PDFRawStream.of(obj.dict, new Uint8Array(cipher.encStm(num, gen, plain)));
      ctx.assign(ref, raw);
    } else {
      const r = walkReplace(obj, (b) => cipher.encStr(num, gen, b));
      if (r !== obj) ctx.assign(ref, r);
    }
  }
  ctx.trailerInfo.Encrypt = encRef;
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id0.toString('hex')), PDFHexString.of(id1.toString('hex'))]);
}

module.exports = { loadPdfLib, encryptDocument, isEncrypted, sniffEncrypt, parseEncryptInfo, authenticate, permBits };
