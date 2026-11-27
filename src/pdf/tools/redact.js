// Ferramenta Redigir: redação segura (rasteriza as páginas atingidas). Modos: marcar texto, marcar área,
// localizar texto/padrões e redigir páginas inteiras.
import { h } from '../util.js';
import { newObj } from '../model.js';
import { section } from './ui.js';

const P = 'pdf-redact';
const CSS = `
.pg .ob-redact { background: rgba(229,50,45,.13) !important; outline: 1.5px solid #E5322D; outline-offset: -0.75px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.5); }
.pg .ob-redact .rl { display: none !important; }
.${P}-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px; background: #ece5e8; border-radius: 10px; }
.${P}-seg button { border: 0; border-radius: 8px; height: 30px; font-size: 12.5px; background: transparent; cursor: pointer; color: #5a4e52; }
.${P}-seg button:hover { background: rgba(255,255,255,.6); }
.${P}-seg button.on { background: #fff; color: var(--accent-dark); font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.14); }
.${P}-btn { height: 34px; border-radius: 17px; border: 1px solid #d9ced2; background: #fff; padding: 0 14px; font-size: 12.5px; cursor: pointer; }
.${P}-btn:hover { background: var(--accent-soft); border-color: #eec3cd; }
.${P}-btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
.${P}-btn.primary:hover { background: var(--accent-dark); } .${P}-btn:disabled { opacity: .5; pointer-events: none; }
.${P}-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.${P}-chips button { border: 1px solid #e6dde0; background: #fff; border-radius: 999px; height: 26px; padding: 0 10px; font-size: 12px; cursor: pointer; }
.${P}-chips button:hover, .${P}-chips button.on { background: var(--accent-soft2); border-color: var(--accent); color: var(--accent-dark); }
.${P}-res { max-height: 230px; overflow: auto; border: 1px solid var(--line); border-radius: 10px; background: #fff; }
.${P}-res label { display: grid; grid-template-columns: 18px 1fr auto; gap: 6px; align-items: center; padding: 6px 8px; font-size: 12.5px; border-bottom: 1px solid #f1ebed; cursor: pointer; }
.${P}-res label:hover { background: var(--accent-soft); } .${P}-res input { accent-color: var(--accent); }
.${P}-res .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .${P}-res .t b { background: #ffe9a8; font-weight: 600; }
.${P}-res .p { font-size: 11px; color: #7d6e73; background: #f3eef0; border-radius: 8px; padding: 1px 7px; }
.${P}-count { display: flex; align-items: center; gap: 8px; padding: 9px 12px; border-radius: 10px; background: var(--accent-soft); border: 1px solid #efc2cc; font-size: 12.5px; color: var(--accent-dark); }
.${P}-count b { font-size: 15px; } .${P}-count button { margin-left: auto; border: 0; background: transparent; color: var(--accent-dark); text-decoration: underline; cursor: pointer; font-size: 12px; }
.${P}-apply { height: 40px; border-radius: 20px; font-size: 13.5px; }
.${P}-in { width: 100%; box-sizing: border-box; }
.${P}-warn { font-size: 12px; color: #6d6064; line-height: 1.45; }
`;

export const PRESETS = [
  ['CPF', String.raw`\d{3}\.\d{3}\.\d{3}-\d{2}`], ['CNPJ', String.raw`\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}`],
  ['E-mail', String.raw`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`],
  ['Telefone', String.raw`(?:\+55\s?)?\(?\d{2}\)?\s?9?\d{4}-?\d{4}`], ['Data', String.raw`\b\d{2}\/\d{2}\/\d{4}\b`],
  ['Valor R$', String.raw`R\$\s?\d{1,3}(?:\.\d{3})*(?:,\d{2})?`],
];

let offs = [];
let cleanup = null;

function contrast(hex) { const n = parseInt((hex || '#000000').slice(1), 16); const l = ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114; return l > 150 ? '#000000' : '#ffffff'; }
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

