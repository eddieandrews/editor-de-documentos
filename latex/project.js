// Projetos LaTeX em pastas locais: árvore de arquivos, leitura/escrita segura, modelos, ZIP e contagem de palavras.
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { OUT } = require('./compile');

const IGNORE = new Set(['.git', OUT, 'node_modules', '.DS_Store']);
const TEXT = /\.(tex|bib|cls|sty|bst|bbx|cbx|txt|md|ltx|dtx|ins|cfg|def|tikz|csv|dat|lua|py|r|json|yml|yaml|gitignore|latexmkrc)$/i;
const AUX = /\.(aux|log|out|toc|lof|lot|fls|fdb_latexmk|synctex\.gz|bbl|blg|bcf|run\.xml|nav|snm|vrb|idx|ind|ilg|xdv)$/i;

// Caminho dentro do projeto; recusa qualquer tentativa de sair da pasta.
function safe(root, rel) {
  const abs = path.resolve(root, rel || '.');
  const r = path.resolve(root);
  if (abs !== r && !abs.startsWith(r + path.sep)) throw new Error('Caminho fora do projeto.');
  return abs;
}
const toRel = (root, abs) => path.relative(root, abs).split(path.sep).join('/');

function tree(root) {
  const out = [];
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name, 'pt-BR', { numeric: true }) : a.isDirectory() ? -1 : 1));
    for (const e of entries) {
      if (IGNORE.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { out.push({ path: toRel(root, abs), type: 'dir' }); walk(abs); }
      else if (!AUX.test(e.name)) out.push({ path: toRel(root, abs), type: 'file', text: TEXT.test(e.name) || !path.extname(e.name) });
    }
  };
  walk(root);
  return out;
}

const isText = (rel) => TEXT.test(rel) || !path.extname(rel);
function read(root, rel) {
  const abs = safe(root, rel);
  if (!isText(rel)) return { binary: true, url: require('url').pathToFileURL(abs).href, size: fs.statSync(abs).size };
  return { text: fs.readFileSync(abs, 'utf8').replace(/^﻿/, '') };
}
function write(root, rel, text) {
  const abs = safe(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, 'utf8');
}
function createFile(root, rel, text = '') {
  const abs = safe(root, rel);
  if (fs.existsSync(abs)) throw new Error(`Já existe um arquivo chamado "${rel}".`);
  write(root, rel, text);
}
function createDir(root, rel) {
  const abs = safe(root, rel);
  if (fs.existsSync(abs)) throw new Error(`Já existe "${rel}".`);
  fs.mkdirSync(abs, { recursive: true });
}
function rename(root, from, to) {
  const a = safe(root, from);
  const b = safe(root, to);
  if (fs.existsSync(b)) throw new Error(`Já existe "${to}".`);
  fs.mkdirSync(path.dirname(b), { recursive: true });
  fs.renameSync(a, b);
}
// Copia arquivos de fora para dentro do projeto (enviar arquivos / arrastar e soltar).
function importFiles(root, destDir, files) {
  const done = [];
  for (const f of files) {
    let name = path.basename(f);
    let target = safe(root, path.posix.join(destDir || '', name));
    for (let i = 2; fs.existsSync(target); i++) {
      const ext = path.extname(name);
      target = safe(root, path.posix.join(destDir || '', `${path.basename(name, ext)} (${i})${ext}`));
    }
    fs.mkdirSync(path.dirname(target), { recursive: true }); // a pasta de destino pode ainda não existir
    fs.copyFileSync(f, target);
    done.push(toRel(root, target));
  }
  return done;
}

function findMain(root) {
  const files = tree(root).filter((f) => /\.tex$/i.test(f.path));
  const withClass = files.filter((f) => { try { return /^[^%\n]*\\documentclass/m.test(fs.readFileSync(path.join(root, f.path), 'utf8')); } catch { return false; } });
  const prefer = (list) => list.find((f) => /(^|\/)main\.tex$/i.test(f.path)) || list.sort((a, b) => a.path.split('/').length - b.path.split('/').length)[0];
  return (prefer(withClass) || prefer(files) || {}).path || null;
}

