import { setPalette } from '../theme.js';
// Modo Biblioteca: gerenciador de referências e espaço de estudo. A casca (menu lateral, cabeçalho, Ctrl+K) é o shell leve
// compartilhado; as telas ficam em overview.js, libraryView.js (+details.js), projects.js, readingStudy.js e o diálogo de adicionar
// em addDialog.js. Os dados vêm de window.api.library (library/index.js).
import { hydrateIcons } from '../icons.js';
import './icons.js';
import { menu, dialog, dialogOpen, esc, closeMenu, menuOpenFor } from '../menu.js';
import { initLiteShell, buildRail, railAnchor } from '../shell/lite.js';
import { checkUpdatesUi } from '../update/notice.js';
import { openDefaultAppDialog } from '../update/defaultApp.js';
import { S, api, on, refresh, loadList, persist, toast, safe, fail, getItem } from './state.js';
import { ic, plural, typeInfo, authorsShort, yearOf } from './util.js';
import { overviewView } from './overview.js';
import { libraryView, setScope, rerender as rerenderLibrary, selectAll, focusItem } from './libraryView.js';
import { projectsView } from './projects.js';
import { readingView, foldersView, studyView } from './readingStudy.js';
import { openAdd } from './addDialog.js';
import { openArquivo, closeArquivo, arquivoOpen } from './arquivo.js';
import { projectDialog } from './ui.js';
import { exportDialog, findDuplicates, openItem } from './actions.js';

hydrateIcons();
const $ = (s) => document.querySelector(s);
const VIEWS = { overview: overviewView, library: libraryView, projects: projectsView, collections: foldersView, reading: readingView, study: studyView };
let host = null; let rail = null; let palette = null;

// ---------- navegação ----------
export async function go(view, { quiet } = {}) {
  if (!VIEWS[view]) return;
  S.view = view;
  const main = $('#main');
  const bar = $('#ribbon');
  bar.onclick = null; bar.innerHTML = '';
  host = document.createElement('div');
  host.className = `view view-${view}`;
  main.replaceChildren(host);
  rail.setActive(view === 'collections' ? 'collections' : view);
  document.title = `${({ overview: 'Visão geral', library: 'Biblioteca', projects: 'Projetos', collections: 'Pastas', reading: 'Acompanhamento', study: 'Estudo' })[view]} — Biblioteca`;
  await VIEWS[view].mount(host);
  if (!quiet) host.dispatchEvent(new Event('lib:shown'));
}
const goStart = () => { window.api.setDirty(false); window.api.switchMode('start'); };

