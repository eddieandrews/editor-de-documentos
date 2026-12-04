import './theme.js';
// Ponto de entrada da janela: monta o editor e liga atalhos, menu de contexto e eventos do sistema.
import { NodeSelection } from '@tiptap/pm/state';
import { hydrateIcons } from './icons.js';
import { app, $, createEditor, applyPage, updateTitle, markDirty, restoreDraft, newDoc, openDoc, saveDoc, exitHF, loadDocument, flash as flashMsg } from './app.js';
import { initRibbon, actions, applyStyle, selectTab, stopPainter, painterActive, imageToDataUrl, updateImage } from './ribbon.js';
import { initPanels, loadFonts, openBackstage, closeBackstage, drawRuler, setZoom, fitWidth } from './panels.js';
import * as D from './dialogs.js';
import { selectedFormulaPos } from './docExtras.js';
import { menu, closeMenu, dialogOpen, alertBox } from './menu.js';
import { initClaudeWord } from './claude/word.js';
import { initClaudeRibbon } from './claude/ribbon.js';
import { presentMenu, enablePdfDrop } from './presentMenu.js';
import { initCloud, cloudCall } from './cloud.js';
import { initShell } from './shell/shell.js';
import { initCitations, initWordLookup, panelConfig } from './citations.js';

hydrateIcons();
const editor = createEditor();
// shell visual (menu lateral, cabeçalho, barra de ferramentas, gaveta Arquivo, Ctrl+K): ver src/shell/shell.js
initShell({
  id: 'word', defaultTab: 'text',
  onFile: (pane) => openBackstage(pane || 'home'),
  onSearchText: (q) => { actions.find(); $('npSearch').value = q; $('npSearch').dispatchEvent(new Event('input')); },
  library: panelConfig(),
});
initCitations();
initWordLookup();
initRibbon();
initPanels();
applyPage();
updateTitle();
loadFonts();
setZoom(1);
if (document.body.classList.contains('m-phone')) setTimeout(fitWidth, 150); // celular: a página cabe na largura da tela
editor.commands.focus('start');

// ---------- Claude ----------
const claude = initClaudeWord({ app, mount: $('main') });
window.__claude = claude;
initClaudeRibbon(claude);
claude.onToggle((open) => document.querySelectorAll('[data-act="claudeToggle"]').forEach((b) => b.classList.toggle('on', open)));
const LANGS = ['inglês', 'espanhol', 'francês', 'alemão', 'italiano', 'português do Brasil'];
const scope = () => (ed().state.selection.empty ? 'o documento inteiro' : 'o trecho selecionado');
const target = () => (ed().state.selection.empty ? 'Edite o documento.' : 'Substitua a seleção.');
// ---------- Apresentação ----------
let docVersion = 0;
editor.on('update', () => { docVersion++; }); // só mudanças no texto (cursor não conta)
const docKey = () => `${app.name}:${docVersion}:${JSON.stringify(app.page)}`;
const curPage = () => parseInt(($('sbPage').textContent.match(/\d+/) || [1])[0], 10);
const present = async (opts) => {
  const r = await window.api.presentOpen(opts);
  if (r && !r.ok) alertBox('Apresentação', r.error);
};
Object.assign(actions, {
  presentStart: () => present({ source: 'word', title: app.name, page: 1, key: docKey() }),
  presentHere: () => present({ source: 'word', title: app.name, page: curPage(), key: docKey() }),
  presentPdf: () => present({ source: 'file' }),
  presentMenu: () => presentMenu(document.querySelector('.tb-present-dd'), { start: actions.presentStart, here: actions.presentHere }),
});
enablePdfDrop();

