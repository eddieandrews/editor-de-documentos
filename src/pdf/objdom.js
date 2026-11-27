// Elementos DOM dos objetos no overlay de cada página. O overlay está em PONTOS (a escala da tela é uma
// transformação CSS do próprio overlay), então nada aqui depende do zoom.
import { NOTE_SIZE, bbox } from './model.js';
import { fontCss, arrowHead } from './paint.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const div = (cls, css) => { const e = document.createElement('div'); if (cls) e.className = cls; if (css) Object.assign(e.style, css); return e; };

const pt = (v) => `${v}pt`;
// as unidades do overlay são pontos CSS-agnósticos: usamos px = ponto do PDF (o overlay é escalado por transform)
const px = (v) => `${v}px`;

export const isBoxy = (o) => ['text', 'image', 'signature', 'whiteout', 'redact', 'stamp', 'check', 'comment', 'link'].includes(o.type);

export function placeBox(el, o) {
  el.style.left = px(o.x); el.style.top = px(o.y); el.style.width = px(o.w); el.style.height = px(o.h);
}

export function styleText(tx, o) {
  const size = o.size || 12;
  const st = tx.style;
  st.fontFamily = fontCss(o.font);
  st.fontSize = px(size);
  st.lineHeight = String(o.lineHeight || 1.2);
  st.fontWeight = o.bold ? '700' : '400';
  st.fontStyle = o.italic ? 'italic' : 'normal';
  st.textDecoration = o.underline ? 'underline' : 'none';
  st.color = o.color || '#000000';
  st.textAlign = o.align || 'left';
}

