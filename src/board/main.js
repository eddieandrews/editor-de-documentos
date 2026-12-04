import '../theme.js';
// Modo Quadro branco: casca da interface (menus, barras, atalhos). O palco está em stage.js, o modelo em model.js,
// os arquivos em io.js, os quadros em frames.js e a apresentação em present.js.
import { hydrateIcons } from '../icons.js';
import { menu, dialog, esc, dialogOpen, closeMenu, menuOpenFor } from '../menu.js';
import * as M from './model.js';
import { createCore } from './core.js';
import { installStage } from './stage.js';
import { installIO } from './io.js';
import { installFill } from './fill.js';
import { installProps } from './props.js';
import { installFrames } from './frames.js';
import { installPresent } from './present.js';
import { initLiteShell, buildRail, collectButtons, railAnchor } from '../shell/lite.js';

hydrateIcons();
const $ = (s) => document.querySelector(s);
const B = createCore();

// ---------- avisos ----------
const toast = (msg, ms = 2800) => {
  const box = $('#toasts');
  for (const o of box.children) if (o.textContent === String(msg)) o.remove();
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  box.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
};
B.toast = toast;

installStage(B, { stage: $('#stage'), cv: $('#cv'), textLayer: $('#textLayer') });
installIO(B, { toast, stage: $('#stage') });
installFill(B);
installProps(B, $('#propbar'));
installFrames(B, { list: $('#frameList') });
const presenter = installPresent(B, { root: $('#present'), toast });

// ---------- interface sincronizada com o estado ----------
const SHAPE_ICON = Object.fromEntries(M.SHAPES.map((s) => [s.id, s.icon]));
function syncTools() {
  document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === B.tool));
  const q = $('#qShape');
  q.innerHTML = `<i data-icon="${SHAPE_ICON[B.shape.kind]}"></i>`;
  hydrateIcons(q);
  q.dataset.ready = '';
  q.title = `Formas (S) — ${M.SHAPES.find((s) => s.id === B.shape.kind).nome}`;
}
B.on('tool', syncTools); B.on('shapekind', syncTools);
function syncTitle() {
  $('#doctitle').textContent = B.doc.name;
  const ss = $('#saveState');
  ss.dataset.state = B.dirty ? 'dirty' : (B.doc.path ? 'saved' : 'new');
  ss.textContent = B.dirty ? 'Modificado' : (B.doc.path ? 'Salvo' : 'Novo');
  document.title = `${B.doc.name} — Quadro branco`;
}
B.on('dirty', syncTitle); B.on('meta', syncTitle); B.on('load', syncTitle);
function syncHistory() {
  document.querySelectorAll('[data-act="undo"]').forEach((b) => { b.disabled = !B.hist.canUndo(); });
  document.querySelectorAll('[data-act="redo"]').forEach((b) => { b.disabled = !B.hist.canRedo(); });
}
B.on('history', syncHistory); B.on('load', syncHistory);
const zrange = $('#zoomRange');
function syncView() {
  const z = B.view().z;
  $('#zoomPct').textContent = $('#sbZoom').textContent = `${Math.round(z * 100)}%`;
  zrange.value = String(Math.round(Math.max(-100, Math.min(100, (Math.log(z) / Math.log(8)) * 100))));
}
B.on('view', syncView); B.on('frame', syncView);
function syncFrames() {
  const n = B.doc.frames.length;
  $('#frameNum').textContent = `${B.fi + 1} / ${n}`;
  $('#sbFrame').textContent = `Quadro ${B.fi + 1} de ${n}`;
}
B.on('frame', syncFrames); B.on('load', syncFrames); B.on('change', syncFrames);
function syncSel() {
  const n = B.selItems().length;
  $('#sbSel').textContent = n ? `${n} ${n > 1 ? 'itens selecionados' : 'item selecionado'}` : '';
}
B.on('sel', syncSel); B.on('frame', syncSel); B.on('change', syncSel);
zrange.addEventListener('input', () => B.zoomTo(Math.exp((Number(zrange.value) / 100) * Math.log(8))));
$('#doctitle').addEventListener('dblclick', () => rename());

