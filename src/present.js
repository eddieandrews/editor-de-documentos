import './theme.js';
// Modo Apresentação: mostra um PDF como slides em tela cheia.
// Página "em pé" numa tela "deitada": ajusta pela largura e divide a página em partes (metade de cima,
// depois a de baixo...), avançando com o passador de slides. Página "deitada": página inteira.
import * as pdfjs from 'pdfjs-dist';
import * as worker from 'pdfjs-dist/build/pdf.worker.mjs';

globalThis.pdfjsWorker = worker;
const $ = (id) => document.getElementById(id);
const sheet = $('sheet');

let doc = null;
let pages = [];          // { w, h, crop: {x, y, w, h} | null } em pontos do PDF
let page = 1;            // página atual (1..n)
let part = 0;            // parte atual dentro da página
let fitMode = 'half';    // 'half' (metades: cada metade enche a tela) | 'width' (largura, em quantas partes precisar) | 'page'
let crop = false;        // cortar margens em branco (desligado: as metades batem com a marca de régua do editor)
const cache = new Map(); // "página@escala" -> canvas
const PREF = 'present-prefs';
try { const p = JSON.parse(localStorage.getItem(PREF) || '{}'); if (p.fitMode) fitMode = p.fitMode; if (typeof p.crop === 'boolean') crop = p.crop; } catch { /* sem armazenamento */ }
const savePrefs = () => { try { localStorage.setItem(PREF, JSON.stringify({ fitMode, crop })); } catch { /* ignora */ } };

// ---------- geometria ----------
function box(i) {
  const p = pages[i - 1];
  return crop && p.crop ? p.crop : { x: 0, y: 0, w: p.w, h: p.h };
}
// escala e partes para a página i
function layout(i) {
  const W = innerWidth;
  const H = innerHeight;
  const b = box(i);
  const fitPage = Math.min(W / b.w, H / b.h);
  const fitWidth = W / b.w;
  // em partes só quando a página é bem mais alta que a tela (retrato numa tela larga)
  if (fitMode !== 'page' && b.h * fitWidth > H * 1.12) {
    // metades: escala em que a página cabe em exatamente 2 telas de altura (sem passar da largura)
    const s = fitMode === 'half' ? Math.min(fitWidth, (2 * H) / b.h) : fitWidth;
    const hh = b.h * s;
    const n = fitMode === 'half' ? Math.max(1, Math.ceil(hh / H - 0.02)) : Math.ceil(hh / (H * 0.98));
    const offs = [];
    for (let k = 0; k < n; k++) offs.push(n === 1 ? 0 : (k * (hh - H)) / (n - 1));
    return { s, b, offs, x: (W - b.w * s) / 2, y0: 0 };
  }
  return { s: fitPage, b, offs: [0], x: (W - b.w * fitPage) / 2, y0: (H - b.h * fitPage) / 2 };
}

// ---------- desenho ----------
async function render(i, s) {
  const dpr = window.devicePixelRatio || 1;
  const key = `${i}@${(s * dpr).toFixed(3)}`;
  if (cache.has(key)) return cache.get(key);
  const pg = await doc.getPage(i);
  const vp = pg.getViewport({ scale: s * dpr });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width);
  c.height = Math.ceil(vp.height);
  c.style.width = `${c.width / dpr}px`;
  c.style.height = `${c.height / dpr}px`;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise;
  cache.set(key, c);
  if (cache.size > 8) cache.delete(cache.keys().next().value);
  return c;
}

