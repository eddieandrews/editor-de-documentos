import '../theme.js';
// Modo PDF (editor no estilo do Acrobat): casca da interface. O núcleo está em core.js e view.js;
// as ferramentas ("Todas as ferramentas") estão em tools/. A API para outras ferramentas está em API.md.
import { hydrateIcons } from '../icons.js';
import { menu, dialog, alertBox, esc, dialogOpen, menuOpenFor, closeMenu } from '../menu.js';
import { createCore } from './core.js';
import { installView } from './view.js';
import { installInteract } from './interact.js';
import { installTextEdit } from './textedit.js';
import { installDraw } from './draw.js';
import { installPanels } from './panels.js';
import { installSearch } from './search.js';
import { installPrint } from './printdoc.js';
import { newObj } from './model.js';
import { h, $, $$, baseName, blobToDataURL, normalizeImage, round } from './util.js';
import TOOLS from './tools/index.js';
import { initClaudePdf } from '../claude/pdf.js';
import { attachLookup } from '../lookup/index.js';
import { initLiteShell, buildRail, collectButtons, railAnchor } from '../shell/lite.js';

hydrateIcons();
const ctx = createCore();
const el = (id) => document.getElementById(id);

// ---------- avisos e diálogos ----------
ctx.toast = (msg, ms = 3200) => {
  // a mesma mensagem já na tela não se repete empilhada
  for (const o of el('toasts').children) if (o.textContent === String(msg)) o.remove();
  const t = h('div', { class: 'toast' }, msg);
  el('toasts').append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
};
ctx.dialog = {
  dialog, alert: alertBox, esc,
  confirm: (title, text, { yes = 'OK', no = 'Cancelar' } = {}) => new Promise((res) => dialog({ title, body: `<div style="max-width:420px;line-height:1.5">${esc(text)}</div>`, buttons: [{ label: no, cancel: true, run: () => res(false) }, { label: yes, primary: true, run: () => res(true) }] })),
  prompt: (title, label, value = '', { password = false } = {}) => new Promise((res) => {
    dialog({
      title, width: 380,
      body: h('div', { class: 'grid2', html: `<span>${esc(label)}</span><input type="${password ? 'password' : 'text'}" id="pmt" value="${esc(value)}">` }),
      buttons: [{ label: 'Cancelar', cancel: true, run: () => res(null) }, { label: 'OK', primary: true, run: (d) => res(d.$('#pmt').value) }],
    });
  }),
};
ctx.askPassword = (wrong, srcId) => ctx.dialog.prompt('Documento protegido', wrong ? 'Senha incorreta. Digite novamente:' : `Digite a senha para abrir${srcId && srcId !== 'main' ? ' o arquivo inserido' : ' o documento'}:`, '', { password: true });
ctx.hooks = {
  // outros agentes podem substituir: (anchor) => abre o menu de carimbos / assinatura
  stampMenu: (anchor) => menu(anchor, [{ label: 'Carimbos: em breve', disabled: true }]),
  signMenu: (anchor) => menu(anchor, [{ label: 'Assinar: em breve', disabled: true }]),
};

// ---------- núcleo ----------
const view = installView(ctx, { scroller: el('scroller'), inner: el('inner') });
installInteract(ctx, { inner: el('inner'), scroller: el('scroller') });
installTextEdit(ctx, { layer: el('layer') });
installDraw(ctx, { layer: el('layer'), scroller: el('scroller') });
// seleção estilo Kindle (copiar, dicionário, Wikipédia, tradução); destaque/comentário já existem na barra de seleção do modo
ctx.lookup = attachLookup(el('scroller'), {
  prefer: 'below',
  getSelectionText: () => (ctx.getTextSelection() || []).map((t) => t.text).join(' ').replace(/\s+/g, ' ').trim() || String(window.getSelection() || ''),
  getContext: () => { const ts = ctx.getTextSelection(); return { page: ts && ts[0] ? ts[0].page + 1 : ctx.currentPage() + 1 }; },
  enabled: () => !ctx.annot.markup && !(ctx.isEditing && ctx.isEditing()),
});
installPanels(ctx, { rail: el('rrail'), body: el('rpanel'), aside: el('right') });
installSearch(ctx, { bar: el('findbar') });
installPrint(ctx, { area: el('printArea') });
ctx.view = view;
window.api.listFonts().then((f) => { ctx.S.systemFonts = [...new Set([...(f.system || []), ...(f.cloud || []).map((c) => c.family)])].sort((a, b) => a.localeCompare(b)); }).catch(() => {});

