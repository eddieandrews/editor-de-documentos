// Núcleo do aplicativo: editor, configuração de página, páginas na tela e operações de arquivo.
import { Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Link from '@tiptap/extension-link';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import FontFamily from '@tiptap/extension-font-family';
import CharacterCount from '@tiptap/extension-character-count';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { FontSize, ParagraphFormat, TabKey, PageBreak, Cell, HeaderCell, ResizableImage, Search } from './extensions.js';
import { pagination } from './pagination.js';
import { Formula, FormulaBlock, Toc, Comment } from './docExtras.js';
import { Citation, Bibliography } from './citeNodes.js';
import { Footnote } from './footnotes.js';
import { alertBox, dialog, esc } from './menu.js';
import { DEFAULT_PAGE, PAGE_SIZES } from '../docx/common.js';

export const CM = 96 / 2.54; // px por cm
export const GAP = 18;
export const $ = (id) => document.getElementById(id);

const clone = (o) => JSON.parse(JSON.stringify(o));

export const app = {
  editor: null,
  page: clone(DEFAULT_PAGE),
  name: 'Documento1',
  path: null,
  dirty: false,
  zoom: 1,
  web: false,
  pages: [],
  autosave: false,
  hfEdit: null,
  listeners: {},
  on(evt, fn) { (this.listeners[evt] ||= []).push(fn); },
  emit(evt, data) { (this.listeners[evt] || []).forEach((fn) => fn(data)); },
};

// ---------- editor ----------
let pager;
export function createEditor() {
  pager = pagination(layoutValues, renderPages);
  const editor = new Editor({
    element: $('editor'),
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] }, history: { depth: 500 } }),
      Underline, TextStyle, Color, FontFamily, FontSize, ParagraphFormat, TabKey, PageBreak, Search,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Subscript, Superscript,
      ResizableImage.configure({ inline: true, allowBase64: true }),
      Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { rel: null, target: null } }),
      Table.configure({ resizable: true, cellMinWidth: 24 }), TableRow, Cell, HeaderCell,
      TaskList, TaskItem.configure({ nested: true }),
      CharacterCount,
      Formula, FormulaBlock, Toc, Comment, Citation, Bibliography, Footnote,
    ],
    content: '<p></p>',
    editorProps: { attributes: { spellcheck: 'true', lang: 'pt-BR' } },
    onUpdate: () => markDirty(),
    onTransaction: () => app.emit('change'),
    onSelectionUpdate: () => app.emit('selection'),
  });
  editor.registerPlugin(pager.plugin);
  app.editor = editor;
  window.__editor = editor;
  window.__app = app;
  window.__load = (doc, page, name) => loadDocument(doc, page, name, null);
  document.fonts?.addEventListener?.('loadingdone', () => pager.schedule());
  window.addEventListener('resize', () => pager.schedule());
  return editor;
}
export const relayout = () => pager && pager.schedule();

// ---------- página ----------
export function pageDims() {
  const p = app.page;
  const land = p.orientation === 'landscape';
  return { w: land ? p.height : p.width, h: land ? p.width : p.height };
}
function layoutValues() {
  if (app.web) return null;
  const { h } = pageDims();
  const m = app.page.margins;
  return { pageH: h * CM, contentH: (h - m.top - m.bottom) * CM, mt: m.top * CM, mb: m.bottom * CM, gap: GAP };
}

export function applyPage() {
  const { w, h } = pageDims();
  const m = app.page.margins;
  const r = document.documentElement.style;
  r.setProperty('--pw', `${w}cm`);
  r.setProperty('--ph', `${h}cm`);
  r.setProperty('--mt', `${m.top}cm`);
  r.setProperty('--mr', `${m.right}cm`);
  r.setProperty('--mb', `${m.bottom}cm`);
  r.setProperty('--ml', `${m.left}cm`);
  r.setProperty('--hd', `${app.page.headerDist}cm`);
  r.setProperty('--fd', `${app.page.footerDist}cm`);
  updatePrintStyle();
  relayout();
  app.emit('page');
}

