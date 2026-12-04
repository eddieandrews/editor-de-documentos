// Canais IPC do modo LaTeX (projetos, compilação, SyncTeX, Git/GitHub).
const { app, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const C = require('./compile');
const P = require('./project');
const G = require('./git');

module.exports = function register(ipcMain, getWin) {
  const store = path.join(app.getPath('userData'), 'latex.json');
  const load = () => { try { return JSON.parse(fs.readFileSync(store, 'utf8')); } catch { return { recent: [], projects: {} }; } };
  const save = (d) => fs.writeFileSync(store, JSON.stringify(d, null, 2));
  const projectsDir = () => {
    const d = process.env.SMOKE_LATEX_DIR || global.__cloudProjectsDir?.() || path.join(app.getPath('documents'), 'Projetos LaTeX');
    fs.mkdirSync(d, { recursive: true });
    return d;
  };
  const uniqueDir = (name) => {
    const clean = String(name || 'Projeto').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'Projeto';
    let dir = path.join(projectsDir(), clean);
    for (let i = 2; fs.existsSync(dir); i++) dir = path.join(projectsDir(), `${clean} (${i})`);
    return dir;
  };
  const handle = (ch, fn) => ipcMain.handle(ch, async (_e, arg) => {
    try { return { ok: true, value: await fn(arg || {}) }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
  });
  const settingsOf = (root) => {
    const d = load();
    // links clicáveis no PDF: ligados em projetos novos; projetos antigos (sem a opção gravada) continuam como estavam
    return { engine: 'pdflatex', main: null, autoCompile: true, haltOnError: false, links: d.projects[root] ? 'off' : 'hidelinks', ...(d.projects[root] || {}) };
  };

  // ---------- projetos ----------
  handle('latex:projects-dir', () => projectsDir());
  handle('latex:recent', () => load().recent.filter((r) => fs.existsSync(r.root)));
  handle('latex:open', ({ root }) => {
    if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('Pasta do projeto não encontrada.');
    const d = load();
    const s = settingsOf(root);
    if (!s.main || !fs.existsSync(path.join(root, s.main))) s.main = P.findMain(root);
    d.projects[root] = s;
    d.recent = [{ root, name: path.basename(root), opened: Date.now() }, ...d.recent.filter((r) => r.root !== root)].slice(0, 30);
    save(d);
    return { root, name: path.basename(root), settings: s, tree: P.tree(root) };
  });
  handle('latex:settings', ({ root, patch }) => {
    const d = load();
    d.projects[root] = { ...settingsOf(root), ...patch };
    save(d);
    return d.projects[root];
  });
  handle('latex:pick-folder', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Abrir projeto LaTeX (pasta)', defaultPath: projectsDir(), properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('latex:create', ({ template, name }) => {
    const dir = P.createProject(uniqueDir(name), template, name);
    // pasta nova: descarta configurações guardadas de um projeto antigo que tinha o mesmo caminho
    const d = load();
    if (d.projects[dir]) { delete d.projects[dir]; save(d); }
    return dir;
  });
  handle('latex:copy', ({ root, name }) => {
    const dir = uniqueDir(name || `${path.basename(root)} (cópia)`);
    fs.cpSync(root, dir, { recursive: true, filter: (src) => !src.includes(`${path.sep}${C.OUT}`) });
    return dir;
  });
  // Exclui um projeto: move a pasta para a Lixeira (shell.trashItem) e tira dos recentes. Chamável também pela janela de projetos.
  // Canal: 'latex:delete-project' com { path } (ou { root }); devolve { ok: true, value: { path } }.
  handle('latex:delete-project', async ({ path: p, root }) => {
    const dir = path.resolve(String(p || root || ''));
    if (!p && !root) throw new Error('Informe a pasta do projeto.');
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('Pasta do projeto não encontrada.');
    const norm = (x) => path.resolve(x).toLowerCase();
    const protectedDirs = [path.parse(dir).root, projectsDir(), app.getPath('home'), app.getPath('documents'), app.getPath('desktop'), app.getPath('downloads'), app.getPath('userData')].map(norm);
    if (protectedDirs.includes(norm(dir))) throw new Error('Esta pasta não pode ser excluída por aqui.');
    const d = load();
    const known = d.recent.some((r) => norm(r.root) === norm(dir)) || Object.keys(d.projects).some((k) => norm(k) === norm(dir));
    const insideProjects = norm(dir).startsWith(norm(projectsDir()) + path.sep);
    if (!known && !insideProjects && !P.findMain(dir)) throw new Error('A pasta não parece ser um projeto LaTeX.');
    await shell.trashItem(dir);
    d.recent = d.recent.filter((r) => norm(r.root) !== norm(dir));
    for (const k of Object.keys(d.projects)) if (norm(k) === norm(dir)) delete d.projects[k];
    save(d);
    return { path: dir };
  });
  handle('latex:import-zip', async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Enviar projeto (.zip)', filters: [{ name: 'Arquivo ZIP', extensions: ['zip'] }], properties: ['openFile'] });
    if (r.canceled) return null;
    const dir = uniqueDir(path.basename(r.filePaths[0], '.zip'));
    await P.unzipProject(fs.readFileSync(r.filePaths[0]), dir);
    P.ensureGitignore(dir);
    return dir;
  });

  // ---------- arquivos ----------
  handle('latex:tree', ({ root }) => P.tree(root));
  handle('latex:read', ({ root, file }) => P.read(root, file));
  handle('latex:write', ({ root, file, text }) => P.write(root, file, text));
  handle('latex:create-file', ({ root, file, text }) => P.createFile(root, file, text));
  handle('latex:create-dir', ({ root, dir }) => P.createDir(root, dir));
  handle('latex:rename', ({ root, from, to }) => P.rename(root, from, to));
  handle('latex:delete', ({ root, file }) => shell.trashItem(P.safe(root, file)));
  handle('latex:upload', async ({ root, dir }) => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Enviar arquivos para o projeto', properties: ['openFile', 'multiSelections'] });
    return r.canceled ? [] : P.importFiles(root, dir, r.filePaths);
  });
  handle('latex:import-paths', ({ root, dir, paths }) => P.importFiles(root, dir, paths.filter((p) => fs.existsSync(p) && fs.statSync(p).isFile())));
  handle('latex:open-external', ({ root, file }) => shell.openPath(P.safe(root, file)));
  handle('latex:show-folder', ({ root }) => shell.openPath(root));
  handle('latex:search', ({ root, query, caseSensitive, regex }) => {
    const out = [];
    let re;
    try { re = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi'); } catch { throw new Error('Expressão regular inválida.'); }
    for (const f of P.tree(root)) {
      if (f.type !== 'file' || !f.text) continue;
      const lines = fs.readFileSync(path.join(root, f.path), 'utf8').split(/\r?\n/);
      lines.forEach((l, i) => { re.lastIndex = 0; if (re.test(l)) out.push({ file: f.path, line: i + 1, text: l.trim().slice(0, 200) }); });
      if (out.length > 2000) break;
    }
    return out;
  });
  handle('latex:wordcount', ({ root, main }) => P.wordCount(root, main));
  handle('latex:symbols', ({ root }) => P.symbols(root));

  // ---------- compilação ----------
  let running = null;
  handle('latex:compile', async ({ root, main, engine, halt, links }) => {
    if (!main) throw new Error('Nenhum documento principal (.tex com \\documentclass) foi encontrado. Escolha um em Compilar > Documento Principal.');
    if (running) await running.catch(() => {});
    running = C.compile(root, main, engine, { halt, links });
    const r = await running;
    running = null;
    return { ...r, pdfData: r.pdf ? fs.readFileSync(r.pdf) : null };
  });
  handle('latex:engine-info', ({ engine }) => C.engineInfo(engine));
  handle('latex:stop', () => C.stop());
  handle('latex:clean', ({ root }) => fs.rmSync(path.join(root, C.OUT), { recursive: true, force: true }));
  handle('latex:forward', ({ root, main, file, line, column }) => C.forward(root, main, file, line, column));
  handle('latex:backward', ({ root, main, page, x, y }) => C.backward(root, main, page, x, y));
  handle('latex:save-pdf', async ({ root, main }) => {
    const src = path.join(root, C.OUT, `${path.basename(main, '.tex')}.pdf`);
    if (!fs.existsSync(src)) throw new Error('Compile o projeto primeiro.');
    const r = await dialog.showSaveDialog(getWin(), { title: 'Baixar PDF', defaultPath: path.join(app.getPath('downloads'), `${path.basename(root)}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled) return null;
    fs.copyFileSync(src, r.filePath);
    return r.filePath;
  });
  handle('latex:open-pdf', ({ root, main }) => {
    const src = path.join(root, C.OUT, `${path.basename(main, '.tex')}.pdf`);
    if (!fs.existsSync(src)) throw new Error('Compile o projeto primeiro.');
    return shell.openPath(src);
  });
  handle('latex:save-zip', async ({ root }) => {
    const r = await dialog.showSaveDialog(getWin(), { title: 'Baixar código-fonte (.zip)', defaultPath: path.join(app.getPath('downloads'), `${path.basename(root)}.zip`), filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    if (r.canceled) return null;
    fs.writeFileSync(r.filePath, await P.zipProject(root));
    return r.filePath;
  });

  // ---------- Git / GitHub ----------
  // Qual conta do GitHub usar num projeto: a dona do repositório (se estiver conectada), depois a
  // escolhida para o projeto, depois a padrão do app, depois a ativa no GitHub CLI.
  async function accountFor(root) {
    const accs = await G.accounts();
    if (!accs.length) return null;
    const logins = accs.map((a) => a.login);
    const pick = (l) => l && logins.find((x) => x.toLowerCase() === String(l).toLowerCase());
    if (root) {
      const s = await G.status(root).catch(() => ({}));
      const owner = pick(s.github && s.github.split('/')[0]);
      if (owner) return owner;
      const proj = pick(settingsOf(root).ghAccount);
      if (proj) return proj;
    }
    return pick(load().defaultAccount) || (accs.find((a) => a.active) || accs[0]).login;
  }
  const as = async (root, fn, account) => G.withAccount(account || (await accountFor(root)), fn);

  handle('git:available', () => G.available());
  handle('git:accounts', async ({ root }) => ({ accounts: await G.accounts(), default: load().defaultAccount || null, project: root ? await accountFor(root) : null }));
  handle('git:set-default', ({ login }) => { const d = load(); d.defaultAccount = login; save(d); return login; });
  handle('git:set-project-account', ({ root, login }) => { const d = load(); d.projects[root] = { ...settingsOf(root), ghAccount: login }; save(d); return login; });
  handle('git:user', ({ root, account }) => as(root, () => G.ghUser(), account));
  handle('git:status', async ({ root }) => ({ ...(await G.status(root)), account: await accountFor(root) }));
  handle('git:push', async ({ root, message }) => { P.ensureGitignore(root); return as(root, () => G.push(root, message)); });
  handle('git:pull', ({ root }) => as(root, () => G.pull(root)));
  handle('git:create', async ({ root, name, description, visibility, account }) => {
    P.ensureGitignore(root);
    const login = account || (await accountFor(root));
    const r = await G.withAccount(login, () => G.createRepo(root, { name, description, visibility }));
    const d = load();
    d.projects[root] = { ...settingsOf(root), ghAccount: login };
    save(d);
    return r;
  });
  handle('git:link', ({ root, url }) => G.link(root, url));
  // repositórios de todas as contas conectadas (cada um marcado com a conta que tem acesso)
  handle('git:repos', async () => {
    const all = [];
    const seen = new Set();
    const errors = [];
    for (const a of await G.accounts()) {
      try {
        for (const r of await G.withAccount(a.login, () => G.repos())) {
          if (seen.has(r.nameWithOwner)) continue;
          seen.add(r.nameWithOwner);
          all.push({ ...r, account: a.login });
        }
      } catch (e) { errors.push(`${a.login}: ${e.message}`); }
    }
    if (!all.length && errors.length) throw new Error(errors.join('\n'));
    return all.sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)));
  });
  handle('git:clone', async ({ url, name, account }) => {
    const dir = uniqueDir(name);
    const login = account || (await accountFor(null));
    await G.withAccount(login, () => G.clone(url, dir));
    P.ensureGitignore(dir);
    const d = load();
    d.projects[dir] = { ...settingsOf(dir), ghAccount: login };
    save(d);
    return dir;
  });
  // entrar numa conta (código de uso único mostrado no app) / sair
  handle('git:login-start', () => G.startLogin((ok, message) => {
    const w = getWin();
    if (w && !w.isDestroyed()) w.webContents.send('git-login-done', { ok, message });
  }));
  handle('git:login-cancel', () => G.cancelLogin());
  handle('git:logout', async ({ login }) => {
    await G.logout(login);
    const d = load();
    if (d.defaultAccount === login) { delete d.defaultAccount; save(d); }
    return true;
  });
  handle('git:init', async ({ root }) => { P.ensureGitignore(root); await G.init(root); return G.commitAll(root, 'Início do histórico'); });
  handle('git:commit', ({ root, message }) => G.commitAll(root, message));
  handle('git:history', ({ root, file }) => G.history(root, file));
  handle('git:diff', ({ root, hash, file }) => G.diff(root, hash, file));
  handle('git:file-at', ({ root, hash, file }) => G.fileAt(root, hash, file));
};
