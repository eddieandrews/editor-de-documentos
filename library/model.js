// Modelo de dados da Biblioteca: normalização de itens (CSL-JSON + campos do app), deduplicação e busca.
'use strict';
const crypto = require('crypto');
const { asciiLower, normTitle, normalizeDoi, normalizeIsbn, parseDate, yearOf } = require('../src/library-core/identifiers');

const READ_STATUS = ['não lido', 'lendo', 'lido'];
const CSL_TYPES = new Set(['article', 'article-journal', 'article-magazine', 'article-newspaper', 'bill', 'book', 'broadcast', 'chapter', 'classic', 'collection', 'dataset', 'document', 'entry', 'entry-dictionary', 'entry-encyclopedia', 'event', 'figure', 'graphic', 'hearing', 'interview', 'legal_case', 'legislation', 'manuscript', 'map', 'motion_picture', 'musical_score', 'pamphlet', 'paper-conference', 'patent', 'performance', 'periodical', 'personal_communication', 'post', 'post-weblog', 'regulation', 'report', 'review', 'review-book', 'software', 'song', 'speech', 'standard', 'thesis', 'treaty', 'webpage']);
const CSL_STRING_FIELDS = ['title', 'title-short', 'container-title', 'container-title-short', 'collection-title', 'volume', 'issue', 'page', 'number-of-pages', 'number-of-volumes', 'edition', 'publisher', 'publisher-place', 'DOI', 'ISBN', 'ISSN', 'URL', 'abstract', 'language', 'note', 'genre', 'medium', 'event-title', 'event-place', 'number', 'section', 'source', 'archive', 'archive_location', 'call-number', 'chapter-number', 'collection-number', 'version', 'status', 'jurisdiction', 'authority'];
const CSL_NAME_FIELDS = ['author', 'editor', 'translator', 'container-author', 'collection-editor', 'director', 'reviewed-author'];
const CSL_DATE_FIELDS = ['issued', 'accessed', 'original-date', 'submitted'];

const newId = (prefix = 'it') => prefix + '_' + crypto.randomBytes(8).toString('hex');

function normName(n) {
  if (!n) return null;
  if (typeof n === 'string') return parseName(n);
  const o = {};
  if (n.family) o.family = String(n.family).trim();
  if (n.given) o.given = String(n.given).trim();
  if (n.literal) o.literal = String(n.literal).trim();
  if (n['non-dropping-particle']) o['non-dropping-particle'] = n['non-dropping-particle'];
  if (n['dropping-particle']) o['dropping-particle'] = n['dropping-particle'];
  if (n.suffix) o.suffix = n.suffix;
  if (!o.family && !o.given && !o.literal) return null;
  return o;
}
// "Silva, João Paulo" | "João Paulo Silva" | "Silva, Jr., João"
function parseName(s) {
  s = String(s || '').trim();
  if (!s) return null;
  const parts = s.split(',').map((x) => x.trim());
  if (parts.length === 1) {
    const w = s.split(/\s+/);
    if (w.length === 1) return { literal: s };
    // partículas minúsculas (da, de, van, von...) acompanham o sobrenome
    let i = w.length - 1;
    while (i > 1 && /^[a-zà-ÿ]+$/.test(w[i - 1]) && w[i - 1].length <= 4) i--;
    return { family: w.slice(i).join(' '), given: w.slice(0, i).join(' ') };
  }
  if (parts.length === 2) return { family: parts[0], given: parts[1] };
  return { family: parts[0], suffix: parts[1], given: parts.slice(2).join(', ') };
}
const nameToString = (n) => (n.literal ? n.literal : [n.given, n.family].filter(Boolean).join(' '));
const nameToSorted = (n) => (n.literal ? n.literal : [n.family, n.given].filter(Boolean).join(', '));