export function setPage(patch) {
  Object.assign(app.page, patch);
  if (patch.margins) app.page.margins = { ...app.page.margins, ...patch.margins };
  applyPage();
  markDirty();
}

// Folha de estilo de impressão (@page) usada por Imprimir e Exportar PDF, com cabeçalho/rodapé/número.
function updatePrintStyle() {
  const { w, h } = pageDims();
  const p = app.page;
  const m = p.margins;
  const cssStr = (t) => `"${String(t).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ')}"`;
  const font = 'font: 11pt Aptos, Calibri, sans-serif; color: #000; white-space: pre;';
  $('page-style').textContent = `@media print { :root, body { background: #fff !important; } }
  @page { size: ${w}cm ${h}cm; margin: ${m.top}cm ${m.right}cm ${m.bottom}cm ${m.left}cm; background: #fff;
  ${p.header ? `@top-left { content: ${cssStr(p.header)}; ${font} vertical-align: top; padding-top: ${p.headerDist}cm; }` : ''}
  ${p.footer ? `@bottom-left { content: ${cssStr(p.footer)}; ${font} vertical-align: bottom; padding-bottom: ${p.footerDist + (p.pageNumbers ? 0.5 : 0)}cm; }` : ''}
  ${p.pageNumbers ? `@bottom-center { content: counter(page); ${font} vertical-align: bottom; padding-bottom: ${p.footerDist}cm; }` : ''} }`;
}

// ---------- páginas na tela ----------
function renderPages(layout) {
  app.pages = layout.pages;
  const host = $('pages');
  const sheet = $('sheet');
  if (layout.web) {
    host.innerHTML = '';
    sheet.style.height = '';
    app.emit('layout');
    return;
  }
  while (host.children.length > layout.pages.length) host.lastChild.remove();
  while (host.children.length < layout.pages.length) {
    const d = document.createElement('div');
    d.className = 'page';
    d.innerHTML = '<div class="hf head"><span class="hf-tag" style="top:100%">Cabeçalho</span><div class="htxt"></div></div><div class="hf foot"><span class="hf-tag" style="bottom:100%">Rodapé</span><div class="ftxt"></div><span class="pnum"></span></div>';
    host.appendChild(d);
  }
  layout.pages.forEach((p, i) => {
    const d = host.children[i];
    d.style.top = `${p.top}px`;
    d.style.height = `${p.height}px`;
    d.dataset.page = String(i + 1);
    // página em pé: marca de régua no meio, onde a apresentação passa para a outra metade
    d.classList.toggle('portrait', pageDims().h > pageDims().w * 1.1);
    const ht = d.querySelector('.htxt');
    const ft = d.querySelector('.ftxt');
    if (document.activeElement !== ht && ht.innerText !== app.page.header) ht.innerText = app.page.header || '';
    if (document.activeElement !== ft && ft.innerText !== app.page.footer) ft.innerText = app.page.footer || '';
    const pn = d.querySelector('.pnum');
    pn.textContent = app.page.pageNumbers ? String(i + 1) : '';
    pn.hidden = !app.page.pageNumbers;
    ht.contentEditable = ft.contentEditable = app.hfEdit ? 'plaintext-only' : 'false';
  });
  sheet.style.height = `${layout.total}px`;
  app.emit('layout');
}

