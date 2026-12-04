// "electron" falso para os módulos do processo principal (sheet/slides/board/pdfedit/lookup) rodarem na WebView.
import pathMod from 'path-browserify';
import * as host from '../host.js';
import * as fs from './fs.js';

export const handlers = new Map(); // canal -> (event, arg) => Promise
export const ipcMain = { handle: (ch, fn) => handlers.set(ch, fn), on() {}, removeHandler(ch) { handlers.delete(ch); } };
export const DOCS = '/Documents/Editor de Documentos';
const uniq = (dir, name) => {
  const ext = pathMod.extname(name); const base = pathMod.basename(name, ext);
  let p = pathMod.join(dir, name); let i = 2;
  while (fs.existsSync(p)) p = pathMod.join(dir, `${base} (${i++})${ext}`);
  return p;
};
export const savePicked = new Set(); // caminhos escolhidos em "Salvar como": avisa e oferece Compartilhar após gravar
export const ctx = { importFile: (name, bytes) => { const p = pathMod.join(DOCS, name); fs.__put(p, bytes); fs.hooks.write && fs.hooks.write(p, bytes); return p; } };

export const dialog = {
  async showOpenDialog(_w, o = {}) {
    if ((o.properties || []).includes('openDirectory')) throw new Error('Escolher pastas ainda não está disponível no celular.');
    const picked = await host.pickFiles({ multi: (o.properties || []).includes('multiSelections') });
    if (!picked.length) return { canceled: true, filePaths: [] };
    const filePaths = picked.map((f) => ctx.importFile(f.name, f.bytes));
    return { canceled: false, filePaths };
  },
  async showSaveDialog(_w, o = {}) {
    const dp = String(o.defaultPath || 'Documento');
    const name = await host.askName('Salvar como', pathMod.basename(dp));
    if (!name) return { canceled: true };
    const dir = dp.startsWith(DOCS) ? pathMod.dirname(dp) : DOCS;
    const filePath = pathMod.join(dir, name.replace(/[\\/:*?"<>|]+/g, '_'));
    savePicked.add(filePath);
    return { canceled: false, filePath };
  },
  async showMessageBox() { return { response: 0 }; },
};
export const app = { getPath: (n) => (n === 'documents' ? DOCS : n === 'temp' ? '/tmp' : '/userData'), getName: () => 'Editor de Documentos', getVersion: () => '0', isPackaged: true, on() {}, whenReady: () => Promise.resolve() };
export const shell = {
  openExternal: (u) => host.openExternal(u),
  async openPath(p) { await host.shareFile(p); return ''; },
  showItemInFolder(p) { host.toast('Arquivo em Documentos/Editor de Documentos'); },
  async trashItem(p) { fs.rmSync(p, { recursive: true, force: true }); },
};
export const nativeImage = { createFromBuffer() { throw new Error('Recodificação nativa de imagens indisponível.'); }, createFromBitmap() { throw new Error('Recodificação nativa de imagens indisponível.'); } };
export const screen = { getAllDisplays: () => [{ id: 1, bounds: { x: 0, y: 0, width: innerWidth, height: innerHeight } }] };
export class BrowserWindow {}
export const clipboard = { writeText: (t) => navigator.clipboard && navigator.clipboard.writeText(t), readText: () => '' };
export const contextBridge = {}; export const ipcRenderer = {};
export default { ipcMain, dialog, app, shell, nativeImage, screen, BrowserWindow, clipboard, handlers };
export { uniq };
