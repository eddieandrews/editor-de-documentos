// Ferramenta "Combinar arquivos": junta PDFs, imagens e páginas em branco em um documento (novo ou anexado ao atual).
// Também atende ao botão "Criar PDF" da tela inicial (ctx.launchArg = { action: 'create' }) e exporta utilitários
// compartilhados com organize.js (ícones, intervalo de páginas, página a partir de imagem).
import { h, uid, clone, normalizeImage } from '../util.js';
import { newObj } from '../model.js';
import { pdfjs } from '../pdfjs.js';
import { menu } from '../../menu.js';

// ---------- utilitários compartilhados ----------
const ICONS = {
  rotL: '<path d="M4 9a8 8 0 1 1-1 5"/><path d="M4 4v5h5"/>',
  rotR: '<path d="M20 9a8 8 0 1 0 1 5"/><path d="M20 4v5h-5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  extract: '<path d="M5 4h9l5 5v11H5z"/><path d="M12 17v-6M9.5 13.5 12 11l2.5 2.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  swap: '<path d="M7 4v16M7 4 4 7M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3"/>',
  replace: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  split: '<path d="M12 3v18M4 8l4 4-4 4M20 8l-4 4 4 4"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  chevL: '<path d="m14 6-6 6 6 6"/>',
  chevR: '<path d="m10 6 6 6-6 6"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  blank: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M12 12v6M9 15h6"/>',
  pages: '<rect x="5" y="3" width="11" height="15" rx="1.5"/><path d="M8 21h10a1 1 0 0 0 1-1V7"/>',
  selectAll: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',
  clip: '<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3h6v2M9 12h6M9 16h4"/>',
};
export function ico(name, size = 18) {
  const s = h('span', { class: 'pdf-ico' });
  s.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
  return s;
}

const injected = new Set();
export function injectCss(key, css) {
  if (injected.has(key) || document.getElementById(`css-${key}`)) return;
  injected.add(key);
  const st = document.createElement('style');
  st.id = `css-${key}`; st.textContent = css;
  document.head.append(st);
}
export const fmtBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 1 : 2).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// "1-3, 7, 9-" -> [0,1,2,6,8,...] (índices 0-based, na ordem digitada); vazio = todas; inválido = null
export function parseRange(str, max) {
  const s = String(str || '').trim();
  if (!s) return Array.from({ length: max }, (_, i) => i);
  const out = [];
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(part);
    if (m && (m[1] || m[2])) {
      const a = m[1] ? +m[1] : 1; const b = m[2] ? +m[2] : max;
      if (a < 1 || b > max || a > b) return null;
      for (let i = a; i <= b; i++) out.push(i - 1);
    } else if (/^\d+$/.test(part)) {
      const n = +part;
      if (n < 1 || n > max) return null;
      out.push(n - 1);
    } else return null;
  }
  return out.length ? out : null;
}

export const PAGE_SIZES = { a4: { w: 595.28, h: 841.89 }, letter: { w: 612, h: 792 } };

// página do modelo com a imagem encaixada. size: 'a4' | 'letter' | 'image'
export async function pageFromImage(ctx, dataUrl, size = 'a4') {
  const im = await normalizeImage(dataUrl);
  let w; let hh; let iw; let ih; let x = 0; let y = 0;
  if (size === 'image') {
    w = im.w * 0.75; hh = im.h * 0.75;
    const k = Math.min(1, 842 / Math.max(w, hh));
    w *= k; hh *= k; iw = w; ih = hh;
  } else {
    const base = PAGE_SIZES[size] || PAGE_SIZES.a4;
    const land = im.w > im.h;
    w = land ? base.h : base.w; hh = land ? base.w : base.h;
    const k = Math.min(w / im.w, hh / im.h);
    iw = im.w * k; ih = im.h * k; x = (w - iw) / 2; y = (hh - ih) / 2;
  }
  const page = ctx.newPage(null, 0, { size: { w, h: hh } });
  page.objs.push(newObj('image', { x, y, w: iw, h: ih, data: im.data, opacity: 1, rotation: 0 }));
  return page;
}

