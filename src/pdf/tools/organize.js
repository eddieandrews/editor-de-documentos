// Ferramenta "Organizar páginas" (estilo Acrobat): grade grande de miniaturas no centro com barra de ferramentas,
// seleção múltipla, arrastar para reordenar (com marcador de inserção, rolagem automática e animação), girar, excluir,
// extrair, inserir (em branco, de PDF, de imagem/área de transferência), substituir, dividir, duplicar e inverter.
import { h, uid, clone, clamp } from '../util.js';
import { menu, dialog } from '../../menu.js';
import { ico, injectCss, parseRange, pageFromImage, blobToPage, PAGE_SIZES, claimDrop, hasFiles, fmtBytes } from './combine.js';

const CSS = `
.pdf-org-view { height: 100%; display: flex; flex-direction: column; background: var(--canvas); outline: none; position: relative; user-select: none; }
.pdf-org-tb { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 8px 14px; background: #fff; border-bottom: 1px solid var(--line); box-shadow: 0 2px 8px rgba(80,15,35,.06); z-index: 3; }
.pdf-org-tb .sep { width: 1px; height: 24px; background: var(--line); margin: 0 6px; }
.pdf-org-b { height: 32px; padding: 0 10px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: #3d3236; white-space: nowrap; }
.pdf-org-b .pdf-ico { color: #5a4e52; }
.pdf-org-b:hover:not(:disabled) { background: var(--accent-soft2); color: var(--accent-dark); } .pdf-org-b:hover:not(:disabled) .pdf-ico { color: var(--accent); }
.pdf-org-b:disabled { opacity: .38; cursor: default; }
.pdf-org-b.icon { width: 32px; padding: 0; justify-content: center; }
.pdf-org-rng { display: inline-flex; align-items: center; height: 32px; border: 1px solid #cfc4c8; border-radius: 8px; overflow: hidden; background: #fff; }
.pdf-org-rng:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft2); }
.pdf-org-rng input { width: 92px; border: 0; outline: 0; padding: 0 8px; font-size: 13px; background: transparent; }
.pdf-org-rng.bad { border-color: #d32f2f; }
.pdf-org-rng button { height: 100%; padding: 0 9px; font-size: 12px; background: var(--accent-soft); color: var(--accent-dark); border-left: 1px solid #e8cdd5; }
.pdf-org-rng button:hover { background: var(--accent-soft2); }
.pdf-org-zoom { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; color: #7d6e73; font-size: 12px; }
.pdf-org-zoom input { width: 110px; accent-color: var(--accent); }
.pdf-org-stat { font-size: 12.5px; color: #6d6064; margin-left: 10px; min-width: 150px; text-align: right; font-variant-numeric: tabular-nums; }
.pdf-org-scroll { flex: 1; overflow: auto; padding: 18px 26px 60px; position: relative; }
.pdf-org-grid { position: relative; display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--ow) + 28px), 1fr)); gap: 14px 26px; justify-items: center; align-content: start; }
.pdf-org-card { position: relative; padding: 8px 8px 6px; border-radius: 12px; display: flex; flex-direction: column; align-items: center; gap: 6px; cursor: pointer; transition: background .12s; }
.pdf-org-card:hover { background: rgba(255,255,255,.65); }
.pdf-org-card.sel { background: var(--accent-soft2); }
.pdf-org-card.focus .pdf-org-frame { outline: 2px dashed rgba(164,19,60,.5); outline-offset: 3px; }
.pdf-org-card.sel .pdf-org-frame { outline: 3px solid var(--accent); outline-offset: 2px; }
.pdf-org-card.dragging { opacity: .32; }
.pdf-org-box { width: var(--ow); height: calc(var(--ow) * 1.32); display: grid; place-items: center; }
.pdf-org-frame { position: relative; background: #fff; box-shadow: 0 1px 4px rgba(60,10,25,.25), 0 6px 14px rgba(60,10,25,.08); transition: width .25s, height .25s; border-radius: 2px; overflow: hidden; }
.pdf-org-frame canvas { position: absolute; left: 50%; top: 50%; transform-origin: center; transition: transform .28s cubic-bezier(.3,.7,.3,1); pointer-events: none; }
.pdf-org-frame.load::after { content: ''; position: absolute; inset: 0; background: linear-gradient(100deg, #f4eef0 30%, #fff 50%, #f4eef0 70%); background-size: 220% 100%; animation: pdforg-sh 1.2s linear infinite; }
@keyframes pdforg-sh { to { background-position: -220% 0; } }
.pdf-org-num { font-size: 12.5px; color: #4a3f43; display: flex; align-items: center; gap: 5px; }
.pdf-org-num b { font-weight: 600; min-width: 22px; text-align: center; padding: 1px 7px; border-radius: 10px; }
.pdf-org-card.sel .pdf-org-num b { background: var(--accent); color: #fff; }
.pdf-org-num small { color: #8a7b80; }
.pdf-org-acts { position: absolute; top: 14px; right: 14px; display: flex; gap: 3px; padding: 3px; background: rgba(255,255,255,.96); border-radius: 9px; box-shadow: 0 2px 8px rgba(60,10,25,.28); opacity: 0; transform: translateY(-3px); transition: opacity .12s, transform .12s; pointer-events: none; }
.pdf-org-card:hover .pdf-org-acts { opacity: 1; transform: none; pointer-events: auto; }
.pdf-org-acts button { width: 26px; height: 26px; border-radius: 6px; display: grid; place-items: center; color: #4a3f43; }
.pdf-org-acts button:hover { background: var(--accent-soft2); color: var(--accent-dark); }
.pdf-org-add { position: absolute; right: -19px; top: calc(8px + var(--ow) * .66 - 12px); width: 24px; height: 24px; border-radius: 50%; background: var(--accent); color: #fff; display: grid; place-items: center; box-shadow: 0 2px 6px rgba(60,10,25,.4); opacity: 0; transform: scale(.7); transition: opacity .12s, transform .12s; z-index: 2; }
.pdf-org-add.left { right: auto; left: -19px; }
.pdf-org-add:hover { background: var(--accent-hover); transform: scale(1.12) !important; }
.pdf-org-card:hover .pdf-org-add, .pdf-org-add:hover { opacity: 1; transform: scale(1); }
.pdf-org-add .pdf-ico { color: #fff !important; }
.pdf-org-marker { position: absolute; width: 4px; border-radius: 2px; background: var(--accent); box-shadow: 0 0 0 2px rgba(164,19,60,.25); pointer-events: none; z-index: 6; display: none; }
.pdf-org-marker::before, .pdf-org-marker::after { content: ''; position: absolute; left: -4px; width: 12px; height: 4px; border-radius: 2px; background: var(--accent); }
.pdf-org-marker::before { top: 0; } .pdf-org-marker::after { bottom: 0; }
.pdf-org-ghost { position: fixed; z-index: 9999; pointer-events: none; transform: translate(-50%, -50%) rotate(-3deg); filter: drop-shadow(0 10px 18px rgba(60,10,25,.4)); }
.pdf-org-ghost canvas { display: block; border: 1px solid #ddd; background: #fff; }
.pdf-org-ghost .stk { position: absolute; inset: 0; background: #fff; border: 1px solid #ddd; transform: translate(6px, 6px) rotate(3deg); z-index: -1; }
.pdf-org-ghost .cnt { position: absolute; right: -10px; top: -10px; min-width: 24px; height: 24px; border-radius: 12px; background: var(--accent); color: #fff; font-size: 12px; font-weight: 600; display: grid; place-items: center; padding: 0 6px; }
.pdf-org-empty { margin: auto; text-align: center; color: #6d6064; max-width: 360px; }
.pdf-org-empty h3 { margin: 10px 0 6px; color: #34292d; font-weight: 600; }
.pdf-org-over .pdf-org-scroll::after { content: 'Solte para inserir aqui'; position: fixed; left: 50%; bottom: 36px; transform: translateX(-50%); background: var(--accent); color: #fff; padding: 8px 18px; border-radius: 20px; font-size: 13px; box-shadow: 0 6px 20px rgba(60,10,25,.4); pointer-events: none; z-index: 8; }
.pdf-org-busy { position: absolute; inset: 0; background: rgba(243,240,241,.78); display: grid; place-items: center; z-index: 9; color: var(--accent-dark); font-size: 14px; }
`;

