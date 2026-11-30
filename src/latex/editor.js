// Editor de código LaTeX (CodeMirror 6) com autocompletar, dobra, erros e ortografia.
import { EditorState, EditorSelection, Compartment, StateEffect, StateField } from '@codemirror/state';
import { EditorView, ViewPlugin, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor, rectangularSelection, crosshairCursor, highlightSpecialChars, Decoration } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { StreamLanguage, syntaxHighlighting, HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentOnInput, foldService, indentUnit } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, snippetCompletion, startCompletion, closeCompletion } from '@codemirror/autocomplete';
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import { tags as t } from '@lezer/highlight';
import { visualExtension, mathPreview } from './visual.js';

// ---------- cores (claro inspirado no Word; escuro estilo VS Code) ----------
const light = HighlightStyle.define([
  { tag: t.tagName, color: 'var(--accent, #185abd)' },
  { tag: t.keyword, color: '#8e24aa' },
  { tag: [t.atom, t.number], color: '#b45309' },
  { tag: t.comment, color: '#6a8759', fontStyle: 'italic' },
  { tag: t.bracket, color: '#5f6368' },
  { tag: [t.special(t.variableName), t.variableName], color: '#0f766e' },
  { tag: t.string, color: '#a31515' },
  { tag: t.invalid, color: '#c42b1c' },
]);
const dark = HighlightStyle.define([
  { tag: t.tagName, color: '#569cd6' },
  { tag: t.keyword, color: '#c586c0' },
  { tag: [t.atom, t.number], color: '#d7ba7d' },
  { tag: t.comment, color: '#6a9955', fontStyle: 'italic' },
  { tag: t.bracket, color: '#9aa0a6' },
  { tag: [t.special(t.variableName), t.variableName], color: '#4ec9b0' },
  { tag: t.string, color: '#ce9178' },
  { tag: t.invalid, color: '#f48771' },
]);

