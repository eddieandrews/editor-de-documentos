// Modo Apresentação: abre uma janela em tela cheia (no segundo monitor, se houver) que mostra um PDF
// como slides. Fontes: o documento do modo Documentos (impresso em PDF), o PDF compilado do LaTeX
// ou um arquivo PDF escolhido pelo usuário. Com source 'deck' (modo Apresentações), mostra os slides
// em show.html; com o modo do apresentador e dois monitores, abre também a janela do apresentador.
const { BrowserWindow, dialog, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

module.exports = function register(ipcMain, getWin, pdfOptions) {
  let presentWin = null;
  let presenterWin = null;
  const store = path.join(app.getPath('userData'), 'present.json');
  const prefs = () => { try { return JSON.parse(fs.readFileSync(store, 'utf8')); } catch { return {}; } };
  const savePrefs = (patch) => { try { fs.writeFileSync(store, JSON.stringify({ ...prefs(), ...patch })); } catch { /* ignora */ } };
  const recent = () => (prefs().recent || []).filter((p) => fs.existsSync(p));
  const remember = (file) => savePrefs({ recent: [file, ...recent().filter((p) => p !== file)].slice(0, 8) });

  let pending = null; // Promise<{ data, title, page }>: a janela abre antes do PDF ficar pronto
  let deckData = null; // { deck, title, start, loop, windowed } (modo Apresentações)
  let cache = null;   // { key, data }: último PDF gerado do documento (mesma versão = reaproveita)

  const closeAll = () => {
    for (const w of [presentWin, presenterWin]) if (w && !w.isDestroyed()) w.close();
  };
  function makeWindow(bounds, { fullscreen = true, title, page = 'present.html' }) {
    const w = new BrowserWindow({
      ...bounds, fullscreen, frame: !fullscreen, backgroundColor: '#000000', autoHideMenuBar: true, show: false, title,
      webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    w.loadFile(path.join(__dirname, '..', page));
    return w;
  }

  async function open({ source, data, title, page, monitor, key, deck, start, presenter, loop, windowed, temp }) {
    const win = getWin();
    // 1) o que é rápido: escolher o arquivo
    let file = null;
    if (source === 'file') {
      const r = await dialog.showOpenDialog(win, { title: 'Apresentar PDF', filters: [{ name: 'PDF', extensions: ['pdf'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return false;
      file = r.filePaths[0];
    } else if (source === 'path') {
      if (!/[.]pdf$/i.test(data) || !fs.existsSync(data)) throw new Error('Arquivo PDF não encontrado.');
      file = data;
    }
    // temp: PDF de trabalho do app (ex.: saída do LaTeX): mantém o título dado e não entra nos recentes
    if (file && !(temp && title)) { title = path.basename(file, '.pdf'); remember(file); }
    title = title || 'Apresentação';
    page = Math.max(1, page || 1);
    if (source === 'deck') {
      if (!deck?.slides?.length) throw new Error('A apresentação não tem slides.');
      deckData = { deck, title, start: start || 0, loop: !!loop, windowed: !!windowed };
      pending = null;
    } else {
      deckData = null;
      // 2) o demorado (gerar ou ler o PDF) acontece com a janela já aberta, mostrando "Preparando..."
      pending = (async () => {
        let pdf = data;
        if (source === 'word') {
          if (key && cache && cache.key === key) pdf = cache.data;
          else { pdf = await win.webContents.printToPDF(pdfOptions()); if (key) cache = { key, data: pdf }; }
        }
        else if (file) pdf = await fs.promises.readFile(file);
        if (!pdf || !pdf.length) throw new Error('Não há PDF para apresentar.');
        return { data: Buffer.from(pdf), title, page };
      })();
      pending.catch(() => {});
    }

    // monitor: por padrão a mesma tela do editor; "outro" = projetor/TV (lembrado para a próxima vez)
    const displays = screen.getAllDisplays();
    const here = screen.getDisplayMatching(win.getBounds());
    const other = displays.find((d) => d.id !== here.id);
    const useOther = (monitor || prefs().monitor) === 'other';
    closeAll();
    const pageFile = source === 'deck' ? 'show.html' : 'present.html';
    // apresentação com o modo do apresentador: plateia no outro monitor, apresentador nesta tela
    const dual = source === 'deck' && presenter && other && !windowed;
    const target = dual ? other : (useOther ? other : null) || here;
    if (windowed) {
      const wa = here.workArea;
      const w = Math.round(wa.width * 0.8); const h = Math.round(wa.height * 0.8);
      presentWin = makeWindow({ x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + Math.round((wa.height - h) / 2), width: w, height: h }, { fullscreen: false, title, page: pageFile });
    } else {
      presentWin = makeWindow({ x: target.bounds.x, y: target.bounds.y, width: target.bounds.width, height: target.bounds.height }, { title, page: pageFile });
    }
    const win1 = presentWin;
    win1.once('ready-to-show', () => { if (!windowed) win1.setAlwaysOnTop(true, 'screen-saver'); win1.show(); win1.moveTop(); if (!dual) win1.focus(); });
    win1.on('closed', () => { if (presentWin === win1) presentWin = null; if (presenterWin && !presenterWin.isDestroyed()) presenterWin.close(); if (!win.isDestroyed()) win.focus(); });
    if (dual) {
      presenterWin = makeWindow({ x: here.bounds.x, y: here.bounds.y, width: here.bounds.width, height: here.bounds.height }, { title: `${title} - Modo do Apresentador`, page: pageFile });
      const pw = presenterWin;
      pw.once('ready-to-show', () => { pw.show(); pw.focus(); });
      pw.on('closed', () => { if (presenterWin === pw) presenterWin = null; if (presentWin && !presentWin.isDestroyed()) presentWin.close(); });
    }
    return { screens: displays.length, external: target.id !== here.id, presenter: !!dual };
  }

  ipcMain.handle('present-open', async (_e, opts) => {
    try { return { ok: true, value: await open(opts || {}) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('present-data', async (e) => {
    if (deckData) return { ...deckData, role: presenterWin && !presenterWin.isDestroyed() && e.sender === presenterWin.webContents ? 'presenter' : 'audience' };
    if (!pending) return null;
    try { const c = await pending; return { data: new Uint8Array(c.data), title: c.title, page: c.page }; } catch (err) { return { error: err.message }; }
  });
  // estado da apresentação de slides: o que muda numa janela vai para a outra
  ipcMain.on('present-sync', (e, state) => {
    for (const w of [presentWin, presenterWin]) if (w && !w.isDestroyed() && w.webContents !== e.sender) w.webContents.send('present-sync', state);
  });
  // passa a apresentação para a próxima tela (tecla T) e lembra a escolha; com o apresentador, troca as duas
  ipcMain.handle('present-move', () => {
    if (!presentWin || presentWin.isDestroyed()) return null;
    const displays = screen.getAllDisplays();
    if (displays.length < 2) return { screens: 1 };
    const cur = screen.getDisplayMatching(presentWin.getBounds());
    const next = displays[(displays.findIndex((d) => d.id === cur.id) + 1) % displays.length];
    const moveTo = (w, d) => { w.setFullScreen(false); w.setBounds(d.bounds); w.setFullScreen(true); };
    moveTo(presentWin, next);
    if (presenterWin && !presenterWin.isDestroyed()) { moveTo(presenterWin, cur); presenterWin.focus(); } else presentWin.focus();
    const here = screen.getDisplayMatching(getWin().getBounds());
    savePrefs({ monitor: next.id === here.id ? 'same' : 'other' });
    return { screens: displays.length };
  });
  ipcMain.handle('present-screens', () => ({ count: screen.getAllDisplays().length, monitor: prefs().monitor || 'same' }));
  ipcMain.handle('present-set-monitor', (_e, m) => { savePrefs({ monitor: m === 'other' ? 'other' : 'same' }); return true; });
  ipcMain.handle('present-recent', () => recent().map((p) => ({ path: p, name: path.basename(p) })));
  ipcMain.on('present-close', () => closeAll());
  return { open, get window() { return presentWin; }, get presenter() { return presenterWin; } };
};
