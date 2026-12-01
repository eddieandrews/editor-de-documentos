// Estado compartilhado da Biblioteca (um objeto simples + barramento de eventos) e acesso ao backend.
import { dialog, alertBox } from '../menu.js';
import { esc, ls, lsSet } from './util.js';

export const api = window.api.library;
const listeners = new Map();
export const on = (ev, fn) => { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev).delete(fn); };
export const emit = (ev, ...a) => { for (const fn of [...(listeners.get(ev) || [])]) { try { fn(...a); } catch (e) { console.error(e); } } };

export const S = {
  view: 'overview',                    // overview | library | projects | collections | reading | study
  scope: { kind: 'all', id: null },    // all | starred | unread | recent | unfiled | collection | project | search | tag | trash
  text: '',
  filters: { year: '', type: '', tag: '', status: '' },
  sort: ls('lib-sort', { by: 'addedAt', dir: 'desc' }),
  mode: ls('lib-mode', 'list'),        // list | grid
  cols: ls('lib-cols', null),
  treeOpen: ls('lib-tree', true),
  detailOpen: ls('lib-detail', true),
  detailTab: 'details',
  openProject: null,                   // id do projeto aberto na tela Projetos
  items: [], total: 0,                 // resultado da lista atual
  all: [],                             // todos os itens (leve): painel, contagens e facetas
  trashCount: 0,
  sel: new Set(), anchor: null, focus: null,
  stats: { items: 0, trash: 0, collections: 0, projects: 0, annotations: 0, withFile: 0, unread: 0 },
  tree: [], cols_flat: [], projects: [], searches: [], tags: [], styles: [], settings: {},
  collapsed: new Set(ls('lib-collapsed', [])),
  style: ls('lib-style', null), locale: ls('lib-locale', null),
  ready: false,
};

// ---------- avisos ----------
export function toast(msg, { kind = '', ms = 3200, action } = {}) {
  const box = document.getElementById('toasts');
  if (!box) return;
  for (const o of box.children) if (o.dataset.msg === String(msg)) o.remove();
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.dataset.msg = msg; t.setAttribute('role', 'status');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').addEventListener('click', () => { t.remove(); action.run(); });
  box.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 350);
}
export const fail = (e) => { console.error(e); toast(String(e && e.message ? e.message : e), { kind: 'err', ms: 5000 }); };
// executa uma ação do backend mostrando falhas como aviso
export const safe = async (fn) => { try { return await fn(); } catch (e) { fail(e); return undefined; } };

export function ask(title, html, okLabel = 'Excluir', danger = true) {
  return new Promise((resolve) => {
    dialog({
      title, width: 440, body: `<div style="line-height:1.5">${html}</div>`,
      buttons: [{ label: okLabel, primary: true, run: () => { resolve(true); } }, { label: 'Cancelar', cancel: true, run: () => { resolve(false); } }],
      onOpen: (d) => { if (danger) d.el.classList.add('danger'); },
    });
  });
}
export { alertBox };

// ---------- consultas ----------
export function scopeQuery() {
  const { kind, id } = S.scope;
  const q = {};
  if (kind === 'starred') q.starred = true;
  else if (kind === 'unread') q.readStatus = 'não lido';
  else if (kind === 'unfiled') q.unfiled = true;
  else if (kind === 'collection') q.collection = id;
  else if (kind === 'project') q.project = id;
  else if (kind === 'tag') q.tags = [id];
  else if (kind === 'trash') q.trash = true;
  return q;
}
export function buildQuery() {
  const q = { ...scopeQuery(), light: true };
  if (S.text.trim()) q.text = S.text.trim();
  const f = S.filters;
  if (f.year) { const [a, b] = String(f.year).split('-'); if (b) { q.yearFrom = a; q.yearTo = b; } else q.year = a; }
  if (f.type) q.type = f.type;
  if (f.tag) q.tags = [...(q.tags || []), f.tag];
  if (f.status) q.readStatus = f.status;
  q.sort = S.scope.kind === 'recent' ? { by: 'lastOpened', dir: 'desc' } : (S.text.trim() && S.sort.by === 'relevance') || S.sort.by !== 'addedAt' || S.sort.dir !== 'desc' ? { by: S.sort.by, dir: S.sort.dir } : { by: 'addedAt', dir: 'desc' };
  return q;
}

let loadSeq = 0;
export async function loadList() {
  const seq = ++loadSeq;
  let r;
  if (S.scope.kind === 'search') {
    const s = S.searches.find((x) => x.id === S.scope.id);
    r = await api.list({ ...(s ? s.query : {}), ...(S.text.trim() ? { text: S.text.trim() } : {}), light: true });
  } else r = await api.list(buildQuery());
  if (seq !== loadSeq) return false;
  let items = r.items;
  if (S.scope.kind === 'recent') items = items.filter((i) => i.readingProgress && i.readingProgress.lastOpened);
  S.items = items; S.total = items.length;
  const ids = new Set(items.map((i) => i.id));
  for (const id of [...S.sel]) if (!ids.has(id)) S.sel.delete(id);
  return true;
}
export async function loadMeta() {
  const [settings, stats, tree, flat, projects, searches, tags, all, trash] = await Promise.all([
    api.settings(), api.stats(), api.collectionTree(), api.collections(), api.projects(), api.searches(), api.tags(), api.list({ light: true }), api.list({ light: true, trash: true, limit: 1 }),
  ]);
  Object.assign(S, { settings, stats, tree, cols_flat: flat, projects, searches, tags, all: all.items, trashCount: trash.total });
  if (!S.styles.length) { try { S.styles = await api.styles(); } catch { S.styles = []; } }
  S.style = S.style || settings.defaultStyle || 'abnt';
  S.locale = S.locale || settings.defaultLocale || 'pt-BR';
}
export async function refresh({ list = true } = {}) {
  await loadMeta();
  if (list && S.view === 'library') await loadList();
  S.ready = true;
  emit('data');
}
export const getItem = (id) => S.items.find((i) => i.id === id) || S.all.find((i) => i.id === id) || null;
export const colName = (id) => (S.cols_flat.find((c) => c.id === id) || {}).name || '';
export const projName = (id) => (S.projects.find((p) => p.id === id) || {}).name || '';
export const selectedIds = () => [...S.sel];
export function persist() { lsSet('lib-sort', S.sort); lsSet('lib-mode', S.mode); lsSet('lib-tree', S.treeOpen); lsSet('lib-detail', S.detailOpen); lsSet('lib-collapsed', [...S.collapsed]); lsSet('lib-style', S.style); lsSet('lib-locale', S.locale); if (S.cols) lsSet('lib-cols', S.cols); }

// ---------- leitor (módulo de outro autor; substituto inofensivo se ainda não existir) ----------
let readerMod = null;
export async function openInReader(itemId, fileId) {
  try {
    readerMod = readerMod || (await import('@reader'));
    if (readerMod.openReader) { await readerMod.openReader(itemId, fileId, { onClose: () => refresh().catch(() => {}) }); return true; }
  } catch (e) { console.warn('leitor indisponível', e); }
  try { await api.openFile({ id: itemId, fileId }); return true; } catch (e) { fail(e); return false; }
}
