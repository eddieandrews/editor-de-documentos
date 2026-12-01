// Anotações do leitor: cores/categorias, exportação para Markdown/HTML e utilitários comuns ao leitor e às telas de Estudo.
// Geometria sempre em FRAÇÕES (0–1) da página exibida (origem no canto superior esquerdo), independente do zoom.
import { HL_COLORS } from '../../lookup/index.js';

export { HL_COLORS };
export const CATEGORIES = HL_COLORS.map((c) => ({ name: c.category, color: c.hex }));
export const categoryOf = (color) => (HL_COLORS.find((c) => c.hex.toLowerCase() === String(color || '').toLowerCase()) || {}).category || '';
export const TYPE_LABEL = { highlight: 'Destaque', underline: 'Sublinhado', note: 'Nota', ink: 'Desenho', area: 'Figura' };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const shortDate = (t) => new Date(t || Date.now()).toLocaleDateString('pt-BR');

export function authorsOf(item) {
  const a = (item.author || []).map((n) => n.literal || n.family || '').filter(Boolean);
  return a.length > 2 ? `${a[0]} et al.` : a.join(' e ');
}
export const yearOf = (item) => { const d = item.issued && item.issued['date-parts'] && item.issued['date-parts'][0]; return d && d[0] ? String(d[0]) : ''; };
export const refLabel = (item) => [authorsOf(item), yearOf(item)].filter(Boolean).join(', ');

// ordem de leitura: página, depois posição vertical
export function sortAnns(list) {
  const y = (a) => (a.rects && a.rects[0] ? a.rects[0].y : a.points && a.points[0] && a.points[0][0] ? a.points[0][0].y : 0);
  return [...list].sort((a, b) => a.page - b.page || y(a) - y(b) || a.createdAt - b.createdAt);
}

// Markdown: "## Título — Autor, Ano" e, por página, citações "> texto" com categoria e comentário.
export function toMarkdown(item, anns, { heading = true } = {}) {
  const lines = [];
  if (heading) { lines.push(`# Anotações — ${item.title || 'Sem título'}`, ''); const r = refLabel(item); if (r) lines.push(`*${r}*`, ''); }
  let page = null;
  for (const a of sortAnns(anns)) {
    if (a.page !== page) { page = a.page; lines.push(`## Página ${page}`, ''); }
    const cat = a.category || categoryOf(a.color);
    const tag = cat ? ` **[${cat}]**` : '';
    if (a.type === 'highlight' || a.type === 'underline') lines.push(`> ${String(a.text || '').replace(/\n+/g, ' ')}${tag}`, '');
    else if (a.type === 'area') lines.push(`*(figura na página ${a.page})*${tag}`, '');
    else if (a.type === 'ink') lines.push(`*(desenho na página ${a.page})*`, '');
    if (a.comment) lines.push(a.type === 'note' ? `- ${a.comment.replace(/\n+/g, ' ')}${tag}` : `${a.comment}`, '');
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

// HTML (para a "nota do item" e para colar no Documentos com formatação)
export function toHtml(item, anns, { heading = true } = {}) {
  const out = [];
  if (heading) out.push(`<h3>Anotações de leitura — ${esc(shortDate())}</h3>`);
  let page = null;
  for (const a of sortAnns(anns)) {
    if (a.page !== page) { page = a.page; out.push(`<p><strong>Página ${page}</strong></p>`); }
    const cat = a.category || categoryOf(a.color);
    const tag = cat ? ` <em>[${esc(cat)}]</em>` : '';
    if (a.type === 'highlight' || a.type === 'underline') out.push(`<blockquote>${esc(a.text)}${tag}</blockquote>`);
    else if (a.type === 'area') out.push(`<p><em>(figura)</em>${tag}</p>`);
    else if (a.type === 'ink') out.push('<p><em>(desenho)</em></p>');
    if (a.comment) out.push(`<p>${esc(a.comment)}${a.type === 'note' ? tag : ''}</p>`);
  }
  return out.join('');
}

export async function copyRich({ text, html }) {
  try {
    if (html && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
      return true;
    }
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;left:-999px';
    document.body.append(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* sem permissão */ }
    ta.remove();
    return ok;
  }
}

export function downloadText(name, text, mime = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const safeName = (s) => String(s || 'anotacoes').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'anotacoes';
