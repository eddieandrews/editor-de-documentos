// Ferramenta "Compactar PDF": reduz o tamanho reamostrando e recodificando as imagens (o texto continua texto) e
// removendo dados inúteis. O trabalho pesado é o canal `pdf:compress` (pdfedit/ipc-compress.js, pdfedit/compress.js).
import { h } from '../util.js';
import { ico, injectCss, fmtBytes } from './combine.js';

const CSS = `
.pdf-compress-size { display: block; background: var(--accent-soft); border-radius: 10px; padding: 12px; display: flex; align-items: center; gap: 12px; }
.pdf-compress-size .big { font-size: 22px; font-weight: 600; color: var(--accent-dark); font-variant-numeric: tabular-nums; }
.pdf-compress-size small { color: #7d6e73; display: block; font-size: 12px; }
.pdf-compress-q { display: flex; flex-direction: column; gap: 6px; }
.pdf-compress-q label { display: flex; gap: 10px; align-items: flex-start; border: 1px solid #e6dde0; border-radius: 10px; padding: 9px 11px; cursor: pointer; background: #fff; }
.pdf-compress-q label:hover { background: var(--accent-soft); }
.pdf-compress-q label.on { border-color: var(--accent); background: var(--accent-soft2); }
.pdf-compress-q input { accent-color: var(--accent); margin-top: 3px; }
.pdf-compress-q b { font-size: 13px; display: block; } .pdf-compress-q span { font-size: 12px; color: #6d6064; }
.pdf-compress-go { width: 100%; display: inline-flex; justify-content: center; align-items: center; gap: 6px; }
.pdf-compress-res { display: none; border: 1px solid #cfe5d4; background: #f0f9f2; border-radius: 10px; padding: 12px; font-size: 13px; flex-direction: column; gap: 8px; }
.pdf-compress-res.on { display: flex; } .pdf-compress-res.warn { border-color: #f0d9a8; background: #fff8e8; }
.pdf-compress-res .nums { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
.pdf-compress-res .pct { color: #2e7d32; }
.pdf-compress-spin { width: 16px; height: 16px; border: 2px solid var(--accent-soft2); border-top-color: var(--accent); border-radius: 50%; animation: pdfcs .8s linear infinite; display: inline-block; }
@keyframes pdfcs { to { transform: rotate(360deg); } }
`;

const LEVELS = [
  ['high', 'Alta qualidade', 'Imagens até 220 dpi, JPEG 85%. Quase sem perda visível.'],
  ['medium', 'Qualidade média', 'Imagens até 150 dpi, JPEG 68%. Bom equilíbrio para e-mail.'],
  ['low', 'Baixa qualidade', 'Imagens até 96 dpi, JPEG 45%. Menor tamanho possível.'],
];

let S = null;