function vectorSvg(o) {
  const svg = sv('svg', { class: 'ob ob-vec', 'data-id': o.id, width: 1, height: 1 });
  svg.style.cssText = 'position:absolute;left:0;top:0;overflow:visible;width:1px;height:1px;pointer-events:none';
  const sw = Math.max(0.1, o.width ?? 1.5);
  const hitw = Math.max(sw, 7);
  const hit = (el) => { el.setAttribute('class', 'hit'); el.setAttribute('fill', 'none'); el.setAttribute('stroke', 'transparent'); el.setAttribute('stroke-width', hitw); el.style.pointerEvents = 'stroke'; return el; };
  const g = sv('g', { opacity: o.opacity ?? 1 });
  const stroke = { stroke: o.stroke || '#A4133C', 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' };
  if (o.type === 'rect') {
    g.append(sv('rect', { ...stroke, x: o.x, y: o.y, width: o.w, height: o.h, fill: o.fill || 'none', 'stroke-width': o.width === 0 ? 0 : sw }));
    g.append(hit(sv('rect', { x: o.x, y: o.y, width: o.w, height: o.h })));
    if (o.fill) { const f = g.firstChild; f.style.pointerEvents = 'fill'; }
  } else if (o.type === 'ellipse') {
    g.append(sv('ellipse', { ...stroke, cx: o.x + o.w / 2, cy: o.y + o.h / 2, rx: Math.abs(o.w / 2), ry: Math.abs(o.h / 2), fill: o.fill || 'none', 'stroke-width': o.width === 0 ? 0 : sw }));
    g.append(hit(sv('ellipse', { cx: o.x + o.w / 2, cy: o.y + o.h / 2, rx: Math.abs(o.w / 2), ry: Math.abs(o.h / 2) })));
    if (o.fill) g.firstChild.style.pointerEvents = 'fill';
  } else if (o.type === 'line' || o.type === 'arrow') {
    g.append(sv('path', { ...stroke, d: `M${o.x1} ${o.y1}L${o.x2} ${o.y2}` }));
    if (o.type === 'arrow') g.append(sv('path', { ...stroke, d: `M${arrowHead(o.x1, o.y1, o.x2, o.y2, sw).map((p) => p.join(' ')).join('L')}` }));
    g.append(hit(sv('path', { d: `M${o.x1} ${o.y1}L${o.x2} ${o.y2}` })));
  } else if (o.type === 'ink') {
    for (const s of o.strokes || []) {
      let d = '';
      if (s.length === 1) d = `M${s[0][0]} ${s[0][1]}l0.01 0`;
      else if (s.length === 2) d = `M${s[0][0]} ${s[0][1]}L${s[1][0]} ${s[1][1]}`;
      else {
        d = `M${s[0][0]} ${s[0][1]}`;
        for (let i = 1; i < s.length - 1; i++) d += `Q${s[i][0]} ${s[i][1]} ${(s[i][0] + s[i + 1][0]) / 2} ${(s[i][1] + s[i + 1][1]) / 2}`;
        d += `L${s[s.length - 1][0]} ${s[s.length - 1][1]}`;
      }
      g.append(sv('path', { ...stroke, d }));
      g.append(hit(sv('path', { d })));
    }
  }
  svg.append(g);
  return svg;
}

function markupEl(o) {
  const wrap = div(`ob ob-markup ob-${o.type}`);
  wrap.dataset.id = o.id;
  wrap.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none';
  for (const r of o.rects) {
    const e = div('mk');
    Object.assign(e.style, { left: px(r.x), top: px(r.y), width: px(r.w), height: px(r.h) });
    if (o.type === 'highlight') { e.style.background = o.color || '#FFEB3B'; e.style.opacity = String(o.opacity ?? 0.5); e.style.mixBlendMode = 'multiply'; } else {
      const col = o.color || '#A4133C';
      const line = div('ln');
      if (o.type === 'underline') Object.assign(line.style, { left: 0, right: 0, bottom: '0', height: '1px', background: col });
      else if (o.type === 'strike') Object.assign(line.style, { left: 0, right: 0, top: '55%', height: '1px', background: col });
      else { // ondulado
        Object.assign(line.style, { left: 0, right: 0, bottom: '-1px', height: '3px', backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='4' height='3'><path d='M0 2.2 1 .6 2 2.2 3 .6 4 2.2' fill='none' stroke='${encodeURIComponent(col)}' stroke-width='.8'/></svg>")`, backgroundRepeat: 'repeat-x', backgroundSize: '4px 3px' });
      }
      line.style.opacity = String(o.opacity ?? 1);
      e.append(line);
    }
    wrap.append(e);
  }
  return wrap;
}

const CHECK = {
  check: '<path d="M12 56 40 82 88 18" />',
  x: '<path d="M15 15 85 85M85 15 15 85" />',
  dot: '<circle cx="50" cy="50" r="28" fill="currentColor" stroke="none"/>',
  line: '<path d="M10 50H90"/>',
};

export function makeObjEl(o) {
  let el;
  switch (o.type) {
    case 'rect': case 'ellipse': case 'line': case 'arrow': case 'ink': return vectorSvg(o);
    case 'highlight': case 'underline': case 'strike': case 'squiggly': return markupEl(o);
    case 'text': {
      el = div('ob ob-text');
      if (o.cover) {
        const c = div('cover', { left: px(o.cover.x - o.x), top: px(o.cover.y - o.y), width: px(o.cover.w), height: px(o.cover.h), background: o.cover.color || '#fff' });
        el.append(c);
      }
      if (o.bg) el.style.background = o.bg;
      const tx = div('tx');
      tx.textContent = o.text || '';
      styleText(tx, o);
      el.append(tx);
      placeBox(el, o);
      break;
    }
    case 'image': case 'signature': {
      el = div(`ob ob-image${o.type === 'signature' ? ' ob-sig' : ''}`);
      const im = new Image();
      im.src = o.data; im.draggable = false;
      el.append(im);
      placeBox(el, o);
      el.style.opacity = String(o.opacity ?? 1);
      if (o.rotation) el.style.transform = `rotate(${o.rotation}deg)`;
      break;
    }
    case 'whiteout': el = div('ob ob-whiteout'); el.style.background = o.color || '#fff'; placeBox(el, o); break;
    case 'redact': {
      el = div('ob ob-redact'); el.style.background = o.color || '#000'; placeBox(el, o);
      el.append(div('rl'));
      el.querySelector('.rl').textContent = 'REDAÇÃO';
      break;
    }
    case 'stamp': {
      el = div('ob ob-stamp'); placeBox(el, o);
      const col = o.color || '#A4133C';
      el.style.color = col; el.style.borderColor = col; el.style.borderWidth = px(Math.max(1.5, o.h * 0.05)); el.style.borderRadius = px(Math.min(8, o.h * 0.18));
      const l = div('lb'); l.textContent = o.label || '';
      l.style.fontSize = px(Math.min(o.h * (o.sub ? 0.42 : 0.5), (o.w / Math.max(4, (o.label || '').length)) * 1.5));
      el.append(l);
      if (o.sub) { const s = div('sb'); s.textContent = o.sub; s.style.fontSize = px(o.h * 0.17); el.append(s); }
      break;
    }
    case 'check': {
      el = div('ob ob-check'); placeBox(el, o);
      el.style.color = o.color || '#000';
      el.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round" stroke-linejoin="round">${CHECK[o.glyph] || CHECK.check}</svg>`;
      break;
    }
    case 'note': {
      el = div('ob ob-note');
      Object.assign(el.style, { left: px(o.x), top: px(o.y), width: px(NOTE_SIZE), height: px(NOTE_SIZE) });
      el.style.setProperty('--nc', o.color || '#FFD54F');
      el.title = o.text || 'Nota';
      el.innerHTML = '<svg viewBox="0 0 18 18"><path d="M1.5 1.5h15v11H7l-3.5 3.500v-3.500h-2z" fill="var(--nc)" stroke="rgba(0,0,0,.6)" stroke-width=".9" stroke-linejoin="round"/><path d="M4.500 5h9M4.500 8.500h6" stroke="rgba(0,0,0,.5)" stroke-width=".9"/></svg>';
      break;
    }
    case 'comment': {
      el = div('ob ob-comment');
      if (o.bg) el.style.background = o.bg;
      if (o.border) el.style.border = `1px solid ${o.border}`;
      const tx = div('tx');
      tx.textContent = o.text || '';
      tx.style.fontSize = px(o.size || 11); tx.style.color = o.color || '#000'; tx.style.lineHeight = '1.2'; tx.style.fontFamily = fontCss('Helvetica');
      el.append(tx);
      placeBox(el, o);
      break;
    }
    case 'link': {
      el = div('ob ob-link'); placeBox(el, o);
      el.title = o.url || (o.page != null ? `Ir para a página ${o.page + 1}` : 'Link');
      break;
    }
    default: el = div('ob'); placeBox(el, o);
  }
  el.dataset.id = o.id;
  return el;
}

export { bbox };
