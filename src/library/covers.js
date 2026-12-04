// Capas: miniatura da 1ª página do PDF (gerada no renderer com pdf.js, guardada em localStorage por item/arquivo).
// Capas sem PDF (ou antes de gerar) mostram a capa de iniciais colorida. Geração sequencial e preguiçosa.
import { api, getItem } from './state.js';
import { pdfFile } from './util.js';

const KEY = (id, fid) => `lib-cover:${id}:${fid}`;
const mem = new Map();
const failed = new Set();
let queue = Promise.resolve();
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* cheio: só em memória */ } };

export function cachedCover(it) {
  const f = pdfFile(it); if (!f) return null;
  const k = KEY(it.id, f.id);
  return mem.get(k) || lsGet(k) || null;
}
async function render(it, f) {
  const { pdfjs } = await import('../pdf/pdfjs.js');
  const bytes = await api.readFile({ id: it.id, fileId: f.id });
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes).slice(), cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/', wasmUrl: 'pdfjs/wasm/', iccUrl: 'pdfjs/iccs/', isEvalSupported: false }).promise;
  try {
    const page = await doc.getPage(1);
    const v0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 150 / v0.width });
    const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
    const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return cv.toDataURL('image/jpeg', 0.72);
  } finally { try { await doc.destroy(); } catch { /* ignora */ } }
}
export function ensureCover(it) {
  const f = pdfFile(it); if (!f || !/pdf/i.test(f.mime || f.name || '')) return Promise.resolve(null);
  const k = KEY(it.id, f.id);
  const have = mem.get(k) || lsGet(k); if (have) { mem.set(k, have); return Promise.resolve(have); }
  if (failed.has(k)) return Promise.resolve(null);
  const job = queue.then(async () => {
    try { const url = await render(it, f); mem.set(k, url); lsSet(k, url); return url; } catch (e) { failed.add(k); return null; }
  });
  queue = job.catch(() => {});
  return job;
}
const paint = (el, url) => { if (!url || !el.isConnected) return; el.style.backgroundImage = `url(${url})`; el.classList.add('has-img'); };
// Pinta as capas .bcover[data-cover] do contêiner (as que já têm miniatura na hora; as demais, aos poucos).
export function hydrateCovers(root) {
  for (const el of root.querySelectorAll('.bcover[data-cover]')) {
    const it = getItem(el.dataset.cover); if (!it) continue;
    const c = cachedCover(it);
    if (c) paint(el, c); else if (pdfFile(it)) ensureCover(it).then((u) => paint(el, u));
  }
}