// área central substituível (ex.: grade do Organizar páginas)
ctx.setCenterView = (node) => {
  const cv = el('centerView');
  cv.replaceChildren(...(node ? [node] : []));
  cv.hidden = !node;
  ctx.emit('centerview', !!node);
};

// ---------- destinos e links ----------
ctx.goToDest = async (dest, url) => {
  try {
    if (url) { window.api.openExternal(url); return; }
    const pdf = ctx.pdfDoc('main');
    if (!pdf || dest == null) return;
    const d = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
    if (!d) return;
    const idx = typeof d[0] === 'object' ? await pdf.getPageIndex(d[0]) : d[0];
    const mi = ctx.doc.pages.findIndex((p) => p.src === 'main' && p.index === idx);
    if (mi >= 0) ctx.goTo(mi);
  } catch (e) { console.warn('destino', e); }
};
ctx.linkService = {
  externalLinkEnabled: true, eventBus: { dispatch() {}, on() {}, off() {} },
  get pagesCount() { return ctx.doc.pages.length; }, get page() { return ctx.S.cur + 1; }, set page(v) { ctx.goTo(v - 1); }, rotation: 0,
  addLinkAttributes(link, u) { link.href = u; link.rel = 'noopener noreferrer nofollow'; link.onclick = (e) => { e.preventDefault(); window.api.openExternal(u); return false; }; },
  getDestinationHash: () => '#', getAnchorUrl: () => '#', setHash() {},
  goToDestination: (d) => ctx.goToDest(d), navigateTo: (d) => ctx.goToDest(d),
  executeNamedAction(a) { if (a === 'NextPage') ctx.goTo(ctx.S.cur + 1); else if (a === 'PrevPage') ctx.goTo(ctx.S.cur - 1); else if (a === 'FirstPage') ctx.goTo(0); else if (a === 'LastPage') ctx.goTo(ctx.doc.pages.length - 1); },
  executeSetOCGState() {},
};
// links criados por nós (objetos `link`): clique abre a URL ou vai para a página
el('inner').addEventListener('click', (e) => {
  const o = e.target.closest?.('.ob-link');
  if (!o || ctx.view.pointer || ctx.selection().ids.length) return;
  const pg = +o.closest('.pg').dataset.i;
  const obj = ctx.getObj(pg, o.dataset.id);
  if (e.ctrlKey && obj) { if (obj.url) window.api.openExternal(obj.url); else if (obj.page != null) ctx.goTo(obj.page); }
});

