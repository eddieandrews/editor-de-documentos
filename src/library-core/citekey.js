// Geração de citeKey estável: autor + ano + primeira palavra significativa do título (ex.: silva2021aprendizado).
'use strict';
const { asciiLower, yearOf } = require('./identifiers');

const STOP = new Set(('a o as os um uma uns umas de do da dos das em no na nos nas por para com sem sobre entre e ou que ao aos the an of and or in on at to for from with without by as is are be its into their this that les la le el los las un une del des et y en sur sous pour dans').split(' '));

function firstAuthorKey(item) {
  const a = (item.author && item.author[0]) || (item.editor && item.editor[0]);
  if (!a) return '';
  const raw = a.family || a.literal || a.given || '';
  const w = asciiLower(raw).replace(/[^a-z0-9\s]/g, '').trim();
  if (a.literal && !a.family) return (w.split(/\s+/)[0] || '');
  return w.replace(/\s+/g, '');
}
function titleWord(title) {
  const words = asciiLower(title).replace(/<[^>]+>/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
  return words.find((w) => w.length > 2 && !STOP.has(w)) || words.find((w) => !STOP.has(w)) || words[0] || '';
}
function baseCiteKey(item) {
  const au = firstAuthorKey(item) || 'anon';
  const y = yearOf(item.issued);
  return au + (y || 'sd') + titleWord(item.title || '');
}
// exists(key) -> bool. Acrescenta a, b, c... até ficar único.
function makeCiteKey(item, exists) {
  const base = baseCiteKey(item);
  if (!exists(base)) return base;
  for (let i = 0; i < 26; i++) { const k = base + String.fromCharCode(97 + i); if (!exists(k)) return k; }
  for (let n = 2; ; n++) { const k = base + n; if (!exists(k)) return k; }
}
const validCiteKey = (k) => /^[A-Za-z0-9_:.\-+/]+$/.test(String(k || ''));

module.exports = { makeCiteKey, baseCiteKey, validCiteKey };
