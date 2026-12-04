// window.api do Android (Capacitor): mesma superfície de preload.js, para os renderizadores rodarem sem mudanças.
//
// Arquitetura
//  - Núcleo (este arquivo -> mobile/www/mobile-api.js, carregado antes dos scripts do app): arquivos em memória (shims/fs.js) espelhados no
//    Filesystem do Capacitor (/Documents/Editor de Documentos e /userData), diálogos de abrir/salvar, navegação entre ferramentas,
//    Preferences, Compartilhar, imprimir (plugin nativo Print), "Abrir com" (plugin nativo Incoming), apresentação, registro de backends.
//  - Ferramentas pesadas (src/mobile/tools.js -> mobile-tools.js, carregado só no primeiro uso): os módulos do processo principal
//    (docx, sheet, slides, board, pdfedit, lookup, start) rodam na WebView com "electron"/"fs" falsos.
//
// Contrato dos backends de outro agente (window.__mobileBackends, registrados por mobile/backends/<nome>.js):
//   library: { invoke(method, arg) -> valor|throw, onChange?(cb)->unsub }       (window.api.library.<method>)
//   latex | git | claude: { invoke('latex:compile', arg) -> valor|throw }        (window.api.call('latex:...'))
//   claude: também onEvent?(cb), invoke('claude:tool-result', {id,result});  git: onLoginDone?(cb)
//   update: { invoke('getState'|'check'|'install'|'later'|'skip'|'setAuto'|'openReleasePage', arg), onState?(cb) }
// Ausentes -> erro claro "em breve no celular".
import { Buffer } from 'buffer';
import pathMod from 'path-browserify';
import * as fs from './shims/fs.js';
import * as electron from './shims/electron.js';
import * as host from './host.js';
import { routePath } from '../../integration/types.js';

const ANDROID_MSG = 'Este recurso ainda não está disponível no celular (em breve).';
const PAGES = { start: 'start.html', word: 'index.html', latex: 'latex.html', sheet: 'sheet.html', slides: 'slides.html', pdf: 'pdf.html', board: 'board.html', library: 'library.html', 'library-reader': 'library-reader.html', present: 'present.html', show: 'show.html' };
const { handlers, DOCS } = electron;
const backends = (window.__mobileBackends = window.__mobileBackends || {});
const ev = {}; // eventos: nome -> [cb]
const on = (n) => (cb) => { (ev[n] ||= []).push(cb); return () => { ev[n] = (ev[n] || []).filter((x) => x !== cb); }; };
const emit = (n, d) => (ev[n] || []).forEach((cb) => { try { cb(d); } catch { /* ignora */ } });
const document_ = document;
document_.documentElement.classList.add('android');

// ---------- persistência ----------
let queue = Promise.resolve();
const enqueue = (fn) => { queue = queue.then(fn).catch((e) => console.warn('persist falhou:', e && e.message)); };
fs.hooks.write = (p, b) => {
  enqueue(() => host.fsWrite(p, b));
  if (electron.savePicked.delete(p)) setTimeout(() => host.toast(`Salvo em Documentos/Editor de Documentos/${pathMod.basename(p)}`, 'Compartilhar', () => host.shareFile(p, pathMod.basename(p))), 50);
};
fs.hooks.remove = (p, dir) => enqueue(() => host.fsRemove(p, dir));
fs.hooks.mkdir = (p) => enqueue(() => host.fsMkdir(p));
const flush = () => queue;
const ready = (async () => {
  for (const [vroot, directory, rel] of host.ROOTS) {
    fs.__seedDir(vroot);
    const t = await host.fsTree(vroot, directory, rel);
    t.dirs.forEach(fs.__seedDir);
    for (const f of t.files) {
      if (vroot === '/userData' && f.size < 524288) { try { fs.__seed(f.path, await host.fsRead(f.path), f.mtime, f.size); continue; } catch { /* lazy */ } }
      fs.__seed(f.path, null, f.mtime, f.size);
    }
  }
})().catch(() => {});

