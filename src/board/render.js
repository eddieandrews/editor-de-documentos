// Desenho do quadro em canvas 2D: fundo, itens, textos, miniaturas e exportação.
import { inkColor, isDark, bounds, unionBounds, connPath, lineEnds, strokeLocalPts, shapeOutline, artboard } from './model.js';
import { TEXTURES, fillTexture, BRUSH_FN, drawBrush, drawMold, moldUnder, moldClip } from './paint.js';

// ---------- imagens (cache por id do arquivo) ----------
const imgs = new Map();
let onReady = () => {};
export const setImageReadyHandler = (fn) => { onReady = fn; };
export function imageFor(doc, id) {
  let e = imgs.get(id);
  if (!e) {
    const url = doc.assets[id];
    if (!url) return null;
    const img = new Image();
    e = { img, ok: false, p: null };
    e.p = new Promise((res) => {
      img.onload = () => { e.ok = true; res(); onReady(); };
      img.onerror = () => res();
    });
    img.src = url;
    imgs.set(id, e);
  }
  return e.ok ? e.img : null;
}
export async function ensureImages(doc, frames) {
  const ps = [];
  for (const f of frames) for (const it of f.items) if (it.t === 'image') { imageFor(doc, it.asset); const e = imgs.get(it.asset); if (e) ps.push(e.p); }
  await Promise.all(ps);
}