const sigOf = (o) => JSON.stringify(o, (k, v) => (k === 'data' && typeof v === 'string' ? v.length : v));
const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

let O = null;

function open(panel, ctx) {
  injectCss('pdf-organize', CSS);
  const st = {
    ctx, cards: new Map(), sel: new Set(), anchor: null, focus: null, W: clamp(ctx.prefs.orgW || 190, 110, 340), labels: null,
    cache: new Map(), queue: [], running: 0, offs: [], drag: null, busy: 0,
  };
  O = st;
  const view = h('div', { class: 'pdf-org-view', tabindex: '0' });
  st.view = view;
  view.style.setProperty('--ow', `${st.W}px`);
  buildToolbar(st);
  st.scroll = h('div', { class: 'pdf-org-scroll' });
  st.grid = h('div', { class: 'pdf-org-grid' });
  st.marker = h('div', { class: 'pdf-org-marker' });
  st.grid.append(st.marker);
  st.scroll.append(st.grid);
  view.append(st.tb, st.scroll);
  ctx.setCenterView(view);

  st.io = new IntersectionObserver((es) => {
    for (const e of es) { const c = st.byEl.get(e.target); if (!c) continue; c.visible = e.isIntersecting; if (c.visible) need(st, c); }
  }, { root: st.scroll, rootMargin: '500px' });
  st.byEl = new Map();

  panel.replaceChildren(h('div', { class: 'tp-sec' }, h('div', { class: 'tp-h' }, 'Organizar páginas'),
    h('p', { class: 'tp-note' }, 'Use a grade no centro para reorganizar o documento. Clique para selecionar (Ctrl e Shift para vários) e arraste as páginas para mudar a ordem.'),
    h('p', { class: 'tp-note' }, 'Atalhos: Ctrl+A seleciona tudo, Delete exclui, setas navegam, Enter abre a página, Ctrl+D duplica, Ctrl+Z desfaz.'),
    h('p', { class: 'tp-note' }, 'Solte arquivos PDF ou imagens entre as páginas para inseri-los ali.'),
    (() => { const b = h('button', { class: 'btn primary', style: { width: '100%' } }, 'Concluir'); b.addEventListener('click', () => ctx.closeTool()); return b; })()));

  st.offs.push(ctx.on('pages', () => sync(st)), ctx.on('open', () => { clearAll(st); loadLabels(st); sync(st); }), ctx.on('close', () => { clearAll(st); sync(st); }));
  bindEvents(st);
  loadLabels(st);
  const cur = ctx.doc.pages[ctx.S.cur];
  if (cur) { st.sel.add(cur); st.anchor = st.focus = cur; }
  sync(st);
  requestAnimationFrame(() => { st.cards.get(cur)?.el.scrollIntoView({ block: 'center' }); view.focus({ preventScroll: true }); });

  window.__pdfTools = window.__pdfTools || {};
  window.__pdfTools.organize = {
    insertFiles: (files, at) => insertFiles(st, files, at), selection: () => selIdx(st), select: (idx) => { st.sel = new Set(idx.map((i) => ctx.doc.pages[i])); refresh(st); },
    thumbsReady: () => [...st.cards.values()].filter((c) => c.canvas).length, cards: () => st.cards.size, doSplit: (g) => doSplit(st, g),
  };
}

// ---------- estado / seleção ----------
const pagesOf = (st) => st.ctx.doc.pages;
const idxOf = (st, p) => pagesOf(st).indexOf(p);
const selIdx = (st) => pagesOf(st).map((p, i) => (st.sel.has(p) ? i : -1)).filter((i) => i >= 0);
const cardAt = (st, i) => st.cards.get(pagesOf(st)[i]);

function clearAll(st) {
  for (const c of st.cards.values()) { c.el.remove(); st.io.unobserve(c.el); st.byEl.delete(c.el); }
  st.cards.clear(); st.sel.clear(); st.anchor = st.focus = null; st.cache.clear(); st.queue.length = 0;
}

