// Painel lateral "Biblioteca" comum a TODOS os modos (Documentos, LaTeX, Planilhas, Apresentações, PDF, Quadro branco).
// O shell (src/shell/shell.js e lite.js) cria o item "Biblioteca" no menu lateral e chama initLibraryPanel(cfg) com o que
// o modo sabe fazer:
//   cfg = {
//     mode, kind ('docx'|'tex'|'pptx'|'xlsx'|'quadro'|'pdf'),
//     getPath() -> caminho do arquivo/projeto aberto (ou null), getTitle() -> nome,
//     cite?(entries)        // "Citar": entries = [{ id, citeKey, item, ... }]  (Documentos e LaTeX)
//     insertRef?(items, texts) // "Inserir referência": texto da referência formatada (Planilhas, Slides, Quadro, ...)
//     docItems?() -> Promise<item[]>   // referências usadas neste documento
//     leave?(mode, payload)  // sai do modo (com confirmação do modo) -> Biblioteca/PDF
//   }
// O painel é uma sobreposição à direita (não mexe no layout do modo). Itens podem ser arrastados para o documento
// (tipo DRAG_TYPE em src/library-panel/lib.js; cada modo trata o "drop" se quiser).
import { L, esc, shortAuthors, yearOf, entryFor, formatReferences, defaultStyle, DRAG_TYPE, openInLibrary, STYLE_NAMES, styles } from './lib.js';
import { ensureCss, modal } from './ui.js';

let cfg = null;
let root = null;
let st = null;
let off = null;
let timer = 0;
let seq = 0;

const CSS = `
.lbp-panel { position: fixed; right: 10px; bottom: 10px; width: 350px; max-width: calc(100vw - 110px); z-index: 900; background: var(--lb-bg); border-radius: 14px; box-shadow: 0 12px 38px rgba(40,10,20,.26), 0 0 0 1px rgba(40,10,20,.08); display: flex; flex-direction: column; overflow: hidden; }
.lbp-panel[hidden] { display: none; }
.lbp-panel .ph { display: flex; align-items: center; padding: 10px 12px 6px; gap: 6px; }
.lbp-panel .ph b { font-size: 14px; flex: 1; }
.lbp-panel .ph button { border: 0; background: none; font-size: 18px; line-height: 1; color: var(--lb-muted); padding: 0 4px; }
.lbp-panel .pbar { display: flex; flex-direction: column; gap: 6px; padding: 0 12px 8px; border-bottom: 1px solid var(--lb-line); }
.lbp-panel .pbar .row { display: flex; gap: 6px; align-items: center; }
.lbp-panel .pbar .row label { color: var(--lb-muted); font-size: 12px; white-space: nowrap; }
.lbp-panel .pbar .row select { flex: 1; }
.lbp-panel .pbar input[type=search] { width: 100%; }
.lbp-panel .tabs { display: flex; gap: 4px; }
.lbp-panel .tabs button { flex: 1; border: 0; background: none; padding: 5px 4px; border-bottom: 2px solid transparent; color: var(--lb-muted); font-weight: 600; }
.lbp-panel .tabs button.on { color: var(--lb-accd); border-color: var(--lb-acc); }
.lbp-panel .list { overflow: auto; padding: 8px 10px 12px; display: flex; flex-direction: column; gap: 7px; flex: 1; min-height: 120px; }
.lbp-card { border: 1px solid var(--lb-line); border-radius: 10px; padding: 8px 10px; background: var(--lb-bg); cursor: grab; display: flex; flex-direction: column; gap: 4px; }
.lbp-card:hover { border-color: var(--lb-acc); box-shadow: 0 1px 6px rgba(0,0,0,.08); }
.lbp-card .t { font-weight: 600; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.lbp-card .m { color: var(--lb-muted); font-size: 12px; }
.lbp-card .m code { background: var(--lb-hover); padding: 0 4px; border-radius: 4px; }
.lbp-card .miss { color: #b3261e; font-size: 12px; }
.lbp-card .acts { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 2px; }
.lbp-panel .foot { padding: 6px 12px; border-top: 1px solid var(--lb-line); color: var(--lb-muted); font-size: 12px; display: flex; gap: 8px; align-items: center; }
.lbp-panel .foot span { flex: 1; }
.lbp-toast { position: absolute; left: 12px; right: 12px; bottom: 40px; background: #2b2b2b; color: #fff; padding: 6px 10px; border-radius: 8px; font-size: 12px; }
`;

