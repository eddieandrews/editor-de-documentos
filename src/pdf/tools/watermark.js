// Ferramenta Marca d'água, cabeçalho/rodapé e numeração de páginas, com pré-visualização ao vivo nas páginas.
// Aplicar grava em doc.decor (desfazível). Numeração com número inicial usa o campo aditivo decor.pageStart (motor).
// Plano de fundo não é viável: o motor só desenha por cima do conteúdo.
import { h, clamp } from '../util.js';
import { section } from './ui.js';

const P = 'pdf-watermark';
const CSS = `
.${P}-tabs { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 3px; padding: 3px; background: #ece5e8; border-radius: 10px; }
.${P}-tabs button { border: 0; border-radius: 8px; min-height: 32px; font-size: 12px; background: transparent; cursor: pointer; color: #5a4e52; line-height: 1.15; }
.${P}-tabs button.on { background: #fff; color: var(--accent-dark); font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.14); }
.${P}-f { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #6d6064; }
.${P}-f input[type=text], .${P}-f input[type=number], .${P}-f select, .${P}-f textarea { width: 100%; box-sizing: border-box; height: 30px; border: 1px solid #cfc4c8; border-radius: 6px; padding: 0 8px; font: inherit; color: #222; }
.${P}-f textarea { height: 54px; padding: 6px 8px; resize: vertical; }
.${P}-two { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 8px; }
.${P}-btn { height: 34px; border-radius: 17px; border: 1px solid #d9ced2; background: #fff; padding: 0 14px; font-size: 12.5px; cursor: pointer; }
.${P}-btn:hover { background: var(--accent-soft); border-color: #eec3cd; }
.${P}-btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; } .${P}-btn.primary:hover { background: var(--accent-dark); }
.${P}-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.${P}-tok button { border: 1px solid #e6dde0; background: #fff; border-radius: 999px; height: 24px; padding: 0 9px; font-size: 11.5px; cursor: pointer; font-family: Consolas, monospace; }
.${P}-tok button:hover { background: var(--accent-soft2); border-color: var(--accent); }
.${P}-hf { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 4px; } .${P}-hf input { height: 28px !important; font-size: 12px; padding: 0 6px !important; }
.${P}-chk { display: flex; gap: 7px; align-items: center; font-size: 13px; } .${P}-chk input { accent-color: var(--accent); }
.${P}-applied { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 10px; background: var(--accent-soft); border: 1px solid #efc2cc; color: var(--accent-dark); font-size: 12.5px; font-weight: 600; }
.${P}-applied button { margin-left: auto; border: 0; background: transparent; color: var(--accent-dark); text-decoration: underline; cursor: pointer; font-size: 12px; }
.${P}-layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; pointer-events: none; z-index: 5; overflow: hidden; }
.${P}-layer > div { position: absolute; white-space: nowrap; font-family: Helvetica, Arial, sans-serif; }
.tp-sec input[type=color].${P}-col { width: 100%; height: 30px; padding: 2px; border: 1px solid #cfc4c8; border-radius: 6px; background: #fff; }
`;

const PRESETS = [['Página 1 de N', 'Página <<page>> de <<total>>'], ['1', '<<page>>'], ['- 1 -', '- <<page>> -'], ['1 / N', '<<page>> / <<total>>']];
const WPOS = [['center', 'Centro'], ['top', 'Topo, centro'], ['bottom', 'Base, centro'], ['top-left', 'Topo, esquerda'], ['top-right', 'Topo, direita'], ['bottom-left', 'Base, esquerda'], ['bottom-right', 'Base, direita'], ['left', 'Meio, esquerda'], ['right', 'Meio, direita']];
const POS = [['footer-center', 'Rodapé, centro'], ['footer-right', 'Rodapé, direita'], ['footer-left', 'Rodapé, esquerda'], ['header-center', 'Cabeçalho, centro'], ['header-right', 'Cabeçalho, direita'], ['header-left', 'Cabeçalho, esquerda']];

const def = () => ({
  wm: { on: false, text: 'CONFIDENCIAL', image: null, size: 60, color: '#A4133C', opacity: 15, angle: 45, position: 'center' },
  bg: { on: false, color: '#FFF8E1' },
  hf: { header: { left: '', center: '', right: '' }, footer: { left: '', center: '', right: '' }, size: 10, color: '#000000', margin: 28 },
  num: { on: false, preset: 0, pos: 'footer-center', start: 1 },
  range: '',
});
let st = def();
let panelOpen = false;
let installed = null;
let ctxRef = null;