function loadLabels(st) {
  st.labels = null;
  const pdf = st.ctx.pdfDoc('main');
  pdf?.getPageLabels?.().then((l) => { if (O === st) { st.labels = l; for (const c of st.cards.values()) setNum(st, c); } }).catch(() => {});
}

function setNum(st, c) {
  const i = idxOf(st, c.page);
  const lb = c.page.src === 'main' ? st.labels?.[c.page.index] : null;
  c.num.replaceChildren(...[h('b', {}, String(i + 1)), lb && lb !== String(i + 1) ? h('small', {}, lb) : null].filter(Boolean));
}

function sync(st) {
  if (O !== st) return;
  const { ctx, grid } = st;
  const pages = pagesOf(st);
  const keep = new Set(pages);
  for (const [p, c] of st.cards) if (!keep.has(p)) { c.el.remove(); st.io.unobserve(c.el); st.byEl.delete(c.el); st.cards.delete(p); st.sel.delete(p); if (st.focus === p) st.focus = null; if (st.anchor === p) st.anchor = null; }
  grid.querySelector('.pdf-org-empty')?.remove();
  if (!ctx.S.loaded || !pages.length) {
    grid.replaceChildren(st.marker, h('div', { class: 'pdf-org-empty' }, ico('pages', 44), h('h3', {}, 'Nenhuma página para organizar'), h('p', {}, 'Abra um PDF para reorganizar, girar, extrair ou inserir páginas.'),
      (() => { const b = h('button', { class: 'btn primary' }, 'Abrir PDF...'); b.addEventListener('click', () => document.querySelector('[data-act=open]')?.click()); return b; })()));
    refresh(st); return;
  }
  pages.forEach((p, i) => {
    let c = st.cards.get(p);
    if (!c) { c = makeCard(st, p); st.cards.set(p, c); st.byEl.set(c.el, c); st.io.observe(c.el); }
    if (grid.children[i + 1] !== c.el) grid.insertBefore(c.el, grid.children[i + 1] || null);
    layoutCard(st, c, i);
    setNum(st, c);
    c.add.classList.toggle('left', false);
  });
  grid.querySelector('.pdf-org-add.left')?.remove();
  const first = st.cards.get(pages[0]);
  if (first) { const lb = h('button', { class: 'pdf-org-add left', title: 'Inserir antes da primeira página' }, ico('plus', 14)); lb.addEventListener('click', (e) => { e.stopPropagation(); insertMenu(st, lb, 0); }); first.el.append(lb); }
  if (!st.focus || !st.cards.has(st.focus)) st.focus = [...st.sel][0] || pages[0];
  refresh(st);
}

function layoutCard(st, c, i) {
  const ps = st.ctx.pageSize(i);
  const W = st.W; const H = W * 1.32;
  const k = Math.min(W / ps.rw, H / ps.rh);
  c.k = k;
  c.frame.style.width = `${Math.round(ps.rw * k)}px`; c.frame.style.height = `${Math.round(ps.rh * k)}px`;
  if (c.canvas) {
    c.canvas.style.width = `${ps.w * k}px`; c.canvas.style.height = `${ps.h * k}px`;
    c.canvas.style.transform = `translate(-50%,-50%) rotate(${c.page.rotate || 0}deg)`;
  }
  if (!c.canvas || c.sig !== pageSig(st, c.page) || c.res < ps.w * k * (window.devicePixelRatio || 1) * 0.8) { c.frame.classList.toggle('load', !c.canvas); if (c.visible) need(st, c); }
}

const pageSig = (st, p) => `${p.src}|${p.index}|${p.size ? `${p.size.w}x${p.size.h}` : ''}|${sigOf(p.objs)}|${st.ctx.S.gen}`;

function makeCard(st, p) {
  const { ctx } = st;
  const frame = h('div', { class: 'pdf-org-frame load' });
  const num = h('div', { class: 'pdf-org-num' });
  const mk = (icon, title, fn) => { const b = h('button', { title, 'data-op': icon }, ico(icon, 16)); b.addEventListener('pointerdown', (e) => e.stopPropagation()); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return b; };
  const target = () => (st.sel.has(p) && st.sel.size > 1 ? selIdx(st) : [idxOf(st, p)]);
  const acts = h('div', { class: 'pdf-org-acts' },
    mk('rotL', 'Girar à esquerda', () => ctx.rotatePages(target(), -90)),
    mk('rotR', 'Girar à direita', () => ctx.rotatePages(target(), 90)),
    mk('copy', 'Duplicar', () => duplicate(st, target())),
    mk('trash', 'Excluir', () => removePages(st, target())));
  const add = h('button', { class: 'pdf-org-add', title: 'Inserir páginas depois desta' }, ico('plus', 14));
  add.addEventListener('pointerdown', (e) => e.stopPropagation());
  add.addEventListener('click', (e) => { e.stopPropagation(); insertMenu(st, add, idxOf(st, p) + 1); });
  const el = h('div', { class: 'pdf-org-card', role: 'option' }, h('div', { class: 'pdf-org-box' }, frame), num, acts, add);
  const c = { page: p, el, frame, num, add, canvas: null, sig: null, res: 0, visible: false, k: 1 };
  el.addEventListener('pointerdown', (e) => cardDown(st, c, e));
  el.addEventListener('dblclick', () => openPage(st, idxOf(st, p)));
  // miniatura imediata a partir do cache
  const hit = st.cache.get(pageSig(st, p));
  if (hit) paintCard(st, c, hit.canvas, hit.sig);
  return c;
}