// indexa o texto de uma página (como na busca) mantendo o mapeamento para as caixas
async function pageIndex(ctx, i) {
  const items = await ctx.pageText(i);
  let s = ''; const segs = []; let prev = null;
  for (const it of items) {
    if (prev) { const nl = Math.abs(it.baseline - prev.baseline) > it.size * 0.4; const gap = it.x - (prev.x + prev.w); if ((nl || gap > it.size * 0.15) && !/\s$/.test(s) && !/^\s/.test(it.str)) s += ' '; }
    segs.push({ start: s.length, end: s.length + it.str.length, it }); s += it.str; prev = it;
  }
  return { s, segs };
}
function rectsOf(segs, at, len) {
  const rects = [];
  for (const sg of segs) {
    if (sg.end <= at || sg.start >= at + len) continue;
    const n = Math.max(1, sg.end - sg.start);
    const a = Math.max(at, sg.start) - sg.start; const b = Math.min(at + len, sg.end) - sg.start;
    rects.push({ x: sg.it.x + (sg.it.w * a) / n, y: sg.it.y, w: (sg.it.w * (b - a)) / n, h: sg.it.h });
  }
  return rects;
}
function parseRange(str, n) {
  const set = new Set();
  for (const part of String(str).split(/[,;]/)) { const m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(part); if (!m) continue; const a = +m[1]; const b = m[2] ? +m[2] : a; for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= n) set.add(i - 1); }
  return [...set].sort((a, b) => a - b);
}

