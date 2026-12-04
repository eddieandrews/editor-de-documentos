// Backend "latex" do celular: projetos em /Documents/Projetos LaTeX (arquivos reais no Filesystem do Capacitor), edição, árvore,
// busca, contagem de palavras, símbolos, ZIP e COMPILAÇÃO local por WebAssembly (@siglum/engine = BusyTeX/TeX Live 2026, pdfLaTeX + XeLaTeX + BibTeX).
// O motor (wasm ~32 MB) e os pacotes TeX são baixados sob demanda de packages.siglum.org na primeira compilação e ficam em cache (OPFS/Cache).
// Sem SyncTeX, sem Biber e sem LuaLaTeX no celular. Canais git:* ficam em git.js.
import fs from 'fs';
import pathMod from 'path';
import { SiglumCompiler, resolveRuntime } from '@siglum/engine';
import * as P from '../../../latex/project.js';
import * as C from '../../../latex/compile.js';
import { fsx, host, hydrateDir, hydrate, seedTree, share, toast, webFetch } from './common.js';

export const PROJECTS = '/Documents/Projetos LaTeX';
const STORE = '/userData/latex.json';
const DOCS = '/Documents/Editor de Documentos';
const TEXT = /\.(tex|bib|cls|sty|bst|bbx|cbx|txt|md|ltx|dtx|ins|cfg|def|tikz|csv|dat|json|ya?ml|gitignore)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', pdf: 'application/pdf', webp: 'image/webp' };
const SKIP = (rel) => rel === C.OUT || rel.startsWith(C.OUT + '/') || rel === '.git' || rel.startsWith('.git/');

function copyDir(a, b, skip) {
  fs.mkdirSync(b, { recursive: true });
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    if (skip && skip(e.name)) continue;
    const s = pathMod.join(a, e.name), d = pathMod.join(b, e.name);
    if (e.isDirectory()) copyDir(s, d, skip); else fs.copyFileSync(s, d);
  }
}