// ---------- abrir, criar, salvar ----------
async function confirmDiscard() {
  if (!ctx.S.dirty) return true;
  return new Promise((res) => dialog({
    title: 'Editor de PDF', width: 420,
    body: `<div style="line-height:1.5">Deseja salvar as alterações em <b>${esc(ctx.doc.name)}</b>?</div>`,
    buttons: [
      { label: 'Cancelar', cancel: true, run: () => res(false) },
      { label: 'Não salvar', run: () => res(true) },
      { label: 'Salvar', primary: true, run: () => { save(false).then((r) => res(!!r)); } },
    ],
  }));
}
async function openData(f) {
  try {
    await ctx.open({ name: baseName(f.name), path: f.path, data: f.data });
    ctx.fitTo('width');
    if (f.path) ctx.call('pdf:recent', { add: f.path }).catch(() => {});
    return true;
  } catch (e) {
    if (!e.cancelled) alertBox('Não foi possível abrir o PDF', String(e.message || e));
    return false;
  }
}
async function openDialog() {
  if (!(await confirmDiscard())) return;
  try { const f = await ctx.call('pdf:open', {}); if (f) await openData(f); } catch (e) { alertBox('Abrir PDF', e.message); }
}
async function openPath(p) {
  if (!(await confirmDiscard())) return;
  try { await openData(await ctx.call('pdf:open-path', { path: p })); } catch (e) { alertBox('Abrir PDF', e.message); }
}
async function createBlank() {
  if (!(await confirmDiscard())) return;
  await ctx.newDocument();
  ctx.fitTo('width');
}
async function createFromImages() {
  if (!(await confirmDiscard())) return;
  const files = await ctx.call('pdf:pick-files', { title: 'Escolher imagens', kind: 'image', multi: true }).catch((e) => { alertBox('Criar PDF', e.message); return null; });
  if (!files || !files.length) return;
  const pages = [];
  const imgs = [];
  for (const f of files) {
    const im = await normalizeImage(f.data);
    let w = im.w * 0.75; let hh = im.h * 0.75;
    const k = Math.min(1, 842 / Math.max(w, hh));
    w *= k; hh *= k;
    pages.push(ctx.newPage(null, 0, { size: { w, h: hh } }));
    imgs.push({ im, w, h: hh });
  }
  await ctx.newDocument(pages);
  imgs.forEach((x, i) => ctx.addObj(i, newObj('image', { x: 0, y: 0, w: x.w, h: x.h, data: x.im.data, opacity: 1, rotation: 0 }), { commit: false, select: false }));
  ctx.commit('Criar PDF de imagens');
  ctx.fitTo('width');
}
async function withPassword(fn) {
  for (let tries = 0; tries < 3; tries++) {
    try { return await fn(); } catch (e) {
      const m = String(e.message || '');
      if (!/^SENHA:|Senha incorreta/.test(m)) throw e;
      const pw = await ctx.askPassword(/incorreta/i.test(m), 'main');
      if (pw == null) throw Object.assign(new Error('cancelado'), { cancelled: true });
      ctx.doc.passwords.main = pw;
    }
  }
  throw new Error('Senha incorreta.');
}
async function save(saveAs) {
  if (!ctx.S.loaded) return null;
  try {
    const r = await withPassword(() => ctx.save({ saveAs }));
    if (r) ctx.toast(`Salvo: ${r.name || baseName(r.path)}`);
    return r;
  } catch (e) { if (!e.cancelled) alertBox('Salvar PDF', e.message); return null; }
}
async function closeDoc() { if (!(await confirmDiscard())) return; await ctx.close(); }
async function goHome() { if (!(await confirmDiscard())) return; window.api.setDirty(false); window.api.switchMode('start'); }
async function present() {
  if (!ctx.S.loaded) { ctx.toast('Abra um PDF para apresentar.'); return; }
  try {
    const bytes = await withPassword(() => ctx.build());
    const r = await window.api.presentOpen({ source: 'data', data: bytes, title: ctx.doc.name, page: ctx.S.cur + 1 });
    if (r && r.ok === false) alertBox('Apresentar', r.error);
  } catch (e) { if (!e.cancelled) alertBox('Apresentar', e.message); }
}
ctx.present = present;
ctx.saveDoc = save;
ctx.openPath = openPath;
window.api.onSaveThenClose(async () => { if (await save(false)) window.api.closeNow(); });

// propriedades do documento
function docProps() {
  if (!ctx.S.loaded) return;
  const m = ctx.doc.meta;
  const ps = ctx.pageSize(ctx.S.cur);
  dialog({
    title: 'Propriedades do documento', width: 460,
    body: h('div', { class: 'grid2', html: `
      <span>Título</span><input type="text" id="mt" value="${esc(m.title || '')}">
      <span>Autor</span><input type="text" id="ma" value="${esc(m.author || '')}">
      <span>Assunto</span><input type="text" id="ms" value="${esc(m.subject || '')}">
      <span>Palavras-chave</span><input type="text" id="mk" value="${esc(m.keywords || '')}">
      <span>Arquivo</span><span>${esc(ctx.doc.path || '(não salvo)')}</span>
      <span>Páginas</span><span>${ctx.doc.pages.length}</span>
      <span>Tamanho da página</span><span>${round(ps.rw * 25.4 / 72, 0)} × ${round(ps.rh * 25.4 / 72, 0)} mm</span>` }),
    buttons: [{ label: 'Cancelar', cancel: true }, { label: 'OK', primary: true, run: (d) => { ctx.doc.meta = { title: d.$('#mt').value, author: d.$('#ma').value, subject: d.$('#ms').value, keywords: d.$('#mk').value }; ctx.commit('Propriedades do documento'); } }],
  });
}

