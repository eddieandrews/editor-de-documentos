// Modo invisível dos testes automáticos (SMOKE): nenhuma janela aparece, nada rouba o foco, nada entra em tela cheia
// e a área de transferência do sistema nunca é tocada. Desligue com SMOKE_VISIBLE=1 (depuração).
// Carregado por main.js só quando process.env.SMOKE está definido.
const path = require('path');
const electron = require('electron');
const { app, session } = electron;

if (process.env.SMOKE_VISIBLE) {
  module.exports = { hidden: false };
} else {
  // o Chromium não pode reduzir a prioridade de páginas ocultas (timers, rAF, canvas do pdf.js, capturePage)
  for (const k of ['disable-renderer-backgrounding', 'disable-background-timer-throttling', 'disable-backgrounding-occluded-windows']) app.commandLine.appendSwitch(k);
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWindowOcclusion');

  // ---------- janelas: sempre ocultas ----------
  const RealBW = electron.BrowserWindow;
  const P = RealBW.prototype;
  const origIsVisible = P.isVisible;
  class HiddenBW extends RealBW {
    constructor(o = {}) {
      super({
        ...o, show: false, fullscreen: false, kiosk: false, skipTaskbar: true, alwaysOnTop: false,
        webPreferences: { ...(o.webPreferences || {}), backgroundThrottling: false, offscreen: process.env.SMOKE_OSR !== '0' },
      });
      this.__fs = !!o.fullscreen;
      this.__vis = false;
    }
  }
  // estáticos nativos filtram por construtor exato: refaz com BaseWindow
  const all = () => electron.BaseWindow.getAllWindows().filter((w) => w instanceof RealBW);
  HiddenBW.getAllWindows = all;
  HiddenBW.getFocusedWindow = () => null;
  HiddenBW.fromId = (id) => all().find((w) => w.id === id) || null;
  HiddenBW.fromWebContents = (wc) => all().find((w) => w.webContents === wc) || null;
  const noop = function () {};
  P.show = P.showInactive = function () { this.__vis = true; this.emit('show'); };
  P.hide = function () { this.__vis = false; this.emit('hide'); };
  P.isVisible = function () { return !!this.__vis; };
  for (const m of ['focus', 'blur', 'maximize', 'unmaximize', 'minimize', 'restore', 'moveTop', 'setAlwaysOnTop', 'flashFrame', 'setKiosk', 'setSimpleFullScreen', 'setSkipTaskbar']) P[m] = noop;
  P.setFullScreen = function (v) { this.__fs = !!v; this.emit(v ? 'enter-full-screen' : 'leave-full-screen'); };
  P.isFullScreen = function () { return !!this.__fs; };
  // todo require('electron') feito depois daqui enxerga a subclasse (o export original não é redefinível)
  const Module = require('module');
  const origLoad = Module._load;
  const wrapped = new Proxy(electron, { get: (t, k) => (k === 'BrowserWindow' ? HiddenBW : t[k]) });
  Module._load = function (request, ...rest) { return request === 'electron' ? wrapped : origLoad.call(this, request, ...rest); };

  // guarda: se qualquer janela ficar realmente visível, o teste falha
  setInterval(() => {
    for (const w of all()) {
      if (w.isDestroyed() || !origIsVisible.call(w)) continue;
      console.error('FALHOU: janela visível no modo invisível:', w.getTitle());
      process.exitCode = 1;
      try { w.setOpacity(0); } catch { /* ok */ }
    }
  }, 250).unref();

  // ---------- diálogos nativos: nunca aparecem ----------
  const { dialog } = electron;
  const seen = (n, a) => console.log(`[smoke-hidden] diálogo ${n} simulado (cancelado)${a[a.length - 1] && a[a.length - 1].title ? ': ' + a[a.length - 1].title : ''}`);
  dialog.showOpenDialog = async (...a) => { seen('showOpenDialog', a); return { canceled: true, filePaths: [] }; };
  dialog.showSaveDialog = async (...a) => { seen('showSaveDialog', a); return { canceled: true, filePath: undefined }; };
  dialog.showMessageBox = async (...a) => { const o = a[a.length - 1] || {}; seen('showMessageBox', a); return { response: Number.isInteger(o.cancelId) ? o.cancelId : 0, checkboxChecked: false }; };
  dialog.showMessageBoxSync = (...a) => { const o = a[a.length - 1] || {}; seen('showMessageBoxSync', a); return Number.isInteger(o.cancelId) ? o.cancelId : 0; };
  dialog.showOpenDialogSync = () => undefined;
  dialog.showSaveDialogSync = () => undefined;
  dialog.showErrorBox = (t, c) => console.log('[smoke-hidden] showErrorBox:', t, c);

  // ---------- área de transferência isolada (em memória) ----------
  const vc = { text: '', html: '', png: '' };
  const reset = () => { vc.text = ''; vc.html = ''; vc.png = ''; };
  const cb = electron.clipboard;
  const img2b64 = (i) => (i && !i.isEmpty() ? i.toPNG().toString('base64') : '');
  Object.assign(cb, {
    writeText: (t) => { reset(); vc.text = String(t); },
    readText: () => vc.text,
    writeHTML: (h) => { reset(); vc.html = String(h); },
    readHTML: () => vc.html,
    writeImage: (i) => { reset(); vc.png = img2b64(i); },
    readImage: () => (vc.png ? electron.nativeImage.createFromBuffer(Buffer.from(vc.png, 'base64')) : electron.nativeImage.createEmpty()),
    write: (d) => { reset(); vc.text = d.text || ''; vc.html = d.html || ''; vc.png = img2b64(d.image); },
    clear: reset,
    availableFormats: () => [vc.text && 'text/plain', vc.html && 'text/html', vc.png && 'image/png'].filter(Boolean),
    has: (f) => cb.availableFormats().includes(f),
    readRTF: () => '', writeRTF: () => {},
  });
  electron.ipcMain.on('smoke-clip-read', (e) => { e.returnValue = { ...vc }; });
  electron.ipcMain.on('smoke-clip-write', (e, d) => { reset(); vc.text = d.text || ''; vc.html = d.html || ''; vc.png = d.png || ''; e.returnValue = true; });

  // navigator.clipboard (renderer): preload de teste em todas as páginas
  const injectPreload = () => { try { session.defaultSession.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'smoke-preload.js') }); } catch (e) { console.error('smoke-hidden: registerPreloadScript', e.message); } };
  if (app.isReady()) injectPreload(); else app.whenReady().then(injectPreload);

  // copiar/colar/recortar do webContents: eventos de clipboard sintéticos com a área de transferência virtual
  const dispatchPaste = (wc, plain) => wc.executeJavaScript(`(function (d, plain) {
    const dt = new DataTransfer();
    if (d.text) dt.setData('text/plain', d.text);
    if (d.html && !plain) dt.setData('text/html', d.html);
    if (d.png && !plain) { const u = Uint8Array.from(atob(d.png), (c) => c.charCodeAt(0)); dt.items.add(new File([u], 'image.png', { type: 'image/png' })); }
    const t = document.activeElement || document.body;
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    if (t.dispatchEvent(ev) && d.text) {
      if (t.isContentEditable) { if (d.html && !plain) document.execCommand('insertHTML', false, d.html); else document.execCommand('insertText', false, d.text); }
      else if (/^(INPUT|TEXTAREA)$/.test(t.tagName)) document.execCommand('insertText', false, d.text);
    }
    return true;
  })(${JSON.stringify({ ...vc })}, ${!!plain})`, true);
  const dispatchCopy = async (wc, cut) => {
    const r = await wc.executeJavaScript(`(function (cut) {
      const dt = new DataTransfer();
      const t = document.activeElement || document.body;
      const ev = new ClipboardEvent(cut ? 'cut' : 'copy', { clipboardData: dt, bubbles: true, cancelable: true });
      const notPrevented = t.dispatchEvent(ev);
      let text = dt.getData('text/plain'), html = dt.getData('text/html');
      if (notPrevented && !text) {
        if (/^(INPUT|TEXTAREA)$/.test(t.tagName)) text = t.value.slice(t.selectionStart, t.selectionEnd); else text = String(getSelection());
        if (cut && text && (t.isContentEditable || /^(INPUT|TEXTAREA)$/.test(t.tagName))) document.execCommand('delete');
      }
      return { text, html, has: !!(text || html) };
    })(${!!cut})`, true);
    if (r && r.has) { reset(); vc.text = r.text || ''; vc.html = r.html || ''; }
  };
  app.on('web-contents-created', (_e, wc) => {
    const proto = Object.getPrototypeOf(wc);
    if (!Object.prototype.hasOwnProperty.call(proto, '__smokePatched')) {
      proto.__smokePatched = true;
      proto.paste = function () { return dispatchPaste(this, false).catch(() => {}); };
      proto.pasteAndMatchStyle = function () { return dispatchPaste(this, true).catch(() => {}); };
      proto.copy = function () { return dispatchCopy(this, false).catch(() => {}); };
      proto.cut = function () { return dispatchCopy(this, true).catch(() => {}); };
    }
    // página sem foco não recebe teclas de sendInputEvent: dá foco ao conteúdo (o foco do SO continua intocado, a janela é oculta)
    const giveFocus = () => { try { if (!wc.isDestroyed()) wc.focus(); } catch { /* ok */ } };
    for (const ev of ["dom-ready", "did-finish-load", "did-navigate-in-page"]) wc.on(ev, giveFocus);
    // Ctrl+C/X/V enviados por sendInputEvent: roteados para a área de transferência virtual
    wc.on('before-input-event', (ev, input) => {
      if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt) return;
      const k = String(input.key).toLowerCase();
      if (k === 'c') { ev.preventDefault(); wc.copy(); }
      else if (k === 'x') { ev.preventDefault(); wc.cut(); }
      else if (k === 'v') { ev.preventDefault(); if (input.shift) wc.pasteAndMatchStyle(); else wc.paste(); }
    });
  });
  module.exports = { hidden: true, clipboard: vc };
}
