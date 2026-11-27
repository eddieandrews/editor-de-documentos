// Utilidades pequenas do modo PDF.
export { esc } from '../menu.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const round = (v, d = 2) => { const k = 10 ** d; return Math.round(v * k) / k; };
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const uid = () => `o${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;

// cria um elemento: h('div', { class: 'x', onclick }, filhos...)
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

// clone profundo que mantém as strings por referência (imagens em dataURL não são copiadas)
export function clone(v) {
  if (v == null || typeof v !== 'object') return v;
  if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = clone(v[i]); return a; }
  if (v instanceof Uint8Array) return v;
  const o = {};
  for (const k in v) o[k] = clone(v[k]);
  return o;
}

export const hex2rgb = (c) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c || '');
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const rgb2hex = (r, g, b) => `#${[r, g, b].map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('')}`;

export const fileName = (p) => String(p || '').split(/[\\/]/).pop();
export const baseName = (p) => fileName(p).replace(/\.pdf$/i, '');

// tempo relativo curto para a lista de comentários
export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// carrega uma imagem (dataURL) e devolve { data (png/jpeg), w, h } em pixels
export async function normalizeImage(dataUrl) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const w = img.naturalWidth || 300;
  const h = img.naturalHeight || 200;
  if (/^data:image\/(png|jpeg|jpg);/i.test(dataUrl)) return { data: dataUrl, w, h };
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  return { data: c.toDataURL('image/png'), w, h };
}

export function blobToDataURL(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}
