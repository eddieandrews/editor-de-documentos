// testes automáticos: janelas ocultas, sem foco/tela cheia e com área de transferência isolada (SMOKE_VISIBLE=1 desliga)
if (process.env.SMOKE) { try { require('./smoke-hidden'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; } }
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const { exportDocx } = require('./docx/export');
const { importDocx } = require('./docx/import');
const { routeArgv } = require('./integration/types');

// o ícone/agrupamento da barra de tarefas usa o mesmo AppUserModelID do atalho criado pelo instalador (build.appId)
if (process.platform === 'win32') app.setAppUserModelId('com.eddie.editordocumentos');

let win;
let currentPath = null;
let dirty = false;
let forceClose = false;

const DOCX = [{ name: 'Documento do Word', extensions: ['docx'] }];

// testes automáticos usam um perfil separado (não misturam rascunhos/recentes com o uso real)
if (process.env.SMOKE) app.setPath('userData', path.join(os.tmpdir(), 'editor-smoke-profile' + (/^(claude-)?pdf-/.test(process.env.SMOKE_MODE || '') ? '-' + process.env.SMOKE_MODE : '') + (process.env.SMOKE_PROFILE ? '-' + process.env.SMOKE_PROFILE : '')));

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 700,
    minHeight: 480,
    show: false,
    title: 'Editor',
    backgroundColor: '#f0f0f0',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#f0f0f0', symbolColor: '#1f1f1f', height: 48 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      plugins: true, // visualizador de PDF da pré-visualização de impressão
      spellcheck: true,
    },
  });
  // tela inicial: escolha entre Documentos (Word) e LaTeX. Arquivos passados na linha de comando
  // (Abrir com) vão direto para o modo certo.
  // Abrir com / duplo clique / argumentos de linha de comando: integration/types.js decide o modo de cada extensão
  // (no Linux o %U pode entregar file:///caminho em vez do caminho; extractPaths trata os dois)
  const route = routeArgv(process.argv.slice(1), { appDir: __dirname });
  if (route) { launch = route; load(route.mode); }
  else if (process.env.SMOKE) { const sm = String(process.env.SMOKE_MODE || '').replace(/^(claude|cloud|nav)-/, '').replace(/^pdf-.*/, 'pdf'); load(PAGES[sm] ? sm : 'word'); }
  else load('start');
  win.once('ready-to-show', () => {
    if (!process.env.SMOKE) win.maximize();
    win.show();
  });
  try { session.defaultSession.setSpellCheckerLanguages(['pt-BR']); } catch { /* idioma indisponível */ }

  win.webContents.on('context-menu', (_e, p) => {
    win.webContents.send('context-menu', {
      x: p.x, y: p.y,
      misspelledWord: p.misspelledWord,
      suggestions: p.dictionarySuggestions || [],
      hasSelection: !!p.selectionText,
      isEditable: p.isEditable,
    });
  });
  // links externos nunca abrem dentro do aplicativo
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });

  win.on('close', (e) => {
    if (forceClose || !dirty || process.env.SMOKE) return;
    e.preventDefault();
    // o modo LaTeX salva sozinho: só termina de gravar e fecha, sem perguntar
    if (mode === 'latex') { win.webContents.send('save-then-close'); return; }
    dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Editor',
      message: 'Deseja salvar as alterações feitas neste documento?',
      buttons: ['Salvar', 'Não Salvar', 'Cancelar'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    }).then(({ response }) => {
      if (response === 0) win.webContents.send('save-then-close');
      else if (response === 1) {
        // "Não Salvar" descarta de verdade: o rascunho automático não volta na próxima vez
        win.webContents.executeJavaScript("try { localStorage.removeItem('editor-draft'); localStorage.removeItem('sheet-draft'); localStorage.removeItem('slides-draft'); localStorage.removeItem('pdf-draft') } catch {}").finally(() => { forceClose = true; win.close(); });
      }
    });
  });
}