// ---------- ferramentas (Todas as ferramentas) ----------
const toolPanel = el('toolPanel');
let openTool = null;
const toolMods = [];
// ferramentas = seções do menu lateral (as mais usadas primeiro); clicar na ativa fecha o painel
const RAIL = { edit: 'Editar', comment: 'Comentar', fillsign: 'Preencher', organize: 'Organizar', combine: 'Combinar', export: 'Exportar', protect: 'Proteger', redact: 'Redigir', watermark: 'Marca d’água', compress: 'Compactar', print: 'Imprimir' };
const rail = buildRail(el('tabs'), {
  bottom: [{ menu: 'file', icon: 'shFile', label: 'Arquivo', title: 'Arquivo: abrir, salvar, imprimir, propriedades' }],
  onHome: () => goHome(),
  onSelect: (id) => { if (ctx.currentTool() === id) { ctx.closeTool(); el('scroller').focus(); } else ctx.openTool(id); },
});
function drawToolList() {
  const main = document.querySelector('#tabs .rail-main');
  main.replaceChildren(...[...toolMods].sort((a, b) => a.order - b.order).map((t) => h('button', { type: 'button', class: `rail-item tab${openTool?.id === t.id ? ' active' : ''}`, 'data-tab': t.id, title: t.label },
    h('i', { 'data-icon': t.icon }), h('span', { class: 'rl' }, RAIL[t.id] || t.label))));
  hydrateIcons(main);
}
ctx.registerTool = (mod) => { if (!toolMods.some((m) => m.id === mod.id)) toolMods.push(mod); drawToolList(); };
ctx.openTool = (id) => {
  const t = toolMods.find((m) => m.id === id);
  if (!t) return;
  ctx.closeTool();
  openTool = t;
  toolPanel.hidden = false;
  el('leftTitle').textContent = t.label;
  toolPanel.replaceChildren();
  el('left').hidden = false;
  try { t.open(toolPanel, ctx); } catch (e) { console.error(e); toolPanel.textContent = 'Erro ao abrir a ferramenta.'; }
  hydrateIcons(toolPanel);
  rail.setActive(id);
  ctx.emit('toolopen', id);
};
ctx.closeTool = () => {
  if (openTool) { try { openTool.close?.(ctx); } catch (e) { console.error(e); } }
  openTool = null;
  toolPanel.replaceChildren();
  el('left').hidden = true;
  rail.setActive(null);
  ctx.emit('toolopen', null);
};
ctx.currentTool = () => openTool?.id || null;
TOOLS.forEach((t) => toolMods.push(t));
drawToolList();
el('left').hidden = true;

// ---------- barra rápida ----------
const A = ctx.annot;
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
  const k = b.dataset.tool;
  if (k === 'select') { A.setTool(null); return; }
  A.setTool(A.current() === k ? null : k);
}));
function syncTools() {
  const cur = ctx.pointerTool()?.id === 'edittext' ? 'select' : (A.current() || 'select');
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === cur || (b.id === 'qShape' && ['rect', 'ellipse', 'line', 'arrow'].includes(cur))));
}
ctx.on('tool', syncTools); ctx.on('pointer', syncTools);
const SHAPE_ICON = { rect: 'rectShape', ellipse: 'ellipseShape', line: 'lineShape', arrow: 'arrowShape' };

const claude = initClaudePdf(ctx, el('work'));
claude.onToggle((open) => document.querySelectorAll('[data-act="claudeToggle"]').forEach((b) => b.classList.toggle('on', open)));
const act = {
  save: () => save(false), saveAs: () => save(true), open: openDialog, undo: () => { ctx.endEdit?.(); ctx.undo(); }, redo: () => ctx.redo(), present,
  claudeToggle: () => claude.toggle(),
  zoomIn: () => ctx.zoomIn(), zoomOut: () => ctx.zoomOut(), fitWidth: () => ctx.fitTo('width'), fitPage: () => ctx.fitTo('page'),
  prevPage: () => ctx.goTo(ctx.S.cur - 1), nextPage: () => ctx.goTo(ctx.S.cur + 1),
  rotateView: () => ctx.rotateView(90), closeDoc, home: goHome, createBlank, toolsBack: () => { ctx.closeTool(); el('scroller').focus(); }, print: () => ctx.print(),
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && act[b.dataset.act]) { e.preventDefault(); act[b.dataset.act](); }
  const l = e.target.closest('[data-layout]');
  if (l) ctx.setLayout(l.dataset.layout);
});
ctx.on('layout', () => document.querySelectorAll('[data-layout]').forEach((b) => b.classList.toggle('on', b.dataset.layout === ctx.view.layout)));
document.querySelectorAll('[data-layout]').forEach((b) => b.classList.toggle('on', b.dataset.layout === ctx.view.layout));

