// Pintor em canvas dos objetos do modelo (miniaturas, impressão e redação segura).
// O contexto já deve estar com a transformação "pontos da página sem rotação -> pixels".
import { NOTE_SIZE } from './model.js';

export const fontCss = (f) => {
  if (!f || f === 'Helvetica') return 'Helvetica, Arial, sans-serif';
  if (f === 'Times') return '"Times New Roman", Times, serif';
  if (f === 'Courier') return '"Courier New", Courier, monospace';
  return `"${f}", Helvetica, Arial, sans-serif`;
};

const imgCache = new Map();
export function loadImg(url) {
  if (!imgCache.has(url)) {
    const im = new Image();
    imgCache.set(url, im.decode ? (async () => { im.src = url; await im.decode(); return im; })().catch(() => null) : Promise.resolve(null));
    if (imgCache.size > 80) imgCache.delete(imgCache.keys().next().value);
  }
  return imgCache.get(url);
}

// transformação da página sem rotação para a página girada (r) a s pixels por ponto
export function pageMatrix(r, w0, h0, s) {
  switch (r) {
    case 90: return [0, s, -s, 0, h0 * s, 0];
    case 180: return [-s, 0, 0, -s, w0 * s, h0 * s];
    case 270: return [0, -s, s, 0, 0, w0 * s];
    default: return [s, 0, 0, s, 0, 0];
  }
}

export function wrapLines(c, text, maxW) {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    if (!maxW) { out.push(para); continue; }
    let line = '';
    for (const word of para.split(/(?<=\s)/)) {
      const t = line + word;
      if (line && c.measureText(t.replace(/\s+$/, '')).width > maxW) { out.push(line.replace(/\s+$/, '')); line = word; } else line = t;
    }
    out.push(line.replace(/\s+$/, ''));
  }
  return out;
}

function path(c, pts, close) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  if (close) c.closePath();
}
function smooth(c, pts) {
  c.beginPath();
  if (pts.length < 3) { pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (pts.length === 1) c.lineTo(pts[0][0] + 0.01, pts[0][1]); return; }
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) c.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  c.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
}

export function arrowHead(x1, y1, x2, y2, w) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const L = Math.max(6, w * 4.5);
  return [[x2 - L * Math.cos(a - 0.45), y2 - L * Math.sin(a - 0.45)], [x2, y2], [x2 - L * Math.cos(a + 0.45), y2 - L * Math.sin(a + 0.45)]];
}

