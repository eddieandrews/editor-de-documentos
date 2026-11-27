// Canal IPC `pdf:compress`: compacta um PDF (imagens recodificadas com nativeImage) e grava como novo arquivo.
// Argumento: { data: Uint8Array, quality: 'high'|'medium'|'low', maxDpi?, suggested, save = true }
// Valor: { path, name, before, after, recoded, images } (ou { bytes, ... } com save:false).
const { dialog, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { compressPdf } = require('./compress');

// recodifica com o Chromium: reduz para o tamanho alvo e grava JPEG
async function recodeNative(img) {
  let ni;
  if (img.kind === 'jpeg') ni = nativeImage.createFromBuffer(Buffer.from(img.data));
  else {
    const px = img.width * img.height;
    const bgra = Buffer.alloc(px * 4);
    const d = img.data;
    if (img.comps === 3) for (let i = 0, o = 0, s = 0; i < px; i++, o += 4, s += 3) { bgra[o] = d[s + 2]; bgra[o + 1] = d[s + 1]; bgra[o + 2] = d[s]; bgra[o + 3] = 255; }
    else for (let i = 0, o = 0; i < px; i++, o += 4) { bgra[o] = bgra[o + 1] = bgra[o + 2] = d[i]; bgra[o + 3] = 255; }
    ni = nativeImage.createFromBitmap(bgra, { width: img.width, height: img.height });
  }
  const sz = ni.getSize();
  if (!sz.width || !sz.height) return null;
  if (img.targetWidth < sz.width) ni = ni.resize({ width: img.targetWidth, height: img.targetHeight, quality: 'best' });
  const s2 = ni.getSize();
  return { data: new Uint8Array(ni.toJPEG(img.quality)), width: s2.width, height: s2.height };
}

module.exports = function register(ipcMain, getWin) {
  ipcMain.handle('pdf:compress', async (_e, a) => {
    try {
      const arg = a || {};
      const bytes = Buffer.from(arg.data);
      const r = await compressPdf(new Uint8Array(bytes), { quality: arg.quality, maxDpi: arg.maxDpi, removeMetadata: arg.removeMetadata, recode: recodeNative });
      const info = { before: r.before, after: r.after, recoded: r.recoded, images: r.images, noGain: !!r.noGain };
      if (arg.save === false) return { ok: true, value: { ...info, bytes: r.bytes } };
      let target = process.env.SMOKE_SAVE_PDF;
      if (!target) {
        const name = String(arg.suggested || 'Documento-compactado.pdf').replace(/[\\/:*?"<>|]+/g, '_');
        const { canceled, filePath } = await dialog.showSaveDialog(getWin(), { title: 'Salvar PDF compactado', defaultPath: arg.dir ? path.join(arg.dir, name) : name, filters: [{ name: 'Documentos PDF', extensions: ['pdf'] }] });
        if (canceled || !filePath) return { ok: true, value: null };
        target = /\.pdf$/i.test(filePath) ? filePath : `${filePath}.pdf`;
      }
      fs.writeFileSync(target, r.bytes);
      return { ok: true, value: { ...info, path: target, name: path.basename(target, '.pdf') } };
    } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
  });
};