// ---------- menus ----------
const MENUS = {
  async file(a) {
    let rec = [];
    try { rec = await ctx.call('pdf:recent', {}); } catch { rec = []; }
    menu(a, [
      { label: 'Abrir...', sub: 'Ctrl+O', icon: 'open', run: openDialog },
      ...(rec.length ? ['-', { head: 'Abrir recente' }, ...rec.slice(0, 8).map((r) => ({ label: r.name, sub: r.path, run: () => openPath(r.path) }))] : []),
      '-',
      { label: 'Salvar', sub: 'Ctrl+S', icon: 'save', disabled: !ctx.S.loaded, run: () => save(false) },
      { label: 'Salvar como...', sub: 'Ctrl+Shift+S', disabled: !ctx.S.loaded, run: () => save(true) },
      '-',
      { label: 'Criar PDF em branco', icon: 'newDoc', run: createBlank },
      { label: 'Criar PDF a partir de imagens...', icon: 'image', run: createFromImages },
      '-',
      { label: 'Imprimir...', sub: 'Ctrl+P', icon: 'print', disabled: !ctx.S.loaded, run: () => ctx.print() },
      { label: 'Propriedades do documento...', icon: 'info', disabled: !ctx.S.loaded, run: docProps },
      '-',
      { label: 'Fechar', sub: 'Ctrl+W', disabled: !ctx.S.loaded, run: closeDoc },
      { label: 'Voltar ao início', icon: 'home', run: goHome },
    ]);
  },
  view(a) {
    const V = ctx.view;
    menu(a, [
      { head: 'Layout da página' },
      { label: 'Página única', icon: 'layoutSingle', checked: V.layout === 'single', run: () => ctx.setLayout('single') },
      { label: 'Rolagem contínua', icon: 'layoutCont', checked: V.layout === 'cont', run: () => ctx.setLayout('cont') },
      { label: 'Duas páginas', icon: 'layoutTwo', checked: V.layout === 'two', run: () => ctx.setLayout('two') },
      '-',
      { label: 'Ajustar à largura', icon: 'pageWidth', run: () => ctx.fitTo('width') },
      { label: 'Ajustar à página', icon: 'fitPage', run: () => ctx.fitTo('page') },
      { label: 'Tamanho real (100%)', icon: 'zoom100', sub: 'Ctrl+1', run: () => ctx.fitTo('actual') },
      { label: 'Girar exibição', icon: 'rotateView', run: () => ctx.rotateView(90) },
      '-',
      { head: 'Painéis' },
      { label: 'Miniaturas', checked: ctx.prefs.panelTab === 'thumbs', run: () => ctx.showPanel(ctx.prefs.panelTab === 'thumbs' ? null : 'thumbs') },
      { label: 'Marcadores', checked: ctx.prefs.panelTab === 'outline', run: () => ctx.showPanel(ctx.prefs.panelTab === 'outline' ? null : 'outline') },
      { label: 'Comentários', checked: ctx.prefs.panelTab === 'comments', run: () => ctx.showPanel(ctx.prefs.panelTab === 'comments' ? null : 'comments') },
      { label: 'Anexos', checked: ctx.prefs.panelTab === 'attach', run: () => ctx.showPanel(ctx.prefs.panelTab === 'attach' ? null : 'attach') },
      '-',
      { label: 'Localizar...', sub: 'Ctrl+F', icon: 'search', run: () => ctx.openFind() },
    ]);
  },
  zoom(a) {
    menu(a, [
      { label: 'Ajustar à largura', run: () => ctx.fitTo('width') }, { label: 'Ajustar à página', run: () => ctx.fitTo('page') }, { label: 'Tamanho real', run: () => ctx.fitTo('actual') }, '-',
      ...[50, 75, 100, 125, 150, 200, 300, 400].map((z) => ({ label: `${z}%`, run: () => ctx.setZoom(z / 100) })),
    ]);
  },
  shapes(a) {
    menu(a, [['rect', 'Retângulo'], ['ellipse', 'Elipse'], ['line', 'Linha'], ['arrow', 'Seta']].map(([k, l]) => ({ label: l, icon: SHAPE_ICON[k], run: () => { const q = el('qShape'); q.dataset.tool = k; q.querySelector('i').innerHTML = ''; q.querySelector('i').dataset.ready = ''; q.querySelector('i').dataset.icon = SHAPE_ICON[k]; hydrateIcons(q); A.setTool(k); } })));
  },
  stamp(a) { ctx.hooks.stampMenu(a); },
  sign(a) { ctx.hooks.signMenu(a); },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-menu]');
  if (b && MENUS[b.dataset.menu]) { e.preventDefault(); if (!b.closest('.rail') && menuOpenFor(b)) { closeMenu(); return; } /* segundo clique no mesmo botão fecha o menu */ MENUS[b.dataset.menu](b.closest('.rail') ? railAnchor(b) : b); }
});