// ---------- nuvem (Google Drive para computador) ----------
const cloud = initCloud({
  getPath: () => app.path,
  isDirty: () => app.dirty,
  reload: async () => { const r = await window.api.openPath(app.path); loadDocument(r.doc, r.page, r.name, r.path); },
  saveMine: () => saveDoc(false),
  saveAsIn: (dir) => saveDoc(true, false, dir),
  makePdf: (target) => cloudCall('cloud:pdf', { target }),
  flash: (m) => flashMsg(m),
});
app.on('saved', () => cloud.afterSave(app.path));
app.on('loaded', () => cloud.setPath(app.path));
window.__cloud = cloud;
Object.assign(actions, {
  claudeToggle: () => claude.toggle(),
  claudeOpen: () => claude.open(),
  claudeNew: () => { claude.open(); claude.reset(); },
  claudeSettings: () => claude.settings(),
  claudeModel: () => { claude.open(); claude.el.querySelector('.cl-model').click(); },
  claudeImprove: () => claude.ask(`Melhore a escrita d${scope().slice(1)}: mais claro, fluido e correto, mantendo o sentido e o tom. ${target()}`),
  claudeReview: () => claude.ask('Revise o documento inteiro: corrija erros de ortografia, gramática e concordância direto no texto, sem mudar o estilo. No fim, liste as correções feitas.'),
  claudeSummary: () => claude.ask(`Resuma ${scope()} em tópicos curtos (só responda, não edite o documento).`),
  claudeContinue: () => claude.ask('Continue escrevendo a partir do ponto onde está o cursor, no mesmo tom e estilo, com um ou dois parágrafos. Insira o texto no documento.'),
  claudeTranslate: () => menu(document.querySelector('[data-panel="claude"] [data-act="claudeTranslate"]'), LANGS.map((l) => ({ label: `Para ${l}`, run: () => claude.ask(`Traduza ${scope()} para ${l}, mantendo a formatação. ${target()}`) }))),
});

// ---------- atalhos (padrão do Word em português) ----------
const ed = () => app.editor;
const chain = () => ed().chain().focus();
const SHORTCUTS = {
  n: actions.bold, i: actions.italic, s: actions.underline,
  b: () => saveDoc(false), o: newDoc, a: () => openDoc(), p: () => openBackstage('print'),
  t: actions.selectAll, l: actions.find, f: actions.find, u: () => D.replaceDialog('replace'), h: () => D.replaceDialog('replace'),
  e: actions.alignCenter, j: actions.justify, g: actions.alignRight, q: actions.alignLeft,
  d: () => D.fontDialog(), r: actions.redo, y: actions.redo, z: actions.undo,
  1: () => chain().setParagraphAttrs({ lineHeight: '1' }).run(),
  2: () => chain().setParagraphAttrs({ lineHeight: '2' }).run(),
  5: () => chain().setParagraphAttrs({ lineHeight: '1.5' }).run(),
  '=': actions.sub, ']': () => stepSize(1), '[': () => stepSize(-1), ' ': () => chain().unsetAllMarks().run(),
};
const SHIFT_SHORTCUTS = {
  '>': actions.grow, '<': actions.shrink, '+': actions.sup, '*': actions.marks, '8': actions.marks,
  b: () => saveDoc(true), k: () => D.linkDialog(), l: actions.bullets, n: () => applyStyle('normal'), e: () => claude.toggle(),
};
function stepSize(d) {
  const cur = parseFloat(ed().getAttributes('textStyle').fontSize) || parseFloat($('sizeInput').value.replace(',', '.')) || 11;
  chain().setFontSize(`${Math.max(1, cur + d)}pt`).run();
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'F12') { e.preventDefault(); saveDoc(true); return; }
  if (e.key === 'F5') { e.preventDefault(); (e.shiftKey ? actions.presentHere : actions.presentStart)(); return; }
  if (e.key === 'Escape') {
    if (dialogOpen() || document.querySelector('#layer .menu, .cmdk:not([hidden]), .lbp-modal-ov')) return; // diálogo/paleta por cima: o Esc é dele (fecha só a camada de cima)
    if (painterActive()) { stopPainter(); return; }
    if (!$('backstage').hidden) { closeBackstage(); return; }
    if (app.hfEdit) { exitHF(); return; }
    closeMenu();
    return;
  }
  if (dialogOpen()) return;
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return; // Ctrl+Alt = AltGr no teclado ABNT
  const inField = e.target.closest?.('input, textarea, select') && !e.target.closest('.ProseMirror');
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.key === 'Enter') { if (!inField) { e.preventDefault(); e.stopPropagation(); chain().setPageBreak().run(); } return; }
  const map = e.shiftKey ? SHIFT_SHORTCUTS : SHORTCUTS;
  let fn = map[key] || map[e.key];
  if (!fn && e.shiftKey && (e.code === 'Period' || e.code === 'IntlBackslash')) fn = e.code === 'Period' ? actions.grow : actions.shrink;
  if (!fn && e.shiftKey && e.code === 'Comma') fn = actions.shrink;
  if (!fn) return;
  // nos campos de texto da faixa, deixa Ctrl+Z/C/V/T funcionarem normalmente
  if (inField && 'zyxcvt'.includes(key)) return;
  e.preventDefault();
  e.stopPropagation();
  fn();
}, true);

