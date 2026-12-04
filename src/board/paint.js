// Pintura do Quadro branco, toda gerada em código (sem arquivos baixados): texturas de papel, pincéis (guache, óleo, lápis) e molduras.

// ---------- utilidades ----------
export const rng = (seed) => { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export function hexToRgb(h) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h || ''));
  if (!m) return [31, 31, 31];
  let x = m[1];
  if (x.length === 3) x = x.split('').map((c) => c + c).join('');
  return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16)];
}
function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}
// variação de uma cor: dl = luminosidade (-1..1), dh = matiz em graus, ds = saturação
export function shade(hex, dl = 0, dh = 0, ds = 0, a = 1) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  return `hsla(${(h + dh + 360) % 360},${clamp(s + ds, 0, 1) * 100}%,${clamp(l + dl, 0, 1) * 100}%,${a})`;
}

// ---------- texturas de fundo (peças repetidas geradas por ruído) ----------
export const TEXTURES = new Set(['paper', 'watercolor', 'canvas', 'kraft']);
const tiles = new Map();
const mk = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
function noise(ctx, n, rnd, amp, base = 128) {
  const im = ctx.getImageData(0, 0, n, n), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = (rnd() - 0.5) * amp;
    d[i] = clamp(d[i] + v, 0, 255); d[i + 1] = clamp(d[i + 1] + v, 0, 255); d[i + 2] = clamp(d[i + 2] + v, 0, 255);
  }
  void base;
  ctx.putImageData(im, 0, 0);
}
// desenha com emenda nas bordas, para a peça se repetir sem costura
const wrap = (n, x, y, r, fn) => { for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) if (x + ox > -r && x + ox < n + r && y + oy > -r && y + oy < n + r) fn(x + ox, y + oy); };
function buildTile(id) {
  const n = 256, c = mk(n), g = c.getContext('2d'), rnd = rng(id.length * 7919 + id.charCodeAt(0));
  if (id === 'paper') {
    g.fillStyle = '#fbf9f3'; g.fillRect(0, 0, n, n);
    noise(g, n, rnd, 9);
    g.globalAlpha = 0.18; g.strokeStyle = '#cfc6b4'; g.lineWidth = 0.6;
    for (let i = 0; i < 70; i++) { const x = rnd() * n, y = rnd() * n, a = rnd() * 6.28, l = 3 + rnd() * 9; wrap(n, x, y, 12, (px, py) => { g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke(); }); }
  } else if (id === 'watercolor') {
    g.fillStyle = '#fdfcf8'; g.fillRect(0, 0, n, n);
    // manchas suaves e relevo de papel de gramatura alta
    for (let i = 0; i < 46; i++) {
      const x = rnd() * n, y = rnd() * n, r = 18 + rnd() * 50, hue = rnd() < 0.5 ? '218,208,190' : '196,208,220';
      wrap(n, x, y, r, (px, py) => { const gr = g.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, `rgba(${hue},${0.10 + rnd() * 0.08})`); gr.addColorStop(1, `rgba(${hue},0)`); g.fillStyle = gr; g.fillRect(px - r, py - r, r * 2, r * 2); });
    }
    noise(g, n, rnd, 20);
    g.globalAlpha = 0.22;
    for (let i = 0; i < 260; i++) { const x = rnd() * n, y = rnd() * n, r = 0.8 + rnd() * 1.8; wrap(n, x, y, r, (px, py) => { g.fillStyle = rnd() < 0.5 ? '#b9ad96' : '#ffffff'; g.beginPath(); g.arc(px, py, r, 0, 6.3); g.fill(); }); }
  } else if (id === 'canvas') {
    g.fillStyle = '#f2ecdf'; g.fillRect(0, 0, n, n);
    // trama de fios: horizontais e verticais alternados
    for (let i = 0; i < n; i += 4) {
      g.fillStyle = `rgba(120,100,70,${i % 8 === 0 ? 0.16 : 0.08})`; g.fillRect(0, i, n, 1.4);
      g.fillStyle = `rgba(255,255,255,${i % 8 === 0 ? 0.28 : 0.14})`; g.fillRect(0, i + 2, n, 1);
      g.fillStyle = `rgba(120,100,70,${i % 8 === 4 ? 0.16 : 0.08})`; g.fillRect(i, 0, 1.4, n);
      g.fillStyle = `rgba(255,255,255,${i % 8 === 4 ? 0.28 : 0.14})`; g.fillRect(i + 2, 0, 1, n);
    }
    noise(g, n, rnd, 14);
  } else if (id === 'kraft') {
    g.fillStyle = '#c8a574'; g.fillRect(0, 0, n, n);
    noise(g, n, rnd, 26);
    for (let i = 0; i < 160; i++) {
      const x = rnd() * n, y = rnd() * n, a = rnd() * 6.28, l = 4 + rnd() * 16;
      g.strokeStyle = rnd() < 0.5 ? 'rgba(90,60,30,.22)' : 'rgba(255,235,200,.28)'; g.lineWidth = 0.5 + rnd() * 0.8;
      wrap(n, x, y, 20, (px, py) => { g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + rnd() * 3, py + Math.sin(a) * l * 0.5 + rnd() * 3, px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke(); });
    }
  }
  return c;
}
// preenche o retângulo (x, y, w, h) em unidades do mundo com a textura; view = { x, y, z } (o ctx já está na escala da tela)
export function fillTexture(ctx, id, view, x, y, w, h) {
  let t = tiles.get(id);
  if (!t) { t = buildTile(id); tiles.set(id, t); }
  const pat = ctx.createPattern(t, 'repeat');
  if (pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix().translate(-view.x * view.z, -view.y * view.z).scale(view.z));
  ctx.save();
  ctx.fillStyle = pat;
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}
export const textureTile = (id) => { if (!tiles.has(id)) tiles.set(id, buildTile(id)); return tiles.get(id); };

