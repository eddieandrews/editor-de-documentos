// Citações e bibliografias com citeproc-js + estilos CSL empacotados (library/csl/).
'use strict';
const fs = require('fs');
const path = require('path');
const CSL = require('citeproc');
const { toCsl } = require('./formats');

const CSL_DIR = path.join(__dirname, 'csl');
// id curto -> arquivo e metadados. "numeric" indica estilo numérico (a numeração depende da ordem no documento).
const STYLES = [
  { id: 'abnt', title: 'ABNT (NBR 6023 / 10520)', file: 'associacao-brasileira-de-normas-tecnicas.csl', numeric: false, locale: 'pt-BR' },
  { id: 'apa', title: 'APA 7ª edição', file: 'apa.csl', numeric: false, locale: 'en-US' },
  { id: 'vancouver', title: 'Vancouver', file: 'vancouver.csl', numeric: true, locale: 'en-US' },
  { id: 'ieee', title: 'IEEE', file: 'ieee.csl', numeric: true, locale: 'en-US' },
  { id: 'chicago-author-date', title: 'Chicago (autor-data)', file: 'chicago-author-date.csl', numeric: false, locale: 'en-US' },
  { id: 'harvard', title: 'Harvard (Cite Them Right)', file: 'harvard-cite-them-right.csl', numeric: false, locale: 'en-US' },
  { id: 'mla', title: 'MLA', file: 'modern-language-association.csl', numeric: false, locale: 'en-US' },
  { id: 'nature', title: 'Nature', file: 'nature.csl', numeric: true, locale: 'en-US' },
];
const LOCALES = ['pt-BR', 'en-US'];
const listStyles = () => STYLES.map(({ id, title, numeric, locale }) => ({ id, title, numeric, defaultLocale: locale }));

const xmlCache = new Map();
const readCsl = (f) => { if (!xmlCache.has(f)) xmlCache.set(f, fs.readFileSync(path.join(CSL_DIR, f), 'utf8')); return xmlCache.get(f); };
const localeXml = (lang) => {
  const want = LOCALES.find((l) => l.toLowerCase() === String(lang || '').toLowerCase()) || LOCALES.find((l) => l.slice(0, 2) === String(lang || '').slice(0, 2).toLowerCase()) || 'en-US';
  return readCsl('locales/locales-' + want + '.xml');
};
// style: id curto ('abnt'), caminho de .csl, ou o próprio XML CSL.
function resolveStyle(style) {
  const s = style || 'abnt';
  if (/^\s*</.test(s)) return { id: 'custom', xml: s, numeric: /citation-number/.test(s), locale: 'en-US' };
  const known = STYLES.find((x) => x.id === s);
  if (known) return { ...known, xml: readCsl(known.file) };
  if (/\.csl$/i.test(s) && fs.existsSync(s)) { const xml = fs.readFileSync(s, 'utf8'); return { id: path.basename(s), xml, numeric: /citation-number/.test(xml), locale: 'en-US' }; }
  throw new Error('Estilo de citação desconhecido: ' + s);
}

const FORMATS = { html: 'html', text: 'text', rtf: 'rtf' };
const engines = new Map();
function getEngine(style, locale, format) {
  const st = resolveStyle(style);
  const lang = locale || st.locale || 'en-US';
  const key = st.id + '|' + (st.id === 'custom' ? st.xml.length : '') + '|' + lang + '|' + format;
  let e = engines.get(key);
  if (e) return e;
  const store = new Map();
  const sys = {
    retrieveLocale: (l) => localeXml(l || lang),
    retrieveItem: (id) => store.get(String(id)),
  };
  const engine = new CSL.Engine(sys, st.xml, lang, true);
  engine.setOutputFormat(FORMATS[format] || 'html');
  e = { engine, store, style: st, lang };
  engines.set(key, e);
  if (engines.size > 24) engines.delete(engines.keys().next().value);
  return e;
}

// converte item da biblioteca (ou CSL-JSON bruto) em CSL com id estável
function cslFor(it) {
  const c = it && it.type && (it.citeKey || it.id) && it.files !== undefined ? toCsl(it) : { ...it, id: it.id || it.citeKey };
  if (c.URL && !c.accessed && /^(webpage|post|post-weblog|document|dataset|software)$/.test(c.type || '')) {
    const t = new Date((it && it.addedAt) || Date.now());
    c.accessed = { 'date-parts': [[t.getFullYear(), t.getMonth() + 1, t.getDate()]] };
  }
  return c;
}
function register(e, items) {
  const csl = items.map(cslFor);
  for (const c of csl) e.store.set(String(c.id), c);
  return csl;
}

