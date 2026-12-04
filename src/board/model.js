// Modelo do Quadro branco: documento, quadros ("frames"), itens, geometria e histórico.
//
// Documento: { name, assets: { id: dataURL }, frames: [{ id, bg, items: [...] }] }
// Todo item tem { id, t, x, y, w, h, r } (caixa em coordenadas do mundo, r = giro em radianos em torno do centro)
// e, opcionalmente, g (id do grupo) e lock (travado). Tipos (t):
//   stroke  traço: pts [[u,v,pressão]] normalizados na caixa (0..1), color, sw, kind 'pen' | 'marker' | 'hl' | 'gouache' | 'oil' | 'pencil', alpha (opacidade 0..1), seed
//   Quadro (frame): bg (fundo/textura), fmt { id, w, h } (formato da tela; ausente = livre), mold (moldura da tela). Item: mold (moldura do item). Imagem com paint = preenchimento de tinta.
//   shape   forma: shape 'rect' | 'ellipse' | 'tri' | 'diamond' | 'line' | 'arrow', color, fill, sw, fx, fy (espelhamento das linhas)
//   note    nota adesiva: text, color (cor do papel), fs
//   text    caixa de texto: text, color, fs, bold, align (altura se ajusta ao texto)
//   image   imagem: asset (id em doc.assets), nome
//   conn    conector: a, b = { id, side } (preso a um item) ou { x, y } (livre), color, sw, arrow, style
export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

