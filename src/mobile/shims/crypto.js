// subconjunto do "crypto" do Node com node-forge: hashes, AES-CBC/ECB e bytes aleatórios (criptografia de PDF, assinatura, hash de imagens)
import forge from 'node-forge';
import { Buffer } from 'buffer';
const bin = (b) => forge.util.createBuffer(Buffer.from(b).toString('binary'));
const fromBin = (s) => Buffer.from(s, 'binary');
const ALG = { md5: 'md5', sha1: 'sha1', sha256: 'sha256', sha384: 'sha384', sha512: 'sha512' };
export function createHash(alg) {
  const a = ALG[String(alg).toLowerCase().replace('-', '')];
  if (!a) throw new Error('Algoritmo de hash não suportado: ' + alg);
  const md = forge.md[a].create();
  const o = { update(d, enc) { md.update(typeof d === 'string' ? (enc === 'hex' ? forge.util.hexToBytes(d) : forge.util.encodeUtf8(d)) : Buffer.from(d).toString('binary')); return o; }, digest(enc) { const raw = md.digest().getBytes(); return enc === 'hex' ? forge.util.bytesToHex(raw) : enc === 'base64' ? forge.util.encode64(raw) : fromBin(raw); } };
  return o;
}
export const randomBytes = (n) => { const b = Buffer.alloc(n); crypto.getRandomValues(b); return b; };
export const randomUUID = () => crypto.randomUUID();
function cipher(kind, algo, key, iv) {
  const m = /^aes-(\d+)-(cbc|ecb)$/.exec(algo);
  if (!m) throw new Error('Cifra não suportada: ' + algo);
  const c = (kind === 'enc' ? forge.cipher.createCipher : forge.cipher.createDecipher)(m[2] === 'cbc' ? 'AES-CBC' : 'AES-ECB', bin(key));
  let pad = true; let started = false; const chunks = [];
  const start = () => { if (started) return; started = true; c.start(m[2] === 'cbc' ? { iv: bin(iv) } : undefined); if (!pad) c.mode.pad = c.mode.unpad = () => true; };
  return {
    setAutoPadding(v) { pad = v !== false; return this; },
    update(d) { start(); c.update(bin(d)); const out = c.output.getBytes(); chunks.push(out); return fromBin(out); },
    final() { start(); const ok = c.finish(); if (!ok) throw new Error('bad decrypt'); return fromBin(c.output.getBytes()); },
  };
}
export const createCipheriv = (a, k, iv) => cipher('enc', a, k, iv);
export const createDecipheriv = (a, k, iv) => cipher('dec', a, k, iv);
export const webcrypto = globalThis.crypto;
export default { createHash, randomBytes, randomUUID, createCipheriv, createDecipheriv, webcrypto };
