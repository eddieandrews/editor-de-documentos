// Faixa de opções, menus, diálogos, GitHub, histórico, busca e tela Arquivo do modo LaTeX.
import { citeDialog, syncBib } from './library.js';
import { openSearchPanel } from '@codemirror/search';
import { toggleComment, indentMore, indentLess, undo, redo } from '@codemirror/commands';
import { foldCode, unfoldCode } from '@codemirror/language';
import { S, $, call, flash, ENGINE_NAMES, projectFiles, on } from './state.js';
import { openProject, openFile, refreshTree, compile, toggleLogs, setSettings, newFile, newFolder, upload, showPane, flushSave, renderLogs, clearProject } from './project.js';
import { buildTable } from './table.js';
import { openGithubHub } from './githubHub.js';
import { esc, menu, openMenu, fillItems, dialog, alertBox, closeMenu, menuOpenFor } from '../menu.js';
import { hydrateIcons } from '../icons.js';
import { select as shellSelect } from '../shell/shell.js';

const ed = () => S.editor;
const needProject = () => { if (!S.root) { openBackstage('home'); return false; } return true; };
const fail = (title) => (e) => alertBox(title, e.message || String(e));

// ---------- estilos (seções) ----------
const SECTIONS = [
  { cmd: 'part', label: 'Parte', css: "font:22px 'Aptos Display',Aptos,sans-serif" },
  { cmd: 'chapter', label: 'Capítulo', css: "font:22px 'Aptos Display',Aptos,sans-serif;color:#0F4761" },
  { cmd: 'section', label: 'Seção', css: "font:20px 'Aptos Display',Aptos,sans-serif;color:#0F4761" },
  { cmd: 'subsection', label: 'Subseção', css: 'font-size:17px;color:#0F4761' },
  { cmd: 'subsubsection', label: 'Subsubseção', css: 'font-size:15px;color:#0F4761' },
  { cmd: 'paragraph', label: 'Parágrafo', css: 'font-size:14px;font-weight:600' },
];
function section(cmd) {
  const v = ed().view;
  const line = v.state.doc.lineAt(v.state.selection.main.from);
  const m = line.text.match(/^(\s*)\\(part|chapter|section|subsection|subsubsection|paragraph)(\*?)\{(.*)\}\s*$/);
  if (m) {
    // já é um título: troca o nível
    v.dispatch({ changes: { from: line.from, to: line.to, insert: `${m[1]}\\${cmd}${m[3]}{${m[4]}}` } });
    v.focus();
  } else ed().wrap(`\\${cmd}{`, '}', 'Título');
}

// ---------- ações ----------
const W = (a, b, ph) => () => needProject() && ed().wrap(a, b, ph);
export const actions = {
  compile: () => needProject() && compile(),
  stop: () => (S.compiling ? call('latex:stop').then(() => flash('Compilação interrompida')) : flash('Nenhuma compilação em andamento')),
  undo: () => undo(ed().view),
  redo: () => redo(ed().view),
  paste: () => { ed().view.focus(); window.api.clipboard('paste'); },
  cut: () => { ed().view.focus(); window.api.clipboard('cut'); },
  copy: () => { ed().view.focus(); window.api.clipboard('copy'); },
  bold: W('\\textbf{', '}', 'texto'),
  italic: W('\\textit{', '}', 'texto'),
  underline: W('\\underline{', '}', 'texto'),
  texttt: W('\\texttt{', '}', 'texto'),
  emph: W('\\emph{', '}', 'texto'),
  textsc: W('\\textsc{', '}', 'texto'),
  sub: W('_{', '}', ''),
  sup: W('^{', '}', ''),
  color: () => colorWrap(lastColor),
  itemize: () => needProject() && ed().wrapEnv('itemize', '\\item '),
  enumerate: () => needProject() && ed().wrapEnv('enumerate', '\\item '),
  center: () => needProject() && ed().wrapEnv('center', ''),
  indent: () => indentMore(ed().view),
  outdent: () => indentLess(ed().view),
  comment: () => { toggleComment(ed().view); ed().view.focus(); },
  fold: () => { if (!foldCode(ed().view)) unfoldCode(ed().view); },
  toggleSidebar: () => { const c = $('showSidebar'); c.checked = !c.checked; c.dispatchEvent(new Event('change')); },
  find: () => { ed().view.focus(); openSearchPanel(ed().view); },
  // diálogo próprio (o painel do CodeMirror quebra ao trocar de arquivo com ele aberto)
  gotoLine: () => textDialog('Ir para a Linha', `Número da linha (1 a ${ed().view.state.doc.lines}):`, String(ed().view.state.doc.lineAt(ed().view.state.selection.main.head).number), (v) => { const n = parseInt(v, 10); if (n > 0) ed().gotoLine(n); }),
  projectSearch: (q) => projectSearch(typeof q === 'string' ? q : ''),
  inlineMath: W('$', '$', 'x'),
  symbols: () => symbolsDialog(),
  figure: () => figureDialog(),
  ref: () => pickDialog('Referência Cruzada', 'Rótulos encontrados no projeto', S.symbols.labels.map((l) => ({ value: l, label: l, sub: l.split(':')[0] })), (v, d) => ed().insert(`${d.$('#pk-kind').value}{${v}}`), '<label>Comando: <select id="pk-kind"><option>\\ref</option><option>\\eqref</option><option>\\pageref</option><option>\\autoref</option></select></label>'),
  cite: () => citeDialog(),
  bibSyncNow: () => syncBib({ manual: true, quiet: false }),
  libPanel: () => document.querySelector('#tabs [data-lib-toggle]')?.click(),
  citeBib: () => pickDialog('Citação (.bib do projeto)', 'Referências dos arquivos .bib do projeto', S.symbols.cites.map((c) => ({ value: c.key, label: c.key, sub: [c.author, c.title].filter(Boolean).join(' — ') })), (v, d) => ed().insert(`${d.$('#pk-kind').value}{${v}}`), '<label>Comando: <select id="pk-kind"><option>\\cite</option><option>\\citep</option><option>\\citet</option><option>\\parencite</option><option>\\textcite</option></select></label>', true),
  label: () => textDialog('Rótulo', 'Nome do rótulo (ex.: sec:introducao, fig:grafico):', 'sec:', (v) => ed().insert(`\\label{${v}}`)),
  footnote: W('\\footnote{', '}', 'nota'),
  href: () => textDialog('Link', 'Endereço (URL):', 'https://', (url) => ed().wrap(`\\href{${url}}{`, '}', 'texto do link')),
  newBib: () => needProject() && call('latex:create-file', { root: S.root, file: 'referencias.bib', text: '@article{chave2024,\n  author  = {Sobrenome, Nome},\n  title   = {Título do artigo},\n  journal = {Revista},\n  year    = {2024}\n}\n' })
    .then(() => { refreshTree(); openFile('referencias.bib'); flash('Arquivo referencias.bib criado. Inclua \\bibliography{referencias} no documento.'); })
    .catch(() => openFile('referencias.bib')),
  pageBreak: () => ed().insert('\\newpage\n'),
  toc: () => ed().insert('\\tableofcontents\n\\newpage\n'),
  inputFile: () => pickDialog('Incluir Arquivo', 'Arquivos .tex do projeto', projectFiles().filter((f) => /\.tex$/i.test(f) && f !== S.settings.main).map((f) => ({ value: f.replace(/\.tex$/i, ''), label: f })), (v) => ed().insert(`\\input{${v}}\n`)),
  logs: () => needProject() && toggleLogs(),
  clean: () => needProject() && call('latex:clean', { root: S.root }).then(() => { flash('Arquivos auxiliares removidos'); compile(); }).catch(fail('Limpar')),
  downloadPdf: () => needProject() && call('latex:save-pdf', { root: S.root, main: S.settings.main }).then((p) => p && flash(`PDF salvo em ${p}`)).catch(fail('Baixar PDF')),
  openPdf: () => needProject() && call('latex:open-pdf', { root: S.root, main: S.settings.main }).catch(fail('Abrir PDF')),
  syncToPdf: () => syncToPdf(),
  // PDF -> código: leva o editor ao trecho que está no meio da área visível do PDF
  syncToCode: () => {
    if (!needProject()) return;
    const pt = S.pdf.centerPoint();
    if (pt) syncFromPdf(pt.page, pt.x, pt.y);
    else flash('Compile o projeto para usar o PDF → Código (ou clique duas vezes no PDF).');
  },
  spelling: () => {
    const onNow = $('spellBtn').classList.toggle('on');
    ed().setOption('spell', onNow);
    flash(onNow ? 'Verificação ortográfica ativada' : 'Verificação ortográfica desativada');
  },
  wordCount: () => wordCountDialog(),
  history: () => historyView(null),
  fileHistory: () => historyView(S.file),
  ghOpen: () => S.git?.github ? window.api.openExternal(`https://github.com/${S.git.github}`) : alertBox('GitHub', 'Este projeto ainda não está vinculado a um repositório do GitHub.'),
  ghCreate: () => ghCreateDialog(),
  ghLink: () => ghLinkDialog(),
  github: () => ghHub(),
  ghPull: () => ghHub(),
  ghPush: () => ghHub(),
  ghImport: () => ghImportDialog(),
  ghLogin: () => ghAccountDialog(),
  layoutSplit: () => setLayout(''),
  layoutEditor: () => setLayout('only-editor'),
  layoutPdf: () => setLayout('only-pdf'),
  pdfWidth: () => S.pdf.setScale('width'),
  pdfPage: () => S.pdf.setScale('page'),
  pdfZoomIn: () => S.pdf.zoomBy(1.15),
  pdfZoomOut: () => S.pdf.zoomBy(1 / 1.15),
  shortcuts: () => shortcutsDialog(),
  about: () => alertBox('Sobre', 'Modo LaTeX do Editor: código e PDF lado a lado, compilação automática com MiKTeX/TeX Live, SyncTeX, bibliografia (BibTeX/Biber), histórico com Git e sincronização com o GitHub.'),
  newFile: () => needProject() && newFile(''),
  newFolder: () => needProject() && newFolder(''),
  upload: () => needProject() && upload(''),
  refreshTree: () => needProject() && refreshTree(),
  openExternalFile: () => call('latex:open-external', { root: S.root, file: S.file }),
  closeBackstage: () => closeBackstage(),
  copyProject: () => copyProject(),
  deleteProject: () => needProject() && deleteProjectDialog(S.root, S.name),
  toggleVisual: () => setViewMode(ed().visual ? 'code' : 'visual'),
  closeProject: () => { flushSave().then(() => { clearProject(); openBackstage('home'); }); },
  goStart: () => flushSave().then(() => window.api.switchMode('start')),
  goSlides: () => flushSave().then(() => window.api.switchMode('slides')),
  goPdf: () => flushSave().then(() => window.api.switchMode('pdf')),
  goWord: () => flushSave().then(() => window.api.switchMode('word')),
  goSheet: () => flushSave().then(() => window.api.switchMode('sheet')),
};