export const COLORS = ['auto', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa', '#6d6d6d', '#ffffff'];
export const NOTE_COLORS = ['#fff2a8', '#ffc9d6', '#c8f0c0', '#bfe3ff', '#ffd8a8', '#e2cff7', '#ffffff'];
export const FILLS = ['none', '#fff2a8', '#ffc9d6', '#c8f0c0', '#bfe3ff', '#ffd8a8', '#e2cff7', '#ffffff', '#2b2b2b'];
export const BGS = [
  { id: 'white', nome: 'Branco' },
  { id: 'paper', nome: 'Papel liso' },
  { id: 'watercolor', nome: 'Papel aquarela' },
  { id: 'canvas', nome: 'Tela (canvas)' },
  { id: 'kraft', nome: 'Kraft' },
  { id: 'dots', nome: 'Pontilhado' },
  { id: 'grid', nome: 'Quadriculado' },
  { id: 'lines', nome: 'Pautado' },
  { id: 'dark', nome: 'Quadro-negro' },
];
// formatos da tela (área de arte com tamanho fixo, em pixels). 'free' = tela infinita
export const FORMATS = [
  { id: 'free', nome: 'Livre (infinita)' },
  { id: 'stories', nome: 'Stories 9:16', w: 1080, h: 1920 },
  { id: 'feed45', nome: 'Feed 4:5', w: 1080, h: 1350 },
  { id: 'feed11', nome: 'Feed quadrado 1:1', w: 1080, h: 1080 },
  { id: 'yt', nome: 'Capa YouTube', w: 1280, h: 720 },
  { id: 'fb', nome: 'Capa Facebook', w: 820, h: 312 },
  { id: 'in', nome: 'Capa LinkedIn', w: 1584, h: 396 },
  { id: 'a4p', nome: 'A4 retrato', w: 794, h: 1123 },
  { id: 'a4l', nome: 'A4 paisagem', w: 1123, h: 794 },
  { id: 'custom', nome: 'Personalizado...' },
];
export const MOLDS = [
  { id: 'none', nome: 'Sem moldura' },
  { id: 'simple', nome: 'Simples' },
  { id: 'wood', nome: 'Madeira' },
  { id: 'gold', nome: 'Dourada' },
  { id: 'polaroid', nome: 'Polaroid' },
  { id: 'shadow', nome: 'Sombra' },
  { id: 'round', nome: 'Arredondada' },
];
// pincéis com paleta: Guache, Óleo e Lápis, além de caneta e marcador
export const BRUSHES = [
  { id: 'pen', nome: 'Normal', tecla: 'P' },
  { id: 'gouache', nome: 'Guache', tecla: 'G' },
  { id: 'oil', nome: 'Óleo', tecla: 'O' },
  { id: 'pencil', nome: 'Lápis', tecla: 'K' },
  { id: 'marker', nome: 'Marcador', tecla: 'M' },
];
export const PAINT_TOOLS = ['pen', 'marker', 'gouache', 'oil', 'pencil'];
export const PALETTE = ['#1f1f1f', '#6d6d6d', '#ffffff', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#00897b', '#1e88e5', '#3949ab', '#8e24aa', '#d81b60', '#8d6e63', '#f4a6b7', '#a5d6a7', '#90caf9'];
// retângulo da área de arte do quadro (ou null na tela livre)
export const artboard = (frame) => (frame && frame.fmt && frame.fmt.w > 0 ? { x: 0, y: 0, w: frame.fmt.w, h: frame.fmt.h } : null);
export const SHAPES = [
  { id: 'rect', nome: 'Retângulo', icon: 'rectShape' },
  { id: 'ellipse', nome: 'Elipse', icon: 'ellipseShape' },
  { id: 'tri', nome: 'Triângulo', icon: 'bdTriangle' },
  { id: 'diamond', nome: 'Losango', icon: 'bdDiamond' },
  { id: 'line', nome: 'Linha', icon: 'lineShape' },
  { id: 'arrow', nome: 'Seta', icon: 'arrowShape' },
];
export const PEN_SIZES = { pen: [2, 4, 7, 12], marker: [8, 14, 22, 32], hl: [16, 24, 36, 52], gouache: [6, 12, 22, 40], oil: [10, 18, 30, 48], pencil: [1, 2, 4, 8] };

export const isDark = (bg) => bg === 'dark';
export const inkColor = (c, dark) => (c === 'auto' ? (dark ? '#f4f4f0' : '#1f1f1f') : c);

export const newFrame = (bg = 'white', fmt, mold) => { const f = { id: uid(), bg, items: [] }; if (fmt) f.fmt = { ...fmt }; if (mold) f.mold = mold; return f; };
export const newDoc = () => ({ name: 'Quadro sem título', assets: {}, frames: [newFrame()] });

// ---------- geometria ----------
export const center = (it) => [it.x + it.w / 2, it.y + it.h / 2];
export function rot(px, py, cx, cy, a) {
  const c = Math.cos(a), s = Math.sin(a), dx = px - cx, dy = py - cy;
  return [cx + dx * c - dy * s, cy + dx * s + dy * c];
}
// ponto do mundo -> coordenadas locais do item (origem no canto superior esquerdo, sem giro)
export function toLocal(it, wx, wy) {
  const [cx, cy] = center(it);
  const [lx, ly] = rot(wx, wy, cx, cy, -(it.r || 0));
  return [lx - it.x, ly - it.y];
}
export const toWorld = (it, lx, ly) => { const [cx, cy] = center(it); return rot(it.x + lx, it.y + ly, cx, cy, it.r || 0); };
export function corners(it) {
  return [[0, 0], [it.w, 0], [it.w, it.h], [0, it.h]].map(([x, y]) => toWorld(it, x, y));
}
const segDist = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};
export const polyDist = (px, py, pts) => {
  let d = Infinity;
  if (pts.length === 1) return Math.hypot(px - pts[0][0], py - pts[0][1]);
  for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(px, py, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  return d;
};
export const strokeLocalPts = (it) => it.pts.map(([u, v, p]) => [u * it.w, v * it.h, p]);

// pontos de ancoragem de um item (meio de cada lado): 0 cima, 1 direita, 2 baixo, 3 esquerda
export function anchors(it) {
  return [[it.w / 2, 0], [it.w, it.h / 2], [it.w / 2, it.h], [0, it.h / 2]].map(([x, y]) => toWorld(it, x, y));
}
const outDir = [[0, -1], [1, 0], [0, 1], [-1, 0]];
// extremidades de um conector: { p: [x, y], d: [dx, dy] direção de saída }
export function connEnds(frame, c) {
  const end = (e, other) => {
    const target = e.id && frame.items.find((i) => i.id === e.id);
    if (target) {
      const ps = anchors(target);
      let side = e.side;
      if (side == null || side < 0) {
        // escolhe o lado mais próximo da outra ponta
        const o = other.id && frame.items.find((i) => i.id === other.id);
        const ref = o ? center(o) : [other.x ?? 0, other.y ?? 0];
        let best = 1e18;
        ps.forEach((p, i) => { const d = Math.hypot(p[0] - ref[0], p[1] - ref[1]); if (d < best) { best = d; side = i; } });
      }
      const dv = outDir[side];
      const a = target.r || 0;
      return { p: ps[side], d: [dv[0] * Math.cos(a) - dv[1] * Math.sin(a), dv[0] * Math.sin(a) + dv[1] * Math.cos(a)] };
    }
    return { p: [e.x ?? 0, e.y ?? 0], d: [0, 0] };
  };
  return [end(c.a, c.b), end(c.b, c.a)];
}
export function connPath(frame, c) {
  const [A, B] = connEnds(frame, c);
  const dist = Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1]);
  const k = Math.max(30, dist * 0.4);
  const c1 = [A.p[0] + A.d[0] * k, A.p[1] + A.d[1] * k];
  const c2 = [B.p[0] + B.d[0] * k, B.p[1] + B.d[1] * k];
  return { a: A.p, c1, c2, b: B.p, da: A.d, db: B.d };
}
export const bez = (P, t) => {
  const u = 1 - t;
  return [0, 1].map((i) => u * u * u * P.a[i] + 3 * u * u * t * P.c1[i] + 3 * u * t * t * P.c2[i] + t * t * t * P.b[i]);
};
export const connPoly = (frame, c) => { const P = connPath(frame, c); return Array.from({ length: 25 }, (_, i) => bez(P, i / 24)); };

