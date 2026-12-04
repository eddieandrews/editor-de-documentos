import '../theme.js';
// Ponto de entrada do modo LaTeX.
import { hydrateIcons } from '../icons.js';
import { menu, dialogOpen, closeMenu, menuIsOpen } from '../menu.js';
import { S, $, call, flash, projectFiles } from './state.js';
import { createCodeEditor } from './editor.js';
import { createPdfView } from './pdfview.js';
import { openProject, openFile, onEdit, flushSave, compile, initProjectUI, renderOutline, setSettings, refreshTree, showPane, toggleLogs } from './project.js';
import { initClaudeLatex } from '../claude/latex.js';
import { initClaudeRibbon } from '../claude/ribbon.js';
import { initLatexCloud } from './cloud.js';
import { presentMenu, enablePdfDrop } from '../presentMenu.js';
import { initShell, openPalette } from '../shell/shell.js';
import { initLatexLibrary, initLatexLookup, allCites, panelConfig as libraryPanelConfig, setHooks as setLibraryHooks } from './library.js';
import { initUI, actions, selectTab, openBackstage, closeBackstage, newProjectDialog, ghImportDialog, importZip, openFolder, syncFromPdf, refreshGit } from './ui.js';

hydrateIcons();
// shell visual compartilhado (menu lateral, cabeçalho, barra de ferramentas, gaveta Arquivo, Ctrl+K): src/shell/shell.js
initShell({
  id: 'latex', defaultTab: 'home', library: libraryPanelConfig(),
  onFile: (pane) => openBackstage(pane || 'home'),
  onSearchText: (q) => actions.projectSearch(q),
  extraCommands: () => [
    { id: 'x|modo-codigo', label: 'Editor: modo Código', section: 'Ver', icon: 'doc', run: () => document.querySelector('#viewMode [data-mode="code"]').click() },
    { id: 'x|modo-visual', label: 'Editor: modo Visual', section: 'Ver', icon: 'shView', run: () => document.querySelector('#viewMode [data-mode="visual"]').click() },
    { id: 'x|arquivos', label: 'Mostrar ou ocultar Arquivos e Estrutura (Ctrl+B)', section: 'Ver', icon: 'navPane', run: () => actions.toggleSidebar() },
    ...(S.tabs || []).map((t) => ({ id: `x|aba|${t.file}`, label: `Abrir ${t.file}`, section: 'Arquivos', icon: 'doc', run: () => openFile(t.file) })),
    ...projectFiles().filter((f) => !(S.tabs || []).some((t) => t.file === f)).map((f) => ({ id: `x|arq|${f}`, label: `Abrir ${f}`, section: 'Arquivos', icon: 'doc', run: () => openFile(f) })),
  ],
});

// atalhos do editor (padrão do Overleaf)
const run = (fn) => () => { fn(); return true; };
const keys = [
  { key: 'Mod-s', run: run(actions.compile) },
  { key: 'Mod-Enter', run: run(actions.compile) },
  { key: 'Mod-b', run: run(actions.bold) },
  { key: 'Mod-i', run: run(actions.italic) },
  { key: 'Mod-/', run: run(actions.comment) },
  { key: 'Mod-g', run: run(actions.gotoLine) },
  { key: 'Mod-Shift-f', run: run(actions.projectSearch) },
  { key: 'Mod-Shift-j', run: run(actions.syncToPdf) },
  { key: 'Mod-Shift-e', run: run(() => actions.claudeToggle()) },
];

S.editor = createCodeEditor($('cm'), {
  keys,
  onChange: (file, text) => onEdit(file, text),
  onCursor: (state) => {
    const pos = state.selection.main.head;
    const line = state.doc.lineAt(pos);
    $('sbPos').textContent = `Linha ${line.number}, Coluna ${pos - line.from + 1}`;
  },
  getProject: () => ({ labels: S.symbols.labels, cites: allCites(), files: projectFiles() }),
});
S.editor.view.contentDOM.setAttribute('data-focus-home', ''); // para onde o foco volta quando quem abriu um diálogo some
window.__latex = S;
window.__latexOpen = (root) => openProject(root);
window.__latexActions = () => actions;