// estado do painel -> decor do modelo
function toDecor(s) {
  const d = { hfSize: s.hf.size, hfColor: s.hf.color, hfMargin: s.hf.margin };
  if (s.wm.on && (s.wm.text || s.wm.image)) d.watermark = { text: s.wm.image ? '' : s.wm.text, image: s.wm.image, size: s.wm.size, color: s.wm.color, opacity: s.wm.opacity / 100, angle: s.wm.angle, position: s.wm.position };
  if (s.bg.on && s.bg.color) d.background = { color: s.bg.color };
  const header = { ...s.hf.header }; const footer = { ...s.hf.footer };
  if (s.num.on) { const [w, p] = s.num.pos.split('-'); const box = w === 'header' ? header : footer; const t = PRESETS[s.num.preset][1]; box[p] = box[p] ? `${box[p]}  ${t}` : t; }
  d.header = header; d.footer = footer;
  if (s.range.trim()) d.range = s.range.trim();
  if (s.num.on && +s.num.start !== 1) d.pageStart = +s.num.start;
  return d;
}
// decor do modelo -> estado do painel
function fromDecor(d) {
  const s = def();
  if (!d) return s;
  if (d.watermark) Object.assign(s.wm, { on: true, text: d.watermark.text || '', image: d.watermark.image || null, size: d.watermark.size ?? 60, color: d.watermark.color || '#A4133C', opacity: Math.round((d.watermark.opacity ?? 0.15) * 100), angle: d.watermark.angle ?? 45, position: d.watermark.position || 'center' });
  if (d.background && d.background.color) Object.assign(s.bg, { on: true, color: d.background.color });
  s.hf.header = { left: '', center: '', right: '', ...(d.header || {}) }; s.hf.footer = { left: '', center: '', right: '', ...(d.footer || {}) };
  s.hf.size = d.hfSize ?? 10; s.hf.color = d.hfColor || '#000000'; s.hf.margin = d.hfMargin ?? 28;
  s.range = typeof d.range === 'string' ? d.range : Array.isArray(d.range) ? d.range.join(',') : '';
  if (d.pageStart != null) s.num.start = d.pageStart;
  return s;
}
const rangeSet = (r, n) => { if (!r) return null; const set = new Set(); for (const part of (Array.isArray(r) ? r.join(',') : String(r)).split(/[,;]/)) { const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part); if (!m) continue; const a = +m[1]; const b = m[2] ? +m[2] : a; for (let i = Math.min(a, b); i <= Math.max(a, b); i++) set.add(i); } return set.size ? set : null; };