export function bounds(it, frame) {
  if (it.t === 'conn') {
    const poly = connPoly(frame, it);
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }
  const cs = corners(it);
  const pad = it.t === 'stroke' ? (it.kind === 'oil' || it.kind === 'gouache' ? it.sw * 0.7 : it.sw / 2) : it.mold && it.mold !== 'none' ? moldPad(it) : 0;
  return { x0: Math.min(...cs.map((p) => p[0])) - pad, y0: Math.min(...cs.map((p) => p[1])) - pad, x1: Math.max(...cs.map((p) => p[0])) + pad, y1: Math.max(...cs.map((p) => p[1])) + pad };
}
// espessura da moldura de um item (em unidades do mundo)
export const moldPad = (it) => Math.max(8, Math.min(30, Math.min(it.w, it.h) * 0.06));
export function unionBounds(list, frame) {
  let b = null;
  for (const it of list) {
    const o = bounds(it, frame);
    b = b ? { x0: Math.min(b.x0, o.x0), y0: Math.min(b.y0, o.y0), x1: Math.max(b.x1, o.x1), y1: Math.max(b.y1, o.y1) } : o;
  }
  return b;
}

// o ponto (wx, wy) acerta o item? tol = tolerância em unidades do mundo
export function hit(it, wx, wy, tol, frame) {
  if (it.t === 'conn') return polyDist(wx, wy, connPoly(frame, it)) <= Math.max(tol, it.sw / 2 + 2);
  const [lx, ly] = toLocal(it, wx, wy);
  if (it.t === 'stroke') return polyDist(lx, ly, strokeLocalPts(it)) <= it.sw / 2 + tol;
  if (it.t === 'shape') {
    const filled = it.fill && it.fill !== 'none';
    if (it.shape === 'line' || it.shape === 'arrow') {
      const [a, b] = lineEnds(it);
      return segDist(lx, ly, a[0], a[1], b[0], b[1]) <= it.sw / 2 + tol + 3;
    }
    const outline = shapeOutline(it);
    if (filled && pointInPoly(lx, ly, outline)) return true;
    return polyDist(lx, ly, [...outline, outline[0]]) <= it.sw / 2 + tol + 2;
  }
  return lx >= -tol && ly >= -tol && lx <= it.w + tol && ly <= it.h + tol;
}
export const lineEnds = (it) => [[it.fx ? it.w : 0, it.fy ? it.h : 0], [it.fx ? 0 : it.w, it.fy ? 0 : it.h]];
export function shapeOutline(it) {
  const { w, h } = it;
  if (it.shape === 'tri') return [[w / 2, 0], [w, h], [0, h]];
  if (it.shape === 'diamond') return [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]];
  if (it.shape === 'ellipse') return Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; return [w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)]; });
  return [[0, 0], [w, 0], [w, h], [0, h]];
}
export function pointInPoly(x, y, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

// ---------- criação de itens ----------
export function makeStroke(kind, color, sw, absPts, extra = {}) {
  // absPts: [[x, y, p]] em coordenadas do mundo -> caixa + pontos normalizados
  const xs = absPts.map((p) => p[0]), ys = absPts.map((p) => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - x), h = Math.max(1, Math.max(...ys) - y);
  return { id: uid(), t: 'stroke', kind, color, sw, ...extra, x, y, w, h, r: 0, pts: absPts.map(([px, py, p]) => [round((px - x) / w), round((py - y) / h), p == null ? 0.5 : Math.round(p * 100) / 100]) };
}
const round = (n) => Math.round(n * 10000) / 10000;
// reduz pontos quase colineares (Ramer–Douglas–Peucker), mantendo a pressão
export function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]);
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
export const makeShape = (shape, x, y, w, h, o = {}) => ({ id: uid(), t: 'shape', shape, x, y, w, h, r: 0, color: 'auto', fill: 'none', sw: 3, ...o });
export const makeNote = (x, y, color, text = '') => ({ id: uid(), t: 'note', x, y, w: 210, h: 210, r: 0, text, color, fs: 24 });
export const makeText = (x, y, w, o = {}) => ({ id: uid(), t: 'text', x, y, w, h: 40, r: 0, text: '', color: 'auto', fs: 28, bold: false, align: 'left', ...o });
export const makeImage = (x, y, w, h, asset, nome = '') => ({ id: uid(), t: 'image', x, y, w, h, r: 0, asset, nome });
export const makeConn = (a, b, o = {}) => ({ id: uid(), t: 'conn', x: 0, y: 0, w: 1, h: 1, r: 0, a, b, color: 'auto', sw: 3, arrow: true, ...o });

