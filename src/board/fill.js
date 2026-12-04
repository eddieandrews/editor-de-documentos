// Balde de tinta ("Preencher com tinta"): preenchimento por inundação de uma área fechada do desenho.
// Os traços, formas, conectores e textos do quadro formam as paredes; o resultado vira uma imagem (item "paint") atrás deles.
import * as M from './model.js';
import { drawItem } from './render.js';
import { hexToRgb } from './paint.js';

// máscara da região ligada ao ponto de partida. alpha = opacidade das paredes (0..255), tol = 0..255
export function floodMask(alpha, w, h, sx, sy, tol) {
  const seed = alpha[sy * w + sx];
  if (seed > 128) return null; // clicou em cima de um traço
  const ok = (i) => Math.abs(alpha[i] - seed) <= tol;
  const mask = new Uint8Array(w * h);
  const stack = [sx, sy];
  let count = 0, leaks = false, x0 = w, y0 = h, x1 = -1, y1 = -1;
  while (stack.length) {
    const y = stack.pop(), x = stack.pop();
    let xl = x;
    while (xl >= 0 && !mask[y * w + xl] && ok(y * w + xl)) xl--;
    xl++;
    let up = false, down = false;
    for (let xx = xl; xx < w && !mask[y * w + xx] && ok(y * w + xx); xx++) {
      mask[y * w + xx] = 1; count++;
      if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (xx === 0 || xx === w - 1 || y === 0 || y === h - 1) leaks = true;
      if (y > 0) { const k = (y - 1) * w + xx, can = !mask[k] && ok(k); if (can && !up) { stack.push(xx, y - 1); up = true; } else if (!can) up = false; }
      if (y < h - 1) { const k = (y + 1) * w + xx, can = !mask[k] && ok(k); if (can && !down) { stack.push(xx, y + 1); down = true; } else if (!can) down = false; }
    }
  }
  return { mask, count, leaks, x0, y0, x1, y1 };
}
// avança a máscara n pixels (para a tinta entrar por baixo das linhas e não deixar fresta)
export function grow(mask, w, h, n) {
  let cur = mask;
  for (let k = 0; k < n; k++) {
    const nx = new Uint8Array(cur);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (cur[i]) continue;
      if ((x > 0 && cur[i - 1]) || (x < w - 1 && cur[i + 1]) || (y > 0 && cur[i - w]) || (y < h - 1 && cur[i + w])) nx[i] = 1;
    }
    cur = nx;
  }
  return cur;
}

// desenha só as paredes (preto opaco) do quadro num canvas
function wallsCanvas(B, rect, s, w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.scale(s, s); g.translate(-rect.x, -rect.y);
  const f = B.frame();
  const env = { frame: f, doc: B.doc, dark: false, flat: true };
  const minSw = 2.2 / s;
  for (const it of f.items) {
    if (it.paint || it.t === 'image' || it.t === 'note') continue;
    const c = { ...it, color: '#000000', alpha: 1, mold: 'none' };
    if (it.t === 'stroke') { c.kind = it.kind === 'pen' ? 'pen' : 'marker'; c.sw = Math.max(it.sw, minSw); } else if (it.t === 'shape') { c.fill = 'none'; c.sw = Math.max(it.sw, minSw); } else if (it.t === 'conn') c.sw = Math.max(it.sw, minSw);
    drawItem(g, c, env);
  }
  return { cv, g };
}

export function installFill(B) {
  B.fill = { color: '#fb8c00', tol: 25, alpha: 1 };
  // preenche a área fechada em volta do ponto (wx, wy) do mundo. Retorna o item criado ou null
  B.fillAt = (wx, wy) => {
    const f = B.frame(), ab = M.artboard(f), v = B.view();
    const rect = ab || { x: v.x, y: v.y, w: B.W / v.z, h: B.H / v.z };
    const s = Math.min(ab ? 1 : v.z * (window.devicePixelRatio || 1), 2600 / Math.max(rect.w, rect.h));
    const w = Math.max(1, Math.ceil(rect.w * s)), h = Math.max(1, Math.ceil(rect.h * s));
    const sx = Math.floor((wx - rect.x) * s), sy = Math.floor((wy - rect.y) * s);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) { B.toast?.('Clique dentro da área visível do quadro para preencher.'); return null; }
    const { g } = wallsCanvas(B, rect, s, w, h);
    const im = g.getImageData(0, 0, w, h).data;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = im[i * 4 + 3];
    const r = floodMask(alpha, w, h, sx, sy, Math.round((B.fill.tol / 100) * 255));
    if (!r) { B.toast?.('Clique dentro de uma área, não sobre o traço.'); return null; }
    if (r.leaks && !ab) { B.toast?.('A área não está fechada: feche o contorno ou escolha um formato de tela.'); return null; }
    const grown = grow(r.mask, w, h, Math.max(1, Math.round(1.5 * s)));
    // recorta a caixa da região e pinta
    const pad = 2;
    const bx0 = Math.max(0, r.x0 - pad), by0 = Math.max(0, r.y0 - pad), bx1 = Math.min(w - 1, r.x1 + pad), by1 = Math.min(h - 1, r.y1 + pad);
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
    const out = document.createElement('canvas');
    out.width = bw; out.height = bh;
    const og = out.getContext('2d');
    const img = og.createImageData(bw, bh);
    const [cr, cg, cb] = hexToRgb(B.fill.color);
    const a = Math.round(255 * (B.fill.alpha == null ? 1 : B.fill.alpha));
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      if (!grown[(y + by0) * w + (x + bx0)]) continue;
      const k = (y * bw + x) * 4;
      img.data[k] = cr; img.data[k + 1] = cg; img.data[k + 2] = cb; img.data[k + 3] = a;
    }
    og.putImageData(img, 0, 0);
    const asset = B.addAsset(out.toDataURL('image/png'));
    const it = M.makeImage(rect.x + bx0 / s, rect.y + by0 / s, bw / s, bh / s, asset, 'Preenchimento');
    it.paint = true; it.lock = true; it.color = B.fill.color;
    // fica atrás dos traços e formas, mas na frente de imagens e de preenchimentos antigos
    let at = f.items.findIndex((i) => i.t !== 'image');
    if (at < 0) at = f.items.length;
    f.items.splice(at, 0, it);
    B.rememberColor?.(B.fill.color);
    B.commit('Preencher com tinta');
    return it;
  };
}