// ---------- texto ----------
export const FONT = (fs, bold) => `${bold ? '600 ' : ''}${fs}px "Segoe UI Variable Text", "Segoe UI", Ubuntu, Cantarell, "Noto Sans", system-ui, sans-serif`;
let mctx = null;
const lcache = new Map();
export function layoutText(text, maxW, fs, bold) {
  const key = `${fs}|${bold ? 1 : 0}|${Math.round(maxW)}|${text}`;
  if (lcache.has(key)) return lcache.get(key);
  mctx = mctx || document.createElement('canvas').getContext('2d');
  mctx.font = FONT(fs, bold);
  const out = [];
  for (const para of String(text).split('\n')) {
    if (!para) { out.push(''); continue; }
    let line = '';
    for (const word of para.split(' ')) {
      const cand = line ? `${line} ${word}` : word;
      if (mctx.measureText(cand).width <= maxW) { line = cand; continue; }
      if (line) out.push(line);
      line = word;
      // palavra maior que a largura: quebra por caractere
      while (mctx.measureText(line).width > maxW && line.length > 1) {
        let n = line.length - 1;
        while (n > 1 && mctx.measureText(line.slice(0, n)).width > maxW) n--;
        out.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    out.push(line);
  }
  if (lcache.size > 400) lcache.clear();
  lcache.set(key, out);
  return out;
}
export const LH = 1.3;
export const PAD = { note: 14, text: 6 };
export const textBoxHeight = (it) => Math.max(it.fs * LH + 2 * PAD.text, layoutText(it.text || '', it.w - 2 * PAD.text, it.fs, it.bold).length * it.fs * LH + 2 * PAD.text);

// ---------- fundo ----------
export function drawBackground(ctx, bg, view, W, H) {
  const dark = isDark(bg);
  ctx.fillStyle = dark ? '#1f2c29' : '#ffffff';
  ctx.fillRect(0, 0, W, H);
  if (bg === 'white' || bg === 'dark') return;
  if (TEXTURES.has(bg)) { fillTexture(ctx, bg, view, 0, 0, W, H); return; }
  const z = view.z;
  let S = bg === 'lines' ? 40 : 32;
  while (S * z < 13) S *= 2;
  const s = S * z;
  const wx0 = Math.floor(view.x / S) * S, wy0 = Math.floor(view.y / S) * S;
  ctx.save();
  if (bg === 'dots') {
    ctx.fillStyle = dark ? '#5d6e68' : '#bdbdbd';
    const r = Math.max(1, Math.min(2.2, 1.3 * z));
    for (let wy = wy0; (wy - view.y) * z <= H + s; wy += S) for (let wx = wx0; (wx - view.x) * z <= W + s; wx += S) ctx.fillRect((wx - view.x) * z - r, (wy - view.y) * z - r, r * 2, r * 2);
  } else if (bg === 'grid') {
    for (let wx = wx0; (wx - view.x) * z <= W + s; wx += S) {
      const major = Math.round(wx / S) % 5 === 0;
      ctx.fillStyle = major ? (dark ? '#3d4c47' : '#d6d6d6') : (dark ? '#2f3d39' : '#e9e9e9');
      ctx.fillRect(Math.round((wx - view.x) * z), 0, 1, H);
    }
    for (let wy = wy0; (wy - view.y) * z <= H + s; wy += S) {
      const major = Math.round(wy / S) % 5 === 0;
      ctx.fillStyle = major ? (dark ? '#3d4c47' : '#d6d6d6') : (dark ? '#2f3d39' : '#e9e9e9');
      ctx.fillRect(0, Math.round((wy - view.y) * z), W, 1);
    }
  } else if (bg === 'lines') {
    ctx.fillStyle = '#cfdff0';
    for (let wy = wy0; (wy - view.y) * z <= H + s; wy += S) ctx.fillRect(0, Math.round((wy - view.y) * z), W, 1);
    // margem vermelha em x = -240
    const mx = Math.round((-240 - view.x) * z);
    if (mx > -2 && mx < W) { ctx.fillStyle = '#f0b9b9'; ctx.fillRect(mx, 0, 1.5, H); }
  }
  ctx.restore();
}

// ---------- itens ----------
function strokePath(ctx, pts, it) {
  const n = pts.length;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (n === 1) { ctx.beginPath(); ctx.arc(pts[0][0], pts[0][1], it.sw / 2, 0, Math.PI * 2); ctx.fill(); return; }
  const variable = it.kind === 'pen' && pts.some((p) => p[2] != null && Math.abs(p[2] - 0.5) > 0.03);
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if (!variable) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    if (n === 2) ctx.lineTo(pts[1][0], pts[1][1]);
    else {
      for (let i = 1; i < n - 1; i++) { const m = mid(pts[i], pts[i + 1]); ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]); }
      ctx.lineTo(pts[n - 1][0], pts[n - 1][1]);
    }
    ctx.stroke();
    return;
  }
  // largura variável pela pressão: um pequeno trecho por vez
  for (let i = 1; i < n; i++) {
    const p0 = i === 1 ? pts[0] : mid(pts[i - 1], pts[i]);
    const p1 = i === n - 1 ? pts[n - 1] : mid(pts[i], pts[i + 1]);
    const pr = ((pts[i - 1][2] ?? 0.5) + (pts[i][2] ?? 0.5)) / 2;
    ctx.lineWidth = it.sw * (0.35 + 1.3 * pr);
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], p1[0], p1[1]);
    ctx.stroke();
  }
}
function arrowHead(ctx, tip, from, sw) {
  const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const L = 10 + sw * 2.6;
  ctx.beginPath();
  ctx.moveTo(tip[0], tip[1]);
  ctx.lineTo(tip[0] - L * Math.cos(a - 0.5), tip[1] - L * Math.sin(a - 0.5));
  ctx.lineTo(tip[0] - L * Math.cos(a + 0.5), tip[1] - L * Math.sin(a + 0.5));
  ctx.closePath();
  ctx.fill();
}
const rrect = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); };

export function drawText(ctx, it, color, editing) {
  const pad = PAD[it.t];
  if (editing) return;
  const lines = layoutText(it.text || '', it.w - 2 * pad, it.fs, it.bold);
  ctx.font = FONT(it.fs, it.bold);
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  ctx.textAlign = it.align === 'center' ? 'center' : it.align === 'right' ? 'right' : 'left';
  const x = it.align === 'center' ? it.w / 2 : it.align === 'right' ? it.w - pad : pad;
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, it.w, it.h); ctx.clip();
  lines.forEach((l, i) => ctx.fillText(l, x, pad + i * it.fs * LH + (it.fs * LH - it.fs) / 2 - 1));
  ctx.restore();
}