// ---------- estado da interface ----------
function updateTitle() {
  const d = ctx.doc;
  const n = ctx.S.loaded ? d.name : '';
  el('doctitle').textContent = n || 'Editor de PDF';
  const ss = el('saveState');
  ss.hidden = !n; ss.dataset.state = ctx.S.dirty ? 'dirty' : 'saved'; ss.textContent = ctx.S.dirty ? 'Modificado' : 'Salvo';
  el('doctitle').title = n ? (ctx.doc.path || 'Documento ainda não salvo') : 'Nome do documento';
  document.title = n ? `${n}${ctx.S.dirty ? '*' : ''} - Editor de PDF` : 'Editor de PDF';
  el('docTab').hidden = !ctx.S.loaded;
  el('docTabName').textContent = `${n}${ctx.S.dirty ? ' •' : ''}`;
}
function updateNav() {
  const n = ctx.doc.pages.length;
  const i = ctx.S.cur;
  el('sbPage').textContent = `Página ${n ? i + 1 : 0} de ${n}`;
  if (document.activeElement !== el('pgInput')) el('pgInput').value = n ? i + 1 : 0;
  el('pgTotal').textContent = `/ ${n}`;
  if (n) { const ps = ctx.pageSize(i); el('sbSize').textContent = `${round((ps.rw * 25.4) / 72, 0)} × ${round((ps.rh * 25.4) / 72, 0)} mm`; } else el('sbSize').textContent = '';
}
function updateZoom() {
  const z = Math.round(ctx.view.zoom * 100);
  el('zoomPct').textContent = `${z}%`; el('sbZoom').textContent = `${z}%`; el('zoomRange').value = z;
}
function updateHistory() {
  const hh = ctx.history();
  document.querySelectorAll('[data-act=undo]').forEach((b) => { b.disabled = !hh.canUndo; b.title = hh.canUndo ? `Desfazer: ${hh.undo[hh.undo.length - 1]} (Ctrl+Z)` : 'Desfazer (Ctrl+Z)'; });
  document.querySelectorAll('[data-act=redo]').forEach((b) => { b.disabled = !hh.canRedo; b.title = hh.canRedo ? `Refazer: ${hh.redo[hh.redo.length - 1]} (Ctrl+Y)` : 'Refazer (Ctrl+Y)'; });
}
function updateEmpty() {
  const loaded = ctx.S.loaded;
  el('empty').hidden = loaded;
  el('scroller').style.visibility = loaded ? '' : 'hidden';
  document.body.classList.toggle('nodoc', !loaded);
  if (!loaded) loadRecents();
}
async function loadRecents() {
  try {
    const rec = await ctx.call('pdf:recent', {});
    el('recentBox').hidden = !rec.length;
    const lst = el('recentList');
    lst.replaceChildren(...rec.slice(0, 6).map((r) => { const b = h('button', {}, h('i', { 'data-icon': 'pdf' }), h('span', {}, h('b', {}, r.name), h('small', {}, r.path))); b.addEventListener('click', () => openPath(r.path)); return b; }));
    hydrateIcons(lst);
  } catch { el('recentBox').hidden = true; }
}
ctx.on('dirty', updateTitle); ctx.on('open', () => { updateTitle(); updateNav(); updateEmpty(); updateZoom(); }); ctx.on('close', () => { updateTitle(); updateNav(); updateEmpty(); });
ctx.on('page', updateNav); ctx.on('pages', updateNav); ctx.on('zoom', updateZoom); ctx.on('history', updateHistory); ctx.on('saved', updateTitle);
el('pgInput').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { ctx.goTo((parseInt(e.target.value, 10) || 1) - 1); e.target.blur(); } });
el('pgInput').addEventListener('focus', (e) => e.target.select());
el('zoomRange').addEventListener('input', (e) => ctx.setZoom(+e.target.value / 100));
updateTitle(); updateNav(); updateZoom(); updateHistory(); updateEmpty(); syncTools();

