// RIS, CSL-JSON e EndNote XML (importação "melhor esforço"); detecção de formato por conteúdo/extensão.
'use strict';
const { DOMParser } = require('@xmldom/xmldom');
const { parseDate, normalizeIsbn, normalizeDoi } = require('../src/library-core/identifiers');
const { parseName, nameToSorted, CSL_STRING_FIELDS, CSL_NAME_FIELDS } = require('./model');
const bibtex = require('./bibtex');

// ---------- RIS ----------
const RIS_TO_CSL = { JOUR: 'article-journal', JFULL: 'article-journal', ABST: 'article-journal', MGZN: 'article-magazine', NEWS: 'article-newspaper', BOOK: 'book', EBOOK: 'book', EDBOOK: 'book', CHAP: 'chapter', ECHAP: 'chapter', CONF: 'paper-conference', CPAPER: 'paper-conference', THES: 'thesis', RPRT: 'report', ELEC: 'webpage', WEB: 'webpage', BLOG: 'post-weblog', UNPB: 'manuscript', GEN: 'document', DATA: 'dataset', COMP: 'software', PAT: 'patent', STAND: 'standard', MAP: 'map', VIDEO: 'motion_picture', SOUND: 'song', ART: 'graphic', CASE: 'legal_case', BILL: 'bill', STAT: 'legislation', PCOMM: 'personal_communication', SLIDE: 'speech', SER: 'book', INPR: 'article-journal' };
const CSL_TO_RIS = { 'article-journal': 'JOUR', 'article-magazine': 'MGZN', 'article-newspaper': 'NEWS', book: 'BOOK', chapter: 'CHAP', 'paper-conference': 'CPAPER', thesis: 'THES', report: 'RPRT', webpage: 'ELEC', 'post-weblog': 'BLOG', manuscript: 'UNPB', document: 'GEN', dataset: 'DATA', software: 'COMP', patent: 'PAT', standard: 'STAND', map: 'MAP', motion_picture: 'VIDEO', song: 'SOUND', graphic: 'ART', legal_case: 'CASE', bill: 'BILL', legislation: 'STAT', personal_communication: 'PCOMM', speech: 'SLIDE', periodical: 'GEN', pamphlet: 'GEN' };

function risDate(v) {
  const parts = String(v).split('/').map((s) => s.trim());
  const y = parseInt(parts[0], 10);
  if (!y) return parseDate(v);
  const dp = [y];
  const m = parseInt(parts[1], 10);
  if (m >= 1 && m <= 12) { dp.push(m); const d = parseInt(parts[2], 10); if (d >= 1 && d <= 31) dp.push(d); }
  return { 'date-parts': [dp] };
}

function parseRis(text) {
  const items = [];
  let rec = null, last = null;
  const start = () => ({ tags: [] });
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
  const flush = () => { if (rec && rec.tags.length) items.push(risToItem(rec)); rec = null; last = null; };
  for (const line of lines) {
    const m = /^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/.exec(line);
    if (m) {
      const [, tag, val] = m;
      if (tag === 'TY') { flush(); rec = start(); }
      if (!rec) rec = start();
      if (tag === 'ER') { flush(); continue; }
      last = { tag, val: val.trim() };
      rec.tags.push(last);
    } else if (last && line.trim() && rec) last.val += ' ' + line.trim();
  }
  flush();
  return { items, errors: [] };
}
function risToItem(rec) {
  const all = (...tags) => rec.tags.filter((t) => tags.includes(t.tag)).map((t) => t.val).filter(Boolean);
  const one = (...tags) => all(...tags)[0] || '';
  const ty = one('TY');
  const item = { type: RIS_TO_CSL[ty] || 'document', ext: {} };
  if (!(CSL_TO_RIS[item.type] === ty)) item.ext.risType = ty;
  const title = one('T1', 'TI', 'CT');
  const bt = one('BT');
  item.title = title || bt;
  const au = all('AU', 'A1').map(parseName).filter(Boolean);
  if (au.length) item.author = au;
  const ed = all('ED', 'A2').map(parseName).filter(Boolean);
  if (ed.length) item.editor = ed;
  const cont = one('T2', 'JO', 'JF', 'JA', 'J1', 'J2', 'BT');
  if (cont && cont !== item.title) item['container-title'] = cont;
  const series = one('T3');
  if (series) item['collection-title'] = series;
  const date = one('PY', 'Y1', 'DA');
  const da = one('DA');
  if (da && /\d{4}\/\d/.test(da)) item.issued = risDate(da); else if (date) item.issued = risDate(date);
  item.volume = one('VL');
  item.issue = one('IS', 'CP');
  const sp = one('SP'), ep = one('EP');
  if (sp) item.page = ep && !/[-–]/.test(sp) ? `${sp}-${ep}` : sp;
  item.publisher = one('PB');
  item['publisher-place'] = one('CY');
  item.abstract = one('AB', 'N2');
  const note = one('N1');
  if (note && note.length < 400) item.note = note;
  const kw = all('KW');
  if (kw.length) item.keywords = kw.flatMap((k) => k.split(/\s*;\s*/)).filter(Boolean);
  item.language = one('LA');
  item.DOI = normalizeDoi(one('DO', 'DOI')) || undefined;
  item.URL = one('UR', 'L4');
  item.edition = one('ET');
  const sn = one('SN');
  if (sn) { if (normalizeIsbn(sn.split(/[\s,;]/)[0])) item.ISBN = sn; else item.ISSN = sn; }
  item.genre = one('M3');
  const id = one('ID');
  if (id && /[A-Za-z]/.test(id) && /^[A-Za-z0-9_:.\-+/]+$/.test(id)) item.citeKey = id;
  const files = all('L1', 'L2').filter((p) => /[\\/]/.test(p) && !/^https?:/i.test(p)).map((p) => p.replace(/^file:\/\/\/?/i, ''));
  if (!Object.keys(item.ext).length) delete item.ext;
  return { item, files, key: item.citeKey, entryType: ty };
}

