// "Sistema de arquivos" em memória (síncrono) com gravação assíncrona no Filesystem do Capacitor.
// /Documents/<x> -> Documents/<x> (pública do usuário), /userData/<x> -> pasta de dados do app, /tmp -> só memória.
import { Buffer } from 'buffer';
import pathMod from 'path-browserify';

const files = new Map(); // caminho -> { data: Uint8Array|null (null = ainda não carregado), mtimeMs, size }
const dirs = new Set(['/', '/tmp', '/userData', '/Documents']);
export const hooks = { write: null, remove: null, mkdir: null, rename: null };

const norm = (p) => { p = String(p).replace(/\\/g, '/'); return pathMod.resolve('/', p); };
const err = (code, p, msg) => Object.assign(new Error(`${code}: ${msg || 'erro'}, '${p}'`), { code });
const toBuf = (d, enc) => (typeof d === 'string' ? Buffer.from(d, enc && enc !== 'buffer' ? enc : 'utf8') : Buffer.from(d.buffer ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : d));
const encOf = (o) => (typeof o === 'string' ? o : o && o.encoding);
const parents = (p) => { for (let d = pathMod.dirname(p); !dirs.has(d); d = pathMod.dirname(d)) dirs.add(d); };

export function __seed(p, data, mtimeMs, size) { p = norm(p); parents(p); files.set(p, { data: data || null, mtimeMs: mtimeMs || Date.now(), size: size ?? (data ? data.length : 0) }); }
export function __seedDir(p) { p = norm(p); dirs.add(p); parents(p); }
export const __isLazy = (p) => { const f = files.get(norm(p)); return !!f && f.data === null; };
export const __has = (p) => files.has(norm(p)) || dirs.has(norm(p));
export const __put = (p, data) => __seed(p, Buffer.from(data));
export const __list = () => [...files.keys()];

export const existsSync = (p) => { p = norm(p); return files.has(p) || dirs.has(p); };
export function readFileSync(p, o) {
  const k = norm(p); const f = files.get(k);
  if (!f) throw err('ENOENT', p, 'no such file or directory');
  if (f.data === null) throw err('EAGAIN', p, 'arquivo ainda não carregado');
  const b = Buffer.from(f.data);
  const e = encOf(o);
  return e && e !== 'buffer' ? b.toString(e) : b;
}
export function writeFileSync(p, data, o) {
  const k = norm(p);
  if (dirs.has(k)) throw err('EISDIR', p, 'illegal operation on a directory');
  parents(k);
  const b = toBuf(data, encOf(o));
  files.set(k, { data: new Uint8Array(b), mtimeMs: Date.now(), size: b.length });
  hooks.write && hooks.write(k, b);
}
export const appendFileSync = (p, d, o) => writeFileSync(p, Buffer.concat([existsSync(p) ? readFileSync(p) : Buffer.alloc(0), toBuf(d, encOf(o))]), o);
export function mkdirSync(p, o) {
  const k = norm(p);
  if (o && o.recursive) { for (let d = k; !dirs.has(d); d = pathMod.dirname(d)) { dirs.add(d); hooks.mkdir && hooks.mkdir(d); } } else { dirs.add(k); hooks.mkdir && hooks.mkdir(k); }
  return o && o.recursive ? k : undefined;
}
const stat = (k, p) => {
  const f = files.get(k);
  if (f) return { isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false, size: f.size, mtimeMs: f.mtimeMs, mtime: new Date(f.mtimeMs), ctimeMs: f.mtimeMs, birthtimeMs: f.mtimeMs };
  if (dirs.has(k)) return { isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false, size: 0, mtimeMs: Date.now(), mtime: new Date(), ctimeMs: 0, birthtimeMs: 0 };
  throw err('ENOENT', p, 'no such file or directory');
};
export const statSync = (p) => stat(norm(p), p);
export const lstatSync = statSync;
export function readdirSync(p, o) {
  const k = norm(p);
  if (!dirs.has(k)) throw err('ENOENT', p, 'no such file or directory');
  const out = new Map();
  const pre = k === '/' ? '/' : k + '/';
  for (const f of files.keys()) if (f.startsWith(pre)) { const n = f.slice(pre.length).split('/')[0]; out.set(n, !f.slice(pre.length).includes('/')); }
  for (const d of dirs) if (d.startsWith(pre) && d !== k) out.set(d.slice(pre.length).split('/')[0], out.get(d.slice(pre.length).split('/')[0]) === true ? true : false);
  const names = [...out.keys()].sort();
  if (o && o.withFileTypes) return names.map((n) => ({ name: n, isFile: () => out.get(n), isDirectory: () => !out.get(n), isSymbolicLink: () => false }));
  return names;
}
export function rmSync(p, o) {
  const k = norm(p);
  if (files.has(k)) { files.delete(k); hooks.remove && hooks.remove(k); return; }
  if (dirs.has(k)) {
    const pre = k + '/';
    for (const f of [...files.keys()]) if (f.startsWith(pre)) files.delete(f);
    for (const d of [...dirs]) if (d === k || d.startsWith(pre)) dirs.delete(d);
    hooks.remove && hooks.remove(k, true); return;
  }
  if (!(o && o.force)) throw err('ENOENT', p, 'no such file or directory');
}
export const unlinkSync = (p) => rmSync(p);
export const rmdirSync = (p, o) => rmSync(p, o);
export function copyFileSync(a, b) { writeFileSync(b, readFileSync(a)); }
export function renameSync(a, b) { const d = readFileSync(a); writeFileSync(b, d); rmSync(a); }
export const accessSync = (p) => { if (!existsSync(p)) throw err('ENOENT', p, 'no such file or directory'); };
export const realpathSync = (p) => norm(p);
export const watch = () => ({ close() {} });
export const watchFile = () => {};
export const unwatchFile = () => {};
export const constants = { F_OK: 0, R_OK: 4, W_OK: 2 };
const wrap = (fn) => (...a) => new Promise((res, rej) => { try { res(fn(...a)); } catch (e) { rej(e); } });
export const promises = {
  readFile: wrap(readFileSync), writeFile: wrap(writeFileSync), appendFile: wrap(appendFileSync), mkdir: wrap(mkdirSync), stat: wrap(statSync), lstat: wrap(statSync),
  readdir: wrap(readdirSync), rm: wrap(rmSync), unlink: wrap(unlinkSync), copyFile: wrap(copyFileSync), rename: wrap(renameSync), access: wrap(accessSync), rmdir: wrap(rmSync),
};
export const readFile = (p, o, cb) => { if (typeof o === 'function') { cb = o; o = undefined; } promises.readFile(p, o).then((d) => cb(null, d), cb); };
export const writeFile = (p, d, o, cb) => { if (typeof o === 'function') { cb = o; o = undefined; } promises.writeFile(p, d, o).then(() => cb && cb(null), (e) => cb && cb(e)); };
export const rm = (p, o, cb) => { if (typeof o === 'function') { cb = o; o = {}; } promises.rm(p, o).then(() => cb && cb(null), (e) => cb && cb(e)); };
export default { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, statSync, lstatSync, readdirSync, rmSync, unlinkSync, rmdirSync, copyFileSync, renameSync, accessSync, realpathSync, watch, watchFile, unwatchFile, constants, promises, readFile, writeFile, rm };