// ---------- miniaturas ----------
function need(st, c) {
  if (st.queue.includes(c)) return;
  const i = idxOf(st, c.page);
  if (i < 0) return;
  const ps = st.ctx.pageSize(i);
  const px = ps.w * c.k * (window.devicePixelRatio || 1);
  if (c.canvas && c.sig === pageSig(st, c.page) && c.res >= px * 0.8) return;
  st.queue.push(c);
  pump(st);
}
async function pump(st) {
  while (st.running < 2 && st.queue.length) {
    const c = st.queue.shift();
    if (O !== st || !st.cards.has(c.page)) continue;
    st.running++;
    (async () => {
      try {
        const i = idxOf(st, c.page);
        if (i < 0) return;
        const ps = st.ctx.pageSize(i);
        const scale = Math.min(2.5, Math.max(0.1, (ps.w * c.k * (window.devicePixelRatio || 1)) / ps.w));
        const sig = pageSig(st, c.page);
        const cv = await st.ctx.renderPage(i, scale, { rotate: 0 });
        st.cache.set(sig, { canvas: cv, sig });
        if (st.cache.size > 400) st.cache.delete(st.cache.keys().next().value);
        if (O === st && st.cards.has(c.page)) paintCard(st, c, cv, sig);
      } catch (e) { console.warn('miniatura', e); } finally { st.running--; pump(st); }
    })();
  }
}
function paintCard(st, c, src, sig) {
  const cv = document.createElement('canvas');
  cv.width = src.width; cv.height = src.height;
  cv.getContext('2d').drawImage(src, 0, 0);
  if (c.canvas) c.canvas.remove();
  c.canvas = cv; c.sig = sig; c.res = src.width;
  c.frame.classList.remove('load');
  c.frame.append(cv);
  const i = idxOf(st, c.page);
  if (i >= 0) layoutCard(st, c, i);
}

// ---------- seleção e teclado ----------
function refresh(st) {
  for (const [p, c] of st.cards) { c.el.classList.toggle('sel', st.sel.has(p)); c.el.classList.toggle('focus', st.focus === p && st.view.matches(':focus-within')); c.el.setAttribute('aria-selected', st.sel.has(p)); }
  const n = pagesOf(st).length; const s = st.sel.size;
  st.stat.textContent = `${plural(n, 'página', 'páginas')}${s ? ` • ${plural(s, 'selecionada', 'selecionadas')}` : ''}`;
  const has = s > 0; const loaded = n > 0;
  for (const b of st.needSel) b.disabled = !has;
  for (const b of st.needDoc) b.disabled = !loaded;
  const hh = st.ctx.history();
  st.undoB.disabled = !hh.canUndo; st.redoB.disabled = !hh.canRedo;
}
function setSel(st, pages, focus) {
  st.sel = new Set(pages);
  if (focus) st.focus = focus;
  refresh(st);
}
function selectAll(st) { setSel(st, pagesOf(st)); }
function selectRange(st, a, b) { const p = pagesOf(st); const [x, y] = [Math.min(a, b), Math.max(a, b)]; setSel(st, p.slice(x, y + 1)); }
function cols(st) {
  const first = st.grid.querySelector('.pdf-org-card'); if (!first) return 1;
  const top = first.offsetTop; let n = 0;
  for (const el of st.grid.querySelectorAll('.pdf-org-card')) { if (el.offsetTop === top) n++; else break; }
  return Math.max(1, n);
}
function openPage(st, i) { const { ctx } = st; ctx.S.cur = clamp(i, 0, pagesOf(st).length - 1); ctx.closeTool(); }

function bindEvents(st) {
  const { view, ctx } = st;
  view.addEventListener('focusin', () => refresh(st));
  view.addEventListener('focusout', () => refresh(st));
  view.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pdf-org-card, .pdf-org-tb')) { setSel(st, []); view.focus({ preventScroll: true }); } });
  view.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const mod = e.ctrlKey || e.metaKey; const k = e.key;
    const pages = pagesOf(st); const n = pages.length;
    if (!n) return;
    const fi = Math.max(0, idxOf(st, st.focus));
    const go = (j) => {
      j = clamp(j, 0, n - 1);
      const p = pages[j];
      if (e.shiftKey) { selectRange(st, idxOf(st, st.anchor || st.focus), j); st.focus = p; } else { st.anchor = p; setSel(st, [p], p); }
      st.focus = p; refresh(st);
      st.cards.get(p)?.el.scrollIntoView({ block: 'nearest' });
    };
    if (mod && k.toLowerCase() === 'a') { e.preventDefault(); selectAll(st); return; }
    if (mod && k.toLowerCase() === 'd') { e.preventDefault(); if (st.sel.size) duplicate(st, selIdx(st)); return; }
    if (mod) return;
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); if (st.sel.size) removePages(st, selIdx(st)); } else if (k === 'ArrowRight') { e.preventDefault(); go(fi + 1); } else if (k === 'ArrowLeft') { e.preventDefault(); go(fi - 1); } else if (k === 'ArrowDown') { e.preventDefault(); go(fi + cols(st)); } else if (k === 'ArrowUp') { e.preventDefault(); go(fi - cols(st)); } else if (k === 'Home') { e.preventDefault(); go(0); } else if (k === 'End') { e.preventDefault(); go(n - 1); } else if (k === 'Enter') { e.preventDefault(); openPage(st, fi); } else if (k === 'Escape') { setSel(st, []); } else if (k === ' ') { e.preventDefault(); const p = pages[fi]; const s = new Set(st.sel); if (s.has(p)) s.delete(p); else s.add(p); setSel(st, s); st.anchor = p; }
  });
  view.addEventListener('paste', async (e) => {
    if (e.target.tagName === 'INPUT') return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    e.stopPropagation();
    if (!item) return;
    e.preventDefault();
    const pg = await blobToPage(ctx, item.getAsFile(), 'a4');
    insertPages(st, [pg], defaultAt(st), 'Inserir imagem');
  });
  // arrastar arquivos do sistema para dentro da grade
  st.scroll.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); view.classList.add('pdf-org-over');
    showMarker(st, computeIns(st, e.clientX, e.clientY));
  });
  st.scroll.addEventListener('dragleave', (e) => { if (!st.scroll.contains(e.relatedTarget)) { view.classList.remove('pdf-org-over'); st.marker.style.display = 'none'; } });
  st.scroll.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); claimDrop(e); view.classList.remove('pdf-org-over');
    const ins = computeIns(st, e.clientX, e.clientY);
    st.marker.style.display = 'none';
    const files = await Promise.all([...e.dataTransfer.files].map(async (f) => (/\.pdf$/i.test(f.name) || f.type === 'application/pdf'
      ? { name: f.name, data: new Uint8Array(await f.arrayBuffer()) }
      : /^image\//.test(f.type) ? { name: f.name, data: await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); }) } : null)));
    await insertFiles(st, files.filter(Boolean), ins ? ins.at : pagesOf(st).length);
  });
}

