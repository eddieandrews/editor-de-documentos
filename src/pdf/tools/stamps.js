// Carimbos: paleta no estilo do Acrobat (módulo auxiliar, não é uma ferramenta). Ligado em ctx.hooks.stampMenu e no painel
// "Preencher e assinar". Também traz o "posicionador" com fantasma que acompanha o cursor (usado por assinaturas e marcas).
import { openMenu, dialog } from '../../menu.js';
import { h, uid } from '../util.js';
import { getAuthor, newObj } from '../model.js';

export const STAMPS = [
  { label: 'APROVADO', color: '#2E7D32' }, { label: 'REPROVADO', color: '#C62828' }, { label: 'CONFIDENCIAL', color: '#B71C1C' },
  { label: 'RASCUNHO', color: '#6D6D6D' }, { label: 'FINAL', color: '#1565C0' }, { label: 'REVISADO', color: '#6A1B9A' },
  { label: 'RECEBIDO', color: '#00796B' }, { label: 'PAGO', color: '#2E7D32' }, { label: 'URGENTE', color: '#E65100' },
  { label: 'CÓPIA', color: '#455A64' },
];
export const DYNAMIC = { label: 'ASSINADO', color: '#1565C0', dynamic: true };
const STAMP_COLORS = ['#2E7D32', '#C62828', '#1565C0', '#E65100', '#6A1B9A', '#A4133C', '#00796B', '#111111'];

