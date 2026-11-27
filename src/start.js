import './theme.js';
// Tela inicial: escolhe entre Documentos (Word), Planilhas, Apresentações, PDF, Quadro branco e LaTeX.
import { hydrateIcons } from './icons.js';
import { esc } from './menu.js';

hydrateIcons();
const h = new Date().getHours();
document.getElementById('greet').textContent = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';

const go = (mode, payload) => window.api.switchMode(mode, payload);
const ACTIONS = {
  'word-new': () => go('word', { fresh: true }),
  'sheet-new': () => go('sheet', {}),
  'sheet-open': () => go('sheet', { action: 'open' }),
  'slides-new': () => go('slides', {}),
  'slides-open': () => go('slides', { action: 'open' }),
  'word-open': () => go('word', { action: 'open' }),
  'latex-blank': () => go('latex', { action: 'new', template: 'blank' }),
  'latex-example': () => go('latex', { action: 'new', template: 'example' }),
  'latex-github': () => go('latex', { action: 'github' }),
  'latex-zip': () => go('latex', { action: 'zip' }),
  'latex-open': () => go('latex', { action: 'open-folder' }),
  'pdf-open': () => go('pdf', { action: 'open' }),
  'pdf-create': () => go('pdf', { action: 'create' }),
  'board-new': () => go('board', {}),
  'board-open': () => go('board', { action: 'open' }),
  palette: () => import('./paletteDialog.js').then((m) => m.openPaletteDialog()),
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go], [data-doc], [data-tex], [data-pdf], [data-board]');
  if (!b) return;
  if (b.dataset.pdf) go('pdf', { open: b.dataset.pdf });
  else if (b.dataset.board) go('board', { open: b.dataset.board });
  else if (b.dataset.go) ACTIONS[b.dataset.go](b);
  else if (b.dataset.doc) go('word', { open: b.dataset.doc });
  else go('latex', { root: b.dataset.tex });
});

let docs = [];
try { docs = JSON.parse(localStorage.getItem('editor-recent') || '[]'); } catch { /* sem recentes */ }
// documento com alterações não salvas (ex.: o app fechou de repente): oferece recuperar
let draft = null;
try { draft = JSON.parse(localStorage.getItem('editor-draft') || 'null'); } catch { /* sem rascunho */ }
if (draft && draft.dirty) {
  document.getElementById('recDocs').insertAdjacentHTML('beforeend', `<button data-recover="1"><i data-icon="doc"></i><span><b>Recuperar: ${esc(draft.name || 'Documento')}</b><small>Alterações não salvas da última sessão</small></span></button>`);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-recover]')) go('word', { recover: true }); });
document.getElementById('recDocs').insertAdjacentHTML('beforeend', docs.length
  ? docs.slice(0, 10).map((p) => `<button data-doc="${esc(p)}"><i data-icon="doc"></i><span>${esc(p.split(/[\\/]/).pop())}<small>${esc(p)}</small></span></button>`).join('')
  : '<div class="empty">Nenhum documento recente.</div>');
window.api.call('latex:recent').then((r) => {
  const list = r.ok ? r.value : [];
  document.getElementById('recTex').insertAdjacentHTML('beforeend', list.length
    ? list.slice(0, 10).map((p) => `<button data-tex="${esc(p.root)}"><span class="tx">TeX</span><span>${esc(p.name)}<small>${esc(p.root)}</small></span></button>`).join('')
    : '<div class="empty">Nenhum projeto recente.</div>');
  hydrateIcons();
});
// PDFs recentes do editor de PDF (se o canal falhar, a lista some)
window.api.call('pdf:recent', {}).then((r) => {
  if (!r.ok || !r.value?.length) return;
  const box = document.getElementById('recPdf');
  box.hidden = false;
  box.insertAdjacentHTML('beforeend', r.value.slice(0, 10).map((p) => `<button data-pdf="${esc(p.path)}"><i data-icon="pdfApp"></i><span>${esc(p.name)}<small>${esc(p.path)}</small></span></button>`).join(''));
  hydrateIcons();
}).catch(() => {});
// quadros brancos recentes
window.api.call('board:recent', {}).then((r) => {
  if (!r.ok || !r.value?.length) return;
  const box = document.getElementById('recBoard');
  box.hidden = false;
  box.insertAdjacentHTML('beforeend', r.value.slice(0, 10).map((p) => `<button data-board="${esc(p.path)}"><i data-icon="boardApp"></i><span>${esc(p.name)}<small>${esc(p.path)}</small></span></button>`).join(''));
  hydrateIcons();
}).catch(() => {});
hydrateIcons();
