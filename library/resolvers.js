// Resolvedores de metadados: DOI (Crossref -> DataCite -> doi.org), OpenAlex (enriquecimento/busca), arXiv, PubMed,
// ISBN (Open Library -> Google Books) e URL (meta tags / JSON-LD). Rede só via fetch injetável (testes usam fixtures).
// User-Agent educado "EditorDeDocumentos/<versão>", sem e-mail nem dados pessoais.
'use strict';
const { DOMParser } = require('@xmldom/xmldom');
const ids = require('../src/library-core/identifiers');
const formats = require('./formats');
const { parseName } = require('./model');

let VERSION = '0';
try { VERSION = require('../package.json').version; } catch { /* sem package.json */ }
const UA = `EditorDeDocumentos/${VERSION}`;
const DEFAULT_TIMEOUT = 12000;

let fetchImpl = null;
const setFetch = (fn) => { fetchImpl = fn; };
function getFetch() {
  if (fetchImpl) return fetchImpl;
  try { const { net, app } = require('electron'); if (net && net.fetch && app && app.isReady && app.isReady()) return (u, o) => net.fetch(u, o); } catch { /* fora do Electron */ }
  return (u, o) => fetch(u, o);
}

class ResolveError extends Error { constructor(msg, code) { super(msg); this.code = code || 'ERR'; } }

