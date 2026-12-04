// Compila com o Tectonic embutido (precisa de internet na primeira vez): citações (BibTeX) + tabela.
// Uso: node scripts/tectonic-test.js
process.env.EDITOR_LATEX_ENGINE = 'tectonic';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { compile } = require('../latex/compile');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tect-teste-'));
fs.writeFileSync(path.join(dir, 'main.tex'), String.raw`\documentclass{article}
\usepackage[utf8]{inputenc}
\usepackage{booktabs}
\begin{document}
Citacao \cite{knuth}.
\begin{table}[h]\centering
\begin{tabular}{lr}\toprule Item & Valor\\ \midrule A & 1\\ B & 2\\ \bottomrule\end{tabular}
\caption{Tabela}\end{table}
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
`);
fs.writeFileSync(path.join(dir, 'refs.bib'), '@book{knuth, author={Donald Knuth}, title={The TeXbook}, year={1984}, publisher={Addison-Wesley}}\n');
compile(dir, 'main.tex', 'pdflatex').then((r) => {
  const bbl = fs.existsSync(path.join(dir, '.saida-latex', 'main.bbl')) ? fs.readFileSync(path.join(dir, '.saida-latex', 'main.bbl'), 'latin1') : '';
  const ok = r.ok && r.engine === 'tectonic' && /Knuth/.test(bbl) && fs.statSync(r.pdf).size > 5000;
  console.log(ok ? `tectonic-test OK (${r.seconds}s, pdf ${fs.statSync(r.pdf).size} bytes)` : 'FALHOU ' + JSON.stringify(r.problems) + r.transcript.slice(-500));
  process.exit(ok ? 0 : 1);
});
