// Área central: páginas em rolagem contínua (virtualizadas), camada de texto, camada de anotações/formulários do
// pdf.js, overlay dos objetos editáveis, zoom, ferramentas de ponteiro e conversão de coordenadas.
import { pdfjs } from './pdfjs.js';
import { frameTransform, unrotPt, rotPt } from './model.js';
import { makeObjEl, isBoxy, placeBox } from './objdom.js';
import { clamp } from './util.js';

const CSS_PER_PT = 96 / 72;
const GAP = 14;
const PADX = 22;
const PADY = 18;
const MAX_PIXELS = 36e6;

export function installView(ctx, { scroller, inner }) {
  const V = {
    zoom: 1, fit: 'width', layout: 'cont', viewRot: 0, pgs: new Map(), pos: [], rows: [], s: CSS_PER_PT,
    pointer: null, hand: false, editing: null, totalH: 0, contentW: 0, renderers: 0, zoomTimer: 0, dragging: false,
    highlights: new Map(), hlCurrent: null,
  };
  ctx.view = V;
  const doc = () => ctx.doc;
  const n = () => ctx.doc.pages.length;
  const rotOf = (i) => (((doc().pages[i]?.rotate || 0) + V.viewRot) % 360 + 360) % 360;
  V.rotOf = rotOf;
  const dispSize = (i) => { const b = ctx.pageBase(i); const r = rotOf(i); return r % 180 ? { w: b.h, h: b.w } : { w: b.w, h: b.h }; };

  // ---------- layout ----------
  function buildRows() {
    const total = n();
    if (V.layout === 'single') return total ? [[clamp(ctx.S.cur, 0, total - 1)]] : [];
    if (V.layout === 'two') { const r = []; for (let i = 0; i < total; i += 2) r.push(i + 1 < total ? [i, i + 1] : [i]); return r; }
    return Array.from({ length: total }, (_, i) => [i]);
  }

  function layout() {
    const s = V.s;
    V.rows = buildRows();
    V.pos = new Array(n());
    const cw = scroller.clientWidth;
    let y = PADY;
    let maxW = 0;
    const infos = V.rows.map((r) => {
      const ds = r.map((i) => dispSize(i));
      const w = ds.reduce((a, d) => a + d.w * s, 0) + GAP * (r.length - 1);
      const h = Math.max(...ds.map((d) => d.h * s));
      maxW = Math.max(maxW, w);
      return { r, ds, w, h };
    });
    V.contentW = Math.max(maxW + 2 * PADX, cw);
    for (const info of infos) {
      let x = (V.contentW - info.w) / 2;
      info.r.forEach((i, k) => {
        const d = info.ds[k];
        V.pos[i] = { x, y: y + (info.h - d.h * s) / 2, w: d.w * s, h: d.h * s, row: info };
        x += d.w * s + GAP;
      });
      y += info.h + GAP;
    }
    V.totalH = Math.max(0, y - GAP + PADY);
    inner.style.width = `${V.contentW}px`;
    inner.style.height = `${V.totalH}px`;
    for (const pg of V.pgs.values()) placePg(pg);
  }

  // ---------- zoom ----------
  const clampZoom = (z) => clamp(z, 0.1, 8);
  function fitZoom(mode) {
    const i = ctx.S.cur;
    if (!n()) return V.zoom;
    const row = V.layout === 'two' ? (V.rows.find((r) => r.includes(i)) || [i]) : [i];
    const pts = row.reduce((a, k) => a + dispSize(k).w, 0);
    const availW = scroller.clientWidth - 2 * PADX - GAP * (row.length - 1);
    let s = availW / pts;
    if (mode === 'page') s = Math.min(s, (scroller.clientHeight - 2 * PADY) / Math.max(...row.map((k) => dispSize(k).h)));
    return clampZoom(s / CSS_PER_PT);
  }
  function applyScale(zoom, anchor) {
    const old = V.s;
    V.zoom = clampZoom(zoom);
    V.s = V.zoom * CSS_PER_PT;
    // âncora: mantém a mesma posição (página + fração) sob o ponto de referência
    const rect = scroller.getBoundingClientRect();
    const ax = anchor ? anchor.x - rect.left : scroller.clientWidth / 2;
    const ay = anchor ? anchor.y - rect.top : scroller.clientHeight / 2;
    const cx = scroller.scrollLeft + ax;
    const cy = scroller.scrollTop + ay;
    let ref = null;
    for (let i = 0; i < V.pos.length; i++) { const p = V.pos[i]; if (p && cy >= p.y - GAP / 2 && cy <= p.y + p.h + GAP / 2) { ref = { i, fy: (cy - p.y) / p.h, fx: (cx - p.x) / p.w }; break; } }
    layout();
    if (ref && V.pos[ref.i]) {
      const p = V.pos[ref.i];
      scroller.scrollTop = p.y + ref.fy * p.h - ay;
      scroller.scrollLeft = p.x + ref.fx * p.w - ax;
    } else { const k = V.s / old; scroller.scrollTop = cy * k - ay; scroller.scrollLeft = cx * k - ax; }
    for (const pg of V.pgs.values()) applyPgScale(pg);
    clearTimeout(V.zoomTimer);
    V.zoomTimer = setTimeout(() => { updateVisible(); }, 140);
    ctx.emit('zoom', { zoom: V.zoom, fit: V.fit });
    updateVisible(true);
  }
  ctx.setZoom = (z, anchor) => { V.fit = null; applyScale(z, anchor); };
  ctx.zoomBy = (f, anchor) => ctx.setZoom(V.zoom * f, anchor);
  ctx.zoomIn = () => { const z = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 3, 4, 6, 8].find((v) => v > V.zoom + 0.005); ctx.setZoom(z || 8); };
  ctx.zoomOut = () => { const z = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 3, 4, 6, 8].reverse().find((v) => v < V.zoom - 0.005); ctx.setZoom(z || 0.1); };
  ctx.fitTo = (mode) => {
    if (mode === 'actual') { V.fit = null; applyScale(1); return; }
    V.fit = mode;
    applyScale(fitZoom(mode));
    if (mode === 'page') ctx.goTo(ctx.S.cur);
  };
  ctx.setLayout = (mode) => {
    if (V.layout === mode) return;
    V.layout = mode;
    ctx.prefs.layout = mode; ctx.savePrefs();
    const keep = ctx.S.cur;
    for (const pg of [...V.pgs.values()]) unmount(pg);
    layout();
    if (V.fit) applyScale(fitZoom(V.fit)); else updateVisible(true);
    ctx.goTo(keep);
    ctx.emit('layout', mode);
  };
  ctx.rotateView = (d = 90) => {
    V.viewRot = (((V.viewRot + d) % 360) + 360) % 360;
    for (const pg of [...V.pgs.values()]) unmount(pg);
    layout();
    if (V.fit) applyScale(fitZoom(V.fit)); else updateVisible(true);
    ctx.goTo(ctx.S.cur);
    ctx.emit('layout', V.layout);
  };

  // ---------- elementos das páginas ----------
  function mount(i) {
    if (V.pgs.has(i) || !V.pos[i]) return V.pgs.get(i);
    const el = document.createElement('div');
    el.className = 'pg';
    el.dataset.i = i;
    el.innerHTML = '<canvas class="cv"></canvas><div class="fr sh"></div><div class="textLayer"></div><div class="annotationLayer"></div><div class="fr ovl"></div><div class="selui"></div><div class="cap"></div>';
    const pg = { i, el, cv: el.querySelector('.cv'), sh: el.querySelector('.sh'), text: el.querySelector('.textLayer'), ann: el.querySelector('.annotationLayer'), ovl: el.querySelector('.ovl'), selui: el.querySelector('.selui'), cap: el.querySelector('.cap'), key: null, tlKey: null, annKey: null, token: 0, task: null, objs: new Map(), ready: false };
    inner.append(el);
    V.pgs.set(i, pg);
    placePg(pg);
    refreshOverlay(i);
    drawHighlights(pg);
    return pg;
  }
  function unmount(pg) {
    try { pg.task?.cancel(); } catch { /* ok */ }
    pg.token = -1;
    pg.el.remove();
    V.pgs.delete(pg.i);
  }
  function placePg(pg) {
    const p = V.pos[pg.i];
    if (!p) return;
    const el = pg.el;
    el.style.left = `${p.x}px`; el.style.top = `${p.y}px`; el.style.width = `${p.w}px`; el.style.height = `${p.h}px`;
    applyPgScale(pg);
  }
  function applyPgScale(pg) {
    const s = V.s;
    const p = V.pos[pg.i];
    if (!p) return;
    const { w: w0, h: h0 } = ctx.pageBase(pg.i);
    const r = rotOf(pg.i);
    const el = pg.el;
    el.style.setProperty('--scale-factor', s);
    el.style.setProperty('--total-scale-factor', s);
    el.style.setProperty('--user-unit', 1);
    el.style.setProperty('--scale-round-x', '1px');
    el.style.setProperty('--scale-round-y', '1px');
    el.style.setProperty('--s', s);
    pg.cv.style.width = `${p.w}px`; pg.cv.style.height = `${p.h}px`;
    const t = frameTransform(r, w0, h0, s);
    for (const f of [pg.sh, pg.ovl]) { f.style.width = `${w0}px`; f.style.height = `${h0}px`; f.style.transform = `${t === 'none' ? '' : `${t} `}scale(${s})`; }
    pg.selui.style.width = `${w0 * s}px`; pg.selui.style.height = `${h0 * s}px`; pg.selui.style.transform = t;
    for (const l of [pg.text, pg.ann]) { l.style.width = `${p.w}px`; l.style.height = `${p.h}px`; }
    ctx.emit('pgscale', { page: pg.i });
  }

  // ---------- overlay de objetos ----------
  const sig = (o) => JSON.stringify(o, (k, v) => (k === 'data' && typeof v === 'string' ? v.length : v));
  const sigNP = (o) => JSON.stringify(o, (k, v) => (k === 'data' && typeof v === 'string' ? v.length : (k === 'x' || k === 'y' || k === 'w' || k === 'h') ? undefined : v));
  function refreshOverlay(i) {
    const pg = V.pgs.get(i);
    if (!pg) return;
    const objs = doc().pages[i]?.objs || [];
    const old = pg.objs;
    const next = new Map();
    const frag = [];
    for (const o of objs) {
      const sg = sig(o);
      let rec = old.get(o.id);
      if (V.editing && V.editing.page === i && V.editing.id === o.id && rec) { rec.sig = sg; next.set(o.id, rec); frag.push(rec.el); continue; }
      if (!rec || rec.sig !== sg) {
        const np = sigNP(o);
        if (rec && rec.np === np && isBoxy(o) && !o.cover) { placeBox(rec.el, o); rec.sig = sg; } else { rec?.el.remove(); rec = { el: makeObjEl(o), sig: sg, np }; }
      }
      next.set(o.id, rec);
      frag.push(rec.el);
    }
    for (const [id, rec] of old) if (!next.has(id)) rec.el.remove();
    // ordem do z-index = ordem no vetor
    let prev = null;
    for (const el of frag) {
      if (el.parentNode !== pg.ovl) pg.ovl.insertBefore(el, prev ? prev.nextSibling : pg.ovl.firstChild);
      else if (prev ? el.previousSibling !== prev : el !== pg.ovl.firstChild) pg.ovl.insertBefore(el, prev ? prev.nextSibling : pg.ovl.firstChild);
      prev = el;
    }
    pg.objs = next;
    ctx.emit('overlay', { page: i });
  }
  ctx.refreshOverlay = refreshOverlay;
  ctx.objEl = (page, id) => V.pgs.get(page)?.objs.get(id)?.el || null;
  ctx.pageEl = (i) => V.pgs.get(i)?.el || null;
  ctx.ovlEl = (i) => V.pgs.get(i)?.ovl || null;
  ctx.seluiEl = (i) => V.pgs.get(i)?.selui || null;
  ctx.mountedPages = () => [...V.pgs.keys()];

  // ---------- renderização do canvas, texto e anotações ----------
  const queue = new Set();
  function schedule() {
    if (V.renderers >= 2) return;
    const mid = scroller.scrollTop + scroller.clientHeight / 2;
    let best = null;
    let bd = Infinity;
    for (const pg of queue) {
      const p = V.pos[pg.i];
      if (!p) { queue.delete(pg); continue; }
      const d = Math.abs(p.y + p.h / 2 - mid);
      if (d < bd) { bd = d; best = pg; }
    }
    if (!best) return;
    queue.delete(best);
    V.renderers++;
    renderPg(best).catch((e) => { if (e?.name !== 'RenderingCancelledException') console.warn('render', e); }).finally(() => { V.renderers--; schedule(); });
    schedule();
  }

  const renderKey = (pg) => {
    const p = doc().pages[pg.i];
    return `${ctx.S.gen}|${p?.src}|${p?.index}|${rotOf(pg.i)}|${(V.s).toFixed(3)}|${devicePixelRatio}`;
  };

  async function renderPg(pg) {
    const i = pg.i;
    const p = doc().pages[i];
    if (!p || V.pgs.get(i) !== pg) return;
    const key = renderKey(pg);
    if (pg.key === key && pg.ready) return;
    pg.key = key;
    const token = (V.tokenSeq = (V.tokenSeq || 0) + 1);
    pg.token = token;
    try { pg.task?.cancel(); } catch { /* ok */ }
    const alive = () => pg.token === token && V.pgs.get(i) === pg;
    const s = V.s;
    const rot = rotOf(i);
    const { w: w0, h: h0 } = ctx.pageBase(i);
    const ptsW = rot % 180 ? h0 : w0;
    const ptsH = rot % 180 ? w0 : h0;
    const pxPerPt = Math.min(s * devicePixelRatio, Math.sqrt(MAX_PIXELS / (ptsW * ptsH)));
    const canvas = document.createElement('canvas');
    canvas.className = 'cv';
    canvas.width = Math.max(1, Math.round(ptsW * pxPerPt));
    canvas.height = Math.max(1, Math.round(ptsH * pxPerPt));
    const g = canvas.getContext('2d', { alpha: false });
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    const swap = () => { canvas.style.width = pg.cv.style.width; canvas.style.height = pg.cv.style.height; pg.cv.replaceWith(canvas); pg.cv = canvas; };
    if (!p.src || !ctx.pdfDoc(p.src)) { swap(); pg.ready = true; return; }
    await ctx.ensureImported(i);
    const page = await ctx.pdfPage(i);
    if (!alive() || !page) return;
    const vp = page.getViewport({ scale: canvas.width / ptsW, rotation: rot });
    ctx.prepareStorage(p.src, true);
    const task = page.render({ canvasContext: g, viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE_STORAGE, background: '#ffffff' });
    pg.task = task;
    try { await task.promise; } catch (e) { if (e?.name === 'RenderingCancelledException') return; throw e; }
    if (!alive()) return;
    swap();
    pg.ready = true;
    // camada de texto e de anotações (só refazem quando muda a rotação/fonte)
    const cssVp = page.getViewport({ scale: s, rotation: rot });
    const tlKey = `${ctx.S.gen}|${p.src}|${p.index}|${rot}`;
    if (pg.tlKey !== tlKey) {
      pg.tlKey = tlKey;
      pg.text.replaceChildren();
      try {
        const tl = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: pg.text, viewport: cssVp });
        await tl.render();
        if (!alive()) return;
        pg.text.append(Object.assign(document.createElement('div'), { className: 'endOfContent' }));
        pg.text.style.width = `${V.pos[i].w}px`; pg.text.style.height = `${V.pos[i].h}px`;
      } catch { /* sem texto */ }
    }
    const annKey = `${tlKey}|${pg.annVer || 0}`;
    if (pg.annKey !== annKey) {
      pg.annKey = annKey;
      pg.ann.replaceChildren();
      try {
        const list = (await ctx.annotsOf(p.src, p.index)).filter((a) => a.annotationType === pdfjs.AnnotationType.WIDGET || a.annotationType === pdfjs.AnnotationType.LINK);
        if (list.length && alive()) {
          const layer = new pdfjs.AnnotationLayer({ div: pg.ann, page, viewport: cssVp.clone({ dontFlip: true }), linkService: ctx.linkService, annotationStorage: ctx.pdfDoc(p.src).annotationStorage, accessibilityManager: null, annotationCanvasMap: null, annotationEditorUIManager: null, structTreeLayer: null });
          await layer.render({ annotations: list, imageResourcesPath: '', renderForms: true, linkService: ctx.linkService, downloadManager: null, enableScripting: false, hasJSActions: false, fieldObjects: null });
          pg.ann.style.width = `${V.pos[i].w}px`; pg.ann.style.height = `${V.pos[i].h}px`;
        }
      } catch (e) { console.warn('anotações', e); }
    }
    ctx.emit('pgrendered', { page: i });
  }

  // valores de formulário -> doc.fields
  inner.addEventListener('change', (e) => {
    if (!e.target.closest?.('.annotationLayer')) return;
    ctx.syncFields().then((changed) => { if (changed) ctx.commit('Preencher formulário'); });
  });

  // ---------- visibilidade ----------
  let raf = 0;
  function updateVisible(now) {
    if (now) { doUpdate(); return; }
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; doUpdate(); });
  }
  function doUpdate() {
    if (!n()) return;
    const top = scroller.scrollTop;
    const H = scroller.clientHeight;
    const lo = top - H * 1.2;
    const hi = top + H * 2.2;
    const want = new Set();
    // busca binária do primeiro visível (as páginas estão em ordem de y por linha)
    let a = 0; let b = n() - 1;
    while (a < b) { const m = (a + b) >> 1; const p = V.pos[m]; if (p && p.y + p.h < lo) a = m + 1; else b = m; }
    for (let i = Math.max(0, a - 2); i < n(); i++) { const p = V.pos[i]; if (!p) continue; if (p.y > hi) break; if (p.y + p.h >= lo) want.add(i); }
    for (const pg of [...V.pgs.values()]) if (!want.has(pg.i)) { queue.delete(pg); unmount(pg); }
    for (const i of want) { const pg = mount(i); if (pg && (!pg.ready || pg.key !== renderKey(pg)) && !(V.zoomTimer && pg.ready)) queue.add(pg); }
    if (!V.zoomTimer) for (const pg of V.pgs.values()) if (pg.key !== renderKey(pg)) queue.add(pg);
    schedule();
    // página atual: a que ocupa o ponto a 40% da altura da janela
    const ref = top + H * 0.4;
    let cur = ctx.S.cur;
    if (V.layout === 'single') cur = ctx.S.cur;
    else {
      let best = -1;
      for (let i = a; i < n(); i++) { const p = V.pos[i]; if (!p) continue; if (ref >= p.y - GAP && ref <= p.y + p.h + GAP) { best = i; break; } if (p.y > ref) { best = Math.max(0, i - 1); break; } }
      if (best < 0) best = top <= 1 ? 0 : n() - 1;
      cur = best;
    }
    if (cur !== ctx.S.cur) { ctx.S.cur = cur; ctx.emit('page', cur); }
  }
  V.zoomTimer = 0;
  scroller.addEventListener('scroll', () => { updateVisible(); ctx.emit('scroll', {}); }, { passive: true });
  let roRaf = 0;
  new ResizeObserver(() => { cancelAnimationFrame(roRaf); roRaf = requestAnimationFrame(() => { if (!n()) return; if (V.fit) applyScale(fitZoom(V.fit), null); else { layout(); updateVisible(true); } }); }).observe(scroller);

  // ---------- navegação ----------
  ctx.currentPage = () => ctx.S.cur;
  ctx.goTo = (i, { y = 0, smooth = false } = {}) => {
    i = clamp(i, 0, Math.max(0, n() - 1));
    if (V.layout === 'single' && ctx.S.cur !== i) { ctx.S.cur = i; for (const pg of [...V.pgs.values()]) unmount(pg); layout(); if (V.fit) applyScale(fitZoom(V.fit)); ctx.emit('page', i); }
    const p = V.pos[i];
    if (!p) return;
    const top = p.y - 10 + y * V.s;
    scroller.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
    if (ctx.S.cur !== i) { ctx.S.cur = i; ctx.emit('page', i); }
    updateVisible(true);
  };
  // rola para que o retângulo (em pontos da página) apareça
  ctx.scrollToRect = (i, r) => {
    const p = V.pos[i];
    if (!p) return;
    const [X, Y] = rotPt(rotOf(i), r.x, r.y, ctx.pageBase(i).w, ctx.pageBase(i).h);
    const ty = p.y + Y * V.s;
    if (ty < scroller.scrollTop + 40 || ty > scroller.scrollTop + scroller.clientHeight - 80) scroller.scrollTop = ty - scroller.clientHeight / 3;
    const tx = p.x + X * V.s;
    if (tx < scroller.scrollLeft + 20 || tx > scroller.scrollLeft + scroller.clientWidth - 40) scroller.scrollLeft = tx - scroller.clientWidth / 2;
    updateVisible(true);
  };

  // ---------- coordenadas ----------
  // client (tela) -> pontos da página sem rotação
  ctx.toPage = (i, cx, cy) => {
    const pg = V.pgs.get(i);
    const el = pg?.el;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const p = V.pos[i];
    const sx = rect.width ? p.w / rect.width : 1;
    const sy = rect.height ? p.h / rect.height : 1;
    const X = ((cx - rect.left) * sx) / V.s;
    const Y = ((cy - rect.top) * sy) / V.s;
    const { w, h } = ctx.pageBase(i);
    const [x, y] = unrotPt(rotOf(i), X, Y, w, h);
    return { x, y };
  };
  // retângulo em pontos da página -> client
  ctx.toClient = (i, x, y) => {
    const el = V.pgs.get(i)?.el;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const { w, h } = ctx.pageBase(i);
    const [X, Y] = rotPt(rotOf(i), x, y, w, h);
    return { x: rect.left + X * V.s * (rect.width / V.pos[i].w), y: rect.top + Y * V.s * (rect.height / V.pos[i].h) };
  };
  // qual página está sob o ponto client
  ctx.pageAt = (cx, cy) => {
    for (const pg of V.pgs.values()) { const r = pg.el.getBoundingClientRect(); if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return { page: pg.i, ...ctx.toPage(pg.i, cx, cy) }; }
    return null;
  };

  // ---------- zoom por roda/pinça ----------
  scroller.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const d = e.deltaY;
    const f = Math.exp(-d * (Math.abs(d) >= 50 ? 0.0011 : 0.01));
    ctx.zoomBy(f, { x: e.clientX, y: e.clientY });
  }, { passive: false });

  // ---------- ferramenta de ponteiro (captura) ----------
  ctx.setPointerTool = (spec) => {
    const prev = V.pointer;
    if (prev && prev !== spec) { try { prev.onCancel?.(); } catch (e) { console.error(e); } }
    V.pointer = spec || null;
    inner.classList.toggle('ptool', !!spec);
    inner.style.setProperty('--ptool-cursor', spec?.cursor || 'crosshair');
    ctx.emit('pointer', spec || null);
  };
  ctx.pointerTool = () => V.pointer;
  let capture = null;
  inner.addEventListener('pointerdown', (e) => {
    const cap = e.target.closest?.('.cap');
    if (!cap || !V.pointer || e.button !== 0) return;
    const i = +cap.closest('.pg').dataset.i;
    const pt = ctx.toPage(i, e.clientX, e.clientY);
    capture = { i, cap, id: e.pointerId };
    try { cap.setPointerCapture(e.pointerId); } catch { /* ok */ }
    e.preventDefault();
    V.pointer.onDown?.({ page: i, x: pt.x, y: pt.y, e });
  });
  inner.addEventListener('pointermove', (e) => {
    if (!V.pointer) return;
    if (capture) { const pt = ctx.toPage(capture.i, e.clientX, e.clientY); V.pointer.onMove?.({ page: capture.i, x: pt.x, y: pt.y, e, down: true }); return; }
    const cap = e.target.closest?.('.cap');
    if (!cap) return;
    const i = +cap.closest('.pg').dataset.i;
    const pt = ctx.toPage(i, e.clientX, e.clientY);
    V.pointer.onMove?.({ page: i, x: pt.x, y: pt.y, e, down: false });
  });
  const up = (e) => {
    if (!capture || !V.pointer) { capture = null; return; }
    const c = capture; capture = null;
    try { c.cap.releasePointerCapture(c.id); } catch { /* ok */ }
    const pt = ctx.toPage(c.i, e.clientX, e.clientY);
    V.pointer.onUp?.({ page: c.i, x: pt.x, y: pt.y, e });
  };
  inner.addEventListener('pointerup', up);
  inner.addEventListener('pointercancel', up);

  // ---------- ferramenta mão ----------
  ctx.setHand = (on) => { V.hand = !!on; scroller.classList.toggle('hand', !!on); ctx.emit('hand', !!on); };
  let pan = null;
  scroller.addEventListener('mousedown', (e) => {
    if (!V.hand || e.button !== 0) return;
    pan = { x: e.clientX, y: e.clientY, sl: scroller.scrollLeft, st: scroller.scrollTop };
    scroller.classList.add('panning');
    e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => { if (!pan) return; scroller.scrollLeft = pan.sl - (e.clientX - pan.x); scroller.scrollTop = pan.st - (e.clientY - pan.y); });
  window.addEventListener('mouseup', () => { pan = null; scroller.classList.remove('panning'); });

  // ---------- seleção de texto ----------
  // devolve [{ page, rects: [{x,y,w,h}], text }] da seleção atual do navegador
  ctx.getTextSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const res = [];
    for (const pg of V.pgs.values()) {
      if (!range.intersectsNode(pg.text)) continue;
      const rects = [];
      let text = '';
      for (const span of pg.text.querySelectorAll('span')) {
        if (!range.intersectsNode(span)) continue;
        const tn = span.firstChild;
        let r;
        let piece = span.textContent;
        if (tn && tn.nodeType === 3 && (span.contains(range.startContainer) || span.contains(range.endContainer))) {
          const sub = document.createRange();
          const so = span.contains(range.startContainer) ? range.startOffset : 0;
          const eo = span.contains(range.endContainer) ? range.endOffset : tn.length;
          if (eo <= so) continue;
          sub.setStart(tn, so); sub.setEnd(tn, eo);
          r = sub.getBoundingClientRect();
          piece = tn.data.slice(so, eo);
        } else r = span.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const a = ctx.toPage(pg.i, r.left, r.top);
        const b = ctx.toPage(pg.i, r.right, r.bottom);
        rects.push({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
        text += (text && !/\s$/.test(text) ? ' ' : '') + piece;
      }
      if (rects.length) res.push({ page: pg.i, rects: mergeRects(rects), text: text.trim() });
    }
    return res.length ? res : null;
  };
  function mergeRects(rects) {
    const rs = rects.map((r) => ({ ...r })).sort((a, b) => (Math.abs(a.y - b.y) < Math.min(a.h, b.h) * 0.5 ? a.x - b.x : a.y - b.y));
    const out = [];
    for (const r of rs) {
      const l = out[out.length - 1];
      if (l && Math.abs(l.y - r.y) < Math.min(l.h, r.h) * 0.5 && r.x <= l.x + l.w + Math.max(l.h, r.h) * 0.6) {
        const x1 = Math.max(l.x + l.w, r.x + r.w); const y0 = Math.min(l.y, r.y); const y1 = Math.max(l.y + l.h, r.y + r.h);
        l.w = x1 - l.x; l.y = y0; l.h = y1 - y0;
      } else out.push(r);
    }
    return out;
  }

  // ---------- realces da busca ----------
  function drawHighlights(pg) {
    pg.sh.replaceChildren();
    const list = V.highlights.get(pg.i);
    if (!list) return;
    list.forEach((r) => {
      const d = document.createElement('div');
      d.className = `hl${V.hlCurrent && V.hlCurrent.m === r.m ? ' cur' : ''}`;
      Object.assign(d.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      pg.sh.append(d);
    });
  }
  ctx.setHighlights = (map, current) => {
    V.highlights = map || new Map(); V.hlCurrent = current || null;
    for (const pg of V.pgs.values()) drawHighlights(pg);
  };

  // ---------- eventos do documento ----------
  ctx.on('objs', ({ page }) => { if (page == null) { for (const pg of V.pgs.values()) refreshOverlay(pg.i); } else refreshOverlay(page); });
  const relayoutAll = (keep) => {
    for (const pg of [...V.pgs.values()]) unmount(pg);
    queue.clear();
    layout();
    if (V.fit && !keep) applyScale(fitZoom(V.fit)); else updateVisible(true);
  };
  ctx.on('open', ({ keepView }) => {
    const top = scroller.scrollTop; const left = scroller.scrollLeft;
    V.viewRot = keepView ? V.viewRot : 0;
    relayoutAll(keepView);
    if (keepView) { scroller.scrollTop = top; scroller.scrollLeft = left; updateVisible(true); } else { scroller.scrollTop = 0; scroller.scrollLeft = 0; if (V.fit) applyScale(fitZoom(V.fit)); }
    ctx.emit('page', ctx.S.cur);
  });
  ctx.on('close', () => relayoutAll());
  ctx.on('pages', () => { const top = scroller.scrollTop; relayoutAll(true); scroller.scrollTop = top; updateVisible(true); });
  ctx.on('fields-restored', () => { for (const pg of V.pgs.values()) { pg.annVer = (pg.annVer || 0) + 1; pg.ready = false; queue.add(pg); } schedule(); });
  ctx.refreshPages = () => relayoutAll(true);
  ctx.view.relayout = () => { layout(); updateVisible(true); };
  ctx.view.updateVisible = updateVisible;
  ctx.view.fitZoom = fitZoom;
  ctx.view.hasPage = (i) => V.pgs.has(i);
  if (ctx.prefs.layout) V.layout = ctx.prefs.layout;
  return V;
}