export async function blobToPage(ctx, file, size) {
  const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  return pageFromImage(ctx, url, size);
}

// libera o drop no centro: o handler global da janela abriria o PDF solto
export function claimDrop(e) {
  e.stopPropagation();
  document.body.classList.remove('dropping');
  for (let i = 0; i < 6; i++) window.dispatchEvent(new Event('dragleave'));
}
export const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

// abre um PDF (bytes) no pdf.js só para contar páginas e gerar a miniatura da primeira
export async function probePdf(ctx, bytes, name) {
  let password;
  for (;;) {
    let task;
    try {
      task = pdfjs.getDocument({ data: bytes.slice(), password, isEvalSupported: false });
      const pdf = await task.promise;
      const count = pdf.numPages;
      let thumb = null;
      try {
        const pg = await pdf.getPage(1);
        const vp0 = pg.getViewport({ scale: 1 });
        const sc = (200 * (window.devicePixelRatio || 1)) / Math.max(vp0.width, vp0.height);
        const vp = pg.getViewport({ scale: sc });
        thumb = document.createElement('canvas');
        thumb.width = Math.round(vp.width); thumb.height = Math.round(vp.height);
        const g = thumb.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, thumb.width, thumb.height);
        await pg.render({ canvasContext: g, viewport: vp }).promise;
      } catch { /* sem miniatura */ }
      try { await pdf.destroy?.(); } catch { /* ok */ }
      try { task.destroy(); } catch { /* ok */ }
      return { count, thumb, password };
    } catch (e) {
      try { task?.destroy(); } catch { /* ok */ }
      if (e && e.name === 'PasswordException') {
        const pw = await ctx.askPassword(e.code === 2, name);
        if (pw == null) { const c = new Error('cancelado'); c.cancelled = true; throw c; }
        password = pw;
        continue;
      }
      throw e;
    }
  }
}