// ---------- arrastar para reordenar ----------
function cardDown(st, c, e) {
  if (e.button !== 0) return;
  const p = c.page;
  st.view.focus({ preventScroll: true });
  let collapse = false;
  if (e.ctrlKey || e.metaKey) { const s = new Set(st.sel); if (s.has(p)) s.delete(p); else s.add(p); setSel(st, s, p); st.anchor = p; } else if (e.shiftKey) { selectRange(st, idxOf(st, st.anchor || p), idxOf(st, p)); st.focus = p; refresh(st); } else {
    if (!st.sel.has(p)) { setSel(st, [p], p); } else collapse = true;
    st.anchor = p; st.focus = p; refresh(st);
  }
  if (!st.sel.has(p)) return;
  const d = { x0: e.clientX, y0: e.clientY, active: false, collapse, p, x: e.clientX, y: e.clientY, raf: 0 };
  st.drag = d;
  const move = (ev) => {
    d.x = ev.clientX; d.y = ev.clientY;
    if (!d.active) { if (Math.hypot(d.x - d.x0, d.y - d.y0) < 6) return; startDrag(st, d); }
    ghostAt(d); showMarker(st, computeIns(st, d.x, d.y));
  };
  const up = (ev) => {
    document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('keydown', key, true);
    st.drag = null;
    if (!d.active) { if (d.collapse) setSel(st, [p], p); return; }
    endDrag(st, d, ev.type === 'pointerup' ? computeIns(st, ev.clientX, ev.clientY) : null);
  };
  const key = (ev) => { if (ev.key === 'Escape' && d.active) { ev.stopPropagation(); up({ type: 'cancel' }); } };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('keydown', key, true);
}
function startDrag(st, d) {
  d.active = true;
  d.D = pagesOf(st).filter((p) => st.sel.has(p));
  const src = st.cards.get(d.p)?.canvas;
  const g = h('div', { class: 'pdf-org-ghost' });
  if (src) { const cv = document.createElement('canvas'); const k = 96 / Math.max(src.width, src.height); cv.width = Math.round(src.width * k); cv.height = Math.round(src.height * k); cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height); g.append(cv); }
  else g.style.cssText += 'width:70px;height:96px;background:#fff';
  if (d.D.length > 1) g.append(h('div', { class: 'stk' }), h('div', { class: 'cnt' }, String(d.D.length)));
  document.body.append(g); d.ghost = g;
  for (const p of d.D) st.cards.get(p)?.el.classList.add('dragging');
  const loop = () => {
    if (!st.drag || !d.active) return;
    const r = st.scroll.getBoundingClientRect();
    const edge = 70;
    let v = 0;
    if (d.y < r.top + edge) v = -((r.top + edge - d.y) / edge) * 22; else if (d.y > r.bottom - edge) v = ((d.y - (r.bottom - edge)) / edge) * 22;
    if (v) { st.scroll.scrollTop += v; showMarker(st, computeIns(st, d.x, d.y)); }
    d.raf = requestAnimationFrame(loop);
  };
  d.raf = requestAnimationFrame(loop);
}
function ghostAt(d) { if (d.ghost) { d.ghost.style.left = `${d.x}px`; d.ghost.style.top = `${d.y}px`; } }
function endDrag(st, d, ins) {
  cancelAnimationFrame(d.raf);
  d.ghost?.remove();
  st.marker.style.display = 'none';
  for (const c of st.cards.values()) c.el.classList.remove('dragging');
  if (!ins) return;
  moveBlock(st, d.D, ins.at);
}

// índice de inserção (0..n, no documento inteiro) mais próximo do ponteiro
function computeIns(st, x, y) {
  const pages = pagesOf(st);
  if (!pages.length) return null;
  let best = null;
  pages.forEach((p, i) => {
    const el = st.cards.get(p)?.el; if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    const dist = dx * dx + dy * dy * 4;
    if (!best || dist < best.dist) best = { dist, i, r, after: x > r.left + r.width / 2 };
  });
  return { at: best.i + (best.after ? 1 : 0), rect: best.r, after: best.after };
}
function showMarker(st, ins) {
  if (!ins) { st.marker.style.display = 'none'; return; }
  const g = st.grid.getBoundingClientRect();
  const r = ins.rect;
  const box = st.grid.querySelector('.pdf-org-frame')?.getBoundingClientRect();
  const top = r.top + 4; const hgt = r.height - 8;
  st.marker.style.display = 'block';
  st.marker.style.left = `${(ins.after ? r.right + 5 : r.left - 9) - g.left}px`;
  st.marker.style.top = `${top - g.top}px`; st.marker.style.height = `${hgt}px`;
  void box;
}
function moveBlock(st, D, at) {
  const { ctx } = st;
  const pages = pagesOf(st);
  const dset = new Set(D);
  let r = 0;
  for (let i = 0; i < at; i++) if (!dset.has(pages[i])) r++;
  const rest = pages.filter((p) => !dset.has(p));
  rest.splice(r, 0, ...D);
  if (rest.every((p, i) => p === pages[i])) return;
  const before = new Map();
  for (const [p, c] of st.cards) before.set(p, c.el.getBoundingClientRect());
  ctx.setPages(rest, { label: D.length > 1 ? 'Mover páginas' : 'Mover página' });
  flip(st, before);
}
// animação FLIP: cada cartão desliza da posição antiga para a nova
function flip(st, before) {
  const moved = [];
  for (const [p, c] of st.cards) {
    const b = before.get(p); if (!b) continue;
    const a = c.el.getBoundingClientRect();
    const dx = b.left - a.left; const dy = b.top - a.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    c.el.style.transition = 'none'; c.el.style.translate = `${dx}px ${dy}px`; moved.push(c);
  }
  if (!moved.length) return;
  void st.grid.offsetWidth;
  for (const c of moved) { c.el.style.transition = 'translate .3s cubic-bezier(.25,.8,.3,1), background .12s'; c.el.style.translate = '0 0'; }
  setTimeout(() => { for (const c of moved) { c.el.style.transition = ''; c.el.style.translate = ''; } }, 360);
}

