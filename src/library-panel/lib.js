// Utilitários compartilhados dos modos para usar a Biblioteca de referências (window.api.library).
// Formatação de itens, "snapshot" CSL-JSON (o que fica gravado dentro dos documentos) e estilo de citação preferido.
export const L = () => window.api.library;
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const DEFAULT_STYLE = 'abnt';
export const STYLE_NAMES = {
  abnt: 'ABNT', apa: 'APA', vancouver: 'Vancouver', ieee: 'IEEE', 'chicago-author-date': 'Chicago (autor-data)', harvard: 'Harvard', mla: 'MLA', nature: 'Nature',
};

export function nameOf(a) {
  if (!a) return '';
  if (a.literal) return a.literal;
  return [a.family, a.given].filter(Boolean).join(', ');
}
export function shortAuthors(item, max = 3) {
  const list = (item.author && item.author.length ? item.author : item.editor) || [];
  const names = list.map((a) => a.family || a.literal || a.given || '').filter(Boolean);
  if (!names.length) return '';
  return names.length > max ? `${names.slice(0, max).join('; ')} et al.` : names.join('; ');
}
export const yearOf = (item) => {
  const p = item && item.issued && item.issued['date-parts'] && item.issued['date-parts'][0];
  return p && p[0] ? String(p[0]) : (item && item.issued && item.issued.literal) || '';
};

// campos CSL que acompanham a citação dentro do documento (nada de arquivos, notas, anotações...)
const CSL_KEYS = ['type', 'title', 'title-short', 'author', 'editor', 'translator', 'issued', 'accessed', 'container-title', 'container-title-short', 'collection-title', 'volume', 'issue', 'page', 'number-of-pages', 'number-of-volumes', 'DOI', 'ISBN', 'ISSN', 'URL', 'PMID', 'publisher', 'publisher-place', 'abstract', 'language', 'edition', 'note', 'genre', 'event', 'event-title', 'event-place', 'source', 'medium', 'section', 'chapter-number', 'collection-number', 'number', 'archive', 'archive_location', 'keyword', 'original-title', 'status'];
export function toSnapshot(item) {
  const out = { id: String(item.id || item.citeKey || ''), type: item.type || 'document' };
  for (const k of CSL_KEYS) if (item[k] != null && item[k] !== '') out[k] = item[k];
  if (item.citeKey) out['citation-key'] = item.citeKey;
  return out;
}
export const entryFor = (item, extra = {}) => ({ id: String(item.id), citeKey: item.citeKey || item['citation-key'] || '', item: toSnapshot(item), ...extra });

export const labelOf = (item) => {
  const a = shortAuthors(item, 2);
  const y = yearOf(item);
  return [a, y].filter(Boolean).join(' ') || item.title || item.citeKey || '';
};

// estilo de citação escolhido (por documento fica no próprio documento; este é só o padrão para documentos novos)
let stylesCache = null;
export async function styles() {
  if (!stylesCache) { try { stylesCache = await L().styles(); } catch { stylesCache = Object.keys(STYLE_NAMES).map((id) => ({ id, title: STYLE_NAMES[id], numeric: ['vancouver', 'ieee', 'nature'].includes(id), defaultLocale: id === 'abnt' ? 'pt-BR' : 'en-US' })); } }
  return stylesCache;
}
export async function localeFor(style) { const s = (await styles()).find((x) => x.id === style); return (s && s.defaultLocale) || 'pt-BR'; }
export async function defaultStyle() { try { return (await L().settings()).defaultStyle || DEFAULT_STYLE; } catch { return DEFAULT_STYLE; } }

// "Referência" formatada (texto simples) de itens, no estilo dado
export async function formatReferences(items, style) {
  const st = style || (await defaultStyle());
  const b = await L().bibliography({ items: items.map(toSnapshot), style: st, locale: await localeFor(st), format: 'text' });
  return b.entries.map((e) => String(e.text || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}
export async function formatCitationText(items, style) {
  const st = style || (await defaultStyle());
  return L().cite({ entries: items.map((it) => ({ item: toSnapshot(it) })), style: st, locale: await localeFor(st), format: 'text' });
}

// arrastar e soltar do painel
export const DRAG_TYPE = 'application/x-biblioteca-itens';
export function readDropped(e) {
  try { const t = e.dataTransfer && e.dataTransfer.getData(DRAG_TYPE); return t ? JSON.parse(t) : null; } catch { return null; }
}
export const hasDrop = (e) => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes(DRAG_TYPE);

// vai para o modo Biblioteca selecionando um item
export function openInLibrary(id, leave) {
  const go = () => window.api.switchMode('library', { select: id, itemId: id, item: id });
  return leave ? leave('library', { select: id, itemId: id, item: id }) : go();
}
export async function openPdf(item) {
  try { await L().openFile({ id: item.id }); } catch (e) { return String(e.message || e); }
  return null;
}