function cleanFile(f) {
  if (!f || !f.path) return null;
  return { id: f.id || newId('fl'), name: f.name || String(f.path).split(/[\\/]/).pop(), path: f.path, mime: f.mime || '', size: f.size || 0, addedAt: f.addedAt || Date.now(), ...(f.external ? { external: true } : {}) };
}
function cleanAnnotation(a, now) {
  if (!a) return null;
  return {
    id: a.id || newId('an'),
    fileId: a.fileId || null,
    type: a.type || 'highlight', // highlight | underline | note | ink | area
    page: Number(a.page) || 1,
    rects: Array.isArray(a.rects) ? a.rects : [],
    color: a.color || '#ffd54f',
    text: a.text || '',
    comment: a.comment || '',
    createdAt: a.createdAt || now,
    modifiedAt: a.modifiedAt || a.createdAt || now,
    ...(a.category ? { category: String(a.category) } : {}),
    ...(Array.isArray(a.points) ? { points: a.points } : {}), // ink: [[{x,y}...]...] em frações da página
    ...(a.width ? { width: Number(a.width) } : {}),
    ...(a.image ? { image: String(a.image) } : {}), // area: miniatura (data URL JPEG)
    ...(a.card && typeof a.card === 'object' ? { card: a.card } : {}), // flashcard (Estudo): { front, due, interval, ease, reps, lapses, last }
  };
}

// Normaliza um item (entrada do usuário/resolvedor/importador) para o formato interno. Não atribui id/citeKey.
function normalizeItem(raw, now = Date.now()) {
  const it = {};
  const r = raw || {};
  it.type = CSL_TYPES.has(r.type) ? r.type : 'document';
  for (const f of CSL_STRING_FIELDS) if (r[f] != null && r[f] !== '') it[f] = typeof r[f] === 'string' ? r[f].trim() : String(r[f]);
  for (const f of CSL_NAME_FIELDS) if (Array.isArray(r[f])) { const v = r[f].map(normName).filter(Boolean); if (v.length) it[f] = v; }
  for (const f of CSL_DATE_FIELDS) { const d = parseDate(r[f]); if (d) it[f] = d; }
  if (it.DOI) it.DOI = normalizeDoi(it.DOI) || it.DOI;
  if (it.ISBN) it.ISBN = it.ISBN.replace(/\s+/g, '');
  it.id = r.id || undefined;
  if (r.citeKey) it.citeKey = String(r.citeKey).trim();
  const kw = r.keywords != null ? r.keywords : r.keyword;
  it.keywords = Array.isArray(kw) ? kw.map((s) => String(s).trim()).filter(Boolean) : String(kw || '').split(/\s*[;,]\s*/).map((s) => s.trim()).filter(Boolean);
  const strs = (a) => (Array.isArray(a) ? [...new Set(a.map((s) => String(s).trim()).filter(Boolean))] : []);
  it.tags = strs(r.tags);
  it.collections = strs(r.collections);
  it.projects = strs(r.projects);
  it.starred = !!r.starred;
  it.readStatus = READ_STATUS.includes(r.readStatus) ? r.readStatus : 'não lido';
  it.rating = Math.max(0, Math.min(5, Math.round(Number(r.rating) || 0)));
  it.addedAt = Number(r.addedAt) || now;
  it.modifiedAt = Number(r.modifiedAt) || now;
  if (r.deletedAt) it.deletedAt = Number(r.deletedAt);
  if (r.finishedAt && it.readStatus === 'lido') it.finishedAt = Number(r.finishedAt);
  it.files = (Array.isArray(r.files) ? r.files : []).map(cleanFile).filter(Boolean);
  it.notes = typeof r.notes === 'string' ? r.notes : '';
  it.annotations = (Array.isArray(r.annotations) ? r.annotations : []).map((a) => cleanAnnotation(a, now)).filter(Boolean);
  const rp = r.readingProgress || {};
  it.readingProgress = { page: Number(rp.page) || 0, pages: Number(rp.pages) || 0, lastOpened: Number(rp.lastOpened) || 0, minutes: Number(rp.minutes) || 0 };
  // dados enriquecidos (OpenAlex etc.) e extras sem lugar no CSL
  const ex = r.ext && typeof r.ext === 'object' ? r.ext : {};
  it.ext = {};
  for (const k of ['citedBy', 'oaPdfUrl', 'openAlexId', 'arxiv', 'pmid', 'bibtexType', 'enrichedAt']) if (ex[k] != null && ex[k] !== '') it.ext[k] = ex[k];
  for (const k of ['referencedWorks', 'relatedWorks', 'topics']) if (Array.isArray(ex[k]) && ex[k].length) it.ext[k] = ex[k];
  return it;
}