// ---------- ações ----------
async function importFiles(opts = {}) {
  const dest = {};
  if (S.scope.kind === 'collection' && S.view === 'library') dest.collections = [S.scope.id];
  if (S.scope.kind === 'project' && S.view === 'library') dest.projects = [S.scope.id];
  const r = await safe(() => api.importDialog({ ...dest, ...opts }));
  if (r && !r.canceled) reportImport(r);
}
function reportImport(r) {
  const a = r.added || 0; const d = r.duplicates || 0; const er = r.errors || 0;
  toast(`${plural(a, 'referência importada', 'referências importadas')}${d ? `, ${d} já existiam` : ''}${er ? `, ${plural(er, 'erro', 'erros')}` : ''}.`, { ms: 4500 });
  if ((er || (r.report || []).length > 1) && (er || d)) {
    const rows = (r.report || []).map((x) => `<li class="${x.status}"><b>${esc(x.title || String(x.path).split(/[\\/]/).pop())}</b><small>${esc(x.status === 'added' ? 'adicionada' : x.status === 'duplicate' ? 'já existia' : x.status === 'error' ? `erro: ${x.error || ''}` : x.status)}</small></li>`).join('');
    dialog({ title: 'Resultado da importação', width: 520, body: `<ul class="imp-report">${rows}</ul>`, buttons: [{ label: 'OK', primary: true, cancel: true }] });
  }
}
const newProject = () => projectDialog(null, (p) => { S.openProject = p.id; toast(`Projeto “${p.name}” criado.`); go('projects'); });
async function revealItem(id) {
  if (S.view !== 'library') { S.scope = { kind: 'all', id: null }; S.text = ''; S.filters = { year: '', type: '', tag: '', status: '' }; S.view = 'library'; await go('library'); }
  else if (!S.items.some((i) => i.id === id)) { await setScope('all'); }
  S.sel = new Set([id]); S.focus = id; S.anchor = id;
  rerenderLibrary();
  document.querySelector(`#lvList [data-id="${id}"]`)?.scrollIntoView({ block: 'center' });
}
function showHelp() {
  const rows = [['Ctrl+K', 'Buscar comandos'], ['Ctrl+N', 'Adicionar referência'], ['Ctrl+O', 'Importar arquivos'], ['Ctrl+F', 'Buscar na biblioteca'], ['↑ ↓', 'Navegar na lista'], ['Shift+↑↓ / Ctrl+clique', 'Selecionar várias'], ['Ctrl+A', 'Selecionar tudo'], ['Enter', 'Ler a referência'], ['F2', 'Renomear o título'], ['Del', 'Mover para a Lixeira'], ['Ctrl+B', 'Mostrar/ocultar pastas'], ['Ctrl+D', 'Mostrar/ocultar detalhes'], ['Ctrl+1 … 6', 'Ir para uma seção'], ['Esc', 'Limpar seleção ou fechar']];
  dialog({ title: 'Ajuda da Biblioteca', width: 560, body: `<div class="help"><p>A Biblioteca guarda artigos, livros e PDFs, preenche os dados sozinha a partir de um DOI, ISBN, arXiv, link ou título, e gera citações em ABNT, APA, Vancouver e outros estilos. Arraste referências para coleções e projetos; solte PDFs e arquivos BibTeX/RIS na janela para importar.</p><h4>Atalhos</h4><table class="kbds">${rows.map(([k, d]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(d)}</td></tr>`).join('')}</table></div>`, buttons: [{ label: 'OK', primary: true, cancel: true }] });
}
const act = {
  add: () => openAdd({}),
  import: () => importFiles(),
  file: () => openArquivo('local'),
  newProject,
  search: () => { if (S.view !== 'library') go('library').then(() => libraryView.focusSearch()); else libraryView.focusSearch(); },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && act[b.dataset.act]) { e.preventDefault(); act[b.dataset.act](); return; }
  const m = b ? null : e.target.closest('[data-menu]');
  if (m && MENUS[m.dataset.menu]) { e.preventDefault(); const anchor = m.closest('.rail') ? railAnchor(m) : m; if (menuOpenFor(anchor)) { closeMenu(); return; } MENUS[m.dataset.menu](anchor); }
});
const viewMenu = (anchor) => {
  const inLib = () => (S.view === 'library' ? Promise.resolve() : go('library'));
  menu(anchor, [
    { head: 'Exibição' },
    { label: 'Lista', icon: 'lbList', checked: S.mode === 'list', run: () => inLib().then(() => { S.mode = 'list'; persist(); rerenderLibrary(); }) },
    { label: 'Grade de capas', icon: 'lbGrid', checked: S.mode === 'grid', run: () => inLib().then(() => { S.mode = 'grid'; persist(); rerenderLibrary(); }) },
    '-',
    { label: 'Painel de pastas', icon: 'lbTree', checked: S.treeOpen, run: () => inLib().then(() => { S.treeOpen = !S.treeOpen; persist(); rerenderLibrary(); }) },
    { label: 'Painel de detalhes', icon: 'lbPanel', checked: S.detailOpen, run: () => inLib().then(() => { S.detailOpen = !S.detailOpen; persist(); rerenderLibrary(); }) },
    '-',
    { label: 'Paleta de cores…', icon: 'palette', run: () => import('../paletteDialog.js').then((m) => m.openPaletteDialog()) },
  ]);
};
const MENUS = {
  view: viewMenu,
  help: (anchor) => menu(anchor, [{ label: 'Atalhos e ajuda', icon: 'help', run: showHelp }, { label: 'Verificar atualizações', icon: 'download', run: () => checkUpdatesUi() }, { label: 'Definir como aplicativo padrão…', icon: 'settings', run: () => openDefaultAppDialog() }, '-', { label: 'Voltar ao início', icon: 'home', run: goStart }]),
};

// ---------- menu lateral e paleta ----------
rail = buildRail($('#tabs'), {
  main: [
    { id: 'overview', icon: 'lbOverview', label: 'Visão geral', title: 'Visão geral: projetos, leitura e novidades' },
    { id: 'library', icon: 'lbBooks', label: 'Biblioteca', title: 'Biblioteca: todas as referências' },
    { id: 'projects', icon: 'lbProject', label: 'Projetos', title: 'Projetos: referências e documentos de cada trabalho' },
    { id: 'collections', icon: 'lbFolder', label: 'Pastas', title: 'Pastas: coleções por tema' },
    { id: 'reading', icon: 'lbBookOpen', label: 'Acompanhamento', title: 'Acompanhamento: continuar lendo, metas e andamento dos trabalhos' },
    { id: 'study', icon: 'lbStudy', label: 'Estudo', title: 'Estudo: destaques, notas e revisão' },
    { act: 'import', icon: 'lbImport', label: 'Importar', title: 'Importar PDFs, BibTeX, RIS ou CSL-JSON' },
    { menu: 'view', icon: 'shView', label: 'Ver', title: 'Ver: lista, grade e painéis' },
  ],
  bottom: [
    { act: 'file', icon: 'shFile', label: 'Arquivo', title: 'Arquivo: local, exportação, cópias e preferências' },
    { menu: 'help', icon: 'help', label: 'Ajuda', title: 'Ajuda e atalhos' },
  ],
  onSelect: (id) => go(id),
  onHome: goStart,
});
function commands() {
  const cmd = (id, label, section, run, extra = {}) => ({ id, label, section, run, ...extra });
  const out = [
    cmd('add', 'Adicionar referência…', 'Adicionar', act.add, { kbd: 'Ctrl+N', icon: 'plus', keywords: 'doi isbn arxiv link título novo' }),
    cmd('import', 'Importar arquivos (PDF, BibTeX, RIS)…', 'Adicionar', act.import, { kbd: 'Ctrl+O', icon: 'lbImport', keywords: 'importar pdf bib ris' }),
    cmd('importFolder', 'Importar pasta de PDFs…', 'Adicionar', () => importFiles({ folder: true }), { icon: 'lbImport' }),
    cmd('newProject', 'Novo projeto…', 'Projetos', newProject, { icon: 'lbProject' }),
    cmd('newCol', 'Nova coleção…', 'Pastas', () => go('collections').then(() => document.querySelector('[data-newcol]')?.click()), { icon: 'lbFolderPlus' }),
    cmd('search', 'Buscar na biblioteca', 'Biblioteca', act.search, { kbd: 'Ctrl+F', icon: 'search' }),
    cmd('dups', 'Procurar referências duplicadas', 'Biblioteca', findDuplicates, { icon: 'lbDup' }),
    cmd('all', 'Selecionar todas as referências', 'Biblioteca', () => { if (S.view === 'library') selectAll(); }, { kbd: 'Ctrl+A' }),
    ...[['overview', 'Visão geral'], ['library', 'Biblioteca'], ['projects', 'Projetos'], ['collections', 'Pastas'], ['reading', 'Acompanhamento'], ['study', 'Estudo']].map(([v, l], i) => cmd(`go-${v}`, `Ir para ${l}`, 'Navegar', () => go(v), { kbd: `Ctrl+${i + 1}`, icon: { overview: 'lbOverview', library: 'lbBooks', projects: 'lbProject', collections: 'lbFolder', reading: 'lbBookOpen', study: 'lbStudy' }[v] })),
    cmd('listmode', 'Ver como lista', 'Exibir', () => { S.mode = 'list'; persist(); go('library'); }, { icon: 'lbList' }),
    cmd('gridmode', 'Ver como grade de capas', 'Exibir', () => { S.mode = 'grid'; persist(); go('library'); }, { icon: 'lbGrid' }),
    cmd('tree', 'Mostrar ou ocultar o painel de pastas', 'Exibir', () => { S.treeOpen = !S.treeOpen; persist(); if (S.view === 'library') rerenderLibrary(); else go('library'); }, { kbd: 'Ctrl+B' }),
    cmd('detail', 'Mostrar ou ocultar o painel de detalhes', 'Exibir', () => { S.detailOpen = !S.detailOpen; persist(); if (S.view === 'library') rerenderLibrary(); else go('library'); }, { kbd: 'Ctrl+D' }),
    ...[['starred', 'Favoritos'], ['unread', 'Não lidos'], ['recent', 'Recentes'], ['unfiled', 'Sem pasta'], ['trash', 'Lixeira']].map(([k, l]) => cmd(`scope-${k}`, `Mostrar: ${l}`, 'Biblioteca', () => setScope(k).then(() => go('library')), { icon: 'lbBooks' })),
    ...['bibtex', 'ris', 'csl-json'].map((f) => cmd(`export-${f}`, `Exportar biblioteca como ${f === 'csl-json' ? 'CSL-JSON' : f.toUpperCase()}…`, 'Arquivo', () => exportDialog(f, { suggested: 'biblioteca' }), { icon: 'lbExport' })),
    cmd('file', 'Arquivo: local da biblioteca', 'Arquivo', () => openArquivo('local'), { icon: 'shFile' }),
    cmd('backups', 'Cópias de segurança…', 'Arquivo', () => openArquivo('backup'), { icon: 'lbBackup' }),
    cmd('prefs', 'Preferências de citação…', 'Arquivo', () => openArquivo('prefs'), { icon: 'settings', keywords: 'estilo abnt apa idioma' }),
    cmd('help', 'Atalhos e ajuda', 'Ajuda', showHelp, { icon: 'help' }),
    cmd('palette', 'Paleta de cores do aplicativo', 'Geral', () => import('../paletteDialog.js').then((m) => m.openPaletteDialog()), { icon: 'palette' }),
    cmd('start', 'Voltar ao início', 'Geral', goStart, { icon: 'home' }),
  ];
  for (const s of S.styles) out.push(cmd(`style-${s.id}`, `Estilo de citação: ${s.title}`, 'Citações', async () => { S.style = s.id; persist(); await safe(() => api.setSettings({ defaultStyle: s.id })); toast(`Estilo: ${s.title}`); }, { icon: 'lbQuote' }));
  for (const p of S.projects) out.push(cmd(`proj-${p.id}`, `Abrir projeto: ${p.name}`, 'Projetos', () => { S.openProject = p.id; go('projects'); }, { icon: 'lbProject' }));
  for (const c of S.cols_flat) out.push(cmd(`col-${c.id}`, `Ir para a coleção: ${c.name}`, 'Pastas', () => setScope('collection', c.id).then(() => go('library')), { icon: 'lbFolder' }));
  for (const s of S.searches) out.push(cmd(`ss-${s.id}`, `Busca salva: ${s.name}`, 'Buscas', () => setScope('search', s.id).then(() => go('library')), { icon: 'search' }));
  for (const t of S.tags.slice(0, 40)) out.push(cmd(`tag-${t.tag}`, `Etiqueta: ${t.tag}`, 'Etiquetas', () => setScope('tag', t.tag).then(() => go('library')), { icon: 'lbTag' }));
  for (const i of S.all.slice(0, 500)) out.push(cmd(`it-${i.id}`, i.title, 'Referência', () => revealItem(i.id), { icon: 'lbDocx', keywords: `${authorsShort(i)} ${yearOf(i) || ''} ${i.citeKey || ''}` }));
  return out;
}
({ palette } = initLiteShell({ id: 'library', collect: commands }));

// ---------- eventos entre telas ----------
const L = (name, fn) => document.addEventListener(name, (e) => fn(e.detail, e));
L('lib:goto', (v) => go(v));
L('lib:scope', async (d) => { await setScope(d.kind, d.id); await go('library'); });
L('lib:reveal', (id) => revealItem(id));
L('lib:import', (d) => importFiles(d && d.folder ? { folder: true } : {}));
L('lib:add', () => openAdd({}));
L('lib:newproject', newProject);
L('lib:home', goStart);
L('lib:rerender', () => { if (S.view === 'library') rerenderLibrary(); });

// ---------- dados ----------
const header = () => {
  const ss = $('#saveState');
  if (ss) { ss.textContent = `${plural(S.stats.items, 'referência', 'referências')}`; ss.dataset.state = 'saved'; }
};
// selo de revisão: fichas de estudo vencidas no item "Estudo" do menu lateral
async function dueBadge() {
  try {
    const anns = await api.listAnnotations({});
    const n = anns.filter((x) => x.annotation && x.annotation.card && (x.annotation.card.due || 0) <= Date.now()).length;
    const it = rail.item('study'); if (!it) return;
    let b = it.querySelector('.rbd');
    if (!n) { b && b.remove(); return; }
    if (!b) { b = document.createElement('i'); b.className = 'rbd'; it.appendChild(b); }
    b.textContent = n > 99 ? '99+' : String(n); it.title = `Estudo: ${n} ficha${n > 1 ? 's' : ''} para revisar`;
  } catch { /* sem anotações */ }
}
on('data', () => { dueBadge(); header(); const v = VIEWS[S.view]; if (v && v.update) v.update(); });
let pending = null;
api.onChange(() => { clearTimeout(pending); pending = setTimeout(() => refresh().catch(fail), 60); });

// ---------- arrastar e soltar arquivos ----------
const veil = $('#dropveil');
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; veil.hidden = false; } });
window.addEventListener('dragleave', (e) => { if (hasFiles(e)) { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) veil.hidden = true; } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', async (e) => {
  dragDepth = 0; veil.hidden = true;
  if (!hasFiles(e)) return;
  e.preventDefault();
  const paths = [...e.dataTransfer.files].map((f) => window.api.pathForFile(f)).filter(Boolean);
  if (!paths.length) return;
  toast(`Importando ${plural(paths.length, 'arquivo', 'arquivos')}…`);
  const dest = {};
  if (S.scope.kind === 'collection' && S.view === 'library') dest.collections = [S.scope.id];
  if (S.scope.kind === 'project' && S.view === 'library') dest.projects = [S.scope.id];
  const r = await safe(() => api.importFiles({ paths, ...dest }));
  if (r) reportImport(r);
});

// ---------- teclado ----------
document.addEventListener('keydown', (e) => {
  if (arquivoOpen()) { if (e.key === 'Escape') { closeArquivo(); e.preventDefault(); } return; }
  if (document.querySelector('.rd[data-tool]')) return; // leitor aberto: os atalhos são dele (Ctrl+F, Ctrl+N, Ctrl+1..6 não podem agir na Biblioteca por trás)
  if (dialogOpen() || (palette && palette.isOpen())) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (ctrl && !e.shiftKey && k === 'n') { e.preventDefault(); act.add(); return; }
  if (ctrl && !e.shiftKey && k === 'o') { e.preventDefault(); act.import(); return; }
  if (ctrl && !e.shiftKey && k === 'f') { e.preventDefault(); act.search(); return; }
  if (ctrl && /^[1-6]$/.test(k)) { e.preventDefault(); go(['overview', 'library', 'projects', 'collections', 'reading', 'study'][+k - 1]); return; }
  if (S.view === 'library' && !typing && libraryView.keydown(e)) e.preventDefault();
  else if (S.view === 'library' && typing && e.key === 'Escape' && e.target.id === 'lbSearch') { /* tratado no campo */ }
});

// ---------- arquivo .bib/.ris aberto de fora ("Abrir com"): oferece importar para a Biblioteca ----------
function offerImport(paths) {
  const name = String(paths[0]).split(/[\/]/).pop();
  dialog({
    title: 'Importar para a Biblioteca', width: 440,
    body: `<div style="line-height:1.5">Importar as referências de <b>${esc(name)}</b> para a Biblioteca?</div>`,
    buttons: [
      { label: 'Cancelar', cancel: true },
      { label: 'Importar', primary: true, run: () => { (async () => {
        try {
          const r = await api.importFiles({ paths });
          const a = r.added ?? 0; const d = r.duplicates ?? 0; const er = r.errors ?? 0;
          toast(`${plural(a, 'referência importada', 'referências importadas')}${d ? ` (${d} duplicadas ignoradas)` : ''}${er ? `, ${plural(er, 'erro', 'erros')}` : ''}.`);
          await refresh();
          await go('library');
        } catch (e) { fail(e); }
      })(); } },
    ],
  });
}

// ---------- partida ----------
(async () => {
  try {
    await refresh({ list: false });
    const launch = await window.api.getLaunch();
    let view = 'overview';
    if (launch && launch.project) { S.openProject = launch.project; view = 'projects'; }
    else if (launch && (launch.action === 'open' || launch.itemId || launch.select)) view = S.stats.items ? 'library' : 'overview';
    if (window.innerWidth < 1060) { S.treeOpen = false; S.detailOpen = false; }
    await go(view);
    header();
    const focusId = launch && (launch.itemId || (typeof launch.select === 'string' ? launch.select : null));
    if (focusId && view === 'library') focusItem(focusId);
    if (launch && launch.action === 'add') openAdd({});
    if (launch && launch.action === 'new-project') newProject();
    if (launch && launch.action === 'import' && launch.paths && launch.paths.length) offerImport(launch.paths);
  } catch (e) { fail(e); }
})();

// ganchos para os testes automáticos
window.__lib = { openItem, closeReader: async () => { const m = await import('@reader'); if (m.closeReader) await m.closeReader(); }, setPalette, S, go, setScope, openAdd, revealItem, VIEWS, openArquivo };