// ---------- dados para o autocompletar ----------
const ENVS = ['document', 'abstract', 'itemize', 'enumerate', 'description', 'equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'split', 'cases', 'matrix', 'pmatrix', 'bmatrix', 'vmatrix', 'figure', 'figure*', 'table', 'table*', 'tabular', 'tabularx', 'longtable', 'center', 'flushleft', 'flushright', 'quote', 'quotation', 'verbatim', 'lstlisting', 'minted', 'minipage', 'theorem', 'lemma', 'proof', 'definition', 'corollary', 'remark', 'example', 'frame', 'block', 'columns', 'column', 'tikzpicture', 'thebibliography', 'appendix', 'subfigure', 'wrapfigure'];
const ENV_BODY = {
  itemize: '\t\\item ${}', enumerate: '\t\\item ${}', description: '\t\\item[${termo}] ${}',
  figure: '\t\\centering\n\t\\includegraphics[width=0.8\\textwidth]{${arquivo}}\n\t\\caption{${legenda}}\n\t\\label{fig:${rotulo}}',
  table: '\t\\centering\n\t\\begin{tabular}{${ll}}\n\t\t${}\n\t\\end{tabular}\n\t\\caption{${legenda}}\n\t\\label{tab:${rotulo}}',
  tabular: '\t${} \\\\', equation: '\t${}', 'align*': '\t${} &= ${} \\\\', align: '\t${} &= ${} \\\\', frame: '\t\\frametitle{${título}}\n\t${}',
};
const CMDS = [
  ['section', '{${}}'], ['subsection', '{${}}'], ['subsubsection', '{${}}'], ['chapter', '{${}}'], ['part', '{${}}'], ['paragraph', '{${}}'], ['section*', '{${}}'],
  ['textbf', '{${}}'], ['textit', '{${}}'], ['underline', '{${}}'], ['emph', '{${}}'], ['texttt', '{${}}'], ['textsc', '{${}}'], ['textsf', '{${}}'], ['textrm', '{${}}'], ['textcolor', '{${cor}}{${}}'],
  ['label', '{${}}'], ['ref', '{${}}'], ['eqref', '{${}}'], ['pageref', '{${}}'], ['autoref', '{${}}'], ['cref', '{${}}'],
  ['cite', '{${}}'], ['citep', '{${}}'], ['citet', '{${}}'], ['parencite', '{${}}'], ['textcite', '{${}}'], ['autocite', '{${}}'], ['footnote', '{${}}'],
  ['includegraphics', '[width=${0.8}\\textwidth]{${}}'], ['input', '{${}}'], ['include', '{${}}'], ['usepackage', '{${}}'], ['documentclass', '[${12pt}]{${article}}'],
  ['caption', '{${}}'], ['item', ' ${}'], ['url', '{${}}'], ['href', '{${url}}{${texto}}'], ['title', '{${}}'], ['author', '{${}}'], ['date', '{${\\today}}'], ['maketitle', ''], ['tableofcontents', ''],
  ['listoffigures', ''], ['listoftables', ''], ['newpage', ''], ['clearpage', ''], ['noindent', ''], ['centering', ''], ['today', ''], ['LaTeX', '{}'], ['TeX', '{}'],
  ['bibliography', '{${}}'], ['bibliographystyle', '{${plain}}'], ['addbibresource', '{${}}'], ['printbibliography', ''],
  ['frac', '{${}}{${}}'], ['dfrac', '{${}}{${}}'], ['sqrt', '{${}}'], ['sum', '_{${i=1}}^{${n}}'], ['prod', '_{${}}^{${}}'], ['int', '_{${a}}^{${b}}'], ['lim', '_{${x \\to \\infty}}'], ['mathbb', '{${R}}'], ['mathcal', '{${}}'],
  ['mathbf', '{${}}'], ['mathrm', '{${}}'], ['text', '{${}}'], ['left', '( ${} \\right)'], ['vec', '{${}}'], ['hat', '{${}}'], ['bar', '{${}}'], ['overline', '{${}}'], ['partial', ''], ['infty', ''], ['cdot', ''], ['times', ''],
  ['alpha', ''], ['beta', ''], ['gamma', ''], ['delta', ''], ['epsilon', ''], ['varepsilon', ''], ['theta', ''], ['lambda', ''], ['mu', ''], ['pi', ''], ['sigma', ''], ['phi', ''], ['omega', ''], ['Delta', ''], ['Omega', ''], ['Sigma', ''],
  ['leq', ''], ['geq', ''], ['neq', ''], ['approx', ''], ['equiv', ''], ['rightarrow', ''], ['Rightarrow', ''], ['leftrightarrow', ''], ['in', ''], ['subseteq', ''], ['forall', ''], ['exists', ''], ['ldots', ''], ['cdots', ''],
  ['hspace', '{${1cm}}'], ['vspace', '{${1cm}}'], ['newcommand', '{\\${nome}}[${1}]{${}}'], ['renewcommand', '{\\${nome}}{${}}'], ['hline', ''], ['toprule', ''], ['midrule', ''], ['bottomrule', ''], ['multicolumn', '{${2}}{${c}}{${}}'],
  ['small', ''], ['large', ''], ['Large', ''], ['footnotesize', ''], ['tiny', ''], ['huge', ''], ['normalsize', ''], ['appendix', ''], ['linewidth', ''], ['textwidth', ''],
];
const PACKAGES = ['amsmath', 'amssymb', 'amsthm', 'graphicx', 'hyperref', 'xcolor', 'geometry', 'babel', 'fontenc', 'inputenc', 'lmodern', 'booktabs', 'tabularx', 'longtable', 'multirow', 'array', 'caption', 'subcaption', 'float', 'wrapfig', 'tikz', 'pgfplots', 'listings', 'minted', 'biblatex', 'natbib', 'cleveref', 'siunitx', 'enumitem', 'fancyhdr', 'setspace', 'parskip', 'microtype', 'csquotes', 'xparse', 'mathtools', 'physics', 'algorithm2e', 'algorithmic', 'url', 'titlesec', 'tocloft', 'appendix', 'glossaries', 'makeidx', 'abntex2cite', 'indentfirst', 'lipsum', 'blindtext', 'fontspec', 'unicode-math', 'pdfpages', 'xspace', 'calc', 'ifthen', 'etoolbox', 'chemformula', 'mhchem', 'todonotes', 'svg'];

export function makeCompletions(getProject) {
  const cmd = CMDS.map(([name, rest]) => snippetCompletion(`\\${name}${rest.replace(/\$\{\}/g, '${}')}`, { label: `\\${name}`, type: 'keyword' }));
  const begin = ENVS.map((env) => snippetCompletion(`\\begin{${env}}\n${ENV_BODY[env] || '\t${}'}\n\\end{${env}}`, { label: `\\begin{${env}}`, type: 'class', detail: 'ambiente', boost: -1 }));
  return (ctx) => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const p = getProject();
    // argumento de comando: \ref{..., \cite{a,b..., \begin{..., \usepackage{..., \includegraphics{...
    const arg = before.match(/\\([a-zA-Z]+\*?)(?:\[[^\]]*\])?\{([^{}]*)$/);
    if (arg) {
      const name = arg[1];
      const typed = arg[2].split(',').pop();
      const from = ctx.pos - typed.length;
      let options = null;
      if (/^(begin|end)$/.test(name)) options = ENVS.map((e) => ({ label: e, type: 'class' }));
      else if (/^(ref|eqref|pageref|autoref|cref|Cref|nameref)$/.test(name)) options = (p.labels || []).map((l) => ({ label: l, type: 'variable' }));
      else if (/cite/i.test(name)) options = (p.cites || []).map((c) => ({ label: c.key, type: 'text', detail: c.author.slice(0, 40), info: c.title }));
      else if (name === 'usepackage' || name === 'RequirePackage') options = PACKAGES.map((x) => ({ label: x, type: 'namespace' }));
      else if (/^(input|include|subfile)$/.test(name)) options = (p.files || []).filter((f) => /\.tex$/i.test(f)).map((f) => ({ label: f.replace(/\.tex$/i, ''), type: 'constant' }));
      else if (name === 'includegraphics') options = (p.files || []).filter((f) => /\.(png|jpe?g|pdf|eps|svg)$/i.test(f)).map((f) => ({ label: f, type: 'constant' }));
      else if (/^(bibliography|addbibresource)$/.test(name)) options = (p.files || []).filter((f) => /\.bib$/i.test(f)).map((f) => ({ label: name === 'bibliography' ? f.replace(/\.bib$/i, '') : f, type: 'constant' }));
      if (options) return { from, options, validFor: /^[^,{}]*$/ };
    }
    const word = ctx.matchBefore(/\\[a-zA-Z@*]*/);
    if (!word || (word.from === word.to && !ctx.explicit)) return null;
    return { from: word.from, options: [...cmd, ...begin], validFor: /^\\[a-zA-Z@*]*$/ };
  };
}

