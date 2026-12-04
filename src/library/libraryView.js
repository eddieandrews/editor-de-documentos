// Tela "Biblioteca": árvore à esquerda, lista/grade ao centro e painel de detalhes à direita.
import { menu, esc, closeMenu, menuOpenFor } from '../menu.js';
import { hydrateIcons } from '../icons.js';
import { S, api, safe, toast, ask, loadList, refresh, persist, getItem, emit, on } from './state.js';
import { ic, norm, debounce, typeInfo, TYPES, STATUS, authorsShort, yearOf, venueOf, fmtDate, hasFile, progressOf, plural, initials, PROJECT_COLORS, $ } from './util.js';
import { promptText, flatCollections, projectDialog } from './ui.js';
import { itemMenu, toggleStar, setStatus, trash, restore, openItem, addToCollection, addToProject, tagDialog, copyCitation, exportDialog, findDuplicates, mergeDialog } from './actions.js';
import { renderDetail, bindDetail } from './details.js';
import { openAdd } from './addDialog.js';

const ALL_COLS = [
  { id: 'star', w: 38, fixed: true },
  { id: 'status', w: 38, fixed: true },
  { id: 'title', label: 'Título', sort: 'title', min: 240 },
  { id: 'authors', label: 'Autores', w: 170, sort: 'author' },
  { id: 'year', label: 'Ano', w: 68, sort: 'year' },
  { id: 'venue', label: 'Revista / fonte', w: 180, sort: 'journal' },
  { id: 'type', label: 'Tipo', w: 104 },
  { id: 'added', label: 'Adicionado', w: 116, sort: 'addedAt' },
  { id: 'rating', label: 'Nota', w: 92, sort: 'rating', off: true },
  { id: 'tags', label: 'Etiquetas', w: 170, off: true },
  { id: 'cite', label: 'Chave', w: 150, sort: 'citeKey', off: true },
];
const colCfg = () => { if (!S.cols) S.cols = { hidden: ALL_COLS.filter((c) => c.off).map((c) => c.id), widths: {} }; return S.cols; };
const colW = (c) => colCfg().widths[c.id] || c.w;
// colunas escolhidas pelo usuário; se não couberem na largura da lista, as menos importantes somem sozinhas (sem rolagem lateral)
const DROP_ORDER = ['cite', 'tags', 'rating', 'type', 'added', 'venue', 'authors', 'year'];
function visibleCols() {
  const cols = ALL_COLS.filter((c) => c.fixed || c.id === 'title' || !colCfg().hidden.includes(c.id));
  const el = host && host.querySelector('#lvList');
  const avail = el && el.clientWidth ? el.clientWidth : 1200;
  const width = () => cols.reduce((n, c) => n + (c.id === 'title' ? c.min : colW(c)), 0);
  for (const id of DROP_ORDER) { if (width() <= avail) break; const i = cols.findIndex((c) => c.id === id); if (i >= 0) cols.splice(i, 1); }
  return cols;
}

let host = null;
let dragIds = null; let dragCol = null;
let lastClickId = null;
export const narrow = () => window.innerWidth < 1060;
let wasNarrow = null;
// ao cruzar 1060 px os painéis viram camadas sobrepostas: começam fechados e abrem um de cada vez
function fitPanels() {
  const n = narrow();
  if (wasNarrow === n) return;
  if (n) { S.treeOpen = false; S.detailOpen = false; }
  else if (wasNarrow === true) { S.treeOpen = true; S.detailOpen = true; }
  wasNarrow = n;
}
window.addEventListener('resize', () => { if (S.view === 'library') rerender(); });

// ---------- escopos ----------
function scopeInfo() {
  const { kind, id } = S.scope;
  if (kind === 'starred') return { name: 'Favoritos', icon: 'lbStar', sub: 'Referências que você marcou com estrela' };
  if (kind === 'unread') return { name: 'Não lidos', icon: 'lbDot', sub: 'Ainda sem leitura' };
  if (kind === 'recent') return { name: 'Recentes', icon: 'lbClock', sub: 'Abertos por último no leitor' };
  if (kind === 'unfiled') return { name: 'Sem pasta', icon: 'lbInbox', sub: 'Fora de qualquer coleção' };
  if (kind === 'trash') return { name: 'Lixeira', icon: 'trash', sub: 'Itens excluídos; restaure ou apague de vez' };
  if (kind === 'tag') return { name: `Etiqueta: ${id}`, icon: 'lbTag', sub: '' };
  if (kind === 'collection') { const c = S.cols_flat.find((x) => x.id === id); return { name: c ? c.name : 'Coleção', icon: 'lbFolder', color: c && c.color, sub: 'Coleção' }; }
  if (kind === 'project') { const p = S.projects.find((x) => x.id === id); return { name: p ? p.name : 'Projeto', icon: 'lbProject', color: p && p.color, emoji: p && p.emoji, sub: p && p.description ? p.description : 'Projeto' }; }
  if (kind === 'search') { const s = S.searches.find((x) => x.id === id); return { name: s ? s.name : 'Busca', icon: 'search', sub: 'Busca salva' }; }
  return { name: 'Todas as referências', icon: 'lbBooks', sub: 'Toda a sua biblioteca' };
}
export async function setScope(kind, id = null, { keepText = false } = {}) {
  S.view = 'library';
  S.scope = { kind, id };
  S.filters = { year: '', type: '', tag: '', status: '' };
  if (!keepText) S.text = '';
  S.sel = new Set(); S.focus = null;
  emit('navigate', 'library');
  await loadList();
  rerender();
}