export default function create() {
  let ready = null;
  const prepare = () => ready || (ready = (async () => { await seedTree(PROJECTS, { eagerMax: 0 }); fs.mkdirSync(PROJECTS, { recursive: true }); })().catch((e) => { ready = null; throw e; }));
  const load = () => { try { return JSON.parse(fs.readFileSync(STORE, 'utf8')); } catch { return { recent: [], projects: {} }; } };
  const save = (d) => fs.writeFileSync(STORE, JSON.stringify(d, null, 2));
  const uniqueDir = (name) => {
    const clean = String(name || 'Projeto').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'Projeto';
    let dir = pathMod.join(PROJECTS, clean);
    for (let i = 2; fs.existsSync(dir); i++) dir = pathMod.join(PROJECTS, `${clean} (${i})`);
    return dir;
  };
  const settingsOf = (root) => { const d = load(); return { engine: 'pdflatex', main: null, autoCompile: true, haltOnError: false, links: d.projects[root] ? 'off' : 'hidelinks', ...(d.projects[root] || {}) }; };
  const picked = async (multi, ext) => {
    const files = (await host().pickFiles({ multi })).filter((f) => !ext || ext.test(f.name));
    return files;
  };

  // ---------- compilador WASM ----------
  let compiler = null, compilerP = null, running = false, stopped = false, everCompiled = false;
  const status = { cb: null };
  const getCompiler = () => compilerP || (compilerP = (async () => {
    const rt = await resolveRuntime({ fetch: (u, o) => webFetch(u, o) });
    const c = new SiglumCompiler({ bundlesUrl: rt.bundlesUrl, wasmUrl: rt.wasmUrl, jsUrl: rt.jsUrl, xzwasmUrl: rt.xzwasmUrl, ctanProxyUrl: rt.ctanProxyUrl, workerUrl: new URL('siglum-worker.js', document.baseURI).href, onLog() {}, onProgress: (s, d) => status.cb && status.cb(s, d) });
    await c.init();
    compiler = c;
    return c;
  })().catch((e) => { compilerP = null; throw e; }));
  const readProject = async (root) => {
    await hydrateDir(root);
    const files = {};
    for (const f of P.tree(root)) {
      if (f.type !== 'file' || SKIP(f.path)) continue;
      const buf = fs.readFileSync(pathMod.join(root, f.path));
      files[f.path] = TEXT.test(f.path) ? buf.toString('utf8') : new Uint8Array(buf);
    }
    // P.tree esconde auxiliares (.aux, .bbl...), mas um .bbl do usuário (gerado fora) pode ser necessário: inclui
    for (const e of fs.readdirSync(root)) if (/\.(bbl|bst|cls|sty)$/i.test(e) && !(e in files)) files[e] = fs.readFileSync(pathMod.join(root, e)).toString('utf8');
    return files;
  };
  const problem = (message, type = 'error') => ({ type, file: null, line: null, message });
  async function compile({ root, main, engine = 'pdflatex', links }) {
    if (!main) throw new Error('Nenhum documento principal (.tex com \\documentclass) foi encontrado. Escolha um em Compilar > Documento Principal.');
    if (running) throw new Error('Já existe uma compilação em andamento.');
    const started = Date.now();
    const base = pathMod.basename(main).replace(/\.tex$/i, '');
    const out = pathMod.join(root, C.OUT);
    const fail = (problems, log = '') => ({ stopped, engine: 'siglum-wasm', ok: false, pdf: null, synctex: null, log, transcript: log, problems, seconds: Math.round((Date.now() - started) / 100) / 10, pdfData: null });
    if (engine === 'lualatex') return fail([problem('O LuaLaTeX não está disponível no celular. Troque o motor para pdfLaTeX ou XeLaTeX em Compilar > Motor.')]);
    running = true; stopped = false;
    try {
      const files = await readProject(root);
      const src = files[main];
      if (typeof src !== 'string') throw new Error(`Arquivo principal não encontrado: ${main}`);
      delete files[main];
      let c;
      try { c = await getCompiler(); } catch (e) { return fail([problem('Não foi possível baixar o compilador LaTeX (cerca de 32 MB, só na primeira vez). Conecte-se à internet e tente de novo. ' + ((e && e.message) || ''))]); }
      const r = await c.compile(src, { engine: engine === 'xelatex' ? 'xelatex' : 'pdflatex', mainFile: main, additionalFiles: files, useCache: false });
      everCompiled = true;
      const log = r.log || r.error || '';
      fs.mkdirSync(out, { recursive: true });
      if (log) fs.writeFileSync(pathMod.join(out, `${base}.log`), log);
      const problems = C.parseLog(log, '/');
      if (stopped) problems.unshift(problem('Compilação interrompida pelo botão Parar.', 'warning'));
      if (!r.success || !r.pdf) {
        if (!problems.some((p) => p.type === 'error')) {
          const e = String(r.error || 'Falha desconhecida.');
          problems.push(problem(/biber/i.test(e) ? 'Este documento usa o Biber, que não existe no celular. Use \\usepackage[backend=bibtex]{biblatex} (ou natbib/BibTeX).' : /network|fetch|load|download/i.test(e) ? 'Não foi possível baixar pacotes do LaTeX. Verifique a internet e tente de novo.' : e));
        }
        return { ...fail(problems, log), stopped };
      }
      const pdf = pathMod.join(out, `${base}.pdf`);
      fs.writeFileSync(pdf, Buffer.from(r.pdf));
      return { stopped, engine: 'siglum-wasm', ok: !problems.some((p) => p.type === 'error'), pdf, synctex: null, log, transcript: log, problems, seconds: Math.round((Date.now() - started) / 100) / 10, pdfData: new Uint8Array(r.pdf) };
    } finally { running = false; }
  }

  const H = {
    'latex:projects-dir': () => PROJECTS,
    'latex:recent': () => load().recent.filter((r) => fs.existsSync(r.root)),
    async 'latex:open'({ root }) {
      if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('Pasta do projeto não encontrada.');
      const d = load();
      const s = settingsOf(root);
      if (!s.main || !fs.existsSync(pathMod.join(root, s.main))) s.main = P.findMain(root);
      d.projects[root] = s;
      d.recent = [{ root, name: pathMod.basename(root), opened: Date.now() }, ...d.recent.filter((r) => r.root !== root)].slice(0, 30);
      save(d);
      return { root, name: pathMod.basename(root), settings: s, tree: P.tree(root) };
    },
    'latex:settings'({ root, patch }) { const d = load(); d.projects[root] = { ...settingsOf(root), ...patch }; save(d); return d.projects[root]; },
    async 'latex:pick-folder'() { toast('No celular, crie um projeto novo ou envie um .zip (Projetos LaTeX > Enviar .zip).'); return null; },
    'latex:create'({ template, name }) {
      const dir = P.createProject(uniqueDir(name), template, name);
      const d = load();
      if (d.projects[dir]) { delete d.projects[dir]; save(d); }
      return dir;
    },
    async 'latex:copy'({ root, name }) { await hydrateDir(root); const dir = uniqueDir(name || `${pathMod.basename(root)} (cópia)`); copyDir(root, dir, (n) => n === C.OUT); return dir; },
    'latex:delete-project'({ path: p, root }) {
      const dir = pathMod.resolve(String(p || root || ''));
      if (!p && !root) throw new Error('Informe a pasta do projeto.');
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('Pasta do projeto não encontrada.');
      if (pathMod.dirname(dir) !== PROJECTS) throw new Error('Esta pasta não pode ser excluída por aqui.');
      fs.rmSync(dir, { recursive: true, force: true });
      const d = load();
      d.recent = d.recent.filter((r) => r.root !== dir);
      delete d.projects[dir];
      save(d);
      return { path: dir };
    },
    async 'latex:import-zip'() {
      const [f] = await picked(false, /\.zip$/i);
      if (!f) return null;
      const dir = uniqueDir(f.name.replace(/\.zip$/i, ''));
      await P.unzipProject(Buffer.from(f.bytes), dir);
      P.ensureGitignore(dir);
      return dir;
    },
    'latex:tree'({ root }) { return P.tree(root); },
    async 'latex:read'({ root, file }) {
      const abs = P.safe(root, file);
      await hydrate(abs);
      if (!P.isText(file)) {
        const bytes = fs.readFileSync(abs);
        const ext = file.split('.').pop().toLowerCase();
        return { binary: true, url: typeof URL.createObjectURL === 'function' ? URL.createObjectURL(new Blob([bytes], { type: MIME[ext] || 'application/octet-stream' })) : '', size: bytes.length };
      }
      return P.read(root, file);
    },
    'latex:write'({ root, file, text }) { return P.write(root, file, text); },
    'latex:create-file'({ root, file, text }) { return P.createFile(root, file, text); },
    'latex:create-dir'({ root, dir }) { return P.createDir(root, dir); },
    async 'latex:rename'({ root, from, to }) { const a = P.safe(root, from); if (fs.statSync(a).isDirectory()) await hydrateDir(a); else await hydrate(a); return P.rename(root, from, to); },
    'latex:delete'({ root, file }) { fs.rmSync(P.safe(root, file), { recursive: true, force: true }); return true; },
    async 'latex:upload'({ root, dir }) {
      const out = [];
      for (const f of await picked(true)) {
        let name = f.name.replace(/[\\/]/g, '_');
        let rel = pathMod.posix.join(dir || '', name);
        for (let i = 2; fs.existsSync(P.safe(root, rel)); i++) rel = pathMod.posix.join(dir || '', name.replace(/(\.[^.]*)?$/, ` (${i})$1`));
        fs.mkdirSync(pathMod.dirname(P.safe(root, rel)), { recursive: true });
        fs.writeFileSync(P.safe(root, rel), Buffer.from(f.bytes));
        out.push(rel);
      }
      return out;
    },
    async 'latex:import-paths'({ root, dir, paths }) { for (const p of paths) await hydrate(p).catch(() => {}); return P.importFiles(root, dir, paths.filter((p) => fs.existsSync(p) && fs.statSync(p).isFile())); },
    async 'latex:open-external'({ root, file }) { const p = P.safe(root, file); await hydrate(p); await share(p, pathMod.basename(p)); return ''; },
    'latex:show-folder'() { toast('Os projetos ficam em Documentos/Projetos LaTeX'); return ''; },
    'latex:search'({ root, query, caseSensitive, regex }) {
      const out = [];
      let re;
      try { re = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi'); } catch { throw new Error('Expressão regular inválida.'); }
      for (const f of P.tree(root)) {
        if (f.type !== 'file' || !f.text || fsx().__isLazy(pathMod.join(root, f.path))) continue;
        fs.readFileSync(pathMod.join(root, f.path), 'utf8').split(/\r?\n/).forEach((l, i) => { re.lastIndex = 0; if (re.test(l)) out.push({ file: f.path, line: i + 1, text: l.trim().slice(0, 200) }); });
        if (out.length > 2000) break;
      }
      return out;
    },
    'latex:wordcount'({ root, main }) { return P.wordCount(root, main); },
    'latex:symbols'({ root }) { return P.symbols(root); },
    'latex:compile': compile,
    'latex:engine-info'() { return { kind: 'wasm', synctex: false, firstUse: !everCompiled, engines: ['pdflatex', 'xelatex'], note: 'Compilação no próprio celular (WebAssembly). Primeiro uso baixa ~32 MB + pacotes.' }; },
    'latex:stop'() {
      if (!running) return false;
      stopped = true;
      try { compiler && compiler.worker && compiler.worker.terminate(); } catch { /* ignora */ }
      compiler = null; compilerP = null;
      return true;
    },
    'latex:clean'({ root }) { fs.rmSync(pathMod.join(root, C.OUT), { recursive: true, force: true }); },
    'latex:forward'() { throw new Error('O SyncTeX não está disponível no celular.'); },
    'latex:backward'() { throw new Error('O SyncTeX não está disponível no celular.'); },
    async 'latex:save-pdf'({ root, main }) {
      const src = pathMod.join(root, C.OUT, `${pathMod.basename(main, '.tex')}.pdf`);
      if (!fs.existsSync(src)) throw new Error('Compile o projeto primeiro.');
      await hydrate(src);
      const dest = pathMod.join(DOCS, `${pathMod.basename(root)}.pdf`);
      fs.mkdirSync(DOCS, { recursive: true });
      fs.writeFileSync(dest, fs.readFileSync(src));
      await share(dest, pathMod.basename(dest));
      return dest;
    },
    async 'latex:open-pdf'({ root, main }) {
      const src = pathMod.join(root, C.OUT, `${pathMod.basename(main, '.tex')}.pdf`);
      if (!fs.existsSync(src)) throw new Error('Compile o projeto primeiro.');
      await hydrate(src); await share(src, pathMod.basename(src)); return '';
    },
    async 'latex:save-zip'({ root }) {
      await hydrateDir(root);
      const dest = pathMod.join(DOCS, `${pathMod.basename(root)}.zip`);
      fs.mkdirSync(DOCS, { recursive: true });
      fs.writeFileSync(dest, await P.zipProject(root));
      await share(dest, pathMod.basename(dest));
      return dest;
    },
  };
  return {
    status,
    async invoke(ch, arg) {
      const h = H[ch];
      if (!h) throw new Error(`Canal desconhecido: ${ch}`);
      await prepare();
      return h(arg || {});
    },
  };
}
