// Atualizações pelo GitHub CLI (`gh`) já autenticado na máquina. O repositório de versões é privado: o app NUNCA guarda
// nem lê tokens, só executa `gh` (execFile, sem shell) e usa a sessão que o próprio gh já tem.
//
// Estados (state.status): idle | checking | nogh | noauth | uptodate | available | downloading | ready | installing | error
// O estado é transmitido a todas as janelas pelo canal 'update-state'; as preferências ficam em <userData>/updater.json.
// Testes: UPDATE_MOCK=<arquivo .json> usa uma versão falsa (sem rede/gh, sem baixar nem instalar de verdade);
// com SMOKE definido e sem UPDATE_MOCK o atualizador fica desligado.
const { app, BrowserWindow, dialog, shell } = require('electron');
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { evaluateRelease, safeAssetName, classifyGhError } = require('./core');

const REPO = 'eddieandrews/editor-de-documentos';
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const FIRST_CHECK_MS = 15 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;

module.exports = function register(ipcMain, getWin, hooks = {}) {
  const mockFile = process.env.UPDATE_MOCK || '';
  const smoke = !!process.env.SMOKE;
  const disabled = smoke && !mockFile;
  const platform = process.platform;
  const appImage = platform === 'linux' && !!process.env.APPIMAGE;
  const prefsFile = () => path.join(app.getPath('userData'), 'updater.json');
  let prefs = { autoCheck: true, skipped: '' };
  if (!mockFile) { try { prefs = { ...prefs, ...JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) }; } catch { /* primeira vez */ } }
  const savePrefs = () => { if (mockFile) return; try { fs.writeFileSync(prefsFile(), JSON.stringify(prefs)); } catch { /* sem permissão */ } };

  let state = { status: 'idle', current: app.getVersion(), version: '', notes: '', publishedAt: '', asset: null, pct: 0, message: '', dismissed: false, lastCheck: 0, packaged: app.isPackaged, mock: !!mockFile };
  let busy = false;
  let pendingInstall = null; // roda quando o app terminar de fechar (will-quit)
  let ghPath;

  const view = () => ({ ...state, autoCheck: prefs.autoCheck, skipped: prefs.skipped });
  const broadcast = () => {
    const s = view();
    for (const w of BrowserWindow.getAllWindows()) { try { if (!w.isDestroyed()) w.webContents.send('update-state', s); } catch { /* janela fechando */ } }
  };
  const set = (patch) => { state = { ...state, ...patch }; broadcast(); };

  // ---------- gh ----------
  function findGh() {
    if (ghPath !== undefined && (ghPath === null || fs.existsSync(ghPath))) return ghPath;
    const exe = platform === 'win32' ? 'gh.exe' : 'gh';
    const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    const cands = dirs.map((d) => path.join(d, exe));
    if (platform === 'win32') {
      cands.push('C:\\Program Files\\GitHub CLI\\gh.exe', 'C:\\Program Files (x86)\\GitHub CLI\\gh.exe');
      if (process.env.LOCALAPPDATA) cands.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'GitHub CLI', 'gh.exe'));
    } else cands.push('/usr/bin/gh', '/usr/local/bin/gh', '/snap/bin/gh', '/opt/homebrew/bin/gh', path.join(os.homedir(), '.local', 'bin', 'gh'));
    ghPath = cands.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || null;
    return ghPath;
  }
  const gh = (args, opts = {}) => new Promise((resolve) => {
    execFile(findGh(), args, { windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1' }, ...opts }, (err, stdout, stderr) => resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });

  // ---------- verificação ----------
  async function fetchRelease() {
    if (mockFile) {
      const m = JSON.parse(fs.readFileSync(mockFile, 'utf8'));
      if (m.gh === 'missing') return { status: 'nogh' };
      if (m.gh === 'noauth') return { status: 'noauth' };
      if (m.error) return { status: 'error', message: String(m.error) };
      return { release: m.release || null };
    }
    if (!findGh()) return { status: 'nogh' };
    const auth = await gh(['auth', 'status', '--hostname', 'github.com']);
    if (auth.err) return { status: 'noauth' };
    const r = await gh(['release', 'view', '--repo', REPO, '--json', 'tagName,name,body,publishedAt,assets']);
    if (r.err) return classifyGhError(r.stderr || String(r.err.message));
    try { return { release: JSON.parse(r.stdout) }; } catch { return { status: 'error', message: 'Resposta inesperada do GitHub.' }; }
  }

  async function check({ manual = false } = {}) {
    if (disabled) { set({ status: 'error', message: 'Atualizações desligadas no modo de teste.' }); return view(); }
    if (busy || ['downloading', 'installing'].includes(state.status)) return view();
    busy = true;
    const keep = state.status === 'ready' || state.status === 'available';
    if (manual || !keep) set({ status: 'checking', message: '' });
    try {
      const r = await fetchRelease();
      state = { ...state, lastCheck: Date.now() };
      if (r.status) set({ status: r.status, message: r.message || '', version: '', notes: '', asset: null });
      else {
        const info = evaluateRelease(r.release, state.current, { platform, appImage });
        if (!info) set({ status: 'uptodate', message: '', version: '', notes: '', asset: null });
        else if (state.status === 'ready' && state.version === info.version) set({ status: 'ready' });
        else set({ ...info, status: 'available', pct: 0, message: '', dismissed: state.version === info.version && state.dismissed });
      }
    } catch (e) { set({ status: 'error', message: String((e && e.message) || e).slice(0, 200) }); }
    busy = false;
    return view();
  }

  // ---------- download ----------
  const updDir = () => path.join(os.tmpdir(), 'editor-de-documentos-update');
  async function download() {
    const a = state.asset;
    if (!a || !safeAssetName(a.name)) throw new Error('Esta versão não tem um arquivo para o seu sistema.');
    if (mockFile) {
      for (let p = 0; p <= 100; p += 20) { set({ status: 'downloading', pct: p }); await new Promise((r) => setTimeout(r, 120)); }
      return null;
    }
    const dir = updDir();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, a.name);
    set({ status: 'downloading', pct: 0, message: '' });
    const timer = setInterval(() => {
      try { if (a.size) set({ pct: Math.min(99, Math.round((fs.statSync(file).size / a.size) * 100)) }); } catch { /* ainda não criou */ }
    }, 400);
    let r;
    try { r = await gh(['release', 'download', state.tag, '--repo', REPO, '--pattern', a.name, '--dir', dir, '--clobber'], { timeout: 30 * 60 * 1000 }); } finally { clearInterval(timer); }
    if (r.err) throw new Error(classifyGhError(r.stderr).message || 'Falha ao baixar a atualização.');
    let size = 0;
    try { size = fs.statSync(file).size; } catch { /* não baixou */ }
    if (!size || (a.size && size !== a.size)) throw new Error('O arquivo baixado está incompleto. Tente de novo.');
    return file;
  }

  // ---------- instalação ----------
  async function confirmInstall() {
    const win = getWin();
    const dirty = !!hooks.isDirty?.();
    const latex = hooks.mode?.() === 'latex';
    const v = state.version;
    const buttons = dirty && !latex ? ['Salvar e atualizar', 'Atualizar sem salvar', 'Depois'] : ['Atualizar agora', 'Depois'];
    const { response } = await dialog.showMessageBox(win, {
      type: 'question', title: 'Editor', noLink: true, buttons, defaultId: 0, cancelId: buttons.length - 1,
      message: `A versão ${v} está pronta para instalar.`,
      detail: dirty && !latex ? 'O aplicativo será fechado e reaberto. Há alterações não salvas neste documento.' : 'O aplicativo será fechado e reaberto.',
    });
    if (response === buttons.length - 1) return null;
    return dirty && !latex && response === 0 ? 'save' : dirty && latex ? 'save' : 'now';
  }

  const win32Args = ['--updated', '/S', '--force-run'];
  function makeApply(file) {
    if (platform === 'win32') {
      return () => { spawn(file, win32Args, { detached: true, stdio: 'ignore', windowsHide: false }).unref(); };
    }
    if (appImage) {
      return () => {
        const target = process.env.APPIMAGE;
        const cands = [target, path.join(path.dirname(target), path.basename(file)), path.join(os.homedir(), '.local', 'bin', path.basename(file))];
        let done = null;
        for (const dest of cands) {
          try {
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            const tmp = `${dest}.new`;
            fs.copyFileSync(file, tmp);
            fs.chmodSync(tmp, 0o755);
            fs.renameSync(tmp, dest);
            done = dest; break;
          } catch { /* tenta o próximo destino */ }
        }
        // mantém o atalho do menu de aplicativos (integração do AppImage) apontando para o arquivo novo
        if (done) { try { hooks.appImageReplaced?.(done); } catch { /* integração é opcional */ } app.relaunch({ execPath: done, args: [] }); } else app.relaunch();
      };
    }
    return () => new Promise((resolve) => {
      execFile('pkexec', ['apt-get', 'install', '-y', file], { timeout: 10 * 60 * 1000 }, () => { app.relaunch(); resolve(); });
    });
  }
  const hasPkexec = () => (process.env.PATH || '/usr/bin').split(path.delimiter).concat(['/usr/bin', '/bin']).some((d) => { try { return fs.statSync(path.join(d, 'pkexec')).isFile(); } catch { return false; } });

  let flowRunning = false;
  let downloaded = null;
  async function downloadAndInstall() {
    if (flowRunning) return view();
    if (!['available', 'ready', 'error'].includes(state.status) || !state.version) return view();
    flowRunning = true;
    try {
      if (!mockFile && !app.isPackaged) { set({ status: 'error', message: 'A atualização só funciona no app instalado (não no modo de desenvolvimento).' }); return view(); }
      if (!state.asset) { set({ status: 'error', message: 'Esta versão não tem um arquivo para o seu sistema operacional.' }); return view(); }
      if (!mockFile && platform === 'linux' && !appImage && !hasPkexec()) {
        // sem pkexec: baixa e mostra a pasta para instalar à mão
        const f = await download();
        shell.showItemInFolder(f);
        set({ status: 'error', message: `Baixado em ${path.dirname(f)}. Instale o arquivo .deb com o gerenciador de pacotes (o pkexec não foi encontrado).` });
        return view();
      }
      let file = state.status === 'ready' && downloaded && fs.existsSync(downloaded) ? downloaded : null;
      if (!file) { file = await download(); downloaded = file; set({ status: 'ready', pct: 100 }); }
      if (mockFile) { set({ status: 'ready', pct: 100, message: 'Modo de teste: a instalação não foi executada.' }); return view(); }
      const how = await confirmInstall();
      if (!how) return view();
      set({ status: 'installing', message: 'Instalando…' });
      const apply = makeApply(file);
      pendingInstall = async () => { try { await apply(); } catch { /* o app reabre mesmo assim */ } };
      setTimeout(() => { pendingInstall = null; }, 5 * 60 * 1000).unref?.(); // salvar cancelado: não instala depois, de surpresa
      if (how === 'save') hooks.saveThenClose?.();
      else { hooks.forceQuit?.(); app.quit(); }
    } catch (e) {
      set({ status: 'error', message: String((e && e.message) || e).slice(0, 240) });
    } finally { flowRunning = false; }
    return view();
  }

  app.on('will-quit', (e) => {
    if (!pendingInstall) return;
    const p = pendingInstall; pendingInstall = null;
    e.preventDefault();
    Promise.resolve(p()).finally(() => app.exit(0));
  });

  // ---------- IPC ----------
  ipcMain.handle('update:get-state', () => view());
  ipcMain.handle('update:check', () => check({ manual: true }));
  ipcMain.handle('update:install', () => downloadAndInstall());
  ipcMain.handle('update:later', () => { set({ dismissed: true }); return view(); });
  ipcMain.handle('update:skip', (_e, v) => { prefs.skipped = String(v || state.version || ''); savePrefs(); broadcast(); return view(); });
  ipcMain.handle('update:set-auto', (_e, on) => { prefs.autoCheck = !!on; savePrefs(); broadcast(); return view(); });
  ipcMain.on('update:open-release', () => { shell.openExternal(RELEASES_URL); });

  // ---------- agenda ----------
  if (!disabled) {
    app.whenReady().then(() => {
      const tick = () => { if (prefs.autoCheck || mockFile) check(); };
      setTimeout(tick, mockFile ? 400 : FIRST_CHECK_MS).unref?.();
      setInterval(tick, EVERY_MS).unref?.();
    });
  }
  return { check, getState: view };
};