// ---------- árvore ----------
function descendants(id) {
  const out = new Set([id]);
  const walk = (nodes) => { for (const n of nodes) { if (out.has(n.id) || (n.parentId && out.has(n.parentId))) out.add(n.id); walk(n.children || []); } };
  for (let k = 0; k < 4; k++) walk(S.tree);
  return out;
}
function counts() {
  const all = S.all;
  const c = { all: all.length, starred: 0, unread: 0, recent: 0, unfiled: 0 };
  for (const i of all) { if (i.starred) c.starred++; if (i.readStatus === 'não lido') c.unread++; if (i.readingProgress && i.readingProgress.lastOpened) c.recent++; if (!i.collections.length) c.unfiled++; }
  return c;
}
function colCount(node) {
  const d = descendants(node.id);
  let n = 0; for (const i of S.all) if (i.collections.some((x) => d.has(x))) n++;
  return n;
}
function treeHtml() {
  const c = counts();
  const sel = (k, id) => (S.scope.kind === k && (S.scope.id || null) === (id || null) ? ' on' : '');
  const row = (k, id, icon, label, n, extra = '') => `<button class="tr${sel(k, id)}" data-scope="${k}" ${id ? `data-id="${esc(id)}"` : ''} ${extra}>${ic(icon)}<span class="tl">${esc(label)}</span>${n != null ? `<span class="tn">${n}</span>` : ''}</button>`;
  const colRows = (nodes, depth) => nodes.map((n) => {
    const open = !S.collapsed.has(n.id);
    const has = (n.children || []).length > 0;
    return `<div class="tr-wrap"><div class="tr tcol${sel('collection', n.id)}" data-scope="collection" data-id="${n.id}" data-drop="collection" draggable="true" style="--d:${depth}"><button class="caret ${has ? '' : 'none'} ${open ? 'open' : ''}" data-caret="${n.id}" tabindex="-1" aria-label="${open ? 'Recolher' : 'Expandir'}">${has ? '<svg viewBox="0 0 10 10"><path d="m3 2 3 3-3 3"/></svg>' : ''}</button><span class="tfold" style="${n.color ? `color:${n.color}` : ''}">${ic('lbFolder')}</span><span class="tl">${esc(n.name)}</span><span class="tn">${colCount(n)}</span></div>${has && open ? colRows(n.children, depth + 1) : ''}</div>`;
  }).join('');
  const tagMax = Math.max(1, ...S.tags.map((t) => t.count));
  const projRows = S.projects.map((p) => `<div class="tr${sel('project', p.id)}" data-scope="project" data-id="${p.id}" data-drop="project" role="button" tabindex="0"><span class="tdot" style="background:${p.color || 'var(--accent)'}">${p.emoji ? `<i>${esc(p.emoji)}</i>` : ''}</span><span class="tl">${esc(p.name)}</span><span class="tn">${p.itemCount}</span></div>`).join('');
  return `
    <div class="tree-scroll">
      ${row('all', null, 'lbBooks', 'Todos', c.all)}
      ${row('starred', null, 'lbStar', 'Favoritos', c.starred, 'data-drop="starred"')}
      ${row('unread', null, 'lbDot', 'Não lidos', c.unread)}
      ${row('recent', null, 'lbClock', 'Recentes', c.recent)}
      ${row('unfiled', null, 'lbInbox', 'Sem pasta', c.unfiled, 'data-drop="unfiled"')}
      <div class="th" data-drop="rootcol"><span>Coleções</span><button data-newcol title="Nova coleção">${ic('plus')}</button></div>
      ${S.tree.length ? colRows(S.tree, 0) : '<p class="tempty">Crie coleções para organizar por tema. Arraste referências até elas.</p>'}
      <div class="th"><span>Projetos</span><button data-newproj title="Novo projeto">${ic('plus')}</button></div>
      ${projRows || '<p class="tempty">Projetos reúnem referências, coleções e os documentos do seu trabalho.</p>'}
      ${S.searches.length ? `<div class="th"><span>Buscas salvas</span></div>${S.searches.map((s) => `<button class="tr${sel('search', s.id)}" data-scope="search" data-id="${s.id}">${ic('search')}<span class="tl">${esc(s.name)}</span></button>`).join('')}` : ''}
      ${S.tags.length ? `<div class="th"><span>Etiquetas</span></div><div class="tagcloud">${S.tags.slice(0, 40).map((t) => `<button class="tg${sel('tag', t.tag)}" data-scope="tag" data-id="${esc(t.tag)}" data-drop="tag" style="--w:${(0.8 + (t.count / tagMax) * 0.35).toFixed(2)}" title="${t.count}">${esc(t.tag)}</button>`).join('')}</div>` : ''}
    </div>
    <div class="tree-foot">${row('trash', null, 'trash', 'Lixeira', S.trashCount || null, 'data-drop="trash"')}</div>`;
}
function renderTree() {
  const el = $('#lvTree', host);
  if (!el) return;
  const sc = el.querySelector('.tree-scroll');
  const top = sc ? sc.scrollTop : 0;
  el.innerHTML = treeHtml();
  const n = el.querySelector('.tree-scroll'); if (n) n.scrollTop = top;
}

export function collectionMenu(c, pos, anchor) {
  menu(anchor || null, [
    { label: 'Nova subcoleção…', icon: 'lbFolderPlus', run: async () => { const name = await promptText({ title: 'Nova subcoleção', label: `Dentro de “${c.name}”`, okLabel: 'Criar' }); if (name) await safe(() => api.createCollection({ name, parentId: c.id })); } },
    { label: 'Renomear…', icon: 'lbEdit', run: async () => { const name = await promptText({ title: 'Renomear coleção', label: 'Nome', value: c.name, okLabel: 'Renomear' }); if (name) await safe(() => api.updateCollection({ id: c.id, name })); } },
    { head: 'Cor' },
    ...[['', 'Padrão'], ...PROJECT_COLORS.slice(0, 6).map((x, i) => [x, ['Azul', 'Verde-azulado', 'Verde', 'Âmbar', 'Cereja', 'Ameixa'][i]])].map(([col, nm]) => ({ label: nm, checked: (c.color || '') === col, run: () => safe(() => api.updateCollection({ id: c.id, color: col })) })),
    '-',
    { label: 'Exportar BibTeX da coleção…', icon: 'lbExport', run: () => exportDialog('bibtex', { collectionId: c.id, suggested: c.name }) },
    { label: 'Excluir coleção…', icon: 'trash', run: async () => { if (await ask('Excluir coleção', `A coleção <b>${esc(c.name)}</b> e suas subcoleções serão removidas. As referências continuam na Biblioteca.`)) { if (S.scope.id === c.id) setScope('all'); await safe(() => api.removeCollection({ id: c.id })); } } },
  ], pos);
}

export async function newCollection(parentId = null) {
  const name = await promptText({ title: 'Nova coleção', label: 'Nome da coleção', okLabel: 'Criar', placeholder: 'Ex.: Metodologia' });
  if (!name) return;
  const c = await safe(() => api.createCollection({ name, parentId }));
  if (c) { toast(`Coleção “${name}” criada.`); }
}