// ---------- operações ----------
const defaultAt = (st) => { const s = selIdx(st); return s.length ? s[s.length - 1] + 1 : pagesOf(st).length; };

function insertPages(st, list, at, label) {
  const { ctx } = st;
  const pages = pagesOf(st);
  at = clamp(at, 0, pages.length);
  ctx.setPages([...pages.slice(0, at), ...list, ...pages.slice(at)], { label });
  setSel(st, list, list[0]);
  st.anchor = list[0];
  requestAnimationFrame(() => st.cards.get(list[0])?.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
}

function removePages(st, idx) {
  const { ctx } = st;
  if (!idx.length) return;
  const pages = pagesOf(st);
  if (idx.length >= pages.length) { ctx.toast('O documento precisa ter pelo menos uma página.'); return; }
  const first = Math.min(...idx);
  const gone = new Set(idx);
  ctx.setPages(pages.filter((_, i) => !gone.has(i)), { label: idx.length > 1 ? 'Excluir páginas' : 'Excluir página' });
  const np = pagesOf(st)[Math.min(first, pagesOf(st).length - 1)];
  st.anchor = np; setSel(st, [np], np);
}

function duplicate(st, idx) {
  const { ctx } = st;
  if (!idx.length) return;
  const pages = pagesOf(st);
  const set = new Set(idx);
  const copies = [];
  const out = [];
  pages.forEach((p, i) => {
    out.push(p);
    if (set.has(i)) { const c = clone(p); for (const o of c.objs) o.id = uid(); copies.push(c); out.push(c); }
  });
  ctx.setPages(out, { label: 'Duplicar páginas' });
  setSel(st, copies, copies[0]);
}

function reverse(st) {
  const { ctx } = st;
  const pages = pagesOf(st).slice();
  let idx = selIdx(st);
  if (idx.length < 2) idx = pages.map((_, i) => i);
  const vals = idx.map((i) => pages[i]).reverse();
  idx.forEach((i, k) => { pages[i] = vals[k]; });
  const before = new Map();
  for (const [p, c] of st.cards) before.set(p, c.el.getBoundingClientRect());
  ctx.setPages(pages, { label: 'Inverter ordem' });
  flip(st, before);
}

function askRange(st, title, text, max, def) {
  return new Promise((res) => {
    const inp = h('input', { type: 'text', value: def || '', placeholder: 'ex.: 1-3, 7' });
    const msg = h('div', { style: { color: '#d32f2f', fontSize: '12px', minHeight: '16px' } });
    dialog({
      title, width: 420,
      body: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', lineHeight: 1.45 } }, h('div', {}, text), inp, msg),
      buttons: [{ label: 'Cancelar', cancel: true, run: () => res(null) }, { label: 'OK', primary: true, run: () => { const r = parseRange(inp.value, max); if (!r) { msg.textContent = `Intervalo inválido (1 a ${max}).`; return false; } res(r); } }],
    });
  });
}

async function pickPdf(st, multi) {
  try { return await st.ctx.call('pdf:pick-files', { title: 'Escolher PDF', kind: 'pdf', multi }); } catch (e) { st.ctx.dialog.alert('Organizar páginas', e.message); return []; }
}

function busy(st, on) { st.busy += on ? 1 : -1; st.view.querySelector('.pdf-org-busy')?.remove(); if (st.busy > 0) st.view.append(h('div', { class: 'pdf-org-busy' }, 'Processando...')); }

// files: [{ name, data: Uint8Array | dataURL }]; ranges: opcional { [nome]: indices }
async function insertFiles(st, files, at, { ask = false } = {}) {
  const { ctx } = st;
  const out = [];
  busy(st, true);
  try {
    for (const f of files) {
      try {
        if (typeof f.data === 'string') { out.push(await pageFromImage(ctx, f.data, 'a4')); continue; }
        const { src, count } = await ctx.addSource(f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data));
        let idx = Array.from({ length: count }, (_, i) => i);
        if (ask && files.length === 1 && count > 1) { busy(st, false); idx = await askRange(st, 'Inserir páginas', `"${f.name}" tem ${count} páginas. Quais deseja inserir?`, count, `1-${count}`); busy(st, true); if (!idx) return; }
        for (const i of idx) out.push(ctx.newPage(src, i));
      } catch (e) { if (!e.cancelled) ctx.dialog.alert('Inserir páginas', `Não foi possível ler "${f.name}": ${e.message || e}`); }
    }
  } finally { busy(st, false); }
  if (out.length) insertPages(st, out, at, out.length > 1 ? 'Inserir páginas' : 'Inserir página');
  return out.length;
}

function insertMenu(st, anchor, at) {
  const { ctx } = st;
  const ref = pagesOf(st)[clamp(at - 1, 0, pagesOf(st).length - 1)];
  const blank = (size) => () => {
    const i = pagesOf(st).indexOf(ref);
    const sz = size ? { ...PAGE_SIZES[size] } : (() => { const b = ctx.pageSize(Math.max(0, i)); return { w: b.rw, h: b.rh }; })();
    insertPages(st, [ctx.newPage(null, 0, { size: sz })], at, 'Inserir página em branco');
  };
  menu(anchor, [
    { head: 'Página em branco' },
    { label: 'A4', run: blank('a4') }, { label: 'Carta', run: blank('letter') }, { label: 'Mesmo tamanho da página atual', run: blank(null) },
    '-',
    { label: 'De arquivo PDF...', run: async () => { const f = await pickPdf(st, true); if (f?.length) await insertFiles(st, f, at, { ask: true }); } },
    { label: 'De imagem...', icon: 'image', run: async () => { try { const f = await ctx.call('pdf:pick-files', { title: 'Escolher imagens', kind: 'image', multi: true }); if (f?.length) await insertFiles(st, f, at); } catch (e) { ctx.dialog.alert('Inserir imagem', e.message); } } },
    { label: 'Imagem da área de transferência', run: () => clipImage(st, at) },
  ]);
}
async function clipImage(st, at) {
  try {
    const items = await navigator.clipboard.read();
    for (const it of items) {
      const t = it.types.find((x) => x.startsWith('image/'));
      if (t) { const pg = await blobToPage(st.ctx, await it.getType(t), 'a4'); insertPages(st, [pg], at, 'Inserir imagem'); return; }
    }
    st.ctx.toast('Não há imagem na área de transferência.');
  } catch { st.ctx.toast('Não foi possível ler a área de transferência.'); }
}