// ---------- cabeçalho e rodapé ----------
export function enterHF(which = 'head', pageIndex = 0) {
  app.hfEdit = which;
  document.body.classList.add('hf-edit');
  relayout();
  app.emit('hf', true);
  requestAnimationFrame(() => {
    const pg = $('pages').children[pageIndex] || $('pages').children[0];
    const el = pg?.querySelector(which === 'head' ? '.htxt' : '.ftxt');
    if (!el) return;
    el.contentEditable = 'plaintext-only';
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
}
export function exitHF() {
  if (!app.hfEdit) return;
  app.hfEdit = null;
  document.body.classList.remove('hf-edit');
  document.querySelectorAll('.page .htxt, .page .ftxt').forEach((el) => (el.contentEditable = 'false'));
  applyPage();
  app.emit('hf', false);
  app.editor.commands.focus();
}
document.addEventListener('input', (e) => {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return;
  if (!t.matches('.htxt, .ftxt')) return;
  const head = t.matches('.htxt');
  const text = t.innerText.replace(/\n$/, '');
  if (head) app.page.header = text; else app.page.footer = text;
  document.querySelectorAll(head ? '.page .htxt' : '.page .ftxt').forEach((el) => { if (el !== t) el.innerText = text; });
  markDirty();
});

// ---------- estado do documento ----------
let draftTimer = 0;
let autoTimer = 0;
export function markDirty() {
  app.dirty = true;
  app.rev = (app.rev || 0) + 1;
  updateTitle();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 1000);
  if (app.autosave && app.path) {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => saveDoc(false, true), 2000);
  }
  app.emit('dirty');
}
export function updateTitle() {
  const t = `${app.name} - Editor`;
  const dt = $('doctitle');
  if (document.activeElement !== dt) dt.textContent = app.name;
  dt.contentEditable = app.path ? 'false' : 'plaintext-only'; // com arquivo, renomear é "Salvar Como"
  dt.title = app.path ? app.path : 'Nome do documento (clique para renomear)';
  const ss = $('saveState');
  if (ss) {
    const state = app.dirty ? 'dirty' : app.path ? (app.autosave ? 'auto' : 'saved') : 'new';
    ss.dataset.state = state;
    ss.title = ss.textContent = { dirty: 'Alterações não salvas', auto: 'Salvo automaticamente', saved: 'Salvo', new: 'Novo' }[state];
  }
  document.title = t;
  window.api.setDirty(app.dirty);
}
export function flash(msg) {
  const el = $('sbMsg');
  el.textContent = msg;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => (el.textContent = ''), 3500);
}

const DRAFT = 'editor-draft';
function saveDraft() {
  try {
    localStorage.setItem(DRAFT, JSON.stringify({ doc: app.editor.getJSON(), page: app.page, name: app.name, path: app.path, dirty: app.dirty }));
  } catch { clearDraft(); /* grande demais (imagens): melhor sem rascunho do que restaurar um antigo e desatualizado */ }
}
export function restoreDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) || 'null');
    if (!d || !d.dirty) return false;
    loadDocument(d.doc, d.page, d.name, d.path);
    app.dirty = true;
    updateTitle();
    flash('Documento recuperado do rascunho automático');
    return true;
  } catch { return false; }
}
function clearDraft() { try { localStorage.removeItem(DRAFT); } catch { /* indisponível */ } }

function resetHistory() {
  const { view, state } = app.editor;
  view.updateState(EditorState.create({ doc: state.doc, plugins: state.plugins }));
}

export function loadDocument(doc, page, name, path) {
  exitHF();
  app.page = { ...clone(DEFAULT_PAGE), ...(page || {}), margins: { ...DEFAULT_PAGE.margins, ...((page && page.margins) || {}) } };
  app.name = name || 'Documento1';
  app.path = path || null;
  // documento sem arquivo não tem onde salvar sozinho
  if (!app.path && app.autosave) {
    app.autosave = false;
    $('autosave').setAttribute('aria-checked', 'false');
  }
  try {
    app.editor.commands.setContent(doc || '<p></p>', false);
  } catch (e) {
    alertBox('Editor', `Parte do conteúdo não pôde ser carregada: ${e.message}`);
    app.editor.commands.setContent('<p></p>', false);
  }
  resetHistory();
  app.dirty = false;
  applyPage();
  updateTitle();
  app.editor.commands.focus('start');
  app.emit('loaded');
}

// ---------- recentes ----------
export function recent() {
  try { return JSON.parse(localStorage.getItem('editor-recent') || '[]'); } catch { return []; }
}
function pushRecent(path) {
  if (!path) return;
  try {
    const list = [path, ...recent().filter((p) => p !== path)].slice(0, 12);
    localStorage.setItem('editor-recent', JSON.stringify(list));
  } catch { /* indisponível */ }
}