// ---------- arquivo aberto com o app já em execução (duplo clique / "Abrir com") ----------
let pendingRoute = null;
function applyRoute(r) {
  launch = r; dirty = false; currentPath = null;
  load(r.mode);
}
async function openRouted(r) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (!dirty || process.env.SMOKE) { applyRoute(r); return; }
  pendingRoute = null;
  // o modo LaTeX salva sozinho: grava e só então abre o novo arquivo
  if (mode === 'latex') { pendingRoute = r; win.webContents.send('save-then-close'); return; }
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', title: 'Editor', noLink: true,
    message: 'Deseja salvar as alterações feitas neste documento antes de abrir outro arquivo?',
    buttons: ['Salvar', 'Não Salvar', 'Cancelar'], defaultId: 0, cancelId: 2,
  });
  if (response === 0) { pendingRoute = r; win.webContents.send('save-then-close'); setTimeout(() => { if (pendingRoute === r) pendingRoute = null; }, 5 * 60 * 1000).unref?.(); }
  else if (response === 1) {
    // "Não Salvar" descarta de verdade: o rascunho automático não volta na próxima vez
    try { await win.webContents.executeJavaScript("try { localStorage.removeItem('editor-draft'); localStorage.removeItem('sheet-draft'); localStorage.removeItem('slides-draft'); localStorage.removeItem('pdf-draft') } catch {}"); } catch { /* página trocando */ }
    applyRoute(r);
  }
}
// uma só instância: um segundo "Abrir com" entrega os caminhos à janela que já existe
let gotLock = true;
if (!process.env.SMOKE) {
  gotLock = app.requestSingleInstanceLock();
  if (!gotLock) app.quit();
  else {
    app.on('second-instance', (_e, argv, cwd) => {
      const r = routeArgv(argv.slice(1), { cwd, appDir: __dirname });
      if (r) openRouted(r).catch(() => {});
      else if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    });
  }
}

// ---------- modos (tela inicial, Documentos, LaTeX) ----------
let launch = null; // o que a página recém-carregada deve abrir
let mode = 'start';
const PAGES = { start: 'start.html', word: 'index.html', latex: 'latex.html', sheet: 'sheet.html', slides: 'slides.html', pdf: 'pdf.html', board: 'board.html', library: 'library.html', 'library-reader': 'library-reader.html' };
function load(m) {
  mode = m;
  win.loadFile(PAGES[m]);
}
ipcMain.handle('get-launch', () => { const l = launch; launch = null; return l; });
ipcMain.on('switch-mode', (_e, { mode: m, ...payload }) => {
  if (!PAGES[m]) return;
  launch = { mode: m, ...payload };
  dirty = false;
  currentPath = null;
  load(m);
});

// ---------- arquivos ----------
async function openFile(p) {
  const r = await importDocx(fs.readFileSync(p));
  currentPath = p;
  return { ...r, name: path.basename(p, path.extname(p)), path: p };
}
ipcMain.handle('open-docx', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Abrir', filters: [...DOCX, { name: 'Todos os arquivos', extensions: ['*'] }], properties: ['openFile'] });
  if (canceled || !filePaths[0]) return null;
  return openFile(filePaths[0]);
});
ipcMain.handle('open-path', (_e, p) => openFile(p));

ipcMain.handle('save-docx', async (_e, { doc, page, title, saveAs, suggested, dir }) => {
  let target = currentPath;
  if (process.env.SMOKE_SAVE) target = process.env.SMOKE_SAVE; // teste automático: sem diálogo
  else if (!target || saveAs) {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Salvar Como',
      defaultPath: dir ? path.join(dir, suggested || 'Documento1.docx') : target || path.join(app.getPath('documents'), suggested || 'Documento1.docx'),
      filters: DOCX,
    });
    if (canceled || !filePath) return null;
    target = /\.docx$/i.test(filePath) ? filePath : `${filePath}.docx`;
  }
  const buf = await exportDocx(doc, page, title);
  try {
    fs.writeFileSync(target, buf);
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') throw new Error('O arquivo está aberto em outro programa ou é somente leitura. Use Salvar Como para salvar com outro nome.');
    throw err;
  }
  currentPath = target;
  return { name: path.basename(target), path: target };
});

ipcMain.on('dirty', (_e, v) => { dirty = !!v; });
ipcMain.on('close-now', () => {
  // "Salvar" pedido por um arquivo aberto de fora: depois de salvar, abre o arquivo em vez de fechar o app
  if (pendingRoute) { const r = pendingRoute; pendingRoute = null; applyRoute(r); return; }
  forceClose = true; win.close();
});

// ---------- PDF e impressão ----------
// Página, margens, cabeçalho e rodapé vêm da regra @page que o editor gera (preferCSSPageSize).
const pdfOptions = () => ({ printBackground: true, preferCSSPageSize: true, generateDocumentOutline: true, generateTaggedPDF: true });

