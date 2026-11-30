// Processo principal de captura: sobe o main.js real, troca o teste de fumaça do modo por uma captura nas 2 paletas.
const path = require('path');
const fs = require('fs');
const root = path.join(__dirname, '..');
const mode = process.env.CAPTURE_MODE;
const smokeFile = mode === 'word' ? 'smoke.js' : `smoke-${mode}.js`;
const key = require.resolve(path.join(root, smokeFile));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
require.cache[key] = { id: key, filename: key, loaded: true, exports: (win) => {
  setTimeout(() => process.exit(2), 60000);
  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      for (const pal of ['cereja', 'tradicional']) {
        await win.webContents.executeJavaScript(`localStorage.setItem('app-palette', '${pal}'); true`);
        const loaded = new Promise((r) => win.webContents.once('did-finish-load', r));
        win.webContents.reload();
        await loaded; await wait(1800);
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(process.env.CAPTURE_OUT, `${mode}-${pal}.png`), img.toPNG());
      }
      await win.webContents.executeJavaScript(`localStorage.removeItem('app-palette'); true`);
    } catch (e) { console.error(e); }
    process.exit(0);
  });
} };
require('electron').app.setAppPath(root);
require('../main.js');