// ---------- paleta de comandos (Ctrl+K) ----------
const inDoc = (fn) => () => { if (ctx.S.loaded) fn(); else ctx.toast('Abra um PDF primeiro.'); };
initLiteShell({
  id: 'pdf',
  library: { kind: 'pdf', getPath: () => ctx.doc.path || null, getTitle: () => ctx.doc.name || '', leave: async (mode, payload) => { if (!(await confirmDiscard())) return; window.api.setDirty(false); window.api.switchMode(mode, payload || {}); } },
  collect: () => [
    ...[...toolMods].sort((a, b) => a.order - b.order).map((t) => ({ id: `tool|${t.id}`, label: t.label, section: 'Ferramentas', icon: t.icon, run: () => ctx.openTool(t.id) })),
    ...collectButtons(el('quickbar'), 'Anotar', { sel: 'button[data-tool], button[data-menu=stamp], button[data-menu=sign]' }),
    ...collectButtons(el('quickbar'), 'Exibir', { sel: 'button[data-act], button[data-layout], button[data-menu=zoom], button[data-menu=view]' }),
    ...collectButtons(el('titlebar'), 'Geral', { sel: '.tb-actions button' }),
    { id: 'file|open', label: 'Abrir PDF', kbd: 'Ctrl+O', section: 'Arquivo', icon: 'open', run: openDialog },
    { id: 'file|saveAs', label: 'Salvar como', kbd: 'Ctrl+Shift+S', section: 'Arquivo', icon: 'save', run: () => save(true) },
    { id: 'file|blank', label: 'Criar PDF em branco', section: 'Arquivo', icon: 'newDoc', run: createBlank },
    { id: 'file|images', label: 'Criar PDF a partir de imagens', section: 'Arquivo', icon: 'image', run: createFromImages },
    { id: 'file|print', label: 'Imprimir', kbd: 'Ctrl+P', section: 'Arquivo', icon: 'print', run: inDoc(() => ctx.print()) },
    { id: 'file|props', label: 'Propriedades do documento', section: 'Arquivo', icon: 'info', run: inDoc(docProps) },
    { id: 'file|close', label: 'Fechar documento', kbd: 'Ctrl+W', section: 'Arquivo', run: inDoc(closeDoc) },
    { id: 'file|home', label: 'Voltar ao início', section: 'Arquivo', icon: 'home', run: goHome },
    { id: 'view|find', label: 'Localizar no documento', kbd: 'Ctrl+F', section: 'Exibir', icon: 'search', run: inDoc(() => ctx.openFind()) },
    { id: 'view|actual', label: 'Tamanho real (100%)', kbd: 'Ctrl+1', section: 'Exibir', icon: 'zoom100', run: () => ctx.fitTo('actual') },
    ...[['thumbs', 'Miniaturas'], ['outline', 'Marcadores'], ['comments', 'Comentários'], ['attach', 'Anexos']].map(([k, l]) => ({ id: `view|panel-${k}`, label: `Painel: ${l}`, section: 'Exibir', run: () => ctx.showPanel(k) })),
    ...[50, 75, 100, 125, 150, 200, 300, 400].map((z) => ({ id: `view|zoom-${z}`, label: `Zoom ${z}%`, section: 'Exibir', icon: 'plus', run: () => ctx.setZoom(z / 100) })),
  ],
  onText: (q) => { if (ctx.S.loaded) ctx.openFind(q); else ctx.toast('Abra um PDF para pesquisar.'); },
});

