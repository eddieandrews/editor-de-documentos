// Importa anotações existentes (pdf.js) para objetos editáveis do modelo.
import { pdfjs } from './pdfjs.js';
import { rgb2hex, uid } from './util.js';

const T = () => pdfjs.AnnotationType;

// "D:20240131120000-03'00'" -> ISO
export function pdfDate(s) {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(String(s || ''));
  if (!m) return undefined;
  const d = new Date(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0, +m[6] || 0);
  return Number.isNaN(+d) ? undefined : d.toISOString();
}

export const SUPPORTED = () => [T().HIGHLIGHT, T().UNDERLINE, T().SQUIGGLY, T().STRIKEOUT, T().INK, T().SQUARE, T().CIRCLE, T().LINE, T().TEXT, T().FREETEXT];

const col = (c, def = null) => (c && c.length >= 3 ? rgb2hex(c[0], c[1], c[2]) : def);

// a: dado da anotação do pdf.js; view: [x0, y0, x1, y1] da página (espaço do PDF)
export function annotToObj(a, view) {
  const t = T();
  const X = (x) => x - view[0];
  const Y = (y) => view[3] - y;
  const [rx1, ry1, rx2, ry2] = a.rect;
  const base = { id: uid(), ref: a.id };
  const author = a.titleObj?.str || a.title;
  const comment = a.contentsObj?.str || a.contents || '';
  const meta = { ...(author ? { author } : {}), date: pdfDate(a.modificationDate || a.creationDate) || undefined, ...(comment ? { comment } : {}) };
  switch (a.annotationType) {
    case t.HIGHLIGHT: case t.UNDERLINE: case t.SQUIGGLY: case t.STRIKEOUT: {
      const q = a.quadPoints;
      const rects = [];
      if (q && q.length >= 8) {
        for (let i = 0; i + 7 < q.length; i += 8) {
          const minX = Math.min(q[i], q[i + 2], q[i + 4], q[i + 6]); const maxX = Math.max(q[i], q[i + 2], q[i + 4], q[i + 6]);
          const minY = Math.min(q[i + 1], q[i + 3], q[i + 5], q[i + 7]); const maxY = Math.max(q[i + 1], q[i + 3], q[i + 5], q[i + 7]);
          rects.push({ x: X(minX), y: Y(maxY), w: maxX - minX, h: maxY - minY });
        }
      } else rects.push({ x: X(rx1), y: Y(ry2), w: rx2 - rx1, h: ry2 - ry1 });
      const type = { [t.HIGHLIGHT]: 'highlight', [t.UNDERLINE]: 'underline', [t.SQUIGGLY]: 'squiggly', [t.STRIKEOUT]: 'strike' }[a.annotationType];
      return { ...base, type, rects, color: col(a.color, type === 'highlight' ? '#FFEB3B' : '#A4133C'), opacity: a.opacity ?? (type === 'highlight' ? 0.5 : 1), ...meta };
    }
    case t.INK: {
      const strokes = (a.inkLists || []).map((l) => { const p = []; for (let i = 0; i + 1 < l.length; i += 2) p.push([X(l[i]), Y(l[i + 1])]); return p; }).filter((s) => s.length);
      if (!strokes.length) return null;
      return { ...base, type: 'ink', strokes, stroke: col(a.color, '#A4133C'), width: a.borderStyle?.width || 2, opacity: a.opacity ?? 1, ...meta };
    }
    case t.SQUARE: case t.CIRCLE:
      return { ...base, type: a.annotationType === t.SQUARE ? 'rect' : 'ellipse', x: X(rx1), y: Y(ry2), w: rx2 - rx1, h: ry2 - ry1, stroke: col(a.color, '#A4133C'), fill: col(a.interiorColor), width: a.borderStyle?.width ?? 1.5, opacity: a.opacity ?? 1, ...meta };
    case t.LINE: {
      const lc = a.lineCoordinates;
      if (!lc || lc.length < 4) return null;
      const arrow = Array.isArray(a.lineEndings) ? a.lineEndings.some((e) => /Arrow/i.test(e)) : false;
      return { ...base, type: arrow ? 'arrow' : 'line', x1: X(lc[0]), y1: Y(lc[1]), x2: X(lc[2]), y2: Y(lc[3]), stroke: col(a.color, '#A4133C'), width: a.borderStyle?.width ?? 1.5, opacity: a.opacity ?? 1, ...meta };
    }
    case t.TEXT:
      return { ...base, type: 'note', x: X(rx1), y: Y(ry2), text: comment, color: col(a.color, '#FFD54F'), ...meta, comment: undefined };
    case t.FREETEXT: {
      const da = a.defaultAppearanceData || {};
      return { ...base, type: 'comment', x: X(rx1), y: Y(ry2), w: rx2 - rx1, h: ry2 - ry1, text: comment, size: da.fontSize || 11, color: col(da.fontColor, '#000000'), bg: col(a.color), border: null, ...meta, comment: undefined };
    }
    default: return null;
  }
}