// margens em branco: procura a área com conteúdo numa versão pequena da página
async function detectCrop(i) {
  const p = pages[i - 1];
  if (p.crop !== undefined) return;
  const pg = await doc.getPage(i);
  const sc = 0.5;
  const vp = pg.getViewport({ scale: sc });
  const c = document.createElement('canvas');
  c.width = Math.ceil(vp.width);
  c.height = Math.ceil(vp.height);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise;
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = c.width; let y0 = c.height; let x1 = -1; let y1 = -1;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const o = (y * c.width + x) * 4;
      if (data[o] < 245 || data[o + 1] < 245 || data[o + 2] < 245) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (x1 < 0) { p.crop = null; return; }
  const pad = 14; // ~14 px na escala 0,5 = 28 pt de respiro
  const bx = Math.max(0, x0 - pad) / sc;
  const by = Math.max(0, y0 - pad) / sc;
  const bw = Math.min(c.width, x1 + pad) / sc - bx;
  const bh = Math.min(c.height, y1 + pad) / sc - by;
  // só corta se valer a pena (margens de pelo menos ~8% somadas)
  p.crop = bw * bh < p.w * p.h * 0.92 ? { x: bx, y: by, w: bw, h: bh } : null;
}

let shown = 0; // página desenhada no momento
let token = 0;
async function show(animate = true) {
  const t = ++token;
  await ensureSize(page);
  if (crop) await detectCrop(page);
  if (t !== token) return;
  const L = layout(page);
  part = Math.max(0, Math.min(part, L.offs.length - 1));
  if (shown !== page || sheet.dataset.scale !== String(L.s) || sheet.dataset.crop !== String(crop)) {
    const c = await render(page, L.s);
    if (t !== token) return;
    sheet.classList.add('instant');
    sheet.replaceChildren(c);
    sheet.dataset.scale = String(L.s);
    sheet.dataset.crop = String(crop);
    shown = page;
    animate = false;
  }
  sheet.classList.toggle('instant', !animate);
  const tx = L.x - L.b.x * L.s;
  const ty = L.y0 - L.b.y * L.s - L.offs[part];
  sheet.style.transform = `translate(${tx}px, ${ty}px)`;
  void sheet.offsetWidth;
  sheet.classList.remove('instant');
  $('info').textContent = `Página ${page} de ${pages.length}${L.offs.length > 1 ? ` · parte ${part + 1}/${L.offs.length}` : ''}`;
  $('bar').style.width = `${((page - 1 + (part + 1) / L.offs.length) / pages.length) * 100}%`;
  $('bFit').textContent = { half: 'Metades', width: 'Largura', page: 'Página inteira' }[fitMode];
  $('bCrop').classList.toggle('on', crop);
  // prepara a próxima página para a troca ser instantânea
  if (page < pages.length) {
    const n = page + 1;
    ensureSize(n).then(() => (crop ? detectCrop(n) : null)).then(() => render(n, layout(n).s)).catch(() => {});
  }
  if (page > 1) ensureSize(page - 1).catch(() => {}); // a anterior só é medida (voltar usa a última parte)
}
async function ensureSize(i) {
  const p = pages[i - 1];
  if (p.sized) return;
  const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
  Object.assign(p, { w: vp.width, h: vp.height, sized: true });
}

// ---------- navegação ----------
function next() {
  if (blackout()) return;
  const L = layout(page);
  if (part < L.offs.length - 1) { part++; show(); return; }
  if (page < pages.length) { page++; part = 0; show(); }
}
function prev() {
  if (blackout()) return;
  if (part > 0) { part--; show(); return; }
  if (page > 1) { page--; part = 99; show(); } // 99 = última parte da página anterior
}
function go(n, p = 0) { page = Math.max(1, Math.min(pages.length, n)); part = p; show(false); }
function blackout() {
  const c = $('cover');
  if (c.style.display === 'block') { c.style.display = 'none'; return true; }
  return false;
}
function cover(white) { const c = $('cover'); c.classList.toggle('white', !!white); c.style.display = 'block'; }
function toggleFit() { fitMode = { half: 'width', width: 'page', page: 'half' }[fitMode] || 'half'; part = 0; savePrefs(); show(false); }
function toggleCrop() { crop = !crop; part = 0; savePrefs(); show(false); }
const exit = () => window.api.presentClose();