// ---------- pincéis ----------
// pontos mais densos e suaves com a normal em cada ponto
function dense(pts, step) {
  const out = [];
  const push = (x, y) => out.push([x, y]);
  push(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) push(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n);
  }
  // suaviza (média móvel curta) para os cantos não ficarem duros
  const sm = out.map((p, i) => { const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)]; return [(a[0] + p[0] * 2 + b[0]) / 4, (a[1] + p[1] * 2 + b[1]) / 4]; });
  sm[0] = out[0]; sm[sm.length - 1] = out[out.length - 1];
  return sm.map((p, i) => {
    const a = sm[Math.max(0, i - 1)], b = sm[Math.min(sm.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    return { x: p[0], y: p[1], nx: -dy, ny: dx };
  });
}
const line = (ctx, P, off = 0, from = 0, to = 1, jit = null) => {
  const a = Math.floor(from * (P.length - 1)), b = Math.max(a + 1, Math.ceil(to * (P.length - 1)));
  ctx.beginPath();
  for (let i = a; i <= b && i < P.length; i++) { const o = off + (jit ? jit(i) : 0); const x = P[i].x + P[i].nx * o, y = P[i].y + P[i].ny * o; if (i === a) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
  ctx.stroke();
};

// guache: corpo opaco e fosco, borda levemente rugosa e leve variação de tom (sem brilho)
function gouache(ctx, pts, it, color) {
  const rnd = rng(it.seed || 1), sw = it.sw;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const P = dense(pts, Math.max(1.5, sw * 0.22));
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.globalAlpha = 1; ctx.lineWidth = sw * 0.94;
  line(ctx, P);
  if (P.length === 1) { ctx.beginPath(); ctx.arc(P[0].x, P[0].y, sw / 2, 0, 6.3); ctx.fill(); }
  // borda rugosa
  for (const p of P) {
    for (const side of [-1, 1]) {
      if (rnd() < 0.55) continue;
      const d = sw * (0.42 + rnd() * 0.12) * side, r = sw * (0.035 + rnd() * 0.06);
      ctx.beginPath(); ctx.arc(p.x + p.nx * d, p.y + p.ny * d, r, 0, 6.3); ctx.fill();
    }
  }
  // textura fosca: pontinhos mais claros e mais escuros dentro do traço
  for (const p of P) {
    if (rnd() < 0.5) continue;
    const d = (rnd() - 0.5) * sw * 0.8, r = sw * (0.03 + rnd() * 0.06);
    ctx.fillStyle = shade(color, rnd() < 0.5 ? 0.05 : -0.05, 0, 0, 0.35);
    ctx.beginPath(); ctx.arc(p.x + p.nx * d, p.y + p.ny * d, r, 0, 6.3); ctx.fill();
  }
}
// óleo: cerdas em fios com cores próximas misturadas, pasta grossa (relevo claro e sombra nas bordas)
function oil(ctx, pts, it, color) {
  const rnd = rng(it.seed || 1), sw = it.sw;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const P = dense(pts, Math.max(2, sw * 0.18));
  const nb = clamp(Math.round(sw / 2.2), 5, 16);
  // base: pasta de tinta um pouco mais escura e densa
  ctx.globalAlpha = 1; ctx.strokeStyle = shade(color, -0.06, 0, 0, 1); ctx.lineWidth = sw * 0.9;
  line(ctx, P);
  if (P.length === 1) { ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(P[0].x, P[0].y, sw * 0.45, 0, 6.3); ctx.fill(); }
  const phase = rnd() * 10;
  for (let k = 0; k < nb; k++) {
    const off = (k / (nb - 1) - 0.5) * sw * 0.9;
    const dl = (rnd() - 0.5) * 0.3, dh = (rnd() - 0.5) * 16, ds = (rnd() - 0.5) * 0.12;
    const from = rnd() < 0.3 ? rnd() * 0.12 : 0, to = rnd() < 0.4 ? 1 - rnd() * 0.18 : 1;
    ctx.strokeStyle = shade(color, dl, dh, ds, 0.85);
    ctx.lineWidth = (sw / nb) * (1.3 + rnd() * 0.7);
    const f = 0.5 + rnd(), ph = phase + k * 1.7;
    line(ctx, P, off, from, to, (i) => Math.sin(i * 0.18 * f + ph) * sw * 0.025);
  }
  // relevo da pasta: brilho de um lado e sombra do outro
  ctx.lineWidth = Math.max(1, sw * 0.1);
  ctx.strokeStyle = 'rgba(255,255,255,0.2)'; line(ctx, P, -sw * 0.28, 0.02, 0.98);
  ctx.strokeStyle = 'rgba(0,0,0,0.15)'; line(ctx, P, sw * 0.36, 0.02, 0.98);
}
// lápis: grafite/cor fina e granulada
function pencil(ctx, pts, it, color) {
  const rnd = rng(it.seed || 1), sw = it.sw;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const P = dense(pts, Math.max(1, sw * 0.5));
  for (let pass = 0; pass < 3; pass++) {
    ctx.strokeStyle = shade(color, (rnd() - 0.5) * 0.1, 0, 0, pass === 0 ? 0.7 : 0.45);
    ctx.lineWidth = Math.max(0.8, sw * (pass === 0 ? 0.8 : 0.55));
    if (pass) ctx.setLineDash([2 + rnd() * 5, 1 + rnd() * 3]);
    line(ctx, P, (pass ? (rnd() - 0.5) : 0) * sw * 0.5, 0, 1, (i) => (pass ? Math.sin(i * 1.3 + pass) * sw * 0.12 : 0));
    ctx.setLineDash([]);
  }
  if (P.length === 1) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(P[0].x, P[0].y, Math.max(0.8, sw / 2), 0, 6.3); ctx.fill(); }
}
export const BRUSH_FN = { gouache, oil, pencil };

// desenha um traço de pincel; com opacidade < 1 compõe numa camada para as sobreposições do próprio traço não escurecerem
export function drawBrush(ctx, pts, it, color) {
  const fn = BRUSH_FN[it.kind];
  const a = it.alpha == null ? 1 : it.alpha;
  if (a >= 0.995) { fn(ctx, pts, it, color); return; }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), pad = it.sw * 0.8 + 2;
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad, w = Math.max(...xs) - Math.min(...xs) + pad * 2, h = Math.max(...ys) - Math.min(...ys) + pad * 2;
  const m = ctx.getTransform(), sc = Math.max(0.05, Math.min(3, Math.hypot(m.a, m.b)));
  const k = Math.min(sc, 4096 / Math.max(w, h));
  const lay = document.createElement('canvas');
  lay.width = Math.max(1, Math.ceil(w * k)); lay.height = Math.max(1, Math.ceil(h * k));
  const lc = lay.getContext('2d');
  lc.scale(k, k); lc.translate(-x0, -y0);
  fn(lc, pts, it, color);
  ctx.save(); ctx.globalAlpha = a; ctx.drawImage(lay, x0, y0, w, h); ctx.restore();
}

