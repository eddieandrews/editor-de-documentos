// Gera build/icon.png (512x512, transparente) a partir do logotipo do aplicativo (src/logos.js), renderizando o SVG
// numa janela invisível do Electron. Uso: electron scripts/render-icon.js   (ou: node scripts/make-icon.js)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
// src/logos.js é módulo ES (sem dependências): tira os "export" e avalia
const code = fs.readFileSync(path.join(root, 'src', 'logos.js'), 'utf8').replace(/^export /gm, '');
const { LOGOS } = new Function(`${code}; return { LOGOS };`)();

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const outDir = path.join(root, 'build');
  fs.mkdirSync(outDir, { recursive: true });
  const n = 512;
  const win = new BrowserWindow({ show: false, width: n, height: n, useContentSize: true, transparent: true, frame: false, webPreferences: { offscreen: true } });
  const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:${n}px;height:${n}px}</style>${LOGOS.app}`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 500));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(outDir, 'icon.png'), img.toPNG());
  fs.writeFileSync(path.join(outDir, 'icon-256.png'), img.resize({ width: 256, height: 256, quality: 'best' }).toPNG());
  console.log('build/icon.png', img.getSize(), '+ build/icon-256.png');
  app.quit();
});