// ---------- modelos ----------
const GITIGNORE = `# Arquivos gerados pelo LaTeX
${OUT}/
*.aux
*.log
*.out
*.toc
*.synctex.gz
*.bbl
*.blg
*.bcf
*.run.xml
*.fls
*.fdb_latexmk
`;
const TEMPLATES = {
  blank: (title) => ({
    'main.tex': String.raw`\documentclass[12pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage[brazilian]{babel}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage[hidelinks]{hyperref}

\title{${title}}
\author{}
\date{\today}

\begin{document}

\maketitle

\section{Introdução}

Comece a escrever aqui.

\end{document}
`,
  }),
  example: (title) => ({
    'main.tex': String.raw`\documentclass[12pt,a4paper]{article}
\usepackage[T1]{fontenc}
\usepackage[brazilian]{babel}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage[hidelinks]{hyperref}

\title{${title}}
\author{Seu Nome}
\date{\today}

\begin{document}

\maketitle

\begin{abstract}
Este é um projeto de exemplo. Edite o texto à esquerda e veja o PDF atualizado à direita.
\end{abstract}

\section{Introdução}
\label{sec:intro}

O \LaTeX{} cuida da tipografia para você. Por exemplo, a famosa equação
\begin{equation}
  E = mc^2
  \label{eq:einstein}
\end{equation}
é referenciada como Equação~\eqref{eq:einstein}. Veja também o trabalho de \cite{lamport1994}.

\section{Listas e tabelas}

\begin{itemize}
  \item Itens com marcadores
  \item Listas numeradas com \texttt{enumerate}
\end{itemize}

\begin{table}[h]
  \centering
  \begin{tabular}{lrr}
    \toprule
    Item & Quantidade & Preço \\
    \midrule
    Caneta & 2 & 3,50 \\
    Caderno & 1 & 12,00 \\
    \bottomrule
  \end{tabular}
  \caption{Uma tabela simples.}
  \label{tab:simples}
\end{table}

\section{Conclusão}

A Seção~\ref{sec:intro} apresentou o básico.

\bibliographystyle{plain}
\bibliography{referencias}

\end{document}
`,
    'referencias.bib': `@book{lamport1994,
  author    = {Leslie Lamport},
  title     = {\\LaTeX: A Document Preparation System},
  edition   = {2},
  publisher = {Addison-Wesley},
  year      = {1994}
}
`,
  }),
};
function createProject(dir, template, title) {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error('A pasta escolhida não está vazia.');
  fs.mkdirSync(dir, { recursive: true });
  const files = (TEMPLATES[template] || TEMPLATES.blank)(title || path.basename(dir));
  for (const [rel, text] of Object.entries(files)) write(dir, rel, text);
  write(dir, '.gitignore', GITIGNORE);
  return dir;
}
function ensureGitignore(root) {
  const f = path.join(root, '.gitignore');
  const cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  if (!cur.includes(`${OUT}/`)) fs.writeFileSync(f, `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}${GITIGNORE}`);
}

// ---------- ZIP ----------
async function zipProject(root) {
  const zip = new JSZip();
  for (const f of tree(root)) if (f.type === 'file') zip.file(f.path, fs.readFileSync(path.join(root, f.path)));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
async function unzipProject(buf, dir) {
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir && !n.startsWith('__MACOSX/'));
  // se tudo estiver dentro de uma única pasta, ela vira a raiz do projeto
  const tops = new Set(names.map((n) => n.split('/')[0]));
  const strip = tops.size === 1 && names.every((n) => n.includes('/')) ? `${[...tops][0]}/` : '';
  fs.mkdirSync(dir, { recursive: true });
  for (const n of names) {
    const rel = n.slice(strip.length);
    if (!rel) continue;
    const abs = safe(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, await zip.files[n].async('nodebuffer'));
  }
  return dir;
}