// ---------- estilo ----------
const CSS = `
.pdf-ico { display: inline-flex; vertical-align: middle; flex: none; }
.pdf-combine-view { height: 100%; display: flex; flex-direction: column; background: var(--canvas); position: relative; }
.pdf-combine-head { display: flex; align-items: center; gap: 10px; padding: 14px 22px 10px; flex: none; }
.pdf-combine-head h2 { margin: 0; font-size: 18px; font-weight: 600; color: #34292d; flex: 1; }
.pdf-combine-head small { color: #7d6e73; }
.pdf-combine-scroll { flex: 1; overflow: auto; padding: 6px 22px 28px; position: relative; }
.pdf-combine-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 18px; position: relative; }
.pdf-combine-card { background: #fff; border: 1px solid #e3d8dc; border-radius: 12px; padding: 10px; display: flex; flex-direction: column; gap: 8px; box-shadow: 0 1px 3px rgba(80,15,35,.08); cursor: grab; transition: box-shadow .15s, transform .15s, opacity .15s; position: relative; }
.pdf-combine-card:hover { box-shadow: 0 6px 18px rgba(80,15,35,.16); }
.pdf-combine-card.drag { opacity: .35; }
.pdf-combine-card.before::before, .pdf-combine-card.after::after { content: ''; position: absolute; top: 6px; bottom: 6px; width: 4px; border-radius: 2px; background: var(--accent); }
.pdf-combine-card.before::before { left: -11px; } .pdf-combine-card.after::after { right: -11px; }
.pdf-combine-thumb { height: 170px; display: grid; place-items: center; background: #f1ecee; border-radius: 8px; overflow: hidden; position: relative; }
.pdf-combine-thumb canvas, .pdf-combine-thumb img { max-width: 100%; max-height: 100%; box-shadow: 0 2px 8px rgba(0,0,0,.25); background: #fff; }
.pdf-combine-thumb .pdf-combine-ph { color: #b9a9ae; }
.pdf-combine-badge { position: absolute; left: 6px; top: 6px; background: var(--accent); color: #fff; font-size: 11px; border-radius: 10px; padding: 1px 8px; }
.pdf-combine-name { font-size: 13px; font-weight: 600; color: #34292d; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pdf-combine-meta { font-size: 12px; color: #7d6e73; display: flex; align-items: center; gap: 6px; }
.pdf-combine-meta .sp { flex: 1; }
.pdf-combine-card .pdf-combine-x { position: absolute; right: 6px; top: 6px; width: 26px; height: 26px; border-radius: 50%; background: rgba(255,255,255,.95); border: 1px solid #e3d8dc; display: grid; place-items: center; color: #6d6064; opacity: 0; transition: opacity .12s; }
.pdf-combine-card:hover .pdf-combine-x { opacity: 1; } .pdf-combine-x:hover { background: var(--accent-soft2); color: var(--accent-dark); }
.pdf-combine-mini { height: 24px; min-width: 24px; padding: 0 6px; border-radius: 6px; display: inline-flex; align-items: center; gap: 3px; color: #5a4e52; font-size: 12px; }
.pdf-combine-mini:hover { background: var(--accent-soft2); color: var(--accent-dark); }
.pdf-combine-range { display: none; }
.pdf-combine-card.open .pdf-combine-range { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #6d6064; }
.pdf-combine-range input { width: 100%; height: 28px; border: 1px solid #cfc4c8; border-radius: 6px; padding: 0 8px; }
.pdf-combine-range input.bad { border-color: #d32f2f; background: #fff3f3; }
.pdf-combine-empty { margin: 40px auto; width: 560px; max-width: 94%; background: #fff; border: 2px dashed #dfc4cc; border-radius: 18px; padding: 34px; text-align: center; color: #5a4e52; }
.pdf-combine-empty h3 { margin: 6px 0 6px; font-size: 20px; color: #34292d; font-weight: 600; }
.pdf-combine-empty p { margin: 0 0 18px; color: #8a7b80; }
.pdf-combine-empty .acts { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.pdf-combine-empty .big { width: 138px; padding: 14px 8px; border: 1px solid #e6dde0; border-radius: 12px; display: flex; flex-direction: column; align-items: center; gap: 8px; font-size: 13px; background: #fff; }
.pdf-combine-empty .big:hover { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-dark); }
.pdf-combine-empty .big .pdf-ico { color: var(--accent); }
.pdf-combine-view.over .pdf-combine-scroll::after { content: 'Solte os arquivos aqui'; position: absolute; inset: 8px; border: 2px dashed var(--accent); border-radius: 14px; background: rgba(164,19,60,.08); display: grid; place-items: center; font-size: 20px; color: var(--accent-dark); font-weight: 600; pointer-events: none; }
.pdf-combine-busy { position: absolute; inset: 0; background: rgba(243,240,241,.8); display: grid; place-items: center; z-index: 5; font-size: 14px; color: var(--accent-dark); }
.pdf-combine-spin { width: 22px; height: 22px; border: 3px solid var(--accent-soft2); border-top-color: var(--accent); border-radius: 50%; animation: pdfcs .8s linear infinite; display: inline-block; vertical-align: middle; margin-right: 8px; }
@keyframes pdfcs { to { transform: rotate(360deg); } }
.pdf-combine-opt { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 3px 0; cursor: pointer; }
.pdf-combine-opt input { accent-color: var(--accent); }
.pdf-combine-opt.dis { opacity: .5; cursor: default; }
.pdf-combine-panel select { height: 30px; border: 1px solid #cfc4c8; border-radius: 6px; padding: 0 6px; background: #fff; }
.pdf-combine-sum { font-size: 13px; color: #34292d; background: var(--accent-soft); border-radius: 8px; padding: 8px 10px; }
.pdf-combine-panel .btn { width: 100%; justify-content: center; display: inline-flex; align-items: center; gap: 6px; }
`;

// ---------- ferramenta ----------
let S = null; // estado da sessão aberta