// ---------- molduras ----------
// faixa entre o retângulo externo O e o interno I. 'inside' = a moldura fica dentro da área (tela); senão fica por fora do item.
export function moldRects(kind, r, t, inside) {
  const bottom = kind === 'polaroid' ? t * 3.1 : t;
  const I = inside ? { x: r.x + t, y: r.y + t, w: r.w - 2 * t, h: r.h - t - bottom } : { ...r };
  const O = inside ? { ...r } : { x: r.x - t, y: r.y - t, w: r.w + 2 * t, h: r.h + t + bottom };
  return { O, I };
}
export const moldThickness = (r, inside) => (inside ? Math.max(10, Math.min(r.w, r.h) * 0.035) : Math.max(8, Math.min(30, Math.min(r.w, r.h) * 0.06)));
const rr = (ctx, x, y, w, h, rad) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, rad); else ctx.rect(x, y, w, h); };

// camada por baixo do item: a sombra projetada (moldura "Sombra" de itens)
export function moldUnder(ctx, kind, r) {
  if (kind !== 'shadow') return;
  const t = moldThickness(r, false);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = Math.max(10, t * 1.8); ctx.shadowOffsetX = t * 0.35; ctx.shadowOffsetY = t * 0.6;
  ctx.fillStyle = '#fff'; ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
}
// recorte do conteúdo para a moldura arredondada
export function moldClip(ctx, kind, r) {
  if (kind !== 'round') return false;
  rr(ctx, r.x, r.y, r.w, r.h, Math.min(r.w, r.h) * 0.08);
  ctx.clip();
  return true;
}
// desenha a moldura (depois do conteúdo). r = retângulo da área/do item
export function drawMold(ctx, kind, r, { inside = false } = {}) {
  if (!kind || kind === 'none') return;
  const t = moldThickness(r, inside);
  ctx.save();
  if (kind === 'shadow') {
    if (inside) {
      // sombra interna (vinheta suave nas bordas)
      const g = Math.min(r.w, r.h) * 0.12;
      ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
      for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[r.x, r.y, r.x + g, r.y, r.x, r.y, g, r.h], [r.x + r.w, r.y, r.x + r.w - g, r.y, r.x + r.w - g, r.y, g, r.h], [r.x, r.y, r.x, r.y + g, r.x, r.y, r.w, g], [r.x, r.y + r.h, r.x, r.y + r.h - g, r.x, r.y + r.h - g, r.w, g]]) {
        const gr = ctx.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(0,0,0,.32)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gr; ctx.fillRect(rx, ry, rw, rh);
      }
    }
    ctx.restore();
    return;
  }
  if (kind === 'round') {
    const rad = Math.min(r.w, r.h) * 0.08;
    ctx.lineWidth = t * 0.7; ctx.strokeStyle = '#3d372c';
    const h = ctx.lineWidth / 2;
    rr(ctx, r.x + (inside ? h : -h), r.y + (inside ? h : -h), r.w + (inside ? -2 * h : 2 * h), r.h + (inside ? -2 * h : 2 * h), rad + (inside ? 0 : h));
    ctx.stroke();
    ctx.restore();
    return;
  }
  const { O, I } = moldRects(kind, r, t, inside);
  ctx.beginPath(); ctx.rect(O.x, O.y, O.w, O.h); ctx.rect(I.x, I.y, I.w, I.h);
  ctx.save();
  ctx.clip('evenodd');
  if (kind === 'simple') { ctx.fillStyle = '#2b2b2b'; ctx.fillRect(O.x, O.y, O.w, O.h); }
  else if (kind === 'polaroid') {
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = t * 0.9; ctx.shadowOffsetY = t * 0.3;
    ctx.fillStyle = '#fbfaf6'; ctx.fillRect(O.x, O.y, O.w, O.h);
  } else {
    const wood = kind === 'wood';
    const g = ctx.createLinearGradient(O.x, O.y, O.x + O.w, O.y + O.h);
    if (wood) { g.addColorStop(0, '#a56a35'); g.addColorStop(0.5, '#7a4a22'); g.addColorStop(1, '#9a6030'); } else { g.addColorStop(0, '#f7e08a'); g.addColorStop(0.3, '#c8962b'); g.addColorStop(0.6, '#f3d56b'); g.addColorStop(1, '#a8741a'); }
    ctx.fillStyle = g; ctx.fillRect(O.x, O.y, O.w, O.h);
    const rnd = rng(7);
    ctx.lineWidth = Math.max(0.6, t * 0.04);
    for (let i = 0; i < 40; i++) { // veios da madeira / reflexos do metal
      ctx.strokeStyle = wood ? `rgba(${rnd() < 0.5 ? '60,30,10' : '210,150,90'},.22)` : `rgba(${rnd() < 0.5 ? '255,255,255' : '120,80,10'},.22)`;
      const y = O.y + rnd() * O.h, x = O.x + rnd() * O.w;
      ctx.beginPath(); ctx.moveTo(O.x, y); ctx.bezierCurveTo(O.x + O.w * 0.3, y + (rnd() - 0.5) * t, O.x + O.w * 0.6, y + (rnd() - 0.5) * t, O.x + O.w, y + (rnd() - 0.5) * t * 0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, O.y); ctx.bezierCurveTo(x + (rnd() - 0.5) * t, O.y + O.h * 0.3, x + (rnd() - 0.5) * t, O.y + O.h * 0.6, x + (rnd() - 0.5) * t * 0.5, O.y + O.h); ctx.stroke();
    }
  }
  ctx.restore();
  // chanfro: filete claro por fora e escuro por dentro
  if (kind === 'wood' || kind === 'gold') {
    ctx.lineWidth = Math.max(1, t * 0.08);
    ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.strokeRect(O.x + ctx.lineWidth / 2, O.y + ctx.lineWidth / 2, O.w - ctx.lineWidth, O.h - ctx.lineWidth);
    ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.strokeRect(I.x - ctx.lineWidth / 2, I.y - ctx.lineWidth / 2, I.w + ctx.lineWidth, I.h + ctx.lineWidth);
  } else if (kind === 'polaroid') {
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.strokeRect(I.x, I.y, I.w, I.h);
  }
  ctx.restore();
}
