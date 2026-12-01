// BibTeX/BibLaTeX: analisador robusto (chaves aninhadas, aspas, @string, concatenação #, acentos LaTeX) e exportador.
'use strict';
const { parseDate, monthNumber, normalizeDoi, normalizeArxiv } = require('../src/library-core/identifiers');
const { parseName } = require('./model');

// ---------- LaTeX <-> Unicode ----------
const COMBINING = { "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', '=': '̄', '.': '̇', u: '̆', v: '̌', H: '̋', c: '̧', k: '̨', r: '̊', d: '̣', b: '̱' };
const REV_COMBINING = Object.fromEntries(Object.entries(COMBINING).map(([k, v]) => [v, k]));
const SPECIAL = { ss: 'ß', o: 'ø', O: 'Ø', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ', dh: 'ð', DH: 'Ð', th: 'þ', TH: 'Þ', ng: 'ŋ', NG: 'Ŋ' };
const REV_SPECIAL = { 'ß': '{\\ss}', 'ø': '{\\o}', 'Ø': '{\\O}', 'æ': '{\\ae}', 'Æ': '{\\AE}', 'œ': '{\\oe}', 'Œ': '{\\OE}', 'å': '{\\aa}', 'Å': '{\\AA}', 'ł': '{\\l}', 'Ł': '{\\L}', 'ı': '{\\i}', 'ð': '{\\dh}', 'Ð': '{\\DH}', 'þ': '{\\th}', 'Þ': '{\\TH}', '–': '--', '—': '---', '“': '``', '”': "''", '‘': '`', '’': "'" };

function latexToUnicode(s) {
  if (s == null) return '';
  let v = String(s);
  if (!/[\\{}~$-]|''|``/.test(v)) return v.replace(/\s+/g, ' ').trim();
  v = v.replace(/\\(La|Bib)?TeX(?![A-Za-z])(?:\{\})?\s?/g, (_m, p) => (p || '') + 'TeX\u0003').replace(/\u0003(?=[\s.,;:)}]|$)/g, '').replace(/\u0003/g, ' ');
  // acentos simbólicos: \'a \'{a} \'{\i} {\'a}
  v = v.replace(/\\(['`^"~=.])\s*(?:\{\s*\\?([A-Za-z])\s*\}|\\?([A-Za-z]))/g, (_m, a, b, c) => { const ch = b || c; return (ch === 'i' || ch === 'j' ? ch : ch) + COMBINING[a]; });
  // acentos com letra: \v{s} \c c \u{g} \H{o} \k{a}
  v = v.replace(/\\([uvHckrdb])(?:\s*\{\s*\\?([A-Za-z])\s*\}|\s+\\?([A-Za-z]))/g, (_m, a, b, c) => (b || c) + COMBINING[a]);
  // letras especiais e escapes
  v = v.replace(/\\(ss|oe|OE|ae|AE|aa|AA|dh|DH|th|TH|ng|NG|o|O|l|L|i|j)(?![A-Za-z])(?:\{\})?\s?/g, (_m, k) => SPECIAL[k]);
  v = v.replace(/\\([&%_$#{}])/g, '\u0001$1\u0002');
  v = v.replace(/\\(?:textendash)(?:\{\})?\s?/g, '–').replace(/\\(?:textemdash)(?:\{\})?\s?/g, '—').replace(/\\textquoteright(?:\{\})?/g, '’').replace(/\\textquoteleft(?:\{\})?/g, '‘').replace(/\\textquotedblleft(?:\{\})?/g, '“').replace(/\\textquotedblright(?:\{\})?/g, '”').replace(/\\textasciitilde(?:\{\})?/g, '~').replace(/\\textbackslash(?:\{\})?/g, '\\').replace(/\\ldots(?:\{\})?|\\dots(?:\{\})?/g, '…').replace(/\\copyright(?:\{\})?/g, '©');
  v = v.replace(/\\(?:emph|textit|textbf|textsc|textsf|texttt|textrm|textup|textsl|mbox|hbox|url|href\{[^}]*\})\s*\{([^{}]*)\}/g, '$1');
  v = v.replace(/---/g, '—').replace(/--/g, '–').replace(/``/g, '“').replace(/''/g, '”');
  v = v.replace(/(^|[^\\])~/g, '$1 ');
  v = v.replace(/\\[ ,;!]/g, ' ');
  // chaves de proteção de maiúsculas
  v = v.replace(/[{}]/g, '');
  v = v.replace(/\u0001([&%_$#{}])\u0002/g, '$1');
  return v.normalize('NFC').replace(/\s+/g, ' ').trim();
}

const esc = (c) => ({ '&': '\\&', '%': '\\%', '_': '\\_', '#': '\\#', $: '\\$' }[c]);
function unicodeToLatex(s, { escapeSpecials = true } = {}) {
  let out = '';
  for (const ch of String(s == null ? '' : s).normalize('NFC')) {
    if (REV_SPECIAL[ch]) { out += REV_SPECIAL[ch]; continue; }
    if (ch.charCodeAt(0) < 128) { out += escapeSpecials && /[&%_#$]/.test(ch) ? esc(ch) : ch; continue; }
    const d = ch.normalize('NFD');
    if (d.length >= 2 && REV_COMBINING[d[1]] && d.length === 2) {
      const base = d[0] === 'i' ? '\\i' : d[0] === 'j' ? '\\j' : d[0];
      const m = REV_COMBINING[d[1]];
      out += /[A-Za-z]/.test(m) ? `{\\${m}{${base}}}` : `{\\${m}${base.length > 1 ? base : '{' + base + '}'}}`;
      continue;
    }
    out += ch;
  }
  return out;
}

// ---------- análise ----------
const MONTH_MACROS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const TYPE_TO_CSL = { article: 'article-journal', book: 'book', booklet: 'pamphlet', inbook: 'chapter', incollection: 'chapter', inproceedings: 'paper-conference', conference: 'paper-conference', manual: 'report', mastersthesis: 'thesis', phdthesis: 'thesis', thesis: 'thesis', techreport: 'report', report: 'report', misc: 'document', online: 'webpage', electronic: 'webpage', www: 'webpage', unpublished: 'manuscript', proceedings: 'book', patent: 'patent', software: 'software', dataset: 'dataset', periodical: 'periodical', mvbook: 'book', suppperiodical: 'article-journal', collection: 'book' };
const CSL_TO_TYPE = { 'article-journal': 'article', 'article-magazine': 'article', 'article-newspaper': 'article', book: 'book', pamphlet: 'booklet', chapter: 'incollection', 'paper-conference': 'inproceedings', thesis: 'phdthesis', report: 'techreport', webpage: 'online', 'post-weblog': 'online', post: 'online', manuscript: 'unpublished', patent: 'patent', software: 'software', dataset: 'dataset', periodical: 'periodical', document: 'misc' };

function readBalanced(src, i, open, close) {
  // src[i] === open; devolve [conteúdo, índice após o fechamento]
  let depth = 0;
  const start = i;
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return [src.slice(start + 1, i), i + 1]; }
  }
  return [src.slice(start + 1), src.length];
}

function parseBibtexRaw(src) {
  const entries = [];
  const strings = { ...MONTH_MACROS };
  const errors = [];
  let i = 0;
  const n = src.length;
  const ws = () => { while (i < n && /\s/.test(src[i])) i++; };
  const readValue = () => {
    const parts = [];
    for (;;) {
      ws();
      const c = src[i];
      if (c === '{') { const [t, j] = readBalanced(src, i, '{', '}'); parts.push({ raw: t, braced: true }); i = j; }
      else if (c === '"') {
        let j = i + 1, depth = 0;
        for (; j < n; j++) { const d = src[j]; if (d === '\\') { j++; continue; } if (d === '{') depth++; else if (d === '}') depth--; else if (d === '"' && depth <= 0) break; }
        parts.push({ raw: src.slice(i + 1, j), braced: true }); i = j + 1;
      } else {
        const m = /^[^\s,#{}()="]+/.exec(src.slice(i, i + 200));
        if (!m) break;
        const tok = m[0]; i += tok.length;
        if (/^\d+$/.test(tok)) parts.push({ raw: tok, braced: true });
        else { const k = tok.toLowerCase(); parts.push({ raw: k in strings ? String(strings[k]) : tok, macro: true, braced: k in strings }); }
      }
      ws();
      if (src[i] === '#') { i++; continue; }
      break;
    }
    return parts.map((p) => p.raw).join('');
  };
  while (i < n) {
    const at = src.indexOf('@', i);
    if (at < 0) break;
    i = at + 1;
    const tm = /^\s*([A-Za-z]+)\s*/.exec(src.slice(i, i + 64));
    if (!tm) continue;
    const type = tm[1].toLowerCase();
    i += tm[0].length;
    const open = src[i];
    if (open !== '{' && open !== '(') continue;
    const close = open === '{' ? '}' : ')';
    try {
      if (type === 'comment' || type === 'preamble') { const [, j] = readBalanced(src, i, open, close); i = j; continue; }
      if (type === 'string') {
        const [body, j] = readBalanced(src, i, open, close);
        const sub = parseBibtexRaw('@x{k,' + body + '}');
        for (const e of sub.entries) for (const [k, v] of Object.entries(e.rawFields)) strings[k.toLowerCase()] = latexToUnicode(v);
        i = j; continue;
      }
      i++;
      ws();
      const km = /^[^,\s{}]*/.exec(src.slice(i, i + 300));
      const key = km[0]; i += key.length;
      const entry = { type, key, rawFields: {} };
      for (;;) {
        ws();
        if (src[i] === ',') { i++; continue; }
        if (i >= n || src[i] === close) { i++; break; }
        const nm = /^[A-Za-z0-9_\-:.+]+/.exec(src.slice(i, i + 100));
        if (!nm) { // lixo: avança até a próxima vírgula/fechamento
          if (src[i] === '@') break;
          i++; continue;
        }
        const name = nm[0].toLowerCase(); i += nm[0].length;
        ws();
        if (src[i] !== '=') continue;
        i++;
        entry.rawFields[name] = readValue();
      }
      entries.push(entry);
    } catch (e) { errors.push(String(e.message || e)); }
  }
  return { entries, strings, errors };
}

// divide "A and B and {C and D}" na profundidade 0
function splitAnd(s) {
  const out = [];
  let depth = 0, cur = '';
  const words = String(s).split(/(\s+)/);
  for (const w of words) {
    if (depth === 0 && /^and$/i.test(w)) { out.push(cur.trim()); cur = ''; continue; }
    for (const c of w) { if (c === '{') depth++; else if (c === '}') depth--; }
    cur += w;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((x) => x && !/^others$/i.test(x));
}
const topComma = (s) => { let d = 0; const idx = []; for (let i = 0; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}') d--; else if (s[i] === ',' && d === 0) idx.push(i); } return idx; };
const fullyBraced = (s) => { if (!(s.startsWith('{') && s.endsWith('}'))) return false; let d = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}') { d--; if (d === 0 && i < s.length - 1) return false; } } return true; };
function parseNames(raw) {
  return splitAnd(raw).map((p) => {
    p = p.trim();
    if (fullyBraced(p)) return { literal: latexToUnicode(p.slice(1, -1)) };
    const commas = topComma(p);
    if (commas.length) {
      const parts = []; let last = 0;
      for (const c of commas) { parts.push(p.slice(last, c)); last = c + 1; }
      parts.push(p.slice(last));
      const fam = latexToUnicode(parts[0]);
      if (parts.length === 2) return { family: fam, given: latexToUnicode(parts[1]) };
      return { family: fam, suffix: latexToUnicode(parts[1]), given: latexToUnicode(parts.slice(2).join(',')) };
    }
    // "Given {Family Name}" ou "Given Family"
    const m = /^(.*?)\s*(\{[^{}]*\})$/.exec(p);
    if (m && m[1]) return { family: latexToUnicode(m[2]), given: latexToUnicode(m[1]) };
    return parseName(latexToUnicode(p));
  }).filter(Boolean);
}

const cleanUrlish = (s) => String(s).replace(/\\([_&%#$])/g, '$1').replace(/[{}]/g, '').replace(/^\\url\s*/, '').trim();
function parseFileField(v) {
  const out = [];
  for (const part of String(v).split(/;(?![^{]*\})/)) {
    const m = /([A-Za-z]:[\\/][^:;{}]*\.[A-Za-z0-9]{2,4}|\/[^:;{}]*\.[A-Za-z0-9]{2,4}|[^:;{}\s][^:;{}]*\.pdf)/i.exec(part.replace(/\$\\backslash\$/g, '\\').replace(/\\:/g, ':'));
    if (m) out.push(m[1].trim());
  }
  return out;
}

function entryToItem(e) {
  const f = e.rawFields;
  const g = (...names) => { for (const n of names) if (f[n] != null && f[n] !== '') return latexToUnicode(f[n]); return ''; };
  const item = { type: TYPE_TO_CSL[e.type] || 'document' };
  if (e.key) item.citeKey = e.key;
  const canonical = Object.entries(CSL_TO_TYPE).find(([c]) => c === item.type);
  item.ext = {};
  if (!canonical || canonical[1] !== e.type) item.ext.bibtexType = e.type;
  item.title = g('title');
  if (f.subtitle) item.title += ': ' + g('subtitle');
  if (f.author) item.author = parseNames(f.author);
  if (f.editor) item.editor = parseNames(f.editor);
  if (f.translator) item.translator = parseNames(f.translator);
  if (!item.author && f.organization && !f.publisher && e.type === 'misc') item.author = [{ literal: g('organization') }];
  const container = g('journal', 'journaltitle', 'booktitle', 'maintitle');
  if (container) item['container-title'] = container;
  if (f.series) item['collection-title'] = g('series');
  if (e.type === 'phdthesis') item.genre = 'Tese (Doutorado)';
  if (e.type === 'mastersthesis') item.genre = 'Dissertação (Mestrado)';
  if (f.type) item.genre = g('type');
  if (f.volume) item.volume = g('volume');
  if (f.issue) item.issue = g('issue');
  if (f.number) { if (item.type === 'article-journal' || item.type === 'article-magazine') item.issue = item.issue || g('number'); else item.number = g('number'); }
  if (f.pages) item.page = g('pages').replace(/\s*[–—-]+\s*/g, '-');
  if (f.numpages) item['number-of-pages'] = g('numpages');
  item.publisher = g('publisher', 'institution', 'school', 'organization');
  item['publisher-place'] = g('address', 'location');
  if (f.edition) item.edition = g('edition');
  if (f.doi) item.DOI = normalizeDoi(cleanUrlish(f.doi)) || cleanUrlish(f.doi);
  if (f.isbn) item.ISBN = g('isbn');
  if (f.issn) item.ISSN = g('issn');
  const url = f.url || (/\\url\{/.test(f.howpublished || '') ? (/\\url\{([^}]*)\}/.exec(f.howpublished) || [])[1] : '') || (/^https?:/i.test(f.howpublished || '') ? f.howpublished : '');
  if (url) item.URL = cleanUrlish(url);
  if (f.abstract) item.abstract = g('abstract');
  const lang = g('language', 'langid');
  if (lang) item.language = lang;
  if (f.note) item.note = g('note');
  if (f.keywords || f.keyword) item.keywords = g('keywords', 'keyword').split(/\s*[;,]\s*/).filter(Boolean);
  // data
  const dateStr = f.date ? g('date') : '';
  if (dateStr) item.issued = parseDate(dateStr.split('/')[0]);
  else if (f.year) {
    const y = parseInt(g('year'), 10);
    if (y) {
      const parts = [y];
      const mraw = g('month');
      const mn = /^\d+$/.test(mraw) ? Number(mraw) : monthNumber(mraw);
      if (mn >= 1 && mn <= 12) { parts.push(mn); const d = parseInt(g('day'), 10); if (d) parts.push(d); }
      item.issued = { 'date-parts': [parts] };
    }
  }
  if (f.urldate) item.accessed = parseDate(g('urldate'));
  // arXiv / PubMed
  const prefix = (g('archiveprefix', 'eprinttype') || '').toLowerCase();
  if (f.eprint && (prefix === 'arxiv' || /^\d{4}\.\d{4,5}/.test(g('eprint')))) item.ext.arxiv = normalizeArxiv(g('eprint')) || g('eprint');
  if (f.pmid) item.ext.pmid = g('pmid');
  if (!Object.keys(item.ext).length) delete item.ext;
  return { item, files: f.file ? parseFileField(f.file) : [], key: e.key, entryType: e.type };
}

// Retorna { items: [{ item, files[], key, entryType }], errors[] }
function parseBibtex(text) {
  const { entries, errors } = parseBibtexRaw(String(text || '').replace(/^﻿/, ''));
  return { items: entries.map(entryToItem), errors };
}

// ---------- exportação ----------
const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// protege palavras com maiúsculas internas (siglas, nomes) para BibTeX não passar para minúsculas
function protectCase(s) {
  return s.split(/(\s+)/).map((w) => (/^[^\s{}]*[A-Z][^\s{}]*$/.test(w) && /[A-Z]/.test(w.slice(1)) && !/^[({]/.test(w) ? `{${w}}` : w)).join('');
}
function nameToBib(n, latex) {
  const t = (s) => (latex ? unicodeToLatex(s) : String(s).replace(/([&%_#$])/g, "\$1"));
  if (n.literal) return `{${t(n.literal)}}`;
  const fam = t([n['non-dropping-particle'], n.family].filter(Boolean).join(' '));
  const giv = t([n.given, n['dropping-particle']].filter(Boolean).join(' '));
  if (!giv) return fam;
  return n.suffix ? `${fam}, ${t(n.suffix)}, ${giv}` : `${fam}, ${giv}`;
}
function itemToBibtex(it, opts = {}) {
  const latex = opts.latex !== false;
  const t = (s) => (latex ? unicodeToLatex(s) : String(s).replace(/([&%_#$])/g, '\\$1'));
  const lines = [];
  const add = (k, v) => { if (v != null && String(v) !== '') lines.push(`  ${k} = {${v}}`); };
  const type = it.ext && it.ext.bibtexType && TYPE_TO_CSL[it.ext.bibtexType] === it.type ? it.ext.bibtexType : (it.type === 'thesis' && /mestrado|master/i.test(it.genre || '') ? 'mastersthesis' : CSL_TO_TYPE[it.type] || 'misc');
  const key = it.citeKey || it.id;
  const names = (arr) => arr.map((n) => nameToBib(n, latex)).join(' and ');
  if (it.author && it.author.length) add('author', names(it.author));
  if (it.editor && it.editor.length) add('editor', names(it.editor));
  if (it.translator && it.translator.length) add('translator', names(it.translator));
  if (it.title) add('title', protectCase(t(it.title)));
  const cont = it['container-title'];
  if (cont) add(['article', 'periodical'].includes(type) ? 'journal' : ['inproceedings', 'incollection', 'inbook', 'conference'].includes(type) ? 'booktitle' : 'journal', t(cont));
  if (it['collection-title']) add('series', t(it['collection-title']));
  const p = it.issued && it.issued['date-parts'] && it.issued['date-parts'][0];
  if (p && p[0]) { add('year', p[0]); if (p[1] >= 1 && p[1] <= 12) lines.push(`  month = ${MONTH_NAMES[p[1] - 1]}`); if (p[2]) add('day', p[2]); }
  add('volume', it.volume);
  add(type === 'article' ? 'number' : 'number', it.issue || it.number);
  if (it.page) add('pages', String(it.page).replace(/\s*[-–—]+\s*/g, '--'));
  const pubField = ['phdthesis', 'mastersthesis'].includes(type) ? 'school' : type === 'techreport' ? 'institution' : 'publisher';
  add(pubField, t(it.publisher));
  add('address', t(it['publisher-place']));
  add('edition', t(it.edition));
  if (it.genre && !['phdthesis', 'mastersthesis'].includes(type)) add('type', t(it.genre));
  add('doi', it.DOI);
  add('isbn', it.ISBN);
  add('issn', it.ISSN);
  add('url', it.URL);
  const acc = it.accessed && it.accessed['date-parts'] && it.accessed['date-parts'][0];
  if (acc && acc[0]) add('urldate', acc.map((x, i) => (i ? String(x).padStart(2, '0') : x)).join('-'));
  if (it.ext && it.ext.arxiv) { add('eprint', it.ext.arxiv); add('archiveprefix', 'arXiv'); }
  if (it.ext && it.ext.pmid) add('pmid', it.ext.pmid);
  add('abstract', t(it.abstract));
  if (it.keywords && it.keywords.length) add('keywords', t(it.keywords.join(', ')));
  add('language', t(it.language));
  add('note', t(it.note));
  if (opts.includeFiles && it.files && it.files.length && opts.fileRoot) add('file', it.files.map((f) => require('path').join(opts.fileRoot, f.path)).join(';'));
  return `@${type}{${key},\n${lines.join(',\n')}\n}`;
}
function toBibtex(items, opts = {}) {
  return items.map((it) => itemToBibtex(it, opts)).join('\n\n') + (items.length ? '\n' : '');
}

module.exports = { parseBibtex, toBibtex, itemToBibtex, latexToUnicode, unicodeToLatex, parseBibtexRaw, TYPE_TO_CSL, CSL_TO_TYPE };