// ---------- lista ----------
function gridTemplate() { return visibleCols().map((c) => (c.id === 'title' ? `minmax(${c.min}px, 1fr)` : `${colW(c)}px`)).join(' '); }
function cell(c, it) {
  switch (c.id) {
    case 'star': return `<span class="c cstar"><button class="star ${it.starred ? 'on' : ''}" data-star title="${it.starred ? 'Tirar dos favoritos' : 'Favoritar'}" aria-label="Favoritar">${ic(it.starred ? 'lbStarFill' : 'lbStar')}</button></span>`;
    case 'status': return `<span class="c cst"><button class="st st-${STATUS.findIndex((s) => s.id === it.readStatus)}" data-status title="${esc(it.readStatus)} — clique para alternar" aria-label="Estado: ${esc(it.readStatus)}">${ic(it.readStatus === 'lido' ? 'lbCheckCircle' : it.readStatus === 'lendo' ? 'lbBookOpen' : 'lbDot')}</button></span>`;
    case 'title': return `<span class="c ctitle"><span class="tt">${esc(it.title || 'Sem título')}</span><span class="ind">${hasFile(it) ? `<i title="Tem arquivo">${ic('attach')}</i>` : ''}${it.hasNotes ? `<i title="Tem notas">${ic('lbNote')}</i>` : ''}${it.annotationCount ? `<i title="${it.annotationCount} anotações">${ic('lbHighlight')}</i>` : ''}</span></span>`;
    case 'authors': return `<span class="c">${esc(authorsShort(it))}</span>`;
    case 'year': return `<span class="c num">${yearOf(it) || ''}</span>`;
    case 'venue': return `<span class="c">${esc(venueOf(it))}</span>`;
    case 'type': { const t = typeInfo(it.type); return `<span class="c"><span class="tpill" style="--tc:${t.color}">${esc(t.label)}</span></span>`; }
    case 'added': return `<span class="c muted">${esc(fmtDate(it.addedAt))}</span>`;
    case 'rating': return `<span class="c rate">${[1, 2, 3, 4, 5].map((n) => `<i class="${n <= (it.rating || 0) ? 'on' : ''}">${ic('lbStarFill')}</i>`).join('')}</span>`;
    case 'tags': return `<span class="c">${(it.tags || []).slice(0, 3).map((t) => `<span class="mini">${esc(t)}</span>`).join('')}</span>`;
    case 'cite': return `<span class="c mono">${esc(it.citeKey || '')}</span>`;
    default: return '<span class="c"></span>';
  }
}
function headHtml() {
  const arrow = (c) => (c.sort && S.sort.by === c.sort ? `<span class="sa">${S.sort.dir === 'asc' ? '▲' : '▼'}</span>` : '');
  return `<div class="lh" style="grid-template-columns:${gridTemplate()}">${visibleCols().map((c) => `<div class="h${c.sort ? ' sortable' : ''}" data-col="${c.id}" ${c.sort ? `data-sort="${c.sort}"` : ''} title="${c.sort ? 'Ordenar' : ''}">${c.id === 'star' ? ic('lbStar') : c.id === 'status' ? ic('lbBookOpen') : `<span>${esc(c.label || '')}</span>`}${arrow(c)}${c.fixed ? '' : '<span class="grip" data-grip></span>'}</div>`).join('')}</div>`;
}
function emptyHtml() {
  const { kind } = S.scope;
  if (S.text || S.filters.year || S.filters.type || S.filters.tag || S.filters.status) return `<div class="empty"><svg class="art" viewBox="0 0 160 110" aria-hidden="true"><circle cx="70" cy="50" r="30" fill="none" stroke="currentColor" stroke-width="3" opacity=".5"/><path d="m92 72 24 24" stroke="currentColor" stroke-width="6" stroke-linecap="round" opacity=".5"/><path d="M58 50h24" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".35"/></svg><h3>Nada encontrado</h3><p>Nenhuma referência combina com a busca e os filtros atuais.</p><button class="btn" data-clearfilters>Limpar busca e filtros</button></div>`;
  if (kind === 'trash') return '<div class="empty"><h3>A Lixeira está vazia</h3><p>Referências excluídas ficam aqui até você esvaziá-la.</p></div>';
  if (kind !== 'all') return `<div class="empty"><svg class="art" viewBox="0 0 160 110" aria-hidden="true"><rect x="30" y="30" width="100" height="62" rx="10" fill="none" stroke="currentColor" stroke-width="3" opacity=".5"/><path d="M30 44h40l8 10h52" fill="none" stroke="currentColor" stroke-width="3" opacity=".4"/></svg><h3>Nada por aqui ainda</h3><p>${kind === 'collection' || kind === 'project' ? 'Arraste referências da lista até este item ou use “Adicionar”.' : 'Nenhuma referência neste filtro.'}</p><button class="btn primary" data-add>Adicionar referência</button></div>`;
  return `<div class="empty big"><svg class="art" viewBox="0 0 200 130" aria-hidden="true"><rect x="22" y="104" width="156" height="6" rx="3" fill="currentColor" opacity=".25"/><rect x="34" y="40" width="22" height="64" rx="5" fill="var(--accent)" opacity=".85"/><rect x="60" y="28" width="22" height="76" rx="5" fill="var(--accent)" opacity=".55"/><rect x="86" y="46" width="22" height="58" rx="5" fill="var(--accent)" opacity=".35"/><g transform="rotate(14 128 104)"><rect x="118" y="34" width="22" height="70" rx="5" fill="var(--accent)" opacity=".7"/></g><path d="M152 60h18M161 51v18" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/></svg><h3>Sua biblioteca está vazia</h3><p>Cole um DOI, ISBN, link ou título, ou solte PDFs e arquivos BibTeX nesta janela. Os metadados são preenchidos automaticamente.</p><div class="row-btns"><button class="btn primary" data-add>Adicionar referência</button><button class="btn" data-import>Importar arquivos…</button></div></div>`;
}
function gridHtml() {
  return `<div class="grid">${S.items.map((it) => {
    const t = typeInfo(it.type); const p = progressOf(it);
    return `<div class="gc${S.sel.has(it.id) ? ' sel' : ''}${S.focus === it.id ? ' foc' : ''}" data-id="${it.id}" draggable="true"><div class="cover" style="--tc:${t.color}"><span class="ty">${esc(t.label)}</span><b class="ini">${esc(initials(it))}</b><span class="yr">${yearOf(it) || ''}</span><button class="star ${it.starred ? 'on' : ''}" data-star aria-label="Favoritar">${ic(it.starred ? 'lbStarFill' : 'lbStar')}</button>${hasFile(it) ? `<i class="has">${ic('attach')}</i>` : ''}</div><div class="gt">${esc(it.title || 'Sem título')}</div><div class="ga">${esc([authorsShort(it), venueOf(it)].filter(Boolean).join(' · '))}</div>${p > 0 ? `<div class="pbar"><i style="width:${Math.round(p * 100)}%"></i></div>` : ''}</div>`;
  }).join('')}</div>`;
}
function listHtml() {
  if (!S.items.length) return emptyHtml();
  if (S.mode === 'grid') return gridHtml();
  const w = visibleCols().reduce((n, c) => n + (c.id === 'title' ? c.min : colW(c)), 0);
  const cols = gridTemplate();
  return `<div class="ltable" style="min-width:${w}px">${headHtml()}<div class="lbody" role="rowgroup">${S.items.map((it) => `<div class="row${S.sel.has(it.id) ? ' sel' : ''}${S.focus === it.id ? ' foc' : ''}${S.dupGroups && S.dupGroups.some((g) => g.includes(it.id)) ? ' dup' : ''}" data-id="${it.id}" role="row" draggable="true" style="grid-template-columns:${cols}">${visibleCols().map((c) => cell(c, it)).join('')}</div>`).join('')}</div></div>`;
}
function selbarHtml() {
  const n = S.sel.size;
  const inTrash = S.scope.kind === 'trash';
  return `<div class="selbar${n ? ' show' : ''}">${n ? `<b>${plural(n, 'selecionada', 'selecionadas')}</b>
    ${inTrash ? `<button data-sb="restore">${ic('undo')}<span class="sl">Restaurar</span></button><button data-sb="trash" class="danger">${ic('trash')}<span class="sl">Excluir para sempre</span></button>` : `<button data-sb="star" title="Favoritar">${ic('lbStar')}<span class="sl">Favoritar</span></button><button data-sb="status" title="Estado de leitura">${ic('lbBookOpen')}<span class="sl">Estado</span></button><button data-sb="col" title="Adicionar à coleção">${ic('lbFolder')}<span class="sl">Coleção</span></button><button data-sb="proj" title="Adicionar ao projeto">${ic('lbProject')}<span class="sl">Projeto</span></button><button data-sb="tags" title="Etiquetas">${ic('lbTag')}<span class="sl">Etiquetas</span></button><button data-sb="cite" title="Citar">${ic('lbQuote')}<span class="sl">Citar</span></button>${n > 1 ? `<button data-sb="merge" title="Mesclar duplicadas">${ic('lbMerge')}<span class="sl">Mesclar</span></button>` : ''}<button data-sb="trash" class="danger" title="Mover para a Lixeira">${ic('trash')}<span class="sl">Excluir</span></button>`}
    <span class="grow"></span><button data-sb="clear" title="Limpar seleção (Esc)">${ic('lbX')}</button>` : ''}</div>`;
}
function headerHtml() {
  const si = scopeInfo();
  const total = S.total;
  const filt = S.text || S.filters.year || S.filters.type || S.filters.tag || S.filters.status;
  return `<div class="lv-head"><span class="sico" style="${si.color ? `--sc:${si.color}` : ''}">${si.emoji ? `<i>${esc(si.emoji)}</i>` : ic(si.icon)}</span><div class="stx"><h2>${esc(si.name)}</h2><small>${esc(si.sub || '')}</small></div><span class="cnt">${filt ? `${total} ${total === 1 ? 'resultado' : 'resultados'}` : plural(total, 'referência', 'referências')}</span>${S.scope.kind === 'trash' && S.trashCount ? '<button class="btn sm" data-emptytrash>Esvaziar Lixeira</button>' : ''}${S.scope.kind === 'project' ? '<button class="btn sm" data-openproject>Abrir projeto</button>' : ''}${S.scope.kind === 'search' ? '<button class="btn sm" data-delsearch>Excluir busca</button>' : ''}</div>`;
}