// ---------- documento / quadro ----------
export const clone = (o) => JSON.parse(JSON.stringify(o));
export function removeItems(frame, ids) {
  const set = new Set(ids);
  // conectores presos a itens removidos viram conectores livres, no último ponto
  for (const c of frame.items) {
    if (c.t !== 'conn' || set.has(c.id)) continue;
    const [A, B] = connEnds(frame, c);
    if (c.a.id && set.has(c.a.id)) c.a = { x: A.p[0], y: A.p[1] };
    if (c.b.id && set.has(c.b.id)) c.b = { x: B.p[0], y: B.p[1] };
  }
  frame.items = frame.items.filter((i) => !set.has(i.id));
}
// expande a seleção para o grupo inteiro
export function withGroups(frame, ids) {
  const gs = new Set(frame.items.filter((i) => ids.has(i.id) && i.g).map((i) => i.g));
  const out = new Set(ids);
  for (const i of frame.items) if (i.g && gs.has(i.g)) out.add(i.id);
  return out;
}

// ---------- histórico (instantâneos dos quadros) ----------
export function createHistory(limit = 120) {
  const h = { stack: [], i: -1, limit };
  h.reset = (snap) => { h.stack = [snap]; h.i = 0; };
  h.push = (snap) => {
    if (h.stack[h.i] === snap) return false;
    h.stack = h.stack.slice(0, h.i + 1);
    h.stack.push(snap);
    if (h.stack.length > limit) h.stack.shift();
    h.i = h.stack.length - 1;
    return true;
  };
  h.canUndo = () => h.i > 0;
  h.canRedo = () => h.i < h.stack.length - 1;
  h.undo = () => (h.canUndo() ? h.stack[--h.i] : null);
  h.redo = () => (h.canRedo() ? h.stack[++h.i] : null);
  return h;
}
