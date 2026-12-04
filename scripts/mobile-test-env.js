// Ambiente de teste dos backends do celular (empacotado com esbuild): memória do núcleo + "disco" falso no lugar do Filesystem do Capacitor.
// Cria window.__mc = { fs, host, pathMod } como o mobile-api.js faz e expõe window.__env para os testes.
import pathMod from 'path-browserify';
import * as fs from '../src/mobile/shims/fs.js';

const disk = new Map(); // caminho virtual -> Uint8Array  (o "Filesystem" persistente)
const dirsOnDisk = new Set();
const log = { shared: [], opened: [], toasts: [], picks: [], asked: [] };
const persistent = (p) => p.startsWith('/Documents/') || p.startsWith('/userData/');
fs.hooks.write = (p, b) => { if (persistent(p)) disk.set(p, new Uint8Array(b)); };
fs.hooks.remove = (p, dir) => { for (const k of [...disk.keys()]) if (k === p || (dir && k.startsWith(p + '/'))) disk.delete(k); };
fs.hooks.mkdir = (p) => { if (persistent(p)) dirsOnDisk.add(p); };

const prefs = new Map();
const host = {
  fsRead: async (p) => { if (!disk.has(p)) throw new Error('sem arquivo ' + p); return disk.get(p); },
  fsWrite: async (p, b) => { disk.set(p, new Uint8Array(b)); },
  fsTree: async (root) => ({ files: [...disk.keys()].filter((k) => k.startsWith(root + '/')).map((k) => ({ path: k, size: disk.get(k).length, mtime: 1 })), dirs: [...dirsOnDisk].filter((d) => d.startsWith(root + '/')) }),
  pickFiles: async () => { const n = log.picks.shift(); return n || []; },
  shareFile: async (p, t) => { log.shared.push([p, t]); },
  openExternal: async (u) => { log.opened.push(u); },
  toast: (m) => { log.toasts.push(m); },
  askName: async () => log.asked.shift() || null,
  prefGet: async (k) => (prefs.has(k) ? prefs.get(k) : null),
  prefSet: async (k, v) => { if (v == null) prefs.delete(k); else prefs.set(k, v); },
  App: { getInfo: async () => ({ version: '2.16.1' }) },
};
globalThis.window = globalThis.window || globalThis;
globalThis.__mc = { fs, host, pathMod };
globalThis.__env = { fs, disk, dirsOnDisk, log, prefs, host };