// ---- deduplicação ----
function dupKeys(it) {
  const keys = [];
  const doi = normalizeDoi(it.DOI);
  if (doi) keys.push('doi:' + doi);
  for (const isbn of String(it.ISBN || '').split(/[\s,;]+/)) { const n = normalizeIsbn(isbn); if (n) keys.push('isbn:' + n); }
  if (it.ext && it.ext.arxiv) keys.push('arxiv:' + String(it.ext.arxiv).replace(/v\d+$/, '').toLowerCase());
  const t = normTitle(it.title);
  if (t.length >= 6) keys.push('ty:' + t + '|' + (yearOf(it.issued) || ''));
  return keys;
}
// Duplicado por DOI/ISBN ou título+ano. Retorna o primeiro item existente (não excluído) que coincide.
function findDuplicate(items, cand, ignoreId) {
  const ck = new Set(dupKeys(cand));
  if (!ck.size) return null;
  for (const it of items) {
    if (it.id === ignoreId || it.deletedAt) continue;
    for (const k of dupKeys(it)) if (ck.has(k)) return it;
  }
  return null;
}
function findDuplicateGroups(items) {
  const groups = [];
  const owner = new Map(); // chave -> índice do grupo
  for (const it of items) {
    if (it.deletedAt) continue;
    let g = -1;
    for (const k of dupKeys(it)) if (owner.has(k)) { g = owner.get(k); break; }
    if (g < 0) { g = groups.length; groups.push([]); }
    groups[g].push(it.id);
    for (const k of dupKeys(it)) if (!owner.has(k)) owner.set(k, g);
  }
  return groups.filter((g) => g.length > 1);
}
// Preenche em `base` o que estiver vazio com dados de `other` e une listas.
function mergeInto(base, other) {
  for (const f of [...CSL_STRING_FIELDS, ...CSL_NAME_FIELDS, ...CSL_DATE_FIELDS]) {
    const empty = base[f] == null || base[f] === '' || (Array.isArray(base[f]) && !base[f].length);
    if (empty && other[f] != null && other[f] !== '' && !(Array.isArray(other[f]) && !other[f].length)) base[f] = other[f];
  }
  for (const f of ['keywords', 'tags', 'collections', 'projects']) base[f] = [...new Set([...(base[f] || []), ...(other[f] || [])])];
  const fileKey = (f) => f.path;
  const have = new Set((base.files || []).map(fileKey));
  base.files = [...(base.files || []), ...(other.files || []).filter((f) => !have.has(fileKey(f)))];
  const haveA = new Set((base.annotations || []).map((a) => a.id));
  base.annotations = [...(base.annotations || []), ...(other.annotations || []).filter((a) => !haveA.has(a.id))];
  if (other.notes && other.notes !== base.notes) base.notes = base.notes ? base.notes + '<hr>' + other.notes : other.notes;
  base.starred = base.starred || other.starred;
  base.rating = base.rating || other.rating;
  if (base.readStatus === 'não lido' && other.readStatus) base.readStatus = other.readStatus;
  base.ext = { ...(other.ext || {}), ...(base.ext || {}) };
  base.addedAt = Math.min(base.addedAt || Infinity, other.addedAt || Infinity);
  base.modifiedAt = Date.now();
  return base;
}