const pad2 = (n) => String(n).padStart(2, '0');
export const fmtDate = (d = new Date()) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
export const fmtDateTime = (d = new Date()) => `${fmtDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
export const dynamicSub = () => `Assinado por ${getAuthor()} em ${fmtDateTime()}`;

const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };
export const customStamps = () => lsGet('pdf-stamps-custom', []);

// tamanho padrão (pt) do carimbo
export function stampSize(def, sub) {
  const h0 = sub ? 54 : 40;
  const w = Math.min(300, Math.max(120, (def.label || '').length * 15 + 40, sub ? Math.min(250, sub.length * 5.4 + 24) : 0));
  return { w, h: h0 };
}

// desenha um carimbo no canvas exatamente como o motor (pdfedit/engine.js, case 'stamp') o desenha no PDF
export function drawStamp(c, o) {
  const color = o.color || '#A4133C';
  const bw = Math.max(1.5, Math.min(o.w, o.h) * 0.06);
  const font = (px) => `bold ${px}px Helvetica, Arial, sans-serif`;
  c.save();
  c.strokeStyle = color; c.fillStyle = color; c.lineWidth = bw;
  const r = Math.min(10, o.h * 0.2);
  c.beginPath(); c.roundRect(o.x + bw / 2, o.y + bw / 2, o.w - bw, o.h - bw, r); c.stroke();
  const fit = (str, max) => { c.font = font(1); const w1 = c.measureText(str).width; return Math.max(4, Math.min(max, w1 ? (o.w - 16 - bw * 2) / w1 : max)); };
  const label = (o.label || '').replace(/\n/g, ' '); const sub = (o.sub || '').replace(/\n/g, ' ');
  const lsz = fit(label, o.h * (sub ? 0.42 : 0.52));
  c.font = font(lsz); c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  c.fillText(label, o.x + (o.w - c.measureText(label).width) / 2, o.y + o.h * (sub ? 0.4 : 0.5) + lsz * 0.36);
  if (sub) {
    const ssz = fit(sub, o.h * 0.2);
    c.font = font(ssz);
    c.fillText(sub, o.x + (o.w - c.measureText(sub).width) / 2, o.y + o.h * 0.78);
  }
  c.restore();
}
// PNG do carimbo (para tiles e para o fantasma): escala = px por ponto
export function stampCanvas(o, scale = 3) {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(o.w * scale); cv.height = Math.ceil(o.h * scale);
  const c = cv.getContext('2d');
  c.scale(scale, scale);
  drawStamp(c, { ...o, x: 0, y: 0 });
  return cv;
}

// ---------- posicionador com fantasma ----------
// spec: { w, h (pt), render(): HTMLElement|canvas|string(dataURL), make(x, y, page): obj ou array de objs, label, keep }
export function placeGhost(ctx, spec) {
  let ghost = null;
  let curPage = -1;
  const src = spec.render();
  const mk = () => {
    const g = h('div', { class: 'pdf-fs-ghost' });
    const el = typeof src === 'string' ? Object.assign(new Image(), { src, draggable: false }) : src.cloneNode ? src.cloneNode(true) : src;
    if (src instanceof HTMLCanvasElement) el.getContext('2d').drawImage(src, 0, 0);
    el.style.width = '100%'; el.style.height = '100%'; el.style.display = 'block';
    g.append(el);
    return g;
  };
  const place = (page, x, y) => {
    const ui = ctx.seluiEl(page);
    if (!ui) return;
    if (!ghost) ghost = mk();
    if (ghost.parentElement !== ui) ui.append(ghost);
    const s = ctx.view.s;
    Object.assign(ghost.style, { left: `${(x - spec.w / 2) * s}px`, top: `${(y - spec.h / 2) * s}px`, width: `${spec.w * s}px`, height: `${spec.h * s}px` });
    curPage = page;
  };
  const stop = () => { ghost?.remove(); ghost = null; document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ctx.setPointerTool(null); } };
  document.addEventListener('keydown', onKey, true);
  ctx.setPointerTool({
    id: 'fs-place', cursor: spec.cursor || 'crosshair',
    onMove: ({ page, x, y }) => place(page, x, y),
    onDown: ({ page, x, y }) => {
      const pb = ctx.pageBase(page);
      const cx = Math.max(0, Math.min(pb.w - spec.w, x - spec.w / 2));
      const cy = Math.max(0, Math.min(pb.h - spec.h, y - spec.h / 2));
      const made = spec.make(cx, cy, page);
      const list = Array.isArray(made) ? made : [made];
      list.forEach((o, i) => ctx.addObj(page, o, { label: spec.label || 'Adicionar', commit: i === list.length - 1, select: !spec.keep && i === list.length - 1 }));
      if (!spec.keep) ctx.setPointerTool(null);
      spec.onPlaced?.(list[0], page);
    },
    onCancel: stop,
  });
  ctx.toast(spec.hint || 'Clique na página para posicionar. Esc cancela.');
  // já mostra o fantasma na página atual enquanto o mouse não se mexe
  const pb = ctx.pageBase(ctx.S.cur);
  if (pb) place(ctx.S.cur, pb.w / 2, pb.h / 3);
  return { stop: () => { ctx.setPointerTool(null); }, get page() { return curPage; } };
}

// ---------- colocar carimbos ----------
export function stampSpec(ctx, def, { withSub } = {}) {
  const dyn = def.dynamic || withSub;
  return () => {
    const sub = def.sub != null ? def.sub : dyn ? dynamicSub() : '';
    const { w, h: hh } = stampSize(def, sub);
    return { label: def.label, color: def.color, sub, w, h: hh };
  };
}
export function placeStamp(ctx, def, opts = {}) {
  if (!ctx.S.loaded) { ctx.toast('Abra um PDF para usar carimbos.'); return null; }
  const s = stampSpec(ctx, def, opts)();
  const cv = stampCanvas(s, 3);
  return placeGhost(ctx, {
    w: s.w, h: s.h, render: () => cv, label: 'Adicionar carimbo',
    make: (x, y) => newObj('stamp', { x, y, w: s.w, h: s.h, label: s.label, color: s.color, sub: s.sub || '', opacity: 0.9 }),
  });
}
export async function placeImageStamp(ctx, dataUrl) {
  const { normalizeImage } = await import('../util.js');
  const im = await normalizeImage(dataUrl);
  const w = Math.min(160, im.w * 0.75); const hh = w * (im.h / im.w);
  return placeGhost(ctx, { w, h: hh, render: () => im.data, label: 'Adicionar carimbo', make: (x, y) => newObj('image', { x, y, w, h: hh, data: im.data, opacity: 1, rotation: 0 }) });
}

// ---------- paleta ----------
let styled = false;
function injectStyle() {
  if (styled) return; styled = true;
  const st = document.createElement('style');
  st.textContent = `