async function http(url, { accept = 'application/json', timeout = DEFAULT_TIMEOUT, headers = {}, maxBytes = 3 * 1024 * 1024 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    let res;
    for (let attempt = 0; attempt < 2; attempt++) {
      res = await getFetch()(url, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': UA, Accept: accept, ...headers } });
      if (res.status < 500 && res.status !== 429) break;
      await new Promise((r) => setTimeout(r, 600));
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.subarray(0, maxBytes).toString('utf8');
    return { ok: res.status >= 200 && res.status < 300, status: res.status, text, url: res.url || url };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new ResolveError('Tempo esgotado ao consultar ' + new URL(url).host + '.', 'TIMEOUT');
    throw new ResolveError('Falha de rede ao consultar ' + (/^https?:/.test(url) ? new URL(url).host : url) + ': ' + (e && e.message || e), 'NETWORK');
  } finally { clearTimeout(timer); }
}
async function fetchBinary(url, { timeout = 60000, maxBytes = 100 * 1024 * 1024 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await getFetch()(url, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': UA, Accept: 'application/pdf,*/*' } });
    if (!res.ok) throw new ResolveError('O servidor respondeu ' + res.status + '.', 'HTTP');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new ResolveError('Arquivo grande demais.', 'SIZE');
    return buf;
  } catch (e) { if (e instanceof ResolveError) throw e; throw new ResolveError('Falha ao baixar o arquivo: ' + (e && e.message || e), 'NETWORK'); } finally { clearTimeout(timer); }
}
const jsonOf = (r) => { try { return JSON.parse(r.text); } catch { throw new ResolveError('Resposta inválida do servidor.', 'PARSE'); } };

// ---------- utilitários ----------
const ACC = 'agrave:à aacute:á acirc:â atilde:ã auml:ä aring:å aelig:æ ccedil:ç egrave:è eacute:é ecirc:ê euml:ë igrave:ì iacute:í icirc:î iuml:ï ntilde:ñ ograve:ò oacute:ó ocirc:ô otilde:õ ouml:ö oslash:ø ugrave:ù uacute:ú ucirc:û uuml:ü yacute:ý yuml:ÿ szlig:ß';
const ENT = { ...Object.fromEntries(ACC.split(' ').flatMap((p) => { const [k, v] = p.split(':'); return [[k, v], [k[0].toUpperCase() + k.slice(1), v.toUpperCase()]]; })), amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
const decodeEntities = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return m; } }
  return ENT[e] != null ? ENT[e] : ENT[e.toLowerCase()] != null ? ENT[e.toLowerCase()] : m;
});
const stripTags = (s) => decodeEntities(String(s || '').replace(/<\/?(?:jats:)?(?:p|title|sec)[^>]*>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
const first = (v) => (Array.isArray(v) ? v[0] : v) || '';
const dateFromParts = (d) => (d && d['date-parts'] && d['date-parts'][0] && d['date-parts'][0][0] ? { 'date-parts': [d['date-parts'][0].filter((x) => x != null)] } : null);

// ---------- Crossref ----------
const CROSSREF_TYPES = { 'journal-article': 'article-journal', book: 'book', monograph: 'book', 'edited-book': 'book', 'reference-book': 'book', 'book-chapter': 'chapter', 'book-section': 'chapter', 'book-part': 'chapter', 'proceedings-article': 'paper-conference', proceedings: 'book', dissertation: 'thesis', report: 'report', 'report-component': 'report', 'posted-content': 'article', dataset: 'dataset', standard: 'standard', 'reference-entry': 'entry', 'peer-review': 'review', 'journal-issue': 'periodical', component: 'document', other: 'document', database: 'dataset' };
function crossrefName(a) {
  if (a.name && !a.family) return { literal: a.name };
  const n = { family: a.family || '', given: a.given || '' };
  if (!n.family && !n.given) return null;
  return n;
}
function crossrefToItem(m) {
  const type = CROSSREF_TYPES[m.type] || 'document';
  const item = { type, ext: {} };
  let title = first(m.title);
  const sub = first(m.subtitle);
  if (sub && !title.toLowerCase().includes(sub.toLowerCase())) title += ': ' + sub;
  item.title = stripTags(title);
  const au = (m.author || []).map(crossrefName).filter(Boolean);
  if (au.length) item.author = au;
  const ed = (m.editor || []).map(crossrefName).filter(Boolean);
  if (ed.length) item.editor = ed;
  item['container-title'] = stripTags(first(m['container-title']));
  item['container-title-short'] = first(m['short-container-title']);
  item.volume = m.volume; item.issue = m.issue; item.page = m.page || m['article-number'];
  item.DOI = m.DOI;
  const issn = m['issn-type'] ? ((m['issn-type'].find((x) => x.type === 'print') || m['issn-type'][0] || {}).value) : first(m.ISSN);
  if (issn) item.ISSN = issn;
  if (m.ISBN && m.ISBN.length) item.ISBN = (m['isbn-type'] && (m['isbn-type'].find((x) => x.type === 'print') || m['isbn-type'][0] || {}).value) || m.ISBN[0];
  item.URL = (m.resource && m.resource.primary && m.resource.primary.URL) || m.URL;
  item.publisher = m.publisher;
  item['publisher-place'] = m['publisher-location'];
  item.edition = m['edition-number'];
  if (m.abstract) item.abstract = stripTags(m.abstract);
  item.language = m.language;
  item.issued = dateFromParts(m.issued) || dateFromParts(m['published-print']) || dateFromParts(m['published-online']) || dateFromParts(m.created);
  if (m.subject && m.subject.length) item.keywords = m.subject;
  if (m['is-referenced-by-count'] != null) item.ext.citedBy = m['is-referenced-by-count'];
  if (m.type === 'posted-content') item.genre = 'Preprint';
  if (m.type === 'dissertation') item.genre = 'Tese';
  return item;
}

// ---------- DataCite ----------
const DATACITE_TYPES = { JournalArticle: 'article-journal', Book: 'book', BookChapter: 'chapter', ConferencePaper: 'paper-conference', ConferenceProceeding: 'book', Dissertation: 'thesis', Report: 'report', Dataset: 'dataset', Software: 'software', Preprint: 'article', Text: 'document', Image: 'graphic', Audiovisual: 'motion_picture', Standard: 'standard', Collection: 'collection' };
function dataciteToItem(d) {
  const a = d.attributes || d;
  const item = { type: DATACITE_TYPES[(a.types && a.types.resourceTypeGeneral) || ''] || 'document', ext: {} };
  item.title = stripTags((a.titles && a.titles[0] && a.titles[0].title) || '');
  item.author = (a.creators || []).map((c) => (c.familyName ? { family: c.familyName, given: c.givenName || '' } : c.nameType === 'Organizational' ? { literal: c.name } : parseName((c.name || '').replace(/\s+/g, ' ')))).filter(Boolean);
  item.publisher = typeof a.publisher === 'object' && a.publisher ? a.publisher.name : a.publisher;
  item.issued = a.publicationYear ? ids.parseDate(String((a.dates || []).find((x) => x.dateType === 'Issued')?.date || a.publicationYear)) : null;
  item.DOI = a.doi;
  item.URL = a.url;
  const ab = (a.descriptions || []).find((x) => x.descriptionType === 'Abstract');
  if (ab) item.abstract = stripTags(ab.description);
  if (a.subjects && a.subjects.length) item.keywords = a.subjects.map((s) => s.subject).filter(Boolean);
  item.language = a.language;
  if (a.version) item.version = a.version;
  if (a.container && a.container.title) item['container-title'] = a.container.title;
  if (a.citationCount != null) item.ext.citedBy = a.citationCount;
  return item;
}

function cslToItem(c) {
  const r = formats.parseCslJson([c]).items[0].item;
  return r;
}

// ---------- OpenAlex ----------
const OPENALEX_TYPES = { article: 'article-journal', book: 'book', 'book-chapter': 'chapter', dissertation: 'thesis', preprint: 'article', report: 'report', dataset: 'dataset', 'peer-review': 'review', standard: 'standard', review: 'article-journal', letter: 'article-journal', editorial: 'article-journal', paratext: 'document', other: 'document' };
function invertedIndexToText(ix) {
  if (!ix || typeof ix !== 'object') return '';
  const words = [];
  for (const [w, pos] of Object.entries(ix)) for (const p of pos) words[p] = w;
  return words.filter((w) => w != null).join(' ').replace(/\s+([.,;:!?)])/g, '$1');
}
const oaId = (u) => String(u || '').replace('https://openalex.org/', '');
function openAlexExt(w) {
  const ext = { openAlexId: oaId(w.id), citedBy: w.cited_by_count };
  const loc = w.best_oa_location || w.primary_location;
  const pdf = (w.best_oa_location && w.best_oa_location.pdf_url) || (w.open_access && w.open_access.oa_url) || (loc && loc.pdf_url);
  if (pdf) ext.oaPdfUrl = pdf;
  const tops = (w.topics && w.topics.length ? w.topics : w.concepts) || [];
  ext.topics = tops.slice(0, 8).map((t) => t.display_name).filter(Boolean);
  ext.referencedWorks = (w.referenced_works || []).map(oaId);
  ext.relatedWorks = (w.related_works || []).map(oaId);
  ext.enrichedAt = Date.now();
  return ext;
}
function openAlexToItem(w) {
  const item = { type: OPENALEX_TYPES[w.type] || 'document', ext: openAlexExt(w) };
  item.title = stripTags(w.title || w.display_name || '');
  item.author = (w.authorships || []).map((a) => a.author && a.author.display_name && parseName(a.author.display_name)).filter(Boolean);
  const src = w.primary_location && w.primary_location.source;
  if (src && src.display_name) { item['container-title'] = src.display_name; if (src.issn_l) item.ISSN = src.issn_l; if (src.host_organization_name) item.publisher = src.host_organization_name; }
  const b = w.biblio || {};
  item.volume = b.volume; item.issue = b.issue;
  if (b.first_page) item.page = b.last_page && b.last_page !== b.first_page ? `${b.first_page}-${b.last_page}` : b.first_page;
  item.DOI = w.doi ? ids.normalizeDoi(w.doi) : '';
  item.issued = w.publication_date ? ids.parseDate(w.publication_date) : (w.publication_year ? { 'date-parts': [[w.publication_year]] } : null);
  item.abstract = invertedIndexToText(w.abstract_inverted_index);
  item.language = w.language;
  item.URL = (w.primary_location && w.primary_location.landing_page_url) || (w.doi || '');
  if (w.keywords && w.keywords.length) item.keywords = w.keywords.map((k) => k.display_name || k.keyword).filter(Boolean);
  return item;
}

// ---------- arXiv ----------
function arxivToItem(xml) {
  const doc = new DOMParser({ onError: () => {} }).parseFromString(xml, 'text/xml');
  const entry = doc.getElementsByTagName('entry')[0];
  if (!entry) return null;
  const kid = (el, name) => { for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.nodeName === name) return n; return null; };
  const kids = (el, name) => { const r = []; for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.nodeName === name) r.push(n); return r; };
  const tx = (el, name) => { const n = kid(el, name); return n ? (n.textContent || '').replace(/\s+/g, ' ').trim() : ''; };
  const idUrl = tx(entry, 'id');
  if (/api\/errors/.test(idUrl) || /^error$/i.test(tx(entry, 'title'))) return null;
  const arxivId = ids.normalizeArxiv(idUrl);
  const item = { type: 'article', ext: { arxiv: arxivId } };
  item.title = tx(entry, 'title');
  item.abstract = tx(entry, 'summary');
  item.author = kids(entry, 'author').map((a) => parseName(tx(a, 'name'))).filter(Boolean);
  item.issued = ids.parseDate(tx(entry, 'published').slice(0, 10));
  item['container-title'] = 'arXiv';
  const jr = tx(entry, 'arxiv:journal_ref');
  if (jr) item.note = jr;
  const doi = tx(entry, 'arxiv:doi');
  item.DOI = doi ? ids.normalizeDoi(doi) : (arxivId ? '10.48550/arxiv.' + arxivId.replace(/v\d+$/, '').toLowerCase() : '');
  item.URL = 'https://arxiv.org/abs/' + arxivId.replace(/v\d+$/, '');
  item.genre = 'Preprint';
  item.publisher = 'arXiv';
  item.language = 'en';
  item.ext.oaPdfUrl = 'https://arxiv.org/pdf/' + arxivId.replace(/v\d+$/, '');
  const cat = kids(entry, 'category').map((c) => c.getAttribute('term')).filter(Boolean);
  if (cat.length) item.keywords = cat;
  return item;
}

// ---------- PubMed ----------
function pubmedToItem(xml) {
  const doc = new DOMParser({ onError: () => {} }).parseFromString(xml, 'text/xml');
  const art = doc.getElementsByTagName('PubmedArticle')[0];
  if (!art) return null;
  const by = (el, tag) => Array.from(el.getElementsByTagName(tag));
  const tx = (el, tag) => { const n = by(el, tag)[0]; return n ? (n.textContent || '').replace(/\s+/g, ' ').trim() : ''; };
  const item = { type: 'article-journal', ext: {} };
  item.title = tx(art, 'ArticleTitle').replace(/\.$/, '');
  item.abstract = by(art, 'AbstractText').map((n) => { const l = n.getAttribute('Label'); return (l ? l + ': ' : '') + (n.textContent || '').trim(); }).join('\n');
  item.author = by(art, 'Author').map((a) => (tx(a, 'CollectiveName') ? { literal: tx(a, 'CollectiveName') } : { family: tx(a, 'LastName'), given: tx(a, 'ForeName') || tx(a, 'Initials') })).filter((n) => n.literal || n.family);
  const jour = by(art, 'Journal')[0];
  item['container-title'] = jour ? tx(jour, 'Title') : '';
  item['container-title-short'] = jour ? tx(jour, 'ISOAbbreviation') : '';
  item.ISSN = jour ? tx(jour, 'ISSN') : '';
  const ji = by(art, 'JournalIssue')[0];
  if (ji) { item.volume = tx(ji, 'Volume'); item.issue = tx(ji, 'Issue'); }
  const pd = ji && by(ji, 'PubDate')[0];
  if (pd) {
    const y = tx(pd, 'Year'), mo = tx(pd, 'Month'), d = tx(pd, 'Day');
    if (y) { const parts = [Number(y)]; const mn = /^\d+$/.test(mo) ? Number(mo) : ids.monthNumber(mo); if (mn) { parts.push(mn); if (d) parts.push(Number(d)); } item.issued = { 'date-parts': [parts] }; }
    else { const ml = tx(pd, 'MedlineDate'); item.issued = ids.parseDate(ml); }
  }
  item.page = tx(art, 'MedlinePgn');
  const aid = by(art, 'ArticleId');
  const doi = aid.find((n) => n.getAttribute('IdType') === 'doi');
  if (doi) item.DOI = ids.normalizeDoi(doi.textContent);
  const pmid = tx(by(art, 'MedlineCitation')[0] || art, 'PMID');
  if (pmid) { item.ext.pmid = pmid; item.URL = 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/'; }
  const lang = tx(art, 'Language');
  if (lang) item.language = lang;
  const kw = by(art, 'Keyword').map((n) => (n.textContent || '').trim()).filter(Boolean);
  const mesh = by(art, 'DescriptorName').map((n) => (n.textContent || '').trim()).filter(Boolean);
  item.keywords = [...new Set([...kw, ...mesh])].slice(0, 25);
  return item;
}

// ---------- ISBN ----------
function openLibraryToItem(d, isbn) {
  const item = { type: 'book', ext: {} };
  item.title = d.title + (d.subtitle ? ': ' + d.subtitle : '');
  item.author = (d.authors || []).map((a) => parseName(a.name)).filter(Boolean);
  item.publisher = d.publishers && d.publishers[0] && d.publishers[0].name;
  item['publisher-place'] = d.publish_places && d.publish_places[0] && d.publish_places[0].name;
  item.issued = ids.parseDate(d.publish_date);
  item.ISBN = isbn;
  item['number-of-pages'] = d.number_of_pages;
  item.URL = d.url;
  if (d.subjects && d.subjects.length) item.keywords = d.subjects.slice(0, 10).map((s) => s.name);
  if (d.edition_name) item.edition = d.edition_name;
  return item;
}
function googleBooksToItem(v, isbn) {
  const i = v.volumeInfo || {};
  const item = { type: 'book', ext: {} };
  item.title = i.title + (i.subtitle ? ': ' + i.subtitle : '');
  item.author = (i.authors || []).map((a) => parseName(a)).filter(Boolean);
  item.publisher = i.publisher;
  item.issued = ids.parseDate(i.publishedDate);
  item.abstract = stripTags(i.description || '');
  item['number-of-pages'] = i.pageCount;
  item.language = i.language;
  item.ISBN = isbn;
  item.URL = i.infoLink || i.canonicalVolumeLink;
  if (i.categories) item.keywords = i.categories;
  return item;
}

// ---------- URL (meta tags) ----------
function parseAttrs(tag) {
  const o = {};
  for (const m of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) o[m[1].toLowerCase()] = decodeEntities(m[2] != null ? m[2] : m[3] != null ? m[3] : m[4]);
  return o;
}
function htmlToItem(html, url) {
  const meta = {};
  const add = (k, v) => { if (!v) return; (meta[k] = meta[k] || []).push(v.trim()); };
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = parseAttrs(m[0]);
    const key = (a.name || a.property || a.itemprop || '').toLowerCase();
    if (key) add(key, a.content);
  }
  const g = (...ks) => { for (const k of ks) if (meta[k.toLowerCase()] && meta[k.toLowerCase()][0]) return meta[k.toLowerCase()][0]; return ''; };
  const ga = (...ks) => { for (const k of ks) if (meta[k.toLowerCase()] && meta[k.toLowerCase()].length) return meta[k.toLowerCase()]; return []; };
  // JSON-LD
  let ld = null;
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1].trim());
      const nodes = Array.isArray(j) ? j : j['@graph'] || [j];
      const hit = nodes.find((n) => n && /Article|Book|Report|ScholarlyArticle|BlogPosting|Thesis|Dataset|WebPage|CreativeWork/i.test([].concat(n['@type'] || []).join(',')));
      if (hit) { ld = hit; break; }
    } catch { /* JSON-LD inválido */ }
  }
  const ldName = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => (typeof x === 'string' ? x : x && x.name)).filter(Boolean);
  const titleTag = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1];
  const item = { type: 'webpage', ext: {} };
  item.title = g('citation_title', 'dc.title', 'og:title', 'twitter:title') || (ld && (ld.headline || ld.name)) || (titleTag ? decodeEntities(titleTag).replace(/\s+/g, ' ').trim() : '');
  let authors = ga('citation_author', 'dc.creator', 'dc.contributor', 'author', 'article:author').filter((a) => !/^https?:/i.test(a));
  if (!authors.length && ld) authors = ldName(ld.author);
  item.author = authors.flatMap((a) => (/;/.test(a) ? a.split(/\s*;\s*/) : [a])).map((a) => (/,/.test(a) || /\s/.test(a) ? parseName(a) : { literal: a })).filter(Boolean);
  const date = g('citation_publication_date', 'citation_date', 'citation_online_date', 'dc.date', 'dc.date.issued', 'article:published_time', 'datepublished', 'date') || (ld && (ld.datePublished || ld.dateCreated)) || '';
  if (date) item.issued = ids.parseDate(date.replace(/\//g, '-').slice(0, 10));
  const journal = g('citation_journal_title', 'prism.publicationname');
  const conf = g('citation_conference_title', 'citation_conference');
  const bookTitle = g('citation_book_title');
  if (journal) { item.type = 'article-journal'; item['container-title'] = journal; }
  else if (conf) { item.type = 'paper-conference'; item['container-title'] = conf; }
  else if (bookTitle) { item.type = 'chapter'; item['container-title'] = bookTitle; }
  else if (g('citation_dissertation_name')) item.type = 'thesis';
  else if (g('citation_technical_report_institution')) item.type = 'report';
  else if (g('og:type') === 'book' || (ld && /Book/.test([].concat(ld['@type']).join()))) item.type = 'book';
  else if (!item['container-title']) {
    const site = g('og:site_name') || (ld && ld.isPartOf && ld.isPartOf.name) || (ld && ld.publisher && ld.publisher.name) || '';
    if (site) item['container-title'] = site;
  }
  item.volume = g('citation_volume', 'prism.volume');
  item.issue = g('citation_issue', 'prism.number');
  const fp = g('citation_firstpage', 'prism.startingpage'), lp = g('citation_lastpage', 'prism.endingpage');
  if (fp) item.page = lp && lp !== fp ? `${fp}-${lp}` : fp;
  item.publisher = g('citation_publisher', 'dc.publisher', 'prism.publisher') || (ld && ld.publisher && (ld.publisher.name || (typeof ld.publisher === 'string' && ld.publisher))) || '';
  const doi = g('citation_doi', 'dc.identifier.doi', 'prism.doi', 'doi') || ((g('dc.identifier').match(/10\.\d{4,9}\/\S+/) || [])[0]) || '';
  if (doi) item.DOI = ids.normalizeDoi(doi);
  item.ISSN = g('citation_issn', 'prism.issn');
  item.ISBN = g('citation_isbn', 'prism.isbn', 'books:isbn');
  item.abstract = g('citation_abstract', 'dc.description', 'description', 'og:description', 'twitter:description') || (ld && ld.description) || '';
  item.language = g('citation_language', 'dc.language', 'og:locale', 'language') || (/<html[^>]*\blang=["']?([A-Za-z-]+)/i.exec(html) || [])[1] || '';
  const kws = ga('citation_keywords', 'keywords', 'dc.subject', 'article:tag');
  if (kws.length) item.keywords = kws.flatMap((k) => k.split(/\s*[;,]\s*/)).filter(Boolean);
  item.URL = g('citation_abstract_html_url', 'og:url') || ((html.match(/<link[^>]+rel=["']canonical["'][^>]*>/i) || []).map((t) => parseAttrs(t).href)[0]) || url;
  if (/^\//.test(item.URL || '')) item.URL = url;
  const pdf = g('citation_pdf_url');
  if (pdf) item.ext.oaPdfUrl = pdf;
  item.accessed = ids.parseDate(new Date().toISOString().slice(0, 10));
  return item;
}

// ---------- fluxos de rede ----------
async function fetchCrossref(doi) {
  const r = await http('https://api.crossref.org/works/' + encodeURIComponent(doi).replace(/%2F/gi, '/'));
  if (r.status === 404) return null;
  if (!r.ok) throw new ResolveError('Crossref respondeu ' + r.status + '.', 'HTTP');
  return crossrefToItem(jsonOf(r).message);
}
async function fetchDataCite(doi) {
  const r = await http('https://api.datacite.org/dois/' + encodeURIComponent(doi).replace(/%2F/gi, '/'));
  if (r.status === 404) return null;
  if (!r.ok) throw new ResolveError('DataCite respondeu ' + r.status + '.', 'HTTP');
  return dataciteToItem(jsonOf(r).data);
}
async function fetchDoiOrg(doi) {
  const r = await http('https://doi.org/' + doi, { accept: 'application/vnd.citationstyles.csl+json' });
  if (!r.ok) return null;
  return cslToItem(jsonOf(r));
}
async function fetchOpenAlexByDoi(doi) {
  const r = await http('https://api.openalex.org/works/https://doi.org/' + doi);
  if (!r.ok) return null;
  return jsonOf(r);
}
async function enrichOpenAlex(item) {
  const doi = ids.normalizeDoi(item.DOI);
  let w = null;
  if (doi) w = await fetchOpenAlexByDoi(doi);
  else if (item.title) {
    const r = await http('https://api.openalex.org/works?per-page=3&search=' + encodeURIComponent(item.title));
    if (r.ok) { const cand = (jsonOf(r).results || []).find((x) => ids.normTitle(x.title) === ids.normTitle(item.title)); if (cand) w = cand; }
  }
  if (!w) return null;
  const patch = { ext: openAlexExt(w) };
  const abs = invertedIndexToText(w.abstract_inverted_index);
  if (abs && !item.abstract) patch.abstract = abs;
  return patch;
}
async function resolveDoi(doi, { enrich = true } = {}) {
  doi = ids.normalizeDoi(doi);
  if (!doi) throw new ResolveError('DOI inválido.', 'INVALID');
  const warnings = [];
  let item = null, source = '';
  for (const [name, fn] of [['crossref', fetchCrossref], ['datacite', fetchDataCite], ['doi.org', fetchDoiOrg]]) {
    try { item = await fn(doi); } catch (e) { warnings.push(name + ': ' + e.message); }
    if (item && item.title) { source = name; break; }
    item = null;
  }
  if (!item) throw new ResolveError('Não encontrei metadados para o DOI ' + doi + (warnings.length ? ' (' + warnings.join('; ') + ')' : '.'), 'NOT_FOUND');
  item.DOI = doi;
  if (enrich) {
    try {
      const p = await enrichOpenAlex(item);
      if (p) { item.ext = { ...(item.ext || {}), ...p.ext }; if (p.abstract) item.abstract = p.abstract; }
    } catch (e) { warnings.push('openalex: ' + e.message); }
  }
  return { item, source, warnings };
}
async function resolveArxiv(id) {
  const r = await http('https://export.arxiv.org/api/query?id_list=' + encodeURIComponent(id), { accept: 'application/atom+xml' });
  if (!r.ok) throw new ResolveError('arXiv respondeu ' + r.status + '.', 'HTTP');
  const item = arxivToItem(r.text);
  if (!item) throw new ResolveError('arXiv ' + id + ' não encontrado.', 'NOT_FOUND');
  return { item, source: 'arxiv', warnings: [] };
}
async function resolvePmid(pmid) {
  const r = await http('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&retmode=xml&tool=EditorDeDocumentos&id=' + encodeURIComponent(pmid), { accept: 'application/xml' });
  if (!r.ok) throw new ResolveError('PubMed respondeu ' + r.status + '.', 'HTTP');
  const item = pubmedToItem(r.text);
  if (!item || !item.title) throw new ResolveError('PMID ' + pmid + ' não encontrado.', 'NOT_FOUND');
  return { item, source: 'pubmed', warnings: [] };
}
async function resolveIsbn(isbn) {
  const n = ids.normalizeIsbn(isbn);
  if (!n) throw new ResolveError('ISBN inválido.', 'INVALID');
  const warnings = [];
  try {
    const r = await http(`https://openlibrary.org/api/books?bibkeys=ISBN:${n}&format=json&jscmd=data`);
    if (r.ok) { const d = jsonOf(r)['ISBN:' + n]; if (d && d.title) return { item: openLibraryToItem(d, n), source: 'openlibrary', warnings }; }
  } catch (e) { warnings.push('openlibrary: ' + e.message); }
  try {
    const r = await http('https://www.googleapis.com/books/v1/volumes?q=isbn:' + n);
    if (r.ok) { const v = (jsonOf(r).items || [])[0]; if (v && v.volumeInfo && v.volumeInfo.title) return { item: googleBooksToItem(v, n), source: 'googlebooks', warnings }; }
  } catch (e) { warnings.push('googlebooks: ' + e.message); }
  throw new ResolveError('ISBN ' + n + ' não encontrado.' + (warnings.length ? ' (' + warnings.join('; ') + ')' : ''), 'NOT_FOUND');
}
async function resolveUrl(url, { enrich = true } = {}) {
  if (!/^https?:\/\//i.test(url)) throw new ResolveError('URL inválida.', 'INVALID');
  const r = await http(url, { accept: 'text/html,application/xhtml+xml', maxBytes: 1.5 * 1024 * 1024 });
  if (!r.ok) throw new ResolveError('A página respondeu ' + r.status + '.', 'HTTP');
  const item = htmlToItem(r.text, r.url || url);
  const warnings = [];
  if (item.DOI) {
    try { const d = await resolveDoi(item.DOI, { enrich }); d.item.ext = { ...(item.ext || {}), ...(d.item.ext || {}) }; d.item.URL = d.item.URL || url; return { item: d.item, source: 'url+' + d.source, warnings: d.warnings }; } catch (e) { warnings.push('doi: ' + e.message); }
  }
  if (!item.title) throw new ResolveError('Não encontrei metadados nessa página.', 'NOT_FOUND');
  return { item, source: 'url', warnings };
}

// Detecta o identificador no texto e resolve. Retorna { type, value, item, source, warnings }.
async function resolveIdentifier(text, opts = {}) {
  const found = ids.detect(text);
  if (!found.length) throw new ResolveError('Nenhum DOI, arXiv, ISBN, PMID ou URL reconhecido no texto.', 'INVALID');
  let lastErr;
  for (const f of found) {
    try {
      const fn = { doi: resolveDoi, arxiv: resolveArxiv, pmid: resolvePmid, isbn: resolveIsbn, url: resolveUrl }[f.type];
      const r = await fn(f.value, opts);
      return { type: f.type, value: f.value, ...r };
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// Obras do OpenAlex por id (W123...): usado em "Relacionados" e "Referências" (até 50 por chamada)
async function worksByOpenAlexIds(idList, { limit = 25 } = {}) {
  const list = [...new Set((idList || []).map(oaId).filter((x) => /^W\d+$/.test(x)))].slice(0, Math.min(50, limit));
  if (!list.length) return [];
  const r = await http(`https://api.openalex.org/works?per-page=${list.length}&filter=openalex:${list.join('|')}`);
  if (!r.ok) throw new ResolveError('O OpenAlex não respondeu agora.', 'HTTP');
  return (jsonOf(r).results || []).map(openAlexToItem).filter((i) => i.title).map((item) => ({ item, source: 'openalex', sources: ['openalex'] }));
}

// Busca por título/texto livre: candidatos do Crossref e do OpenAlex combinados por DOI.
async function searchCandidates(query, { limit = 8 } = {}) {
  query = String(query || '').trim();
  if (!query) return [];
  const [cr, oa] = await Promise.allSettled([
    http(`https://api.crossref.org/works?rows=${limit}&query.bibliographic=${encodeURIComponent(query)}`).then((r) => (r.ok ? (jsonOf(r).message.items || []).map(crossrefToItem) : [])),
    http(`https://api.openalex.org/works?per-page=${limit}&search=${encodeURIComponent(query)}`).then((r) => (r.ok ? (jsonOf(r).results || []).map(openAlexToItem) : [])),
  ]);
  const out = [];
  const byDoi = new Map();
  for (const [src, res] of [['crossref', cr], ['openalex', oa]]) {
    if (res.status !== 'fulfilled') continue;
    for (const item of res.value) {
      if (!item.title) continue;
      const doi = ids.normalizeDoi(item.DOI);
      const key = doi || 't:' + ids.normTitle(item.title);
      if (byDoi.has(key)) { const c = byDoi.get(key); if (!c.item.abstract && item.abstract) c.item.abstract = item.abstract; c.item.ext = { ...(item.ext || {}), ...(c.item.ext || {}) }; c.sources.push(src); continue; }
      const cand = { item, source: src, sources: [src] };
      byDoi.set(key, cand); out.push(cand);
    }
  }
  if (!out.length && cr.status === 'rejected' && oa.status === 'rejected') throw cr.reason;
  const qn = ids.normTitle(query);
  const score = (c) => { const t = ids.normTitle(c.item.title); return (t === qn ? 100 : t.includes(qn) || qn.includes(t) ? 50 : 0) + (c.sources.length > 1 ? 10 : 0) + Math.min(10, Math.log10((c.item.ext && c.item.ext.citedBy || 0) + 1) * 3); };
  return out.sort((a, b) => score(b) - score(a)).slice(0, limit);
}

module.exports = { UA, setFetch, fetchBinary, ResolveError, http, resolveIdentifier, resolveDoi, resolveArxiv, resolvePmid, resolveIsbn, resolveUrl, searchCandidates, worksByOpenAlexIds, enrichOpenAlex, fetchCrossref, fetchDataCite, fetchDoiOrg, crossrefToItem, dataciteToItem, openAlexToItem, openAlexExt, invertedIndexToText, arxivToItem, pubmedToItem, openLibraryToItem, googleBooksToItem, htmlToItem, stripTags, decodeEntities };