// ---------- dobra: ambientes \begin...\end e seções ----------
const LEVELS = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5 };
const latexFold = foldService.of((state, from) => {
  const line = state.doc.lineAt(from);
  const env = line.text.match(/\\begin\{([^}]+)\}/);
  if (env) {
    let depth = 0;
    for (let n = line.number; n <= state.doc.lines; n++) {
      const l = state.doc.line(n).text;
      for (const m of l.matchAll(/\\(begin|end)\{([^}]+)\}/g)) {
        if (m[2] !== env[1]) continue;
        depth += m[1] === 'begin' ? 1 : -1;
        if (depth === 0) {
          const to = state.doc.line(n).from - 1;
          return n > line.number && to > line.to ? { from: line.to, to } : null;
        }
      }
    }
    return null;
  }
  const sec = line.text.match(/^\s*\\(part|chapter|section|subsection|subsubsection|paragraph)\*?[[{]/);
  if (sec) {
    const lvl = LEVELS[sec[1]];
    let end = state.doc.lines;
    for (let n = line.number + 1; n <= state.doc.lines; n++) {
      const m = state.doc.line(n).text.match(/^\s*\\(part|chapter|section|subsection|subsubsection|paragraph)\*?[[{]|^\s*\\end\{document\}/);
      if (m && (!m[1] || LEVELS[m[1]] <= lvl)) { end = n - 1; break; }
    }
    if (end > line.number) return { from: line.to, to: state.doc.line(end).to };
  }
  return null;
});

// ---------- ortografia só no texto ----------
// Comandos, argumentos técnicos (rótulos, citações, arquivos, ambientes), matemática e comentários
// ficam fora do corretor ortográfico, como no Overleaf.
const noSpell = Decoration.mark({ attributes: { spellcheck: 'false' } });
const TECH_ARGS = /\\(?:begin|end|label|ref|eqref|pageref|autoref|cref|Cref|cite\w*|parencite|textcite|autocite|usepackage|documentclass|input|include|includegraphics|bibliography|bibliographystyle|addbibresource|url|href|newcommand|renewcommand|newenvironment|hypersetup|graphicspath|setlength|definecolor|textcolor|color)\*?(?:\[[^\]\n]*\])*\{[^}\n]*\}/g;
const SPELL_SKIP = [TECH_ARGS, /\\[a-zA-Z@]+\*?/g, /\$\$[\s\S]*?\$\$|\$[^$\n]*\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g, /(?<!\\)%.*$/gm];
function spellDecos(view) {
  const ranges = [];
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.doc.sliceString(from, to);
    for (const re of SPELL_SKIP) {
      re.lastIndex = 0;
      for (const m of text.matchAll(re)) if (m[0]) ranges.push([from + m.index, from + m.index + m[0].length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // junta sobreposições (o RangeSet exige faixas em ordem)
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return Decoration.set(merged.map(([a, b]) => noSpell.range(a, b)));
}
const spellPlugin = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = spellDecos(view); }
  update(u) { if (u.docChanged || u.viewportChanged) this.decorations = spellDecos(u.view); }
}, { decorations: (v) => v.decorations });

