// Janela de criação de assinatura/rubrica: Desenhar (traço de largura variável), Digitar (fontes cursivas do sistema)
// e Imagem (remove o fundo branco). Também guarda a biblioteca de assinaturas salvas (canal pdf:signatures).
import { dialog } from '../menu.js';
import { h, uid, clamp } from './util.js';

const SCALE = 3; // PNG gerado em 3x
export const INKS = [['#111111', 'Preto'], ['#1a3fa0', 'Azul'], ['#A4133C', 'Cereja']];
const HAND_FONTS = ['Segoe Script', 'Lucida Handwriting', 'Ink Free', 'Brush Script MT', 'Mistral', 'Freestyle Script', 'Segoe Print', 'Lucida Calligraphy', 'Monotype Corsiva', 'Edwardian Script ITC', 'Vladimir Script',
  'Snell Roundhand', 'Zapfino', 'Bradley Hand', 'URW Chancery L', 'Z003', 'Apple Chancery'];

// ---------- fontes disponíveis ----------
let fontCache = null;
export function availableFonts() {
  if (fontCache) return fontCache;
  const c = document.createElement('canvas').getContext('2d');
  const probe = 'mmmmmmmmmmlliWWQ@#áÇ';
  const w = (f) => { c.font = `72px ${f}`; return c.measureText(probe).width; };
  const bases = ['monospace', 'serif', 'sans-serif'].map((b) => [b, w(b)]);
  const found = HAND_FONTS.filter((f) => bases.some(([b, bw]) => Math.abs(w(`"${f}", ${b}`) - bw) > 0.5));
  // "cursive" genérica só entra se não houver nenhuma fonte manuscrita instalada
  fontCache = found.length ? found : ['cursive'];
  return fontCache;
}

// ---------- utilidades de canvas ----------
const mkCanvas = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; };

// recorta o canvas ao conteúdo (alfa > 8); devolve null se vazio
export function trimCanvas(src, pad = 6) {
  const { width: W, height: H } = src;
  const d = src.getContext('2d').getImageData(0, 0, W, H).data;
  let x0 = W; let y0 = H; let x1 = -1; let y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const out = mkCanvas(x1 - x0 + 1, y1 - y0 + 1);
  out.getContext('2d').drawImage(src, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}
const result = (cv) => (cv ? { data: cv.toDataURL('image/png'), w: cv.width / SCALE, h: cv.height / SCALE } : null);

// ---------- traço com largura variável ----------
// pontos: { x, y, p (pressão 0..1 ou 0), t (ms), pen }
function widthsOf(pts, base) {
  const out = [];
  let prev = base;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]; const b = pts[i];
    let target;
    if (b.pen && b.p > 0) target = base * (0.4 + 1.5 * b.p);
    else {
      const v = i === 0 ? 0.3 : Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, b.t - a.t);
      target = base * clamp(1.75 - v * 0.9, 0.5, 1.75);
    }
    prev = i === 0 ? target : prev * 0.7 + target * 0.3;
    out.push(prev);
  }
  // afina as pontas
  const n = out.length;
  for (let i = 0; i < Math.min(4, n); i++) { const k = 0.45 + 0.55 * (i / 4); out[i] *= k; out[n - 1 - i] *= k; }
  return out;
}

// desenha os traços em c (coordenadas em px de tela × scale)
export function renderStrokes(c, strokes, color, scale, base = 2.6) {
  c.save();
  c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = color; c.fillStyle = color;
  for (const s of strokes) {
    const pts = s.pts;
    if (!pts.length) continue;
    const ws = widthsOf(pts, base);
    if (pts.length < 3) {
      c.beginPath(); c.arc(pts[0].x * scale, pts[0].y * scale, Math.max(0.6, ws[0] * 0.55) * scale, 0, Math.PI * 2); c.fill();
      if (pts.length === 2) { c.lineWidth = ws[1] * scale; c.beginPath(); c.moveTo(pts[0].x * scale, pts[0].y * scale); c.lineTo(pts[1].x * scale, pts[1].y * scale); c.stroke(); }
      continue;
    }
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    let from = pts[0]; let wFrom = ws[0];
    for (let i = 1; i < pts.length; i++) {
      const to = i === pts.length - 1 ? pts[i] : mid(pts[i], pts[i + 1]);
      const wTo = i === pts.length - 1 ? ws[i] : (ws[i] + ws[i + 1]) / 2;
      const len = Math.hypot(to.x - from.x, to.y - from.y) + Math.hypot(pts[i].x - from.x, pts[i].y - from.y);
      const steps = Math.max(1, Math.ceil(len / 1.2));
      let px = from.x; let py = from.y;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps; const u = 1 - t;
        const x = u * u * from.x + 2 * u * t * pts[i].x + t * t * to.x;
        const y = u * u * from.y + 2 * u * t * pts[i].y + t * t * to.y;
        c.lineWidth = (wFrom + (wTo - wFrom) * t) * scale;
        c.beginPath(); c.moveTo(px * scale, py * scale); c.lineTo(x * scale, y * scale); c.stroke();
        px = x; py = y;
      }
      from = to; wFrom = wTo;
    }
  }
  c.restore();
}