export function isOpen() { return !!root && !root.hidden; }
export function context() { return cfg; }

async function docPath() { try { return (cfg.getPath && cfg.getPath()) || null; } catch { return null; } }

function toast(msg) {
  if (!root) return;
  const t = document.createElement('div');
  t.className = 'lbp-toast';
  t.textContent = msg;
  root.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

function build() {
  ensureCss();
  const s = document.createElement('style');
  s.id = 'lbp-panel-style';
  s.textContent = CSS;
  document.head.appendChild(s);
  root = document.createElement('aside');
  root.className = 'lbp-root lbp-panel';
  root.id = 'libpanel';
  root.hidden = true;
  root.setAttribute('aria-label', 'Biblioteca de referências');
  root.innerHTML = `<div class="ph"><b>Biblioteca</b><button class="lb-refresh" title="Atualizar" type="button">⟳</button><button class="lb-close" title="Fechar (Esc)" type="button">×</button></div>
<div class="pbar">
  <div class="row"><label for="lbpProj">Projeto:</label><select id="lbpProj" class="lb-proj" title="Projeto da Biblioteca ligado a este documento"></select></div>
  <input type="search" class="lb-q" placeholder="Buscar referências..." autocomplete="off" aria-label="Buscar na Biblioteca">
  <div class="row"><label>Mostrar:</label><select class="lb-scope" title="Filtro"></select></div>
  <div class="tabs"><button class="on" data-t="lib" type="button">Biblioteca</button><button data-t="doc" type="button">Neste documento</button></div>
</div>
<div class="list" role="list"></div>
<div class="foot"><span class="lb-count"></span><button class="lbp-btn sm lb-open" type="button" title="Abrir o modo Biblioteca">Abrir Biblioteca</button></div>`;
  document.body.appendChild(root);
  st = { tab: 'lib', projects: [], collections: [], scope: '', link: null, items: [], docItems: [], total: 0 };
  root.querySelector('.lb-close').addEventListener('click', close);
  root.querySelector('.lb-refresh').addEventListener('click', () => refresh(true));
  root.querySelector('.lb-open').addEventListener('click', () => openInLibrary(null, cfg.leave));
  root.querySelector('.lb-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 90); });
  root.querySelector('.lb-scope').addEventListener('change', (e) => { st.scope = e.target.value; load(); });
  root.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; st.tab = b.dataset.t; root.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b)); root.querySelector('.lb-q').style.display = st.tab === 'doc' ? 'none' : ''; root.querySelector('.lb-scope').closest('.row').style.display = st.tab === 'doc' ? 'none' : ''; load(); });
  root.querySelector('.lb-proj').addEventListener('change', onProject);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  // Esc também fecha o painel quando o foco não está num campo de texto (ex.: logo depois de abri-lo pelo botão lateral)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !isOpen() || root.contains(e.target)) return;
    if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"], .menu, .overlay, .cmdk')) return;
    e.preventDefault(); e.stopImmediatePropagation(); close();
  });
  off = window.api.library.onChange(() => { if (isOpen()) { clearTimeout(timer); timer = setTimeout(() => refresh(false), 250); } });
  placeTop();
  window.addEventListener('resize', placeTop);
}
function placeTop() {
  if (!root) return;
  const m = document.getElementById('main') || document.getElementById('titlebar');
  const top = m ? Math.max(0, Math.round(m.getBoundingClientRect().top)) : 56;
  root.style.top = `${top + (document.getElementById('main') ? 4 : 8)}px`;
}