.pdf-st-menu { padding: 10px; width: 392px; }
.pdf-st-h { font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: #8a7b80; margin: 2px 2px 6px; }
.pdf-st-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pdf-st-tile { display: grid; place-items: center; padding: 8px 6px; border: 1px solid #ece3e6; border-radius: 10px; background: #fff; cursor: pointer; min-height: 62px; position: relative; }
.pdf-st-tile:hover { border-color: #e3a9b6; background: #fffafb; box-shadow: 0 2px 8px rgba(164,19,60,.12); }
.pdf-st-tile canvas { width: 100%; height: auto; max-height: 56px; object-fit: contain; display: block; }
.pdf-st-tile .rm { position: absolute; top: 2px; right: 3px; width: 18px; height: 18px; border-radius: 50%; font-size: 12px; line-height: 18px; color: #9a8b90; display: none; }
.pdf-st-tile:hover .rm { display: block; } .pdf-st-tile .rm:hover { background: #FFE3E8; color: #A4133C; }
.pdf-st-foot { display: flex; align-items: center; gap: 8px; margin-top: 10px; padding-top: 8px; border-top: 1px solid #efe6e9; font-size: 12.5px; }
.pdf-st-foot label { display: flex; align-items: center; gap: 6px; flex: 1; cursor: pointer; }
.pdf-st-foot input { accent-color: #A4133C; }
.pdf-st-lnk { height: 28px; padding: 0 12px; border-radius: 14px; font-size: 12.5px; color: #800F2F; border: 1px solid #ecc4cd; background: #fff; white-space: nowrap; }
.pdf-st-lnk:hover { background: #FFE3E8; }
.pdf-fs-ghost { position: absolute; opacity: .72; pointer-events: none; outline: 1.5px dashed #A4133C; outline-offset: 2px; border-radius: 2px; z-index: 9; }
.pdf-cs { width: 420px; display: flex; flex-direction: column; gap: 12px; }
.pdf-cs-prev { display: grid; place-items: center; min-height: 92px; border: 1px solid #ece3e6; border-radius: 10px; background: conic-gradient(#f7f2f4 25%, #fff 0 50%, #f7f2f4 0 75%, #fff 0) 0 0 / 14px 14px; }
.pdf-cs-prev canvas { max-width: 92%; height: auto; max-height: 84px; }
.pdf-cs-cols { display: flex; gap: 8px; align-items: center; } .pdf-cs-cols button { width: 24px; height: 24px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px #cfc4c8; }
.pdf-cs-cols button.on { box-shadow: 0 0 0 2px #A4133C; }
`;
  document.head.append(st);
}

const tile = (def, sub, onClick, onRemove) => {
  const sp = { label: def.label, color: def.color, sub, ...stampSize(def, sub) };
  const cv = stampCanvas(sp, 3);
  const t = h('div', { class: 'pdf-st-tile', title: def.label, 'data-label': def.label, onclick: onClick }, cv);
  if (onRemove) t.append(h('button', { class: 'rm', title: 'Remover', onclick: (e) => { e.stopPropagation(); onRemove(); } }, '×'));
  return t;
};

export function stampMenu(anchor, ctx) {
  injectStyle();
  let withSub = lsGet('pdf-stamp-sub', false);
  openMenu(anchor, (el, close) => {
    el.classList.add('pdf-st-menu');
    const draw = () => {
      const sub = withSub ? dynamicSub() : '';
      const custom = customStamps();
      const grid = h('div', { class: 'pdf-st-grid' }, ...STAMPS.map((d) => tile(d, sub, () => { close(); placeStamp(ctx, d, { withSub }); })));
      const dyn = h('div', { class: 'pdf-st-grid', style: { marginTop: '8px' } }, tile(DYNAMIC, dynamicSub(), () => { close(); placeStamp(ctx, DYNAMIC); }));
      const cg = custom.length ? [h('div', { class: 'pdf-st-h', style: { marginTop: '10px' } }, 'Meus carimbos'), h('div', { class: 'pdf-st-grid' }, ...custom.map((d, i) => (d.image
        ? (() => { const t = h('div', { class: 'pdf-st-tile', title: 'Carimbo de imagem', onclick: () => { close(); placeImageStamp(ctx, d.image); } }, Object.assign(new Image(), { src: d.image, style: 'max-width:100%;max-height:56px' }), h('button', { class: 'rm', onclick: (e) => { e.stopPropagation(); lsSet('pdf-stamps-custom', custom.filter((_, k) => k !== i)); draw(); } }, '×')); return t; })()
        : tile(d, d.sub || '', () => { close(); placeStamp(ctx, d); }, () => { lsSet('pdf-stamps-custom', custom.filter((_, k) => k !== i)); draw(); }))))] : [];
      const foot = h('div', { class: 'pdf-st-foot' },
        h('label', {}, h('input', { type: 'checkbox', checked: withSub, 'data-st': 'sub', onchange: (e) => { withSub = e.target.checked; lsSet('pdf-stamp-sub', withSub); draw(); } }), 'Incluir autor e data/hora'),
        h('button', { class: 'pdf-st-lnk', 'data-st': 'custom', onclick: () => { close(); customStampDialog(ctx); } }, 'Carimbo personalizado…'));
      el.replaceChildren(h('div', { class: 'pdf-st-h' }, 'Carimbos'), grid, h('div', { class: 'pdf-st-h', style: { marginTop: '10px' } }, 'Dinâmico'), dyn, ...cg, foot);
    };
    draw();
  }, { className: 'pdf-st-menu' });
}

// carimbo personalizado: texto com cor ou imagem
export function customStampDialog(ctx) {
  injectStyle();
  let color = STAMP_COLORS[5];
  let sub = false;
  const inp = h('input', { type: 'text', 'data-st': 'text', placeholder: 'Texto do carimbo (ex.: CONFERIDO)', style: { width: '100%', boxSizing: 'border-box', height: '34px' } });
  const prev = h('div', { class: 'pdf-cs-prev' });
  const cols = h('div', { class: 'pdf-cs-cols' });
  const render = () => {
    const label = inp.value.trim().toUpperCase() || 'SEU TEXTO';
    const s = sub ? dynamicSub() : '';
    prev.replaceChildren(stampCanvas({ label, color, sub: s, ...stampSize({ label }, s) }, 3));
    cols.replaceChildren(...STAMP_COLORS.map((c) => h('button', { class: c === color ? 'on' : '', style: { background: c }, onclick: () => { color = c; render(); } })));
  };
  inp.addEventListener('input', render);
  const body = h('div', { class: 'pdf-cs' }, inp, prev, h('div', { class: 'pdf-cs-cols' }, h('span', { style: { fontSize: '12.5px', color: '#6d6064' } }, 'Cor'), cols),
    h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center', fontSize: '13px' } }, h('input', { type: 'checkbox', onchange: (e) => { sub = e.target.checked; render(); } }), 'Incluir autor e data/hora'),
    h('button', { class: 'pdf-st-lnk', style: { alignSelf: 'flex-start' }, onclick: async () => {
      const files = await ctx.call('pdf:pick-files', { title: 'Escolher imagem do carimbo', kind: 'image', multi: false }).catch(() => []);
      if (!files?.[0]) return;
      api.close();
      const list = customStamps(); list.push({ id: uid(), image: files[0].data }); lsSet('pdf-stamps-custom', list);
      placeImageStamp(ctx, files[0].data);
    } }, 'Usar uma imagem…'));
  const api = dialog({
    title: 'Carimbo personalizado', width: 470, body,
    buttons: [{ label: 'Cancelar', cancel: true }, { label: 'Usar carimbo', primary: true, run: () => {
      const label = inp.value.trim().toUpperCase();
      if (!label) { ctx.toast('Digite o texto do carimbo.'); return false; }
      const def = { label, color, sub: sub ? dynamicSub() : '' };
      const list = customStamps(); list.push({ label, color, sub: sub ? dynamicSub() : '' }); lsSet('pdf-stamps-custom', list.slice(-8));
      setTimeout(() => placeStamp(ctx, def), 0);
      return true;
    } }],
    onOpen: render,
  });
}

// grade de miniaturas para o painel "Preencher e assinar"
export function stampGrid(ctx, count = 6) {
  injectStyle();
  const g = h('div', { class: 'pdf-st-grid' });
  for (const d of STAMPS.slice(0, count)) g.append(tile(d, '', () => placeStamp(ctx, d)));
  return g;
}