const virt = (s) => typeof s === 'string' && (s.startsWith('/Documents/') || s.startsWith('/userData/'));
async function ensureLoaded(arg, depth = 0) {
  if (virt(arg)) { if (fs.__isLazy(arg)) fs.__put(arg, await host.fsRead(arg)); return; }
  if (!arg || typeof arg !== 'object' || depth > 2 || ArrayBuffer.isView(arg)) return;
  for (const v of Array.isArray(arg) ? arg : Object.values(arg)) await ensureLoaded(v, depth + 1);
}
const pendingImports = [];

// ---------- ferramentas pesadas ----------
let toolsP = null;
window.__mc = { fs, electron, host, pathMod };
function loadTools() {
  if (!toolsP) toolsP = new Promise((res, rej) => { const s = document_.createElement('script'); s.src = 'mobile-tools.js'; s.onload = res; s.onerror = () => rej(new Error('Falha ao carregar as ferramentas.')); document_.head.appendChild(s); });
  return toolsP;
}
async function invoke(ch, arg) {
  await ready; await Promise.all(pendingImports.splice(0));
  await ensureLoaded(arg);
  if (!handlers.has(ch)) { try { await loadTools(); } catch (e) { return { ok: false, error: e.message }; } }
  const h = handlers.get(ch);
  if (!h) return { ok: false, error: ANDROID_MSG };
  const r = await h({}, arg);
  await flush();
  return r;
}
const unwrap = async (ch, arg) => { const r = await invoke(ch, arg); if (r && r.ok) return r.value; throw new Error((r && r.error) || 'Falha'); };

// ---------- backends plugáveis ----------
async function viaBackend(name, ch, arg) {
  const b = backends[name];
  if (!b || !b.invoke) return { ok: false, error: `${ANDROID_MSG} (${name})` };
  try { return { ok: true, value: await b.invoke(ch, arg) }; } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
}
const nope = (what) => () => Promise.reject(new Error(`${what}: ${ANDROID_MSG}`));
const CLOUD = { 'cloud:status': null, 'cloud:prefs': { pdf: 'never' }, 'cloud:folder': null, 'cloud:want-pdf': false, 'cloud:scan': null, 'cloud:watch': true, 'cloud:unwatch': true, 'cloud:mark-own': true, 'cloud:pdf': null, 'cloud:copy-project': null };
const call = async (channel, arg) => {
  if (!/^(latex|git|claude|sheet|cloud|slides|pdf|board|start|lookup|system):[a-z-]+$/.test(channel)) throw new Error('canal inválido');
  const pre = channel.split(':')[0];
  if (pre === 'latex' || pre === 'git' || pre === 'claude') return viaBackend(pre, channel, arg);
  if (pre === 'cloud') return channel in CLOUD ? { ok: true, value: CLOUD[channel] } : { ok: false, error: ANDROID_MSG };
  if (pre === 'system') return channel === 'system:default-info' ? { ok: true, value: { platform: 'android', types: [] } } : { ok: false, error: 'Não se aplica ao Android.' };
  if (channel === 'board:fullscreen') return { ok: true, value: true };
  if (channel === 'start:reveal') { host.toast('Os arquivos ficam em Documentos/Editor de Documentos'); return { ok: true, value: true }; }
  return invoke(channel, arg);
};

// ---------- navegação ----------
let dirty = false;
const KEY = 'launch';
async function switchMode(mode, payload = {}) {
  if (!PAGES[mode]) return;
  await host.prefSet(KEY, { mode, ...payload });
  sessionStorage.setItem('m-from', location.pathname.split('/').pop());
  location.href = PAGES[mode];
}
async function getLaunch() { const l = await host.prefGet(KEY); if (l) await host.prefSet(KEY, null); return l; }

// importa um File (arrastar/escolher via <input>): o caminho volta na hora e a cópia termina antes da próxima chamada
function pathForFile(f) {
  if (f && f.path && virt(f.path)) return f.path;
  const p = pathMod.join(DOCS, (f && f.name) || 'arquivo');
  pendingImports.push(f.arrayBuffer().then((ab) => { const b = Buffer.from(ab); fs.__put(p, b); return host.fsWrite(p, b); }).catch(() => {}));
  return p;
}