async function loadMeta() {
  try { st.projects = await L().projects(); } catch { st.projects = []; }
  try { st.collections = await L().collections(); } catch { st.collections = []; }
  const p = await docPath();
  st.link = null;
  if (p) { try { const r = await L().projectsForDocument({ path: p, includeParents: true }); st.link = (r && r[0] && r[0].id) || null; } catch { /* sem projeto */ } }
  const sel = root.querySelector('.lb-proj');
  sel.innerHTML = `<option value="">(nenhum)</option>${st.projects.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}<option value="__new">+ Novo projeto...</option>`;
  sel.value = st.link || '';
  sel.disabled = !p;
  sel.title = p ? 'Projeto da Biblioteca ligado a este documento' : 'Salve o documento para ligá-lo a um projeto';
  const sc = root.querySelector('.lb-scope');
  const prev = st.scope;
  sc.innerHTML = `<option value="">Toda a Biblioteca</option>${st.projects.map((x) => `<option value="p:${esc(x.id)}">Projeto: ${esc(x.name)}</option>`).join('')}${st.collections.map((c) => `<option value="c:${esc(c.id)}">Coleção: ${esc(c.name)}</option>`).join('')}<option value="s:1">Com estrela</option>`;
  if (prev && [...sc.options].some((o) => o.value === prev)) sc.value = prev;
  else if (st.link && !st.scopeTouched) { sc.value = `p:${st.link}`; }
  st.scope = sc.value;
}

async function onProject(e) {
  const sel = e.target;
  const p = await docPath();
  if (!p) return;
  const title = (cfg.getTitle && cfg.getTitle()) || '';
  try {
    let to = sel.value;
    if (to === '__new') {
      const name = await askName('Novo projeto', title || 'Meu projeto');
      if (!name) { sel.value = st.link || ''; return; }
      const proj = await L().createProject({ name });
      to = proj.id;
    }
    if (st.link && st.link !== to) await L().unlinkDocument({ projectId: st.link, path: p });
    if (to) await L().linkDocument({ projectId: to, path: p, title, kind: cfg.kind || 'other' });
    st.scopeTouched = false;
    st.scope = to ? `p:${to}` : '';
    await loadMeta();
    if (to) root.querySelector('.lb-scope').value = `p:${to}`; st.scope = root.querySelector('.lb-scope').value;
    load();
    toast(to ? 'Documento ligado ao projeto.' : 'Documento desligado do projeto.');
  } catch (err) { toast(err.message); }
}
function askName(title, def) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.value = def; inp.style.width = '100%'; inp.setAttribute('aria-label', 'Nome');
    let v = null;
    const api = modal({ title, body: inp, width: 380, buttons: [{ label: 'Cancelar' }, { label: 'Criar', primary: true, run: () => { v = inp.value.trim(); if (!v) return false; } }], onClose: () => resolve(v) });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); api.primary.click(); } });
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  });
}

async function load() {
  if (!root) return;
  const my = ++seq;
  const list = root.querySelector('.list');
  let items = []; let total = 0;
  try {
    if (st.tab === 'doc') {
      items = cfg.docItems ? await cfg.docItems() : [];
      total = items.length;
      st.docItems = items;
    } else {
      const q = { text: root.querySelector('.lb-q').value.trim() || undefined, limit: 120, light: true, sort: root.querySelector('.lb-q').value.trim() ? 'relevance' : { by: 'modifiedAt', dir: 'desc' } };
      const sc = st.scope || '';
      if (sc.startsWith('p:')) q.project = sc.slice(2); else if (sc.startsWith('c:')) q.collection = sc.slice(2); else if (sc === 's:1') q.starred = true;
      const r = await L().list(q);
      items = r.items || []; total = r.total ?? items.length;
    }
  } catch (e) { if (my === seq) list.innerHTML = `<div class="lbp-empty">${esc(e.message)}</div>`; return; }
  if (my !== seq) return;
  st.items = items;
  root.querySelector('.lb-count').textContent = st.tab === 'doc' ? `${items.length} referência${items.length === 1 ? '' : 's'} no documento` : `${total} referência${total === 1 ? '' : 's'}`;
  list.innerHTML = '';
  if (!items.length) { list.innerHTML = `<div class="lbp-empty">${st.tab === 'doc' ? 'Nenhuma referência usada neste documento ainda.' : 'Nenhuma referência encontrada.'}</div>`; return; }
  for (const it of items) list.appendChild(card(it));
}