function setLayout(cls) {
  document.body.classList.remove('only-editor', 'only-pdf');
  if (cls) document.body.classList.add(cls);
}

// ---------- cores ----------
let lastColor = 'red';
const COLORS = [['red', 'Vermelho'], ['blue', 'Azul'], ['teal', 'Verde-azulado'], ['green', 'Verde'], ['orange', 'Laranja'], ['violet', 'Violeta'], ['magenta', 'Magenta'], ['brown', 'Marrom'], ['gray', 'Cinza'], ['black', 'Preto']];
function colorWrap(c) {
  if (!needProject()) return;
  lastColor = c;
  $('fcBar').style.background = c;
  ed().wrap(`\\textcolor{${c}}{`, '}', 'texto');
  ensurePackage('xcolor');
}
// avisa se o pacote não estiver no documento principal
async function ensurePackage(pkg) {
  try {
    const r = await call('latex:read', { root: S.root, file: S.settings.main });
    if (r.text && !new RegExp(`\\\\usepackage(\\[[^\\]]*\\])?\\{[^}]*\\b${pkg}\\b`).test(r.text)) flash(`Lembre-se de incluir \\usepackage{${pkg}} no preâmbulo.`, 6000);
  } catch { /* sem documento principal */ }
}

// ---------- menus ----------
export const menus = {
  fontSize: (a) => menu(a, ['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge'].map((s) => ({ label: `\\${s}`, run: () => ed().wrap(`{\\${s} `, '}', 'texto') }))),
  color: (a) => menu(a, COLORS.map(([c, n]) => ({ label: n, style: `color:${c}`, run: () => colorWrap(c) }))),
  sections: (a) => menu(a, SECTIONS.map((s) => ({ label: s.label, sub: `\\${s.cmd}{...}`, style: s.css.replace(/\d+px/, '15px'), run: () => section(s.cmd) }))),
  equation: (a) => menu(a, [
    { label: 'Equação numerada', sub: 'equation', run: () => ed().wrapEnv('equation', '') },
    { label: 'Equação sem número', sub: '\\[ ... \\]', run: () => ed().wrap('\\[\n  ', '\n\\]', '') },
    { label: 'Equações alinhadas', sub: 'align', run: () => ed().wrapEnv('align', 'a &= b \\\\') },
    { label: 'Matriz', sub: 'pmatrix', run: () => ed().insert('\\begin{pmatrix}\n  a & b \\\\\n  c & d\n\\end{pmatrix}') },
    { label: 'Casos', sub: 'cases', run: () => ed().insert('f(x) = \\begin{cases}\n  1 & \\text{se } x > 0 \\\\\n  0 & \\text{caso contrário}\n\\end{cases}') },
    '-',
    { label: 'Fração', sub: '\\frac{a}{b}', run: () => ed().insert('\\frac{}{}', 6) },
    { label: 'Raiz', sub: '\\sqrt{x}', run: () => ed().insert('\\sqrt{}', 6) },
    { label: 'Somatório', sub: '\\sum_{i=1}^{n}', run: () => ed().insert('\\sum_{i=1}^{n} ') },
    { label: 'Integral', sub: '\\int_{a}^{b}', run: () => ed().insert('\\int_{a}^{b} \\, dx', 15) },
  ]),
  table: (a) => openMenu(a, (el, close) => {
    el.innerHTML = '<div class="tgrid"><div class="tg-head">Inserir Tabela</div><div class="cells">' + '<span></span>'.repeat(80) + '</div></div><div class="msep"></div>';
    const cells = [...el.querySelectorAll('.cells span')];
    let pick = [0, 0];
    el.querySelector('.cells').addEventListener('mousemove', (e) => {
      const i = cells.indexOf(e.target);
      if (i < 0) return;
      pick = [Math.floor(i / 10) + 1, (i % 10) + 1];
      cells.forEach((c, j) => c.classList.toggle('on', Math.floor(j / 10) < pick[0] && j % 10 < pick[1]));
      el.querySelector('.tg-head').textContent = `Tabela ${pick[1]}x${pick[0]}`;
    });
    el.querySelector('.cells').addEventListener('click', () => { close(); insertTable(pick[0], pick[1]); });
    fillItems(el, [{ label: 'Inserir Tabela...', icon: 'table', run: tableDialog }], close);
  }),
  compileOpts: (a) => menu(a, [
    { head: 'Compilação' },
    { label: 'Compilação automática', checked: S.settings.autoCompile, run: () => setSettings({ autoCompile: !S.settings.autoCompile }) },
    { label: 'Parar no primeiro erro', checked: S.settings.haltOnError, run: () => setSettings({ haltOnError: !S.settings.haltOnError }) },
    { head: 'Compilador' },
    ...Object.entries(ENGINE_NAMES).map(([k, n]) => ({ label: n, checked: S.settings.engine === k, run: () => setSettings({ engine: k }).then(compile) })),
    '-',
    { label: 'Limpar arquivos auxiliares e recompilar', icon: 'eraser', run: actions.clean },
  ]),
  pdfZoom: (a) => menu(a, [
    { label: 'Ajustar à largura', checked: S.pdf.mode === 'width', run: () => S.pdf.setScale('width') },
    { label: 'Ajustar à página', checked: S.pdf.mode === 'page', run: () => S.pdf.setScale('page') },
    '-',
    ...[50, 75, 100, 125, 150, 200, 300, 400].map((z) => ({ label: `${z}%`, run: () => S.pdf.setScale(z / 100) })),
  ]),
};