let lastSig = '';
function renderList() {
  const el = $('#lvList', host);
  if (!el) return;
  $('#lvHead', host).innerHTML = headerHtml();
  $('#lvSel', host).innerHTML = selbarHtml();
  const scroller = el;
  const top = scroller.scrollTop; const left = scroller.scrollLeft;
  el.innerHTML = listHtml();
  scroller.scrollTop = top; scroller.scrollLeft = left;
  el.classList.toggle('is-grid', S.mode === 'grid' && !!S.items.length);
  const sb = document.getElementById('sbInfo');
  if (sb) sb.textContent = `${plural(S.total, 'referência', 'referências')}${S.sel.size ? ` · ${S.sel.size} selecionada${S.sel.size > 1 ? 's' : ''}` : ''}`;
}
function renderDetailPane() {
  const el = $('#lvDetail', host);
  if (!el) return;
  renderDetail(el);
}
function paintSelection() {
  const el = $('#lvList', host);
  if (!el) return;
  for (const r of el.querySelectorAll('[data-id]')) { r.classList.toggle('sel', S.sel.has(r.dataset.id)); r.classList.toggle('foc', S.focus === r.dataset.id); }
  $('#lvSel', host).innerHTML = selbarHtml();
  const sb = document.getElementById('sbInfo');
  if (sb) sb.textContent = `${plural(S.total, 'referência', 'referências')}${S.sel.size ? ` · ${S.sel.size} selecionada${S.sel.size > 1 ? 's' : ''}` : ''}`;
}
export function rerender() {
  if (!host || !host.isConnected) return;
  fitPanels();
  host.querySelector('.lv').classList.toggle('no-tree', !S.treeOpen);
  host.querySelector('.lv').classList.toggle('no-detail', !S.detailOpen);
  renderTree(); renderList(); renderDetailPane(); paintToolbar();
}

// ---------- seleção ----------
function select(id, { ctrl, shift } = {}) {
  if (shift && S.anchor) {
    const ids = S.items.map((i) => i.id);
    const a = ids.indexOf(S.anchor); const b = ids.indexOf(id);
    if (a >= 0 && b >= 0) { const [x, y] = a < b ? [a, b] : [b, a]; S.sel = new Set(ctrl ? [...S.sel, ...ids.slice(x, y + 1)] : ids.slice(x, y + 1)); }
  } else if (ctrl) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); S.anchor = id; }
  else { S.sel = new Set([id]); S.anchor = id; }
  S.focus = id;
  paintSelection();
  renderDetailPane();
}
// usado ao chegar de outro modo ("Abrir na Biblioteca"): seleciona, mostra os detalhes e rola até o item
export function focusItem(id) {
  if (!id) return;
  S.detailOpen = true;
  host?.querySelector('.lv')?.classList.remove('no-detail');
  select(id);
  [...document.querySelectorAll(`[data-id="${CSS.escape(id)}"]`)].find((r) => !r.closest('.tr, .tr-wrap'))?.scrollIntoView?.({ block: 'center' });
}
export const selectAll = () => { S.sel = new Set(S.items.map((i) => i.id)); S.focus = S.items[0] && S.items[0].id; paintSelection(); renderDetailPane(); };
export function move(delta, extend) {
  if (!S.items.length) return;
  const ids = S.items.map((i) => i.id);
  let i = ids.indexOf(S.focus);
  i = i < 0 ? (delta > 0 ? 0 : ids.length - 1) : Math.min(ids.length - 1, Math.max(0, i + delta));
  select(ids[i], { shift: extend });
  const r = host.querySelector(`[data-id="${ids[i]}"]`);
  r && r.scrollIntoView({ block: 'nearest' });
}