export async function paintObj(c, o) {
  c.save();
  c.globalAlpha = o.opacity ?? 1;
  switch (o.type) {
    case 'whiteout': c.fillStyle = o.color || '#ffffff'; c.fillRect(o.x, o.y, o.w, o.h); break;
    case 'redact': c.globalAlpha = 1; c.fillStyle = o.color || '#000000'; c.fillRect(o.x, o.y, o.w, o.h); break;
    case 'text': {
      if (o.cover) { c.fillStyle = o.cover.color || '#fff'; c.fillRect(o.cover.x, o.cover.y, o.cover.w, o.cover.h); }
      if (o.bg) { c.fillStyle = o.bg; c.fillRect(o.x, o.y, o.w, o.h); }
      const size = o.size || 12;
      c.font = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${size}px ${fontCss(o.font)}`;
      c.fillStyle = o.color || '#000';
      c.textBaseline = 'top';
      const lh = size * (o.lineHeight || 1.2);
      const lines = wrapLines(c, o.text, o.w);
      lines.forEach((ln, i) => {
        const tw = c.measureText(ln).width;
        const x = o.align === 'center' ? o.x + (o.w - tw) / 2 : o.align === 'right' ? o.x + o.w - tw : o.x;
        const y = o.y + i * lh + (lh - size) / 2;
        c.fillText(ln, x, y);
        if (o.underline && ln) { c.fillRect(x, y + size * 1.02, tw, Math.max(0.5, size / 16)); }
      });
      break;
    }
    case 'image': case 'signature': {
      const im = await loadImg(o.data);
      if (!im) break;
      c.translate(o.x + o.w / 2, o.y + o.h / 2);
      if (o.rotation) c.rotate((o.rotation * Math.PI) / 180);
      c.drawImage(im, -o.w / 2, -o.h / 2, o.w, o.h);
      break;
    }
    case 'stamp': {
      const col = o.color || '#A4133C';
      c.strokeStyle = col; c.fillStyle = col; c.lineWidth = Math.max(1.5, o.h * 0.05);
      const r = Math.min(8, o.h * 0.18);
      c.beginPath(); c.roundRect(o.x, o.y, o.w, o.h, r); c.stroke();
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const fs = Math.min(o.h * (o.sub ? 0.42 : 0.5), o.w / Math.max(4, (o.label || '').length) * 1.5);
      c.font = `bold ${fs}px Helvetica, Arial, sans-serif`;
      c.fillText(o.label || '', o.x + o.w / 2, o.y + o.h * (o.sub ? 0.38 : 0.5));
      if (o.sub) { c.font = `${fs * 0.42}px Helvetica, Arial, sans-serif`; c.fillText(o.sub, o.x + o.w / 2, o.y + o.h * 0.76); }
      break;
    }
    case 'check': {
      c.strokeStyle = o.color || '#000'; c.lineWidth = Math.max(1, Math.min(o.w, o.h) * 0.12); c.lineCap = 'round'; c.lineJoin = 'round';
      const { x, y, w, h } = o;
      if (o.glyph === 'x') { path(c, [[x + w * 0.15, y + h * 0.15], [x + w * 0.85, y + h * 0.85]]); c.stroke(); path(c, [[x + w * 0.85, y + h * 0.15], [x + w * 0.15, y + h * 0.85]]); c.stroke(); }
      else if (o.glyph === 'dot') { c.fillStyle = o.color || '#000'; c.beginPath(); c.ellipse(x + w / 2, y + h / 2, w * 0.3, h * 0.3, 0, 0, 7); c.fill(); }
      else if (o.glyph === 'line') { path(c, [[x + w * 0.1, y + h / 2], [x + w * 0.9, y + h / 2]]); c.stroke(); }
      else { path(c, [[x + w * 0.12, y + h * 0.55], [x + w * 0.4, y + h * 0.82], [x + w * 0.88, y + h * 0.18]]); c.stroke(); }
      break;
    }
    case 'rect': case 'ellipse': {
      c.lineWidth = o.width ?? 1.5; c.strokeStyle = o.stroke || '#A4133C';
      if (o.type === 'rect') { if (o.fill) { c.fillStyle = o.fill; c.fillRect(o.x, o.y, o.w, o.h); } if (c.lineWidth) c.strokeRect(o.x, o.y, o.w, o.h); } else {
        c.beginPath(); c.ellipse(o.x + o.w / 2, o.y + o.h / 2, Math.abs(o.w / 2), Math.abs(o.h / 2), 0, 0, Math.PI * 2);
        if (o.fill) { c.fillStyle = o.fill; c.fill(); } if (c.lineWidth) c.stroke();
      }
      break;
    }
    case 'line': case 'arrow': {
      c.lineWidth = o.width ?? 1.5; c.strokeStyle = o.stroke || '#A4133C'; c.lineCap = 'round'; c.lineJoin = 'round';
      path(c, [[o.x1, o.y1], [o.x2, o.y2]]); c.stroke();
      if (o.type === 'arrow') { path(c, arrowHead(o.x1, o.y1, o.x2, o.y2, c.lineWidth)); c.stroke(); }
      break;
    }
    case 'ink': {
      c.lineWidth = o.width ?? 2; c.strokeStyle = o.stroke || '#A4133C'; c.lineCap = 'round'; c.lineJoin = 'round';
      for (const s of o.strokes || []) { smooth(c, s); c.stroke(); }
      break;
    }
    case 'highlight': {
      c.globalCompositeOperation = 'multiply'; c.fillStyle = o.color || '#FFEB3B'; c.globalAlpha = o.opacity ?? 0.5;
      for (const r of o.rects) c.fillRect(r.x, r.y, r.w, r.h);
      break;
    }
    case 'underline': case 'strike': case 'squiggly': {
      c.strokeStyle = o.color || '#A4133C'; c.lineWidth = 1; c.lineCap = 'round';
      for (const r of o.rects) {
        if (o.type === 'squiggly') {
          const y = r.y + r.h - 1; c.beginPath(); c.moveTo(r.x, y);
          for (let x = r.x, k = 0; x < r.x + r.w; x += 1.5, k++) c.lineTo(x + 1.5, y + (k % 2 ? 1.2 : -0.2));
          c.stroke();
        } else { const y = o.type === 'underline' ? r.y + r.h - 0.5 : r.y + r.h * 0.55; path(c, [[r.x, y], [r.x + r.w, y]]); c.stroke(); }
      }
      break;
    }
    case 'note': {
      c.fillStyle = o.color || '#FFD54F'; c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 0.8;
      c.beginPath(); c.roundRect(o.x, o.y, NOTE_SIZE, NOTE_SIZE * 0.85, 2); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(o.x + 4, o.y + NOTE_SIZE * 0.85); c.lineTo(o.x + 4, o.y + NOTE_SIZE); c.lineTo(o.x + 9, o.y + NOTE_SIZE * 0.85); c.fill();
      c.strokeStyle = 'rgba(0,0,0,.5)'; path(c, [[o.x + 4, o.y + 5], [o.x + 14, o.y + 5]]); c.stroke(); path(c, [[o.x + 4, o.y + 8.5], [o.x + 12, o.y + 8.5]]); c.stroke();
      break;
    }
    case 'comment': {
      if (o.bg) { c.fillStyle = o.bg; c.fillRect(o.x, o.y, o.w, o.h); }
      if (o.border) { c.strokeStyle = o.border; c.lineWidth = 1; c.strokeRect(o.x, o.y, o.w, o.h); }
      const size = o.size || 11;
      c.font = `${size}px Helvetica, Arial, sans-serif`; c.fillStyle = o.color || '#000'; c.textBaseline = 'top';
      wrapLines(c, o.text, o.w - 6).forEach((ln, i) => c.fillText(ln, o.x + 3, o.y + 3 + i * size * 1.2));
      break;
    }
    default: break;
  }
  c.restore();
}

export async function paintObjs(c, objs) {
  for (const o of objs) await paintObj(c, o);
}