async function replacePages(st) {
  const { ctx } = st;
  const idx = selIdx(st);
  if (!idx.length) { ctx.toast('Selecione as páginas que serão substituídas.'); return; }
  const f = (await pickPdf(st, false))[0];
  if (!f) return;
  let info;
  try { info = await ctx.addSource(f.data); } catch (e) { if (!e.cancelled) ctx.dialog.alert('Substituir páginas', e.message); return; }
  const take = await askRange(st, 'Substituir páginas', `Substituir ${plural(idx.length, 'página selecionada', 'páginas selecionadas')} (${idx.map((i) => i + 1).join(', ')}) por quais páginas de "${f.name}" (${info.count})?`, info.count, `1-${Math.min(info.count, idx.length)}`);
  if (!take) return;
  const pages = pagesOf(st);
  const first = idx[0];
  const gone = new Set(idx);
  const news = take.map((i) => ctx.newPage(info.src, i));
  const rest = pages.filter((_, i) => !gone.has(i));
  const pos = pages.slice(0, first).filter((_, i) => !gone.has(i)).length;
  ctx.setPages([...rest.slice(0, pos), ...news, ...rest.slice(pos)], { label: 'Substituir páginas' });
  setSel(st, news, news[0]);
}

async function extract(st) {
  const { ctx } = st;
  const idx = selIdx(st);
  const pages = idx.length ? idx : pagesOf(st).map((_, i) => i);
  const each = h('input', { type: 'checkbox' }); const del = h('input', { type: 'checkbox' });
  const row = (i, t) => h('label', { class: 'pdf-combine-opt' }, i, t);
  const ok = await new Promise((res) => dialog({
    title: 'Extrair páginas', width: 420,
    body: h('div', { style: { lineHeight: 1.5 } }, h('div', {}, `Extrair ${plural(pages.length, 'página', 'páginas')}${idx.length ? ' selecionadas' : ' (todo o documento)'} para um novo arquivo.`),
      pages.length > 1 ? row(each, 'Um arquivo para cada página') : null, idx.length && idx.length < pagesOf(st).length ? row(del, 'Excluir as páginas do documento depois de extrair') : null),
    buttons: [{ label: 'Cancelar', cancel: true, run: () => res(false) }, { label: 'Extrair', primary: true, run: () => res(true) }],
  }));
  if (!ok) return;
  busy(st, true);
  try {
    const r = await ctx.call('pdf:extract', { doc: await ctx.buildDoc(), pages, each: each.checked });
    if (r) { ctx.toast(r.paths.length > 1 ? `${r.paths.length} arquivos extraídos.` : 'Páginas extraídas.'); if (del.checked) removePages(st, idx); }
  } catch (e) { ctx.dialog.alert('Extrair páginas', e.message); } finally { busy(st, false); }
}

// ---------- dividir ----------
async function bookmarkGroups(st) {
  const { ctx } = st;
  const pdf = ctx.pdfDoc('main');
  const out = pdf ? await pdf.getOutline().catch(() => null) : null;
  if (!out || !out.length) return null;
  const starts = [];
  for (const n of out) {
    try {
      const d = typeof n.dest === 'string' ? await pdf.getDestination(n.dest) : n.dest;
      if (!d) continue;
      const pi = typeof d[0] === 'object' ? await pdf.getPageIndex(d[0]) : d[0];
      const at = pagesOf(st).findIndex((p) => p.src === 'main' && p.index === pi);
      if (at >= 0) starts.push({ at, title: n.title || 'Parte' });
    } catch { /* destino inválido */ }
  }
  starts.sort((a, b) => a.at - b.at);
  const uniq = starts.filter((s, i) => i === 0 || s.at !== starts[i - 1].at);
  if (!uniq.length) return null;
  if (uniq[0].at > 0) uniq.unshift({ at: 0, title: 'Início' });
  const n = pagesOf(st).length;
  return uniq.map((s, i) => ({ idx: Array.from({ length: (uniq[i + 1]?.at ?? n) - s.at }, (_, k) => s.at + k), title: s.title }));
}

async function doSplit(st, groups) {
  const { ctx } = st;
  if (!groups || groups.length < 1) return null;
  busy(st, true);
  try {
    const doc = await ctx.buildDoc();
    const files = [];
    const w = String(groups.length).length;
    for (let k = 0; k < groups.length; k++) {
      const g = groups[k];
      const bytes = await ctx.call('pdf:build', { doc: { ...doc, pages: g.idx.map((i) => doc.pages[i]) }, options: {} });
      const title = g.title ? `-${String(g.title).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 40)}` : '';
      files.push({ name: `${doc.name || 'Documento'}-parte-${String(k + 1).padStart(w, '0')}${title}.pdf`, data: `data:application/pdf;base64,${toB64(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))}` });
    }
    const r = await ctx.call('pdf:save-images', { files });
    if (r) ctx.toast(`${plural(r.count, 'arquivo criado', 'arquivos criados')}.`);
    return r;
  } catch (e) { ctx.dialog.alert('Dividir documento', e.message); return null; } finally { busy(st, false); }
}