function rename() {
  const body = document.createElement('div');
  body.innerHTML = `<input type="text" id="bn" value="${esc(B.doc.name)}" style="width:100%;height:30px;padding:0 8px;border:1px solid #bbb;border-radius:6px">`;
  dialog({
    title: 'Renomear quadro', width: 380, body,
    buttons: [{ label: 'Cancelar', cancel: true }, { label: 'OK', primary: true, run: (d) => { const v = d.$('#bn').value.trim(); if (v) { B.doc.name = v; B.setDirty(true); syncTitle(); } } }],
  });
}

// formato personalizado: largura e altura em pixels
B.customFormat = (all) => {
  const cur = B.frame().fmt || { w: 1080, h: 1080 };
  const body = document.createElement('div');
  body.innerHTML = `<div style="display:flex;gap:10px;align-items:center;line-height:1.5"><label>Largura <input type="number" id="cfw" min="64" max="6000" value="${cur.w}" style="width:90px;height:30px;padding:0 6px;border:1px solid #bbb;border-radius:6px"></label><span>×</span><label>Altura <input type="number" id="cfh" min="64" max="6000" value="${cur.h}" style="width:90px;height:30px;padding:0 6px;border:1px solid #bbb;border-radius:6px"></label><span>px</span></div>`;
  dialog({
    title: 'Formato personalizado', width: 420, body,
    buttons: [{ label: 'Cancelar', cancel: true }, { label: 'OK', primary: true, run: (d) => { B.setFormat('custom', { w: Number(d.$('#cfw').value), h: Number(d.$('#cfh').value), all }); } }],
  });
};
const formatLabel = (f) => (f.w ? `${f.nome} — ${f.w}×${f.h}` : f.nome);

// ---------- ações ----------
const goMode = async (m) => { if (!(await B.confirmDiscard())) return; window.api.setDirty(false); window.api.switchMode(m); };
const act = {
  save: () => B.save(false), saveAs: () => B.save(true), open: () => B.openDialog(), newBoard: () => B.newBoard(), rename,
  undo: () => B.undo(), redo: () => B.redo(),
  present: () => presenter.start({ fullscreen: true }), presentHere: () => presenter.start({ fullscreen: true, from: B.fi }),
  home: () => goMode('start'),
  palette: () => import('../paletteDialog.js').then((m) => m.openPaletteDialog()),
  insertImage: () => B.pickImages(), insertFormula: () => B.insertFormula(), insertPdf: () => B.pickPdf(),
  prevFrame: () => B.gotoFrame(B.fi - 1), nextFrame: () => B.gotoFrame(B.fi + 1), addFrame: () => B.addFrame(), dupFrame: () => B.dupFrame(), delFrame: () => B.deleteFrame(),
  zoomIn: () => B.zoomBy(1.25), zoomOut: () => B.zoomBy(0.8), zoom100: () => B.zoomTo(1), fit: () => B.fit(),
  exportPng: () => B.exportPng(), exportPdf: () => B.exportPdf(),
  cut: () => window.api.clipboard('cut'), copy: () => window.api.clipboard('copy'), paste: () => window.api.clipboard('paste'),
  del: () => B.deleteSel(), dup: () => B.dupSel(), selectAll: () => { B.setTool('select'); B.selectAll(); },
  group: () => B.group(), ungroup: () => B.ungroup(), lock: () => B.setLock(true), unlockAll: () => B.unlockAll(),
  front: () => B.order('front'), back: () => B.order('back'), forward: () => B.order('forward'), backward: () => B.order('backward'),
  flipH: () => B.flip('h'), flipV: () => B.flip('v'),
  togglePanel: () => { document.body.classList.toggle('no-frames'); setTimeout(() => window.dispatchEvent(new Event('resize')), 30); },
  editText: () => { const it = B.selItems()[0]; if (it) B.startEdit(it); },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b && act[b.dataset.act]) { e.preventDefault(); act[b.dataset.act](); }
  const t = e.target.closest('[data-tool]');
  if (t) {
    const tool = t.dataset.tool;
    if (tool === 'shape' && B.tool === 'shape') { B.setTool('select'); return; }
    B.setTool(B.tool === tool && tool !== 'select' ? 'select' : tool);
    if (!['select', 'lasso', 'hand'].includes(B.tool)) B.clearSel();
  }
});