S.pdf = createPdfView($('pdfView'), $('pdfPages'), {
  onDblClick: (page, x, y) => syncFromPdf(page, x, y),
  onPage: (cur, total) => { $('pdfPageInfo').textContent = total ? `Página ${cur} de ${total}` : ''; },
  onScale: (scale, mode) => {
    const pct = `${Math.round(scale * 100)}%`;
    $('pdfZoomLabel').textContent = mode === 'width' ? 'Largura' : mode === 'page' ? 'Página' : pct;
    $('zoomPct').textContent = pct;
    $('zoom').value = Math.round(scale * 100);
  },
});

initProjectUI();
initUI();
initLatexLibrary({ setSettings });
initLatexLookup();
setLibraryHooks({ refreshTree });

// ---------- Claude ----------
const { panel: claude } = initClaudeLatex({ mount: $('main') });
window.__claude = claude;
initClaudeRibbon(claude);
claude.onToggle((open) => document.querySelectorAll('[data-act="claudeToggle"]').forEach((b) => b.classList.toggle('on', open)));
const LANGS = ['inglês', 'espanhol', 'francês', 'português do Brasil'];
const hasSel = () => { const s = S.editor.view.state.selection.main; return s.from !== s.to; };
const FIX = 'Compile o projeto, encontre a causa dos erros, corrija nos arquivos e compile de novo até não haver erros. Explique em poucas palavras o que estava errado.';
// ---------- Apresentação ----------
async function presentLatex(fromHere) {
  if (!S.root) { flash('Abra um projeto para apresentar.'); return; }
  // apresenta na hora o PDF que já está no visualizador; só compila se nunca houve PDF
  if (!S.shownPdf) { await compile(); while (S.compiling) await new Promise((r) => setTimeout(r, 150)); }
  const sp = S.shownPdf;
  if (!sp) { flash('Não há PDF: corrija os erros de compilação primeiro.'); return; }
  if (document.body.classList.contains('pdf-stale')) flash('Apresentando a última versão compilada.', 2500);
  const cur = parseInt((($('pdfPageInfo').textContent || '').match(/\d+/) || [1])[0], 10);
  // o caminho do PDF em disco evita copiar os bytes pelo IPC
  const r = await window.api.presentOpen({ source: 'path', data: sp.path, temp: true, title: S.name, page: fromHere ? cur : 1 });
  if (r && !r.ok) flash(r.error);
}
Object.assign(actions, {
  presentStart: () => presentLatex(false),
  presentHere: () => presentLatex(true),
  presentPdf: () => window.api.presentOpen({ source: 'file' }),
  presentMenu: () => presentMenu(document.querySelector('.tb-present-dd'), { start: actions.presentStart, here: actions.presentHere, label: 'PDF do projeto' }),
});
// PDF solto no visualizador apresenta; na árvore de arquivos continua sendo enviado ao projeto
enablePdfDrop($('pdfPane'));
initLatexCloud();
Object.assign(actions, {
  claudeToggle: () => claude.toggle(),
  claudeOpen: () => claude.open(),
  claudeNew: () => { claude.open(); claude.reset(); },
  claudeSettings: () => claude.settings(),
  claudeModel: () => { claude.open(); claude.el.querySelector('.cl-model').click(); },
  claudeFix: () => claude.ask(FIX),
  claudeExplain: () => (hasSel() ? claude.ask('Explique o que o trecho LaTeX selecionado faz (só responda, não edite).') : claude.prefill('Explique: ')),
  claudeGenerate: () => claude.prefill('Insira no arquivo aberto, na posição do cursor, o seguinte (com legenda e label): '),
  claudeReview: () => claude.ask(hasSel() ? 'Melhore a redação do texto selecionado (clareza, gramática), sem alterar comandos LaTeX. Edite o arquivo.' : 'Revise o texto do documento principal: corrija ortografia e gramática direto nos arquivos, sem mudar o LaTeX. No fim, liste as correções.'),
  claudeTranslate: () => menu(document.querySelector('[data-panel="claude"] [data-act="claudeTranslate"]'), LANGS.map((l) => ({ label: `Para ${l}`, run: () => claude.ask(`Traduza ${hasSel() ? 'o texto selecionado' : 'o texto do arquivo aberto'} para ${l}, sem alterar os comandos LaTeX. Edite o arquivo.`) }))),
});