// ---------- barra de ferramentas ----------
function facets() {
  const years = new Map(); const types = new Map();
  for (const i of S.all) { const y = yearOf(i); if (y) years.set(y, (years.get(y) || 0) + 1); types.set(i.type, (types.get(i.type) || 0) + 1); }
  return { years: [...years.entries()].sort((a, b) => b[0] - a[0]), types: [...types.entries()].sort((a, b) => b[1] - a[1]) };
}
function toolbarHtml() {
  const f = S.filters;
  const chip = (k, label, val, shown) => `<span class="fchip${val ? ' on' : ''}"><button data-filter="${k}" title="Filtrar por ${label.toLowerCase()}">${label}${val ? `<b>${esc(shown || val)}</b>` : ''}<svg class="chev" viewBox="0 0 10 10"><path d="m2.500 4 2.500 2.500L7.500 4"/></svg></button>${val ? `<button class="x" data-clearf="${k}" title="Remover filtro" aria-label="Remover filtro de ${label}">×</button>` : ''}</span>`;
  return `
    <button class="hd-ico ${S.treeOpen ? 'on' : ''}" data-lb="tree" title="Painel de pastas (Ctrl+B)" aria-label="Painel de pastas">${ic('lbTree')}</button>
    <label class="lb-search">${ic('search')}<input id="lbSearch" type="search" placeholder="Buscar título, autor, resumo, notas…  (Ctrl+F)" value="${esc(S.text)}" spellcheck="false" autocomplete="off"><kbd class="k">Ctrl+F</kbd></label>
    <span class="lb-chips">${chip('year', 'Ano', f.year, f.year)}${chip('type', 'Tipo', f.type, f.type && typeInfo(f.type).label)}${chip('tag', 'Etiqueta', f.tag, f.tag)}${chip('status', 'Estado', f.status, f.status)}</span>
    <button class="hd-ico narrow-only ${f.year || f.type || f.tag || f.status ? 'on' : ''}" data-lb="filters" title="Filtros" aria-label="Filtros">${ic('filter')}</button>
    <span class="grow"></span>
    <button class="tbtn" data-lb="sort" title="Ordenar">${ic('lbSort')}<span class="lbl">${esc(sortLabel())}</span></button>
    <span class="seg" role="group" aria-label="Modo de exibição"><button class="${S.mode === 'list' ? 'on' : ''}" data-lb="list" title="Lista" aria-label="Lista">${ic('lbList')}</button><button class="${S.mode === 'grid' ? 'on' : ''}" data-lb="grid" title="Grade" aria-label="Grade">${ic('lbGrid')}</button></span>
    <button class="hd-ico" data-lb="cols" title="Colunas" aria-label="Colunas" ${S.mode === 'grid' ? 'disabled' : ''}>${ic('lbCols')}</button>
    <button class="hd-ico" data-lb="more" title="Mais ações" aria-label="Mais ações">${ic('more')}</button>
    <button class="hd-ico ${S.detailOpen ? 'on' : ''}" data-lb="detail" title="Painel de detalhes (Ctrl+D)" aria-label="Painel de detalhes">${ic('lbPanel')}</button>`;
}
const SORTS = [['addedAt', 'Adicionado', 'desc'], ['title', 'Título', 'asc'], ['author', 'Autor', 'asc'], ['year', 'Ano', 'desc'], ['journal', 'Revista / fonte', 'asc'], ['rating', 'Nota', 'desc'], ['modifiedAt', 'Modificado', 'desc'], ['lastOpened', 'Aberto por último', 'desc']];
const sortLabel = () => (SORTS.find((s) => s[0] === S.sort.by) || [0, 'Relevância'])[1];
export function paintToolbar() {
  const bar = document.getElementById('ribbon');
  if (!bar || S.view !== 'library') return;
  const had = document.activeElement && document.activeElement.id === 'lbSearch';
  const pos = had ? document.activeElement.selectionStart : 0;
  bar.innerHTML = toolbarHtml();
  if (had) { const i = $('#lbSearch'); i.focus(); i.setSelectionRange(pos, pos); }
}
function filterMenu(kind, anchor) {
  const fc = facets();
  const f = S.filters;
  const set = (k, v) => { S.filters[k] = f[k] === v ? '' : v; reload(); };
  if (kind === 'year') {
    const now = new Date().getFullYear();
    return menu(anchor, [
      { head: 'Período' },
      { label: 'Últimos 5 anos', checked: f.year === `${now - 4}-${now}`, run: () => set('year', `${now - 4}-${now}`) },
      { label: 'Últimos 10 anos', checked: f.year === `${now - 9}-${now}`, run: () => set('year', `${now - 9}-${now}`) },
      { label: 'Antes de 2000', checked: f.year === '0001-1999', run: () => set('year', '0001-1999') },
      { head: 'Ano exato' },
      ...fc.years.slice(0, 40).map(([y, n]) => ({ label: String(y), sub: undefined, checked: f.year === String(y), run: () => set('year', String(y)) })),
    ]);
  }
  if (kind === 'type') return menu(anchor, fc.types.map(([t, n]) => ({ label: `${typeInfo(t).label}  ·  ${n}`, checked: f.type === t, run: () => set('type', t) })));
  if (kind === 'status') return menu(anchor, STATUS.map((s) => ({ label: s.label, checked: f.status === s.id, run: () => set('status', s.id) })));
  if (kind === 'tag') return menu(anchor, S.tags.length ? S.tags.slice(0, 60).map((t) => ({ label: `${t.tag}  ·  ${t.count}`, checked: f.tag === t.tag, run: () => set('tag', t.tag) })) : [{ label: 'Nenhuma etiqueta ainda', disabled: true }]);
}
function filtersMenu(anchor) {
  const fc = facets(); const f = S.filters;
  const set = (k, v) => { S.filters[k] = f[k] === v ? '' : v; reload(); };
  menu(anchor, [
    { head: 'Estado' }, ...STATUS.map((s) => ({ label: s.label, checked: f.status === s.id, run: () => set('status', s.id) })),
    { head: 'Tipo' }, ...fc.types.slice(0, 8).map(([t, n]) => ({ label: `${typeInfo(t).label}  ·  ${n}`, checked: f.type === t, run: () => set('type', t) })),
    { head: 'Ano' }, ...fc.years.slice(0, 8).map(([y]) => ({ label: String(y), checked: f.year === String(y), run: () => set('year', String(y)) })),
    ...(S.tags.length ? [{ head: 'Etiqueta' }, ...S.tags.slice(0, 8).map((t) => ({ label: `${t.tag}  ·  ${t.count}`, checked: f.tag === t.tag, run: () => set('tag', t.tag) }))] : []),
    '-', { label: 'Limpar filtros', disabled: !(f.year || f.type || f.tag || f.status), run: () => { S.filters = { year: '', type: '', tag: '', status: '' }; reload(); } },
  ]);
}
function sortMenu(anchor) {
  menu(anchor, [
    ...SORTS.map(([by, label, dir]) => ({ label, checked: S.sort.by === by, run: () => { S.sort = { by, dir: S.sort.by === by ? (S.sort.dir === 'asc' ? 'desc' : 'asc') : dir }; persist(); reload(); } })),
    '-',
    { label: 'Crescente', checked: S.sort.dir === 'asc', run: () => { S.sort.dir = 'asc'; persist(); reload(); } },
    { label: 'Decrescente', checked: S.sort.dir === 'desc', run: () => { S.sort.dir = 'desc'; persist(); reload(); } },
  ]);
}
function colsMenu(anchor) {
  menu(anchor, ALL_COLS.filter((c) => !c.fixed && c.id !== 'title').map((c) => ({ label: c.label, checked: !colCfg().hidden.includes(c.id), run: () => { const h = colCfg().hidden; colCfg().hidden = h.includes(c.id) ? h.filter((x) => x !== c.id) : [...h, c.id]; persist(); renderList(); } })));
}
function moreMenu(anchor) {
  menu(anchor, [
    { label: 'Adicionar referência…', icon: 'plus', run: () => openAdd() },
    { label: 'Salvar esta busca…', icon: 'search', disabled: !(S.text || S.filters.year || S.filters.type || S.filters.tag || S.filters.status), run: saveSearch },
    { label: 'Procurar duplicadas', icon: 'lbDup', run: findDuplicates },
    '-',
    { label: 'Selecionar tudo', run: selectAll },
    { label: 'Exportar tudo como BibTeX…', icon: 'lbExport', run: () => exportDialog('bibtex', { suggested: 'biblioteca' }) },
  ]);
}
async function saveSearch() {
  const name = await promptText({ title: 'Salvar busca', label: 'Nome da busca', okLabel: 'Salvar' });
  if (!name) return;
  const q = { ...buildQueryForSave() };
  const s = await safe(() => api.saveSearch({ name, query: q }));
  if (s) { toast('Busca salva na barra lateral.'); }
}
function buildQueryForSave() {
  const q = {};
  if (S.text.trim()) q.text = S.text.trim();
  const f = S.filters;
  if (f.year) { const [a, b] = f.year.split('-'); if (b) { q.yearFrom = a; q.yearTo = b; } else q.year = a; }
  if (f.type) q.type = f.type;
  if (f.tag) q.tags = [f.tag];
  if (f.status) q.readStatus = f.status;
  const sc = S.scope;
  if (sc.kind === 'collection') q.collection = sc.id; if (sc.kind === 'project') q.project = sc.id; if (sc.kind === 'starred') q.starred = true; if (sc.kind === 'unread') q.readStatus = 'não lido';
  return q;
}
const reload = async () => { await loadList(); rerender(); };
const searchSoon = debounce(async () => { await loadList(); renderList(); renderDetailPane(); const b = $('#ribbon .lb-chips'); b && null; }, 70);

