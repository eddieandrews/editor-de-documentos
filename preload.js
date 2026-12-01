const { contextBridge, ipcRenderer, webUtils } = require('electron');

const listen = (ch) => (cb) => ipcRenderer.on(ch, (_e, data) => cb(data));

contextBridge.exposeInMainWorld('api', {
  openDocx: () => ipcRenderer.invoke('open-docx'),
  openPath: (p) => ipcRenderer.invoke('open-path', p),
  saveDocx: (payload) => ipcRenderer.invoke('save-docx', payload),
  exportPdf: (payload) => ipcRenderer.invoke('export-pdf', payload),
  previewPdf: () => ipcRenderer.invoke('preview-pdf'),
  print: (opts) => ipcRenderer.invoke('print', opts),
  getPrinters: () => ipcRenderer.invoke('get-printers'),
  listFonts: () => ipcRenderer.invoke('list-fonts'),
  clipboard: (op) => ipcRenderer.send('clipboard', op),
  replaceMisspelling: (w) => ipcRenderer.send('replace-misspelling', w),
  addToDictionary: (w) => ipcRenderer.send('add-to-dictionary', w),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  setSpellLang: (l) => ipcRenderer.send('set-spell-lang', l),
  setDirty: (v) => ipcRenderer.send('dirty', v),
  closeNow: () => ipcRenderer.send('close-now'),
  pathForFile: (f) => webUtils.getPathForFile(f),
  onContextMenu: listen('context-menu'),
  onSaveThenClose: listen('save-then-close'),
  onGitLoginDone: listen('git-login-done'),
  onClaude: listen('claude-event'),
  onFileChanged: listen('file-changed'),
  // modo Apresentação: source 'word' | 'file' | 'data' (PDF em bytes)
  presentOpen: (opts) => ipcRenderer.invoke('present-open', opts),
  presentData: () => ipcRenderer.invoke('present-data'),
  presentRecent: () => ipcRenderer.invoke('present-recent'),
  presentMove: () => ipcRenderer.invoke('present-move'),
  presentScreens: () => ipcRenderer.invoke('present-screens'),
  presentSetMonitor: (m) => ipcRenderer.invoke('present-set-monitor', m),
  presentClose: () => ipcRenderer.send('present-close'),
  presentSync: (state) => ipcRenderer.send('present-sync', state),
  onPresentSync: listen('present-sync'),
  claudeToolResult: (id, result) => ipcRenderer.invoke('claude:tool-result', { id, result }),
  // modos: tela inicial / Documentos (Word) / LaTeX
  getLaunch: () => ipcRenderer.invoke('get-launch'),
  switchMode: (mode, payload = {}) => ipcRenderer.send('switch-mode', { mode, ...payload }),
  // atualizações (GitHub CLI)
  getUpdateState: () => ipcRenderer.invoke('update:get-state'),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  downloadAndInstall: () => ipcRenderer.invoke('update:install'),
  postponeUpdate: () => ipcRenderer.invoke('update:later'),
  skipUpdate: (v) => ipcRenderer.invoke('update:skip', v),
  setAutoCheck: (on) => ipcRenderer.invoke('update:set-auto', !!on),
  openReleasePage: () => ipcRenderer.send('update:open-release'),
  onUpdateState: listen('update-state'),
  // Biblioteca de referências: window.api.library.<método>(args) -> Promise<valor>; onChange(cb) para mudanças em qualquer modo
  library: Object.assign(
    Object.fromEntries(["settings","setSettings","stats","list","get","getMany","byCiteKeys","add","addMany","update","updateMany","remove","restore","emptyTrash","tags","addTags","removeTags","renameTag","findDuplicates","mergeDuplicates","addAnnotation","updateAnnotation","removeAnnotation","listAnnotations","setProgress","collections","collectionTree","createCollection","updateCollection","moveCollection","removeCollection","addToCollection","removeFromCollection","projects","getProject","createProject","updateProject","removeProject","projectAddItems","projectRemoveItems","projectAddCollection","projectRemoveCollection","linkDocument","unlinkDocument","projectsForDocument","searches","saveSearch","removeSearch","runSearch","attachFile","attachBuffer","removeFile","filePath","readFile","renameFiles","openFile","revealFile","downloadOaPdf","detectIdentifiers","resolveIdentifier","addFromIdentifier","searchCandidates","relatedWorks","enrich","importFiles","importFolder","importText","importDialog","exportItems","exportBibFile","exportDialog","styles","cite","bibliography","citeClusters","backups","restoreBackup","chooseDir"].map((n) => [n, (a) => ipcRenderer.invoke('library:' + n, a).then((r) => { if (r && r.ok) return r.value; throw new Error((r && r.error) || 'Falha na Biblioteca'); })])),
    { onChange: (cb) => { const h = (_e, d) => cb(d); ipcRenderer.on('library:changed', h); return () => ipcRenderer.removeListener('library:changed', h); } },
  ),
  // canais "latex:*", "git:*" e "claude:*" (respostas { ok, value | error })
  call: (channel, arg) => (/^(latex|git|claude|sheet|cloud|slides|pdf|board|start|lookup|system):[a-z-]+$/.test(channel) ? ipcRenderer.invoke(channel, arg) : Promise.reject(new Error('canal inválido'))),
});