// ---------- menus ----------
const sc = (s) => s;
const MENUS = {
  async file(a) {
    let rec = [];
    try { const r = await B.call('board:recent', {}); rec = r.ok ? r.value : []; } catch { rec = []; }
    menu(a, [
      { label: 'Novo quadro branco', sub: 'Ctrl+N', icon: 'newDoc', run: act.newBoard },
      { label: 'Abrir...', sub: 'Ctrl+O', icon: 'open', run: act.open },
      ...(rec.length ? ['-', { head: 'Abrir recente' }, ...rec.slice(0, 8).map((r) => ({ label: r.name, sub: r.path, run: () => B.openPath(r.path) }))] : []),
      '-',
      { label: 'Salvar', sub: 'Ctrl+S', icon: 'save', run: act.save },
      { label: 'Salvar como...', sub: 'Ctrl+Shift+S', run: act.saveAs },
      { label: 'Renomear...', run: rename },
      '-',
      { label: 'Exportar quadro atual como PNG...', icon: 'image', run: act.exportPng },
      { label: 'Exportar todos os quadros como PDF...', icon: 'pdf', run: act.exportPdf },
      '-',
      { label: 'Apresentar', sub: 'F5', icon: 'presentPdf', run: act.present },
      { label: 'Voltar ao início', icon: 'home', run: act.home },
    ]);
  },
  edit(a) {
    const has = B.sel.size > 0;
    menu(a, [
      { label: 'Desfazer', sub: 'Ctrl+Z', icon: 'undo', disabled: !B.hist.canUndo(), run: act.undo },
      { label: 'Refazer', sub: 'Ctrl+Y', icon: 'redo', disabled: !B.hist.canRedo(), run: act.redo },
      '-',
      { label: 'Recortar', sub: 'Ctrl+X', disabled: !has, run: act.cut },
      { label: 'Copiar', sub: 'Ctrl+C', icon: 'copy', disabled: !has, run: act.copy },
      { label: 'Colar', sub: 'Ctrl+V', icon: 'paste', run: act.paste },
      { label: 'Duplicar', sub: 'Ctrl+D', disabled: !has, run: act.dup },
      { label: 'Excluir', sub: 'Del', icon: 'trash', disabled: !has, run: act.del },
      '-',
      { label: 'Selecionar tudo', sub: 'Ctrl+A', run: act.selectAll },
    ]);
  },
  insert(a) {
    menu(a, [
      { label: 'Imagem...', sub: 'I', icon: 'image', run: act.insertImage },
      { label: 'Fórmula (LaTeX)...', icon: 'sigma', run: act.insertFormula },
      { label: 'Páginas de um PDF como fundo...', icon: 'bdPdfPages', run: act.insertPdf },
      '-',
      { label: 'Nota adesiva', sub: 'N', icon: 'bdSticky', run: () => B.setTool('note') },
      { label: 'Caixa de texto', sub: 'T', icon: 'textBox', run: () => B.setTool('text') },
      { label: 'Conector', sub: 'C', icon: 'bdConnector', run: () => B.setTool('connector') },
      '-',
      { head: 'Formas' },
      ...M.SHAPES.map((s) => ({ label: s.nome, icon: s.icon, run: () => { B.shape.kind = s.id; B.emit('shapekind'); B.setTool('shape'); } })),
      '-',
      { label: 'Novo quadro', sub: 'Ctrl+M', icon: 'bdFrameAdd', run: act.addFrame },
      { label: 'Duplicar quadro', icon: 'bdDuplicate', run: act.dupFrame },
      { label: 'Excluir quadro', icon: 'trash', run: act.delFrame },
    ]);
  },
  arrange(a) {
    const has = B.sel.size > 0;
    menu(a, [
      { label: 'Agrupar', sub: 'Ctrl+G', icon: 'bdGroup', disabled: B.selItems().length < 2, run: act.group },
      { label: 'Desagrupar', sub: 'Ctrl+Shift+G', icon: 'bdUngroup', disabled: !B.selItems().some((i) => i.g), run: act.ungroup },
      { label: 'Travar', sub: 'Ctrl+L', icon: 'lock', disabled: !has, run: act.lock },
      { label: 'Destravar todos os itens do quadro', icon: 'bdUnlock', disabled: !B.items().some((i) => i.lock), run: act.unlockAll },
      '-',
      { label: 'Trazer para frente', sub: 'Ctrl+Shift+]', icon: 'bdFront', disabled: !has, run: act.front },
      { label: 'Avançar', sub: 'Ctrl+]', disabled: !has, run: act.forward },
      { label: 'Recuar', sub: 'Ctrl+[', disabled: !has, run: act.backward },
      { label: 'Enviar para trás', sub: 'Ctrl+Shift+[', icon: 'bdBack', disabled: !has, run: act.back },
      '-',
      { label: 'Espelhar na horizontal', icon: 'bdFlip', disabled: !has, run: act.flipH },
      { label: 'Espelhar na vertical', disabled: !has, run: act.flipV },
    ]);
  },
  view(a) {
    menu(a, [
      { label: 'Ajustar ao conteúdo', sub: 'Ctrl+0', icon: 'fitPage', run: act.fit },
      { label: 'Tamanho real (100%)', sub: 'Ctrl+1', icon: 'zoom100', run: act.zoom100 },
      { label: 'Ampliar', sub: 'Ctrl++', icon: 'plus', run: act.zoomIn },
      { label: 'Reduzir', sub: 'Ctrl+-', icon: 'minus', run: act.zoomOut },
      '-',
      { head: 'Fundo' },
      ...M.BGS.map((b) => ({ label: b.nome, checked: B.frame().bg === b.id, run: () => B.setBg(b.id) })),
      { label: 'Aplicar este fundo a todos os quadros', run: () => B.setBg(B.frame().bg, true) },
      '-',
      { head: 'Formato da tela' },
      ...M.FORMATS.map((f) => ({ label: formatLabel(f), checked: (B.frame().fmt?.id || 'free') === f.id, run: () => (f.id === 'custom' ? B.customFormat(false) : B.setFormat(f.id)) })),
      '-',
      { label: 'Painel de quadros', checked: !document.body.classList.contains('no-frames'), run: act.togglePanel },
      '-',
      { label: 'Apresentar', sub: 'F5', icon: 'presentPdf', run: act.present },
    ]);
  },
  zoom(a) {
    menu(a, [
      ...[0.25, 0.5, 0.75, 1, 1.5, 2, 4].map((z) => ({ label: `${z * 100}%`, run: () => B.zoomTo(z) })),
      '-', { label: 'Ajustar ao conteúdo', run: act.fit },
    ]);
  },
  format(a) {
    const cur = B.frame().fmt;
    menu(a, [
      { head: 'Formato da tela' },
      ...M.FORMATS.map((f) => ({ label: formatLabel(f), checked: (cur?.id || 'free') === f.id, run: () => (f.id === 'custom' ? B.customFormat(false) : B.setFormat(f.id)) })),
      '-',
      { label: 'Aplicar este formato a todos os quadros', disabled: !cur, run: () => B.setFormat(cur.id, { w: cur.w, h: cur.h, all: true }) },
    ]);
  },
  mold(a) {
    const f = B.frame(), n = B.selItems().filter((i) => i.t !== 'stroke' && i.t !== 'conn').length;
    menu(a, [
      { head: 'Moldura da tela' },
      ...M.MOLDS.map((m) => ({ label: m.nome, checked: (f.mold || 'none') === m.id, run: () => { if (!B.setMold(m.id)) B.toast('Escolha um formato de tela para usar uma moldura.'); } })),
      ...(f.fmt ? [] : [{ head: 'Escolha um formato de tela para usar' }]),
      '-',
      { head: 'Moldura dos itens selecionados' },
      ...M.MOLDS.map((m) => ({ label: m.nome, run: () => { if (!n) B.toast('Selecione uma imagem, forma, nota ou texto para usar uma moldura.'); else B.setItemMold(m.id); } })),
    ]);
  },
  shapes(a) {
    menu(a, M.SHAPES.map((s) => ({ label: s.nome, icon: s.icon, checked: B.shape.kind === s.id, run: () => { B.shape.kind = s.id; B.emit('shapekind'); B.setTool('shape'); } })));
  },
  bg(a) {
    menu(a, [{ head: 'Fundo do quadro' }, ...M.BGS.map((b) => ({ label: b.nome, checked: B.frame().bg === b.id, run: () => B.setBg(b.id) })), '-', { label: 'Aplicar a todos os quadros', run: () => B.setBg(B.frame().bg, true) }]);
  },
  modes(a) {
    menu(a, [
      { label: 'Tela inicial', icon: 'home', run: () => goMode('start') },
      '-',
      { label: 'Documentos', icon: 'doc', run: () => goMode('word') },
      { label: 'Planilhas', icon: 'sheetApp', run: () => goMode('sheet') },
      { label: 'Apresentações', icon: 'slidesApp', run: () => goMode('slides') },
      { label: 'Editor de PDF', icon: 'pdfApp', run: () => goMode('pdf') },
      { label: 'LaTeX', run: () => goMode('latex') },
    ]);
  },
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-menu]');
  if (b && MENUS[b.dataset.menu]) {
    e.preventDefault();
    const anchor = b.closest('.rail') ? railAnchor(b) : b;
    if (menuOpenFor(anchor)) { closeMenu(); return; } // clicar de novo no botão do menu aberto fecha o menu
    MENUS[b.dataset.menu](anchor);
  }
});
B.on('contextmenu', ({ x, y, item }) => {
  const has = B.sel.size > 0;
  menu(null, [
    ...(item && ['note', 'text'].includes(item.t) ? [{ label: 'Editar texto', run: act.editText }, '-'] : []),
    { label: 'Recortar', disabled: !has, run: act.cut },
    { label: 'Copiar', disabled: !has, run: act.copy },
    { label: 'Colar', run: act.paste },
    { label: 'Duplicar', disabled: !has, run: act.dup },
    { label: 'Excluir', icon: 'trash', disabled: !has, run: act.del },
    '-',
    { label: 'Trazer para frente', disabled: !has, run: act.front },
    { label: 'Enviar para trás', disabled: !has, run: act.back },
    { label: B.selItems().length > 1 ? 'Agrupar' : 'Desagrupar', disabled: !has, run: B.selItems().length > 1 ? act.group : act.ungroup },
    { label: 'Travar', disabled: !has, run: act.lock },
  ], { x, y });
});