export default {
  id: 'redact', label: 'Redigir', icon: 'redact', color: '#37474F', order: 8,
  open(panel, ctx) {
    if (!document.getElementById(`${P}-css`)) { const s = document.createElement('style'); s.id = `${P}-css`; s.textContent = CSS; document.head.append(s); }
    const A = ctx.annot;
    let mode = 'text';
    let fill = '#000000';
    let results = [];
    const pad = 0.8;

    const countBox = h('div');
    const body = h('div');
    const reds = () => { const out = []; ctx.doc.pages.forEach((p, i) => p.objs.forEach((o) => { if (o.type === 'redact') out.push({ page: i, o }); })); return out; };
    const drawCount = () => {
      const r = reds(); const pgs = new Set(r.map((x) => x.page)).size;
      const clear = h('button', {}, 'Limpar marcas');
      clear.addEventListener('click', () => { for (const x of reds()) ctx.removeObj(x.page, x.o.id, { commit: false }); ctx.commit('Limpar marcas de redação'); });
      countBox.replaceChildren(h('div', { class: `${P}-count` }, h('b', {}, String(r.length)), h('span', {}, r.length === 1 ? 'área marcada' : 'áreas marcadas', pgs ? ` em ${pgs} ${pgs === 1 ? 'página' : 'páginas'}` : ''), r.length ? clear : null));
      applyBtn.disabled = !r.length;
    };
    const addMark = (page, r, label) => ctx.addObj(page, newObj('redact', { x: r.x - pad, y: r.y - pad * 0.5, w: r.w + pad * 2, h: r.h + pad, color: fill }), { commit: false, select: false, label });

    // ---- modo texto ----
    const markSel = () => {
      const ts = ctx.getTextSelection();
      if (!ts) { ctx.toast('Selecione um trecho de texto no documento.'); return false; }
      for (const { page, rects } of ts) for (const r of rects) addMark(page, r);
      ctx.commit('Marcar texto para redação'); window.getSelection()?.removeAllRanges(); return true;
    };
    const onUp = (e) => { if (mode !== 'text' || !e.target.closest?.('.pg')) return; setTimeout(() => { if (ctx.getTextSelection()) markSel(); }, 30); };
    document.addEventListener('mouseup', onUp);

    // ---- modo localizar ----
    const q = h('input', { type: 'text', class: `${P}-in`, placeholder: 'Texto ou padrão (ex.: 123.456)' });
    const resBox = h('div'); const resInfo = h('div', { class: 'tp-note' });
    let usePattern = null;
    const chips = h('div', { class: `${P}-row ${P}-chips` }, ...PRESETS.map(([n, re]) => { const b = h('button', {}, n); b.addEventListener('click', () => { usePattern = re; q.value = ''; [...chips.children].forEach((c) => c.classList.toggle('on', c === b)); search(); }); return b; }));
    q.addEventListener('input', () => { usePattern = null; [...chips.children].forEach((c) => c.classList.remove('on')); });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    async function search() {
      const src = usePattern || (q.value ? esc(q.value) : '');
      if (!src) return;
      let re; try { re = new RegExp(src, 'gi'); } catch { ctx.toast('Padrão inválido.'); return; }
      resInfo.textContent = 'Procurando...'; results = [];
      const hl = new Map();
      for (let i = 0; i < ctx.doc.pages.length; i++) {
        const { s, segs } = await pageIndex(ctx, i);
        re.lastIndex = 0; let m;
        while ((m = re.exec(s))) {
          if (!m[0]) { re.lastIndex++; continue; }
          const rects = rectsOf(segs, m.index, m[0].length);
          if (!rects.length) continue;
          results.push({ page: i, text: m[0], before: s.slice(Math.max(0, m.index - 8), m.index), after: s.slice(m.index + m[0].length, m.index + m[0].length + 8), rects, on: true });
          if (!hl.has(i)) hl.set(i, []); rects.forEach((r) => hl.get(i).push({ ...r, m: 0 }));
        }
      }
      ctx.setHighlights(hl, null);
      drawResults();
    }
    function drawResults() {
      resInfo.textContent = results.length ? `${results.length} ${results.length === 1 ? 'resultado' : 'resultados'}` : 'Nenhum resultado.';
      const list = h('div', { class: `${P}-res` }, ...results.map((r) => {
        const c = h('input', { type: 'checkbox' }); c.checked = r.on; c.addEventListener('change', () => { r.on = c.checked; });
        const row = h('label', {}, c, h('span', { class: 't' }, r.before, h('b', {}, r.text), r.after), h('span', { class: 'p' }, `p. ${r.page + 1}`));
        row.addEventListener('dblclick', () => ctx.goTo(r.page, { y: r.rects[0].y }));
        return row;
      }));
      const mk = h('button', { class: `${P}-btn primary` }, 'Marcar selecionados');
      mk.addEventListener('click', () => { const sel = results.filter((r) => r.on); for (const r of sel) for (const x of r.rects) addMark(r.page, x); if (sel.length) ctx.commit('Marcar resultados para redação'); ctx.setHighlights(null, null); ctx.toast(`${sel.length} ${sel.length === 1 ? 'trecho marcado' : 'trechos marcados'}.`); results = []; drawResults(); });
      const all = h('button', { class: `${P}-btn` }, 'Alternar todos');
      all.addEventListener('click', () => { const v = !results.every((r) => r.on); results.forEach((r) => { r.on = v; }); drawResults(); });
      resBox.replaceChildren(resInfo, results.length ? list : '', results.length ? h('div', { class: `${P}-row`, style: { marginTop: '8px' } }, mk, all) : '');
    }

    // ---- modo páginas ----
    const rng = h('input', { type: 'text', class: `${P}-in`, placeholder: 'Ex.: 1-3, 5' });

    const modes = [['text', 'Marcar texto'], ['area', 'Marcar área'], ['find', 'Localizar'], ['pages', 'Páginas']];
    const seg = h('div', { class: `${P}-seg` });
    function setMode(m) {
      mode = m;
      if (m === 'area') A.setTool('redact'); else if (A.current() === 'redact') A.setTool(null);
      if (m !== 'find') ctx.setHighlights(null, null);
      [...seg.children].forEach((b) => b.classList.toggle('on', b.dataset.m === m));
      const views = {
        text: [h('p', { class: 'tp-note' }, 'Selecione o texto com o mouse no documento: ele é marcado para redação assim que você solta o botão.'), (() => { const b = h('button', { class: `${P}-btn` }, 'Marcar seleção atual'); b.addEventListener('mousedown', (e) => e.preventDefault()); b.addEventListener('click', markSel); return b; })()],
        area: [h('p', { class: 'tp-note' }, 'Arraste sobre a página para desenhar retângulos de redação (imagens, assinaturas, qualquer área).')],
        find: [q, chips, (() => { const b = h('button', { class: `${P}-btn primary` }, 'Localizar'); b.addEventListener('click', search); return b; })(), resBox],
        pages: [h('p', { class: 'tp-note' }, 'Cobre páginas inteiras.'), rng, h('div', { class: `${P}-row` }, (() => { const b = h('button', { class: `${P}-btn primary` }, 'Marcar páginas'); b.addEventListener('click', () => { const idx = parseRange(rng.value, ctx.doc.pages.length); if (!idx.length) { ctx.toast('Informe as páginas.'); return; } for (const i of idx) { const s = ctx.pageBase(i); ctx.addObj(i, newObj('redact', { x: 0, y: 0, w: s.w, h: s.h, color: fill }), { commit: false, select: false }); } ctx.commit('Marcar páginas para redação'); }); return b; })(), (() => { const b = h('button', { class: `${P}-btn` }, 'Página atual'); b.addEventListener('click', () => { rng.value = String(ctx.S.cur + 1); }); return b; })())],
      };
      body.replaceChildren(h('div', { class: 'tp-sec', style: { paddingTop: '0' } }, ...views[m]));
    }
    for (const [k, l] of modes) { const b = h('button', { 'data-m': k }, l); b.addEventListener('click', () => setMode(k)); seg.append(b); }

    // ---- opções e aplicar ----
    const swatches = h('div', { class: `${P}-row` });
    const drawSw = () => swatches.replaceChildren(...['#000000', '#FFFFFF', '#6D6064', '#A4133C'].map((c) => { const b = h('button', { class: `sw${fill === c ? ' on' : ''}`, style: { background: c, width: '26px', height: '26px', minWidth: '26px', aspectRatio: 'auto' }, title: c }); b.addEventListener('click', () => { fill = c; drawSw(); }); return b; }));
    drawSw();
    const ovText = h('input', { type: 'text', class: `${P}-in`, placeholder: 'Texto sobre a tarja (opcional), ex.: REDIGIDO' });
    const applyBtn = h('button', { class: `${P}-btn primary ${P}-apply` }, 'Aplicar redação…');
    applyBtn.addEventListener('click', apply);

    async function apply() {
      const marks = reds();
      if (!marks.length) return;
      const ok = await ctx.dialog.confirm('Aplicar redação', 'Esta ação é permanente. O conteúdo marcado será removido do arquivo (as páginas afetadas viram imagem, sem texto pesquisável) e salvo como um novo arquivo. Esta operação não pode ser desfeita no arquivo gravado. Continuar?', { yes: 'Aplicar e salvar' });
      if (!ok) return;
      const text = ovText.value.trim();
      for (const { page, o } of marks) { o.color = fill; if (text) o.overlayText = text; else delete o.overlayText; }
      const orig = ctx.rasterizeForRedaction;
      ctx.rasterizeForRedaction = async (pages, dpi = 200) => {
        const out = await orig(pages, dpi);
        if (!text) return out;
        for (let i = 0; i < out.length; i++) {
          const rr = (pages[i]?.objs || []).filter((o) => o.type === 'redact' && o.overlayText);
          if (!rr.length || !out[i].raster) continue;
          const img = await loadImg(out[i].raster); const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
          const g = cv.getContext('2d'); g.drawImage(img, 0, 0); const sc = dpi / 72;
          for (const o of rr) {
            let size = Math.min(o.h * 0.6, 24) * sc; g.font = `bold ${size}px Helvetica, Arial, sans-serif`;
            const maxW = o.w * sc * 0.92; const w = g.measureText(o.overlayText).width; if (w > maxW) size *= maxW / w;
            g.font = `bold ${size}px Helvetica, Arial, sans-serif`; g.fillStyle = contrast(o.color); g.textAlign = 'center'; g.textBaseline = 'middle';
            g.fillText(o.overlayText, (o.x + o.w / 2) * sc, (o.y + o.h / 2) * sc);
          }
          out[i].raster = cv.toDataURL('image/png');
        }
        return out;
      };
      const keep = ctx.doc.name;
      ctx.doc.name = `${keep}_redigido`;
      try {
        const r = await ctx.save({ saveAs: true, options: {} });
        if (r) ctx.toast('Redação aplicada. Arquivo salvo.');
      } catch (e) { if (!e.cancelled) ctx.dialog.alert('Redigir', e.message); } finally { ctx.rasterizeForRedaction = orig; if (ctx.doc.name === `${keep}_redigido`) ctx.doc.name = keep; drawCount(); }
    }

    panel.replaceChildren(
      section('', seg),
      body,
      section('Marcas', countBox),
      section('Aparência', h('div', { class: 'tp-h', style: { textTransform: 'none' } }, 'Cor do preenchimento'), swatches, ovText),
      section('', applyBtn, h('p', { class: `${P}-warn` }, 'Marcas em vermelho são provisórias. Ao aplicar, o conteúdo sob elas é apagado de forma definitiva e o arquivo é salvo como "nome_redigido.pdf".')),
    );
    setMode('text');
    drawCount();
    offs = [ctx.on('objs', drawCount), ctx.on('open', drawCount), ctx.on('history', drawCount)];
    cleanup = () => { document.removeEventListener('mouseup', onUp); if (A.current() === 'redact') A.setTool(null); ctx.setHighlights(null, null); };
  },
  close() { offs.forEach((f) => f()); offs = []; cleanup?.(); cleanup = null; },
};