// ---------- Documentos (Word) ----------
const word = {
  openDocx: () => unwrap('word:open'),
  openPath: (p) => unwrap('word:open-path', { path: p }),
  saveDocx: (a) => unwrap('word:save', a),
};

// ---------- apresentação ----------
const PRES = '/userData/present-tmp.bin';
async function presentOpen(o = {}) {
  await ready;
  if (o.source === 'word') throw new Error('Apresentar o documento ainda não está disponível no celular. Exporte para PDF e apresente o PDF.');
  const meta = { source: o.source, title: o.title || 'Apresentação', page: o.page || 1, start: o.start, loop: o.loop };
  if (o.source === 'deck') { meta.deck = o.deck; }
  else {
    let data = o.data;
    if (o.source === 'file') { const picked = await host.pickFiles({}); if (!picked.length) return false; data = picked[0].bytes; meta.title = picked[0].name.replace(/\.pdf$/i, ''); }
    else if (o.source === 'path') { await ensureLoaded(data); data = fs.readFileSync(data); if (!(o.temp && o.title)) meta.title = pathMod.basename(o.data, '.pdf'); }
    if (!data || !data.length) throw new Error('Não há PDF para apresentar.');
    fs.writeFileSync(PRES, Buffer.from(data)); await flush();
  }
  await host.prefSet('present', meta);
  sessionStorage.setItem('m-from', location.pathname.split('/').pop());
  location.href = o.source === 'deck' ? 'show.html' : 'present.html';
  return { screens: 1, external: false, presenter: false };
}
async function presentData() {
  const m = await host.prefGet('present'); if (!m) return null;
  if (m.source === 'deck') return { deck: m.deck, title: m.title, start: m.start || 0, loop: !!m.loop, windowed: false, role: 'audience' };
  await ready; await ensureLoaded(PRES);
  return { data: new Uint8Array(fs.readFileSync(PRES)), title: m.title, page: m.page };
}
const presentClose = () => { const f = sessionStorage.getItem('m-from'); location.href = f && f !== 'present.html' && f !== 'show.html' ? f : 'start.html'; };

// ---------- atualização / biblioteca ----------
const upd = (m, a) => (backends.update && backends.update.invoke ? backends.update.invoke(m, a) : Promise.reject(new Error(`${ANDROID_MSG} (atualizações)`)));
const LIB = ['settings', 'setSettings', 'stats', 'list', 'get', 'getMany', 'byCiteKeys', 'add', 'addMany', 'update', 'updateMany', 'remove', 'restore', 'emptyTrash', 'tags', 'addTags', 'removeTags', 'renameTag', 'findDuplicates', 'mergeDuplicates', 'addAnnotation', 'updateAnnotation', 'removeAnnotation', 'listAnnotations', 'setProgress', 'collections', 'collectionTree', 'createCollection', 'updateCollection', 'moveCollection', 'removeCollection', 'addToCollection', 'removeFromCollection', 'projects', 'getProject', 'createProject', 'updateProject', 'removeProject', 'projectAddItems', 'projectRemoveItems', 'projectAddCollection', 'projectRemoveCollection', 'linkDocument', 'unlinkDocument', 'projectsForDocument', 'searches', 'saveSearch', 'removeSearch', 'runSearch', 'attachFile', 'attachBuffer', 'removeFile', 'filePath', 'readFile', 'renameFiles', 'openFile', 'revealFile', 'downloadOaPdf', 'detectIdentifiers', 'resolveIdentifier', 'addFromIdentifier', 'searchCandidates', 'relatedWorks', 'enrich', 'importFiles', 'importFolder', 'importText', 'importDialog', 'exportItems', 'exportBibFile', 'exportDialog', 'styles', 'cite', 'bibliography', 'citeClusters', 'backups', 'restoreBackup', 'chooseDir'];
const library = Object.fromEntries(LIB.map((n) => [n, async (a) => {
  const b = backends.library;
  if (!b || !b.invoke) throw new Error(`Biblioteca: ${ANDROID_MSG}`);
  await ensureLoaded(a);
  return b.invoke(n, a);
}]));
library.onChange = (cb) => { const b = backends.library; return b && b.onChange ? b.onChange(cb) : () => {}; };