// ---------- tabela ----------
function insertTable(rows, cols) {
  const header = Array.from({ length: cols }, (_, i) => `Coluna ${i + 1}`).join(' & ');
  const row = Array.from({ length: cols }, () => '').join(' & ');
  const body = Array.from({ length: Math.max(1, rows - 1) }, () => `    ${row} \\\\`).join('\n');
  ed().insert(`\\begin{table}[h]\n  \\centering\n  \\begin{tabular}{${'l'.repeat(cols)}}\n    \\hline\n    ${header} \\\\\n    \\hline\n${body}\n    \\hline\n  \\end{tabular}\n  \\caption{Legenda}\n  \\label{tab:rotulo}\n\\end{table}\n`);
}
function tableDialog() {
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  dialog({
    title: 'Inserir Tabela', width: 620,
    body: `<div class="tb-top"><label>Linhas: <input type="number" id="tb-r" value="3" min="1" max="50"></label><label>Colunas: <input type="number" id="tb-c" value="3" min="1" max="12"></label>
      <label>Bordas: ${sel('tb-border', [['horizontal', 'Linhas horizontais'], ['all', 'Todas as bordas'], ['booktabs', 'Estilo booktabs'], ['none', 'Sem bordas']], 'booktabs')}</label>
      <label><input type="checkbox" id="tb-head" checked> Primeira linha em negrito</label><label><input type="checkbox" id="tb-center" checked> Centralizar</label></div>
      <div class="tb-wrap"><table id="tb-grid"></table></div>
      <div class="grid2"><span>Legenda:</span><input type="text" id="tb-cap" placeholder="(opcional)"><span>Rótulo:</span><input type="text" id="tb-lab" value="tab:" placeholder="tab:nome"></div>
      <div class="hint">A linha de alinhamento define cada coluna (esquerda, centro, direita). Caracteres especiais são escapados.</div>`,
    onOpen: (d) => {
      const grid = d.$('#tb-grid');
      let data = [];
      let aligns = [];
      const read = () => { data = [...grid.querySelectorAll('tr.tb-row')].map((tr) => [...tr.querySelectorAll('input')].map((i) => i.value)); aligns = [...grid.querySelectorAll('select')].map((x) => x.value); };
      const draw = () => {
        const R = Math.min(50, Math.max(1, +d.$('#tb-r').value || 1));
        const C = Math.min(12, Math.max(1, +d.$('#tb-c').value || 1));
        grid.innerHTML = `<tr class="tb-al">${Array.from({ length: C }, (_, c) => `<td>${sel(`tb-al${c}`, [['l', 'Esquerda'], ['c', 'Centro'], ['r', 'Direita']], aligns[c] || 'l')}</td>`).join('')}</tr>`
          + Array.from({ length: R }, (_, r) => `<tr class="tb-row">${Array.from({ length: C }, (_, c) => `<td><input type="text" data-r="${r}" data-c="${c}" aria-label="Linha ${r + 1}, coluna ${c + 1}" value="${esc(data[r]?.[c] ?? '')}"></td>`).join('')}</tr>`).join('');
      };
      const redraw = () => { read(); draw(); };
      d.$('#tb-r').addEventListener('change', redraw);
      d.$('#tb-c').addEventListener('change', redraw);
      draw();
      d.$('#tb-grid input')?.focus();
    },
    buttons: [{ label: 'OK', primary: true, run: (d) => {
      const rows = [...d.$('#tb-grid').querySelectorAll('tr.tb-row')].map((tr) => [...tr.querySelectorAll('input')].map((i) => i.value));
      const aligns = [...d.$('#tb-grid').querySelectorAll('.tb-al select')].map((x) => x.value);
      const border = d.$('#tb-border').value;
      const lab = d.$('#tb-lab').value.trim();
      ed().insert(buildTable({ cells: rows, aligns, border, header: d.$('#tb-head').checked, center: d.$('#tb-center').checked, caption: d.$('#tb-cap').value, label: lab === 'tab:' ? '' : lab }));
      if (border === 'booktabs') ensurePackage('booktabs');
    } }, { label: 'Cancelar', cancel: true }],
  });
}

