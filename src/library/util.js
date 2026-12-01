// Funções puras da Biblioteca: texto, autores, datas, tipos de obra e cores.
import { ICONS } from '../icons.js';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const debounce = (fn, ms = 120) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = (...a) => { clearTimeout(t); fn(...a); }; return d; };
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const ls = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

// ---------- tipos de obra ----------
export const TYPES = {
  'article-journal': { label: 'Artigo', plural: 'Artigos', color: '#1A6FB0', icon: 'lbDocx' },
  article: { label: 'Preprint', plural: 'Preprints', color: '#3B7DD8', icon: 'lbDocx' },
  book: { label: 'Livro', plural: 'Livros', color: '#9A5B13', icon: 'lbBooks' },
  chapter: { label: 'Capítulo', plural: 'Capítulos', color: '#B0701C', icon: 'lbBookOpen' },
  'paper-conference': { label: 'Congresso', plural: 'Congressos', color: '#0E7C86', icon: 'lbUsers' },
  thesis: { label: 'Tese', plural: 'Teses', color: '#7B3F8E', icon: 'lbStudy' },
  report: { label: 'Relatório', plural: 'Relatórios', color: '#5C6B73', icon: 'lbNote' },
  webpage: { label: 'Página web', plural: 'Páginas web', color: '#4B7A2B', icon: 'lbLink' },
  dataset: { label: 'Dados', plural: 'Dados', color: '#A4133C', icon: 'lbDisk' },
  'article-magazine': { label: 'Revista', plural: 'Revistas', color: '#C0392B', icon: 'lbDocx' },
  'article-newspaper': { label: 'Jornal', plural: 'Jornais', color: '#6B6B6B', icon: 'lbDocx' },
  document: { label: 'Documento', plural: 'Documentos', color: '#5C6B73', icon: 'lbNote' },
};
export const typeInfo = (t) => TYPES[t] || { label: t ? t.replace(/-/g, ' ') : 'Documento', plural: 'Outros', color: '#5C6B73', icon: 'lbNote' };
export const TYPE_OPTIONS = ['article-journal', 'book', 'chapter', 'paper-conference', 'thesis', 'report', 'webpage', 'article', 'dataset', 'article-magazine', 'article-newspaper', 'document'];

export const STATUS = [
  { id: 'não lido', label: 'Não lido', icon: 'lbDot' },
  { id: 'lendo', label: 'Lendo', icon: 'lbBookOpen' },
  { id: 'lido', label: 'Lido', icon: 'lbCheckCircle' },
];

export const PROJECT_COLORS = ['#1A6FB0', '#0E6B73', '#4B7A2B', '#A5620B', '#A4133C', '#7B3F8E', '#4A57A6', '#8A5A44'];
export const PROJECT_EMOJIS = ['📚', '🔬', '🧪', '🧠', '🎓', '📝', '🌍', '💡', '⚖️', '🩺', '📊', '🏛️'];

// ---------- autores e datas ----------
export const nameStr = (n) => (!n ? '' : n.literal ? n.literal : [n.given, n.family].filter(Boolean).join(' '));
export const nameSorted = (n) => (!n ? '' : n.literal ? n.literal : [n.family, n.given].filter(Boolean).join(', '));
export const family = (n) => (!n ? '' : n.family || n.literal || '');
export const authorsOf = (it) => (it.author && it.author.length ? it.author : it.editor || []);
export function authorsShort(it) {
  const a = authorsOf(it);
  if (!a.length) return '';
  if (a.length === 1) return family(a[0]);
  if (a.length === 2) return `${family(a[0])} e ${family(a[1])}`;
  return `${family(a[0])} et al.`;
}
export const authorsFull = (it) => authorsOf(it).map(nameStr).join('; ');
export const yearOf = (it) => { const d = it.issued && it.issued['date-parts'] && it.issued['date-parts'][0]; return d && d[0] ? Number(d[0]) : 0; };
export const venueOf = (it) => it['container-title'] || it.publisher || '';
export const initials = (it) => { const t = String(it.title || '?').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/); return ((t[0] || '?')[0] + (t[1] ? t[1][0] : '')).toUpperCase(); };
export const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export function fmtDate(t) { return t ? new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).replace('.', '') : ''; }
export function ago(t) {
  if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  const d = Math.floor(s / 86400);
  if (d === 1) return 'ontem';
  if (d < 30) return `há ${d} dias`;
  if (d < 365) return `há ${Math.floor(d / 30)} ${Math.floor(d / 30) === 1 ? 'mês' : 'meses'}`;
  return fmtDate(t);
}
export function until(t) {
  if (!t) return null;
  const d = Math.ceil((new Date(t).setHours(23, 59, 59) - Date.now()) / 86400000);
  return d;
}
export const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n || 0} B`);
export const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`);
export function progressOf(it) {
  const p = it.readingProgress || {};
  if (it.readStatus === 'lido') return 1;
  if (p.pages) return clamp((p.page || 0) / p.pages, 0, 1);
  return 0;
}
export const hasFile = (it) => (it.files || []).length > 0;
export const pdfFile = (it) => (it.files || []).find((f) => /pdf/i.test(f.mime || f.name)) || (it.files || [])[0] || null;
export const fileKind = (p) => ((String(p).match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
export const DOC_KINDS = { docx: 'Documento', tex: 'LaTeX', pptx: 'Apresentação', xlsx: 'Planilha', quadro: 'Quadro', pdf: 'PDF', other: 'Arquivo' };
export const DOC_MODE = { docx: 'word', tex: 'latex', pptx: 'slides', xlsx: 'sheet', quadro: 'board', pdf: 'pdf' };
export const DOC_ICON = { docx: 'docApp', tex: 'latexApp', pptx: 'slidesApp', xlsx: 'sheetApp', quadro: 'boardApp', pdf: 'pdfApp', other: 'lbNote' };
export const guessKind = (p) => { const e = fileKind(p); return e === 'tex' ? 'tex' : ['docx', 'doc'].includes(e) ? 'docx' : ['pptx', 'ppsx'].includes(e) ? 'pptx' : ['xlsx', 'xlsm', 'csv'].includes(e) ? 'xlsx' : e === 'quadro' ? 'quadro' : e === 'pdf' ? 'pdf' : 'other'; };

// ---------- HTML de notas: lista branca de marcação ----------
const OK_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'UL', 'OL', 'LI', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'MARK', 'A', 'CODE', 'PRE', 'SPAN', 'DIV', 'SUB', 'SUP', 'HR']);
export function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}`, 'text/html');
  const walk = (n) => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) continue;
      if (c.nodeType !== 1 || !OK_TAGS.has(c.tagName)) { if (c.nodeType === 1 && /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(c.tagName)) { c.remove(); continue; } while (c.firstChild) n.insertBefore(c.firstChild, c); c.remove(); continue; }
      for (const a of [...c.attributes]) if (!(c.tagName === 'A' && a.name === 'href' && /^(https?:|mailto:)/i.test(a.value))) c.removeAttribute(a.name);
      walk(c);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
export const htmlText = (html) => { const d = document.createElement('div'); d.innerHTML = sanitize(html); return d.textContent.replace(/\s+/g, ' ').trim(); };

// ---------- área de transferência ----------
export async function copyText(text, html) {
  try {
    if (html && window.ClipboardItem) { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]); return true; }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* sem cópia */ }
    t.remove();
    return ok;
  }
}

// ícone em linha (SVG de ICONS), sem passar por hydrateIcons
export const ic = (name, cls = '') => `<i class="ic${cls ? ' ' + cls : ''}" aria-hidden="true">${ICONS[name] || ''}</i>`;