// ---------- API ----------
const FONTS = ['Arial', 'Calibri', 'Cambria', 'Courier New', 'Georgia', 'Noto Sans', 'Noto Serif', 'Roboto', 'Times New Roman', 'Verdana'];
window.api = {
  platform: 'android',
  ...word,
  exportPdf: async ({ open, suggested } = {}) => { if (!(await host.printPage((suggested || 'Documento').replace(/\.pdf$/i, '')))) throw new Error('Não foi possível abrir a impressão.'); return open ? 'pré-visualização' : (suggested || 'Documento.pdf') + ' (use "Salvar como PDF" na tela de impressão)'; },
  previewPdf: async () => '',
  print: (o) => host.printPage(document.title || 'Documento'),
  getPrinters: async () => [],
  listFonts: async () => ({ system: FONTS, cloud: [] }),
  clipboard: (op) => { host.clip(op); },
  replaceMisspelling: () => {},
  addToDictionary: () => {},
  openExternal: (url) => { if (/^(https?:|mailto:)/i.test(url)) host.openExternal(url); },
  setSpellLang: () => {},
  setDirty: (v) => { dirty = !!v; },
  closeNow: () => {},
  pathForFile,
  onContextMenu: on('context-menu'),
  onSaveThenClose: on('save-then-close'),
  onGitLoginDone: (cb) => { const b = backends.git; if (b && b.onLoginDone) b.onLoginDone(cb); return on('git-login-done')(cb); },
  onClaude: (cb) => { const b = backends.claude; if (b && b.onEvent) b.onEvent(cb); return on('claude-event')(cb); },
  onFileChanged: on('file-changed'),
  presentOpen,
  presentData,
  presentRecent: async () => [],
  presentMove: async () => ({ screens: 1 }),
  presentScreens: async () => ({ count: 1, monitor: 'same' }),
  presentSetMonitor: async () => true,
  presentClose,
  presentSync: () => {},
  onPresentSync: on('present-sync'),
  claudeToolResult: (id, result) => viaBackend('claude', 'claude:tool-result', { id, result }),
  getLaunch,
  switchMode: (mode, payload) => { switchMode(mode, payload); },
  getUpdateState: () => upd('getState').catch(() => ({ status: 'idle', unsupported: true })),
  checkUpdates: () => upd('check'),
  downloadAndInstall: () => upd('install'),
  postponeUpdate: () => upd('later'),
  skipUpdate: (v) => upd('skip', v),
  setAutoCheck: (o) => upd('setAuto', !!o),
  openReleasePage: () => { upd('openReleasePage').catch(() => {}); },
  onUpdateState: (cb) => { const b = backends.update; if (b && b.onState) b.onState(cb); return on('update-state')(cb); },
  library,
  call,
};

// ---------- "Abrir com" / Compartilhar de outros apps e botão Voltar ----------
async function takeIncoming() {
  if (!host.isNative()) return;
  let files = [];
  try { files = (await host.Incoming.getPending()).files || []; } catch { return; }
  await ready;
  let route = null;
  for (const f of files) {
    try { const p = electron.ctx.importFile(f.name, await host.readCache(f.path)); route = route || routePath(p, { fs }); } catch { /* ignora */ }
  }
  await flush();
  if (route) { const { mode, ...rest } = route; await switchMode(mode, rest); }
}
if (host.isNative()) {
  host.Incoming.addListener('incoming', takeIncoming);
  host.App.addListener('backButton', () => {
    const page = location.pathname.split('/').pop() || 'start.html';
    if (page === 'start.html' || page === '') { if (location.hash && location.hash.length > 1) history.back(); else host.App.exitApp(); }
    else if (page === 'present.html' || page === 'show.html') presentClose();
    else switchMode('start');
  });
  setTimeout(takeIncoming, 0);
}
window.__mobile = { invoke, switchMode, takeIncoming, flush, ready, emit, get dirty() { return dirty; } };