// ---------- figura ----------
function figureDialog() {
  if (!needProject()) return;
  const imgs = projectFiles().filter((f) => /\.(png|jpe?g|pdf|eps|svg)$/i.test(f));
  dialog({
    title: 'Inserir Figura', width: 480,
    body: `<div class="grid2"><span>Imagem:</span><span style="display:flex;gap:6px"><select id="fg-file" style="flex:1">${imgs.map((f) => `<option>${esc(f)}</option>`).join('') || '<option value="">(nenhuma imagem no projeto)</option>'}</select><button class="btn" id="fg-up" style="min-width:0">Enviar...</button></span>
      <span>Legenda:</span><input type="text" id="fg-cap" value="Legenda da figura">
      <span>Rótulo:</span><input type="text" id="fg-lab" value="fig:">
      <span>Largura:</span><select id="fg-w"><option value="0.5">50% da largura do texto</option><option value="0.8" selected>80%</option><option value="1">100%</option></select></div>
      <div class="hint">A figura usa o pacote graphicx (\\usepackage{graphicx}).</div>`,
    onOpen: (d) => d.$('#fg-up').addEventListener('click', async () => {
      const done = await call('latex:upload', { root: S.root, dir: 'imagens' }).catch(fail('Enviar'));
      if (done && done.length) {
        S.expanded.add('imagens');
        await refreshTree();
        d.$('#fg-file').innerHTML = done.map((f) => `<option>${esc(f)}</option>`).join('') + d.$('#fg-file').innerHTML;
      }
    }),
    buttons: [
      { label: 'Inserir', primary: true, run: (d) => {
        const f = d.$('#fg-file').value || 'imagem.png';
        const lab = d.$('#fg-lab').value.trim();
        ed().insert(`\\begin{figure}[h]\n  \\centering\n  \\includegraphics[width=${d.$('#fg-w').value}\\textwidth]{${f}}\n  \\caption{${d.$('#fg-cap').value}}\n${lab && lab !== 'fig:' ? `  \\label{${lab}}\n` : ''}\\end{figure}\n`);
        ensurePackage('graphicx');
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

// ---------- escolha em lista (refs, cites, arquivos) ----------
function pickDialog(title, hint, items, onPick, extra = '', multi = false) {
  if (!needProject()) return;
  dialog({
    title, width: 520,
    body: `<div class="hint">${esc(hint)}</div><input type="text" id="pk-q" placeholder="Filtrar..."><div class="gh-list" id="pk-list"></div>${extra}`,
    onOpen: (d) => {
      const render = () => {
        const q = d.$('#pk-q').value.toLowerCase();
        const list = items.filter((i) => `${i.label} ${i.sub || ''}`.toLowerCase().includes(q));
        d.$('#pk-list').innerHTML = list.length ? list.slice(0, 300).map((i) => `<button class="gh-item" data-v="${esc(i.value)}">${esc(i.label)}${i.sub ? `<small>${esc(i.sub)}</small>` : ''}</button>`).join('') : '<div class="hint" style="padding:10px">Nada encontrado.</div>';
      };
      render();
      d.$('#pk-q').addEventListener('input', render);
      d.$('#pk-list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-v]');
        if (!b) return;
        // Ctrl+clique escolhe várias (ex.: \cite{a,b})
        if (multi && e.ctrlKey) { b.classList.toggle('sel'); return; }
        d.$$('.gh-item.sel').forEach((x) => x.classList.remove('sel'));
        b.classList.add('sel');
      });
      d.$('#pk-list').addEventListener('dblclick', (e) => { if (e.target.closest('[data-v]')) d.el.querySelector('.btn.primary').click(); });
    },
    buttons: [
      { label: 'Inserir', primary: true, run: (d) => {
        const sel = d.$$('.gh-item.sel').map((b) => b.dataset.v);
        if (!sel.length) return false;
        onPick(sel.join(','), d);
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
function textDialog(title, label, value, onOk) {
  if (!needProject()) return;
  dialog({
    title, width: 420,
    body: `<div>${esc(label)}</div><input type="text" id="td" value="${esc(value)}">`,
    buttons: [{ label: 'OK', primary: true, run: (d) => { const v = d.$('#td').value.trim(); if (v) onOk(v); } }, { label: 'Cancelar', cancel: true }],
  });
}

// ---------- paleta de símbolos ----------
const PALETTE = {
  'Grego': 'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega',
  'Relações': 'leq geq neq approx equiv sim simeq cong propto ll gg subset supset subseteq supseteq in notin ni perp parallel mid',
  'Operadores': 'pm mp times div cdot ast star circ bullet oplus otimes cup cap wedge vee setminus nabla partial',
  'Setas': 'leftarrow rightarrow leftrightarrow Leftarrow Rightarrow Leftrightarrow uparrow downarrow mapsto longrightarrow longmapsto hookrightarrow to gets',
  'Grandes': 'sum prod coprod int iint iiint oint bigcup bigcap bigoplus bigotimes lim sup inf max min',
  'Diversos': 'infty forall exists nexists emptyset neg aleph hbar ell Re Im angle triangle ldots cdots vdots ddots prime dagger',
};
const GLYPH = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', leq: '≤', geq: '≥', neq: '≠', approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇', in: '∈', notin: '∉', ni: '∋', perp: '⊥', parallel: '∥', mid: '∣', pm: '±', mp: '∓', times: '×', div: '÷', cdot: '⋅', ast: '∗', star: '⋆', circ: '∘', bullet: '∙', oplus: '⊕', otimes: '⊗', cup: '∪', cap: '∩', wedge: '∧', vee: '∨', setminus: '∖', nabla: '∇', partial: '∂', leftarrow: '←', rightarrow: '→', leftrightarrow: '↔', Leftarrow: '⇐', Rightarrow: '⇒', Leftrightarrow: '⇔', uparrow: '↑', downarrow: '↓', mapsto: '↦', longrightarrow: '⟶', longmapsto: '⟼', hookrightarrow: '↪', to: '→', gets: '←', sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮', bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigotimes: '⨂', lim: 'lim', sup: 'sup', inf: 'inf', max: 'max', min: 'min', infty: '∞', forall: '∀', exists: '∃', nexists: '∄', emptyset: '∅', neg: '¬', aleph: 'ℵ', hbar: 'ℏ', ell: 'ℓ', Re: 'ℜ', Im: 'ℑ', angle: '∠', triangle: '△', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', prime: '′', dagger: '†' };
function symbolsDialog() {
  if (!needProject()) return;
  dialog({
    title: 'Símbolos', width: 470,
    body: `<div class="palette-tabs">${Object.keys(PALETTE).map((k, i) => `<button data-cat="${k}" class="${i ? '' : 'active'}">${k}</button>`).join('')}</div><input type="text" id="sy-q" placeholder="Pesquisar símbolo (ex.: alpha, seta, soma)"><div class="symbols" id="sy-grid"></div><div class="hint">Clique para inserir. Use dentro de matemática ($...$).</div>`,
    onOpen: (d) => {
      let cat = Object.keys(PALETTE)[0];
      const render = () => {
        const q = d.$('#sy-q').value.trim().toLowerCase();
        const list = q ? Object.values(PALETTE).join(' ').split(' ').filter((s) => s.toLowerCase().includes(q)) : PALETTE[cat].split(' ');
        d.$('#sy-grid').innerHTML = list.map((s) => `<button title="\\${s}" data-s="${s}">${GLYPH[s] || s}</button>`).join('');
      };
      render();
      d.$('.palette-tabs').addEventListener('click', (e) => {
        const b = e.target.closest('[data-cat]');
        if (!b) return;
        cat = b.dataset.cat;
        d.$$('.palette-tabs button').forEach((x) => x.classList.toggle('active', x === b));
        render();
      });
      d.$('#sy-q').addEventListener('input', render);
      d.$('#sy-grid').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b) ed().insert(`\\${b.dataset.s} `); });
    },
    buttons: [{ label: 'Fechar', primary: true, cancel: true }],
  });
}

// ---------- contagem de palavras ----------
async function wordCountDialog() {
  if (!needProject()) return;
  try {
    const s = await call('latex:wordcount', { root: S.root, main: S.settings.main });
    const n = (x) => x.toLocaleString('pt-BR');
    dialog({
      title: 'Contar Palavras', width: 380,
      body: `<div>Documento principal: <b>${esc(S.settings.main || '—')}</b> (${s.files} arquivo(s))</div><table class="stats">
        <tr><td>Palavras no texto</td><td>${n(s.words)}</td></tr><tr><td>Palavras em títulos</td><td>${n(s.headers)}</td></tr>
        <tr><td>Palavras em legendas</td><td>${n(s.captions)}</td></tr><tr><td><b>Total</b></td><td><b>${n(s.words + s.headers + s.captions)}</b></td></tr>
        <tr><td>Fórmulas na linha</td><td>${n(s.inlineMath)}</td></tr><tr><td>Fórmulas em destaque</td><td>${n(s.displayMath)}</td></tr>
        <tr><td>Figuras / Tabelas</td><td>${n(s.figures)} / ${n(s.tables)}</td></tr></table>
        <div class="hint">Contagem aproximada, como o texcount: ignora comandos, comentários e matemática.</div>`,
      buttons: [{ label: 'Fechar', primary: true, cancel: true }],
    });
  } catch (e) { alertBox('Contar Palavras', e.message); }
}

// ---------- busca no projeto ----------
function projectSearch(q = '') {
  if (!needProject()) return;
  const v = $('searchView');
  v.innerHTML = `<div class="view-head"><b>Localizar no projeto</b><button class="btn" data-close>Fechar</button></div>
    <div style="padding:10px 14px;display:flex;gap:8px;align-items:center"><input type="text" id="ps-q" value="${esc(q)}" placeholder="Texto a procurar em todos os arquivos" style="flex:1;height:28px;padding:0 6px;border:1px solid #8a8a8a;border-radius:3px">
    <label><input type="checkbox" id="ps-case"> Aa</label><label><input type="checkbox" id="ps-re"> .*</label></div><div id="ps-res"></div>`;
  showPane('searchView');
  const run = async () => {
    const query = v.querySelector('#ps-q').value;
    if (!query) { v.querySelector('#ps-res').innerHTML = ''; return; }
    try {
      const res = await call('latex:search', { root: S.root, query, caseSensitive: v.querySelector('#ps-case').checked, regex: v.querySelector('#ps-re').checked });
      const byFile = {};
      for (const r of res) (byFile[r.file] ||= []).push(r);
      const hl = (t) => esc(t).replace(new RegExp(esc(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), v.querySelector('#ps-case').checked ? 'g' : 'gi'), (m) => `<mark>${m}</mark>`);
      v.querySelector('#ps-res').innerHTML = `<div class="hint" style="padding:0 14px">${res.length} resultado(s)</div>` + Object.entries(byFile).map(([f, list]) => `<div class="sr-file">${esc(f)}</div>${list.map((r) => `<button class="sr-hit" data-file="${esc(r.file)}" data-line="${r.line}">${r.line}: ${hl(r.text)}</button>`).join('')}`).join('');
    } catch (e) { v.querySelector('#ps-res').innerHTML = `<div class="hint" style="padding:10px 14px">${esc(e.message)}</div>`; }
  };
  v.querySelector('#ps-q').addEventListener('input', () => { clearTimeout(run.t); run.t = setTimeout(run, 250); });
  v.querySelectorAll('#ps-case, #ps-re').forEach((x) => x.addEventListener('change', run));
  v.querySelector('#ps-q').focus();
  if (q) run();
}

// ---------- SyncTeX ----------
async function syncToPdf() {
  if (!needProject() || !S.file || !/\.tex$/i.test(S.file)) return;
  const st = ed().view.state;
  const line = st.doc.lineAt(st.selection.main.head);
  try {
    const r = await call('latex:forward', { root: S.root, main: S.settings.main, file: S.file, line: line.number, column: st.selection.main.head - line.from });
    if (r) { toggleLogs(false); S.pdf.show(r); } else flash('Esse trecho não aparece no PDF (compile de novo se acabou de editar).');
  } catch (e) { flash(e.message); }
}
export async function syncFromPdf(page, x, y) {
  try {
    const r = await call('latex:backward', { root: S.root, main: S.settings.main, page, x, y });
    if (r && r.file && !r.file.startsWith('.')) openFile(r.file, r.line);
  } catch (e) { flash(e.message); }
}

// ---------- histórico (Git) ----------
async function historyView(file) {
  if (!needProject()) return;
  await flushSave();
  const v = $('historyView');
  showPane('historyView');
  v.innerHTML = '<div class="hint" style="padding:14px">Carregando histórico...</div>';
  const st = await call('git:status', { root: S.root }).catch(() => ({ repo: false }));
  if (!st.repo) {
    v.innerHTML = `<div class="view-head"><b>Histórico</b><button class="btn" data-close>Fechar</button></div><div style="padding:20px;line-height:1.6;max-width:560px">
      O histórico de versões usa o Git: cada versão salva fica guardada e pode ser comparada ou restaurada.<br><br>
      <button class="btn primary" id="hv-init">Ativar histórico neste projeto</button></div>`;
    v.querySelector('#hv-init').addEventListener('click', () => call('git:init', { root: S.root }).then(() => { refreshGit(); historyView(file); }).catch(fail('Histórico')));
    return;
  }
  const commits = await call('git:history', { root: S.root, file });
  v.innerHTML = `<div class="view-head"><b>${file ? `Histórico de ${esc(file)}` : 'Histórico do projeto'}</b><span><button class="btn" id="hv-save">Salvar versão agora</button> <button class="btn" data-close>Fechar</button></span></div>
    <div class="hv" style="height:calc(100% - 52px)"><div class="hv-list">${commits.map((c, i) => `<div class="hv-commit" data-i="${i}"><div class="s">${esc(c.subject)}</div><div class="m">${esc(new Date(c.date).toLocaleString('pt-BR'))} · ${esc(c.author)}</div></div>`).join('') || '<div class="hint">Nenhuma versão salva ainda.</div>'}</div>
    <div class="hv-main" id="hv-main"><div class="hint">Escolha uma versão à esquerda.${st.changes.length ? `<br><br>${st.changes.length} arquivo(s) com alterações ainda não salvas como versão.` : ''}</div></div></div>`;
  v.querySelector('#hv-save').addEventListener('click', () => textDialog('Salvar versão', 'Descreva esta versão (como uma etiqueta do histórico):', 'Versão revisada', (msg) => call('git:commit', { root: S.root, message: msg }).then((did) => { flash(did ? 'Versão salva' : 'Nada mudou desde a última versão'); refreshGit(); historyView(file); }).catch(fail('Salvar versão'))));
  v.querySelector('.hv-list').addEventListener('click', async (e) => {
    const el = e.target.closest('.hv-commit');
    if (!el) return;
    v.querySelectorAll('.hv-commit').forEach((x) => x.classList.toggle('sel', x === el));
    const c = commits[+el.dataset.i];
    const main = v.querySelector('#hv-main');
    main.innerHTML = `<b>${esc(c.subject)}</b><div class="m hint">${esc(c.hash.slice(0, 8))} · ${esc(new Date(c.date).toLocaleString('pt-BR'))} · ${esc(c.author)}</div>` +
      c.files.map((f) => `<div class="hv-file"><span>${{ A: 'Adicionado', M: 'Alterado', D: 'Excluído', R: 'Renomeado' }[f.status[0]] || f.status}: <b>${esc(f.file)}</b></span><span><button class="btn" data-diff="${esc(f.file)}">Ver alterações</button>${f.status[0] !== 'D' ? ` <button class="btn" data-restore="${esc(f.file)}">Restaurar esta versão</button>` : ''}</span></div><div data-out="${esc(f.file)}"></div>`).join('');
    main.onclick = async (ev) => {
      const d = ev.target.closest('[data-diff]');
      const r = ev.target.closest('[data-restore]');
      if (d) {
        const text = await call('git:diff', { root: S.root, hash: c.hash, file: d.dataset.diff });
        main.querySelector(`[data-out="${CSS.escape(d.dataset.diff)}"]`).innerHTML = `<div class="diff">${text.split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ )/.test(l)).map((l) => `<div class="${l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : l.startsWith('@@') ? 'hunk' : ''}">${esc(l) || ' '}</div>`).join('')}</div>`;
      }
      if (r) {
        const f = r.dataset.restore;
        dialog({
          title: 'Restaurar versão', width: 420,
          body: `<div style="line-height:1.5">Substituir o conteúdo atual de <b>${esc(f)}</b> pela versão de ${esc(new Date(c.date).toLocaleString('pt-BR'))}?<br><span class="hint">A versão atual continua no histórico.</span></div>`,
          buttons: [{ label: 'Restaurar', primary: true, run: async () => {
            try {
              const text = await call('git:file-at', { root: S.root, hash: c.hash, file: f });
              await call('latex:write', { root: S.root, file: f, text });
              ed().replaceIfOpen(f, text);
              await refreshTree();
              flash(`${f} restaurado`);
              compile();
            } catch (err) { alertBox('Restaurar', err.message); }
          } }, { label: 'Cancelar', cancel: true }],
        });
      }
    };
  });
}

// ---------- GitHub ----------
export async function refreshGit() {
  if (!S.root) return;
  try { S.git = await call('git:status', { root: S.root }); } catch { S.git = null; }
  const g = S.git;
  const who = g && g.account ? ` · conta ${g.account}` : '';
  $('ghRepo').textContent = !g || !g.repo ? 'Não vinculado' : g.github || (g.remote ? g.remote : 'Repositório local');
  $('ghInfo').textContent = !g || !g.repo ? `Crie ou vincule um repositório.${who}` : `Ramo ${g.branch} · ${g.changes.length} alteração(ões)${g.ahead ? ` · ${g.ahead} a enviar` : ''}${g.behind ? ` · ${g.behind} a puxar` : ''}${who}`;
  $('sbGit').textContent = !g || !g.repo ? 'GitHub: não vinculado' : `${g.github ? 'GitHub' : 'Git'}: ${g.branch}${g.changes.length ? ` • ${g.changes.length} alteração(ões)` : ' • em dia'}${g.account && g.github ? ` (${g.account})` : ''}`;
}
async function ghReady() {
  const a = await call('git:available').catch(() => ({}));
  if (!a.git) { alertBox('GitHub', 'O Git não está instalado. Instale o "Git for Windows" e tente de novo.'); return false; }
  if (!a.gh) { alertBox('GitHub', 'O GitHub CLI não está instalado. Baixe em cli.github.com, instale e abra o Editor de novo.'); return false; }
  if (!a.ghAuth) { ghAccountDialog(); return false; }
  return true;
}

// ---------- contas do GitHub ----------
// Lista as contas conectadas, deixa escolher a padrão do app, sair e entrar em outra (código de uso único).
async function ghAccountDialog() {
  const avail = await call('git:available').catch(() => ({}));
  if (!avail.gh) return alertBox('Contas do GitHub', 'O GitHub CLI não está instalado. Baixe em cli.github.com, instale e abra o Editor de novo.');
  const info = await call('git:accounts', { root: S.root }).catch(() => ({ accounts: [] }));
  const def = info.default || (info.accounts.find((a) => a.active) || {}).login;
  dialog({
    title: 'Contas do GitHub', width: 520,
    body: `${info.accounts.length ? `<div>Contas conectadas neste computador:</div>
      <div class="gh-list" id="ga-list">${info.accounts.map((a) => `<div class="gh-item gh-acc"><label><input type="radio" name="ga-def" value="${esc(a.login)}" ${a.login === def ? 'checked' : ''}> <b>${esc(a.login)}</b></label>
        <small>${a.login === info.project ? 'usada neste projeto · ' : ''}${a.login === def ? 'padrão do Editor' : 'disponível'}</small>
        <button class="btn" data-logout="${esc(a.login)}">Sair</button></div>`).join('')}</div>
      <div class="hint">Cada projeto usa automaticamente a conta dona do repositório. A conta padrão é usada para criar repositórios novos e para repositórios de outros donos.</div>`
      : '<div style="line-height:1.6">Nenhuma conta do GitHub conectada.<br>Clique em <b>Entrar em uma conta</b>: o Editor mostra um código e abre a página do GitHub para você autorizar.</div>'}`,
    onOpen: (d) => {
      d.$$('[name=ga-def]').forEach((r) => r.addEventListener('change', () => call('git:set-default', { login: r.value }).then(() => { flash(`Conta padrão: ${r.value}`); refreshGit(); })));
      d.$$('[data-logout]').forEach((b) => b.addEventListener('click', () => {
        const login = b.dataset.logout;
        dialog({
          title: 'Sair da conta', width: 400,
          body: `<div style="line-height:1.5">Desconectar <b>${esc(login)}</b> deste computador? (Também sai do GitHub CLI.)</div>`,
          buttons: [{ label: 'Sair', primary: true, run: () => call('git:logout', { login }).then(() => { d.close(); refreshGit(); ghAccountDialog(); }).catch(fail('Sair')) }, { label: 'Cancelar', cancel: true }],
        });
      }));
    },
    buttons: [{ label: 'Entrar em uma conta', primary: !info.accounts.length, run: () => { ghLoginDialog(); } }, { label: 'Fechar', cancel: true, primary: !!info.accounts.length }],
  });
}
// Login pelo navegador com código de uso único (fluxo de dispositivo do GitHub), sem terminal.
let loginWaiter = null;
window.api.onGitLoginDone((r) => { const w = loginWaiter; loginWaiter = null; w?.(r); });
async function ghLoginDialog() {
  let start;
  try { start = await call('git:login-start'); } catch (e) { return alertBox('Entrar no GitHub', e.message); }
  let done = false;
  const d = dialog({
    title: 'Entrar no GitHub', width: 470,
    body: `<div style="line-height:1.6">1. Copie este código:</div>
      <div style="display:flex;align-items:center;gap:10px"><span id="gl-code" style="font:600 26px Consolas,monospace;letter-spacing:2px">${esc(start.code)}</span><button class="btn" id="gl-copy">Copiar</button></div>
      <div style="line-height:1.6">2. Abra a página do GitHub, cole o código e autorize o <b>GitHub CLI</b>.<br><span class="hint">Entre com a conta que você quer usar (se o navegador já estiver em outra conta, troque de conta lá primeiro).</span></div>
      <div id="gl-state" class="hint">Aguardando a autorização...</div>`,
    onOpen: (dd) => dd.$('#gl-copy').addEventListener('click', () => navigator.clipboard.writeText(start.code).then(() => flash('Código copiado'))),
    buttons: [
      { label: 'Abrir página do GitHub', primary: true, keepOpen: true, run: () => { window.api.openExternal(start.url); return false; } },
      // cancelar não deve mostrar o aviso de "login não concluído"
      { label: 'Cancelar', cancel: true, run: () => { if (!done) { loginWaiter = null; call('git:login-cancel'); } } },
    ],
  });
  loginWaiter = (r) => {
    done = true;
    d.close();
    if (r.ok) { flash('Conta do GitHub conectada'); refreshGit(); ghAccountDialog(); } else alertBox('Entrar no GitHub', r.message || 'O login não foi concluído.');
  };
}
const repoName = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'projeto-latex';
async function ghCreateDialog() {
  if (!needProject() || !(await ghReady())) return;
  const info = await call('git:accounts', { root: S.root }).catch(() => ({ accounts: [] }));
  const def = info.project || info.default;
  dialog({
    title: 'Criar Repositório no GitHub', width: 480,
    body: `<div class="grid2"><span>Proprietário:</span><select id="gc-owner">${info.accounts.map((a) => `<option ${a.login === def ? 'selected' : ''}>${esc(a.login)}</option>`).join('')}</select>
      <span>Nome:</span><input type="text" id="gc-name" value="${esc(repoName(S.name))}">
      <span>Descrição:</span><input type="text" id="gc-desc" value="Projeto LaTeX">
      <span>Visibilidade:</span><span><label><input type="radio" name="gc-vis" value="private" checked> Privado</label> <label><input type="radio" name="gc-vis" value="public"> Público</label></span></div>
      <div class="hint">O projeto inteiro (menos os arquivos gerados pela compilação) será enviado para o novo repositório.</div>`,
    buttons: [
      { label: 'Criar e enviar', primary: true, run: (d) => {
        const name = repoName(d.$('#gc-name').value);
        flash('Criando repositório no GitHub...', 60000);
        call('git:create', { root: S.root, name, description: d.$('#gc-desc').value, visibility: d.$('[name=gc-vis]:checked').value, account: d.$('#gc-owner').value })
          .then((r) => { flash(`Repositório criado: ${r.url}`); refreshGit(); })
          .catch((e) => { flash(''); alertBox('Criar repositório', e.message); });
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
function ghLinkDialog() {
  if (!needProject()) return;
  dialog({
    title: 'Vincular a um Repositório Existente', width: 500,
    body: '<div>Endereço do repositório:</div><input type="text" id="gl-url" placeholder="https://github.com/usuario/repositorio.git"><div class="hint">Depois de vincular, use "Puxar do GitHub" para trazer o que já existe lá.</div>',
    buttons: [
      { label: 'Vincular', primary: true, run: (d) => {
        const url = normalizeRepoUrl(d.$('#gl-url').value);
        if (!url) return false;
        call('git:link', { root: S.root, url }).then(async () => {
          flash('Repositório vinculado');
          await refreshGit();
          // repositório de um dono que não é uma das suas contas (organização, colega): escolher a conta
          const info = await call('git:accounts', { root: S.root });
          const owner = (S.git?.github || '').split('/')[0].toLowerCase();
          if (info.accounts.length > 1 && !info.accounts.some((a) => a.login.toLowerCase() === owner)) pickProjectAccount(info);
        }).catch(fail('Vincular'));
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
// aceita https://github.com/dono/repo(.git), github.com/dono/repo, dono/repo ou git@github.com:dono/repo.git
function normalizeRepoUrl(v) {
  let url = String(v || '').trim().replace(/\/+$/, '');
  if (!url) return '';
  const ssh = url.match(/^git@github\.com:(.+?)(?:\.git)?$/i);
  if (ssh) url = ssh[1];
  if (/^[\w.-]+\/[\w.-]+$/.test(url)) return `https://github.com/${url}.git`;
  if (/^github\.com\//i.test(url)) url = `https://${url}`;
  return /\.git$/i.test(url) ? url : `${url}.git`;
}
function pickProjectAccount(info) {
  dialog({
    title: 'Qual conta usar?', width: 420,
    body: `<div style="line-height:1.5">Este repositório não pertence a nenhuma das suas contas. Escolha a conta que tem acesso a ele:</div><select id="pa">${info.accounts.map((a) => `<option ${a.login === info.project ? 'selected' : ''}>${esc(a.login)}</option>`).join('')}</select>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => call('git:set-project-account', { root: S.root, login: d.$('#pa').value }).then(refreshGit) }, { label: 'Cancelar', cancel: true }],
  });
}
// depois de receber do GitHub: recarrega a árvore, o arquivo aberto e recompila
async function ghAfterPull() {
  await refreshTree();
  if (S.file) {
    const cur = await call('latex:read', { root: S.root, file: S.file }).catch(() => null);
    if (cur && cur.text != null) ed().replaceIfOpen(S.file, cur.text);
  }
  compile();
}
// ponto único de entrada do GitHub: conectar, escolher/criar repositório, enviar e receber
export function ghHub() {
  return openGithubHub({
    S, call, flash, esc, dialog, alertBox, refreshGit, flushSave, repoName, normalizeRepoUrl,
    afterPull: ghAfterPull, loginDialog: ghLoginDialog, accountsDialog: ghAccountDialog, importDialog: ghImportDialog,
    openExternal: (u) => window.api.openExternal(u),
  });
}
async function ghPull() {
  if (!needProject()) return;
  await refreshGit();
  if (!S.git?.remote) return alertBox('Puxar do GitHub', 'Este projeto não está vinculado a um repositório. Use "Criar Repositório" ou "Vincular Existente".');
  if (!(await ghReady())) return;
  await flushSave();
  flash('Puxando alterações do GitHub...', 60000);
  try {
    const r = await call('git:pull', { root: S.root });
    await refreshTree();
    if (S.file) {
      const cur = await call('latex:read', { root: S.root, file: S.file }).catch(() => null);
      if (cur && cur.text != null) ed().replaceIfOpen(S.file, cur.text);
    }
    flash(r.updated ? 'Alterações do GitHub trazidas para o projeto' : (r.message || 'O projeto já estava em dia com o GitHub'));
    compile();
  } catch (e) { flash(''); alertBox('Puxar do GitHub', e.message); }
  refreshGit();
}
async function ghPushDialog() {
  if (!needProject()) return;
  await flushSave();
  await refreshGit();
  if (!S.git?.remote) return ghCreateDialog();
  if (!(await ghReady())) return;
  const ch = S.git.changes;
  dialog({
    title: 'Enviar para o GitHub', width: 520,
    body: `<div>Repositório: <b>${esc(S.git.github || S.git.remote)}</b> (ramo ${esc(S.git.branch)})</div>
      ${ch.length ? `<div>Arquivos alterados (${ch.length}):</div><div class="changes">${ch.map((c) => `${esc(c.code.padEnd(2))} ${esc(c.file)}`).join('<br>')}</div>` : `<div class="hint">Nenhuma alteração nova${S.git.ahead ? `; ${S.git.ahead} versão(ões) aguardando envio` : ''}.</div>`}
      <div>Mensagem da versão:</div><textarea id="gp-msg" rows="3">Atualização feita no Editor</textarea>`,
    buttons: [
      { label: 'Enviar', primary: true, run: (d) => {
        flash('Enviando para o GitHub...', 60000);
        call('git:push', { root: S.root, message: d.$('#gp-msg').value.trim() || 'Atualização feita no Editor' })
          .then(() => { flash('Projeto enviado para o GitHub'); refreshGit(); })
          .catch((e) => { flash(''); alertBox('Enviar para o GitHub', e.message); refreshGit(); });
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
export async function ghImportDialog() {
  if (!(await ghReady())) return;
  let repos = [];
  dialog({
    title: 'Importar do GitHub', width: 560,
    body: `<div style="display:flex;gap:8px"><input type="text" id="gi-q" placeholder="Filtrar repositórios..." style="flex:1"><select id="gi-acc" title="Conta"><option value="">Todas as contas</option></select></div>
      <div class="gh-list" id="gi-list"><div class="hint" style="padding:10px">Carregando repositórios...</div></div>
      <div>Ou cole o endereço de qualquer repositório:</div><input type="text" id="gi-url" placeholder="https://github.com/usuario/repositorio">
      <div class="hint">Não encontrou? Talvez ele esteja em outra conta: <a href="#" id="gi-accounts">gerenciar contas do GitHub</a>.</div>`,
    onOpen: async (d) => {
      let chosenAccount = '';
      const render = () => {
        const q = d.$('#gi-q').value.toLowerCase();
        const acc = d.$('#gi-acc').value;
        d.$('#gi-list').innerHTML = repos.filter((r) => r.nameWithOwner.toLowerCase().includes(q) && (!acc || r.account === acc))
          .map((r) => `<button class="gh-item" data-url="${esc(r.url)}" data-account="${esc(r.account)}">${esc(r.nameWithOwner)} ${r.isPrivate ? '🔒' : ''}<small>${[r.description, `conta ${r.account}`, `atualizado em ${new Date(r.updatedAt).toLocaleDateString('pt-BR')}`].filter(Boolean).map(esc).join(' · ')}</small></button>`).join('') || '<div class="hint" style="padding:10px">Nenhum repositório.</div>';
      };
      try {
        repos = await call('git:repos');
        const accs = [...new Set(repos.map((r) => r.account))];
        const info = await call('git:accounts', {});
        d.$('#gi-acc').innerHTML += info.accounts.map((a) => `<option value="${esc(a.login)}">${esc(a.login)} (${repos.filter((r) => r.account === a.login).length})</option>`).join('');
        if (accs.length <= 1 && info.accounts.length <= 1) d.$('#gi-acc').hidden = true;
        render();
      } catch (e) { d.$('#gi-list').innerHTML = `<div class="hint" style="padding:10px">${esc(e.message)}</div>`; }
      d.$('#gi-q').addEventListener('input', render);
      d.$('#gi-acc').addEventListener('change', render);
      d.$('#gi-accounts').addEventListener('click', (e) => { e.preventDefault(); d.close(); ghAccountDialog(); });
      d.$('#gi-url').addEventListener('input', () => { chosenAccount = ''; d.el.dataset.account = ''; });
      d.$('#gi-list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-url]');
        if (!b) return;
        d.$$('.gh-item').forEach((x) => x.classList.toggle('sel', x === b));
        d.$('#gi-url').value = b.dataset.url;
        chosenAccount = b.dataset.account;
        d.el.dataset.account = chosenAccount;
      });
      d.$('#gi-list').addEventListener('dblclick', (e) => { if (e.target.closest('[data-url]')) d.el.querySelector('.btn.primary').click(); });
    },
    buttons: [
      { label: 'Importar', primary: true, run: (d) => {
        const url = normalizeRepoUrl(d.$('#gi-url').value);
        if (!url) return false;
        const name = url.replace(/\.git$/, '').split('/').pop();
        flash('Baixando o repositório do GitHub...', 120000);
        call('git:clone', { url, name, account: d.el.dataset.account || undefined })
          .then((root) => { closeBackstage(); return openProject(root); })
          .then(() => { flash('Projeto importado do GitHub'); refreshGit(); })
          .catch((e) => { flash(''); alertBox('Importar do GitHub', e.message); });
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

// ---------- novo projeto / cópia ----------
export function newProjectDialog(template = 'blank') {
  dialog({
    title: template === 'example' ? 'Novo Projeto de Exemplo' : 'Novo Projeto em Branco', width: 420,
    body: '<div>Nome do projeto:</div><input type="text" id="np-name" value="Meu projeto"><div class="hint" id="np-hint"></div>',
    onOpen: (d) => call('latex:projects-dir').then((dir) => (d.$('#np-hint').textContent = `Será criado em ${dir}`)),
    buttons: [
      { label: 'Criar', primary: true, run: (d) => {
        const name = d.$('#np-name').value.trim() || 'Meu projeto';
        call('latex:create', { template, name }).then((root) => { closeBackstage(); return openProject(root); }).then(refreshGit).catch(fail('Novo projeto'));
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
// ---------- modo do editor: Código | Visual ----------
export function setViewMode(mode) {
  ed().setOption('visual', mode === 'visual');
  document.querySelectorAll('#viewMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  try { localStorage.setItem('latex-mode', mode); } catch { /* indisponível */ }
}

// ---------- excluir projeto ----------
export function deleteProjectDialog(root, name) {
  dialog({
    title: 'Excluir Projeto', width: 460,
    body: `<div style="line-height:1.5">Excluir o projeto <b>${esc(name || root)}</b> e todos os seus arquivos?<br><small style="color:#616161">${esc(root)}</small><br><br><b>Esta ação não pode ser desfeita aqui.</b> A pasta será movida para a Lixeira do sistema e o projeto sairá da lista de recentes.</div>`,
    buttons: [
      { label: 'Excluir projeto', primary: true, run: async () => {
        try {
          if (S.root === root) { await flushSave(); clearProject(); }
          await call('latex:delete-project', { path: root });
          flash('Projeto movido para a Lixeira');
          if (!S.root) openBackstage('home'); else if (!$('backstage').hidden) showBs('home');
        } catch (e) { alertBox('Excluir projeto', e.message); }
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
function copyProject() {
  if (!needProject()) return;
  textDialog('Fazer uma Cópia', 'Nome da cópia:', `${S.name} (cópia)`, (name) => flushSave().then(() => call('latex:copy', { root: S.root, name })).then((root) => { closeBackstage(); return openProject(root); }).then(refreshGit).catch(fail('Copiar projeto')));
}
export async function openFolder() {
  const dir = await call('latex:pick-folder').catch(fail('Abrir'));
  if (dir) { closeBackstage(); await openProject(dir).catch(fail('Abrir projeto')); refreshGit(); }
}
export async function importZip() {
  const dir = await call('latex:import-zip').catch(fail('Enviar projeto'));
  if (dir) { closeBackstage(); await openProject(dir).catch(fail('Abrir projeto')); refreshGit(); }
}

// ---------- Arquivo (backstage) ----------
export function openBackstage(pane = 'home') {
  $('backstage').hidden = false;
  showBs(pane);
}
export function closeBackstage() {
  if (!S.root) return; // sem projeto aberto, a tela Arquivo é a tela inicial
  $('backstage').hidden = true;
  ed().view.focus();
}
// cartões compactos: ícone + título + descrição (sem a miniatura de página inteira)
const tile = (act, title, sub, glyph) => `<button class="bs-tile bs-card" data-do="${act}"><span class="bc-ico">${glyph}</span><span class="bc-txt"><b>${title}</b><small>${sub}</small></span></button>`;
const TEX = '<i data-icon="latexApp" style="width:30px;height:30px"></i>';
async function showBs(pane) {
  document.querySelectorAll('#backstage [data-bs]').forEach((b) => b.classList.toggle('active', b.dataset.bs === pane));
  const c = $('bsContent');
  const tiles = `<div class="bs-tiles">${tile('blank', 'Projeto em branco', 'main.tex com o básico', TEX)}${tile('example', 'Projeto de exemplo', 'Equações, tabela e bibliografia', TEX)}${tile('github', 'Importar do GitHub', 'Clonar um repositório', '<i data-icon="open" style="width:26px;height:26px"></i>')}${tile('zip', 'Enviar projeto', 'A partir de um .zip', '<i data-icon="rowAbove" style="width:26px;height:26px"></i>')}${tile('folder', 'Abrir pasta', 'Projeto que já está no PC', '<i data-icon="open" style="width:26px;height:26px"></i>')}</div>`;
  const recents = async () => {
    const list = await call('latex:recent').catch(() => []);
    return list.length ? list.map((r) => `<div class="bs-row" style="display:flex;gap:6px;align-items:center;width:min(700px,100%)"><button class="bs-big" data-root="${esc(r.root)}" style="flex:1;min-width:0"><i data-icon="latexApp" style="width:34px;height:34px;flex:none"></i><span><b>${esc(r.name)}</b><br><small style="color:#616161">${esc(r.root)}</small></span></button><button class="btn" data-del-root="${esc(r.root)}" data-del-name="${esc(r.name)}" title="Excluir este projeto (vai para a Lixeira)">Excluir</button></div>`).join('') : '<div style="color:#616161">Nenhum projeto recente.</div>';
  };
  const h = new Date().getHours();
  if (pane === 'home') c.innerHTML = `<h1>${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}</h1><h2>Novo projeto LaTeX</h2>${tiles}<h2>Projetos recentes</h2>${await recents()}`;
  else if (pane === 'new') c.innerHTML = `<h1>Novo Projeto</h1>${tiles}`;
  else if (pane === 'open') c.innerHTML = `<h1>Abrir</h1><button class="bs-big" data-do="folder"><i data-icon="open"></i>Procurar pasta...</button><h2>Projetos recentes</h2>${await recents()}`;
  else if (!S.root) c.innerHTML = '<h1>Nenhum projeto aberto</h1><div style="color:#616161">Crie ou abra um projeto na Página Inicial.</div>';
  else if (pane === 'info') {
    const wc = await call('latex:wordcount', { root: S.root, main: S.settings.main }).catch(() => null);
    await refreshGit();
    c.innerHTML = `<h1>Informações</h1><h2>${esc(S.name)}</h2><div style="color:#616161;margin-bottom:18px">${esc(S.root)}</div><div class="bs-props">
      <div>Documento principal</div><div>${esc(S.settings.main || '—')}</div><div>Compilador</div><div>${ENGINE_NAMES[S.settings.engine]}</div>
      <div>Arquivos</div><div>${projectFiles().length}</div><div>Páginas do PDF</div><div>${S.pdf.pageCount || '—'}</div>
      <div>Palavras</div><div>${wc ? (wc.words + wc.headers + wc.captions).toLocaleString('pt-BR') : '—'}</div>
      <div>GitHub</div><div>${S.git?.repo ? esc(S.git.github || S.git.remote || 'repositório local') : 'não vinculado'}</div></div>
      <h2>Pasta</h2><button class="bs-big" data-do="showFolder"><i data-icon="open"></i>Abrir pasta do projeto no Explorador</button><h2>Excluir</h2><button class="bs-big" data-do="delete-project"><i data-icon="deleteTable"></i><span><b>Excluir este projeto...</b><br><small style="color:#616161">Move a pasta para a Lixeira</small></span></button>`;
  } else if (pane === 'download') {
    c.innerHTML = '<h1>Baixar</h1><button class="bs-big" data-do="pdf"><i data-icon="pdf"></i><span><b>PDF</b><br><small style="color:#616161">O documento compilado</small></span></button><button class="bs-big" data-do="zip-out"><i data-icon="open"></i><span><b>Código-fonte (.zip)</b><br><small style="color:#616161">Todos os arquivos do projeto</small></span></button>';
  } else if (pane === 'github') {
    await refreshGit();
    const g = S.git;
    c.innerHTML = `<h1>GitHub</h1><button class="bs-big" data-do="gh-hub"><i data-icon="rowAbove"></i><span><b>Enviar e receber (painel do GitHub)</b><br><small style="color:#616161">Conectar, escolher ou criar o repositório, enviar alterações e receber atualizações</small></span></button><div style="margin:16px 0">${g?.repo ? `Vinculado a <b>${esc(g.github || g.remote || 'repositório local')}</b> · ramo ${esc(g.branch)} · ${g.changes.length} alteração(ões)` : 'Este projeto ainda não está no GitHub.'}</div>
      ${g?.remote ? '<button class="bs-big" data-do="gh-pull"><i data-icon="rowBelow"></i>Puxar alterações do GitHub</button><button class="bs-big" data-do="gh-push"><i data-icon="rowAbove"></i>Enviar alterações para o GitHub</button><button class="bs-big" data-do="gh-open"><i data-icon="webLayout"></i>Abrir no GitHub</button>'
        : '<button class="bs-big" data-do="gh-create"><i data-icon="plus"></i>Criar um repositório no GitHub</button><button class="bs-big" data-do="gh-link"><i data-icon="link"></i>Vincular a um repositório existente</button>'}
      <button class="bs-big" data-do="gh-account"><i data-icon="keyboard"></i>Conta do GitHub</button>`;
  }
  hydrateIcons(c);
}

// ---------- atalhos ----------
const KEYS = [
  ['Recompilar', 'Ctrl+S / Ctrl+Enter'], ['Negrito \\textbf', 'Ctrl+B'], ['Itálico \\textit', 'Ctrl+I'], ['Comentar linhas', 'Ctrl+/'],
  ['Localizar / substituir no arquivo', 'Ctrl+F'], ['Localizar no projeto', 'Ctrl+Shift+F'], ['Ir para linha', 'Ctrl+G'], ['Autocompletar', 'Ctrl+Espaço'],
  ['Desfazer / Refazer', 'Ctrl+Z / Ctrl+Y'], ['Recolher trecho', 'Ctrl+Shift+['], ['Expandir trecho', 'Ctrl+Shift+]'], ['Indentar', 'Tab / Shift+Tab'],
  ['Código → PDF', 'Ctrl+Shift+J'], ['PDF → Código', 'Clique duplo no PDF'], ['Zoom do PDF', 'Ctrl+roda do mouse'], ['Várias seleções', 'Alt+clique'],
];
function shortcutsDialog() {
  dialog({ title: 'Atalhos de Teclado (LaTeX)', width: 620, body: `<div class="keys">${KEYS.map(([a, k]) => `<div><span>${esc(a)}</span><kbd>${esc(k)}</kbd></div>`).join('')}</div>`, buttons: [{ label: 'Fechar', primary: true, cancel: true }] });
}

// ---------- ligação com o DOM ----------
export function selectTab(name) {
  if (name === 'file') { openBackstage(S.root ? 'info' : 'home'); return; }
  shellSelect(name);
  if (name === 'github') refreshGit();
}
export function initUI() {
  document.querySelector('#tabs [data-tab="github"]')?.addEventListener('click', () => refreshGit());
  document.addEventListener('mousedown', (e) => {
    if (e.target instanceof Element && e.target.closest('#ribbon button, #titlebar button, #statusbar button, #pdfBar button, .menu button')) e.preventDefault();
  });
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest('[data-close]')) { showPane('cm'); ed().view.focus(); return; }
    const b = e.target.closest('[data-act], [data-menu]');
    if (!b || b.closest('.dialog')) return;
    if (b.dataset.menu) {
      if (menuOpenFor(b)) { closeMenu(); return; }
      menus[b.dataset.menu]?.(b);
      return;
    }
    if (b.dataset.act === 'presentMenu' && menuOpenFor(b)) { closeMenu(); return; } // segundo clique fecha o menu em vez de reabrir
    const fn = actions[b.dataset.act];
    if (fn) { closeMenu(); fn(); }
  });
  $('bsContent').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del-root]');
    if (del) { deleteProjectDialog(del.dataset.delRoot, del.dataset.delName); return; }
    const b = e.target.closest('[data-do], [data-root]');
    if (!b) return;
    if (b.dataset.root) { closeBackstage(); $('backstage').hidden = true; openProject(b.dataset.root).then(refreshGit).catch(fail('Abrir projeto')); return; }
    const k = b.dataset.do;
    const acts = {
      blank: () => newProjectDialog('blank'), example: () => newProjectDialog('example'), github: ghImportDialog, zip: importZip, folder: openFolder,
      pdf: actions.downloadPdf, 'zip-out': () => call('latex:save-zip', { root: S.root }).then((p) => p && flash(`ZIP salvo em ${p}`)).catch(fail('Baixar')),
      showFolder: () => call('latex:show-folder', { root: S.root }),
      'delete-project': actions.deleteProject,
      'gh-pull': () => { closeBackstage(); ghHub(); }, 'gh-push': () => { closeBackstage(); ghHub(); }, 'gh-hub': () => { closeBackstage(); ghHub(); }, 'gh-open': actions.ghOpen,
      'gh-create': () => { closeBackstage(); ghCreateDialog(); }, 'gh-link': () => { closeBackstage(); ghLinkDialog(); }, 'gh-account': () => ghAccountDialog(),
    };
    acts[k]?.();
  });
  document.querySelector('#backstage .bs-nav').addEventListener('click', (e) => { const b = e.target.closest('[data-bs]'); if (b) showBs(b.dataset.bs); });

  // configurações na faixa
  const toggleAuto = () => setSettings({ autoCompile: !S.settings.autoCompile });
  $('autoCompile').addEventListener('click', toggleAuto);
  $('autoCompile2').addEventListener('change', toggleAuto);
  $('haltOnError').addEventListener('change', (e) => setSettings({ haltOnError: e.target.checked }));
  $('engine').addEventListener('change', (e) => setSettings({ engine: e.target.value }).then(compile));
  $('pdfLinks').addEventListener('change', (e) => setSettings({ links: e.target.value }).then(compile));
  $('viewMode').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) setViewMode(b.dataset.mode); });
  $('mainFile').addEventListener('change', (e) => setSettings({ main: e.target.value }).then(compile));
  $('showSidebar').addEventListener('change', (e) => { document.body.classList.toggle('no-side', !e.target.checked); $('app').querySelector('[data-act="toggleSidebar"]')?.classList.toggle('on', e.target.checked); savePref('sidebar', e.target.checked ? '1' : '0'); ed().view.requestMeasure(); });
  $('optComplete').addEventListener('change', (e) => ed().setOption('complete', e.target.checked));
  $('optBrackets').addEventListener('change', (e) => ed().setOption('brackets', e.target.checked));
  const savePref = (k, v) => { try { localStorage.setItem(`latex-${k}`, v); } catch { /* indisponível */ } };
  const pref = (k, d) => { try { return localStorage.getItem(`latex-${k}`) || d; } catch { return d; } };
  const applyFont = (v) => { document.body.style.setProperty('--edfont', `${v}px`); $('edFont').value = v; ed().view.requestMeasure(); };
  const applyTheme = (v) => { document.body.classList.toggle('ed-dark', v === 'dark'); $('edTheme').value = v; ed().setTheme(v === 'dark'); };
  $('edFont').addEventListener('change', (e) => { applyFont(e.target.value); savePref('font', e.target.value); });
  $('edTheme').addEventListener('change', (e) => { applyTheme(e.target.value); savePref('theme', e.target.value); });
  if (pref('sidebar', '1') === '0') { $('showSidebar').checked = false; document.body.classList.add('no-side'); }
  for (const [k, v] of [['side', '--side'], ['pdfw', '--pdfw']]) { const w = pref(`w-${k}`, ''); if (w) document.body.style.setProperty(v, w); }
  applyFont(pref('font', '14'));
  applyTheme(pref('theme', 'light'));
  setViewMode(pref('mode', 'code'));
  $('sbPos').addEventListener('click', actions.gotoLine);
  $('sbCompile').addEventListener('click', () => toggleLogs(true));
  $('sbGit').addEventListener('click', () => ghHub());
  $('sbEngine').addEventListener('click', (e) => (menuOpenFor(e.currentTarget) ? closeMenu() : menus.compileOpts(e.currentTarget)));
  $('zoom').addEventListener('input', (e) => S.pdf.setScale(e.target.value / 100));
  on('compiled', () => { if (S.git) setTimeout(refreshGit, 300); });
  on('saved', () => { clearTimeout(refreshGit.t); refreshGit.t = setTimeout(refreshGit, 4000); });
  renderLogs();
}