// ---------- arquivo ----------
export async function confirmDiscard() {
  if (!app.dirty) return true;
  return new Promise((resolve) => {
    dialog({
      title: 'Editor',
      body: `<div style="max-width:420px;line-height:1.5">Deseja salvar as alterações em "${esc(app.name)}"?</div>`,
      buttons: [
        { label: 'Salvar', primary: true, run: () => { saveDoc(false).then((ok) => resolve(!!ok)); } },
        { label: 'Não Salvar', run: () => resolve(true) },
        { label: 'Cancelar', cancel: true, run: () => resolve(false) },
      ],
    });
  });
}

export async function newDoc() {
  if (!(await confirmDiscard())) return;
  loadDocument(null, null, nextUntitled(), null);
  clearDraft();
}
let untitled = 1;
const nextUntitled = () => `Documento${++untitled}`;

export async function openDoc(path) {
  if (!(await confirmDiscard())) return;
  try {
    const r = path ? await window.api.openPath(path) : await window.api.openDocx();
    if (!r) return;
    loadDocument(r.doc, r.page, r.name, r.path);
    pushRecent(r.path);
    clearDraft();
    flash('Documento aberto');
    if (r.warnings && r.warnings.length) {
      dialog({
        title: 'Recursos não suportados',
        width: 520,
        body: `<div style="line-height:1.55">Este documento usa recursos que o Editor ainda não reproduz:<ul style="margin:8px 0 8px 18px;padding:0">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
          Se você salvar por cima do arquivo original, esses itens serão perdidos. Para preservar o original, use <b>Salvar Como</b> com outro nome.</div>`,
        buttons: [{ label: 'Salvar Como...', run: () => { saveDoc(true); } }, { label: 'OK', primary: true, cancel: true }],
      });
    }
  } catch (e) {
    alertBox('Editor', `Não foi possível abrir o arquivo.\n\n${e.message || e}`);
  }
}

// Imagens coladas da web (http/blob) ou em WebP/SVG: o .docx só guarda PNG/JPEG/GIF/BMP, então converte para PNG antes de salvar.
const OK_IMG = /^data:image\/(png|jpe?g|gif|bmp);base64,/i;
async function toPng(src) {
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || 600; c.height = img.naturalHeight || 400;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } catch { return null; }
}
export async function inlineImages(json) {
  const todo = [];
  (function walk(n) {
    if (!n || typeof n !== 'object') return;
    if (n.type === 'image' && n.attrs && n.attrs.src && !OK_IMG.test(n.attrs.src)) todo.push(n);
    (n.content || []).forEach(walk);
  })(json);
  if (!todo.length) return json;
  const cache = new Map();
  await Promise.all(todo.map(async (n) => {
    const src = n.attrs.src;
    if (!cache.has(src)) cache.set(src, toPng(src));
    const out = await cache.get(src);
    if (out) n.attrs = { ...n.attrs, src: out };
  }));
  return json;
}
export async function saveDoc(saveAs = false, silent = false, dir = null) {
  try {
    const rev = app.rev || 0;
    const json = await inlineImages(app.editor.getJSON());
    const r = await window.api.saveDocx({ doc: json, page: app.page, title: app.name, saveAs: saveAs || !!dir, suggested: `${app.name}.docx`, dir });
    if (!r) return false;
    app.name = r.name.replace(/\.docx$/i, '');
    app.path = r.path;
    // editou durante o salvamento (ex.: salvamento automático): continua com alterações pendentes
    const edited = (app.rev || 0) !== rev;
    app.dirty = edited;
    updateTitle();
    pushRecent(r.path);
    if (!edited) clearDraft();
    if (!silent) flash(`Salvo em ${r.path}`);
    app.emit('saved');
    return true;
  } catch (e) {
    alertBox('Editor', `Não foi possível salvar.\n\n${e.message || e}`);
    return false;
  }
}

export async function exportPdf(open = false) {
  const r = await window.api.exportPdf({ open, suggested: `${app.name}.pdf` });
  if (r) flash(open ? 'Pré-visualização aberta' : `PDF salvo em ${r}`);
  return r;
}

export { PAGE_SIZES };