// ---------- destaque temporário de linha (SyncTeX PDF -> código) ----------
const flashLine = StateEffect.define();
const flashField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(flashLine)) deco = e.value == null ? Decoration.none : Decoration.set([Decoration.line({ class: 'cm-sync-line' }).range(e.value)]);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function createCodeEditor(parent, { onChange, onCursor, keys, getProject }) {
  const theme = new Compartment();
  const complete = new Compartment();
  const brackets = new Compartment();
  const lang = new Compartment();
  const spell = new Compartment();
  const visual = new Compartment();
  const completions = makeCompletions(getProject);
  const states = new Map();
  let current = null;

  const isTex = (file) => /.(tex|ltx|sty|cls)$/i.test(file);
  const extensions = (file) => [
    ...(isTex(file) ? [mathPreview] : []), visual.of([]),
    lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), foldGutter(), drawSelection(), dropCursor(),
    EditorState.allowMultipleSelections.of(true), indentOnInput(), bracketMatching(), rectangularSelection(), crosshairCursor(),
    highlightActiveLine(), highlightSelectionMatches(), search({ top: true }), lintGutter(), latexFold, flashField, spellPlugin,
    indentUnit.of('  '), EditorView.lineWrapping,
    lang.of(/\.(tex|sty|cls|ltx|dtx|bbx|cbx|tikz)$/i.test(file) ? StreamLanguage.define(stex) : []),
    theme.of(syntaxHighlighting(document.body.classList.contains('ed-dark') ? dark : light)),
    complete.of(autocompletion({ override: [completions], activateOnTyping: true, icons: false })),
    brackets.of(closeBrackets()),
    spell.of(EditorView.contentAttributes.of({ spellcheck: 'true', lang: 'pt-BR' })),
    keymap.of([...keys, ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) onChange(current, u.state.doc.toString());
      if (u.selectionSet || u.docChanged) onCursor(u.state);
    }),
  ];

  const view = new EditorView({ parent, state: EditorState.create({ doc: '', extensions: extensions('') }) });
  const opts = { complete: true, brackets: true, spell: true, visual: false };

  return {
    view,
    // abre um arquivo; o estado (texto + desfazer) de cada arquivo é mantido enquanto o projeto estiver aberto
    open(file, text) {
      if (current) states.set(current, view.state);
      let st = states.get(file);
      if (!st) st = EditorState.create({ doc: text, extensions: extensions(file) });
      else if (st.doc.toString() !== text) st = st.update({ changes: { from: 0, to: st.doc.length, insert: text } }).state; // mudou no disco
      current = file;
      view.setState(st);
      this.applyOptions();
      onCursor(view.state);
    },
    // texto de um arquivo mudou no disco (ex.: depois de puxar do GitHub)
    replaceIfOpen(file, text) {
      if (file === current) {
        if (view.state.doc.toString() !== text) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      } else states.delete(file);
    },
    forget(file) { states.delete(file); if (file === current) current = null; },
    // novo projeto: esquece textos e históricos de desfazer do projeto anterior
    reset() {
      states.clear();
      current = null;
      view.setState(EditorState.create({ doc: '', extensions: extensions('') }));
      this.applyOptions();
    },
    get file() { return current; },
    complete: () => startCompletion(view),
    closeComplete: () => closeCompletion(view),
    text: () => view.state.doc.toString(),
    gotoLine(line, flash = false) {
      const l = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, line)));
      view.dispatch({ selection: { anchor: l.from }, effects: [EditorView.scrollIntoView(l.from, { y: 'center' }), ...(flash ? [flashLine.of(l.from)] : [])] });
      view.focus();
      if (flash) setTimeout(() => view.dispatch({ effects: flashLine.of(null) }), 1600);
    },
    setProblems(problems) {
      const doc = view.state.doc;
      const diags = problems.filter((p) => p.file === current && p.line).map((p) => {
        const l = doc.line(Math.min(doc.lines, Math.max(1, p.line)));
        return { from: l.from, to: l.to, severity: p.type === 'error' ? 'error' : p.type === 'warning' ? 'warning' : 'info', message: p.message };
      });
      view.dispatch(setDiagnostics(view.state, diags));
    },
    // envolve a seleção: wrap('\\textbf{', '}')
    wrap(before, after = '', placeholder = '') {
      const tr = view.state.changeByRange((r) => {
        const sel = view.state.sliceDoc(r.from, r.to) || placeholder;
        return { changes: { from: r.from, to: r.to, insert: before + sel + after }, range: EditorSelection.range(r.from + before.length, r.from + before.length + sel.length) };
      });
      view.dispatch(view.state.update(tr, { scrollIntoView: true }));
      view.focus();
    },
    insert(text, cursorOffset = text.length) {
      const { from, to } = view.state.selection.main;
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + cursorOffset }, scrollIntoView: true });
      view.focus();
    },
    // linha inteira entre \begin{env} e \end{env}
    wrapEnv(env, body = '') {
      const { from, to } = view.state.selection.main;
      const sel = view.state.sliceDoc(from, to);
      const line = view.state.doc.lineAt(from);
      const indent = line.text.match(/^\s*/)[0];
      const inner = sel ? sel.split('\n').map((l) => `${indent}  ${l}`).join('\n') : `${indent}  ${body}`;
      const text = `\\begin{${env}}\n${inner}\n${indent}\\end{${env}}`;
      this.insert(text, sel ? text.length : `\\begin{${env}}\n${indent}  ${body}`.length);
    },
    setTheme(isDark) { view.dispatch({ effects: theme.reconfigure(syntaxHighlighting(isDark ? dark : light)) }); },
    get visual() { return opts.visual; },
    setOption(name, value) { opts[name] = value; this.applyOptions(); },
    applyOptions() {
      view.dispatch({ effects: [
        complete.reconfigure(opts.complete ? autocompletion({ override: [completions], icons: false }) : []),
        brackets.reconfigure(opts.brackets ? closeBrackets() : []),
        spell.reconfigure(EditorView.contentAttributes.of({ spellcheck: opts.spell ? 'true' : 'false', lang: 'pt-BR' })),
        visual.reconfigure(opts.visual && isTex(current || '') ? visualExtension : []),
        theme.reconfigure(syntaxHighlighting(document.body.classList.contains('ed-dark') ? dark : light)),
      ] });
    },
  };
}