// ---------- assinatura digitada ----------
// Devolve { data (PNG transparente 3x), w, h } com a altura do texto proporcional ao tamanho 56 px.
export function renderTyped(text, font, color = '#111111', size = 56) {
  const t = String(text || '').trim();
  if (!t) return null;
  const fam = font === 'cursive' ? 'cursive' : `"${font}", cursive`;
  const m = mkCanvas(10, 10).getContext('2d');
  m.font = `${size * SCALE}px ${fam}`;
  const tw = m.measureText(t).width;
  const padX = size * SCALE * 0.6;
  const cv = mkCanvas(tw + padX * 2, size * SCALE * 2.2);
  const c = cv.getContext('2d');
  c.font = `${size * SCALE}px ${fam}`;
  c.fillStyle = color; c.textBaseline = 'alphabetic';
  c.fillText(t, padX, size * SCALE * 1.4);
  return result(trimCanvas(cv, 4 * SCALE));
}

// ---------- imagem: fundo branco -> transparência ----------
export function removeWhite(srcCanvas, threshold = 225, feather = 40) {
  const { width: W, height: H } = srcCanvas;
  const out = mkCanvas(W, H);
  const c = out.getContext('2d');
  c.drawImage(srcCanvas, 0, 0);
  const img = c.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const a = lum >= threshold ? 0 : lum <= threshold - feather ? 1 : (threshold - lum) / feather;
    d[i + 3] = Math.round(d[i + 3] * a);
  }
  c.putImageData(img, 0, 0);
  return out;
}
export async function imageToCanvas(dataUrl, maxW = 1500) {
  const im = new Image();
  im.src = dataUrl;
  await im.decode();
  const k = Math.min(1, maxW / Math.max(im.naturalWidth, im.naturalHeight));
  const cv = mkCanvas(im.naturalWidth * k, im.naturalHeight * k);
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
  return cv;
}
// aplica o limite e recorta; o PNG sai com no máximo ~900 px de largura
export function processImage(srcCanvas, threshold) {
  let cv = trimCanvas(removeWhite(srcCanvas, threshold), 4);
  if (!cv) return null;
  const k = Math.min(1, (900) / cv.width);
  if (k < 1) { const s = mkCanvas(cv.width * k, cv.height * k); s.getContext('2d').drawImage(cv, 0, 0, s.width, s.height); cv = s; }
  return result(cv);
}

// ---------- biblioteca ----------
export async function loadSignatures(ctx) { try { const l = await ctx.call('pdf:signatures', {}); return Array.isArray(l) ? l : []; } catch { return []; } }
export async function saveSignature(ctx, sig, kind) {
  const list = await loadSignatures(ctx);
  const it = { id: uid(), kind, data: sig.data, w: sig.w, h: sig.h };
  list.push(it);
  await ctx.call('pdf:signatures', { set: list });
  return it;
}
export async function deleteSignature(ctx, id) {
  const list = (await loadSignatures(ctx)).filter((s) => s.id !== id);
  await ctx.call('pdf:signatures', { set: list });
  return list;
}