// ---- busca ----
const stripHtml = (h) => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');
const blobCache = new Map(); // id -> { m, b }
function blobs(it) {
  const c = blobCache.get(it.id);
  if (c && c.m === it.modifiedAt && c.n === (it.annotations || []).length) return c.b;
  const authors = (it.author || []).concat(it.editor || []).map((n) => nameToString(n) + ' ' + nameToSorted(n)).join(' ');
  const b = {
    title: asciiLower(it.title),
    author: asciiLower(authors),
    year: String(yearOf(it.issued) || ''),
    journal: asciiLower((it['container-title'] || '') + ' ' + (it.publisher || '')),
    abstract: asciiLower(it.abstract),
    notes: asciiLower(stripHtml(it.notes)),
    annotations: asciiLower((it.annotations || []).map((a) => a.text + ' ' + a.comment).join(' ')),
    tags: asciiLower((it.tags || []).join(' ') + ' ' + (it.keywords || []).join(' ')),
    ids: asciiLower([it.citeKey, it.DOI, it.ISBN, it.ISSN, it.URL, it.ext && it.ext.arxiv].filter(Boolean).join(' ')),
  };
  b.all = [b.title, b.author, b.year, b.journal, b.abstract, b.notes, b.annotations, b.tags, b.ids].join(' \n ');
  blobCache.set(it.id, { m: it.modifiedAt, n: (it.annotations || []).length, b });
  return b;
}
function parseQueryText(text) {
  const terms = [];
  const re = /(?:(\w+):)?(?:"([^"]+)"|(\S+))/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    let field = m[1] ? m[1].toLowerCase() : '';
    const val = asciiLower(m[2] || m[3]);
    if (!val) continue;
    const alias = { autor: 'author', author: 'author', titulo: 'title', título: 'title', title: 'title', ano: 'year', year: 'year', tag: 'tags', tags: 'tags', etiqueta: 'tags', doi: 'ids', key: 'ids', chave: 'ids', revista: 'journal', journal: 'journal', notas: 'notes', notes: 'notes', resumo: 'abstract', abstract: 'abstract', anotacoes: 'annotations', anotações: 'annotations' };
    if (field && !alias[field]) { terms.push({ field: 'all', val: asciiLower(m[0]) }); continue; }
    terms.push({ field: field ? alias[field] : 'all', val });
  }
  return terms;
}
function scoreText(it, terms) {
  const b = blobs(it);
  let score = 0;
  for (const t of terms) {
    const hay = b[t.field];
    if (!hay || !hay.includes(t.val)) return -1;
    if (t.field === 'all') {
      if (b.title.includes(t.val)) score += 5;
      if (b.author.includes(t.val)) score += 4;
      if (b.tags.includes(t.val)) score += 3;
      if (b.abstract.includes(t.val)) score += 2;
      score += 1;
    } else score += 3;
  }
  return score;
}

const firstFamily = (it) => asciiLower(((it.author && it.author[0]) || (it.editor && it.editor[0]) || {}).family || ((it.author && it.author[0]) || {}).literal || '');
const SORTERS = {
  addedAt: (a, b) => a.addedAt - b.addedAt,
  modifiedAt: (a, b) => a.modifiedAt - b.modifiedAt,
  title: (a, b) => asciiLower(a.title).localeCompare(asciiLower(b.title)),
  author: (a, b) => firstFamily(a).localeCompare(firstFamily(b)),
  year: (a, b) => (yearOf(a.issued) || 0) - (yearOf(b.issued) || 0),
  citeKey: (a, b) => String(a.citeKey).localeCompare(String(b.citeKey)),
  rating: (a, b) => a.rating - b.rating,
  lastOpened: (a, b) => (a.readingProgress.lastOpened || 0) - (b.readingProgress.lastOpened || 0),
  journal: (a, b) => asciiLower(a['container-title']).localeCompare(asciiLower(b['container-title'])),
};