// ---------- pré-visualização ----------
function renderLayer(ctx, i, decor) {
  const el = ctx.pageEl(i);
  if (!el) return;
  let layer = el.querySelector(`:scope > .${P}-layer`);
  const pages = ctx.doc.pages;
  const rs = decor ? rangeSet(decor.range, pages.length) : null;
  const active = decor && !pages[i]?.noDecor && (!rs || rs.has(i + 1));
  if (!active) { layer?.remove(); return; }
  if (!layer) { layer = h('div', { class: `${P}-layer` }); el.append(layer); }
  const s = ctx.view.s || 1.333;
  const vw = el.offsetWidth / s; const vh = el.offsetHeight / s;
  Object.assign(layer.style, { width: `${vw}px`, height: `${vh}px`, transform: `scale(${s})` });
  layer.replaceChildren();
  // com fundo, a camada inteira multiplica: o branco da página vira a cor e o texto continua visível
  layer.style.mixBlendMode = decor.background && decor.background.color ? 'multiply' : '';
  if (decor.background && decor.background.color) layer.append(h('div', { style: { left: '0', top: '0', width: '100%', height: '100%', background: decor.background.color } }));
  const wm = decor.watermark;
  if (wm) {
    const box = h('div', { style: { left: `${vw / 2}px`, top: `${vh / 2}px`, transform: `translate(-50%,-50%) rotate(${-(wm.angle ?? 45)}deg)`, opacity: String(wm.opacity ?? 0.15) } });
    if (wm.image) { const im = h('img', { src: wm.image, draggable: 'false' }); im.addEventListener('load', () => { const sc = Math.min(1, (Math.min(vw, vh) * 0.7) / Math.max(im.naturalWidth, im.naturalHeight)); im.style.width = `${im.naturalWidth * sc}px`; }); if (im.complete && im.naturalWidth) { const sc = Math.min(1, (Math.min(vw, vh) * 0.7) / Math.max(im.naturalWidth, im.naturalHeight)); im.style.width = `${im.naturalWidth * sc}px`; } box.append(im); } else { box.textContent = wm.text; Object.assign(box.style, { fontSize: `${wm.size || 60}px`, color: wm.color, lineHeight: '1' }); }
    layer.append(box);
    // mesma regra do motor: a caixa girada encosta na margem de 36 pt do lado escolhido
    const pos = String(wm.position || 'center');
    if (pos !== 'center') {
      const fit = () => {
        const a = ((wm.angle ?? 45) * Math.PI) / 180; const w = box.offsetWidth; const hh0 = box.offsetHeight;
        const hw = (Math.abs(w * Math.cos(a)) + Math.abs(hh0 * Math.sin(a))) / 2; const hh = (Math.abs(w * Math.sin(a)) + Math.abs(hh0 * Math.cos(a))) / 2;
        box.style.left = `${/left/.test(pos) ? 36 + hw : /right/.test(pos) ? vw - 36 - hw : vw / 2}px`;
        box.style.top = `${/top/.test(pos) ? 36 + hh : /bottom/.test(pos) ? vh - 36 - hh : vh / 2}px`;
      };
      fit(); box.querySelector('img')?.addEventListener('load', fit);
    }
  }
  const now = new Date(); const pad2 = (n) => String(n).padStart(2, '0'); const date = `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`;
  const start = Number.isFinite(+decor.pageStart) && decor.pageStart != null ? +decor.pageStart : 1;
  const tok = (t) => String(t || '').replace(/<<page>>/gi, String(i + start)).replace(/<<total>>/gi, String(pages.length)).replace(/<<date>>/gi, date).replace(/<<name>>/gi, ctx.doc.name || '');
  const size = decor.hfSize || 10; const m = decor.hfMargin ?? 28;
  for (const [where, spec] of [['header', decor.header], ['footer', decor.footer]]) {
    if (!spec) continue;
    for (const pos of ['left', 'center', 'right']) {
      const t = tok(spec[pos]); if (!t) continue;
      const baseline = where === 'header' ? m + size * 0.8 : vh - m;
      const css = { top: `${baseline - size * 0.82}px`, fontSize: `${size}px`, lineHeight: `${size}px`, color: decor.hfColor || '#000' };
      if (pos === 'left') css.left = `${m}px`; else if (pos === 'right') css.right = `${m}px`; else { css.left = '50%'; css.transform = 'translateX(-50%)'; }
      const d = h('div', { style: css }); d.textContent = t; layer.append(d);
    }
  }
}
function renderAll() {
  const ctx = ctxRef; if (!ctx) return;
  const decor = panelOpen ? toDecor(st) : ctx.doc.decor;
  const empty = decor && !decor.watermark && !decor.background && !(decor.header && (decor.header.left || decor.header.center || decor.header.right)) && !(decor.footer && (decor.footer.left || decor.footer.center || decor.footer.right));
  for (const i of ctx.mountedPages()) renderLayer(ctx, i, empty ? null : decor);
}
function install(ctx) {
  ctxRef = ctx;
  if (installed) return;
  installed = [ctx.on('overlay', ({ page }) => { const decor = panelOpen ? toDecor(st) : ctx.doc.decor; renderLayer(ctx, page, decor); }), ctx.on('pgscale', () => renderAll()), ctx.on('zoom', () => renderAll()), ctx.on('change', () => { if (!panelOpen) renderAll(); }), ctx.on('pages', () => renderAll())];
}

