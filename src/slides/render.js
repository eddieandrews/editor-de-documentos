// Desenha um slide em HTML/SVG (1 px = 1 pt no espaço do slide; quem usa aplica a escala).
// Usado pelo editor, pelas miniaturas, pelo modo apresentação e pelo PDF.
import { themeOf, shapePath, PROMPT, initialHidden } from './model.js';
import { paraNodes } from './text.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function slideBg(slide, deck) {
  const t = themeOf(deck);
  const bg = slide.bg || {};
  const img = bg.image && deck.media[bg.image];
  return { color: bg.color || t.bg, image: img || null };
}

// opts: { editor: bool (mostra textos de exemplo), show: bool (esconde quem tem animação de entrada) }
export function renderSlide(slide, deck, opts = {}) {
  const t = themeOf(deck);
  const root = document.createElement('div');
  root.className = 'sl';
  root.dataset.slide = slide.id;
  const { color, image } = slideBg(slide, deck);
  Object.assign(root.style, { width: `${deck.size.w}px`, height: `${deck.size.h}px`, background: image ? `${color} url("${image}") center / cover no-repeat` : color, fontFamily: `"${t.fontBody}", Aptos, "Segoe UI", sans-serif`, color: t.text });
  if (t.band && !image && !slide.bg?.color) {
    const band = document.createElement('div');
    band.className = 'sl-band';
    band.style.background = t.band;
    root.appendChild(band);
  }
  const ropts = opts.show ? { ...opts, hidden: initialHidden(slide) } : opts;
  for (const el of slide.elements) root.appendChild(renderElement(el, deck, ropts));
  return root;
}