// q: { text, tags[], anyTag, collection, recursive, project, readStatus, starred, type, year, yearFrom, yearTo, author,
//      hasFile, hasAnnotations, hasNotes, trash, ids[], sort:{by,dir}|'addedAt', limit, offset, light }
function runQuery(items, q, ctx = {}) {
  q = q || {};
  const terms = parseQueryText(q.text);
  let colSet = null;
  if (q.collection) colSet = new Set(q.recursive === false ? [q.collection] : (ctx.descendants ? ctx.descendants(q.collection) : [q.collection]));
  const ids = q.ids ? new Set(q.ids) : null;
  const tagsAll = (q.tags || []).map((t) => asciiLower(t));
  const authorQ = q.author ? asciiLower(q.author) : '';
  const out = [];
  for (const it of items) {
    if (q.trash ? !it.deletedAt : it.deletedAt) continue;
    if (ids && !ids.has(it.id)) continue;
    if (colSet && !it.collections.some((c) => colSet.has(c))) continue;
    if (q.unfiled && it.collections.length) continue;
    if (q.project && !it.projects.includes(q.project)) continue;
    if (q.readStatus && it.readStatus !== q.readStatus) continue;
    if (q.starred != null && it.starred !== !!q.starred) continue;
    if (q.type && it.type !== q.type) continue;
    const y = yearOf(it.issued);
    if (q.year && y !== Number(q.year)) continue;
    if (q.yearFrom && !(y >= Number(q.yearFrom))) continue;
    if (q.yearTo && !(y <= Number(q.yearTo))) continue;
    if (q.minRating && it.rating < q.minRating) continue;
    if (q.hasFile != null && (it.files.length > 0) !== !!q.hasFile) continue;
    if (q.hasAnnotations != null && (it.annotations.length > 0) !== !!q.hasAnnotations) continue;
    if (q.hasNotes != null && (!!stripHtml(it.notes).trim()) !== !!q.hasNotes) continue;
    if (tagsAll.length) {
      const have = it.tags.map((t) => asciiLower(t));
      if (q.anyTag ? !tagsAll.some((t) => have.includes(t)) : !tagsAll.every((t) => have.includes(t))) continue;
    }
    if (authorQ && !blobs(it).author.includes(authorQ)) continue;
    let score = 0;
    if (terms.length) { score = scoreText(it, terms); if (score < 0) continue; }
    out.push({ it, score });
  }
  const sort = typeof q.sort === 'string' ? { by: q.sort } : (q.sort || {});
  const by = sort.by || (terms.length ? 'relevance' : 'addedAt');
  const dir = sort.dir || (by === 'title' || by === 'author' || by === 'citeKey' || by === 'journal' ? 'asc' : 'desc');
  if (by === 'relevance') out.sort((a, b) => b.score - a.score || b.it.modifiedAt - a.it.modifiedAt);
  else { const f = SORTERS[by] || SORTERS.addedAt; out.sort((a, b) => (dir === 'asc' ? 1 : -1) * f(a.it, b.it)); }
  const total = out.length;
  let list = out.map((o) => o.it);
  if (q.offset) list = list.slice(q.offset);
  if (q.limit) list = list.slice(0, q.limit);
  return { total, items: q.light ? list.map(summary) : list };
}
// versão leve para listas grandes: sem notas/anotações completas
function summary(it) {
  const { notes, annotations, ...rest } = it;
  return { ...rest, annotationCount: (annotations || []).length, hasNotes: !!stripHtml(notes).trim() };
}

module.exports = { READ_STATUS, CSL_TYPES, CSL_STRING_FIELDS, CSL_NAME_FIELDS, CSL_DATE_FIELDS, newId, normalizeItem, normName, parseName, nameToString, nameToSorted, cleanFile, cleanAnnotation, dupKeys, findDuplicate, findDuplicateGroups, mergeInto, runQuery, summary, stripHtml };
