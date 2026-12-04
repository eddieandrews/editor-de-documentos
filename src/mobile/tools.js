// Ferramentas pesadas: módulos do processo principal executados na WebView (carregado sob demanda por mobile-api.js).
import { Buffer } from 'buffer';
import pathMod from 'path-browserify';
import fs from 'fs';
import { ipcMain, dialog } from 'electron';
import { importDocx } from '../../docx/import';
import { exportDocx } from '../../docx/export';
import regSheet from '../../sheet/ipc';
import regSlides from '../../slides/ipc';
import regBoard from '../../board/ipc';
import regPdf from '../../pdfedit/ipc';
import regLookup from '../../lookup/ipc';
import regStart from '../../start/ipc';

const getWin = () => null;
const ok = (fn) => async (_e, arg) => { try { return { ok: true, value: await fn(arg || {}) }; } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; } };
const DOCS = '/Documents/Editor de Documentos';

regSheet(ipcMain, getWin, {});
regSlides(ipcMain, getWin);
regBoard(ipcMain, getWin);
regPdf(ipcMain, getWin);
regLookup(ipcMain, getWin, {});
regStart(ipcMain, getWin);

// Documentos (.docx): os canais open-docx/save-docx do main.js
let current = null;
async function openFile(p) {
  const r = await importDocx(fs.readFileSync(p));
  current = p;
  return { ...r, name: pathMod.basename(p, pathMod.extname(p)), path: p };
}
ipcMain.handle('word:open', ok(async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(null, { properties: ['openFile'] });
  return canceled || !filePaths[0] ? null : openFile(filePaths[0]);
}));
ipcMain.handle('word:open-path', ok(({ path: p }) => openFile(p)));
ipcMain.handle('word:save', ok(async ({ doc, page, title, saveAs, suggested, dir }) => {
  let target = current;
  if (!target || saveAs) {
    const { canceled, filePath } = await dialog.showSaveDialog(null, { defaultPath: pathMod.join(dir && dir.startsWith(DOCS) ? dir : DOCS, suggested || 'Documento1.docx') });
    if (canceled || !filePath) return null;
    target = /\.docx$/i.test(filePath) ? filePath : `${filePath}.docx`;
  }
  fs.writeFileSync(target, Buffer.from(await exportDocx(doc, page, title)));
  current = target;
  return { name: pathMod.basename(target), path: target };
}));
