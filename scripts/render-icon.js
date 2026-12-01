// Gera build/icon.png (512x512, transparente) a partir do logotipo do aplicativo (src/logos.js), renderizando o SVG
// numa janela invisível do Electron. Uso: electron scripts/render-icon.js   (ou: node scripts/make-icon.js)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
// src/logos.js é módulo ES (sem dependências): tira os "export" e avalia
const code = fs.readFileSync(path.join(root, 'src', 'logos.js'), 'utf8').replace(/^export /gm, '');
const { LOGOS } = new Function(`${code}; return { LOGOS };`)();

// ICO com entradas PNG (aceito pelo Windows Vista em diante): cabeçalho + diretório + imagens
function makeIco(pngs) {
  const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = 6 + 16 * pngs.length;
  const dir = []; const data = [];
  for (const { size, buf } of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0); e.writeUInt8(size >= 256 ? 0 : size, 1); e.writeUInt8(0, 2); e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(buf.length, 8); e.writeUInt32LE(offset, 12);
    offset += buf.length; dir.push(e); data.push(buf);
  }
  return Buffer.concat([head, ...dir, ...data]);
}
const LINUX_SIZES = [16, 24, 32, 48, 64, 128, 256, 512]; // hicolor (integration/linux.js ICON_SIZES)
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
// tipos que dividem o logotipo de uma ferramenta ganham uma etiqueta com a extensão
const BADGE = { xlsm: 'XLSM', csv: 'CSV', bib: 'BIB' };
const { FILE_TYPES } = require('../integration/types');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const outDir = path.join(root, 'build');
  fs.mkdirSync(outDir, { recursive: true });
  const n = 512;
  const win = new BrowserWindow({ show: false, width: n, height: n, useContentSize: true, transparent: true, frame: false, webPreferences: { offscreen: true } });
  const render = async (svg, badge) => {
    const tag = badge ? `<div style="position:absolute;right:20px;bottom:22px;background:#1f1f1f;color:#fff;border-radius:34px;padding:10px 34px;font:700 ${badge.length > 3 ? 84 : 100}px/1.15 Segoe UI,Arial,sans-serif;letter-spacing:2px">${badge}</div>` : '';
    const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:${n}px;height:${n}px}</style>${svg}${tag}`;
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise((r) => setTimeout(r, 400));
    return win.webContents.capturePage();
  };
  const at = (img, s) => (s === n ? img : img.resize({ width: s, height: s, quality: 'best' })).toPNG();

  const img = await render(LOGOS.app);
  fs.writeFileSync(path.join(outDir, 'icon.png'), img.toPNG());
  fs.writeFileSync(path.join(outDir, 'icon-256.png'), img.resize({ width: 256, height: 256, quality: 'best' }).toPNG());
  console.log('build/icon.png', img.getSize(), '+ build/icon-256.png');

  // ícones em vários tamanhos para o Linux (hicolor): build/icons/<n>x<n>.png
  fs.mkdirSync(path.join(outDir, 'icons'), { recursive: true });
  for (const s of LINUX_SIZES) fs.writeFileSync(path.join(outDir, 'icons', `${s}x${s}.png`), at(img, s));
  console.log('build/icons/', LINUX_SIZES.join(', '));

  // ícone de cada tipo de arquivo (Windows): build/fileicons/<ext>.ico, a partir do logotipo da ferramenta que abre o tipo
  fs.mkdirSync(path.join(outDir, 'fileicons'), { recursive: true });
  const cache = {};
  for (const t of FILE_TYPES) {
    const key = `${t.logo}|${BADGE[t.ext] || ''}`;
    cache[key] = cache[key] || await render(LOGOS[t.logo], BADGE[t.ext]);
    fs.writeFileSync(path.join(outDir, 'fileicons', `${t.ext}.ico`), makeIco(ICO_SIZES.map((size) => ({ size, buf: at(cache[key], size) }))));
  }
  console.log('build/fileicons/', FILE_TYPES.map((t) => t.ext + '.ico').join(', '));
  app.quit();
});