export function drawItem(ctx, it, env) {
  const { frame, doc, dark } = env;
  if (it.t === 'conn') {
    const P = connPath(frame, it);
    const col = inkColor(it.color, dark);
    ctx.save();
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = it.sw; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(P.a[0], P.a[1]);
    let bx = P.b[0], by = P.b[1];
    if (it.arrow) { // encurta a linha para a ponta da seta não ficar "grossa"
      const L = 6 + it.sw * 1.6, dx = P.b[0] - P.c2[0], dy = P.b[1] - P.c2[1], d = Math.hypot(dx, dy) || 1;
      bx -= (dx / d) * L; by -= (dy / d) * L;
    }
    ctx.bezierCurveTo(P.c1[0], P.c1[1], P.c2[0], P.c2[1], bx, by);
    ctx.stroke();
    if (it.arrow) arrowHead(ctx, P.b, P.c2[0] === P.b[0] && P.c2[1] === P.b[1] ? P.a : P.c2, it.sw);
    ctx.restore();
    return;
  }
  ctx.save();
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  ctx.translate(cx, cy);
  if (it.r) ctx.rotate(it.r);
  ctx.translate(-it.w / 2, -it.h / 2);
  const mk = it.mold && it.mold !== 'none' && it.t !== 'stroke' ? it.mold : null;
  const MR = { x: 0, y: 0, w: it.w, h: it.h };
  if (mk) { moldUnder(ctx, mk, MR); if (mk === 'round') { ctx.save(); moldClip(ctx, mk, MR); } }
  if (it.t === 'stroke') {
    const col = inkColor(it.color, dark);
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = it.sw;
    if (BRUSH_FN[it.kind]) drawBrush(ctx, strokeLocalPts(it), it, col);
    else {
      if (it.kind === 'hl') { ctx.globalAlpha = 0.38; ctx.globalCompositeOperation = dark ? 'lighter' : 'multiply'; } else if (it.alpha != null && it.alpha < 1) ctx.globalAlpha = it.alpha;
      strokePath(ctx, strokeLocalPts(it), it);
    }
  } else if (it.t === 'shape') {
    const col = inkColor(it.color, dark);
    ctx.strokeStyle = col; ctx.lineWidth = it.sw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (it.shape === 'line' || it.shape === 'arrow') {
      const [a, b] = lineEnds(it);
      let ex = b[0], ey = b[1];
      if (it.shape === 'arrow') { const L = 6 + it.sw * 1.6, dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1; ex -= (dx / d) * L; ey -= (dy / d) * L; }
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(ex, ey); ctx.stroke();
      if (it.shape === 'arrow') { ctx.fillStyle = col; arrowHead(ctx, b, a, it.sw); }
    } else {
      const poly = shapeOutline(it);
      ctx.beginPath();
      if (it.shape === 'ellipse') ctx.ellipse(it.w / 2, it.h / 2, Math.max(0.5, it.w / 2), Math.max(0.5, it.h / 2), 0, 0, Math.PI * 2);
      else if (it.shape === 'rect') { rrect(ctx, 0, 0, it.w, it.h, Math.min(10, it.w / 6, it.h / 6)); } else { poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
      if (it.fill && it.fill !== 'none') { ctx.fillStyle = inkColor(it.fill, dark); ctx.fill(); }
      ctx.stroke();
    }
  } else if (it.t === 'note') {
    ctx.shadowColor = 'rgba(0,0,0,.22)'; ctx.shadowBlur = env.flat ? 0 : 12; ctx.shadowOffsetY = env.flat ? 0 : 4;
    ctx.fillStyle = it.color;
    rrect(ctx, 0, 0, it.w, it.h, 5); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(0,0,0,.10)'; ctx.lineWidth = 1; ctx.stroke();
    // dobra no canto
    ctx.fillStyle = 'rgba(0,0,0,.07)';
    ctx.beginPath(); ctx.moveTo(it.w, it.h - 22); ctx.lineTo(it.w - 22, it.h); ctx.lineTo(it.w, it.h); ctx.closePath(); ctx.fill();
    drawText(ctx, it, '#2a2a2a', env.editingId === it.id);
  } else if (it.t === 'text') {
    drawText(ctx, it, inkColor(it.color, dark), env.editingId === it.id);
  } else if (it.t === 'image') {
    const img = imageFor(doc, it.asset);
    if (img) ctx.drawImage(img, 0, 0, it.w, it.h);
    else { ctx.fillStyle = dark ? '#33423e' : '#ececec'; ctx.fillRect(0, 0, it.w, it.h); }
  }
  if (mk) { if (mk === 'round') ctx.restore(); drawMold(ctx, mk, MR, { inside: false }); }
  ctx.restore();
}

// desenha o quadro inteiro. view = { x, y, z }; W, H em pixels CSS do canvas (o chamador já aplicou o dpr)
// o.clip = true: só a área de arte (exportação, miniatura, apresentação); senão mostra a área de arte sobre a mesa de trabalho
export function drawFrame(ctx, frame, doc, view, W, H, o = {}) {
  const ab = artboard(frame);
  const dark = isDark(frame.bg);
  const env = { frame, doc, dark, editingId: o.editingId, flat: o.flat };
  const vx0 = view.x - 40, vy0 = view.y - 40, vx1 = view.x + W / view.z + 40, vy1 = view.y + H / view.z + 40;
  const world = () => { ctx.scale(view.z, view.z); ctx.translate(-view.x, -view.y); };
  const unworld = () => { ctx.translate(view.x, view.y); ctx.scale(1 / view.z, 1 / view.z); };
  const items = (skip) => {
    for (const it of frame.items) {
      if (o.hide && o.hide.has(it.id)) continue;
      if (it.t !== 'conn') {
        const b = bounds(it, frame);
        if (b.x1 < vx0 || b.x0 > vx1 || b.y1 < vy0 || b.y0 > vy1) continue;
        if (skip && b.x0 >= ab.x && b.y0 >= ab.y && b.x1 <= ab.x + ab.w && b.y1 <= ab.y + ab.h) continue;
      }
      drawItem(ctx, it, env);
    }
    if (!skip) { if (o.live) for (const it of o.live) drawItem(ctx, it, env); if (o.ink) for (const it of o.ink) drawItem(ctx, it, env); }
  };
  if (!ab) {
    drawBackground(ctx, frame.bg, view, W, H);
    ctx.save(); world(); items(false); ctx.restore();
    return;
  }
  const round = frame.mold === 'round';
  const abPath = () => { ctx.beginPath(); if (round && ctx.roundRect) ctx.roundRect(ab.x, ab.y, ab.w, ab.h, Math.min(ab.w, ab.h) * 0.08); else ctx.rect(ab.x, ab.y, ab.w, ab.h); };
  if (!o.clip) {
    // mesa de trabalho + sombra da área de arte
    ctx.fillStyle = dark ? '#141c1a' : '#dedad0'; ctx.fillRect(0, 0, W, H);
    ctx.save(); world(); abPath();
    ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 18 * view.z; ctx.shadowOffsetY = 4 * view.z;
    ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
  }
  // conteúdo dentro da área de arte
  ctx.save(); world(); abPath(); ctx.clip(); unworld();
  drawBackground(ctx, frame.bg, view, W, H);
  world(); items(false);
  if (frame.mold && frame.mold !== 'none' && frame.mold !== 'round') drawMold(ctx, frame.mold, ab, { inside: true });
  ctx.restore();
  if (round) { ctx.save(); world(); drawMold(ctx, 'round', ab, { inside: true }); ctx.restore(); }
  if (!o.clip) {
    // o que passa da área de arte aparece esmaecido
    ctx.save(); world();
    ctx.beginPath(); ctx.rect(view.x - 10, view.y - 10, W / view.z + 20, H / view.z + 20); ctx.rect(ab.x, ab.y, ab.w, ab.h); ctx.clip('evenodd');
    ctx.globalAlpha = 0.4; items(true);
    ctx.restore();
    ctx.save(); world(); ctx.strokeStyle = 'rgba(70,64,50,.55)'; ctx.lineWidth = 1 / view.z; ctx.strokeRect(ab.x, ab.y, ab.w, ab.h); ctx.restore();
  }
}

// ---------- vistas ----------
export function fitView(frame, W, H, pad = 50, maxZ = 1.6) {
  const ab = artboard(frame);
  if (ab) {
    const z = Math.max(0.03, Math.min(maxZ, (W - pad * 2) / ab.w, (H - pad * 2) / ab.h));
    return { x: ab.x + ab.w / 2 - W / 2 / z, y: ab.y + ab.h / 2 - H / 2 / z, z };
  }
  const b = frame.items.length ? unionBounds(frame.items, frame) : null;
  if (!b) { const z = Math.min(W / 1400, H / 800, 1); return { x: -W / 2 / z, y: -H / 2 / z, z }; }
  const bw = Math.max(1, b.x1 - b.x0), bh = Math.max(1, b.y1 - b.y0);
  const z = Math.max(0.03, Math.min(maxZ, (W - pad * 2) / bw, (H - pad * 2) / bh));
  return { x: b.x0 + bw / 2 - W / 2 / z, y: b.y0 + bh / 2 - H / 2 / z, z };
}

// imagem PNG do quadro (conteúdo + margem). Retorna { data, w, h }.
export async function renderFramePng(doc, frame, { scale = 2, margin = 48, maxSide = 7000 } = {}) {
  await ensureImages(doc, [frame]);
  const ab = artboard(frame);
  const b = ab ? { x0: 0, y0: 0, x1: ab.w, y1: ab.h } : frame.items.length ? unionBounds(frame.items, frame) : { x0: -640, y0: -360, x1: 640, y1: 360 };
  if (ab) { margin = 0; scale = 1; } // com formato definido o arquivo sai exatamente no tamanho da tela
  const x0 = b.x0 - margin, y0 = b.y0 - margin;
  let bw = ab ? ab.w : Math.max(320, b.x1 - b.x0 + margin * 2), bh = ab ? ab.h : Math.max(200, b.y1 - b.y0 + margin * 2);
  const s = Math.min(scale, maxSide / Math.max(bw, bh));
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(bw * s); cv.height = Math.ceil(bh * s);
  const ctx = cv.getContext('2d');
  ctx.scale(s, s);
  drawFrame(ctx, frame, doc, { x: x0, y: y0, z: 1 }, bw, bh, { clip: !!ab });
  return { data: cv.toDataURL('image/png'), w: cv.width, h: cv.height, lw: bw, lh: bh };
}

// ---------- laser (trilhas temporárias que se apagam sozinhas) ----------
export const LASER_MS = 1400;
export function pruneTrails(trails, now) {
  for (const t of trails) t.pts = t.pts.filter((p) => now - p.t < LASER_MS);
  for (let i = trails.length - 1; i >= 0; i--) if (!trails[i].pts.length) trails.splice(i, 1);
}
// toScreen: (x, y) => [sx, sy]
export function drawLaser(ctx, trails, view, now, toScreen = (x, y) => [(x - view.x) * view.z, (y - view.y) * view.z]) {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const t of trails) {
    const p = t.pts;
    for (let i = 1; i < p.length; i++) {
      const a = 1 - (now - p[i].t) / LASER_MS;
      if (a <= 0) continue;
      const [x0, y0] = toScreen(p[i - 1].x, p[i - 1].y), [x1, y1] = toScreen(p[i].x, p[i].y);
      ctx.strokeStyle = `rgba(255,50,50,${(a * 0.9).toFixed(3)})`;
      ctx.shadowColor = `rgba(255,60,60,${(a * 0.8).toFixed(3)})`; ctx.shadowBlur = 10;
      ctx.lineWidth = 3 + 3 * a;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    }
    const last = p[p.length - 1];
    if (last && now - last.t < 500) {
      const [x, y] = toScreen(last.x, last.y);
      ctx.shadowColor = 'rgba(255,60,60,.9)'; ctx.shadowBlur = 16;
      ctx.fillStyle = '#ff2a2a'; ctx.beginPath(); ctx.arc(x, y, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.beginPath(); ctx.arc(x - 1.5, y - 1.5, 2, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
