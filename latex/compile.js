// Compilação LaTeX (MiKTeX/TeX Live) sem depender do latexmk (que exige Perl):
// roda o motor, BibTeX/Biber e makeindex quando necessário e repete até as referências estabilizarem.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = '.saida-latex';
const { bundledTectonic, tectonicCache, tectonicFirstUse } = require('./engine');
const { findInPath } = require('./tools');
// EDITOR_LATEX_ENGINE=tectonic força o embutido (testes); =system ignora o embutido
const hasSystem = (exe) => process.env.EDITOR_LATEX_ENGINE !== 'tectonic' && !!findInPath(exe);
const ENGINES = { pdflatex: 'pdflatex', xelatex: 'xelatex', lualatex: 'lualatex' };

// processos em execução (para o botão "Parar")
const children = new Set();
let stopped = false;
function stop() {
  stopped = true;
  for (const c of children) {
    // no Windows o TeX pode abrir subprocessos: encerra a árvore inteira
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
    else c.kill();
  }
  return children.size > 0;
}

function run(cmd, args, cwd, env, timeoutMs = 120000) {
  return new Promise((resolve) => {
    let out = '';
    let child;
    try {
      child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, windowsHide: true });
    } catch (e) {
      resolve({ code: -1, out: String(e), missing: true });
      return;
    }
    children.add(child);
    child.on('close', () => children.delete(child));
    const timer = setTimeout(() => { out += '\n[Editor] Tempo limite de compilação excedido; processo encerrado.\n'; child.kill(); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    // nonstopmode não deveria pedir nada, mas fecha a entrada por garantia
    child.stdin.end();
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out: out + String(e), missing: e.code === 'ENOENT' }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out }); });
  });
}

const read = (f) => { try { return fs.readFileSync(f, 'latin1'); } catch { return ''; } };