let digits = '';
let digitTimer = 0;
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if ($('help').style.display === 'block' && k !== 'F1') { $('help').style.display = 'none'; if (k === 'Escape') return; }
  if (/^\d$/.test(k)) { digits += k; $('goto').textContent = `Página ${digits}`; $('goto').style.display = 'block'; clearTimeout(digitTimer); digitTimer = setTimeout(() => { digits = ''; $('goto').style.display = 'none'; }, 2500); return; }
  if (k === 'Enter' && digits) { go(+digits); digits = ''; $('goto').style.display = 'none'; e.preventDefault(); return; }
  switch (k) {
    case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'Enter': case 'n': case 'N': next(); break;
    case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace': case 'p': case 'P': prev(); break;
    case 'Home': go(1); break;
    case 'End': go(pages.length, 99); break;
    case 'b': case 'B': case '.': blackout() || cover(false); break;
    case 'w': case 'W': case ',': blackout() || cover(true); break;
    case 'a': case 'A': toggleFit(); break;
    case 'm': case 'M': toggleCrop(); break;
    case 't': case 'T': window.api.presentMove(); break;
    case '?': case 'F1': $('help').style.display = $('help').style.display === 'block' ? 'none' : 'block'; break;
    case 'Escape': exit(); break;
    case 'F5': break; // passadores mandam F5 para "iniciar": já estamos apresentando
    default: return;
  }
  e.preventDefault();
});
// clique: avança; clique direito: volta; roda do mouse: partes/páginas
$('stage').addEventListener('click', next);
window.addEventListener('contextmenu', (e) => { e.preventDefault(); prev(); });
let wheelAt = 0;
window.addEventListener('wheel', (e) => { const now = Date.now(); if (now - wheelAt < 350) return; wheelAt = now; if (e.deltaY > 0) next(); else prev(); }, { passive: true });
$('hud').addEventListener('click', (e) => {
  e.stopPropagation();
  const k = e.target.closest('[data-k]')?.dataset.k;
  ({ first: () => go(1), prev, next, fit: toggleFit, crop: toggleCrop, screen: () => window.api.presentMove(), black: () => cover(false), help: () => ($('help').style.display = 'block'), exit })[k]?.();
});
let mouseTimer = 0;
window.addEventListener('mousemove', () => { document.body.classList.add('mouse'); clearTimeout(mouseTimer); mouseTimer = setTimeout(() => document.body.classList.remove('mouse'), 2200); });
let resizeTimer = 0;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { cache.clear(); shown = 0; show(false); }, 150); });

// ---------- início ----------
(async () => {
  try {
    const d = await window.api.presentData();
    if (!d) { $('msg').textContent = 'Nada para apresentar.'; return; }
    if (d.error) { $('msg').innerHTML = `Não foi possível preparar a apresentação:<br>${d.error}<br><br>Pressione Esc para voltar.`; return; }
    $('msg').textContent = 'Abrindo a apresentação…';
    document.title = d.title;
    doc = await pdfjs.getDocument({ data: d.data, cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/', wasmUrl: 'pdfjs/wasm/', iccUrl: 'pdfjs/iccs/', isEvalSupported: false }).promise;
    // tamanho de cada página: a 1ª agora, as outras em segundo plano (documentos longos abrem na hora)
    const first = (await doc.getPage(1)).getViewport({ scale: 1 });
    for (let i = 1; i <= doc.numPages; i++) pages.push({ w: first.width, h: first.height, crop: undefined, sized: i === 1 });
    // (as demais são medidas sob demanda: a atual em show() e as vizinhas no pré-carregamento)
    $('msg').remove();
    window.api.presentScreens().then((s) => { if (s.count < 2) $('bScreen').remove(); });
    page = Math.min(d.page || 1, pages.length);
    await show(false);
    window.__present = { get page() { return page; }, get part() { return part; }, get parts() { return layout(page).offs.length; }, get pages() { return pages.length; }, next, prev };
  } catch (e) {
    $('msg').textContent = `Não foi possível abrir o PDF: ${e.message}`;
  }
})();