function toRis(items) {
  const out = [];
  for (const it of items) {
    const L = (tag, v) => { if (v != null && String(v) !== '') out.push(`${tag}  - ${String(v).replace(/\r?\n/g, ' ')}`); };
    L('TY', (it.ext && it.ext.risType && RIS_TO_CSL[it.ext.risType] === it.type && it.ext.risType) || CSL_TO_RIS[it.type] || 'GEN');
    L('ID', it.citeKey);
    L('TI', it.title);
    for (const a of it.author || []) L('AU', nameToSorted(a));
    for (const a of it.editor || []) L('ED', nameToSorted(a));
    L(['book'].includes(it.type) ? 'T3' : 'T2', it['container-title'] || it['collection-title']);
    const p = it.issued && it.issued['date-parts'] && it.issued['date-parts'][0];
    if (p && p[0]) { L('PY', p[0]); L('DA', `${p[0]}/${p[1] ? String(p[1]).padStart(2, '0') : ''}/${p[2] ? String(p[2]).padStart(2, '0') : ''}/`); }
    L('VL', it.volume);
    L('IS', it.issue);
    if (it.page) { const [s, e] = String(it.page).split(/\s*[-–—]+\s*/); L('SP', s); if (e) L('EP', e); }
    L('PB', it.publisher);
    L('CY', it['publisher-place']);
    L('AB', it.abstract);
    for (const k of it.keywords || []) L('KW', k);
    L('LA', it.language);
    L('DO', it.DOI);
    L('UR', it.URL);
    L('SN', it.ISBN || it.ISSN);
    L('ET', it.edition);
    L('M3', it.genre);
    L('N1', it.note);
    out.push('ER  - ', '');
  }
  return out.join('\r\n');
}

// ---------- CSL-JSON ----------
function parseCslJson(text) {
  const data = typeof text === 'string' ? JSON.parse(text.replace(/^﻿/, '')) : text;
  const arr = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [data];
  const items = arr.filter((x) => x && typeof x === 'object').map((c) => {
    const item = { ...c, keywords: c.keywords || c.keyword };
    delete item.keyword;
    if (typeof c.id === 'string' && /[A-Za-z]/.test(c.id) && /^[A-Za-z0-9_:.\-+/]+$/.test(c.id) && !/^(it|cr)_/.test(c.id)) item.citeKey = c.id;
    delete item.id;
    if (c.issued && c.issued.raw) item.issued = parseDate(c.issued.raw);
    for (const f of CSL_NAME_FIELDS) if (Array.isArray(c[f])) item[f] = c[f].map((n) => ({ ...n, family: n.family, given: n.given }));
    return { item, files: [], key: item.citeKey, entryType: c.type };
  });
  return { items, errors: [] };
}
// Converte um item da biblioteca em CSL-JSON puro (id = citeKey). Usado por citeproc e pela exportação.
function toCsl(it, { idField = 'citeKey' } = {}) {
  const c = { id: (idField === 'id' ? it.id : it.citeKey || it.id), type: it.type };
  for (const f of CSL_STRING_FIELDS) if (it[f]) c[f] = it[f];
  for (const f of CSL_NAME_FIELDS) if (it[f] && it[f].length) c[f] = it[f].map((n) => (n.literal ? { literal: n.literal } : { family: n.family, given: n.given, ...(n.suffix ? { suffix: n.suffix } : {}), ...(n['non-dropping-particle'] ? { 'non-dropping-particle': n['non-dropping-particle'] } : {}), ...(n['dropping-particle'] ? { 'dropping-particle': n['dropping-particle'] } : {}) }));
  for (const f of ['issued', 'accessed', 'original-date', 'submitted']) if (it[f]) c[f] = it[f];
  if (it.keywords && it.keywords.length) c.keyword = it.keywords.join(', ');
  return c;
}
const toCslJson = (items) => JSON.stringify(items.map((i) => toCsl(i)), null, 2);