function open(panel, ctx) {
  injectCss('pdf-compress', CSS);
  const st = { ctx, q: 'medium', running: false, bytes: null };
  S = st;
  const sizeBig = h('span', { class: 'big' }, '...');
  const sizeBox = h('div', { class: 'pdf-compress-size' }, h('div', {}, sizeBig, h('small', {}, 'Tamanho atual (com as alterações)')));
  const qbox = h('div', { class: 'pdf-compress-q' });
  const drawQ = () => qbox.replaceChildren(...LEVELS.map(([k, t, d]) => {
    const inp = h('input', { type: 'radio', name: 'pdf-compress-q', value: k });
    inp.checked = st.q === k;
    inp.addEventListener('change', () => { st.q = k; drawQ(); });
    return h('label', { class: st.q === k ? 'on' : '' }, inp, h('div', {}, h('b', {}, t), h('span', {}, d)));
  }));
  drawQ();
  const go = h('button', { class: 'btn primary pdf-compress-go' }, ico('extract'), h('span', {}, 'Compactar e salvar como...'));
  const res = h('div', { class: 'pdf-compress-res' });
  st.ui = { sizeBig, go, res };
  go.addEventListener('click', () => run(st, { quality: st.q }));
  panel.replaceChildren(
    h('div', { class: 'tp-sec' }, h('div', { class: 'tp-h' }, 'Tamanho'), sizeBox),
    h('div', { class: 'tp-sec' }, h('div', { class: 'tp-h' }, 'Nível de compactação'), qbox,
      h('p', { class: 'tp-note' }, 'As imagens são reduzidas e recodificadas; o texto e os vetores continuam intactos. Metadados XMP e miniaturas são removidos. O arquivo atual não é alterado.')),
    h('div', { class: 'tp-sec' }, go, res));
  const refresh = async () => {
    if (!ctx.S.loaded) { sizeBig.textContent = '-'; go.disabled = true; return; }
    go.disabled = false;
    try { st.bytes = await currentBytes(ctx); sizeBig.textContent = fmtBytes(st.bytes.length); } catch { sizeBig.textContent = '?'; }
  };
  st.offs = [ctx.on('open', refresh), ctx.on('close', refresh), ctx.on('saved', refresh)];
  refresh();
  window.__pdfTools = window.__pdfTools || {};
  window.__pdfTools.compress = { run: (o) => run(st, o) };
}

// bytes do documento como está agora (sem senha: o motor abre com a senha conhecida)
async function currentBytes(ctx) {
  if (!ctx.isModified() && !ctx.doc.passwords.main && ctx.doc.sources.main) return ctx.doc.sources.main;
  const v = await ctx.call('pdf:build', { doc: await ctx.buildDoc(), options: {} });
  return v instanceof Uint8Array ? v : new Uint8Array(v);
}

async function run(st, { quality = 'medium' } = {}) {
  const { ctx, ui } = st;
  if (st.running || !ctx.S.loaded) return null;
  st.running = true; ui.go.disabled = true;
  ui.res.className = 'pdf-compress-res on';
  ui.res.replaceChildren(h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, h('span', { class: 'pdf-compress-spin' }), 'Compactando...'));
  try {
    const data = await currentBytes(ctx);
    const r = await ctx.call('pdf:compress', { data, quality, suggested: `${ctx.doc.name || 'Documento'}-compactado.pdf` });
    if (!r) { ui.res.className = 'pdf-compress-res'; return null; }
    const pct = Math.round((1 - r.after / r.before) * 100);
    ui.res.className = `pdf-compress-res on${r.noGain || pct < 1 ? ' warn' : ''}`;
    const open = h('button', { class: 'btn' }, 'Abrir o arquivo compactado');
    open.addEventListener('click', () => ctx.openPath?.(r.path));
    ui.res.replaceChildren(
      h('div', { class: 'nums' }, fmtBytes(r.before), ico('chevR', 16), fmtBytes(r.after), h('span', { class: 'pct' }, pct >= 1 ? `-${pct}%` : '')),
      h('div', {}, r.noGain || pct < 1 ? 'Este PDF já está otimizado: quase não há o que reduzir (a cópia foi salva mesmo assim).' : `${r.recoded} de ${r.images} imagens recodificadas.`),
      h('div', { style: { color: '#6d6064', fontSize: '12px', wordBreak: 'break-all' } }, r.path), open);
    ctx.toast(`Compactado: ${fmtBytes(r.before)} para ${fmtBytes(r.after)}.`);
    return r;
  } catch (e) {
    ui.res.className = 'pdf-compress-res';
    ctx.dialog.alert('Compactar PDF', String(e.message || e));
    return null;
  } finally { st.running = false; ui.go.disabled = false; }
}

function close() {
  if (S) S.offs.forEach((f) => f());
  S = null;
  if (window.__pdfTools) delete window.__pdfTools.compress;
}

export default { id: 'compress', label: 'Compactar PDF', icon: 'compress', color: '#546E7A', order: 10, open, close };