function card(it) {
  const d = document.createElement('div');
  d.className = 'lbp-card';
  d.draggable = true;
  d.setAttribute('role', 'listitem');
  d.dataset.id = it.id;
  const meta = [shortAuthors(it, 3), yearOf(it), it['container-title']].filter(Boolean).join(' · ');
  d.innerHTML = `<div class="t">${esc(it.title || '(sem título)')}</div><div class="m">${esc(meta)}${it.citeKey ? ` · <code>${esc(it.citeKey)}</code>` : ''}</div>${it.missing ? '<div class="miss">Não está na sua Biblioteca</div>' : ''}<div class="acts"></div>`;
  const acts = d.querySelector('.acts');
  const add = (label, title, fn, pri) => { const b = document.createElement('button'); b.type = 'button'; b.className = `lbp-btn sm${pri ? ' pri' : ''}`; b.textContent = label; b.title = title; b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); acts.appendChild(b); return b; };
  if (cfg.cite) add('Citar', 'Inserir citação no documento', () => cfg.cite([entryFor(it)]), true);
  if (cfg.insertRef) add('Inserir referência', 'Inserir a referência formatada', () => insertRef([it]), !cfg.cite);
  if (!it.missing) add('Abrir na Biblioteca', 'Abrir este item no modo Biblioteca', () => openInLibrary(it.id, cfg.leave));
  if (!it.missing && it.files && it.files.length) add('PDF', 'Abrir o PDF', () => openPdf(it));
  d.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify([{ id: it.id, citeKey: it.citeKey || '', item: entryFor(it).item }]));
    e.dataTransfer.setData('text/plain', [shortAuthors(it, 2), yearOf(it)].filter(Boolean).join(' ') || it.title || '');
    e.dataTransfer.effectAllowed = 'copy';
  });
  d.addEventListener('dblclick', () => { if (cfg.cite) cfg.cite([entryFor(it)]); else if (cfg.insertRef) insertRef([it]); });
  return d;
}

async function openPdf(it) {
  try {
    const p = await L().filePath({ id: it.id });
    if (!p) throw new Error('Este item não tem PDF.');
    if (cfg.mode === 'pdf' && cfg.openPdfHere) { cfg.openPdfHere(p); return; }
    if (cfg.leave) cfg.leave('pdf', { open: p, libraryItem: it.id }); else window.api.switchMode('pdf', { open: p, libraryItem: it.id });
  } catch (e) { toast(e.message); }
}

async function insertRef(items) {
  try {
    const texts = await formatReferences(items, cfg.style ? await cfg.style() : undefined);
    await cfg.insertRef(items, texts);
    toast('Referência inserida.');
  } catch (e) { toast(e.message || String(e)); }
}

export async function refresh(meta = true) {
  if (!root || !isOpen()) return;
  if (meta) await loadMeta();
  await load();
}
export async function open() {
  if (!root) return;
  placeTop();
  root.hidden = false;
  document.querySelectorAll('[data-lib-toggle]').forEach((b) => b.classList.add('active'));
  await loadMeta();
  await load();
}
export function close() {
  if (!root) return;
  const had = root.contains(document.activeElement);
  root.hidden = true;
  document.querySelectorAll('[data-lib-toggle]').forEach((b) => b.classList.remove('active'));
  if (had) document.querySelector('.ProseMirror, [data-focus-home]')?.focus?.(); // o foco não fica no vazio
}
export function toggle() { return isOpen() ? close() : open(); }

export function initLibraryPanel(c) {
  cfg = c || {};
  if (!window.api || !window.api.library) return null;
  if (!root) build();
  return { toggle, open, close, refresh, isOpen };
}
// atualiza o que o modo informa ao painel (ex.: quando o documento passa a ter caminho)
export function setLibraryContext(patch) { if (cfg) Object.assign(cfg, patch); if (isOpen()) refresh(true); }
export { off as _off, STYLE_NAMES, styles, defaultStyle };