// ---------- leitura do .log ----------
function parseLog(log, root) {
  const problems = [];
  const lines = log.split(/\r?\n/);
  const rel = (f) => {
    if (!f) return null;
    const clean = f.replace(/^\.\//, '');
    const abs = path.resolve(root, clean);
    return path.relative(root, abs).split(path.sep).join('/');
  };
  // o TeX imprime "(./capitulo.tex" ao abrir um arquivo e ")" ao fechar: a pilha diz o arquivo atual
  const stack = [];
  const current = () => stack[stack.length - 1] || null;
  const track = (l) => {
    for (const m of l.matchAll(/\(([^\s()]+\.(?:tex|ltx))|\(([^\s()]+\.(?:sty|cls|cfg|def|fd|clo|aux|bbl|toc|out|ldf))|\)/gi)) {
      if (m[1]) stack.push(m[1]);
      else if (m[2]) stack.push(null);
      else stack.pop();
    }
  };
  // linhas do log quebradas em 79 colunas são juntadas de volta
  const joined = (i) => {
    let s = lines[i];
    let j = i;
    while (lines[j] && lines[j].length >= 79 && j + 1 < lines.length) { j++; s += lines[j]; }
    return s;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    // ./main.tex:12: Undefined control sequence.  (com -file-line-error)
    // (a linha pode estar quebrada em 79 colunas no meio do número: "main.tex:2" + "0: Undefined...")
    const full = joined(i);
    let m = /\.(?:tex|sty|cls|bib|bbl|ltx|dtx|aux):\d+: /i.test(full) && full.match(/^((?:[A-Za-z]:)?[^:]*?\.(?:tex|sty|cls|bib|bbl|ltx|dtx|aux)):(\d+): (.*)$/i);
    if (m) {
      // logo abaixo vem o trecho problemático ("l.12 \foo")
      const ctx = lines.slice(i + 1, i + 6).find((x) => /^l\.\d+/.test(x));
      problems.push({ type: 'error', file: rel(m[1]), line: +m[2], message: m[3], context: ctx ? ctx.replace(/^l\.\d+\s*/, '') : '' });
      continue;
    }
    if (/^! /.test(l)) {
      const ln = lines.slice(i + 1, i + 8).map((x) => x.match(/^l\.(\d+)/)).find(Boolean);
      problems.push({ type: 'error', file: rel(current()), line: ln ? +ln[1] : null, message: l.slice(2) });
      continue;
    }
    m = l.match(/^(?:LaTeX|Package (\S+)|Class (\S+)) Warning: /);
    if (m) {
      let msg = joined(i).replace(/^(?:LaTeX|Package \S+|Class \S+) Warning: /, '');
      for (let j = i + 1; j < lines.length && /^\(\S+\)\s+/.test(lines[j]); j++) msg += ` ${lines[j].replace(/^\(\S+\)\s+/, '')}`;
      const ln = msg.match(/on input line (\d+)/);
      problems.push({ type: 'warning', file: rel(current()), line: ln ? +ln[1] : null, message: (m[1] ? `${m[1]}: ` : m[2] ? `${m[2]}: ` : '') + msg.replace(/\s+/g, ' ').trim() });
      continue;
    }
    m = l.match(/^(Overfull|Underfull) \\([hv])box (.*)$/);
    if (m) {
      const ln = l.match(/at lines? (\d+)/);
      problems.push({ type: 'typesetting', file: rel(current()), line: ln ? +ln[1] : null, message: `${m[1]} \\${m[2]}box ${m[3].replace(/ (in paragraph|detected) at lines? .*$/, '')}`.trim() });
      continue;
    }
    track(l);
  }
  return problems;
}

// ---------- ciclo completo ----------
// Links clicáveis no PDF (sumário, \ref, \cite, URLs): carrega o hyperref pela linha de comando,
// sem mexer no .tex do usuário. O gancho em \document só age se o hyperref ainda não foi carregado
// (pelo documento ou pela classe) e só no nível 0 de grupo (LaTeX moderno).
const HYPERREF_OPTS = { hidelinks: 'hidelinks', color: 'colorlinks=true,linkcolor=blue,citecolor=blue,urlcolor=blue' };
function hyperrefWrapper(links, file) {
  const opts = HYPERREF_OPTS[links];
  if (!opts || !/^[\w.-]+$/.test(file)) return null; // nome com espaços/símbolos não dá para citar na linha de comando
  return `\\makeatletter\\let\\EdOrigDoc\\document\\def\\document{\\ifnum\\currentgrouplevel=0 \\@ifpackageloaded{hyperref}{}{\\usepackage[${opts}]{hyperref}}\\fi\\EdOrigDoc}\\makeatother\\input{${file}}`;
}
async function compile(root, mainFile, engine = 'pdflatex', { halt = false, links = 'off' } = {}) {
  const exe = ENGINES[engine] || 'pdflatex';
  // TeX do sistema (MiKTeX/TeX Live) tem prioridade; sem ele, usa o Tectonic embutido automaticamente
  const tect = hasSystem(exe) ? null : bundledTectonic();
  if (tect) return compileTectonic(tect, root, mainFile, { halt });
  if (!hasSystem(exe) && process.env.EDITOR_LATEX_ENGINE !== 'system') {
    return { stopped: false, engine: 'none', ok: false, pdf: null, synctex: null, log: '', transcript: '', seconds: 0, problems: [{ type: 'error', file: null, line: null, message: 'Nenhum compilador LaTeX foi encontrado: o Tectonic embutido não está na instalação do Editor. Reinstale o Editor de Documentos (ou instale o MiKTeX/TeX Live).' }] };
  }
  const outDir = path.join(root, OUT);
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.basename(mainFile).replace(/\.tex$/i, '');
  const relDir = path.dirname(mainFile);
  // o documento principal pode estar numa subpasta: compila a partir dela
  const cwd = path.join(root, relDir);
  const outRel = path.relative(cwd, outDir) || '.';
  const env = {
    TEXINPUTS: `${cwd}${path.delimiter}${root}${path.delimiter}`,
    BIBINPUTS: `${cwd}${path.delimiter}${root}${path.delimiter}`,
  };
  const args = ['-interaction=nonstopmode', '-synctex=1', '-file-line-error', `-output-directory=${outRel}`];
  if (halt) args.push('-halt-on-error');
  if (process.platform === 'win32') args.push('-enable-installer'); // MiKTeX instala pacotes faltantes sozinho
  const wrapper = hyperrefWrapper(links, path.basename(mainFile));
  if (wrapper) args.push(`-jobname=${base}`, wrapper);
  else args.push(path.basename(mainFile));
  // ao ligar/desligar os links, os arquivos .aux/.toc antigos (sem/com dados do hyperref) são descartados
  const mode = wrapper ? links : 'off';
  const markFile = path.join(outDir, '.links-mode');
  if (read(markFile) !== mode) {
    for (const ext of ['aux', 'toc', 'out', 'lof', 'lot']) fs.rmSync(path.join(outDir, `${base}.${ext}`), { force: true });
    try { fs.writeFileSync(markFile, mode); } catch { /* sem permissão: segue */ }
  }

  let transcript = '';
  const started = Date.now();
  stopped = false;
  let r = { code: 0, out: '' };
  let ranBib = false;
  let ranIndex = false;
  for (let pass = 1; pass <= 5; pass++) {
    r = await run(exe, args, cwd, env);
    transcript += `\n===== ${exe} (passo ${pass}) =====\n${r.out}`;
    if (r.missing || stopped) break;
    const log = read(path.join(outDir, `${base}.log`));
    const aux = read(path.join(outDir, `${base}.aux`));
    let rerun = /Rerun to get|Label\(s\) may have changed|Rerun LaTeX|There were undefined references|Please \(re\)run Biber/i.test(log);
    if (!ranBib) {
      if (fs.existsSync(path.join(outDir, `${base}.bcf`)) && /biblatex/i.test(log)) {
        const b = await run('biber', [`--input-directory=${outRel}`, `--output-directory=${outRel}`, base], cwd, env);
        transcript += `\n===== biber =====\n${b.out}`;
        ranBib = true;
        rerun = true;
      } else if (/\\bibdata\{/.test(aux)) {
        const b = await run('bibtex', [base], outDir, env);
        transcript += `\n===== bibtex =====\n${b.out}`;
        ranBib = true;
        rerun = true;
      }
    }
    if (!ranIndex && fs.existsSync(path.join(outDir, `${base}.idx`))) {
      const b = await run('makeindex', [`${base}.idx`], outDir, env);
      transcript += `\n===== makeindex =====\n${b.out}`;
      ranIndex = true;
      rerun = true;
    }
    if (!rerun || /^! Emergency stop|Fatal error occurred/m.test(log)) break;
    if (pass >= 2 && !/Rerun to get|Label\(s\) may have changed|Please \(re\)run Biber/i.test(log)) break;
  }
  const log = read(path.join(outDir, `${base}.log`));
  const pdf = path.join(outDir, `${base}.pdf`);
  const hasPdf = fs.existsSync(pdf) && fs.statSync(pdf).mtimeMs >= started - 1000;
  const problems = r.missing ? [{ type: 'error', file: null, line: null, message: `Compilador "${exe}" não encontrado. ${process.platform === 'win32' ? 'Instale o MiKTeX ou o TeX Live.' : 'Instale o TeX Live, por exemplo: sudo apt install texlive-latex-extra texlive-xetex texlive-luatex texlive-lang-portuguese texlive-bibtex-extra biber latexmk (Debian/Ubuntu) ou sudo dnf install texlive-scheme-medium (Fedora).'}` }] : parseLog(log, cwd).map((p) => ({ ...p, file: p.file ? path.relative(root, path.join(cwd, p.file)).split(path.sep).join('/') : null }));
  if (stopped) problems.unshift({ type: 'warning', file: null, line: null, message: 'Compilação interrompida pelo botão Parar.' });
  return {
    stopped,
    ok: hasPdf && !problems.some((p) => p.type === 'error'),
    pdf: hasPdf ? pdf : null,
    synctex: path.join(outDir, `${base}.synctex.gz`),
    log: log || transcript,
    transcript,
    problems,
    seconds: Math.round((Date.now() - started) / 100) / 10,
  };
}

// Tectonic embutido: um único passo cuida de BibTeX, repetições e download de pacotes (sem SyncTeX/biber).
// Informa ao app qual compilador será usado (para o texto de status e para o SyncTeX).
function engineInfo(engine = 'pdflatex') {
  const exe = ENGINES[engine] || 'pdflatex';
  if (hasSystem(exe)) return { kind: 'system', synctex: true, firstUse: false };
  if (bundledTectonic()) return { kind: 'tectonic', synctex: !!findInPath('synctex'), firstUse: tectonicFirstUse() };
  return { kind: 'none', synctex: false, firstUse: false };
}

async function compileTectonic(exe, root, mainFile, { halt }) {
  const outDir = path.join(root, OUT);
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.basename(mainFile).replace(/\.tex$/i, '');
  const cwd = path.join(root, path.dirname(mainFile));
  const env = {};
  const cache = tectonicCache();
  if (cache) { try { fs.mkdirSync(cache, { recursive: true }); env.TECTONIC_CACHE_DIR = cache; } catch { /* usa o padrão */ } }
  const args = ['-X', 'compile', '--synctex', '--keep-logs', '--keep-intermediates', '--outdir', outDir, path.basename(mainFile)];
  stopped = false;
  const started = Date.now();
  const r = await run(exe, args, cwd, env, 600000); // o primeiro uso baixa pacotes
  const log = read(path.join(outDir, `${base}.log`));
  const pdf = path.join(outDir, `${base}.pdf`);
  const hasPdf = fs.existsSync(pdf) && fs.statSync(pdf).mtimeMs >= started - 1000;
  const problems = parseLog(log, cwd).map((p) => ({ ...p, file: p.file ? path.relative(root, path.join(cwd, p.file)).split(path.sep).join('/') : null }));
  if (/biber/i.test(r.out + log) && /(not found|Please \(re\)run|backend=biber|biber)/i.test(r.out + log) && !hasPdf) problems.push({ type: 'error', file: null, line: null, message: 'O compilador embutido (Tectonic) não tem o Biber. Use \\usepackage[backend=bibtex]{biblatex} (ou natbib/BibTeX), ou instale o MiKTeX/TeX Live para usar o Biber.' });
  if (!hasPdf && !problems.some((p) => p.type === 'error')) {
    const offline = /(network|download|dns|resolve|connect|timed out|tls|certificate|offline)/i.test(r.out);
    problems.push({ type: 'error', file: null, line: null, message: offline ? 'Não foi possível baixar os pacotes LaTeX. O primeiro uso precisa de internet (os pacotes ficam guardados no computador); verifique a conexão e compile de novo.' : `O compilador embutido (Tectonic) falhou: ${r.out.trim().split(/\r?\n/).slice(-3).join(' ')}` });
  }
  if (stopped) problems.unshift({ type: 'warning', file: null, line: null, message: 'Compilação interrompida pelo botão Parar.' });
  return { stopped, engine: 'tectonic', ok: hasPdf && !problems.some((p) => p.type === 'error'), pdf: hasPdf ? pdf : null, synctex: path.join(outDir, `${base}.synctex.gz`), log: log || r.out, transcript: r.out, problems, seconds: Math.round((Date.now() - started) / 100) / 10 };
}

// ---------- SyncTeX ----------
// Código -> PDF: devolve { page, x, y (ponto exato), box: { left, top, w, h } } em pontos PDF
// (origem no canto superior esquerdo).
async function forward(root, mainFile, file, line, column = 0) {
  if (!engineInfo().synctex) throw new Error('O SyncTeX não está disponível com o compilador embutido (Tectonic). Instale o MiKTeX ou o TeX Live para usá-lo.');
  const base = path.basename(mainFile).replace(/\.tex$/i, '');
  const pdf = path.join(root, OUT, `${base}.pdf`);
  const r = await run('synctex', ['view', '-i', `${line}:${column}:${path.join(root, file)}`, '-o', pdf], path.join(root, path.dirname(mainFile)), {}, 15000);
  const g = (k) => { const m = r.out.match(new RegExp(`^${k}:(.*)$`, 'm')); return m ? parseFloat(m[1]) : null; };
  const page = g('Page');
  if (!page) return null;
  return { page, x: g('x'), y: g('y'), box: { left: g('h'), top: g('v') - g('H'), w: g('W'), h: g('H') } };
}
// PDF -> código: devolve { file (relativo ao projeto), line }.
async function backward(root, mainFile, page, x, y) {
  if (!engineInfo().synctex) throw new Error('O SyncTeX não está disponível com o compilador embutido (Tectonic). Instale o MiKTeX ou o TeX Live para usá-lo.');
  const base = path.basename(mainFile).replace(/\.tex$/i, '');
  const pdf = path.join(root, OUT, `${base}.pdf`);
  const r = await run('synctex', ['edit', '-o', `${page}:${x}:${y}:${pdf}`], path.join(root, path.dirname(mainFile)), {}, 15000);
  const input = (r.out.match(/^Input:(.*)$/m) || [])[1];
  const line = (r.out.match(/^Line:(\d+)/m) || [])[1];
  if (!input || !line) return null;
  const abs = path.resolve(path.join(root, path.dirname(mainFile)), input.trim());
  return { file: path.relative(root, abs).split(path.sep).join('/'), line: +line };
}

module.exports = { compile, engineInfo, stop, forward, backward, parseLog, OUT };