// ---------- teclado ----------
const typingIn = (t) => !!t?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]');
document.addEventListener('keydown', (e) => {
  if (dialogOpen()) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const typing = typingIn(e.target);
  if (mod && !e.altKey) {
    if (k === 'o') { e.preventDefault(); openDialog(); return; }
    if (k === 's') { e.preventDefault(); save(e.shiftKey); return; }
    if (k === 'p') { e.preventDefault(); ctx.print(); return; }
    if (k === 'w') { e.preventDefault(); closeDoc(); return; }
    if (k === 'f') { e.preventDefault(); if (ctx.S.loaded) ctx.openFind(); return; }
    if (k === 'e' && e.shiftKey) { e.preventDefault(); act.claudeToggle(); return; }
    if (k === '=' || k === '+') { e.preventDefault(); ctx.zoomIn(); return; }
    if (k === '-') { e.preventDefault(); ctx.zoomOut(); return; }
    if (k === '0') { e.preventDefault(); ctx.fitTo('page'); return; }
    if (k === '1') { e.preventDefault(); ctx.fitTo('actual'); return; }
    if (typing) return;
    if (k === 'z') { e.preventDefault(); if (e.shiftKey) ctx.redo(); else act.undo(); return; }
    if (k === 'y') { e.preventDefault(); ctx.redo(); return; }
    return;
  }
  if (e.key === 'F5') { e.preventDefault(); present(); return; }
  if (typing) return;
  if (e.key === 'Escape') {
    if (!el('findbar').hidden) { ctx.closeFind(); return; }
    if (A.current()) { A.setTool(null); return; }
    if (ctx.selection().ids.length) { ctx.select(-1, []); return; }
    if (ctx.currentTool()) { ctx.closeTool(); el('scroller').focus(); return; } // Esc também fecha o painel da ferramenta aberta
    ctx.select(-1, []);
    return;
  }
  if (!ctx.S.loaded || ctx.isEditing?.()) return;
  const sc = el('scroller');
  if (e.key === 'Home') { e.preventDefault(); ctx.goTo(0); } else if (e.key === 'End') { e.preventDefault(); ctx.goTo(ctx.doc.pages.length - 1); } else if (e.key === 'PageDown') { e.preventDefault(); ctx.goTo(ctx.S.cur + 1); } else if (e.key === 'PageUp') { e.preventDefault(); ctx.goTo(ctx.S.cur - 1); } else if (e.key === 'ArrowDown' && !ctx.selection().ids.length) { sc.scrollBy({ top: 60 }); } else if (e.key === 'ArrowUp' && !ctx.selection().ids.length) { sc.scrollBy({ top: -60 }); } else if (!e.altKey && !e.shiftKey) {
    const map = { v: null, h: 'hand', n: 'note', t: 'text' };
    if (k in map) A.setTool(map[k]);
  }
});

// ---------- arrastar, soltar e colar ----------
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; document.body.classList.add('dropping'); } });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dropping'); } });
window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', async (e) => {
  dragDepth = 0; document.body.classList.remove('dropping');
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  const pdf = files.find((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
  if (pdf) { const p = window.api.pathForFile(pdf); if (p) openPath(p); return; }
  if (!ctx.S.loaded) return;
  const at = ctx.pageAt(e.clientX, e.clientY);
  for (const f of files.filter((x) => /^image\//.test(x.type))) {
    const url = await blobToDataURL(f);
    await ctx.addImageObj(at ? at.page : ctx.S.cur, url, at ? { x: at.x, y: at.y } : {});
  }
});
document.addEventListener('paste', async (e) => {
  if (typingIn(e.target) || !ctx.S.loaded) return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
  if (!item) return;
  e.preventDefault();
  await ctx.addImageObj(ctx.S.cur, await blobToDataURL(item.getAsFile()), { label: 'Colar imagem' });
});

// ---------- início ----------
window.__claude = claude;
window.__pdf = {
  ctx, get doc() { return ctx.doc; }, get state() { return ctx.S; }, view: ctx.view, openData, save, present, TOOLS,
  openBytes: (bytes, name = 'teste', path = null) => openData({ name, path, data: bytes }),
  selectText(pageIndex, text) {
    const pg = ctx.pageEl(pageIndex);
    if (!pg) return false;
    const spans = [...pg.querySelectorAll('.textLayer span')].filter((s) => !s.classList.contains('markedContent'));
    const target = spans.find((s) => s.textContent.includes(text));
    if (!target) return false;
    const tn = target.firstChild;
    const at = target.textContent.indexOf(text);
    const r = document.createRange();
    r.setStart(tn, at); r.setEnd(tn, at + text.length);
    const s = window.getSelection();
    s.removeAllRanges(); s.addRange(r);
    return true;
  },
};
window.api.getLaunch().then((l) => {
  if (!l) return;
  if (l.open) openPath(l.open);
  else if (l.action === 'open') openDialog();
  else if (l.action === 'create') { ctx.launchArg = l; ctx.openTool('combine'); } // "Criar PDF": ferramenta Combinar em modo de criação
  else if (l.action === 'blank') createBlank();
  else if (l.action === 'images') createFromImages();
});
ctx.showPanel(ctx.prefs.panelTab || 'thumbs');