// teclas fora do editor (Ctrl+S não deve abrir "salvar página")
window.addEventListener('keydown', (e) => {
  if (dialogOpen()) return;
  if (e.key === 'F5') { e.preventDefault(); (e.shiftKey ? actions.presentHere : actions.presentStart)(); return; }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); openPalette(); return; }
  if (e.key === 'Escape') {
    // um Esc fecha só a camada de cima: menu aberto -> só o menu (menu.js trata); gaveta Arquivo; depois painéis sobre o editor
    if (menuIsOpen()) return;
    if (!$('backstage').hidden) { closeBackstage(); return; }
    if (document.querySelector('.cmdk:not([hidden]), .lbp-modal, .lkp')) return; // paleta, janelas da Biblioteca e balão de seleção têm o seu próprio Esc
    const inEditor = !!document.activeElement?.closest?.('#cm');
    if (inEditor && document.querySelector('.cm-tooltip-autocomplete, .cm-panel.cm-search')) return; // o CodeMirror fecha o próprio painel
    for (const id of ['searchView', 'historyView']) if (!$(id).hidden) { e.preventDefault(); showPane('cm'); S.editor.view.focus(); return; }
    const lp = document.querySelector('.lbp-panel:not([hidden])'); // painel da Biblioteca: Esc o fecha quando o foco não está dentro dela
    if (lp && !lp.contains(document.activeElement)) { e.preventDefault(); lp.querySelector('.lb-close')?.click(); S.editor.view.focus(); return; }
    if (!$('logView').hidden) { e.preventDefault(); toggleLogs(false); S.editor.view.focus(); return; }
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 's' || e.key === 'Enter') { e.preventDefault(); actions.compile(); }
  else if (k === 'f' && e.shiftKey) { e.preventDefault(); actions.projectSearch(); }
  else if (k === 'p') { e.preventDefault(); actions.openPdf(); }
  else if (k === 'b' && !e.shiftKey) { e.preventDefault(); actions.toggleSidebar(); }
  else if (k === 'e' && e.shiftKey) { e.preventDefault(); actions.claudeToggle(); }
}, true);

// menu de contexto: sugestões de ortografia + área de transferência
window.api.onContextMenu((p) => {
  if (Date.now() - (window.__ctxHandled || 0) < 300 || dialogOpen()) return;
  const items = [];
  if (p.misspelledWord) {
    for (const s of p.suggestions.slice(0, 6)) items.push({ label: s, style: 'font-weight:600', run: () => window.api.replaceMisspelling(s) });
    if (!p.suggestions.length) items.push({ label: '(Sem sugestões)', disabled: true });
    items.push({ label: 'Adicionar ao Dicionário', run: () => window.api.addToDictionary(p.misspelledWord) }, '-');
  }
  items.push({ label: 'Recortar', icon: 'cut', disabled: !p.hasSelection, run: actions.cut }, { label: 'Copiar', icon: 'copy', disabled: !p.hasSelection, run: actions.copy }, { label: 'Colar', icon: 'paste', run: actions.paste });
  if (document.elementFromPoint(p.x, p.y)?.closest('#cm')) {
    items.push('-', { label: 'Comentar / Descomentar', run: actions.comment }, { label: 'Mostrar no PDF', icon: 'colRight', run: actions.syncToPdf });
    items.push('-', ...(p.hasSelection ? [{ label: 'Claude: Explicar', icon: 'claude', run: actions.claudeExplain }, { label: 'Claude: Melhorar texto', icon: 'claude', run: actions.claudeReview }] : []), { label: 'Perguntar ao Claude...', icon: 'claude', run: () => claude.open() });
  }
  menu(null, items, { x: p.x, y: p.y });
});

// ao fechar a janela com texto ainda não gravado
window.api.onSaveThenClose(async () => { await flushSave(); window.api.closeNow(); });
window.addEventListener('beforeunload', () => { flushSave(); });

// o que abrir: projeto pedido pela tela inicial, ação (novo, GitHub...) ou a tela Arquivo
window.api.getLaunch().then(async (l) => {
  try {
    if (l && l.root) { await openProject(l.root); refreshGit(); return; }
    openBackstage('home');
    if (!l) return;
    if (l.action === 'new') newProjectDialog(l.template || 'blank');
    else if (l.action === 'github') ghImportDialog();
    else if (l.action === 'zip') importZip();
    else if (l.action === 'open-folder') openFolder();
  } catch (e) { flash(e.message); openBackstage('home'); }
});
selectTab('home');
setInterval(() => { if (S.root && !document.hidden) refreshGit(); }, 60000);
export { compile, renderOutline };