ipcMain.handle('export-pdf', async (_e, { open, suggested }) => {
  let target;
  if (open) target = path.join(os.tmpdir(), `editor-visualizacao-${Date.now()}.pdf`);
  else {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Publicar como PDF',
      defaultPath: path.join(currentPath ? path.dirname(currentPath) : app.getPath('documents'), suggested || 'Documento1.pdf'),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return null;
    target = filePath;
  }
  fs.writeFileSync(target, await win.webContents.printToPDF(pdfOptions()));
  if (open) shell.openPath(target);
  return target;
});

let previewFile = null;
ipcMain.handle('preview-pdf', async () => {
  if (previewFile) fs.rm(previewFile, () => {});
  previewFile = path.join(os.tmpdir(), `editor-preview-${Date.now()}.pdf`);
  fs.writeFileSync(previewFile, await win.webContents.printToPDF(pdfOptions()));
  return pathToFileURL(previewFile).href;
});

ipcMain.handle('get-printers', async () => {
  try { return await win.webContents.getPrintersAsync(); } catch { return []; }
});
ipcMain.handle('print', (_e, { deviceName, copies }) => new Promise((resolve) => {
  win.webContents.print({ silent: !!deviceName, deviceName: deviceName || undefined, copies: copies || 1, printBackground: true }, (ok) => resolve(ok));
}));

// ---------- área de transferência / ortografia / links ----------
ipcMain.on('clipboard', (_e, op) => {
  const wc = win.webContents;
  if (['cut', 'copy', 'paste', 'pasteAndMatchStyle', 'selectAll'].includes(op)) wc[op]();
});
ipcMain.on('replace-misspelling', (_e, w) => win.webContents.replaceMisspelling(w));
ipcMain.on('add-to-dictionary', (_e, w) => session.defaultSession.addWordToSpellCheckerDictionary(w));
ipcMain.on('set-spell-lang', (_e, l) => { if (/^[a-z]{2}(-[A-Z]{2})?$/.test(l)) { try { session.defaultSession.setSpellCheckerLanguages([l]); } catch { /* dicionário indisponível */ } } });
ipcMain.on('open-external', (_e, url) => { if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url); });