// ---------- menu lateral e paleta de comandos (Ctrl+K) ----------
buildRail($('#tabs'), {
  main: [
    { menu: 'edit', icon: 'shText', label: 'Editar', title: 'Editar: desfazer, copiar, colar, excluir' },
    { menu: 'insert', icon: 'shInsert', label: 'Inserir', title: 'Inserir: imagem, fórmula, PDF, formas e quadros' },
    { menu: 'arrange', icon: 'bdFront', label: 'Organizar', title: 'Organizar: agrupar, travar, ordem e espelhar' },
    { menu: 'view', icon: 'shView', label: 'Exibir', title: 'Exibir: zoom, fundo e painel de quadros' },
  ],
  bottom: [
    { menu: 'file', icon: 'shFile', label: 'Arquivo', title: 'Arquivo: novo, abrir, salvar, exportar' },
    { act: 'togglePanel', icon: 'bdFrameAdd', label: 'Quadros', title: 'Mostrar ou ocultar o painel de quadros' },
    { menu: 'modes', icon: 'bdModes', label: 'Modos', title: 'Trocar para outro modo do Editor' },
  ],
  onHome: () => act.home(),
});
initLiteShell({
  id: 'board',
  library: {
    kind: 'quadro', getPath: () => B.path || null, getTitle: () => (B.doc && B.doc.name) || '',
    insertRef: (_items, texts) => { B.insertText(texts.join('\n\n')); },
    leave: async (mode, payload) => { if (!(await B.confirmDiscard())) return; window.api.setDirty(false); window.api.switchMode(mode, payload || {}); },
  },
  collect: () => [
    ...collectButtons($('#quickbar'), 'Desenhar', { sel: 'button[data-tool], button[data-act=insertImage], button[data-menu=bg], button[data-menu=format], button[data-menu=mold]' }),
    ...collectButtons($('#quickbar'), 'Exibir', { sel: 'button[data-act], button[data-menu=zoom]', skip: (b) => b.dataset.act === 'insertImage' }),
    ...collectButtons($('#titlebar'), 'Geral', { sel: '.tb-actions button' }),
    { id: 'file|new', label: 'Novo quadro branco', kbd: 'Ctrl+N', section: 'Arquivo', icon: 'newDoc', run: act.newBoard },
    { id: 'file|open', label: 'Abrir quadro', kbd: 'Ctrl+O', section: 'Arquivo', icon: 'open', run: act.open },
    { id: 'file|saveAs', label: 'Salvar como', kbd: 'Ctrl+Shift+S', section: 'Arquivo', icon: 'save', run: act.saveAs },
    { id: 'file|rename', label: 'Renomear quadro', section: 'Arquivo', run: rename },
    { id: 'file|png', label: 'Exportar quadro atual como PNG', section: 'Arquivo', icon: 'image', run: act.exportPng },
    { id: 'file|pdf', label: 'Exportar todos os quadros como PDF', section: 'Arquivo', icon: 'pdf', run: act.exportPdf },
    { id: 'file|home', label: 'Voltar ao início', section: 'Arquivo', icon: 'home', run: act.home },
    ...[['cut', 'Recortar', 'Ctrl+X'], ['copy', 'Copiar', 'Ctrl+C'], ['paste', 'Colar', 'Ctrl+V'], ['dup', 'Duplicar', 'Ctrl+D'], ['del', 'Excluir seleção', 'Del'], ['selectAll', 'Selecionar tudo', 'Ctrl+A']].map(([k, l, kbd]) => ({ id: `edit|${k}`, label: l, kbd, section: 'Editar', run: act[k] })),
    { id: 'ins|formula', label: 'Inserir fórmula (LaTeX)', section: 'Inserir', icon: 'sigma', run: act.insertFormula },
    { id: 'ins|pdf', label: 'Inserir páginas de um PDF como fundo', section: 'Inserir', icon: 'bdPdfPages', run: act.insertPdf },
    ...M.SHAPES.map((s) => ({ id: `ins|shape-${s.id}`, label: `Forma: ${s.nome}`, section: 'Inserir', icon: s.icon, run: () => { B.shape.kind = s.id; B.emit('shapekind'); B.setTool('shape'); } })),
    { id: 'frame|add', label: 'Novo quadro', kbd: 'Ctrl+M', section: 'Quadros', icon: 'bdFrameAdd', run: act.addFrame },
    { id: 'frame|dup', label: 'Duplicar quadro', section: 'Quadros', icon: 'bdDuplicate', run: act.dupFrame },
    { id: 'frame|del', label: 'Excluir quadro', section: 'Quadros', icon: 'trash', run: act.delFrame },
    { id: 'frame|panel', label: 'Mostrar ou ocultar o painel de quadros', section: 'Quadros', run: act.togglePanel },
    { id: 'arr|group', label: 'Agrupar', kbd: 'Ctrl+G', section: 'Organizar', icon: 'bdGroup', run: act.group },
    { id: 'arr|ungroup', label: 'Desagrupar', kbd: 'Ctrl+Shift+G', section: 'Organizar', icon: 'bdUngroup', run: act.ungroup },
    { id: 'arr|lock', label: 'Travar', kbd: 'Ctrl+L', section: 'Organizar', icon: 'lock', run: act.lock },
    { id: 'arr|unlock', label: 'Destravar todos os itens', section: 'Organizar', icon: 'bdUnlock', run: act.unlockAll },
    { id: 'arr|front', label: 'Trazer para frente', section: 'Organizar', icon: 'bdFront', run: act.front },
    { id: 'arr|forward', label: 'Avançar', kbd: 'Ctrl+]', section: 'Organizar', run: act.forward },
    { id: 'arr|backward', label: 'Recuar', kbd: 'Ctrl+[', section: 'Organizar', run: act.backward },
    { id: 'arr|back', label: 'Enviar para trás', section: 'Organizar', icon: 'bdBack', run: act.back },
    { id: 'arr|flipH', label: 'Espelhar na horizontal', section: 'Organizar', icon: 'bdFlip', run: act.flipH },
    { id: 'arr|flipV', label: 'Espelhar na vertical', section: 'Organizar', run: act.flipV },
    ...M.FORMATS.map((f) => ({ id: `view|fmt-${f.id}`, label: `Formato da tela: ${formatLabel(f)}`, section: 'Exibir', icon: 'bdFormat', run: () => (f.id === 'custom' ? B.customFormat(false) : B.setFormat(f.id)) })),
    ...M.MOLDS.map((m) => ({ id: `view|mold-${m.id}`, label: `Moldura: ${m.nome}`, section: 'Exibir', icon: 'bdMold', run: () => { if (B.selItems().some((i) => i.t !== 'stroke' && i.t !== 'conn')) B.setItemMold(m.id); else if (!B.setMold(m.id)) B.toast('Escolha um formato de tela para usar uma moldura.'); } })),
    ...M.BGS.map((b) => ({ id: `view|bg-${b.id}`, label: `Fundo: ${b.nome}`, section: 'Exibir', icon: 'bdBg', run: () => B.setBg(b.id) })),
    { id: 'view|bgAll', label: 'Aplicar este fundo a todos os quadros', section: 'Exibir', icon: 'bdBg', run: () => B.setBg(B.frame().bg, true) },
    { id: 'view|zoom100', label: 'Tamanho real (100%)', kbd: 'Ctrl+1', section: 'Exibir', icon: 'zoom100', run: act.zoom100 },
    { id: 'view|presentHere', label: 'Apresentar a partir do quadro atual', section: 'Exibir', icon: 'presentPdf', run: act.presentHere },
    { id: 'app|palette', label: 'Paleta de cores do aplicativo', section: 'Geral', icon: 'palette', run: act.palette },
    ...[['start', 'Tela inicial'], ['word', 'Documentos'], ['sheet', 'Planilhas'], ['slides', 'Apresentações'], ['pdf', 'Editor de PDF'], ['latex', 'LaTeX']].map(([m, l]) => ({ id: `mode|${m}`, label: `Ir para ${l}`, section: 'Modos', icon: 'bdModes', run: () => goMode(m) })),
  ],
});

