// Testa a compilação LaTeX (bibliografia, erros com linha, SyncTeX nos dois sentidos).
// Uso: node scripts/latex-test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { compile, forward, backward } = require('../latex/compile');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'latex-teste-'));
const w = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
w('main.tex', String.raw`\documentclass{article}
\usepackage[brazilian]{babel}
\begin{document}
\section{Introdução}
Texto com citação \cite{knuth}. Veja a Seção~\ref{sec:b}.
\input{capitulos/b}
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`);
w('capitulos/b.tex', String.raw`\section{Segunda}\label{sec:b}
Equação $E = mc^2$.
`);
w('refs.bib', '@book{knuth, author={Donald Knuth}, title={The TeXbook}, year={1984}, publisher={Addison-Wesley}}\n');

(async () => {
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  let r = await compile(dir, 'main.tex', 'pdflatex');
  check(r.ok && r.pdf, `compilação falhou: ${JSON.stringify(r.problems.slice(0, 3))}`);
  const aux = fs.readFileSync(path.join(dir, '.saida-latex', 'main.aux'), 'latin1');
  check(/\\bibcite\{knuth\}/.test(aux), 'BibTeX não resolveu a citação');
  check(!r.problems.some((p) => /undefined/i.test(p.message)), `referências indefinidas: ${r.problems.map((p) => p.message).join(' | ')}`);
  console.log(`ok: ${r.seconds}s, ${r.problems.length} avisos`);

  // SyncTeX: linha 2 de capitulos/b.tex -> PDF -> volta ao mesmo arquivo/linha
  const f = await forward(dir, 'main.tex', 'capitulos/b.tex', 2);
  check(f && f.page === 1, `SyncTeX código->PDF: ${JSON.stringify(f)}`);
  if (f) {
    const b = await backward(dir, 'main.tex', f.page, f.x, f.y - 1);
    check(b && b.file === 'capitulos/b.tex' && b.line === 2, `SyncTeX PDF->código: ${JSON.stringify(b)}`);
  }

  // erro proposital no arquivo incluído: deve vir com arquivo e linha
  w('capitulos/b.tex', String.raw`\section{Segunda}\label{sec:b}
Equação $E = mc^2$ e \comandoinexistente.
`);
  r = await compile(dir, 'main.tex', 'pdflatex');
  const err = r.problems.find((p) => p.type === 'error');
  check(err && err.file === 'capitulos/b.tex' && err.line === 2 && /Undefined control sequence/.test(err.message), `erro: ${JSON.stringify(err)}`);

  // log com caminho longo quebrado em 79 colunas no meio do número da linha
  const { parseLog } = require('../latex/compile');
  const wrapped = parseLog('C:/Users/eddie/AppData/Local/Temp/editor-smoke-latex/Teste Smoke (7)/main.tex:2\n0: Undefined control sequence.\nl.20  \\foo\n', 'C:/Users/eddie/AppData/Local/Temp/editor-smoke-latex/Teste Smoke (7)');
  check(wrapped[0] && wrapped[0].line === 20 && wrapped[0].file === 'main.tex', `log quebrado: ${JSON.stringify(wrapped)}`);

  // XeLaTeX
  r = await compile(dir, 'main.tex', 'xelatex');
  check(r.pdf, 'XeLaTeX não gerou PDF');

  fs.rmSync(dir, { recursive: true, force: true });
  if (errors.length) { console.error('FALHOU:\n - ' + errors.join('\n - ')); process.exit(1); }
  console.log('LATEX OK');
})();