// ---------- estilos ----------
let styled = false;
function injectStyle() {
  if (styled) return; styled = true;
  const st = document.createElement('style');
  st.textContent = `
.pdf-sp { width: 600px; max-width: 80vw; display: flex; flex-direction: column; gap: 12px; }
.pdf-sp-tabs { display: flex; gap: 4px; border-bottom: 1px solid #e6dde0; }
.pdf-sp-tabs button { height: 36px; padding: 0 18px; font-size: 13.5px; color: #6d6064; border-bottom: 3px solid transparent; margin-bottom: -1px; border-radius: 8px 8px 0 0; }
.pdf-sp-tabs button:hover { background: #fdf0f3; color: #800F2F; }
.pdf-sp-tabs button.on { color: #A4133C; border-bottom-color: #A4133C; font-weight: 600; }
.pdf-sp-pane { height: 290px; display: none; flex-direction: column; gap: 10px; }
.pdf-sp-pane.on { display: flex; }
.pdf-sp-board { position: relative; flex: 1; min-height: 0; border: 1.5px dashed #d9b9c2; border-radius: 12px; background: #fff; box-shadow: inset 0 2px 8px rgba(120,20,50,.05); overflow: hidden; }
.pdf-sp-board canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: crosshair; }
.pdf-sp-bar { display: flex; align-items: center; gap: 8px; min-height: 30px; }
.pdf-sp-bar .grow { flex: 1; }
.pdf-sp-ink { width: 22px; height: 22px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px #cfc4c8; cursor: pointer; padding: 0; }
.pdf-sp-ink.on { box-shadow: 0 0 0 2px #A4133C; }
.pdf-sp-lnk { height: 28px; padding: 0 12px; border-radius: 14px; font-size: 12.5px; color: #800F2F; border: 1px solid #ecc4cd; background: #fff; }
.pdf-sp-lnk:hover:not(:disabled) { background: #FFE3E8; }
.pdf-sp-lnk:disabled { opacity: .4; }
.pdf-sp-fonts { flex: 1; min-height: 0; overflow: auto; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; align-content: start; padding: 2px; }
.pdf-sp-font { position: relative; height: 70px; border: 1.5px solid #e6dde0; border-radius: 10px; background: #fff; display: grid; place-items: center; overflow: hidden; padding: 0 10px; text-align: center; }
.pdf-sp-font:hover { border-color: #e3a9b6; background: #fffafb; }
.pdf-sp-font.on { border-color: #A4133C; background: #FFF1F4; box-shadow: 0 0 0 2px #FFE3E8; }
.pdf-sp-font > span { font-size: 34px; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.pdf-sp-font small { position: absolute; left: 8px; bottom: 3px; font: 10px "Segoe UI", sans-serif; color: #9a8b90; }
.pdf-sp-img { flex: 1; min-height: 0; border: 1.5px dashed #d9b9c2; border-radius: 12px; display: grid; place-items: center; overflow: hidden; color: #8a7b80; text-align: center;
  background: conic-gradient(#f4eef0 25%, #fff 0 50%, #f4eef0 0 75%, #fff 0) 0 0 / 16px 16px; }
.pdf-sp-img img { max-width: 100%; max-height: 100%; }
.pdf-sp-img .ph { display: flex; flex-direction: column; gap: 8px; align-items: center; background: #fff; padding: 16px 22px; border-radius: 10px; }
.pdf-sp-slide { display: grid; grid-template-columns: auto 1fr 40px; gap: 10px; align-items: center; font-size: 12.5px; }
.pdf-sp-slide input { accent-color: #A4133C; width: 100%; }
.pdf-sp-foot { display: flex; align-items: center; gap: 8px; font-size: 13px; padding-top: 2px; }
.pdf-sp-foot input { accent-color: #A4133C; width: 15px; height: 15px; }
.pdf-sp .pdf-sp-name { height: 34px !important; font-size: 15px; width: 100%; box-sizing: border-box; }
`;
  document.head.append(st);
}