// ---------- teclado ----------
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
const TOOL_KEYS = { v: 'select', q: 'lasso', h: 'hand', p: 'pen', m: 'marker', r: 'hl', g: 'gouache', o: 'oil', k: 'pencil', b: 'fill', e: 'eraser', l: 'laser', n: 'note', t: 'text', s: 'shape', c: 'connector' };
document.addEventListener('keydown', (e) => {
  if (presenter.active) { if (presenter.key(e)) e.preventDefault(); return; }
  if (e.key === ' ' && !typing(e) && !dialogOpen()) { B.setSpace(true); e.preventDefault(); return; }
  if (typing(e) || dialogOpen()) return;
  const k = e.key, lk = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  const done = () => e.preventDefault();
  if (ctrl) {
    if (lk === 'z') { e.shiftKey ? B.redo() : B.undo(); return done(); }
    if (lk === 'y') { B.redo(); return done(); }
    if (lk === 's') { act[e.shiftKey ? 'saveAs' : 'save'](); return done(); }
    if (lk === 'o') { act.open(); return done(); }
    if (lk === 'n') { act.newBoard(); return done(); }
    if (lk === 'm') { act.addFrame(); return done(); }
    if (lk === 'a') { act.selectAll(); return done(); }
    if (lk === 'd') { act.dup(); return done(); }
    if (lk === 'g') { e.shiftKey ? act.ungroup() : act.group(); return done(); }
    if (lk === 'l') { act.lock(); return done(); }
    if (k === ']' || k === '}') { e.shiftKey ? act.front() : act.forward(); return done(); }
    if (k === '[' || k === '{') { e.shiftKey ? act.back() : act.backward(); return done(); }
    if (k === '0') { act.fit(); return done(); }
    if (k === '1') { act.zoom100(); return done(); }
    if (k === '+' || k === '=') { act.zoomIn(); return done(); }
    if (k === '-') { act.zoomOut(); return done(); }
    return;
  }
  if (k === 'F5') { act.present(); return done(); }
  if (k === 'Enter' && B.tool === 'fill') { B.fillHere(); return done(); }
  if (k === 'Escape') { if (B.tool !== 'select') B.setTool('select'); else B.clearSel(); return done(); }
  if (k === 'Delete' || k === 'Backspace') { act.del(); return done(); }
  if (k === 'PageDown') { act.nextFrame(); return done(); }
  if (k === 'PageUp') { act.prevFrame(); return done(); }
  if (k.startsWith('Arrow')) {
    const st = e.shiftKey ? 10 : 1, dx = { ArrowLeft: -1, ArrowRight: 1 }[k] || 0, dy = { ArrowUp: -1, ArrowDown: 1 }[k] || 0;
    if (B.sel.size) B.moveSel(dx * st, dy * st); else B.panBy(dx * 60, dy * 60);
    return done();
  }
  if (lk === 'i' && !e.altKey) { act.insertImage(); return done(); }
  if (TOOL_KEYS[lk] && !e.altKey) {
    B.setTool(TOOL_KEYS[lk]);
    if (!['select', 'lasso', 'hand'].includes(B.tool)) B.clearSel();
    return done();
  }
});
document.addEventListener('keyup', (e) => { if (e.key === ' ') B.setSpace(false); });
window.addEventListener('blur', () => B.setSpace(false));

// ---------- janela / arquivo ----------
window.api.onSaveThenClose(async () => { if (await B.save(false)) window.api.closeNow(); });
window.api.getLaunch().then((l) => {
  if (!l) return;
  if (l.open) B.openPath(l.open);
  else if (l.action === 'open') B.openDialog();
}).catch(() => {});

// ---------- inicialização ----------
B.resetHistory();
syncTools(); syncTitle(); syncHistory(); syncFrames(); syncView(); syncSel();
B.renderProps?.();
window.__board = { B, M, presenter, act };