let offs = [];
export default {
  id: 'watermark', label: "Marca d'água e rodapé", icon: 'watermark', color: '#00838F', order: 9,
  open(panel, ctx) {
    if (!document.getElementById(`${P}-css`)) { const s = document.createElement('style'); s.id = `${P}-css`; s.textContent = CSS; document.head.append(s); }
    install(ctx);
    st = fromDecor(ctx.doc.decor);
    panelOpen = true;
    let tab = 'wm';
    let focusInput = null;
    const live = () => renderAll();
    const body = h('div'); const statusBox = h('div');
    const tabs = h('div', { class: `${P}-tabs` });
    const field = (label, input) => h('label', { class: `${P}-f` }, label, input);
    const text = (get, set, ph) => { const i = h('input', { type: 'text', placeholder: ph || '' }); i.value = get(); i.addEventListener('input', () => { set(i.value); live(); }); i.addEventListener('focus', () => { focusInput = i; }); return i; };
    const num = (get, set, min, max, step = 1) => { const i = h('input', { type: 'number', min, max, step }); i.value = get(); i.addEventListener('input', () => { if (i.value === '') return; set(clamp(+i.value, min, max)); live(); }); return i; };
    const color = (get, set) => { const i = h('input', { type: 'color', class: `${P}-col` }); i.value = get(); i.addEventListener('input', () => { set(i.value); live(); }); return i; };
    const slider = (label, get, set, min, max, unit) => { const out = h('span', { class: 'tp-val' }, `${get()}${unit}`); const i = h('input', { type: 'range', min, max, value: get() }); i.addEventListener('input', () => { set(+i.value); out.textContent = `${i.value}${unit}`; live(); }); return h('label', { class: 'tp-row', style: { gridTemplateColumns: '74px 1fr 46px' } }, h('span', {}, label), i, out); };
    const rangeField = () => field('Páginas (vazio = todas)', text(() => st.range, (v) => { st.range = v; }, 'Ex.: 1-3, 5'));

    function view() {
      [...tabs.children].forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
      if (tab === 'wm') {
        const imgBtn = h('button', { class: `${P}-btn` }, st.wm.image ? 'Trocar imagem…' : 'Usar imagem…');
        imgBtn.addEventListener('click', async () => { const r = await ctx.call('pdf:pick-files', { title: 'Imagem da marca d\'água', kind: 'image', multi: false }); if (r?.[0]) { st.wm.image = r[0].data; st.wm.on = true; view(); live(); } });
        const rm = st.wm.image ? (() => { const b = h('button', { class: `${P}-btn` }, 'Usar texto'); b.addEventListener('click', () => { st.wm.image = null; view(); live(); }); return b; })() : null;
        const on = h('input', { type: 'checkbox' }); on.checked = st.wm.on; on.addEventListener('change', () => { st.wm.on = on.checked; live(); });
        body.replaceChildren(h('div', { class: 'tp-sec' },
          h('label', { class: `${P}-chk` }, on, 'Ativar marca d\'água'),
          st.wm.image ? h('img', { src: st.wm.image, style: { maxWidth: '100%', maxHeight: '80px', objectFit: 'contain', border: '1px solid var(--line)', borderRadius: '8px', padding: '4px' } }) : field('Texto', text(() => st.wm.text, (v) => { st.wm.text = v; })),
          h('div', { class: `${P}-row` }, imgBtn, rm),
          h('div', { class: `${P}-two` }, field('Tamanho (pt)', num(() => st.wm.size, (v) => { st.wm.size = v; }, 8, 300)), field('Cor', color(() => st.wm.color, (v) => { st.wm.color = v; }))),
          slider('Opacidade', () => st.wm.opacity, (v) => { st.wm.opacity = v; }, 5, 100, '%'),
          slider('Ângulo', () => st.wm.angle, (v) => { st.wm.angle = v; }, -90, 90, '°'),
          field('Posição', (() => { const sel = h('select', {}, ...WPOS.map(([v, l]) => h('option', { value: v }, l))); sel.value = st.wm.position; sel.addEventListener('change', () => { st.wm.position = sel.value; live(); }); return sel; })()), rangeField()));
      } else if (tab === 'hf') {
        const box = (where) => h('div', { class: `${P}-hf` }, ...['left', 'center', 'right'].map((p) => text(() => st.hf[where][p], (v) => { st.hf[where][p] = v; }, { left: 'Esquerda', center: 'Centro', right: 'Direita' }[p])));
        const toks = h('div', { class: `${P}-row ${P}-tok` }, ...['<<page>>', '<<total>>', '<<date>>', '<<name>>'].map((t) => { const b = h('button', { title: 'Inserir no campo ativo' }, t); b.addEventListener('mousedown', (e) => e.preventDefault()); b.addEventListener('click', () => { const i = focusInput && focusInput.isConnected ? focusInput : body.querySelector(`.${P}-hf input`); const a = i.selectionStart ?? i.value.length; i.value = i.value.slice(0, a) + t + i.value.slice(i.selectionEnd ?? a); i.dispatchEvent(new Event('input')); i.focus(); }); return b; }));
        body.replaceChildren(h('div', { class: 'tp-sec' },
          h('div', { class: 'tp-h' }, 'Cabeçalho'), box('header'), h('div', { class: 'tp-h' }, 'Rodapé'), box('footer'), toks,
          h('div', { class: `${P}-two` }, field('Tamanho (pt)', num(() => st.hf.size, (v) => { st.hf.size = v; }, 6, 48)), field('Margem (pt)', num(() => st.hf.margin, (v) => { st.hf.margin = v; }, 8, 150))),
          field('Cor', color(() => st.hf.color, (v) => { st.hf.color = v; })), rangeField()));
      } else if (tab === 'bg') {
        const on = h('input', { type: 'checkbox' }); on.checked = st.bg.on; on.addEventListener('change', () => { st.bg.on = on.checked; live(); });
        const sw = h('div', { class: `${P}-row` }, ...['#FFF8E1', '#FDF0F3', '#E8F5E9', '#E3F2FD', '#F3E5F5', '#ECEFF1'].map((c) => { const b = h('button', { title: c, style: { width: '28px', height: '28px', borderRadius: '50%', border: '1px solid var(--line)', background: c, cursor: 'pointer' } }); b.addEventListener('click', () => { st.bg.color = c; st.bg.on = true; view(); live(); }); return b; }));
        body.replaceChildren(h('div', { class: 'tp-sec' }, h('label', { class: `${P}-chk` }, on, 'Colorir o fundo das páginas'), sw,
          field('Cor', color(() => st.bg.color, (v) => { st.bg.color = v; st.bg.on = true; on.checked = true; })), rangeField(),
          h('p', { class: 'tp-note' }, 'A cor fica atrás do conteúdo. Páginas digitalizadas (imagem que cobre a página toda) escondem o fundo.')));
      } else {
        const on = h('input', { type: 'checkbox' }); on.checked = st.num.on; on.addEventListener('change', () => { st.num.on = on.checked; live(); });
        const preset = h('select', {}, ...PRESETS.map(([l], k) => h('option', { value: k }, l))); preset.value = st.num.preset; preset.addEventListener('change', () => { st.num.preset = +preset.value; live(); });
        const pos = h('select', {}, ...POS.map(([v, l]) => h('option', { value: v }, l))); pos.value = st.num.pos; pos.addEventListener('change', () => { st.num.pos = pos.value; live(); });
        body.replaceChildren(h('div', { class: 'tp-sec' }, h('label', { class: `${P}-chk` }, on, 'Numerar páginas'), field('Formato', preset), field('Posição', pos),
          field('Começar em', num(() => st.num.start, (v) => { st.num.start = v; }, -999, 99999)), rangeField(),
          h('p', { class: 'tp-note' }, 'A numeração é somada ao texto já digitado na mesma posição do cabeçalho ou rodapé.')));
      }
    }
    for (const [k, l] of [['wm', "Marca d'água"], ['hf', 'Cabeçalho e rodapé'], ['num', 'Numeração'], ['bg', 'Fundo']]) { const b = h('button', { 'data-t': k }, l); b.addEventListener('click', () => { tab = k; view(); }); tabs.append(b); }

    const drawStatus = () => {
      const d = ctx.doc.decor;
      const has = d && (d.watermark || d.background || ['header', 'footer'].some((k) => d[k] && (d[k].left || d[k].center || d[k].right)));
      statusBox.replaceChildren(has ? h('div', { class: `${P}-applied` }, 'Aplicado ao documento', (() => { const b = h('button', {}, 'Remover'); b.addEventListener('click', () => { ctx.doc.decor = null; ctx.commit('Remover marca d\'água e rodapé'); ctx.setDirty(true); st = def(); view(); drawStatus(); renderAll(); ctx.toast('Removido.'); }); return b; })()) : '');
    };
    const apply = h('button', { class: `${P}-btn primary`, style: { height: '40px', borderRadius: '20px' } }, 'Aplicar ao documento');
    apply.addEventListener('click', () => {
      const d = toDecor(st);
      const any = d.watermark || d.background || ['header', 'footer'].some((k) => d[k].left || d[k].center || d[k].right);
      if (!any) { ctx.toast('Nada para aplicar: ative a marca d\'água, o fundo ou escreva um cabeçalho/rodapé.'); return; }
      ctx.doc.decor = d; ctx.commit('Marca d\'água e rodapé'); ctx.setDirty(true); drawStatus(); ctx.toast('Aplicado. Será gravado ao salvar.');
    });

    panel.replaceChildren(section('', tabs), body, section('', statusBox, apply, h('p', { class: 'tp-note' }, 'A pré-visualização aparece nas páginas e só é gravada no arquivo depois de aplicar e salvar.')));
    view(); drawStatus(); renderAll();
    offs = [ctx.on('history', () => { drawStatus(); }), ctx.on('open', () => { st = fromDecor(ctx.doc.decor); view(); drawStatus(); renderAll(); })];
  },
  close() { offs.forEach((f) => f()); offs = []; panelOpen = false; renderAll(); },
};