function open(panel, ctx) {
  injectCss('pdf-combine', CSS);
  const launch = ctx.launchArg; ctx.launchArg = null;
  const st = {
    ctx, entries: [], mode: ctx.S.loaded && !(launch && launch.action === 'create') ? 'append' : 'new', imgSize: 'a4', busy: 0, offs: [], dragId: null,
  };
  S = st;
  if (ctx.S.loaded && st.mode === 'new') addCurrent(st);

  const view = h('div', { class: 'pdf-combine-view' });
  const head = h('div', { class: 'pdf-combine-head' });
  const scroll = h('div', { class: 'pdf-combine-scroll' });
  view.append(head, scroll);
  st.view = view; st.scroll = scroll; st.head = head;
  ctx.setCenterView(view);

  // drop de arquivos do sistema
  view.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); view.classList.add('over'); } });
  view.addEventListener('dragleave', (e) => { if (!view.contains(e.relatedTarget)) view.classList.remove('over'); });
  view.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); claimDrop(e); view.classList.remove('over');
    const files = await Promise.all([...e.dataTransfer.files].map(async (f) => (/\.pdf$/i.test(f.name) || f.type === 'application/pdf'
      ? { name: f.name, data: new Uint8Array(await f.arrayBuffer()) }
      : /^image\//.test(f.type) ? { name: f.name, data: await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); }) } : null)));
    await addFiles(st, files.filter(Boolean));
  });

  // painel esquerdo
  const rMode = (val, label) => {
    const inp = h('input', { type: 'radio', name: 'pdf-combine-mode', value: val });
    inp.checked = st.mode === val;
    inp.addEventListener('change', () => { setMode(st, val); });
    return h('label', { class: `pdf-combine-opt${val === 'append' && !ctx.S.loaded ? ' dis' : ''}` }, inp, label);
  };
  const mkBtn = (cls, icon, label, fn) => { const b = h('button', { class: `btn ${cls}` }, ico(icon), label); b.addEventListener('click', fn); return b; };
  const sizeSel = h('select', {}, h('option', { value: 'a4' }, 'Página A4 (ajustar)'), h('option', { value: 'letter' }, 'Página Carta (ajustar)'), h('option', { value: 'image' }, 'Tamanho da imagem'));
  sizeSel.addEventListener('change', () => { st.imgSize = sizeSel.value; });
  st.sum = h('div', { class: 'pdf-combine-sum' });
  st.goBtn = mkBtn('primary', 'pages', 'Combinar', () => run(st));
  const modeBox = h('div', {}, rMode('new', 'Criar novo documento'), rMode('append', 'Anexar ao documento atual'));
  st.modeBox = modeBox;
  panel.replaceChildren(h('div', { class: 'pdf-combine-panel' },
    h('div', { class: 'tp-sec' }, h('div', { class: 'tp-h' }, 'Arquivos'),
      mkBtn('', 'file', 'Adicionar PDFs...', () => pickFiles(st, 'pdf')),
      mkBtn('', 'image', 'Adicionar imagens...', () => pickFiles(st, 'image')),
      mkBtn('', 'blank', 'Página em branco', () => { addBlank(st); })),
    h('div', { class: 'tp-sec' }, h('div', { class: 'tp-h' }, 'Resultado'), modeBox),
    h('div', { class: 'tp-sec' }, h('div', { class: 'tp-h' }, 'Imagens'), sizeSel),
    h('div', { class: 'tp-sec' }, st.sum, st.goBtn,
      h('p', { class: 'tp-note' }, 'Arraste os cartões para mudar a ordem. Use "Páginas" em cada cartão para escolher um intervalo (ex.: 1-3, 7).')),
  ));
  st.offs.push(ctx.on('open', () => { if (!ctx.S.loaded) return; }));
  render(st);

  window.__pdfTools = window.__pdfTools || {};
  window.__pdfTools.combine = {
    addFiles: (list) => addFiles(st, list), run: (o) => run(st, o), entries: () => st.entries.map((e) => ({ id: e.id, kind: e.kind, name: e.name, count: e.count })),
    setMode: (m) => setMode(st, m), setRange: (i, r) => { st.entries[i].range = r; render(st); },
  };
}

function addCurrent(st) {
  const { ctx } = st;
  const e = { id: uid(), kind: 'current', name: `${ctx.doc.name} (documento atual)`, count: ctx.doc.pages.length, range: '', thumb: null };
  st.entries.unshift(e);
  ctx.renderPage(0, 0.35).then((c) => { e.thumb = c; render(st); }).catch(() => {});
}