// ---------- fontes ----------
function regFonts(hive) {
  return new Promise((resolve) => {
    execFile('reg', ['query', `${hive}\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts`], { windowsHide: true }, (err, out) => {
      if (err) return resolve([]);
      const names = [];
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/^\s{4}(.+?)\s+REG_SZ\s+/);
        if (!m) continue;
        for (let n of m[1].replace(/\s*\((TrueType|OpenType|All res)\)\s*$/i, '').split(/\s*&\s*/)) {
          n = n.replace(/\s+(Bold Italic|Bold Oblique|Bold|Italic|Oblique|Regular)$/i, '').trim();
          if (n && !/^@/.test(n) && !/\d+,\d+/.test(n)) names.push(n);
        }
      }
      resolve(names);
    });
  });
}
// Lê peso e itálico da tabela OS/2 do arquivo .ttf/.otf.
function fontInfo(buf) {
  const n = buf.readUInt16BE(4);
  for (let i = 0; i < n; i++) {
    const rec = 12 + i * 16;
    if (buf.toString('latin1', rec, rec + 4) === 'OS/2') {
      const off = buf.readUInt32BE(rec + 8);
      return { weight: buf.readUInt16BE(off + 4), italic: !!(buf.readUInt16BE(off + 62) & 1) };
    }
  }
  return { weight: 400, italic: false };
}
// Fontes da nuvem do Office (Aptos etc.) ficam fora do sistema: o editor as registra via FontFace.
function cloudFonts() {
  const out = [];
  if (!process.env.LOCALAPPDATA) return out;
  const dir = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'FontCache', '4', 'CloudFonts');
  if (!fs.existsSync(dir)) return out;
  for (const family of fs.readdirSync(dir)) {
    const fdir = path.join(dir, family);
    if (!fs.statSync(fdir).isDirectory()) continue;
    for (const f of fs.readdirSync(fdir)) {
      if (!/\.(ttf|otf)$/i.test(f)) continue;
      try {
        const buf = fs.readFileSync(path.join(fdir, f));
        const { weight, italic } = fontInfo(buf);
        out.push({ family, weight, style: italic ? 'italic' : 'normal', data: buf });
      } catch { /* arquivo ilegível */ }
    }
  }
  return out;
}
// Linux: famílias instaladas via fontconfig (fc-list); sem ele, lê os nomes dos arquivos nas pastas de fontes.
function linuxFonts() {
  return new Promise((resolve) => {
    execFile('fc-list', [':', 'family'], { maxBuffer: 32 * 1024 * 1024 }, (err, out) => {
      const names = new Set();
      if (!err) {
        for (const line of String(out).split(/\r?\n/)) {
          // "Noto Sans,Noto Sans Light": várias grafias por linha; "\," escapa vírgulas do nome
          for (let n of line.split(/(?<!\\),/)) { n = n.replace(/\\,/g, ',').trim(); if (n && !/^\./.test(n)) names.add(n); }
        }
        if (names.size) return resolve([...names]);
      }
      const dirs = ['/usr/share/fonts', '/usr/local/share/fonts', path.join(os.homedir(), '.fonts'), path.join(os.homedir(), '.local', 'share', 'fonts')];
      const walk = (d, depth) => {
        let ents = [];
        try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
        for (const e of ents) {
          if (e.isDirectory() && depth < 5) walk(path.join(d, e.name), depth + 1);
          else if (/\.(ttf|otf|ttc)$/i.test(e.name)) {
            const n = e.name.replace(/\.[^.]+$/, '').replace(/[-_](Bold ?Italic|BoldOblique|Bold|Italic|Oblique|Regular|Light|Medium|Thin|Black|SemiBold|ExtraBold|Condensed).*$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
            if (n) names.add(n);
          }
        }
      };
      dirs.forEach((d) => walk(d, 0));
      resolve([...names]);
    });
  });
}
ipcMain.handle('list-fonts', async () => {
  if (process.platform === 'linux') return { system: await linuxFonts(), cloud: [] };
  if (process.platform !== 'win32') return { system: [], cloud: [] };
  const [a, b] = await Promise.all([regFonts('HKLM'), regFonts('HKCU')]);
  return { system: [...new Set([...a, ...b])], cloud: cloudFonts() };
});

require('./latex/ipc')(ipcMain, () => win);
require('./claude/ipc')(ipcMain, () => win);
require('./sheet/ipc')(ipcMain, () => win, {});
require('./slides/ipc')(ipcMain, () => win);
require('./pdfedit/ipc')(ipcMain, () => win);
require('./board/ipc')(ipcMain, () => win);
require('./start/ipc')(ipcMain, () => win);
require('./library/ipc')(ipcMain, () => win);
require('./lookup/ipc')(ipcMain, () => win, { claude: require('./claude/ipc').quick });
const system = require('./integration')(ipcMain, () => win);
require('./updater/updater')(ipcMain, () => win, {
  appImageReplaced: (p) => system.refreshPath(p),
  isDirty: () => dirty && !process.env.SMOKE,
  mode: () => mode,
  saveThenClose: () => win.webContents.send('save-then-close'),
  forceQuit: () => { forceClose = true; },
});
const presenter = require('./present/ipc')(ipcMain, () => win, pdfOptions);
require('./cloud/ipc')(ipcMain, () => win, { pdfOptions });

app.whenReady().then(() => {
  if (!gotLock) return;
  createWindow();
  if (process.env.SMOKE) {
    try {
      require(/^nav-/.test(process.env.SMOKE_MODE) ? './smoke-nav' : /^pdf(-[a-z]+)?$/.test(process.env.SMOKE_MODE) ? './smoke-' + process.env.SMOKE_MODE : process.env.SMOKE_MODE === 'board' ? './smoke-board' : process.env.SMOKE_MODE === 'library' ? './smoke-library' : process.env.SMOKE_MODE === 'library-reader' ? './smoke-library-reader' : process.env.SMOKE_MODE === 'slides' ? './smoke-slides' : process.env.SMOKE_MODE === 'claude-pdf' ? './smoke-claude-pdf' : process.env.SMOKE_MODE === 'claude-sheet' ? './smoke-claude-sheet' : /^cloud-/.test(process.env.SMOKE_MODE) ? './smoke-cloud' : process.env.SMOKE_MODE === 'sheet' ? './smoke-sheet' : process.env.SMOKE_MODE === 'present' ? './smoke-present' : /^claude-/.test(process.env.SMOKE_MODE) ? './smoke-claude' : process.env.SMOKE_MODE === 'latex' ? './smoke-latex' : process.env.SMOKE_MODE === 'start' ? './smoke-start' : './smoke')(win);
    } catch (e) {
      console.error('FALHOU: o teste não carregou:', e);
      app.exit(1);
    }
  }
});
app.on('window-all-closed', () => app.quit());