// entradas: [{ item | id, locator, label ('page'|'chapter'|...), prefix, suffix, 'suppress-author', 'author-only' }]
// items: mapa/array de itens da biblioteca para resolver `id`.
function buildCitationItems(entries, lookup) {
  return entries.map((en) => {
    const it = en.item || lookup(en.id || en.citeKey);
    if (!it) throw new Error('Item não encontrado para citação: ' + (en.id || en.citeKey || '?'));
    return { it, ci: { id: String(cslFor(it).id), ...(en.locator ? { locator: String(en.locator), label: en.label || 'page' } : {}), ...(en.prefix ? { prefix: en.prefix } : {}), ...(en.suffix ? { suffix: en.suffix } : {}), ...(en['suppress-author'] ? { 'suppress-author': true } : {}), ...(en['author-only'] ? { 'author-only': true } : {}) } };
  });
}
const toLookup = (items) => { if (typeof items === 'function') return items; const m = new Map((items || []).map((i) => [i.id, i]).concat((items || []).filter((i) => i.citeKey).map((i) => [i.citeKey, i]))); return (id) => m.get(id); };

// Uma citação (cluster) isolada. opts: { style, locale, format: 'html'|'text'|'rtf', items (para resolver id) }
function formatCitation(entries, opts = {}) {
  const format = opts.format || 'html';
  const e = getEngine(opts.style, opts.locale, format);
  const built = buildCitationItems(entries, toLookup(opts.items));
  register(e, built.map((b) => b.it));
  const citation = { citationItems: built.map((b) => b.ci), properties: { noteIndex: e.engine.opt.xclass === 'note' ? 1 : 0 } };
  e.engine.updateItems([...new Set(built.map((b) => b.ci.id))]);
  const out = e.engine.previewCitationCluster(citation, [], [], FORMATS[format] || 'html');
  return out;
}

// Atualiza todas as citações de um documento, em ordem. clusters: [{ id?, citationItems: [entry...] }].
// Retorna { citations: [{ id, text }], bibliography: {...} } — numeração (estilos numéricos) e "ibid./op. cit." consistentes.
function formatCitationClusters(clusters, opts = {}) {
  const format = opts.format || 'html';
  const e = getEngine(opts.style, opts.locale, format);
  const lookup = toLookup(opts.items);
  const note = e.engine.opt.xclass === 'note';
  const built = clusters.map((cl, i) => ({ id: cl.id != null ? cl.id : 'c' + i, b: buildCitationItems(cl.citationItems || cl.items || [], lookup) }));
  const allItems = built.flatMap((x) => x.b.map((y) => y.it));
  register(e, allItems);
  e.engine.restoreProcessorState([]); // limpa o estado de documento anterior
  e.engine.updateItems([]);
  const texts = new Map();
  const done = [];
  built.forEach((cl, i) => {
    const citation = { citationID: 'cid' + i + '_' + Math.random().toString(36).slice(2, 7), citationItems: cl.b.map((y) => y.ci), properties: { noteIndex: note ? i + 1 : 0 } };
    const res = e.engine.processCitationCluster(citation, done.map((d) => [d.citationID, d.noteIndex]), []);
    done.push({ citationID: citation.citationID, noteIndex: citation.properties.noteIndex });
    for (const [, str, cid] of res[1]) texts.set(cid, str);
  });
  const citations = built.map((cl, i) => ({ id: cl.id, text: texts.get(done[i].citationID) || '' }));
  const ordered = [];
  for (const cl of built) for (const y of cl.b) if (!ordered.includes(y.ci.id)) ordered.push(y.ci.id);
  const bibliography = makeBib(e, ordered, format);
  return { citations, bibliography, numeric: e.style.numeric };
}

function makeBib(e, idList, format) {
  e.engine.updateItems(idList);
  const res = e.engine.makeBibliography();
  if (!res) return { entries: [], text: '', html: '' };
  const [params, strs] = res;
  const order = params.entry_ids.map((x) => x[0]);
  const entries = strs.map((s, i) => ({ id: order[i], text: format === 'text' ? s.replace(/\n+$/, '') : s }));
  const joined = entries.map((x) => x.text).join(format === 'text' ? '\n' : '');
  return { entries, text: format === 'html' ? entries.map((x) => x.text.replace(/<[^>]+>/g, '').replace(/&#38;/g, '&')).join('\n') : joined, [format]: joined, html: format === 'html' ? (params.bibstart || '') + joined + (params.bibend || '') : undefined, bibliographyOptions: { hangingindent: !!params.hangingindent, entryspacing: params.entryspacing, linespacing: params.linespacing, 'second-field-align': params['second-field-align'] || false, maxoffset: params.maxoffset } };
}
// Bibliografia independente (ordem do estilo: alfabética ou numérica). opts: { style, locale, format, items }
function formatBibliography(entriesOrItems, opts = {}) {
  const format = opts.format || 'html';
  const e = getEngine(opts.style, opts.locale, format);
  const lookup = toLookup(opts.items);
  const list = (entriesOrItems || []).map((x) => (typeof x === 'string' ? lookup(x) : x.item ? x.item : x.id && !x.type ? lookup(x.id) : x));
  if (list.some((x) => !x)) throw new Error('Item não encontrado na bibliografia.');
  e.engine.restoreProcessorState([]);
  const csl = register(e, list);
  return makeBib(e, csl.map((c) => String(c.id)), format);
}

module.exports = { listStyles, formatCitation, formatCitationClusters, formatBibliography, resolveStyle, STYLES };