// ---------- menu de contexto (com sugestões de ortografia) ----------
window.api.onContextMenu((p) => {
  if (dialogOpen() || !$('backstage').hidden) return;
  const inEditor = document.elementFromPoint(p.x, p.y)?.closest('.ProseMirror');
  const items = [];
  if (p.misspelledWord) {
    if (p.suggestions.length) for (const s of p.suggestions.slice(0, 6)) items.push({ label: s, style: 'font-weight:600', run: () => window.api.replaceMisspelling(s) });
    else items.push({ label: '(Sem Sugestões de Ortografia)', disabled: true });
    items.push({ label: 'Adicionar ao Dicionário', run: () => window.api.addToDictionary(p.misspelledWord) }, '-');
  }
  items.push(
    { label: 'Recortar', icon: 'cut', disabled: !p.hasSelection, run: actions.cut },
    { label: 'Copiar', icon: 'copy', disabled: !p.hasSelection, run: actions.copy },
    { label: 'Colar', icon: 'paste', run: actions.paste },
    { label: 'Colar Somente Texto', icon: 'paste', run: actions.pastePlain },
  );
  if (inEditor) {
    const e = ed();
    const sel = e.state.selection;
    if (!sel.empty) {
      items.push('-',
        { label: 'Claude: Melhorar escrita', icon: 'claude', run: actions.claudeImprove },
        { label: 'Claude: Corrigir gramática', icon: 'claude', run: () => claude.ask('Corrija ortografia, gramática e pontuação do trecho selecionado, sem mudar o estilo. Substitua a seleção.') },
        { label: 'Claude: Explicar', icon: 'claude', run: () => claude.ask('Explique o trecho selecionado de forma simples (só responda, não edite).') },
        { label: 'Perguntar ao Claude sobre a seleção...', icon: 'claude', run: () => claude.prefill('Sobre o trecho selecionado: ') });
    } else items.push('-', { label: 'Perguntar ao Claude...', icon: 'claude', run: () => claude.open() });
    if (selectedFormulaPos(e) != null) items.push('-', { label: 'Editar Fórmula...', icon: 'formula', run: actions.formulaEdit });
    items.push('-', { label: 'Fonte...', run: D.fontDialog }, { label: 'Parágrafo...', run: D.paragraphDialog });
    if (e.isActive('link')) {
      const href = e.getAttributes('link').href;
      items.push('-', { label: 'Editar Hiperlink...', icon: 'link', run: D.linkDialog }, { label: 'Abrir Hiperlink', run: () => window.api.openExternal(href) }, { label: 'Remover Hiperlink', run: () => chain().extendMarkRange('link').unsetLink().run() });
    } else items.push('-', { label: 'Link', icon: 'link', run: D.linkDialog });
    if (e.isActive('table')) {
      items.push('-',
        { label: 'Inserir Linha Acima', icon: 'rowAbove', run: actions.rowAbove },
        { label: 'Inserir Linha Abaixo', icon: 'rowBelow', run: actions.rowBelow },
        { label: 'Inserir Coluna à Esquerda', icon: 'colLeft', run: actions.colLeft },
        { label: 'Inserir Coluna à Direita', icon: 'colRight', run: actions.colRight },
        { label: 'Excluir Linha', run: () => chain().deleteRow().run() },
        { label: 'Excluir Coluna', run: () => chain().deleteColumn().run() },
        { label: 'Excluir Tabela', icon: 'deleteTable', run: () => chain().deleteTable().run() });
    }
    if (sel instanceof NodeSelection && sel.node.type.name === 'image') {
      items.push('-', { label: 'Texto Alternativo...', run: D.altTextDialog }, { label: 'Redefinir Tamanho', run: () => updateImage({ width: null }) });
    }
  }
  menu(null, items, { x: p.x, y: p.y });
});

