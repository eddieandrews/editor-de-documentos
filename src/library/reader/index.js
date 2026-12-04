// Leitor de estudo da Biblioteca: PDF em rolagem contínua, miniaturas/sumário/anotações, busca, zoom, temas (claro/sépia/noite),
// modo foco, destaques em cores com categorias, sublinhado, notas, caneta, captura de figura, progresso e tempo de leitura.
//
//   import { openReader, closeReader } from './reader/index.js';
//   const r = await openReader(itemId, fileId, { page, container, onClose })
//       itemId/fileId: item e arquivo da Biblioteca (fileId opcional: 1º PDF do item); page: abre nessa página (padrão: onde parou);
//       container: elemento que recebe o leitor (padrão: tela inteira sobre a janela); onClose(): ao voltar.
//     -> { close(), goTo(page, yFrac?), setTool(tool), state, ... }   closeReader() fecha o leitor aberto.
//
// Anotações são salvas no item (window.api.library.addAnnotation) com page (1-based) e rects/points em FRAÇÕES da página,
// então reaparecem em qualquer zoom. Progresso: library.setProgress (página, total, minutos de leitura efetiva).
import { pdfjs } from '../../pdf/pdfjs.js';
import { attachLookup, HL_COLORS } from '../../lookup/index.js';
import { ensureReaderStyle } from './style.js';
import { CATEGORIES, TYPE_LABEL, categoryOf, copyRich, downloadText, esc, refLabel, safeName, sortAnns, toHtml, toMarkdown, authorsOf } from './annot.js';

const lib = () => window.api.library;
const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CSS_PER_PT = 96 / 72;
const MAX_PIXELS = 24e6;

const ICONS = {
  back: '<path d="M12 4l-6 6 6 6"/>', side: '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M8 4v12"/>',
  search: '<circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/>', plus: '<path d="M10 4v12M4 10h12"/>', minus: '<path d="M4 10h12"/>',
  fitw: '<path d="M3 10h14M6 7l-3 3 3 3M14 7l3 3-3 3"/>', fitp: '<rect x="5" y="3" width="10" height="14" rx="1.5"/>',
  theme: '<path d="M16 11.5A6.5 6.5 0 0 1 8.5 4 6.5 6.5 0 1 0 16 11.5z"/>', focus: '<path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4"/>',
  select: '<path d="M5 3l10 6-4.500 1.500L9 15z"/>', mark: '<path d="M11 3l6 6-7 7H5v-5zM8 6l6 6"/>', under: '<path d="M6 3v6a4 4 0 0 0 8 0V3M4 17h12"/>',
  note: '<path d="M4 3h12a1 1 0 0 1 1 1v8l-5 5H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M12 17v-4a1 1 0 0 1 1-1h4"/>',
  pen: '<path d="M3 17l1-4L14 3l3 3L7 16z"/><path d="M12 5l3 3"/>', area: '<path d="M3 7V5a2 2 0 0 1 2-2h2M13 3h2a2 2 0 0 1 2 2v2M17 13v2a2 2 0 0 1-2 2h-2M7 17H5a2 2 0 0 1-2-2v-2"/>',
  up: '<path d="M5 12l5-5 5 5"/>', down: '<path d="M5 8l5 5 5-5"/>', x: '<path d="M5 5l10 10M15 5L5 15"/>', more: '<circle cx="5" cy="10" r="1"/><circle cx="10" cy="10" r="1"/><circle cx="15" cy="10" r="1"/>',
  chev: '<path d="M8 5l5 5-5 5"/>', cards: '<rect x="3" y="6" width="11" height="9" rx="1.5"/><path d="M6 6V4.500A1.500 1.500 0 0 1 7.500 3H16.500A1.500 1.500 0 0 1 18 4.500V12"/>',
};
const ic = (n) => `<svg class="i" viewBox="0 0 20 20">${ICONS[n]}</svg>`;
const TOOLS = [['select', 'Selecionar texto (V)', 'select'], ['highlight', 'Destacar (H)', 'mark'], ['underline', 'Sublinhar (U)', 'under'], ['note', 'Nota (N)', 'note'], ['pen', 'Caneta (P)', 'pen'], ['area', 'Capturar figura (A)', 'area']];
const THEMES = [['claro', 'Claro'], ['sepia', 'Sépia'], ['noite', 'Noite']];

let current = null;
export const closeReader = async () => { if (current) await current.close(); };
export const currentReader = () => current;

export async function openReader(itemId, fileId, opts = {}) {
  if (current) await current.close();
  const r = createReader(itemId, fileId, opts);
  current = r;
  await r.start();
  return r;
}