// ---------- eventos ----------
function bind(root) {
  const list = $('#lvList', root);
  const tree = $('#lvTree', root);
  // lista
  list.addEventListener('click', async (e) => {
    if (e.target.closest('[data-clearfilters]')) { S.text = ''; S.filters = { year: '', type: '', tag: '', status: '' }; await reload(); return; }
    if (e.target.closest('[data-add]')) { openAdd(); return; }
    if (e.target.closest('[data-import]')) { document.dispatchEvent(new CustomEvent('lib:import')); return; }
    const sort = e.target.closest('.h[data-sort]');
    if (sort && !e.target.closest('[data-grip]')) { const by = sort.dataset.sort; S.sort = { by, dir: S.sort.by === by ? (S.sort.dir === 'asc' ? 'desc' : 'asc') : (['title', 'author', 'journal', 'citeKey'].includes(by) ? 'asc' : 'desc') }; persist(); await reload(); return; }
    const row = e.target.closest('[data-id]');
    if (!row) return;
    const id = row.dataset.id;
    if (e.target.closest('[data-star]')) { e.stopPropagation(); await toggleStar([id]); return; }
    if (e.target.closest('[data-status]')) { const it = getItem(id); const next = STATUS[(STATUS.findIndex((s) => s.id === it.readStatus) + 1) % 3].id; await setStatus([id], next); return; }
    select(id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    lastClickId = id;
  });
  list.addEventListener('dblclick', (e) => { const row = e.target.closest('[data-id]'); if (row && !e.target.closest('button')) { if (S.scope.kind === 'trash') return; openItem(row.dataset.id); } });
  list.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('[data-id]');
    if (!row) return;
    e.preventDefault();
    if (!S.sel.has(row.dataset.id)) select(row.dataset.id);
    itemMenu([...S.sel], null, { x: e.clientX, y: e.clientY });
  });
  list.addEventListener('dragstart', (e) => {
    const row = e.target.closest('[data-id]');
    if (!row) return;
    if (!S.sel.has(row.dataset.id)) select(row.dataset.id);
    dragIds = [...S.sel];
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', dragIds.map((id) => (getItem(id) || {}).citeKey || id).join(', '));
    const g = document.createElement('div'); g.className = 'dragghost'; g.textContent = dragIds.length > 1 ? `${dragIds.length} referências` : (getItem(dragIds[0]) || {}).title || 'Referência';
    document.body.appendChild(g); e.dataTransfer.setDragImage(g, 10, 10); setTimeout(() => g.remove(), 0);
    document.body.classList.add('dragging-items');
  });
  list.addEventListener('dragend', () => { dragIds = null; document.body.classList.remove('dragging-items'); tree.querySelectorAll('.dropping').forEach((x) => x.classList.remove('dropping')); });
  // redimensionar colunas
  list.addEventListener('mousedown', (e) => {
    const grip = e.target.closest('[data-grip]');
    if (!grip) return;
    e.preventDefault(); e.stopPropagation();
    const h = grip.closest('.h'); const id = h.dataset.col; const c = ALL_COLS.find((x) => x.id === id);
    const startX = e.clientX; const startW = c.id === 'title' ? h.offsetWidth : colW(c);
    const mv = (ev) => { colCfg().widths[id] = Math.max(48, Math.round(startW + ev.clientX - startX)); if (id === 'title') { c.min = colCfg().widths[id]; } const tpl = gridTemplate(); list.querySelectorAll('.lh, .row').forEach((r) => { r.style.gridTemplateColumns = tpl; }); };
    const up = () => { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); persist(); };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  });
  $('#lvHead', root).addEventListener('click', async (e) => {
    if (e.target.closest('[data-emptytrash]')) { if (await ask('Esvaziar Lixeira', 'Todas as referências da Lixeira serão excluídas para sempre, com seus arquivos.', 'Esvaziar')) { await safe(() => api.emptyTrash()); toast('Lixeira esvaziada.'); } }
    if (e.target.closest('[data-openproject]')) { S.openProject = S.scope.id; document.dispatchEvent(new CustomEvent('lib:goto', { detail: 'projects' })); }
    if (e.target.closest('[data-delsearch]')) { if (await ask('Excluir busca salva', 'A busca será removida da barra lateral. As referências não são afetadas.')) { await safe(() => api.removeSearch({ id: S.scope.id })); setScope('all'); } }
  });
  $('#lvSel', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-sb]');
    if (!b) return;
    const ids = [...S.sel];
    const k = b.dataset.sb;
    if (k === 'star') toggleStar(ids);
    else if (k === 'status') menu(b, STATUS.map((s) => ({ label: s.label, run: () => setStatus(ids, s.id) })));
    else if (k === 'col') addToCollection(ids, b);
    else if (k === 'proj') addToProject(ids, b);
    else if (k === 'tags') tagDialog(ids);
    else if (k === 'cite') menu(b, [{ label: 'Copiar referências', run: () => copyCitation(ids) }, { label: 'Copiar citações no texto', run: () => copyCitation(ids, { kind: 'cite' }) }, { label: 'Copiar BibTeX', run: () => copyCitation(ids, { kind: 'bibtex' }) }, { label: 'Copiar chaves de citação', run: () => copyCitation(ids, { kind: 'key' }) }]);
    else if (k === 'merge') mergeDialog(ids);
    else if (k === 'trash') trash(ids);
    else if (k === 'restore') restore(ids);
    else if (k === 'clear') { S.sel = new Set(); paintSelection(); renderDetailPane(); }
  });
  // árvore
  tree.addEventListener('click', (e) => {
    if (e.target.closest('[data-newcol]')) { newCollection(); return; }
    if (e.target.closest('[data-newproj]')) { projectDialog(null, (p) => setScope('project', p.id)); return; }
    const caret = e.target.closest('[data-caret]');
    if (caret) { const id = caret.dataset.caret; if (S.collapsed.has(id)) S.collapsed.delete(id); else S.collapsed.add(id); persist(); renderTree(); return; }
    const t = e.target.closest('[data-scope]');
    if (t) setScope(t.dataset.scope, t.dataset.id || null);
  });
  tree.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-scope]')) setScope(e.target.dataset.scope, e.target.dataset.id || null); });
  tree.addEventListener('contextmenu', (e) => {
    const t = e.target.closest('[data-scope]');
    if (!t) return;
    e.preventDefault();
    const { scope, id } = t.dataset;
    const pos = { x: e.clientX, y: e.clientY };
    if (scope === 'collection') collectionMenu(S.cols_flat.find((c) => c.id === id), pos);
    else if (scope === 'project') menu(null, [{ label: 'Abrir projeto', icon: 'lbProject', run: () => { S.openProject = id; document.dispatchEvent(new CustomEvent('lib:goto', { detail: 'projects' })); } }, { label: 'Editar…', icon: 'lbEdit', run: () => projectDialog(S.projects.find((p) => p.id === id)) }, '-', { label: 'Exportar BibTeX do projeto…', icon: 'lbExport', run: () => exportDialog('bibtex', { projectId: id }) }, { label: 'Excluir projeto…', icon: 'trash', run: async () => { if (await ask('Excluir projeto', 'O projeto será excluído; as referências continuam na Biblioteca.')) { await safe(() => api.removeProject({ id })); if (S.scope.id === id) setScope('all'); } } }], pos);
    else if (scope === 'search') menu(null, [{ label: 'Renomear…', run: async () => { const s = S.searches.find((x) => x.id === id); const name = await promptText({ title: 'Renomear busca', label: 'Nome', value: s.name }); if (name) await safe(() => api.saveSearch({ id, name })); } }, { label: 'Excluir busca', icon: 'trash', run: () => safe(() => api.removeSearch({ id })) }], pos);
    else if (scope === 'trash') menu(null, [{ label: 'Esvaziar Lixeira…', icon: 'trash', run: async () => { if (await ask('Esvaziar Lixeira', 'Todas as referências da Lixeira serão excluídas para sempre.', 'Esvaziar')) await safe(() => api.emptyTrash()); } }], pos);
  });
  // arrastar coleções
  tree.addEventListener('dragstart', (e) => { const c = e.target.closest('.tr.tcol'); if (!c) return; dragCol = c.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.dataset.id); });
  tree.addEventListener('dragend', () => { dragCol = null; tree.querySelectorAll('.dropping').forEach((x) => x.classList.remove('dropping')); });
  const dropTarget = (e) => e.target.closest('[data-drop]');
  tree.addEventListener('dragover', (e) => {
    const t = dropTarget(e);
    tree.querySelectorAll('.dropping').forEach((x) => { if (x !== t) x.classList.remove('dropping'); });
    if (!t || (!dragIds && !dragCol)) return;
    const k = t.dataset.drop;
    if (dragCol && !['collection', 'rootcol'].includes(k)) return;
    if (dragCol && k === 'collection' && (t.dataset.id === dragCol || descendants(dragCol).has(t.dataset.id))) return;
    if (dragIds && k === 'rootcol') return;
    e.preventDefault(); e.dataTransfer.dropEffect = dragIds && k === 'trash' ? 'move' : 'copy';
    t.classList.add('dropping');
  });
  tree.addEventListener('dragleave', (e) => { const t = dropTarget(e); if (t && !t.contains(e.relatedTarget)) t.classList.remove('dropping'); });
  tree.addEventListener('drop', async (e) => {
    const t = dropTarget(e);
    if (!t) return;
    e.preventDefault(); t.classList.remove('dropping');
    const k = t.dataset.drop; const id = t.dataset.id;
    if (dragCol) { await safe(() => api.moveCollection({ id: dragCol, parentId: k === 'rootcol' ? null : id })); dragCol = null; return; }
    if (!dragIds) return;
    const ids = dragIds; dragIds = null;
    const n = plural(ids.length, 'referência', 'referências');
    if (k === 'collection') { await safe(() => api.addToCollection({ ids, collectionId: id })); toast(`${n} em “${(S.cols_flat.find((c) => c.id === id) || {}).name}”.`); }
    else if (k === 'project') { await safe(() => api.projectAddItems({ id, ids })); toast(`${n} no projeto.`); }
    else if (k === 'tag') { await safe(() => api.addTags({ ids, tags: [id] })); toast(`Etiqueta “${id}” aplicada.`); }
    else if (k === 'starred') { await safe(() => api.updateMany({ ids, patch: { starred: true } })); toast(`${n} nos favoritos.`); }
    else if (k === 'unfiled') { const cur = ids.map(getItem).filter(Boolean); for (const it of cur) if (it.collections.length) await safe(() => Promise.all(it.collections.map((c) => api.removeFromCollection({ ids: [it.id], collectionId: c })))); toast(`${n} sem pasta.`); }
    else if (k === 'trash') await trash(ids);
  });
}
function bindToolbar() {
  const bar = document.getElementById('ribbon');
  if (bar.dataset.libBound) return;
  bar.dataset.libBound = '1';
  bar.addEventListener('input', (e) => { if (e.target.id === 'lbSearch') { S.text = e.target.value; searchSoon(); } });
  bar.addEventListener('keydown', (e) => { if (e.target.id === 'lbSearch') { if (e.key === 'Escape') { e.target.value = ''; S.text = ''; searchSoon(); e.target.blur(); e.stopPropagation(); } else if (e.key === 'ArrowDown') { e.preventDefault(); e.target.blur(); move(1); } else if (e.key === 'Enter' && S.items[0]) { select(S.items[0].id); e.target.blur(); } } });
  bar.addEventListener('click', async (e) => {
    if (S.view !== 'library') return;
    const x = e.target.closest('[data-clearf]');
    if (x) { S.filters[x.dataset.clearf] = ''; reload(); return; }
    const tg = e.target.closest('[data-filter], [data-lb="sort"], [data-lb="filters"], [data-lb="cols"], [data-lb="more"]');
    if (tg && menuOpenFor(tg)) { closeMenu(); return; } // clicar de novo no botão do menu aberto fecha o menu
    const f = e.target.closest('[data-filter]');
    if (f) { filterMenu(f.dataset.filter, f); return; }
    const b = e.target.closest('[data-lb]');
    if (!b) return;
    const k = b.dataset.lb;
    if (k === 'tree') { S.treeOpen = !S.treeOpen; if (S.treeOpen && narrow()) S.detailOpen = false; persist(); rerender(); }
    else if (k === 'detail') { S.detailOpen = !S.detailOpen; if (S.detailOpen && narrow()) S.treeOpen = false; persist(); rerender(); }
    else if (k === 'list' || k === 'grid') { S.mode = k; persist(); rerender(); }
    else if (k === 'sort') sortMenu(b);
    else if (k === 'filters') filtersMenu(b);
    else if (k === 'cols') colsMenu(b);
    else if (k === 'more') moreMenu(b);
  });
}