function splitMenu(st, anchor) {
  const { ctx } = st;
  const n = pagesOf(st).length;
  menu(anchor, [
    { label: 'A cada N páginas...', run: async () => {
      const v = await ctx.dialog.prompt('Dividir documento', 'Número de páginas por arquivo:', '1');
      const k = parseInt(v, 10);
      if (!k || k < 1) return;
      const groups = []; for (let i = 0; i < n; i += k) groups.push({ idx: Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j) });
      await doSplit(st, groups);
    } },
    { label: 'Por marcadores de nível superior', run: async () => { const g = await bookmarkGroups(st); if (!g) { ctx.toast('Este documento não tem marcadores utilizáveis.'); return; } await doSplit(st, g); } },
    { label: 'Por tamanho máximo do arquivo...', run: async () => {
      const v = await ctx.dialog.prompt('Dividir documento', 'Tamanho máximo de cada arquivo (MB):', '5');
      const mb = parseFloat(String(v).replace(',', '.'));
      if (!mb || mb <= 0) return;
      busy(st, true);
      try {
        const doc = await ctx.buildDoc();
        const sizes = [];
        for (let i = 0; i < n; i++) { const b = await ctx.call('pdf:build', { doc: { ...doc, pages: [doc.pages[i]] }, options: {} }); sizes.push(b.length); }
        const max = mb * 1048576; const groups = []; let cur = []; let sum = 0;
        sizes.forEach((s, i) => { if (cur.length && sum + s > max) { groups.push({ idx: cur }); cur = []; sum = 0; } cur.push(i); sum += s; });
        if (cur.length) groups.push({ idx: cur });
        busy(st, false);
        ctx.toast(`Dividindo em ${plural(groups.length, 'arquivo', 'arquivos')} (máx. ${fmtBytes(max)}, estimativa).`);
        await doSplit(st, groups);
      } catch (e) { busy(st, false); ctx.dialog.alert('Dividir documento', e.message); }
    } },
  ]);
}

// ---------- barra de ferramentas ----------
function buildToolbar(st) {
  const { ctx } = st;
  st.needSel = []; st.needDoc = [];
  const b = (icon, label, title, fn, { sel = false, icon: iconOnly = false, caret = false } = {}) => {
    const el = h('button', { class: `pdf-org-b${iconOnly ? ' icon' : ''}`, title: title || label, 'data-op': icon }, ico(icon), iconOnly ? null : label, caret ? ico('chevD', 12) : null);
    el.addEventListener('click', (e) => fn(el, e));
    (sel ? st.needSel : st.needDoc).push(el);
    return el;
  };
  const sep = () => h('span', { class: 'sep' });
  const inp = h('input', { type: 'text', placeholder: 'ex.: 1-3, 7', title: 'Selecionar um intervalo de páginas' });
  const rng = h('span', { class: 'pdf-org-rng' }, inp, h('button', { title: 'Selecionar intervalo' }, 'Selecionar'));
  const apply = () => { const r = parseRange(inp.value, pagesOf(st).length); rng.classList.toggle('bad', !r); if (r) { setSel(st, r.map((i) => pagesOf(st)[i]), pagesOf(st)[r[0]]); st.anchor = pagesOf(st)[r[0]]; } };
  rng.querySelector('button').addEventListener('click', apply);
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') apply(); });
  inp.addEventListener('input', () => rng.classList.remove('bad'));
  const zoom = h('input', { type: 'range', min: 110, max: 340, step: 10, value: st.W });
  zoom.addEventListener('input', () => {
    st.W = +zoom.value; st.view.style.setProperty('--ow', `${st.W}px`); ctx.prefs.orgW = st.W; ctx.savePrefs();
    pagesOf(st).forEach((p, i) => { const c = st.cards.get(p); if (c) layoutCard(st, c, i); });
    clearTimeout(st.zt); st.zt = setTimeout(() => { for (const c of st.cards.values()) if (c.visible) need(st, c); }, 220);
  });
  st.undoB = b('undo', '', 'Desfazer (Ctrl+Z)', () => ctx.undo(), { icon: true });
  st.redoB = b('redo', '', 'Refazer (Ctrl+Y)', () => ctx.redo(), { icon: true });
  st.stat = h('span', { class: 'pdf-org-stat' });
  st.tb = h('div', { class: 'pdf-org-tb' },
    b('selectAll', 'Selecionar tudo', 'Selecionar todas as páginas (Ctrl+A)', () => selectAll(st)), rng, sep(),
    b('rotL', '', 'Girar à esquerda', () => ctx.rotatePages(selIdx(st), -90), { sel: true, icon: true }),
    b('rotR', '', 'Girar à direita', () => ctx.rotatePages(selIdx(st), 90), { sel: true, icon: true }),
    b('trash', 'Excluir', 'Excluir páginas selecionadas (Delete)', () => removePages(st, selIdx(st)), { sel: true }),
    b('extract', 'Extrair', 'Extrair páginas para um novo PDF', () => extract(st)), sep(),
    b('plus', 'Inserir', 'Inserir páginas', (el) => insertMenu(st, el, defaultAt(st)), { caret: true }),
    b('replace', 'Substituir', 'Substituir páginas selecionadas por páginas de outro PDF', () => replacePages(st), { sel: true }),
    b('split', 'Dividir', 'Dividir o documento em vários arquivos', (el) => splitMenu(st, el), { caret: true }),
    b('copy', 'Duplicar', 'Duplicar páginas selecionadas (Ctrl+D)', () => duplicate(st, selIdx(st)), { sel: true }),
    b('swap', 'Inverter', 'Inverter a ordem (das selecionadas, ou de todas)', () => reverse(st)), sep(),
    st.undoB, st.redoB,
    h('span', { class: 'pdf-org-zoom' }, ico('pages', 14), zoom, ico('pages', 20)), st.stat);
}

function close(ctx) {
  const st = O;
  if (!st) return;
  O = null;
  st.offs.forEach((f) => f());
  st.io.disconnect();
  st.drag?.ghost?.remove();
  const p = st.focus && pagesOf(st).includes(st.focus) ? idxOf(st, st.focus) : ctx.S.cur;
  ctx.setCenterView(null);
  if (window.__pdfTools) delete window.__pdfTools.organize;
  setTimeout(() => { if (ctx.S.loaded) ctx.goTo(clamp(p, 0, ctx.doc.pages.length - 1)); }, 30);
}

export default { id: 'organize', label: 'Organizar páginas', icon: 'organize', color: '#1E88E5', order: 4, open, close };
