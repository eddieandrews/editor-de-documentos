const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const { exportDocx } = require('./docx/export');
const { importDocx } = require('./docx/import');

let win;
let currentPath = null;
let dirty = false;
let forceClose = false;

const DOCX = [{ name: 'Documento do Word', extensions: ['docx'] }];

// testes automáticos usam um perfil separado (não misturam rascunhos/recentes com o uso real)
if (process.env.SMOKE) app.setPath('userData', path.join(os.tmpdir(), 'editor-smoke-profile' + (/^(claude-)?pdf-/.test(process.env.SMOKE_MODE || '') ? '-' + process.env.SMOKE_MODE : '')));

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
  // no Linux o "Abrir com" (%U) pode entregar file:///caminho em vez do caminho
  const args = process.argv.slice(1).map((a) => (/^file:\/\//i.test(a) ? require('url').fileURLToPath(a) : a)).filter((a) => !a.startsWith('-') && fs.existsSync(a) && path.resolve(a) !== path.resolve(__dirname) && a !== '.');
  const docxArg = args.find((a) => /\.docx$/i.test(a));
  // pasta só conta como projeto LaTeX se tiver algum .tex
  const isTexDir = (a) => { try { return fs.statSync(a).isDirectory() && fs.readdirSync(a).some((f) => /\.tex$/i.test(f)); } catch { return false; } };
  const texArg = args.find((a) => /\.tex$/i.test(a) || isTexDir(a));
  // PDF (Abrir com > Editor de Documentos): abre a tela inicial e já começa a apresentação
  const pdfArg = args.find((a) => /\.pdf$/i.test(a));
  const sheetArg = args.find((a) => /\.(xlsx|xlsm|csv)$/i.test(a));
  const boardArg = args.find((a) => /\.quadro$/i.test(a));
  const slidesArg = args.find((a) => /\.(pptx|ppsx|potx|pptm)$/i.test(a));
  if (docxArg) { launch = { mode: 'word', open: path.resolve(docxArg) }; load('word'); }
  else if (texArg) { launch = { mode: 'latex', root: isTexDir(texArg) ? path.resolve(texArg) : path.dirname(path.resolve(texArg)) }; load('latex'); }
  else if (sheetArg) { launch = { mode: 'sheet', open: path.resolve(sheetArg) }; load('sheet'); }
  else if (slidesArg) { launch = { mode: 'slides', open: path.resolve(slidesArg) }; load('slides'); }
  else if (boardArg) { launch = { mode: 'board', open: path.resolve(boardArg) }; load('board'); }
  else if (pdfArg) { launch = { mode: 'pdf', open: path.resolve(pdfArg) }; load('pdf'); }
  else if (process.env.SMOKE) { const sm = String(process.env.SMOKE_MODE || '').replace(/^(claude|cloud)-/, '').replace(/^pdf-.*/, 'pdf'); load(PAGES[sm] ? sm : 'word'); }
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
ipcMain.on('close-now', () => { forceClose = true; win.close(); });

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
require('./updater/updater')(ipcMain, () => win, {
  isDirty: () => dirty && !process.env.SMOKE,
  mode: () => mode,
  saveThenClose: () => win.webContents.send('save-then-close'),
  forceQuit: () => { forceClose = true; },
});
const presenter = require('./present/ipc')(ipcMain, () => win, pdfOptions);
require('./cloud/ipc')(ipcMain, () => win, { pdfOptions });

app.whenReady().then(() => {
  createWindow();
  if (process.env.SMOKE) {
    try {
      require(/^pdf(-[a-z]+)?$/.test(process.env.SMOKE_MODE) ? './smoke-' + process.env.SMOKE_MODE : process.env.SMOKE_MODE === 'board' ? './smoke-board' : process.env.SMOKE_MODE === 'library' ? './smoke-library' : process.env.SMOKE_MODE === 'library-reader' ? './smoke-library-reader' : process.env.SMOKE_MODE === 'slides' ? './smoke-slides' : process.env.SMOKE_MODE === 'claude-pdf' ? './smoke-claude-pdf' : process.env.SMOKE_MODE === 'claude-sheet' ? './smoke-claude-sheet' : /^cloud-/.test(process.env.SMOKE_MODE) ? './smoke-cloud' : process.env.SMOKE_MODE === 'sheet' ? './smoke-sheet' : process.env.SMOKE_MODE === 'present' ? './smoke-present' : /^claude-/.test(process.env.SMOKE_MODE) ? './smoke-claude' : process.env.SMOKE_MODE === 'latex' ? './smoke-latex' : process.env.SMOKE_MODE === 'start' ? './smoke-start' : './smoke')(win);
    } catch (e) {
      console.error('FALHOU: o teste não carregou:', e);
      app.exit(1);
    }
  }
});
app.on('window-all-closed', () => app.quit());