function setMode(st, mode) {
  const { ctx } = st;
  if (mode === 'append' && !ctx.S.loaded) { ctx.toast('Abra um documento para anexar.'); render(st); return; }
  st.mode = mode;
  st.entries = st.entries.filter((e) => e.kind !== 'current');
  if (mode === 'new' && ctx.S.loaded) addCurrent(st);
  render(st);
}

async function pickFiles(st, kind) {
  try {
    const r = await st.ctx.call('pdf:pick-files', { title: kind === 'pdf' ? 'Escolher PDFs' : 'Escolher imagens', kind, multi: true });
    if (r && r.length) await addFiles(st, r);
  } catch (e) { st.ctx.dialog.alert('Combinar arquivos', e.message); }
}

function addBlank(st) {
  st.entries.push({ id: uid(), kind: 'blank', name: 'Página em branco', count: 1, range: '', thumb: null });
  render(st);
}

// list: [{ name, data: Uint8Array (pdf) | dataURL (imagem) }]
async function addFiles(st, list) {
  st.busy++; render(st);
  try {
    for (const f of list) {
      try {
        if (typeof f.data === 'string') {
          const im = new Image(); im.src = f.data; await im.decode();
          st.entries.push({ id: uid(), kind: 'image', name: f.name, data: f.data, count: 1, range: '', thumb: null, img: im });
        } else {
          const bytes = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
          const p = await probePdf(st.ctx, bytes, f.name);
          st.entries.push({ id: uid(), kind: 'pdf', name: f.name, bytes, count: p.count, range: '', thumb: p.thumb, password: p.password });
        }
      } catch (e) {
        if (!e.cancelled) st.ctx.dialog.alert('Combinar arquivos', `Não foi possível ler "${f.name}": ${e.message || e}`);
      }
    }
  } finally { st.busy--; render(st); }
}

function selectedPages(e) {
  if (e.kind === 'image' || e.kind === 'blank') return [0];
  return parseRange(e.range, e.count);
}

function render(st) {
  if (S !== st) return;
  const { ctx, scroll, head } = st;
  const list = st.entries;
  const total = list.reduce((a, e) => a + (selectedPages(e)?.length || 0), 0);
  st.sum.textContent = list.length ? `${list.length} ${list.length === 1 ? 'item' : 'itens'} • ${total} ${total === 1 ? 'página' : 'páginas'}` : 'Nenhum arquivo adicionado';
  st.goBtn.disabled = !list.length || !!st.busy;
  st.goBtn.lastChild.textContent = st.mode === 'append' ? 'Anexar ao documento' : 'Combinar';
  for (const r of st.modeBox.querySelectorAll('input')) r.checked = r.value === st.mode;
  head.replaceChildren(h('h2', {}, st.mode === 'append' ? 'Anexar arquivos' : 'Combinar arquivos'), h('small', {}, st.sum.textContent));
  scroll.replaceChildren();
  if (st.busy) scroll.append(h('div', { class: 'pdf-combine-busy' }, h('span', {}, h('span', { class: 'pdf-combine-spin' }), 'Lendo arquivos...')));
  if (!list.length) {
    const big = (icon, label, fn) => { const b = h('button', { class: 'big' }, ico(icon, 30), label); b.addEventListener('click', fn); return b; };
    scroll.append(h('div', { class: 'pdf-combine-empty' }, ico('pages', 40),
      h('h3', {}, ctx.S.loaded || st.mode === 'append' ? 'Adicione arquivos para combinar' : 'Criar um PDF'),
      h('p', {}, 'Escolha ou arraste PDFs e imagens (JPG, PNG). Cada imagem vira uma página.'),
      h('div', { class: 'acts' }, big('file', 'PDFs...', () => pickFiles(st, 'pdf')), big('image', 'Imagens...', () => pickFiles(st, 'image')), big('blank', 'Página em branco', () => addBlank(st)))));
    return;
  }
  const grid = h('div', { class: 'pdf-combine-grid' });
  list.forEach((e, i) => grid.append(card(st, e, i)));
  const add = h('button', { class: 'pdf-combine-card', style: { alignItems: 'center', justifyContent: 'center', minHeight: '230px', cursor: 'pointer', color: 'var(--accent)', borderStyle: 'dashed' } }, ico('plus', 30), h('span', { style: { fontSize: '13px' } }, 'Adicionar arquivos'));
  add.addEventListener('click', (ev) => menu(add, [{ label: 'PDFs...', icon: 'open', run: () => pickFiles(st, 'pdf') }, { label: 'Imagens...', icon: 'image', run: () => pickFiles(st, 'image') }, { label: 'Página em branco', run: () => addBlank(st) }], { x: ev.clientX, y: ev.clientY }));
  grid.append(add);
  scroll.append(grid);
}

