// Modo Apresentações no processo principal: abrir/salvar .pptx (PowerPoint e Google Apresentações).
const { app, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
// as bibliotecas de .pptx só carregam quando o modo Apresentações abre ou salva um arquivo
const readPptx = (buf) => require('./pptx-read').readPptx(buf);
const writePptx = (deck) => require('./pptx-write').writePptx(deck);

const PPTX = [{ name: 'Apresentação do PowerPoint', extensions: ['pptx'] }];
const OPEN = [{ name: 'Apresentações', extensions: ['pptx', 'ppsx', 'potx', 'pptm'] }, { name: 'Todos os arquivos', extensions: ['*'] }];

module.exports = function register(ipcMain, getWin) {
  const handle = (ch, fn) => ipcMain.handle(ch, async (_e, arg) => {
    try { return { ok: true, value: await fn(arg || {}) }; } catch (e) { return { ok: false, error: friendly(e) }; }
  });
  const friendly = (e) => (e.code === 'EBUSY' || e.code === 'EPERM' ? 'O arquivo está aberto em outro programa (feche-o no PowerPoint e tente de novo).' : /Corrupted zip|End of data|signature/i.test(e.message) ? 'Este arquivo não é uma apresentação .pptx válida (arquivos .ppt antigos precisam ser salvos como .pptx no PowerPoint primeiro).' : e.message || String(e));
  async function openPath(p) {
    const r = await readPptx(fs.readFileSync(p));
    const ext = path.extname(p).toLowerCase();
    return { ...r, name: path.basename(p, ext), path: ext === '.pptx' ? p : null };
  }
  handle('slides:open', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title: 'Abrir', filters: OPEN, properties: ['openFile'] });
    if (canceled || !filePaths[0]) return null;
    return openPath(filePaths[0]);
  });
  handle('slides:open-path', ({ path: p }) => openPath(p));
  handle('slides:pick-image', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title: 'Inserir Imagem', filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'] }], properties: ['openFile', 'multiSelections'] });
    if (canceled) return [];
    return filePaths.map((f) => {
      const ext = path.extname(f).slice(1).toLowerCase();
      const mime = ext === 'jpg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : `image/${ext}`;
      return { name: path.basename(f), data: `data:${mime};base64,${fs.readFileSync(f).toString('base64')}` };
    });
  });
  handle('slides:save', async ({ deck, saveAs, path: cur, suggested, dir }) => {
    let target = cur;
    if (process.env.SMOKE_SAVE_SLIDES) target = process.env.SMOKE_SAVE_SLIDES;
    else if (!target || saveAs) {
      const { canceled, filePath } = await dialog.showSaveDialog(getWin(), {
        title: 'Salvar Como',
        defaultPath: path.join(dir || (cur ? path.dirname(cur) : app.getPath('documents')), suggested || 'Apresentação1.pptx'),
        filters: PPTX,
      });
      if (canceled || !filePath) return null;
      target = /\.pptx$/i.test(filePath) ? filePath : `${filePath}.pptx`;
    }
    fs.writeFileSync(target, await writePptx(deck));
    return { path: target, name: path.basename(target, '.pptx') };
  });
};