export function renderElement(el, deck, opts = {}) {
  const t = themeOf(deck);
  const d = document.createElement('div');
  d.className = `el el-${el.type}`;
  d.dataset.id = el.id;
  Object.assign(d.style, { left: `${el.x}px`, top: `${el.y}px`, width: `${el.w}px`, height: `${el.h}px`, transform: el.rot ? `rotate(${el.rot}deg)` : '' });
  if (el.flipH || el.flipV) d.style.transform += ` scale(${el.flipH ? -1 : 1}, ${el.flipV ? -1 : 1})`;
  if (opts.hidden?.els.has(el.id)) d.classList.add('anim-wait');
  if (el.type === 'image') {
    const src = deck.media[el.image] || el.src || '';
    d.innerHTML = `<img src="${esc(src)}" draggable="false" alt="">`;
    if (el.line?.width) d.style.outline = `${el.line.width}px solid ${el.line.color || '#000'}`;
    if (el.crop) d.querySelector('img').style.objectFit = 'cover';
    return d;
  }
  if (el.type === 'line') {
    const lw = el.line?.width || 2;
    const c = el.line?.color || t.accents[0];
    const x1 = el.flipH ? el.w : 0; const x2 = el.flipH ? 0 : el.w;
    const y1 = el.flipV ? el.h : 0; const y2 = el.flipV ? 0 : el.h;
    const mk = (end) => (el.line?.[end] === 'arrow' ? `marker-${end === 'head' ? 'end' : 'start'}="url(#ar${el.id})"` : '');
    d.style.transform = el.rot ? `rotate(${el.rot}deg)` : '';
    d.innerHTML = `<svg width="${Math.max(1, el.w)}" height="${Math.max(1, el.h)}" overflow="visible"><defs><marker id="ar${el.id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="${4 + lw}" markerHeight="${4 + lw}" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker></defs><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${lw}" ${dash(el.line?.dash, lw)} ${mk('head')} ${mk('tail')}/></svg>`;
    return d;
  }
  if (el.type === 'shape') {
    const lw = el.line?.width ?? 1;
    const stroke = el.line?.color === 'none' ? 'none' : el.line?.color || darken(el.fill || t.accents[0]);
    const fill = el.fill === 'none' ? 'none' : el.fill || t.accents[0];
    d.innerHTML = `<svg class="geo" width="${el.w}" height="${el.h}" overflow="visible"><path d="${shapePath(el.shape, el.w, el.h)}" fill="${fill}" fill-opacity="${el.opacity ?? 1}" stroke="${stroke}" stroke-width="${stroke === 'none' ? 0 : lw}" ${dash(el.line?.dash, lw)}/></svg>`;
  }
  if (el.type === 'table') {
    const rows = el.table?.rows || [];
    const head = el.table?.header !== false;
    const accent = el.table?.color || t.accents[0];
    const band = el.table?.band !== false;
    const tb = document.createElement('table');
    tb.className = 'sl-table';
    tb.style.fontSize = `${el.fontSize || 14}px`;
    rows.forEach((row, ri) => {
      const tr = tb.insertRow();
      row.forEach((cell, ci) => {
        const td = tr.insertCell();
        td.dataset.r = ri; td.dataset.c = ci;
        td.innerHTML = cell || '';
        if (head && ri === 0) { td.style.background = accent; td.style.color = '#fff'; td.style.fontWeight = '600'; }
        else if (band) td.style.background = (ri - (head ? 1 : 0)) % 2 ? tint(accent, 0.9) : tint(accent, 0.8);
        td.style.borderColor = '#fff';
      });
    });
    d.appendChild(tb);
    return d;
  }
  // texto (caixa de texto ou texto dentro da forma)
  const tx = document.createElement('div');
  tx.className = 'tx';
  const vj = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[el.valign || (el.type === 'shape' ? 'middle' : 'top')];
  Object.assign(tx.style, {
    justifyContent: vj, textAlign: el.align || (el.type === 'shape' ? 'center' : 'left'), fontSize: `${el.fontSize || 18}px`,
    color: el.color || (el.type === 'shape' ? '#ffffff' : t.text), fontFamily: el.font ? `"${el.font}", "${t.fontBody}", ${fallbackFor(el.font)}` : '',
    fontWeight: el.bold ? '700' : '', fontStyle: el.italic ? 'italic' : '', lineHeight: el.lineHeight ? String(el.lineHeight) : '',
  });
  if (el.fill && el.type === 'text') tx.style.background = el.fill;
  if (el.line?.width && el.type === 'text') d.style.outline = `${el.line.width}px solid ${el.line.color || '#000'}`;
  const inner = document.createElement('div');
  inner.className = 'txi';
  inner.innerHTML = withFallback(el.html || '');
  const hp = opts.hidden?.paras.get(el.id);
  if (hp) paraNodes(inner).forEach((n, i) => { if (hp.has(i)) n.classList.add('anim-wait'); });
  if (opts.editor && el.placeholder && isEmptyHtml(el.html)) inner.dataset.prompt = PROMPT[el.placeholder] || '';
  tx.appendChild(inner);
  d.appendChild(tx);
  return d;
}
// fontes que não existem no Windows (ex.: fontes da nuvem do Office e do Google) caem numa parecida, não na serifada padrão
export function fallbackFor(font) {
  const f = String(font || '').toLowerCase();
  if (/mono|consol|courier|code/.test(f)) return 'Consolas, "Courier New", monospace';
  if (/condensed|narrow|oswald|bebas|league gothic|barlow/.test(f)) return '"Arial Narrow", "Segoe UI Semibold", Arial, sans-serif';
  if (/serif|times|georgia|garamond|cambria|book|playfair|merriweather|lora|baskerville|palatino/.test(f) && !/sans/.test(f)) return 'Georgia, "Times New Roman", serif';
  if (/script|hand|brush|pacifico|caveat|dancing/.test(f)) return '"Segoe Script", "Segoe Print", cursive';
  return '"Segoe UI", Aptos, Arial, sans-serif';
}
const withFallback = (html) => (html.includes('font-family') ? html.replace(/font-family:\s*'([^']+)'/g, (m, f) => `font-family:'${f}', ${fallbackFor(f).replace(/"/g, "'")}`) : html);
export const isEmptyHtml = (h) => !String(h || '').replace(/<(?!img)[^>]+>/g, '').replace(/&nbsp;|\s/g, '');
const dash = (k, w) => (k === 'dash' ? `stroke-dasharray="${w * 4} ${w * 3}"` : k === 'dot' ? `stroke-dasharray="${w} ${w * 2}" stroke-linecap="round"` : '');
function darken(hex) { if (!/^#[0-9a-f]{6}$/i.test(hex)) return '#333'; const v = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.75)); return `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}`; }
export function tint(hex, t) { if (!/^#[0-9a-f]{6}$/i.test(hex)) return '#eeeeee'; const v = [1, 3, 5].map((i) => { const x = parseInt(hex.slice(i, i + 2), 16); return Math.round(x + (255 - x) * t); }); return `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}`; }

// miniatura: o slide inteiro reduzido para a largura pedida
export function thumbnail(slide, deck, width) {
  const wrap = document.createElement('div');
  wrap.className = 'sl-thumb';
  const s = width / deck.size.w;
  Object.assign(wrap.style, { width: `${width}px`, height: `${deck.size.h * s}px` });
  const sl = renderSlide(slide, deck);
  sl.style.transform = `scale(${s})`;
  sl.style.transformOrigin = '0 0';
  wrap.appendChild(sl);
  return wrap;
}
