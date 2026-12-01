// Canais "library:*" (processo principal). Cada método da Biblioteca vira um canal `library:<método>`
// que responde { ok, value | error }; mudanças são transmitidas a todas as janelas em 'library:changed'.
'use strict';
const path = require('path');
const { Library } = require('./core');

// Métodos expostos em window.api.library (a lista literal está em preload.js; scripts/library-test.js confere as duas).
const METHODS = [
  'settings', 'setSettings', 'stats',
  'list', 'get', 'getMany', 'byCiteKeys', 'add', 'addMany', 'update', 'updateMany', 'remove', 'restore', 'emptyTrash',
  'tags', 'addTags', 'removeTags', 'renameTag', 'findDuplicates', 'mergeDuplicates',
  'addAnnotation', 'updateAnnotation', 'removeAnnotation', 'listAnnotations', 'setProgress',
  'collections', 'collectionTree', 'createCollection', 'updateCollection', 'moveCollection', 'removeCollection', 'addToCollection', 'removeFromCollection',
  'projects', 'getProject', 'createProject', 'updateProject', 'removeProject', 'projectAddItems', 'projectRemoveItems', 'projectAddCollection', 'projectRemoveCollection', 'linkDocument', 'unlinkDocument', 'projectsForDocument',
  'searches', 'saveSearch', 'removeSearch', 'runSearch',
  'attachFile', 'attachBuffer', 'removeFile', 'filePath', 'readFile', 'renameFiles', 'openFile', 'revealFile', 'downloadOaPdf',
  'detectIdentifiers', 'resolveIdentifier', 'addFromIdentifier', 'searchCandidates', 'relatedWorks', 'enrich',
  'importFiles', 'importFolder', 'importText', 'importDialog', 'exportItems', 'exportBibFile', 'exportDialog',
  'styles', 'cite', 'bibliography', 'citeClusters',
  'backups', 'restoreBackup', 'chooseDir',
];

module.exports = function register(ipcMain, getWin) {
  const electron = require('electron');
  const { app, shell, dialog, BrowserWindow } = electron;
  let lib = null;
  const get = () => {
    if (lib) return lib;
    lib = new Library({
      settingsFile: path.join(app.getPath('userData'), 'library-settings.json'),
      defaultDir: path.join(app.getPath('documents'), 'Biblioteca do Editor'),
      dir: process.env.SMOKE ? (process.env.SMOKE_LIBRARY_DIR || path.join(require('os').tmpdir(), 'editor-smoke-biblioteca')) : undefined,
      shell,
      offline: !!process.env.SMOKE,
    });
    lib.on('change', (payload) => { for (const w of BrowserWindow.getAllWindows()) { try { if (!w.isDestroyed()) w.webContents.send('library:changed', payload); } catch { /* janela fechando */ } } });
    return lib;
  };
  const parent = () => { const w = getWin && getWin(); return w && !w.isDestroyed() ? w : undefined; };
  const extra = {
    async importDialog(a = {}) {
      const r = await dialog.showOpenDialog(parent(), { title: 'Importar para a Biblioteca', properties: ['openFile', 'multiSelections', ...(a.folder ? ['openDirectory'] : [])], filters: [{ name: 'PDFs e referências', extensions: ['pdf', 'bib', 'ris', 'json', 'xml', 'enw'] }, { name: 'Todos os arquivos', extensions: ['*'] }] });
      if (r.canceled || !r.filePaths.length) return { canceled: true };
      return get().importFiles({ ...a, paths: r.filePaths });
    },
    async exportDialog(a = {}) {
      const fmt = a.format || 'bibtex';
      const ext = { bibtex: 'bib', ris: 'ris', 'csl-json': 'json' }[fmt] || 'bib';
      const r = await dialog.showSaveDialog(parent(), { title: 'Exportar referências', defaultPath: (a.suggested || 'referencias') + '.' + ext, filters: [{ name: fmt.toUpperCase(), extensions: [ext] }] });
      if (r.canceled || !r.filePath) return { canceled: true };
      return get().exportItems({ ...a, path: r.filePath });
    },
    async chooseDir() {
      const r = await dialog.showOpenDialog(parent(), { title: 'Pasta da Biblioteca', properties: ['openDirectory', 'createDirectory'] });
      return r.canceled || !r.filePaths.length ? { canceled: true } : { dir: r.filePaths[0] };
    },
  };
  for (const name of METHODS) {
    ipcMain.handle('library:' + name, async (_e, a) => {
      try { return { ok: true, value: extra[name] ? await extra[name](a) : await get()[name](a === undefined ? {} : a) }; } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
    });
  }
  return { get, METHODS };
};
module.exports.METHODS = METHODS;