function createReader(itemId, fileId, opts) {
  ensureReaderStyle();
  const host = opts.container || document.body;
  const root = document.createElement('div');
  root.className = 'rd' + (opts.container ? ' embedded' : '');
  root.dataset.theme = lsGet('reader-theme', 'claro');
  root.dataset.tool = 'select';
  root.tabIndex = -1;
  root.innerHTML = `
  <div class="rd-top">
    <button class="rd-back" data-a="back" title="Voltar à Biblioteca">${ic('back')}Biblioteca</button>
    <div class="rd-ttl"><b></b><span></span></div>
    <button class="rd-ib on" data-a="side" title="Painel lateral">${ic('side')}</button>
    <span class="rd-sep"></span>
    <span class="rd-tools"></span>
    <span class="rd-colors"></span>
    <span class="grow"></span>
    <label class="rd-find">${ic('search')}<input type="text" placeholder="Buscar no documento" spellcheck="false" aria-label="Buscar no documento"><small></small>
      <button class="rd-ib" data-a="fprev" title="Anterior (Shift+Enter)">${ic('up')}</button><button class="rd-ib" data-a="fnext" title="Próximo (Enter)">${ic('down')}</button></label>
    <span class="rd-sep"></span>
    <input class="rd-pgin" type="text" inputmode="numeric" aria-label="Página"><span class="rd-pgn" style="color:var(--rd-muted)"></span>
    <button class="rd-ib" data-a="zout" title="Diminuir (Ctrl+-)">${ic('minus')}</button>
    <button class="rd-ib rd-zoom" data-a="zfit" title="Ajustar à largura / à página"></button>
    <button class="rd-ib" data-a="zin" title="Aumentar (Ctrl++)">${ic('plus')}</button>
    <span class="rd-sep"></span>
    <button class="rd-ib" data-a="theme" title="Tema de leitura">${ic('theme')}<span class="rd-themename"></span></button>
    <button class="rd-ib" data-a="focus" title="Modo foco (F)">${ic('focus')}</button>
  </div>
  <div class="rd-topzone"></div>
  <div class="rd-body">
    <aside class="rd-side">
      <div class="rd-tabs"><button class="rd-tab" data-tab="thumbs">Páginas</button><button class="rd-tab" data-tab="outline">Sumário</button><button class="rd-tab" data-tab="anns">Anotações <span class="rd-count"></span></button></div>
      <div class="rd-pane" data-pane="thumbs"><div class="rd-thumbs"></div></div>
      <div class="rd-pane" data-pane="outline"><div class="rd-outline"></div></div>
      <div class="rd-pane flex" data-pane="anns">
        <div class="rd-ahead"><div class="rd-chips rd-fcolors"></div><div class="rd-chips rd-ftypes"></div></div>
        <div class="rd-alist"></div>
        <div class="rd-afoot"><button class="rd-ib" data-a="exp-copy" title="Copiar as anotações em Markdown">Copiar Markdown</button><button class="rd-ib" data-a="exp-note" title="Acrescentar as anotações à nota do item">Nota do item</button><button class="rd-ib" data-a="exp-file" title="Baixar um arquivo .md">Baixar .md</button></div>
      </div>
    </aside>
    <div class="rd-main"><div class="rd-scroll" tabindex="0"><div class="rd-inner"></div></div><div class="rd-prog"><i></i></div>
      <div class="rd-loading"><div class="rd-spin"></div><div>Abrindo o documento…</div></div></div>
  </div>`;
  host.append(root);
  const $ = (s) => root.querySelector(s);
  const $$ = (s) => [...root.querySelectorAll(s)];
  const scroll = $('.rd-scroll');
  const inner = $('.rd-inner');

  const S = {
    item: null, file: null, pdf: null, pages: [], tops: [], scale: CSS_PER_PT, fit: 'width', cur: 1, tool: 'select',
    color: lsGet('reader-color', HL_COLORS[0].hex), anns: [], filt: { colors: new Set(), type: 'all' }, find: { q: '', matches: [], cur: -1, token: 0 },
    tx: new Map(), sec: 0, flushedPage: 0, lastActive: Date.now(), closed: false, pending: 0, menu: null, selId: null, tab: lsGet('reader-tab', 'thumbs'), side: lsGet('reader-side', '1') === '1',
  };
  let io = null, lookup = null, ro = null, offChange = null, timer = null, progTimer = 0, rendQ = 0, trimTimer = 0;
  const disposers = [];
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); disposers.push(() => t.removeEventListener(ev, fn, o)); };

  function toast(msg, action) {
    root.querySelector('.rd-toast')?.remove();
    const t = document.createElement('div'); t.className = 'rd-toast'; t.innerHTML = `<span>${esc(msg)}</span>`;
    if (action) { const b = document.createElement('button'); b.textContent = action.label; b.addEventListener('click', () => { t.remove(); action.run(); }); t.append(b); }
    $('.rd-main').append(t);
    setTimeout(() => t.remove(), action ? 7000 : 2600);
  }

  // ---------- carregamento ----------
  async function start() {
    buildToolbar();
    applyTheme(); applySide(); applyTab(S.tab);
    try {
      const item = await lib().get({ id: itemId });
      if (!item) throw new Error('Item não encontrado na Biblioteca.');
      S.item = item;
      const file = (fileId && item.files.find((f) => f.id === fileId)) || item.files.find((f) => /pdf/i.test(f.mime || f.name)) || item.files[0];
      if (!file) throw new Error('Este item não tem arquivo anexado.');
      S.file = file;
      $('.rd-ttl b').textContent = item.title || file.name;
      $('.rd-ttl span').textContent = refLabel(item);
      const bytes = await lib().readFile({ id: itemId, fileId: file.id });
      S.pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes).slice(), cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/', wasmUrl: 'pdfjs/wasm/', iccUrl: 'pdfjs/iccs/', isEvalSupported: false }).promise;
    } catch (e) {
      const l = $('.rd-loading');
      l.innerHTML = `<div style="max-width:420px;text-align:center"><b style="font-size:15px;color:var(--rd-text)">Não foi possível abrir o documento</b><p>${esc((e && e.message) || String(e))}</p></div>`;
      return;
    }
    S.anns = (S.item.annotations || []).filter((a) => !a.fileId || a.fileId === S.file.id);
    const p1 = await S.pdf.getPage(1);
    const vp = p1.getViewport({ scale: 1 });
    const n = S.pdf.numPages;
    for (let i = 0; i < n; i++) S.pages.push({ i, w: vp.width, h: vp.height, el: null, visible: false, rendering: false, textDone: false, renderedScale: 0, svgW: 0 });
    buildPages();
    lookup = attachLookup(scroll, {
      getSelectionText: selText, getContext: () => ({ page: selPage() || S.cur }), citeItemId: itemId,
      enabled: () => S.tool === 'select',
      onHighlight: ({ color, category }) => annotateSelection('highlight', { color, category }),
      onNote: () => annotateSelection('highlight', { color: S.color, category: categoryOf(S.color), openMenu: true }),
    });
    bindEvents();
    $('.rd-loading').remove();
    renderAnnList(); updateCount(); applyTab(S.tab);
    // posição inicial: pedida > onde parou
    const rp = S.item.readingProgress || {};
    let startPage = Number(opts.page) || 0;
    const resumed = !startPage && rp.page > 1 && rp.page <= n;
    if (!startPage) startPage = resumed ? rp.page : 1;
    fitNow();
    setTimeout(() => { goTo(startPage, 0, { instant: true }); flushProgress(true); }, 0);
    if (resumed) toast(`Continuando da página ${rp.page}`, { label: 'Começar do início', run: () => goTo(1) });
    loadSizes();
    timer = setInterval(tick, 5000);
    offChange = window.api.library.onChange(onLibChange);
    root.focus({ preventScroll: true });
  }

  // ---------- páginas ----------
  function buildPages() {
    inner.replaceChildren();
    io = new IntersectionObserver((es) => {
      for (const e of es) {
        const pg = S.pages[+e.target.dataset.i];
        pg.visible = e.isIntersecting;
        if (pg.visible) renderPg(pg);
      }
      clearTimeout(trimTimer); trimTimer = setTimeout(trim, 700);
    }, { root: scroll, rootMargin: '120% 0px' });
    for (const pg of S.pages) {
      const el = document.createElement('div');
      el.className = 'rd-pg'; el.dataset.i = pg.i;
      el.innerHTML = '<canvas class="cv"></canvas><div class="lay l-hl"></div><div class="lay l-find"></div><div class="textLayer"></div><div class="lay l-ink"></div><div class="lay l-note"></div><div class="lay l-draw"></div>';
      pg.el = el; pg.cv = el.querySelector('.cv'); pg.text = el.querySelector('.textLayer'); pg.hl = el.querySelector('.l-hl'); pg.fl = el.querySelector('.l-find'); pg.ink = el.querySelector('.l-ink'); pg.nt = el.querySelector('.l-note'); pg.draw = el.querySelector('.l-draw');
      inner.append(el);
      io.observe(el);
    }
    layout();
    for (const pg of S.pages) paintPage(pg);
  }

  function layout() {
    for (const pg of S.pages) {
      pg.el.style.width = `${pg.w * S.scale}px`;
      pg.el.style.height = `${pg.h * S.scale}px`;
      pg.el.style.setProperty('--scale-factor', S.scale);
      pg.el.style.setProperty('--total-scale-factor', S.scale);
    }
    S.tops = S.pages.map((p) => p.el.offsetTop);
    $('.rd-zoom').textContent = `${Math.round((S.scale / CSS_PER_PT) * 100)}%`;
    $('.rd-zoom').title = S.fit === 'width' ? 'Ajustado à largura (clique para ajustar à página)' : S.fit === 'page' ? 'Ajustado à página (clique para ajustar à largura)' : 'Clique para ajustar à largura';
    for (const pg of S.pages) if (pg.visible) renderPg(pg);
  }

  const anchor = () => { const pg = S.pages[S.cur - 1]; return pg ? { i: S.cur - 1, off: (scroll.scrollTop - pg.el.offsetTop) / Math.max(1, pg.el.offsetHeight) } : null; };
  const restore = (a) => { if (!a) return; const pg = S.pages[a.i]; scroll.scrollTop = pg.el.offsetTop + a.off * pg.el.offsetHeight; };

  function fitScale(mode) {
    const pg = S.pages[S.cur - 1] || S.pages[0];
    const aw = scroll.clientWidth - 44;
    let s = aw / pg.w;
    if (mode === 'page') s = Math.min(s, (scroll.clientHeight - 36) / pg.h);
    return clamp(s, 0.3, 6);
  }
  function fitNow() { if (S.fit) { S.scale = fitScale(S.fit); layout(); } }
  function setScale(s, fit = null) {
    const a = anchor();
    S.fit = fit; S.scale = clamp(s, 0.3, 6);
    layout(); restore(a); onScroll();
  }
  function zoomBy(f) { setScale(S.scale * f); }

  // tamanhos reais de todas as páginas (documentos com páginas de tamanhos diferentes)
  async function loadSizes() {
    const n = S.pages.length;
    let changed = false;
    for (let i = 1; i < n && !S.closed; i++) {
      try {
        const vp = (await S.pdf.getPage(i + 1)).getViewport({ scale: 1 });
        const pg = S.pages[i];
        if (Math.abs(pg.w - vp.width) > 0.5 || Math.abs(pg.h - vp.height) > 0.5) { pg.w = vp.width; pg.h = vp.height; changed = true; }
      } catch { /* página com erro */ }
      if (i % 25 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    if (changed && !S.closed) { const a = anchor(); if (S.fit) S.scale = fitScale(S.fit); layout(); restore(a); for (const pg of S.pages) paintPage(pg); }
  }

  async function renderPg(pg) {
    if (S.closed) return;
    if (pg.rendering) { pg.again = true; return; }
    if (pg.renderedScale === S.scale && pg.textDone) return;
    pg.rendering = true;
    try {
      do {
        pg.again = false;
        const scale = S.scale;
        const page = await S.pdf.getPage(pg.i + 1);
        let out = scale * Math.min(window.devicePixelRatio || 1, 2);
        out = Math.min(out, Math.sqrt(MAX_PIXELS / (pg.w * pg.h)));
        const vp = page.getViewport({ scale: out });
        const cv = document.createElement('canvas');
        cv.className = 'cv'; cv.width = Math.max(1, Math.floor(vp.width)); cv.height = Math.max(1, Math.floor(vp.height));
        await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, background: '#ffffff' }).promise;
        if (S.closed) return;
        pg.cv.replaceWith(cv); pg.cv = cv; pg.renderedScale = scale;
        if (!pg.textDone) {
          pg.textDone = true;
          pg.text.replaceChildren();
          try {
            const tl = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: pg.text, viewport: page.getViewport({ scale }) });
            await tl.render();
            pg.text.append(Object.assign(document.createElement('div'), { className: 'endOfContent' }));
          } catch { /* página sem texto */ }
        }
        if (Math.abs(pg.renderedScale - S.scale) > 0.001 && pg.visible) pg.again = true;
      } while (pg.again && !S.closed);
    } catch (e) { if (!e || e.name !== 'RenderingCancelledException') console.warn('página', pg.i + 1, e); } finally { pg.rendering = false; }
    root.dispatchEvent(new CustomEvent('pgrendered', { detail: pg.i }));
  }

  // libera a memória das páginas distantes
  function trim() {
    if (S.closed) return;
    for (const pg of S.pages) {
      if (pg.visible || Math.abs(pg.i + 1 - S.cur) < 8 || !pg.renderedScale || pg.rendering) continue;
      pg.cv.width = 1; pg.cv.height = 1; pg.renderedScale = 0;
    }
  }

  // ---------- rolagem / progresso ----------
  function onScroll() {
    if (!S.tops.length) return;
    const y = scroll.scrollTop + scroll.clientHeight * 0.3;
    let lo = 0, hi = S.tops.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (S.tops[mid] <= y) lo = mid; else hi = mid - 1; }
    const p = lo + 1;
    if (p !== S.cur) { S.cur = p; syncPage(); }
    const max = scroll.scrollHeight - scroll.clientHeight;
    $('.rd-prog i').style.width = `${max > 0 ? (scroll.scrollTop / max) * 100 : 0}%`;
  }
  function syncPage() {
    const inp = $('.rd-pgin');
    if (document.activeElement !== inp) inp.value = S.cur;
    $('.rd-pgn').textContent = `/ ${S.pages.length}`;
    for (const t of $$('.rd-th')) t.classList.toggle('cur', +t.dataset.i + 1 === S.cur);
    clearTimeout(progTimer); progTimer = setTimeout(() => flushProgress(false), 1500);
  }
  async function flushProgress(force) {
    if (S.closed && !force) return;
    const min = S.sec >= 20 ? S.sec / 60 : 0;
    if (!force && S.cur === S.flushedPage && !min) return;
    const addMinutes = Math.round(min * 100) / 100;
    S.flushedPage = S.cur; if (min) S.sec = 0;
    try { await lib().setProgress({ id: itemId, page: S.cur, pages: S.pages.length, ...(addMinutes ? { addMinutes } : {}) }); } catch { /* biblioteca indisponível */ }
  }
  // tempo de leitura: só conta com a janela visível e atividade recente
  function tick(dt = 5) {
    if (S.closed) return;
    if (document.visibilityState === 'visible' && Date.now() - S.lastActive < 90000) S.sec += dt;
    if (S.sec >= 60) flushProgress(false);
  }

  function goTo(p, yFrac = 0, { instant } = {}) {
    const pg = S.pages[clamp(Math.round(p), 1, S.pages.length) - 1];
    if (!pg) return;
    scroll.scrollTo({ top: pg.el.offsetTop + yFrac * pg.el.offsetHeight - (yFrac ? scroll.clientHeight * 0.3 : 12), behavior: instant ? 'instant' : 'smooth' });
    if (instant) onScroll();
  }

  // ---------- anotações: desenho ----------
  const rectEl = (r, cls, color, id) => {
    const d = document.createElement('div');
    d.className = cls; d.style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%;--c:${color}`;
    if (id) d.dataset.id = id;
    return d;
  };
  function paintPage(pg) {
    pg.hl.replaceChildren(); pg.ink.replaceChildren(); pg.nt.replaceChildren();
    const list = S.anns.filter((a) => a.page === pg.i + 1);
    for (const a of list) {
      const sel = a.id === S.selId;
      if (a.type === 'highlight' || a.type === 'underline') {
        (a.rects || []).forEach((r, k) => { const d = rectEl(r, `rd-hlr${a.type === 'underline' ? ' ul' : ''}${a.comment && k === a.rects.length - 1 ? ' cm' : ''}${sel ? ' sel' : ''}`, a.color, a.id); pg.hl.append(d); });
      } else if (a.type === 'area') {
        for (const r of a.rects || []) pg.hl.append(rectEl(r, `rd-area${sel ? ' sel' : ''}`, a.color, a.id));
      } else if (a.type === 'note') {
        const r = (a.rects || [])[0] || { x: 0.5, y: 0.5 };
        const b = document.createElement('button');
        b.className = 'rd-note'; b.dataset.id = a.id; b.style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;--c:${a.color}`; b.title = a.comment || 'Nota';
        b.innerHTML = '<svg viewBox="0 0 20 20"><path d="M5 6h10M5 10h10M5 14h6"/></svg>';
        pg.nt.append(b);
      } else if (a.type === 'ink') {
        const H = 1000 * (pg.h / pg.w);
        let svg = pg.ink.querySelector('svg');
        if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'rd-ink'); svg.setAttribute('viewBox', `0 0 1000 ${H}`); svg.setAttribute('preserveAspectRatio', 'none'); pg.ink.append(svg); }
        for (const stroke of a.points || []) {
          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', stroke.map((p, k) => `${k ? 'L' : 'M'}${(p.x * 1000).toFixed(1)} ${(p.y * H).toFixed(1)}`).join(''));
          path.setAttribute('stroke', a.color); path.setAttribute('stroke-width', ((a.width || 0.0035) * 1000).toFixed(2)); path.setAttribute('opacity', '.92'); path.dataset.id = a.id;
          svg.append(path);
        }
      }
    }
  }
  const repaintAnn = (a) => { const pg = S.pages[a.page - 1]; if (pg) paintPage(pg); };

  // ---------- anotações: dados ----------
  async function addAnn(part) {
    const ann = { fileId: S.file.id, color: S.color, text: '', comment: '', ...part };
    S.pending++;
    try {
      const saved = await lib().addAnnotation({ id: itemId, annotation: ann });
      S.anns.push(saved);
      repaintAnn(saved); renderAnnList(); updateCount();
      return saved;
    } catch (e) { toast('Não foi possível salvar a anotação: ' + e.message); return null; } finally { S.pending--; }
  }
  async function updateAnn(a, patch, { repaint = true } = {}) {
    Object.assign(a, patch, { modifiedAt: Date.now() });
    if (repaint) repaintAnn(a);
    S.pending++;
    try { await lib().updateAnnotation({ id: itemId, annotationId: a.id, patch }); } catch (e) { toast('Não foi possível salvar: ' + e.message); } finally { S.pending--; }
    renderAnnList();
  }
  async function removeAnn(a) {
    S.anns = S.anns.filter((x) => x.id !== a.id);
    if (S.selId === a.id) S.selId = null;
    repaintAnn(a); renderAnnList(); updateCount();
    S.pending++;
    try { await lib().removeAnnotation({ id: itemId, annotationId: a.id }); } catch { /* já removida */ } finally { S.pending--; }
  }
  function onLibChange(d) {
    if (S.closed || !d || (d.kind !== 'items' && d.kind !== 'all')) return;
    if (d.ids && d.ids.length && !d.ids.includes(itemId)) return;
    if (S.pending > 0 || d.progress) return;
    lib().get({ id: itemId }).then((it) => {
      if (!it || S.closed) return;
      S.item = it;
      const next = (it.annotations || []).filter((a) => !a.fileId || a.fileId === S.file.id);
      const sig = (l) => l.map((a) => a.id + a.modifiedAt).sort().join('|');
      if (sig(next) === sig(S.anns)) return;
      const pagesTouched = new Set([...S.anns, ...next].map((a) => a.page));
      S.anns = next;
      for (const p of pagesTouched) { const pg = S.pages[p - 1]; if (pg) paintPage(pg); }
      renderAnnList(); updateCount();
    }).catch(() => {});
  }

  // ---------- seleção -> anotação ----------
  function rangeText(rg) {
    const frag = rg.cloneContents();
    let out = '', lastTop = null;
    const walk = (n) => {
      if (n.nodeType === 3) { out += n.nodeValue; return; }
      if (n.nodeName === 'BR') { if (!/\s$/.test(out)) out += ' '; return; }
      if (n.nodeName === 'SPAN' && !n.classList.contains('markedContent') && n.style) {
        const top = n.style.top || n.style.cssText.match(/top:[^;]+/)?.[0] || '';
        if (lastTop != null && top !== lastTop && out && !/\s$/.test(out)) out += ' ';
        lastTop = top;
      }
      for (const c of n.childNodes) walk(c);
    };
    walk(frag);
    return out.replace(/\s+/g, ' ').replace(/(\p{L})- (\p{Ll})/gu, '$1$2').trim();
  }
  function selRange() {
    const s = window.getSelection();
    if (!s || !s.rangeCount || s.isCollapsed) return null;
    const rg = s.getRangeAt(0);
    return scroll.contains(rg.commonAncestorContainer) ? rg : null;
  }
  const selText = () => { const rg = selRange(); return rg ? rangeText(rg) : ''; };
  function selPage() {
    const rg = selRange(); if (!rg) return 0;
    const n = rg.startContainer.nodeType === 3 ? rg.startContainer.parentNode : rg.startContainer;
    const pg = n.closest && n.closest('.rd-pg');
    return pg ? +pg.dataset.i + 1 : 0;
  }
  function selectionRects(rg) {
    const byPage = new Map();
    const all = [...rg.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    const startPg = (rg.startContainer.nodeType === 3 ? rg.startContainer.parentNode : rg.startContainer).closest?.('.rd-pg');
    const endPg = (rg.endContainer.nodeType === 3 ? rg.endContainer.parentNode : rg.endContainer).closest?.('.rd-pg');
    const a = startPg ? +startPg.dataset.i : 0, b = endPg ? +endPg.dataset.i : S.pages.length - 1;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
      const pg = S.pages[i]; const pr = pg.el.getBoundingClientRect();
      const rs = [];
      for (const r of all) {
        const cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2;
        if (cx < pr.left || cx > pr.right || cy < pr.top || cy > pr.bottom || r.height > pr.height * 0.25) continue;
        const x = clamp((r.left - pr.left) / pr.width, 0, 1), y = clamp((r.top - pr.top) / pr.height, 0, 1);
        rs.push({ x, y, w: clamp((r.right - pr.left) / pr.width, 0, 1) - x, h: clamp((r.bottom - pr.top) / pr.height, 0, 1) - y });
      }
      if (rs.length) byPage.set(i + 1, mergeRects(rs));
    }
    return byPage;
  }
  function mergeRects(rs) {
    rs.sort((p, q) => p.y - q.y || p.x - q.x);
    const out = [];
    for (const r of rs) {
      const m = out.find((o) => Math.abs((o.y + o.h / 2) - (r.y + r.h / 2)) < Math.min(o.h, r.h) * 0.5 && r.x <= o.x + o.w + 0.012 && r.x + r.w >= o.x - 0.012);
      if (m) { const x1 = Math.min(m.x, r.x), y1 = Math.min(m.y, r.y), x2 = Math.max(m.x + m.w, r.x + r.w), y2 = Math.max(m.y + m.h, r.y + r.h); Object.assign(m, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }); } else out.push({ ...r });
    }
    const round = (v) => Math.round(v * 10000) / 10000;
    return out.map((r) => ({ x: round(r.x), y: round(r.y), w: round(r.w), h: round(r.h) }));
  }
  async function annotateSelection(type, { color = S.color, category, openMenu: open } = {}) {
    const rg = selRange();
    if (!rg) return;
    const parts = selectionRects(rg);
    const made = [];
    for (const [page, rects] of parts) {
      const pg = S.pages[page - 1];
      const r2 = rg.cloneRange();
      if (!pg.text.contains(rg.startContainer)) r2.setStart(pg.text, 0);
      if (!pg.text.contains(rg.endContainer)) r2.setEnd(pg.text, pg.text.childNodes.length);
      const text = rangeText(r2);
      if (!text && parts.size > 1) continue;
      const a = await addAnn({ type, page, rects, color, category: category || categoryOf(color), text });
      if (a) made.push(a);
    }
    window.getSelection().removeAllRanges();
    lookup && lookup.hide();
    if (made[0] && open) openAnnMenu(made[0], { focus: true });
    return made;
  }

  // ---------- menu da anotação ----------
  function closeMenu() {
    if (!S.menu) return;
    const { el, ann, save } = S.menu; save(); el.remove(); S.menu = null;
    if (S.selId) { const id = S.selId; S.selId = null; const a = S.anns.find((x) => x.id === id); if (a) repaintAnn(a); }
    void ann;
  }
  function openAnnMenu(a, { at, focus } = {}) {
    closeMenu();
    S.selId = a.id; repaintAnn(a);
    const pop = document.createElement('div');
    pop.className = 'rd-pop';
    pop.innerHTML = `<div class="row"></div>${a.text ? '<div class="q"></div>' : ''}${a.image ? `<img src="${a.image}" style="max-width:100%;max-height:90px;border-radius:6px;margin-bottom:8px">` : ''}<textarea placeholder="${a.type === 'note' ? 'Escreva a nota…' : 'Adicionar comentário…'}" spellcheck="true"></textarea><div class="row" style="margin:8px 0 0"></div>`;
    pop.style.setProperty('--c', a.color);
    if (a.text) pop.querySelector('.q').textContent = a.text.length > 160 ? a.text.slice(0, 157) + '…' : a.text;
    const colorRow = pop.querySelector('.row');
    const cat = document.createElement('span'); cat.className = 'cat'; cat.textContent = a.category || categoryOf(a.color) || '';
    for (const c of HL_COLORS) {
      const d = document.createElement('button'); d.className = 'dot' + (c.hex.toLowerCase() === a.color.toLowerCase() ? ' on' : ''); d.style.background = c.hex; d.title = c.category; d.type = 'button';
      d.addEventListener('click', () => { colorRow.querySelectorAll('.dot').forEach((x) => x.classList.toggle('on', x === d)); cat.textContent = c.category; pop.style.setProperty('--c', c.hex); updateAnn(a, { color: c.hex, category: c.category }); });
      if (a.type !== 'ink' || true) colorRow.append(d);
    }
    colorRow.append(cat);
    const ta = pop.querySelector('textarea'); ta.value = a.comment || '';
    let dirty = false;
    const save = () => { if (dirty) { dirty = false; updateAnn(a, { comment: ta.value.trim() }); } };
    ta.addEventListener('input', () => { dirty = true; });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { closeMenu(); } e.stopPropagation(); if (e.key === 'Escape') closeMenu(); });
    const btns = pop.querySelectorAll('.row')[1];
    const mk = (label, fn, cls = '') => { const b = document.createElement('button'); b.className = 'pb ' + cls; b.type = 'button'; b.textContent = label; b.addEventListener('click', fn); btns.append(b); return b; };
    if (a.text) mk('Copiar', async () => { await copyRich({ text: a.text }); toast('Texto copiado'); });
    if (a.type === 'highlight' || a.type === 'area' || a.type === 'underline') {
      const cb = mk(a.card ? 'Cartão ✓' : 'Criar cartão', () => {
        const has = !!a.card;
        updateAnn(a, { card: has ? null : { front: '', due: Date.now(), interval: 0, ease: 2.5, reps: 0, lapses: 0, last: 0 } }, { repaint: false });
        cb.textContent = has ? 'Criar cartão' : 'Cartão ✓'; cb.classList.toggle('on', !has);
        toast(has ? 'Cartão removido' : 'Cartão criado — veja em Estudo');
      }, a.card ? 'on' : '');
    }
    const sp = document.createElement('span'); sp.style.flex = '1'; btns.append(sp);
    mk('Excluir', () => { S.menu.save = () => {}; closeMenu(); removeAnn(a); }, 'del');
    document.body.append(pop);
    const w = 292, hgt = pop.offsetHeight;
    const pt = at || (() => { const el = root.querySelector(`[data-id="${a.id}"]`); const r = el ? el.getBoundingClientRect() : { left: window.innerWidth / 2, bottom: window.innerHeight / 3, top: 0 }; return { x: r.left, y: r.bottom + 8 }; })();
    pop.style.left = `${clamp(pt.x, 8, window.innerWidth - w - 8)}px`;
    pop.style.top = `${clamp(pt.y, 8, window.innerHeight - hgt - 8)}px`;
    S.menu = { el: pop, ann: a, save };
    if (focus || a.type === 'note') setTimeout(() => ta.focus(), 30);
  }

  // ---------- painel de anotações ----------
  function filtered() {
    return sortAnns(S.anns).filter((a) => {
      if (S.filt.colors.size && !S.filt.colors.has(a.color.toLowerCase())) return false;
      const t = S.filt.type;
      if (t === 'text') return a.type === 'highlight' || a.type === 'underline';
      if (t === 'note') return a.type === 'note' || !!a.comment;
      if (t === 'fig') return a.type === 'area' || a.type === 'ink';
      return true;
    });
  }
  function renderFilters() {
    const fc = $('.rd-fcolors'); fc.replaceChildren();
    for (const c of HL_COLORS) {
      const b = document.createElement('button'); b.className = 'rd-chip dot' + (S.filt.colors.has(c.hex.toLowerCase()) ? ' on' : ''); b.style.background = c.hex; b.title = c.category; b.type = 'button';
      b.addEventListener('click', () => { const k = c.hex.toLowerCase(); S.filt.colors.has(k) ? S.filt.colors.delete(k) : S.filt.colors.add(k); renderFilters(); renderAnnList(); });
      fc.append(b);
    }
    const ft = $('.rd-ftypes'); ft.replaceChildren();
    for (const [id, label] of [['all', 'Tudo'], ['text', 'Destaques'], ['note', 'Notas'], ['fig', 'Figuras']]) {
      const b = document.createElement('button'); b.className = 'rd-chip' + (S.filt.type === id ? ' on' : ''); b.textContent = label; b.type = 'button';
      b.addEventListener('click', () => { S.filt.type = id; renderFilters(); renderAnnList(); });
      ft.append(b);
    }
  }
  function renderAnnList() {
    const list = $('.rd-alist');
    if (!list) return;
    const items = filtered();
    list.replaceChildren();
    if (!items.length) {
      list.innerHTML = `<div class="rd-empty">${S.anns.length ? 'Nenhuma anotação com esses filtros.' : 'Selecione um trecho do texto para destacar, ou use as ferramentas da barra para anotar.'}</div>`;
      return;
    }
    for (const a of items) {
      const d = document.createElement('div');
      d.className = 'rd-an'; d.dataset.id = a.id; d.style.setProperty('--c', a.color);
      const cat = a.category || categoryOf(a.color);
      d.innerHTML = `<div class="m"><b>p. ${a.page}</b><span>${esc(TYPE_LABEL[a.type] || a.type)}${cat ? ' · ' + esc(cat) : ''}</span><button class="k" title="Editar">${ic('more')}</button></div>${a.text ? `<div class="q">${esc(a.text)}</div>` : ''}${a.image ? `<img src="${a.image}" alt="">` : ''}${a.comment ? `<div class="c">${esc(a.comment)}</div>` : ''}`;
      d.addEventListener('click', (e) => {
        if (e.target.closest('.k')) { const r = e.target.closest('.k').getBoundingClientRect(); openAnnMenu(a, { at: { x: r.right + 8, y: r.top }, focus: true }); return; }
        const r0 = (a.rects && a.rects[0]) || (a.points && a.points[0] && a.points[0][0]) || { y: 0 };
        goTo(a.page, r0.y);
        flashAnn(a);
      });
      list.append(d);
    }
  }
  function flashAnn(a) {
    setTimeout(() => {
      for (const el of root.querySelectorAll(`.rd-pg [data-id="${a.id}"]`)) { el.classList.remove('rd-flash'); void el.offsetWidth; el.classList.add('rd-flash'); }
    }, 350);
  }
  function updateCount() { const c = $('.rd-count'); if (c) c.textContent = S.anns.length ? `(${S.anns.length})` : ''; }

  async function exportAnns(kind) {
    const list = filtered();
    if (!list.length) { toast('Não há anotações para exportar'); return; }
    const md = toMarkdown(S.item, list);
    if (kind === 'copy') { toast((await copyRich({ text: md, html: toHtml(S.item, list) })) ? 'Anotações copiadas em Markdown' : 'Não foi possível copiar'); }
    else if (kind === 'file') downloadText(`${safeName(S.item.citeKey || S.item.title)}-anotacoes.md`, md);
    else if (kind === 'note') {
      try {
        const cur = (await lib().get({ id: itemId })) || S.item;
        S.pending++;
        try { await lib().update({ id: itemId, patch: { notes: (cur.notes || '') + toHtml(S.item, list) } }); } finally { S.pending--; }
        toast(`${list.length} anotações acrescentadas à nota do item`);
      } catch (e) { toast('Não foi possível salvar na nota: ' + e.message); }
    }
  }

  // ---------- miniaturas e sumário ----------
  let thumbsBuilt = false, outlineBuilt = false, thumbIO = null, thumbQ = Promise.resolve();
  function buildThumbs() {
    if (thumbsBuilt) return; thumbsBuilt = true;
    const box = $('.rd-thumbs');
    thumbIO = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting && !e.target.dataset.done) { e.target.dataset.done = '1'; const i = +e.target.dataset.i; thumbQ = thumbQ.then(() => drawThumb(e.target, i)).catch(() => {}); }
    }, { root: $('[data-pane="thumbs"]'), rootMargin: '300px 0px' });
    for (const pg of S.pages) {
      const b = document.createElement('button'); b.className = 'rd-th' + (pg.i + 1 === S.cur ? ' cur' : ''); b.dataset.i = pg.i; b.type = 'button';
      const w = 150, h = Math.round(w * pg.h / pg.w);
      b.innerHTML = `<canvas width="${w}" height="${h}" style="width:${w}px;height:${h}px"></canvas><span>${pg.i + 1}</span>`;
      b.addEventListener('click', () => goTo(pg.i + 1));
      box.append(b); thumbIO.observe(b);
    }
  }
  async function drawThumb(btn, i) {
    if (S.closed) return;
    const page = await S.pdf.getPage(i + 1);
    const cv = btn.querySelector('canvas');
    const vp = page.getViewport({ scale: (cv.width * Math.min(window.devicePixelRatio || 1, 2)) / page.getViewport({ scale: 1 }).width });
    cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, background: '#ffffff' }).promise;
  }
  async function buildOutline() {
    if (outlineBuilt) return; outlineBuilt = true;
    const box = $('.rd-outline');
    let ol = null;
    try { ol = await S.pdf.getOutline(); } catch { /* sem sumário */ }
    if (!ol || !ol.length) { box.innerHTML = '<div class="rd-empty">Este documento não tem sumário.</div>'; return; }
    const jump = async (dest) => {
      try {
        let d = dest; if (typeof d === 'string') d = await S.pdf.getDestination(d);
        if (!Array.isArray(d)) return;
        const idx = typeof d[0] === 'object' ? await S.pdf.getPageIndex(d[0]) : d[0];
        goTo(idx + 1);
      } catch { /* destino inválido */ }
    };
    const make = (items) => {
      const ul = document.createElement('ul'); ul.className = 'rd-ol';
      for (const it of items) {
        const li = document.createElement('li');
        const row = document.createElement('div'); row.className = 'rd-oli';
        const tg = document.createElement('button'); tg.className = 'rd-olt'; tg.type = 'button';
        const lb = document.createElement('button'); lb.className = 'rd-oll'; lb.type = 'button'; lb.textContent = it.title || '(sem título)';
        lb.addEventListener('click', () => it.dest ? jump(it.dest) : null);
        row.append(tg, lb); li.append(row);
        if (it.items && it.items.length) {
          const sub = make(it.items); const open = !it.items.length || items.length < 12;
          sub.hidden = !open; tg.innerHTML = ic('chev'); tg.firstChild.style.transform = open ? 'rotate(90deg)' : '';
          tg.addEventListener('click', () => { sub.hidden = !sub.hidden; tg.firstChild.style.transform = sub.hidden ? '' : 'rotate(90deg)'; });
          li.append(sub);
        }
        ul.append(li);
      }
      return ul;
    };
    box.replaceChildren(make(ol));
  }

  // ---------- busca ----------
  const normS = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  async function pageIndex(i) {
    if (S.tx.has(i)) return S.tx.get(i);
    const page = await S.pdf.getPage(i + 1);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    let s = ''; const segs = []; let py = null;
    for (const it of tc.items) {
      if (it.str == null) continue;
      const tr = pdfjs.Util.transform(vp.transform, it.transform);
      if (py != null && Math.abs(tr[5] - py) > 2 && s && !/\s$/.test(s)) s += ' ';
      segs.push({ start: s.length, end: s.length + it.str.length, tr, w: it.width || 0, h: it.height || Math.hypot(tr[2], tr[3]) });
      s += it.str; py = tr[5];
      if (it.hasEOL && !/\s$/.test(s)) s += ' ';
    }
    const r = { s, hay: normS(s), segs, vw: vp.width, vh: vp.height };
    S.tx.set(i, r);
    return r;
  }
  function segRect(sg, a, b, ix) {
    const [A, B, C, D, E, F] = sg.tr;
    const len = Math.max(1, sg.end - sg.start);
    const dl = Math.hypot(A, B) || 1, ul = Math.hypot(C, D) || 1;
    const dx = A / dl, dy = B / dl, ux = C / ul, uy = D / ul;
    const t0 = (sg.w * a) / len, t1 = (sg.w * b) / len;
    const hh = sg.h;
    const pts = [[0, -0.22], [0, 0.95], [1, -0.22], [1, 0.95]].map(([u, v]) => { const t = u ? t1 : t0; return [E + dx * t + ux * hh * v, F + dy * t + uy * hh * v]; });
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
    return { x: clamp(x1 / ix.vw, 0, 1), y: clamp(y1 / ix.vh, 0, 1), w: Math.max(0, (x2 - x1) / ix.vw), h: Math.max(0, (y2 - y1) / ix.vh) };
  }
  async function runFind(q, keep) {
    const my = ++S.find.token;
    S.find.q = q; S.find.matches = []; S.find.cur = -1;
    clearFind();
    const cnt = $('.rd-find small');
    if (!q.trim()) { cnt.textContent = ''; return; }
    cnt.textContent = 'Buscando…';
    const nq = normS(q.trim());
    for (let i = 0; i < S.pages.length; i++) {
      if (my !== S.find.token || S.closed) return;
      const ix = await pageIndex(i);
      let from = 0;
      while (true) {
        const at = ix.hay.indexOf(nq, from);
        if (at < 0) break;
        from = at + Math.max(1, nq.length);
        const rects = [];
        for (const sg of ix.segs) {
          if (sg.end <= at || sg.start >= at + nq.length || sg.end === sg.start) continue;
          rects.push(segRect(sg, Math.max(at, sg.start) - sg.start, Math.min(at + nq.length, sg.end) - sg.start, ix));
        }
        if (rects.length) S.find.matches.push({ page: i + 1, rects });
      }
      if (i % 6 === 5) { paintFind(); cnt.textContent = `${S.find.matches.length}…`; await new Promise((r) => setTimeout(r, 0)); }
    }
    if (my !== S.find.token) return;
    paintFind();
    if (!S.find.matches.length) { cnt.textContent = 'Nenhum resultado'; return; }
    if (!keep) { const k = S.find.matches.findIndex((m) => m.page >= S.cur); stepFind(0, k < 0 ? 0 : k); } else cnt.textContent = `${S.find.cur + 1}/${S.find.matches.length}`;
  }
  function clearFind() { for (const pg of S.pages) pg.fl.replaceChildren(); }
  function paintFind() {
    clearFind();
    S.find.matches.forEach((m, k) => { const pg = S.pages[m.page - 1]; for (const r of m.rects) { const d = rectEl(r, 'rd-fm' + (k === S.find.cur ? ' cur' : ''), '#ff9a00'); pg.fl.append(d); } });
  }
  function stepFind(dir, abs) {
    const n = S.find.matches.length; if (!n) return;
    S.find.cur = abs != null ? abs : (S.find.cur + dir + n) % n;
    paintFind();
    const m = S.find.matches[S.find.cur];
    goTo(m.page, m.rects[0].y);
    $('.rd-find small').textContent = `${S.find.cur + 1}/${n}`;
  }

  // ---------- ferramentas de desenho (nota, caneta, área) ----------
  function bindDraw() {
    for (const pg of S.pages) {
      const d = pg.draw;
      const fr = (e) => { const r = pg.el.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }; };
      let st = null;
      d.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const p = fr(e);
        if (S.tool === 'note') { e.preventDefault(); addAnn({ type: 'note', page: pg.i + 1, rects: [{ x: p.x, y: p.y, w: 0, h: 0 }], color: S.color }).then((a) => { if (a) openAnnMenu(a, { focus: true }); }); return; }
        d.setPointerCapture(e.pointerId);
        if (S.tool === 'pen') {
          const H = 1000 * (pg.h / pg.w);
          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'rd-ink'); svg.setAttribute('viewBox', `0 0 1000 ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', S.color); path.setAttribute('stroke-width', '3.5'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round'); svg.append(path); d.append(svg);
          st = { kind: 'pen', pts: [p], svg, path, H };
        } else if (S.tool === 'area') {
          const box = rectEl({ x: p.x, y: p.y, w: 0, h: 0 }, 'rd-area', S.color); d.append(box);
          st = { kind: 'area', p0: p, box };
        }
      });
      d.addEventListener('pointermove', (e) => {
        if (!st) return;
        const p = fr(e);
        if (st.kind === 'pen') {
          const l = st.pts[st.pts.length - 1];
          if (Math.hypot(p.x - l.x, (p.y - l.y) * (pg.h / pg.w)) < 0.0012) return;
          st.pts.push(p);
          st.path.setAttribute('d', st.pts.map((q, k) => `${k ? 'L' : 'M'}${(q.x * 1000).toFixed(1)} ${(q.y * st.H).toFixed(1)}`).join(''));
        } else {
          const x = Math.min(st.p0.x, p.x), y = Math.min(st.p0.y, p.y);
          Object.assign(st.box.style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${Math.abs(p.x - st.p0.x) * 100}%`, height: `${Math.abs(p.y - st.p0.y) * 100}%` });
        }
      });
      const end = async (e) => {
        if (!st) return;
        const s = st; st = null;
        try { d.releasePointerCapture(e.pointerId); } catch { /* já liberado */ }
        if (s.kind === 'pen') {
          s.svg.remove();
          if (s.pts.length < 2) return;
          const xs = s.pts.map((q) => q.x), ys = s.pts.map((q) => q.y);
          const r = (v) => Math.round(v * 10000) / 10000;
          const x = Math.min(...xs), y = Math.min(...ys);
          await addAnn({ type: 'ink', page: pg.i + 1, points: [s.pts.map((q) => ({ x: r(q.x), y: r(q.y) }))], width: 0.0035, rects: [{ x: r(x), y: r(y), w: r(Math.max(...xs) - x), h: r(Math.max(...ys) - y) }] });
        } else {
          s.box.remove();
          const p = fr(e);
          const rect = { x: Math.min(s.p0.x, p.x), y: Math.min(s.p0.y, p.y), w: Math.abs(p.x - s.p0.x), h: Math.abs(p.y - s.p0.y) };
          if (rect.w < 0.015 || rect.h < 0.015) return;
          const image = await captureArea(pg, rect);
          const r = (v) => Math.round(v * 10000) / 10000;
          const a = await addAnn({ type: 'area', page: pg.i + 1, rects: [{ x: r(rect.x), y: r(rect.y), w: r(rect.w), h: r(rect.h) }], image, text: '' });
          if (a) { toast('Figura capturada'); openAnnMenu(a, { focus: true }); }
        }
      };
      d.addEventListener('pointerup', end);
      d.addEventListener('pointercancel', end);
    }
  }
  async function captureArea(pg, r) {
    try {
      const page = await S.pdf.getPage(pg.i + 1);
      const wPt = pg.w * r.w, hPt = pg.h * r.h;
      const targetW = clamp(wPt * 2.6, 320, 1000);
      const s = targetW / wPt;
      const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(wPt * s)); cv.height = Math.max(1, Math.round(hPt * s));
      const vp = page.getViewport({ scale: s });
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, transform: [1, 0, 0, 1, -r.x * pg.w * s, -r.y * pg.h * s], background: '#ffffff' }).promise;
      return cv.toDataURL('image/jpeg', 0.86);
    } catch { return ''; }
  }

  // ---------- barra, eventos ----------
  function buildToolbar() {
    const tb = $('.rd-tools');
    for (const [id, title, icon] of TOOLS) {
      const b = document.createElement('button'); b.className = 'rd-ib' + (id === S.tool ? ' on' : ''); b.dataset.tool = id; b.title = title; b.type = 'button'; b.innerHTML = ic(icon);
      b.addEventListener('click', () => setTool(id));
      tb.append(b);
    }
    const cr = $('.rd-colors');
    for (const c of HL_COLORS) {
      const d = document.createElement('button'); d.className = 'rd-dot' + (c.hex.toLowerCase() === S.color.toLowerCase() ? ' on' : ''); d.style.background = c.hex; d.title = `${c.category}`; d.dataset.color = c.hex; d.type = 'button';
      d.addEventListener('click', () => { S.color = c.hex; lsSet('reader-color', c.hex); for (const x of cr.children) x.classList.toggle('on', x === d); });
      cr.append(d);
    }
    renderFilters();
  }
  function setTool(t) {
    S.tool = t; root.dataset.tool = t;
    for (const b of $$('.rd-tools .rd-ib')) b.classList.toggle('on', b.dataset.tool === t);
    if (t !== 'select') { window.getSelection().removeAllRanges(); lookup && lookup.hide(); }
  }
  function applyTheme() { const t = root.dataset.theme; $('.rd-themename').textContent = (THEMES.find((x) => x[0] === t) || THEMES[0])[1]; }
  function applySide() { root.querySelector('.rd-side').style.display = S.side ? '' : 'none'; $('[data-a="side"]').classList.toggle('on', S.side); }
  function applyTab(t) {
    S.tab = t; lsSet('reader-tab', t);
    for (const b of $$('.rd-tab')) b.classList.toggle('on', b.dataset.tab === t);
    for (const p of $$('.rd-pane')) p.classList.toggle('on', p.dataset.pane === t);
    if (S.pdf) { if (t === 'thumbs') buildThumbs(); if (t === 'outline') buildOutline(); }
  }
  function setFocus(on) {
    root.classList.toggle('focus', on);
    root.classList.remove('showbar');
    if (on) toast('Modo foco: mova o mouse ao topo para ver a barra · Esc sai');
    setTimeout(() => { if (S.fit) { const a = anchor(); S.scale = fitScale(S.fit); layout(); restore(a); } }, 30);
  }

  function bindEvents() {
    bindDraw();
    on(scroll, 'scroll', () => { onScroll(); S.lastActive = Date.now(); }, { passive: true });
    on(root, 'pointerdown', () => { S.lastActive = Date.now(); }, true);
    on(root, 'keydown', () => { S.lastActive = Date.now(); }, true);
    on(scroll, 'wheel', (e) => { S.lastActive = Date.now(); if (e.ctrlKey) { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0016)); } }, { passive: false });
    let roT = 0;
    ro = new ResizeObserver(() => { cancelAnimationFrame(roT); roT = requestAnimationFrame(() => { if (S.closed) return; if (S.fit) { const a = anchor(); S.scale = fitScale(S.fit); layout(); restore(a); } onScroll(); }); });
    ro.observe(scroll);
    // seleção com destaque/sublinhado ativos: aplica ao soltar o mouse
    on(scroll, 'mouseup', () => {
      if (S.tool === 'highlight' || S.tool === 'underline') setTimeout(() => { if (selRange()) annotateSelection(S.tool === 'underline' ? 'underline' : 'highlight', { color: S.color, category: categoryOf(S.color) }); }, 15);
    });
    // clique numa anotação: abre o menu
    on(scroll, 'click', (e) => {
      if (S.tool !== 'select') return;
      const idEl = e.target.closest && e.target.closest('[data-id]');
      if (idEl && idEl.closest('.rd-pg') && (idEl.classList.contains('rd-note') || idEl.tagName === 'path')) { const a = S.anns.find((x) => x.id === idEl.dataset.id); if (a) openAnnMenu(a, { at: { x: e.clientX + 6, y: e.clientY + 10 } }); return; }
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      const pgEl = e.target.closest && e.target.closest('.rd-pg'); if (!pgEl) return;
      const pg = S.pages[+pgEl.dataset.i]; const pr = pgEl.getBoundingClientRect();
      const x = (e.clientX - pr.left) / pr.width, y = (e.clientY - pr.top) / pr.height;
      const hit = S.anns.filter((a) => a.page === pg.i + 1 && (a.type === 'highlight' || a.type === 'underline' || a.type === 'area') && (a.rects || []).some((r) => x >= r.x - 0.002 && x <= r.x + r.w + 0.002 && y >= r.y - 0.003 && y <= r.y + r.h + 0.003));
      if (hit.length) openAnnMenu(hit[hit.length - 1], { at: { x: e.clientX + 6, y: e.clientY + 12 } });
    });
    on(document, 'mousedown', (e) => { if (S.menu && !S.menu.el.contains(e.target)) closeMenu(); }, true);
    on(root, 'click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const act = b.dataset.a;
      if (act === 'back') close();
      else if (act === 'side') { S.side = !S.side; lsSet('reader-side', S.side ? '1' : '0'); applySide(); }
      else if (act === 'zin') zoomBy(1.2); else if (act === 'zout') zoomBy(1 / 1.2);
      else if (act === 'zfit') { S.fit = S.fit === 'width' ? 'page' : 'width'; const a = anchor(); S.scale = fitScale(S.fit); layout(); restore(a); }
      else if (act === 'theme') { const k = (THEMES.findIndex((t) => t[0] === root.dataset.theme) + 1) % THEMES.length; root.dataset.theme = THEMES[k][0]; lsSet('reader-theme', THEMES[k][0]); applyTheme(); }
      else if (act === 'focus') setFocus(!root.classList.contains('focus'));
      else if (act === 'fnext') stepFind(1); else if (act === 'fprev') stepFind(-1);
      else if (act.startsWith('exp-')) exportAnns(act.slice(4));
    });
    for (const t of $$('.rd-tab')) t.addEventListener('click', () => applyTab(t.dataset.tab));
    const fin = $('.rd-find input');
    let ft = 0;
    fin.addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(() => runFind(fin.value), 220); });
    fin.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { clearTimeout(ft); if (S.find.q !== fin.value) runFind(fin.value); else stepFind(e.shiftKey ? -1 : 1); }
      else if (e.key === 'Escape') { fin.value = ''; runFind(''); scroll.focus(); }
    });
    const pgin = $('.rd-pgin');
    pgin.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { goTo(parseInt(pgin.value, 10) || S.cur); scroll.focus(); } else if (e.key === 'Escape') { pgin.value = S.cur; scroll.focus(); } });
    pgin.addEventListener('focus', () => pgin.select());
    pgin.addEventListener('blur', () => { pgin.value = S.cur; });
    // barra escondida no modo foco
    const zone = $('.rd-topzone');
    zone.addEventListener('mouseenter', () => root.classList.add('showbar'));
    $('.rd-top').addEventListener('mouseleave', () => { if (!$('.rd-find input').matches(':focus')) root.classList.remove('showbar'); });
    on(document, 'keydown', onKey, true);
    on(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') flushProgress(true); });
    on(window, 'beforeunload', () => { flushProgress(true); });
    syncPage();
  }

  function onKey(e) {
    if (S.closed || !root.isConnected) return;
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      if (S.menu) { closeMenu(); e.preventDefault(); } else if (root.classList.contains('focus')) { setFocus(false); e.preventDefault(); }
      else if (lookup && document.querySelector('.lkp')) lookup.hide();
      else if (S.tool !== 'select') { setTool('select'); e.preventDefault(); } // Esc sai da ferramenta de anotação
      return;
    }
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); const f = $('.rd-find input'); f.focus(); f.select(); root.classList.add('showbar'); return; }
    if (typing) return;
    if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); zoomBy(1.15); }
    else if (mod && e.key === '-') { e.preventDefault(); zoomBy(1 / 1.15); }
    else if (mod && e.key === '0') { e.preventDefault(); S.fit = 'width'; fitNow(); }
    else if (!mod && !e.altKey) {
      const k = e.key.toLowerCase();
      const map = { v: 'select', h: 'highlight', u: 'underline', n: 'note', p: 'pen', a: 'area' };
      if (map[k]) { setTool(map[k]); e.preventDefault(); }
      else if (k === 'f') { setFocus(!root.classList.contains('focus')); e.preventDefault(); }
      else if (k === 'arrowright') goTo(S.cur + 1);
      else if (k === 'arrowleft') goTo(S.cur - 1);
      else if (k === 'home') { goTo(1); e.preventDefault(); }
      else if (k === 'end') { goTo(S.pages.length); e.preventDefault(); }
      else if (k === 'f3') { stepFind(e.shiftKey ? -1 : 1); e.preventDefault(); }
    }
  }

  async function close() {
    if (S.closed) return;
    closeMenu();
    await flushProgress(true);
    S.closed = true;
    clearInterval(timer); clearTimeout(progTimer); clearTimeout(trimTimer);
    try { lookup && lookup.detach(); } catch { /* ok */ }
    try { io && io.disconnect(); thumbIO && thumbIO.disconnect(); ro && ro.disconnect(); } catch { /* ok */ }
    try { offChange && offChange(); } catch { /* ok */ }
    for (const d of disposers) d();
    try { S.pdf && S.pdf.destroy(); } catch { /* ok */ }
    root.remove();
    if (current === api) current = null;
    if (typeof opts.onClose === 'function') opts.onClose();
  }

  const api = { start, close, goTo, setTool, state: S, root, annotateSelection, openAnnMenu, tick, flushProgress, runFind, stepFind, setScale, setFocus, exportAnns, pageIndex, filtered };
  return api;
}

if (typeof window !== 'undefined') window.__libReader = { openReader, closeReader, current: () => current };