// ---------- contagem de palavras (aproximação do texcount) ----------
function wordCount(root, main) {
  const seen = new Set();
  const stats = { words: 0, headers: 0, captions: 0, inlineMath: 0, displayMath: 0, figures: 0, tables: 0, files: 0 };
  const count = (t) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  const visit = (rel) => {
    const abs = safe(root, rel.endsWith('.tex') ? rel : `${rel}.tex`);
    if (seen.has(abs) || !fs.existsSync(abs)) return;
    seen.add(abs);
    stats.files++;
    let t = fs.readFileSync(abs, 'utf8').replace(/(^|[^\\])%.*$/gm, '$1');
    const body = t.includes('\\begin{document}') ? t.split('\\begin{document}')[1].split('\\end{document}')[0] : t;
    for (const m of body.matchAll(/\\(?:input|include|subfile)\{([^}]+)\}/g)) visit(path.posix.join(path.posix.dirname(rel), m[1]));
    let s = body;
    s = s.replace(/\\begin\{(equation|align|gather|multline|eqnarray|displaymath)\*?\}[\s\S]*?\\end\{\1\*?\}/g, () => { stats.displayMath++; return ' '; });
    s = s.replace(/\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$/g, () => { stats.displayMath++; return ' '; });
    s = s.replace(/\$[^$]+\$|\\\([\s\S]*?\\\)/g, () => { stats.inlineMath++; return ' '; });
    stats.figures += (s.match(/\\begin\{figure\*?\}/g) || []).length;
    stats.tables += (s.match(/\\begin\{table\*?\}/g) || []).length;
    s = s.replace(/\\(?:part|chapter|section|subsection|subsubsection|paragraph)\*?\{([^}]*)\}/g, (m, h) => { stats.headers += count(h); return ' '; });
    s = s.replace(/\\caption\{([^}]*)\}/g, (m, c) => { stats.captions += count(c); return ' '; });
    s = s.replace(/\\(?:label|ref|eqref|cite\w*|includegraphics|input|include|usepackage|documentclass|bibliography\w*|begin|end|vspace|hspace|url)\*?(\[[^\]]*\])?\{[^}]*\}/g, ' ');
    s = s.replace(/\\[a-zA-Z@]+\*?/g, ' ').replace(/[{}[\]&~]/g, ' ');
    stats.words += count(s);
  };
  if (main) visit(main);
  return stats;
}

// ---------- rótulos e citações (para o autocompletar) ----------
function symbols(root) {
  const labels = new Set();
  const cites = [];
  for (const f of tree(root)) {
    if (f.type !== 'file') continue;
    let t = '';
    try { t = /\.(tex|bib)$/i.test(f.path) ? fs.readFileSync(path.join(root, f.path), 'utf8') : ''; } catch { continue; }
    if (/\.tex$/i.test(f.path)) for (const m of t.matchAll(/\\label\{([^}]+)\}/g)) labels.add(m[1]);
    if (/\.bib$/i.test(f.path)) {
      for (const m of t.matchAll(/@(\w+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)(?=\n@|$)/g)) {
        if (/^(comment|string|preamble)$/i.test(m[1])) continue;
        const title = (m[3].match(/title\s*=\s*[{"]+([^}"]+)/i) || [])[1] || '';
        const author = (m[3].match(/author\s*=\s*[{"]+([^}"]+)/i) || [])[1] || '';
        cites.push({ key: m[2], title: title.replace(/\s+/g, ' '), author: author.replace(/\s+/g, ' ') });
      }
    }
  }
  return { labels: [...labels], cites };
}

module.exports = { safe, tree, read, write, createFile, createDir, rename, importFiles, findMain, createProject, ensureGitignore, zipProject, unzipProject, wordCount, symbols, isText };