export const libraryView = {
  id: 'library',
  mount(h) {
    host = h;
    if (window.innerWidth < 1060 && !host.dataset.once) { S.treeOpen = false; S.detailOpen = S.detailOpen && false; host.dataset.once = '1'; }
    h.innerHTML = `<div class="lv"><aside class="lv-tree" id="lvTree" aria-label="Pastas e filtros"></aside><section class="lv-center"><div id="lvHead"></div><div id="lvSel"></div><div class="lv-list" id="lvList" tabindex="0" role="grid" aria-label="Referências"></div></section><aside class="lv-detail" id="lvDetail" aria-label="Detalhes"></aside></div>`;
    bind(h);
    bindDetail($('#lvDetail', h));
    let lastW = 0;
    new ResizeObserver(() => { const l = $('#lvList', h); const w = l ? l.clientWidth : 0; if (Math.abs(w - lastW) > 24) { lastW = w; if (S.mode === 'list') renderList(); } }).observe($('#lvList', h));
    bindToolbar();
    return loadList().then(() => rerender());
  },
  update() { rerender(); },
  rerender,
  keydown(e) {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if (typing) return false;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'ArrowDown') { move(1, e.shiftKey); return true; }
    if (e.key === 'ArrowUp') { move(-1, e.shiftKey); return true; }
    if (e.key === 'Home') { move(-1e9); return true; }
    if (e.key === 'End') { move(1e9); return true; }
    if (ctrl && e.key.toLowerCase() === 'a') { selectAll(); return true; }
    if (e.key === 'Enter' && S.focus) { if (S.scope.kind !== 'trash') openItem(S.focus); return true; }
    if (e.key === 'Delete' && S.sel.size) { trash([...S.sel]); return true; }
    if (e.key === 'F2' && S.focus) { document.dispatchEvent(new CustomEvent('lib:rename')); return true; }
    if (e.key === 'Escape' && S.sel.size) { S.sel = new Set(); paintSelection(); renderDetailPane(); return true; }
    if (ctrl && e.key.toLowerCase() === 'b') { S.treeOpen = !S.treeOpen; persist(); rerender(); return true; }
    if (ctrl && e.key.toLowerCase() === 'd' && !e.shiftKey) { S.detailOpen = !S.detailOpen; persist(); rerender(); return true; }
    return false;
  },
  focusSearch() { const i = $('#lbSearch'); if (i) { i.focus(); i.select(); } },
};
