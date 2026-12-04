// Ponte com o Android (plugins do Capacitor). Nos testes, window.__mobileTest troca seletor de arquivos e perguntas.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { Share } from '@capacitor/share';
import { Clipboard } from '@capacitor/clipboard';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
import { FilePicker } from '@capawesome/capacitor-file-picker';
import { Buffer } from 'buffer';

export const Incoming = registerPlugin('Incoming');
const Print = registerPlugin('Print');
export const isNative = () => Capacitor.isNativePlatform();
export { App };

// ---------- armazenamento persistente ----------
const where = (v) => (v.startsWith('/Documents/') ? { directory: Directory.Documents, path: v.slice(11) } : v.startsWith('/userData/') ? { directory: Directory.Data, path: 'userData/' + v.slice(10) } : null);
export const ROOTS = [['/Documents/Editor de Documentos', Directory.Documents, 'Editor de Documentos'], ['/userData', Directory.Data, 'userData']];
export async function fsWrite(v, bytes) { const w = where(v); if (!w) return; await Filesystem.writeFile({ ...w, data: Buffer.from(bytes).toString('base64'), recursive: true }); }
export async function fsRemove(v, dir) { const w = where(v); if (!w) return; try { if (dir) await Filesystem.rmdir({ ...w, recursive: true }); else await Filesystem.deleteFile(w); } catch { /* já não existe */ } }
export async function fsMkdir(v) { const w = where(v); if (!w) return; try { await Filesystem.mkdir({ ...w, recursive: true }); } catch { /* existe */ } }
export async function fsRead(v) {
  const w = where(v); if (!w) throw new Error('Caminho inválido');
  const r = await Filesystem.readFile(w);
  return typeof r.data === 'string' ? new Uint8Array(Buffer.from(r.data, 'base64')) : new Uint8Array(await r.data.arrayBuffer());
}
export async function fsTree(root, directory, rel) {
  const out = { files: [], dirs: [] };
  const walk = async (r, vp) => {
    let l; try { l = await Filesystem.readdir({ directory, path: r }); } catch { return; }
    for (const f of l.files) {
      if (f.type === 'directory') { out.dirs.push(`${vp}/${f.name}`); await walk(`${r}/${f.name}`, `${vp}/${f.name}`); } else out.files.push({ path: `${vp}/${f.name}`, size: f.size, mtime: f.mtime });
    }
  };
  await walk(rel, root);
  return out;
}
export async function fsFileUri(v) { const w = where(v); return (await Filesystem.getUri(w)).uri; }
export async function readCache(rel) { const r = await Filesystem.readFile({ directory: Directory.Cache, path: rel }); const d = r.data; const b = typeof d === 'string' ? new Uint8Array(Buffer.from(d, 'base64')) : new Uint8Array(await d.arrayBuffer()); try { await Filesystem.deleteFile({ directory: Directory.Cache, path: rel }); } catch { /* ignora */ } return b; }

// ---------- preferências ----------
export const prefGet = async (k) => { try { const { value } = await Preferences.get({ key: k }); return value == null ? null : JSON.parse(value); } catch { return null; } };
export const prefSet = async (k, v) => { try { v == null ? await Preferences.remove({ key: k }) : await Preferences.set({ key: k, value: JSON.stringify(v) }); } catch { /* sem persistência */ } };

// ---------- seletor de arquivos ----------
export async function pickFiles({ multi = false } = {}) {
  const t = window.__mobileTest;
  if (t && t.pick) return (await t.pick({ multi })) || [];
  try {
    const r = await FilePicker.pickFiles({ limit: multi ? 0 : 1, readData: true });
    return r.files.map((f) => ({ name: f.name, bytes: new Uint8Array(Buffer.from(f.data, 'base64')) }));
  } catch (e) { if (/cancel/i.test(String(e && e.message))) return []; throw e; }
}

// ---------- interface mínima (nome do arquivo, avisos) ----------
function css() {
  if (document.getElementById('m-ui-css')) return;
  const s = document.createElement('style'); s.id = 'm-ui-css';
  s.textContent = '.m-toast{position:fixed;left:12px;right:12px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:99999;background:#222;color:#fff;border-radius:10px;padding:12px 14px;display:flex;gap:12px;align-items:center;font:14px system-ui,sans-serif;box-shadow:0 4px 18px #0006}.m-toast button{margin-left:auto;background:none;border:0;color:#8cf;font:600 14px system-ui;padding:6px}.m-modal{position:fixed;inset:0;z-index:99999;background:#0007;display:flex;align-items:center;justify-content:center}.m-modal>div{background:#fff;color:#111;border-radius:12px;padding:18px;width:min(92vw,380px);font:15px system-ui,sans-serif}.m-modal input{width:100%;box-sizing:border-box;padding:10px;margin:10px 0;font-size:16px}.m-modal .r{display:flex;justify-content:flex-end;gap:8px}.m-modal button{padding:8px 14px;font-size:15px}';
  document.head.appendChild(s);
}
export function toast(msg, action, run) {
  css();
  const el = document.createElement('div'); el.className = 'm-toast'; el.setAttribute('role', 'status');
  el.innerHTML = '<span></span>'; el.firstChild.textContent = msg;
  if (action) { const b = document.createElement('button'); b.textContent = action; b.onclick = () => { el.remove(); run(); }; el.appendChild(b); }
  document.body.appendChild(el); setTimeout(() => el.remove(), 6000);
}
export function askName(title, value) {
  const t = window.__mobileTest;
  if (t && t.askName) return Promise.resolve(t.askName(title, value));
  css();
  return new Promise((res) => {
    const m = document.createElement('div'); m.className = 'm-modal';
    m.innerHTML = '<div><b></b><input autocomplete="off"><div class="r"><button data-c>Cancelar</button><button data-ok>Salvar</button></div></div>';
    m.querySelector('b').textContent = title; const i = m.querySelector('input'); i.value = value;
    const done = (v) => { m.remove(); res(v); };
    m.querySelector('[data-c]').onclick = () => done(null);
    m.querySelector('[data-ok]').onclick = () => done(i.value.trim() || null);
    i.onkeydown = (e) => { if (e.key === 'Enter') done(i.value.trim() || null); };
    document.body.appendChild(m); i.focus(); i.select();
  });
}
export async function shareFile(v, title) {
  if (window.__mobileTest) { (window.__mobileTest.shared ||= []).push(v); return; }
  try { await Share.share({ title: title || 'Compartilhar', url: await fsFileUri(v), dialogTitle: 'Compartilhar' }); } catch { /* cancelado */ }
}
export async function openExternal(url) { if (window.__mobileTest) { (window.__mobileTest.opened ||= []).push(url); return; } try { await Browser.open({ url }); } catch { window.open(url, '_blank'); } }
export async function clip(op) {
  try {
    if (op === 'copy' || op === 'cut') { const s = String(getSelection()); if (s) await Clipboard.write({ string: s }); if (op === 'cut') document.execCommand('delete'); }
    else if (op === 'paste' || op === 'pasteAndMatchStyle') { const { value } = await Clipboard.read(); if (value) document.execCommand('insertText', false, value); }
    else if (op === 'selectAll') document.execCommand('selectAll');
  } catch { /* sem permissão */ }
}
export async function printPage(title) {
  if (window.__mobileTest) { (window.__mobileTest.printed ||= []).push(title); return true; }
  try { if (isNative()) { await Print.print({ title }); return true; } window.print(); return true; } catch { return false; }
}