// ---------- EndNote XML ----------
const EN_TYPES = { 'journal article': 'article-journal', 'electronic article': 'article-journal', book: 'book', 'edited book': 'book', 'electronic book': 'book', 'book section': 'chapter', 'conference proceedings': 'paper-conference', 'conference paper': 'paper-conference', thesis: 'thesis', report: 'report', 'web page': 'webpage', 'magazine article': 'article-magazine', 'newspaper article': 'article-newspaper', 'unpublished work': 'manuscript', 'computer program': 'software', patent: 'patent', 'generic': 'document', 'online database': 'dataset', 'dataset': 'dataset', 'blog': 'post-weblog' };
function parseEndnoteXml(text) {
  const doc = new DOMParser({ onError: () => {} }).parseFromString(String(text || '').replace(/^﻿/, ''), 'text/xml');
  const kids = (el, name) => { const r = []; for (let n = el && el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.nodeName === name) r.push(n); return r; };
  const path = (el, p) => p.split('/').reduce((cur, name) => cur.flatMap((c) => kids(c, name)), [el]);
  const txt = (n) => (n.textContent || '').replace(/\s+/g, ' ').trim();
  const all = (el, p) => path(el, p).map(txt).filter(Boolean);
  const one = (el, p) => all(el, p)[0] || '';
  const items = [];
  const recs = Array.from(doc.getElementsByTagName('record'));
  for (const r of recs) {
    const rt = path(r, 'ref-type')[0];
    const typeName = ((rt && rt.getAttribute('name')) || '').toLowerCase();
    const item = { type: EN_TYPES[typeName] || 'document', ext: {} };
    item.title = one(r, 'titles/title');
    const sec = one(r, 'titles/secondary-title') || one(r, 'periodical/full-title') || one(r, 'titles/alt-title');
    if (sec) item['container-title'] = sec;
    const ter = one(r, 'titles/tertiary-title');
    if (ter) item['collection-title'] = ter;
    const au = all(r, 'contributors/authors/author').map(parseName).filter(Boolean);
    if (au.length) item.author = au;
    const ed = all(r, 'contributors/secondary-authors/author').map(parseName).filter(Boolean);
    if (ed.length) item.editor = ed;
    const year = one(r, 'dates/year');
    if (year) item.issued = parseDate(year + (/^\d{4}$/.test(year) ? '' : ''));
    if (item.issued && item.issued['date-parts'][0].length === 1) { const pd = one(r, 'dates/pub-dates/date'); const d = parseDate(pd); if (d && d['date-parts'][0][0] === item.issued['date-parts'][0][0]) item.issued = d; }
    item.volume = one(r, 'volume');
    item.issue = one(r, 'number');
    item.page = one(r, 'pages').replace(/\s*[–—]\s*/g, '-');
    item.publisher = one(r, 'publisher');
    item['publisher-place'] = one(r, 'pub-location');
    item.edition = one(r, 'edition');
    item.abstract = one(r, 'abstract');
    item.language = one(r, 'language');
    item.DOI = normalizeDoi(one(r, 'electronic-resource-num')) || undefined;
    const isb = one(r, 'isbn');
    if (isb) { if (normalizeIsbn(isb.split(/[\s,;]/)[0])) item.ISBN = isb; else item.ISSN = isb; }
    item.URL = one(r, 'urls/related-urls/url');
    const kw = all(r, 'keywords/keyword');
    if (kw.length) item.keywords = kw;
    const note = one(r, 'notes');
    if (note && note.length < 400) item.note = note;
    item.genre = one(r, 'work-type');
    if (!Object.keys(item.ext).length) delete item.ext;
    const files = all(r, 'urls/pdf-urls/url').map((u) => u.replace(/^internal-pdf:\/\//, '')).filter((u) => /[\\/]/.test(u) && !/^https?:/i.test(u));
    items.push({ item, files, key: '', entryType: typeName });
  }
  return { items, errors: [] };
}

// ---------- detecção ----------
function detectFormat(text, filename = '') {
  const ext = String(filename).toLowerCase().replace(/^.*\./, '');
  if (['bib', 'bibtex'].includes(ext)) return 'bibtex';
  if (['ris'].includes(ext)) return 'ris';
  if (['json', 'csljson'].includes(ext)) return 'csl-json';
  if (['xml', 'enw'].includes(ext) && /<records?[\s>]|<xml>/i.test(String(text).slice(0, 4000))) return 'endnote';
  const t = String(text || '').replace(/^﻿/, '').trimStart();
  if (/^[[{]/.test(t)) return 'csl-json';
  if (/^<\?xml|^<xml|^<records/i.test(t)) return 'endnote';
  if (/^TY\s{1,2}-/m.test(t)) return 'ris';
  if (/^\s*@\w+\s*[{(]/m.test(t)) return 'bibtex';
  return null;
}
function parseAny(text, filename) {
  const fmt = detectFormat(text, filename);
  if (!fmt) throw new Error('Formato de referências não reconhecido (use BibTeX, RIS, CSL-JSON ou EndNote XML).');
  const r = fmt === 'bibtex' ? bibtex.parseBibtex(text) : fmt === 'ris' ? parseRis(text) : fmt === 'csl-json' ? parseCslJson(text) : parseEndnoteXml(text);
  return { format: fmt, ...r };
}

module.exports = { parseRis, toRis, parseCslJson, toCslJson, toCsl, parseEndnoteXml, detectFormat, parseAny };