// ---------- janela ----------
// kind: 'signature' | 'initials'. Resolve com { data, w, h, save, kind } ou null.
export function openSignPad(ctx, { kind = 'signature', tab = 'draw' } = {}) {
  injectStyle();
  const initials = kind === 'initials';
  return new Promise((resolve) => {
    let ink = INKS[0][0];
    let active = tab;
    const strokes = [];
    let drawing = null;
    let typedFont = null;
    let imgSrc = null;
    let imgThr = 225;
    let imgRes = null;
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };

    // --- Desenhar ---
    const cv = h('canvas', { 'data-sp': 'canvas' });
    const board = h('div', { class: 'pdf-sp-board' }, cv);
    const hint = h('div', { style: { position: 'absolute', inset: '0', display: 'grid', placeItems: 'center', color: '#c3aeb5', fontSize: '15px', pointerEvents: 'none' } }, initials ? 'Desenhe suas iniciais aqui' : 'Desenhe sua assinatura aqui');
    board.append(hint);
    const btnUndo = h('button', { class: 'pdf-sp-lnk', 'data-sp': 'undo', onclick: () => { strokes.pop(); redraw(); } }, 'Desfazer');
    const btnClear = h('button', { class: 'pdf-sp-lnk', 'data-sp': 'clear', onclick: () => { strokes.length = 0; redraw(); } }, 'Limpar');
    const inkBtns = [];
    const mkInks = () => INKS.map(([c, n]) => { const b = h('button', { class: 'pdf-sp-ink', title: n, style: { background: c }, onclick: () => { ink = c; syncInk(); redraw(); renderFontTiles(); renderImg(); } }); inkBtns.push(b); return b; });
    const inkRow = (extra) => h('div', { class: 'pdf-sp-bar' }, h('span', { style: { fontSize: '12.5px', color: '#6d6064' } }, 'Cor'), ...mkInks(), h('span', { class: 'grow' }), ...(extra || []));
    const drawPane = h('div', { class: 'pdf-sp-pane' }, board, inkRow([btnUndo, btnClear]));
    const syncInk = () => inkBtns.forEach((b, i) => b.classList.toggle('on', INKS[i % INKS.length][0] === ink));

    const dpr = 2;
    function sizeCanvas() {
      const r = board.getBoundingClientRect();
      if (!r.width) return;
      if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); redraw(); }
    }
    function redraw() {
      const c = cv.getContext('2d');
      c.clearRect(0, 0, cv.width, cv.height);
      const r = board.getBoundingClientRect();
      // linha-guia
      c.save(); c.strokeStyle = '#e6d3d9'; c.lineWidth = dpr; c.setLineDash([6 * dpr, 5 * dpr]);
      const gy = Math.round(r.height * 0.72) * dpr;
      c.beginPath(); c.moveTo(24 * dpr, gy); c.lineTo(cv.width - 24 * dpr, gy); c.stroke();
      c.setLineDash([]); c.fillStyle = '#d9b9c2'; c.font = `${16 * dpr}px "Segoe UI", sans-serif`; c.fillText('✕', 28 * dpr, gy - 6 * dpr);
      c.restore();
      renderStrokes(c, strokes, ink, dpr);
      hint.style.display = strokes.length || drawing ? 'none' : 'grid';
      btnUndo.disabled = !strokes.length; btnClear.disabled = !strokes.length;
    }
    const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, p: e.pressure || 0, t: e.timeStamp, pen: e.pointerType === 'pen' }; };
    cv.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      cv.setPointerCapture(e.pointerId);
      drawing = { pts: [pt(e)] }; strokes.push(drawing); redraw(); e.preventDefault();
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (evs.length ? evs : [e])) drawing.pts.push(pt(ev));
      redraw();
    });
    const end = () => { drawing = null; redraw(); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

    // --- Digitar ---
    const nameIn = h('input', { type: 'text', class: 'pdf-sp-name', 'data-sp': 'name', placeholder: initials ? 'Suas iniciais' : 'Digite seu nome' });
    const fontsBox = h('div', { class: 'pdf-sp-fonts' });
    let author = '';
    try { author = localStorage.getItem('pdf-author') || ''; } catch { /* sem armazenamento */ }
    if (author === 'Autor') author = '';
    nameIn.value = initials ? author.split(/\s+/).filter(Boolean).map((p) => p[0]).join('').slice(0, 3).toUpperCase() : author;
    const fonts = availableFonts();
    typedFont = fonts[0];
    function renderFontTiles() {
      const t = nameIn.value.trim() || (initials ? 'AB' : 'Seu nome');
      fontsBox.replaceChildren(...fonts.map((f) => {
        const b = h('button', { class: `pdf-sp-font${f === typedFont ? ' on' : ''}`, 'data-font': f, onclick: () => { typedFont = f; renderFontTiles(); } },
          h('span', { style: { fontFamily: f === 'cursive' ? 'cursive' : `"${f}", cursive`, color: ink } }, t), h('small', {}, f === 'cursive' ? 'Manuscrita' : f));
        return b;
      }));
    }
    nameIn.addEventListener('input', renderFontTiles);
    const typePane = h('div', { class: 'pdf-sp-pane' }, nameIn, fontsBox, inkRow());

    // --- Imagem ---
    const imgBox = h('div', { class: 'pdf-sp-img' });
    const thrIn = h('input', { type: 'range', min: 120, max: 254, value: imgThr, 'data-sp': 'thr' });
    const thrVal = h('span', { style: { textAlign: 'right', color: '#6d6064' } }, String(imgThr));
    thrIn.addEventListener('input', () => { imgThr = +thrIn.value; thrVal.textContent = String(imgThr); renderImg(); });
    const pick = async () => {
      let files;
      try { files = await ctx.call('pdf:pick-files', { title: 'Escolher imagem da assinatura', kind: 'image', multi: false }); } catch (e) { ctx.toast(e.message); return; }
      if (!files || !files[0]) return;
      await loadImage(files[0].data);
    };
    async function loadImage(dataUrl) {
      try { imgSrc = await imageToCanvas(dataUrl); } catch { ctx.toast('Não foi possível ler a imagem.'); return; }
      renderImg();
    }
    function renderImg() {
      if (!imgSrc) {
        imgRes = null;
        imgBox.replaceChildren(h('div', { class: 'ph' }, h('div', {}, 'Use uma foto ou digitalização da sua assinatura em papel branco.'), h('button', { class: 'pdf-sp-lnk', 'data-sp': 'pick', onclick: pick }, 'Escolher imagem…')));
        return;
      }
      imgRes = processImage(imgSrc, imgThr);
      imgBox.replaceChildren(imgRes ? h('img', { src: imgRes.data }) : h('div', { class: 'ph' }, 'Nada restou: aumente o limite do branco.'));
    }
    const imgPane = h('div', { class: 'pdf-sp-pane' }, imgBox,
      h('div', { class: 'pdf-sp-slide' }, h('span', {}, 'Remover fundo branco'), thrIn, thrVal),
      h('div', { class: 'pdf-sp-bar' }, h('button', { class: 'pdf-sp-lnk', onclick: pick }, 'Trocar imagem…'), h('span', { class: 'grow' }), h('span', { style: { fontSize: '12px', color: '#8a7b80' } }, 'O fundo vira transparente e a imagem é recortada.')));

    // --- estrutura ---
    const panes = { draw: drawPane, type: typePane, image: imgPane };
    const tabBtns = [['draw', 'Desenhar'], ['type', 'Digitar'], ['image', 'Imagem']].map(([k, l]) => h('button', { 'data-tab': k, onclick: () => setTab(k) }, l));
    const save = h('input', { type: 'checkbox', checked: true, 'data-sp': 'save' });
    const body = h('div', { class: 'pdf-sp' }, h('div', { class: 'pdf-sp-tabs' }, ...tabBtns), drawPane, typePane, imgPane,
      h('label', { class: 'pdf-sp-foot' }, save, initials ? 'Salvar rubrica para usar depois' : 'Salvar assinatura para usar depois'));
    function setTab(k) {
      active = k;
      for (const [id, p] of Object.entries(panes)) p.classList.toggle('on', id === k);
      tabBtns.forEach((b) => b.classList.toggle('on', b.dataset.tab === k));
      if (k === 'draw') { sizeCanvas(); redraw(); } else if (k === 'type') { renderFontTiles(); nameIn.focus(); } else renderImg();
    }
    const build = () => {
      if (active === 'draw') {
        if (!strokes.length) return null;
        const big = mkCanvas(cv.width / dpr * SCALE, cv.height / dpr * SCALE);
        renderStrokes(big.getContext('2d'), strokes, ink, SCALE);
        return result(trimCanvas(big, 5 * SCALE));
      }
      if (active === 'type') return renderTyped(nameIn.value, typedFont, ink, initials ? 52 : 56);
      return imgRes;
    };
    const api = dialog({
      title: initials ? 'Adicionar rubrica' : 'Adicionar assinatura', width: 660,
      body,
      buttons: [
        { label: 'Cancelar', cancel: true, run: () => finish(null) },
        { label: 'Aplicar', primary: true, run: () => {
          const r = build();
          if (!r) { ctx.toast(active === 'draw' ? 'Desenhe antes de aplicar.' : active === 'type' ? 'Digite um nome.' : 'Escolha uma imagem.'); return false; }
          finish({ ...r, save: save.checked, kind });
          return true;
        } },
      ],
      onOpen: () => { syncInk(); setTab(active); },
    });
    api.pad = { setTab, loadImage, nameIn, get strokes() { return strokes; } };
    // fechar pelo X também resolve
    const mo = new MutationObserver(() => { if (!api.el.isConnected) { mo.disconnect(); finish(null); } });
    mo.observe(api.el.parentElement.parentElement || document.body, { childList: true });
    openSignPad.last = api;
  });
}
