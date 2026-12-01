// Preload de teste (SMOKE, invisível): troca navigator.clipboard por uma área de transferência em memória do processo principal.
const { contextBridge, ipcRenderer, webFrame } = require('electron');
try {
  contextBridge.exposeInMainWorld('__smokeClip', {
    read: () => ipcRenderer.sendSync('smoke-clip-read'),
    write: (d) => ipcRenderer.sendSync('smoke-clip-write', d),
  });
  webFrame.executeJavaScript(`(() => {
    const C = window.__smokeClip; if (!C) return;
    const b64 = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.readAsDataURL(blob); });
    const toBlob = (b) => { const u = Uint8Array.from(atob(b), (c) => c.charCodeAt(0)); return new Blob([u], { type: 'image/png' }); };
    const fake = {
      readText: async () => C.read().text || '',
      writeText: async (t) => { C.write({ text: String(t) }); },
      read: async () => { const d = C.read(); const o = {}; if (d.text) o['text/plain'] = new Blob([d.text], { type: 'text/plain' }); if (d.html) o['text/html'] = new Blob([d.html], { type: 'text/html' }); if (d.png) o['image/png'] = toBlob(d.png); return Object.keys(o).length ? [{ types: Object.keys(o), getType: async (t) => o[t] }] : []; },
      write: async (items) => { const d = {}; for (const it of items) for (const t of it.types) { const bl = await it.getType(t); if (t === 'text/plain') d.text = await bl.text(); else if (t === 'text/html') d.html = await bl.text(); else if (t === 'image/png') d.png = await b64(bl); } C.write(d); },
      addEventListener() {}, removeEventListener() {},
    };
    try { Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => fake, configurable: true }); } catch (e) {}
  })()`);
} catch (e) { /* página sem ponte */ }