function card(st, e, i) {
  const c = h('div', { class: `pdf-combine-card${e.open ? ' open' : ''}`, draggable: 'true', 'data-id': e.id });
  const th = h('div', { class: 'pdf-combine-thumb' });
  if (e.thumb) { const cv = document.createElement('canvas'); cv.width = e.thumb.width; cv.height = e.thumb.height; cv.getContext('2d').drawImage(e.thumb, 0, 0); th.append(cv); } else if (e.kind === 'image' && e.img) { th.append(h('img', { src: e.data, draggable: 'false' })); } else th.append(h('span', { class: 'pdf-combine-ph' }, ico(e.kind === 'blank' ? 'blank' : 'file', 40)));
  th.append(h('span', { class: 'pdf-combine-badge' }, e.kind === 'image' ? 'Imagem' : e.kind === 'blank' ? 'Em branco' : e.kind === 'current' ? 'Atual' : 'PDF'));
  const x = h('button', { class: 'pdf-combine-x', title: 'Remover' }, ico('close', 14));
  x.addEventListener('click', () => { st.entries = st.entries.filter((q) => q !== e); render(st); });
  const sel = selectedPages(e);
  const meta = h('div', { class: 'pdf-combine-meta' }, h('span', {}, e.kind === 'pdf' || e.kind === 'current' ? `${sel ? sel.length : '?'} de ${e.count} pág.` : '1 página'), h('span', { class: 'sp' }));
  const mv = (d, icon, title) => { const b = h('button', { class: 'pdf-combine-mini', title }, ico(icon, 14)); b.addEventListener('click', () => { const j = i + d; if (j < 0 || j >= st.entries.length) return; st.entries.splice(i, 1); st.entries.splice(j, 0, e); render(st); }); return b; };
  if (e.kind === 'pdf' || e.kind === 'current') {
    const pb = h('button', { class: 'pdf-combine-mini', title: 'Escolher intervalo de páginas' }, 'Páginas', ico('chevD', 12));
    pb.addEventListener('click', () => { e.open = !e.open; c.classList.toggle('open', e.open); });
    meta.append(pb);
  }
  meta.append(mv(-1, 'chevL', 'Mover para antes'), mv(1, 'chevR', 'Mover para depois'));
  const rin = h('input', { type: 'text', placeholder: 'ex.: 1-3, 7', value: e.range || '' });
  rin.classList.toggle('bad', !sel);
  rin.addEventListener('input', () => { e.range = rin.value; const s = selectedPages(e); rin.classList.toggle('bad', !s); st.sum.textContent = ''; render2(st); });
  rin.addEventListener('keydown', (ev) => ev.stopPropagation());
  const range = h('div', { class: 'pdf-combine-range' }, rin, h('span', {}, `de ${e.count}`));
  c.append(th, h('div', { class: 'pdf-combine-name', title: e.name }, e.name), meta, range, x);
  // reordenar arrastando
  c.addEventListener('dragstart', (ev) => { st.dragId = e.id; ev.dataTransfer.setData('application/x-pdf-combine', e.id); ev.dataTransfer.effectAllowed = 'move'; setTimeout(() => c.classList.add('drag'), 0); });
  c.addEventListener('dragend', () => { st.dragId = null; st.scroll.querySelectorAll('.drag,.before,.after').forEach((n) => n.classList.remove('drag', 'before', 'after')); });
  c.addEventListener('dragover', (ev) => {
    if (!st.dragId || st.dragId === e.id) return;
    ev.preventDefault();
    const r = c.getBoundingClientRect();
    const after = ev.clientX > r.left + r.width / 2;
    st.scroll.querySelectorAll('.before,.after').forEach((n) => n.classList.remove('before', 'after'));
    c.classList.add(after ? 'after' : 'before');
  });
  c.addEventListener('drop', (ev) => {
    if (!st.dragId || st.dragId === e.id) return;
    ev.preventDefault(); ev.stopPropagation();
    const r = c.getBoundingClientRect();
    const after = ev.clientX > r.left + r.width / 2;
    const mvd = st.entries.find((q) => q.id === st.dragId);
    st.entries = st.entries.filter((q) => q !== mvd);
    const at = st.entries.indexOf(e) + (after ? 1 : 0);
    st.entries.splice(at, 0, mvd);
    st.dragId = null; render(st);
  });
  return c;
}
// atualiza só o resumo (sem recriar o campo que está sendo digitado)
function render2(st) {
  const total = st.entries.reduce((a, e) => a + (selectedPages(e)?.length || 0), 0);
  st.sum.textContent = `${st.entries.length} ${st.entries.length === 1 ? 'item' : 'itens'} • ${total} ${total === 1 ? 'página' : 'páginas'}`;
  st.head.querySelector('small').textContent = st.sum.textContent;
}