// ---------- eventos do processo principal ----------
// aberto pela tela inicial ou por "Abrir com": abre o arquivo pedido (ou recupera o rascunho)
window.api.getLaunch().then((l) => {
  if (!l) return;
  if (l.recover) restoreDraft();
  else if (l.open) openDoc(l.open);
  else if (l.action === 'open') openDoc();
});
window.api.onSaveThenClose(async () => {
  if (await saveDoc(false)) window.api.closeNow();
});

// ---------- arrastar e soltar (.docx abre; imagens são inseridas) ----------
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  const docx = files.find((f) => /\.docx$/i.test(f.name));
  if (docx) return openDoc(window.api.pathForFile(docx));
  const pos = ed().view.posAtCoords({ left: e.clientX, top: e.clientY });
  for (const f of files.filter((x) => x.type.startsWith('image/'))) {
    const src = await imageToDataUrl(f);
    if (src) ed().chain().focus(pos ? pos.pos : undefined).setImage({ src, alt: f.name.replace(/\.[^.]+$/, '') }).run();
  }
}, true);

// imagens coladas de fora (ex.: captura de tela) também passam pela conversão
ed().view.dom.addEventListener('paste', async (e) => {
  const imgs = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (!imgs.length || e.clipboardData.getData('text/html')) return;
  e.preventDefault();
  e.stopPropagation();
  for (const f of imgs) {
    const src = await imageToDataUrl(f);
    if (src) chain().setImage({ src }).run();
  }
}, true);

// ---------- Salvamento Automático (barra de título) ----------
function setAutosave(on) {
  app.autosave = on;
  updateTitle();
  $('autosave').setAttribute('aria-checked', String(on));
  $('autosave').title = on ? 'Salvamento Automático: ligado' : 'Salvamento Automático: desligado';
}
$('autosave').addEventListener('click', async () => {
  if (app.autosave) { setAutosave(false); return; }
  // como no Word: para salvar sozinho o documento precisa ter um arquivo
  if (!app.path && !(await saveDoc(true))) return;
  setAutosave(true);
  if (app.dirty) saveDoc(false, true);
});
setAutosave(false);

// ---------- nome do documento no cabeçalho (editável enquanto não há arquivo) ----------
{
  const dt = $('doctitle');
  const commit = () => {
    const v = dt.textContent.replace(/[\\/:*?"<>|]/g, '').trim();
    if (v && v !== app.name && !app.path) { app.name = v; markDirty(); }
    updateTitle();
  };
  dt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); dt.blur(); ed().view.focus(); }
    else if (e.key === 'Escape') { e.stopPropagation(); dt.textContent = app.name; dt.blur(); ed().view.focus(); }
  });
  dt.addEventListener('blur', commit);
  dt.addEventListener('focus', () => { const r = document.createRange(); r.selectNodeContents(dt); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); });
}

selectTab('text');
