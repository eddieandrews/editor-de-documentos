// Detecção e normalização de identificadores (DOI, arXiv, ISBN, PMID, URL), datas e títulos.
// CommonJS sem dependências: usado pelo processo principal (library/) e empacotável no renderer.
'use strict';

const stripDiacritics = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const asciiLower = (s) => stripDiacritics(s).toLowerCase();
// título normalizado para deduplicação: sem acentos, minúsculas, só letras e números
const normTitle = (s) => asciiLower(s).replace(/<[^>]+>/g, ' ').replace(/[^a-z0-9]+/g, '');

function cleanTrailing(s) {
  let v = String(s).replace(/[\s"'<>]+$/g, '');
  for (;;) {
    const before = v;
    v = v.replace(/[.,;:!?]+$/, '');
    for (const [o, c] of [['(', ')'], ['[', ']'], ['{', '}']]) {
      if (v.endsWith(c) && (v.split(c).length > v.split(o).length)) v = v.slice(0, -1);
    }
    if (v === before) return v;
  }
}

function normalizeDoi(s) {
  if (!s) return '';
  let v = String(s).trim();
  try { if (/%2F/i.test(v)) v = decodeURIComponent(v); } catch { /* mantém */ }
  v = v.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '');
  const m = v.match(/10\.\d{4,9}\/[^\s"<>]+/);
  return m ? cleanTrailing(m[0]).toLowerCase() : '';
}

function isbnChecksumOk(d) {
  if (d.length === 10) {
    let sum = 0;
    for (let i = 0; i < 10; i++) { const c = d[i]; const v = c === 'X' ? 10 : Number(c); if (Number.isNaN(v) || (c === 'X' && i !== 9)) return false; sum += v * (10 - i); }
    return sum % 11 === 0;
  }
  if (d.length === 13) {
    if (!/^\d{13}$/.test(d)) return false;
    let sum = 0;
    for (let i = 0; i < 13; i++) sum += Number(d[i]) * (i % 2 ? 3 : 1);
    return sum % 10 === 0;
  }
  return false;
}
function isbn10to13(d) {
  const core = '978' + d.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 ? 3 : 1);
  return core + ((10 - (sum % 10)) % 10);
}
// devolve ISBN-13 sem hífens (ou '' se inválido)
function normalizeIsbn(s) {
  const d = String(s || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (!isbnChecksumOk(d)) return '';
  return d.length === 10 ? isbn10to13(d) : d;
}
function normalizeArxiv(s) {
  const m = String(s || '').match(/(?:arxiv:\s*|arxiv\.org\/(?:abs|pdf)\/)?(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[A-Za-z]{2})?\/\d{7}(?:v\d+)?)/i);
  return m ? m[1].replace(/\.pdf$/i, '') : '';
}

// Procura identificadores num texto colado. Retorna [{ type, value }] em ordem de prioridade.
function detect(text) {
  const t = String(text || '').trim();
  const out = [];
  const seen = new Set();
  const push = (type, value) => { if (value && !seen.has(type + value)) { seen.add(type + value); out.push({ type, value }); } };
  for (const m of t.matchAll(/10\.\d{4,9}\/[^\s"<>]+/g)) push('doi', normalizeDoi(m[0]));
  for (const m of t.matchAll(/arxiv(?:\.org\/(?:abs|pdf)\/|:\s*)\s*(\d{4}\.\d{4,5}(?:v\d+)?|[a-z-]+(?:\.[A-Za-z]{2})?\/\d{7}(?:v\d+)?)/gi)) push('arxiv', m[1].replace(/\.pdf$/i, ''));
  if (/^\d{4}\.\d{4,5}(v\d+)?$/.test(t)) push('arxiv', t);
  for (const m of t.matchAll(/(?:^|[^0-9A-Za-z])((?:97[89][- ]?)?\d(?:[- ]?\d){8}[- ]?[\dXx])(?![0-9A-Za-z])/g)) { const v = normalizeIsbn(m[1]); if (v) push('isbn', v); }
  for (const m of t.matchAll(/pmid:?\s*(\d{3,9})/gi)) push('pmid', m[1]);
  if (/^\d{5,8}$/.test(t) && !out.length) push('pmid', t);
  for (const m of t.matchAll(/https?:\/\/[^\s"<>]+/g)) { const u = cleanTrailing(m[0]); if (!/doi\.org|arxiv\.org/i.test(u)) push('url', u); }
  return out;
}

// "2021", "2021-03", "2021-03-15", "15/03/2021", "March 2021", "Mar 15, 2021" -> { 'date-parts': [[y,m,d]] }
const MONTHS = { jan: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, out: 10, oct: 10, nov: 11, dez: 12, dec: 12 };
function monthNumber(s) {
  const k = asciiLower(s).replace(/[^a-z]/g, '').slice(0, 3);
  return MONTHS[k] || 0;
}
function parseDate(input) {
  if (input == null || input === '') return null;
  if (typeof input === 'object') {
    if (input['date-parts']) return input;
    if (Array.isArray(input)) return { 'date-parts': [input.map(Number)] };
    if (input.raw) return parseDate(input.raw);
    return null;
  }
  const s = String(input).trim();
  let m;
  if ((m = s.match(/^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?(?:[T\s].*)?$/))) return { 'date-parts': [[Number(m[1]), ...(m[2] ? [Number(m[2])] : []), ...(m[2] && m[3] ? [Number(m[3])] : [])]] };
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) return { 'date-parts': [[Number(m[3]), Number(m[2]), Number(m[1])]] };
  if ((m = s.match(/^(\d{1,2})\s+(?:de\s+)?([A-Za-zçÇãõ]+)\.?\s+(?:de\s+)?(\d{4})$/)) && monthNumber(m[2])) return { 'date-parts': [[Number(m[3]), monthNumber(m[2]), Number(m[1])]] };
  if ((m = s.match(/^([A-Za-zçÇãõ]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/)) && monthNumber(m[1])) return { 'date-parts': [[Number(m[3]), monthNumber(m[1]), Number(m[2])]] };
  if ((m = s.match(/^([A-Za-zçÇãõ]+)\.?\s+(?:de\s+)?(\d{4})$/)) && monthNumber(m[1])) return { 'date-parts': [[Number(m[2]), monthNumber(m[1])]] };
  if ((m = s.match(/(\d{4})/))) return { 'date-parts': [[Number(m[1])]] };
  return null;
}
const yearOf = (issued) => { const p = issued && issued['date-parts'] && issued['date-parts'][0]; return p && p[0] ? Number(p[0]) : null; };

module.exports = { stripDiacritics, asciiLower, normTitle, normalizeDoi, normalizeIsbn, isbn10to13, normalizeArxiv, detect, parseDate, yearOf, monthNumber, cleanTrailing };