async function run(st, { offerSave = true } = {}) {
  const { ctx } = st;
  if (!st.entries.length || st.busy) return null;
  for (const e of st.entries) if (!selectedPages(e)) { ctx.toast(`Intervalo de páginas inválido em "${e.name}".`); return null; }
  const inPlace = ctx.S.loaded && (st.mode === 'append' || st.entries.some((e) => e.kind === 'current'));
  if (ctx.S.loaded && !inPlace && ctx.S.dirty) {
    if (!(await ctx.dialog.confirm('Criar novo documento', 'O documento aberto tem alterações não salvas e será substituído pelo novo. Continuar?', { yes: 'Continuar' }))) return null;
  }
  st.busy++; render(st);
  try {
    const curPages = ctx.doc.pages.slice();
    if (!inPlace) await ctx.newDocument();
    const out = [];
    for (const e of st.entries) {
      const sel = selectedPages(e);
      if (e.kind === 'current') for (const i of sel) out.push(clone(curPages[i]));
      else if (e.kind === 'pdf') { const { src } = await ctx.addSource(e.bytes, { password: e.password }); for (const i of sel) out.push(ctx.newPage(src, i)); } else if (e.kind === 'image') out.push(await pageFromImage(ctx, e.data, st.imgSize));
      else out.push(ctx.newPage(null, 0, { size: { ...PAGE_SIZES[st.imgSize === 'letter' ? 'letter' : 'a4'] } }));
    }
    const final = st.mode === 'append' && inPlace ? [...curPages.map((p) => p), ...out] : out;
    ctx.setPages(final, { label: st.mode === 'append' ? 'Anexar arquivos' : 'Combinar arquivos' });
    if (st.mode === 'new') { ctx.doc.name = 'Combinado'; ctx.doc.path = null; ctx.emit('dirty', true); }
    ctx.S.cur = 0;
    const n = final.length;
    st.entries = [];
    ctx.closeTool();
    ctx.fitTo('width');
    ctx.toast(`${n} páginas no documento.`);
    if (offerSave && await ctx.dialog.confirm('Combinar arquivos', `Documento pronto com ${n} páginas. Deseja salvá-lo agora?`, { yes: 'Salvar...', no: 'Depois' })) await ctx.saveDoc?.(true);
    return n;
  } catch (e) {
    ctx.dialog.alert('Combinar arquivos', String(e.message || e));
    return null;
  } finally { st.busy--; if (S === st) render(st); }
}

function close(ctx) {
  if (S) { S.offs.forEach((f) => f()); }
  S = null;
  ctx?.setCenterView(null);
  if (window.__pdfTools) delete window.__pdfTools.combine;
}

export default { id: 'combine', label: 'Combinar arquivos', icon: 'combine', color: '#43A047', order: 5, open, close };
