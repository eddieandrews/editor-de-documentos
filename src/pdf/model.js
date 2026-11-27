// Geometria e metadados dos objetos do modelo (ver pdfedit/MODELO.md). Tudo em pontos, origem no canto
// superior esquerdo do CropBox da página sem rotação.
import { uid } from './util.js';

export const NOTE_SIZE = 18;
export const MARKUPS = ['highlight', 'underline', 'strike', 'squiggly'];
export const BOXED = ['text', 'image', 'signature', 'whiteout', 'redact', 'stamp', 'check', 'rect', 'ellipse', 'comment', 'link'];
export const RESIZABLE = [...BOXED, 'line', 'arrow', 'ink'];
// tipos que viram anotações (aparecem no painel de comentários)
export const ANNOT_TYPES = ['note', 'comment', 'highlight', 'underline', 'strike', 'squiggly', 'ink', 'rect', 'ellipse', 'line', 'arrow', 'stamp'];
export const TYPE_LABEL = {
  note: 'Nota', comment: 'Caixa de comentário', highlight: 'Realce', underline: 'Sublinhado', strike: 'Tachado', squiggly: 'Ondulado',
  ink: 'Desenho', rect: 'Retângulo', ellipse: 'Elipse', line: 'Linha', arrow: 'Seta', stamp: 'Carimbo', text: 'Texto', image: 'Imagem',
  signature: 'Assinatura', whiteout: 'Tarja branca', redact: 'Redação', check: 'Marca', link: 'Link',
};
export const TYPE_ICON = {
  note: 'noteTool', comment: 'textBox', highlight: 'highlighter', underline: 'underlineT', strike: 'strikeT', squiggly: 'squigglyT', ink: 'pen',
  rect: 'rectShape', ellipse: 'ellipseShape', line: 'lineShape', arrow: 'arrowShape', stamp: 'stampT', text: 'textCursor', image: 'image',
  signature: 'signT', whiteout: 'whiteout', redact: 'redact', check: 'check', link: 'link',
};

export const isMarkup = (o) => MARKUPS.includes(o.type);
export const isAnnot = (o) => ANNOT_TYPES.includes(o.type);

export function newObj(type, props = {}) {
  return { id: uid(), type, ...props };
}

export function bbox(o) {
  switch (o.type) {
    case 'line': case 'arrow': {
      const x = Math.min(o.x1, o.x2); const y = Math.min(o.y1, o.y2);
      return { x, y, w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
    }
    case 'ink': {
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const s of o.strokes || []) for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    case 'highlight': case 'underline': case 'strike': case 'squiggly': {
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const r of o.rects || []) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
      if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    case 'note': return { x: o.x, y: o.y, w: NOTE_SIZE, h: NOTE_SIZE };
    default: return { x: o.x || 0, y: o.y || 0, w: o.w || 0, h: o.h || 0 };
  }
}

export function union(boxes) {
  if (!boxes.length) return { x: 0, y: 0, w: 0, h: 0 };
  const x0 = Math.min(...boxes.map((b) => b.x)); const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)); const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const hit = (b, x, y, pad = 0) => x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;
export const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function translate(o, dx, dy) {
  switch (o.type) {
    case 'line': case 'arrow': o.x1 += dx; o.x2 += dx; o.y1 += dy; o.y2 += dy; break;
    case 'ink': for (const s of o.strokes) for (const p of s) { p[0] += dx; p[1] += dy; } break;
    case 'highlight': case 'underline': case 'strike': case 'squiggly': for (const r of o.rects) { r.x += dx; r.y += dy; } break;
    default: o.x += dx; o.y += dy; if (o.cover) { o.cover.x += dx; o.cover.y += dy; }
  }
}

// reposiciona o objeto de modo que a caixa `from` passe a ser `to`
export function resize(o, from, to) {
  const sx = from.w > 0.01 ? to.w / from.w : 1;
  const sy = from.h > 0.01 ? to.h / from.h : 1;
  const mx = (x) => to.x + (x - from.x) * sx;
  const my = (y) => to.y + (y - from.y) * sy;
  switch (o.type) {
    case 'line': case 'arrow': o.x1 = mx(o.x1); o.x2 = mx(o.x2); o.y1 = my(o.y1); o.y2 = my(o.y2); break;
    case 'ink': for (const s of o.strokes) for (const p of s) { p[0] = mx(p[0]); p[1] = my(p[1]); } break;
    case 'highlight': case 'underline': case 'strike': case 'squiggly': case 'note': break;
    default: o.x = to.x; o.y = to.y; o.w = Math.max(2, to.w); o.h = Math.max(2, to.h);
  }
}

// carimbo de autor e data nas anotações
export const getAuthor = () => { try { return localStorage.getItem('pdf-author') || 'Autor'; } catch { return 'Autor'; } };
export const setAuthor = (a) => { try { localStorage.setItem('pdf-author', a); } catch { /* sem armazenamento */ } };
export function stampObj(o) {
  if (isAnnot(o) || o.type === 'text' || o.type === 'link') { o.author ||= getAuthor(); o.date ||= new Date().toISOString(); }
  return o;
}

export function objSummary(o) {
  return o.comment || o.text || (o.type === 'stamp' ? o.label : '') || '';
}

// espaço da tela <-> espaço do modelo (rotação horária da página: 0, 90, 180, 270)
// w0/h0 = tamanho da página sem rotação, em pontos
export function rotPt(r, x, y, w0, h0) {
  switch (r) {
    case 90: return [h0 - y, x];
    case 180: return [w0 - x, h0 - y];
    case 270: return [y, w0 - x];
    default: return [x, y];
  }
}
export function unrotPt(r, X, Y, w0, h0) {
  switch (r) {
    case 90: return [Y, h0 - X];
    case 180: return [w0 - X, h0 - Y];
    case 270: return [w0 - Y, X];
    default: return [X, Y];
  }
}
// transformação CSS (origem 0 0) da moldura sem rotação para a página girada, em px (s = px por ponto)
export function frameTransform(r, w0, h0, s) {
  switch (r) {
    case 90: return `translate(${h0 * s}px,0) rotate(90deg)`;
    case 180: return `translate(${w0 * s}px,${h0 * s}px) rotate(180deg)`;
    case 270: return `translate(0,${w0 * s}px) rotate(270deg)`;
    default: return 'none';
  }
}
