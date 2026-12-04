// Apresentação do quadro: tela cheia, um quadro por vez (setas/clique), com caneta, marca-texto, laser e borracha por cima.
// Os traços feitos na apresentação são temporários (somem ao trocar de quadro ou sair) ou, com "Manter no quadro", viram traços do quadro.
import * as M from './model.js';
import { drawFrame, fitView, drawLaser, pruneTrails } from './render.js';

const PALETTE = ['auto', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5'];

export function installPresent(B, { root, toast }) {
  const cv = root.querySelector('#pcv');
  const ctx = cv.getContext('2d');
  const bar = root.querySelector('#pbar');
  const num = root.querySelector('#pnum');
  const colorsEl = root.querySelector('#pcolors');
  let P = null; // estado da apresentação
  let raf = 0, idleTimer = 0, drag = null;

  const frame = () => B.doc.frames[P.fi];
  const view = () => (P.views[frame().id] ||= fitView(frame(), P.W, P.H, 48, 1.6));
  const toWorld = (sx, sy) => { const v = view(); return [v.x + sx / v.z, v.y + sy / v.z]; };
  const toScreen = (x, y) => { const v = view(); return [(x - v.x) * v.z, (y - v.y) * v.z]; };
  const inkOf = (f) => (P.ink[f.id] ||= []);

  function resize() {
    if (!P) return;
    const d = window.devicePixelRatio || 1;
    P.W = window.innerWidth; P.H = window.innerHeight;
    cv.width = Math.round(P.W * d); cv.height = Math.round(P.H * d);
    cv.style.width = `${P.W}px`; cv.style.height = `${P.H}px`;
    P.d = d; P.views = {};
    invalidate();
  }
  const invalidate = () => { if (P && !raf) raf = requestAnimationFrame(paint); };
  function paint() {
    raf = 0;
    if (!P) return;
    ctx.setTransform(P.d, 0, 0, P.d, 0, 0);
    const f = frame();
    drawFrame(ctx, f, B.doc, view(), P.W, P.H, { clip: true, ink: [...inkOf(f), ...(drag?.live ? [drag.live] : [])] });
    const now = performance.now();
    pruneTrails(P.trails, now);
    if (P.trails.length) { drawLaser(ctx, P.trails, view(), now, toScreen); invalidate(); }
    if (P.hover && P.mode === 'eraser') {
      ctx.save(); ctx.strokeStyle = '#888'; ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.beginPath(); ctx.arc(P.hover[0], P.hover[1], 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
    }
  }

  function syncBar() {
    num.textContent = `${P.fi + 1} / ${B.doc.frames.length}`;
    bar.querySelectorAll('[data-p]').forEach((b) => {
      const k = b.dataset.p;
      b.classList.toggle('on', k === P.mode || (k === 'keep' && P.keep));
    });
    colorsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.c === P.color));
    root.dataset.mode = P.mode;
    cv.style.cursor = P.mode === 'pointer' ? 'default' : P.mode === 'laser' || P.mode === 'eraser' ? 'none' : 'crosshair';
    bar.querySelector('[data-p="prev"]').disabled = P.fi === 0;
    bar.querySelector('[data-p="next"]').disabled = P.fi === B.doc.frames.length - 1;
  }
  function go(i) {
    if (!P) return;
    i = Math.max(0, Math.min(B.doc.frames.length - 1, i));
    if (i === P.fi) return;
    P.ink[frame().id] = []; // os traços temporários ficam só no quadro em que foram feitos
    P.fi = i; P.trails.length = 0;
    syncBar(); invalidate();
  }
  function setMode(m) { P.mode = m; if (m === 'hl' && P.color === 'auto') P.color = '#fdd835'; syncBar(); invalidate(); }
  function wake() {
    root.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => root.classList.add('idle'), 2600);
  }

  colorsEl.innerHTML = PALETTE.map((c) => `<button data-c="${c}" title="${c === 'auto' ? 'Preto/branco' : c}" class="sw${c === 'auto' ? ' auto' : ''}" style="${c === 'auto' ? '' : `background:${c}`}"></button>`).join('');
  colorsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { P.color = b.dataset.c; if (P.mode === 'pointer' || P.mode === 'eraser' || P.mode === 'laser') P.mode = 'pen'; syncBar(); } });
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]');
    if (!b || !P) return;
    const k = b.dataset.p;
    if (k === 'prev') go(P.fi - 1);
    else if (k === 'next') go(P.fi + 1);
    else if (k === 'exit') api.exit();
    else if (k === 'clear') api.clear();
    else if (k === 'keep') { P.keep = !P.keep; toast(P.keep ? 'Os próximos traços serão mantidos no quadro' : 'Os traços da apresentação voltam a ser temporários', 1800); syncBar(); }
    else setMode(k);
  });
  bar.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---------- ponteiro ----------
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const swWorld = () => (P.mode === 'hl' ? 28 : 5) / view().z;
  const pressure = (e) => (e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5);
  cv.addEventListener('pointerdown', (e) => {
    if (!P) return;
    wake();
    const [sx, sy] = local(e);
    cv.setPointerCapture(e.pointerId);
    const [wx, wy] = toWorld(sx, sy);
    if (P.mode === 'pointer') { drag = { type: 'click', sx, sy }; return; }
    if (P.mode === 'pen' || P.mode === 'hl') {
      const live = { id: 'pl', t: 'stroke', kind: P.mode, color: P.color, sw: swWorld(), x: 0, y: 0, w: 1, h: 1, r: 0, pts: [[wx, wy, pressure(e)]] };
      drag = { type: 'draw', live };
    } else if (P.mode === 'laser') {
      drag = { type: 'laser' }; laser(wx, wy, true);
    } else if (P.mode === 'eraser') { drag = { type: 'erase', n: 0 }; erase(wx, wy); }
    invalidate();
  });
  cv.addEventListener('pointermove', (e) => {
    if (!P) return;
    wake();
    const [sx, sy] = local(e);
    P.hover = [sx, sy];
    const [wx, wy] = toWorld(sx, sy);
    if (!drag) { if (P.mode === 'laser') laser(wx, wy); invalidate(); return; }
    if (drag.type === 'draw') {
      const pts = drag.live.pts, l = pts[pts.length - 1];
      if (e.shiftKey) drag.live.pts = [pts[0], [wx, wy, 0.5]];
      else if (Math.hypot(wx - l[0], wy - l[1]) * view().z >= 1.2) pts.push([wx, wy, pressure(e)]);
    } else if (drag.type === 'laser') laser(wx, wy);
    else if (drag.type === 'erase') erase(wx, wy);
    invalidate();
  });
  cv.addEventListener('pointerup', (e) => {
    if (!P || !drag) return;
    const d = drag; drag = null;
    const [sx, sy] = local(e);
    if (d.type === 'click') { if (Math.hypot(sx - d.sx, sy - d.sy) < 5) go(e.button === 2 ? P.fi - 1 : P.fi + 1); }
    else if (d.type === 'draw') {
      const z = view().z;
      let pts = d.live.pts;
      if (pts.length === 1) pts = [pts[0], [pts[0][0] + 0.01, pts[0][1] + 0.01, pts[0][2]]];
      pts = M.simplify(pts, 0.35 / z);
      if (P.keep) {
        const s = M.makeStroke(d.live.kind, d.live.color, d.live.sw, pts);
        s.pres = 1; // marca de quem foi feito na apresentação (só para a borracha)
        frame().items.push(s);
        P.kept.add(s.id);
        B.commit('Desenho na apresentação');
      } else inkOf(frame()).push({ ...d.live, id: M.uid(), pts });
    } else if (d.type === 'erase' && d.n) B.commit('Apagar na apresentação');
    invalidate();
  });
  cv.addEventListener('contextmenu', (e) => { e.preventDefault(); if (P.mode === 'pointer') go(P.fi - 1); });
  cv.addEventListener('pointerleave', () => { if (P) { P.hover = null; invalidate(); } });

  function laser(wx, wy, fresh) {
    const now = performance.now();
    let t = P.trails[P.trails.length - 1];
    if (fresh || !t || now - t.pts[t.pts.length - 1].t > 350) { t = { pts: [] }; P.trails.push(t); }
    t.pts.push({ x: wx, y: wy, t: now });
  }
  function erase(wx, wy) {
    const f = frame(), R = 14 / view().z;
    const ink = inkOf(f);
    for (let i = ink.length - 1; i >= 0; i--) if (M.polyDist(wx, wy, ink[i].pts) <= R + ink[i].sw / 2) { ink.splice(i, 1); drag.n += 0; invalidate(); return; }
    // traços mantidos nesta apresentação
    for (let i = f.items.length - 1; i >= 0; i--) {
      const it = f.items[i];
      if (it.t === 'stroke' && P.kept.has(it.id) && M.hit(it, wx, wy, R, f)) { M.removeItems(f, [it.id]); P.kept.delete(it.id); drag.n++; return; }
    }
  }

  // ---------- teclado ----------
  const api = {
    get active() { return !!P; },
    get state() { return P; },
    next: () => go(P.fi + 1), prev: () => go(P.fi - 1), go, setMode,
    clear() { if (!P) return; P.ink[frame().id] = []; P.trails.length = 0; invalidate(); },
    setKeep(v) { P.keep = !!v; syncBar(); },
    setColor(c) { P.color = c; syncBar(); },
    inkCount: () => (P ? inkOf(frame()).length : 0),
    key(e) {
      const k = e.key;
      if (k === 'Escape') { api.exit(); return true; }
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(k)) { go(P.fi + 1); return true; }
      if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { go(P.fi - 1); return true; }
      if (k === 'Home') { go(0); return true; }
      if (k === 'End') { go(B.doc.frames.length - 1); return true; }
      const m = { a: 'pointer', p: 'pen', r: 'hl', l: 'laser', e: 'eraser' }[k.toLowerCase()];
      if (m && !e.ctrlKey && !e.metaKey) { setMode(m); return true; }
      if (k.toLowerCase() === 'c' && !e.ctrlKey) { api.clear(); return true; }
      return false;
    },
    async start({ fullscreen = true, from } = {}) {
      if (P) return;
      B.cancelEdit?.();
      P = { fi: from ?? B.fi, mode: 'pointer', color: '#e53935', keep: false, ink: {}, kept: new Set(), trails: [], views: {}, W: innerWidth, H: innerHeight, d: 1, fullscreen };
      root.hidden = false;
      document.body.classList.add('presenting');
      if (fullscreen) { try { await window.api.call('board:fullscreen', { on: true }); } catch { /* sem tela cheia */ } }
      resize();
      syncBar(); wake();
      B.emit('present', true);
    },
    async exit() {
      if (!P) return;
      const fi = P.fi, fs = P.fullscreen;
      root.hidden = true;
      document.body.classList.remove('presenting');
      P = null; drag = null;
      if (fs) { try { await window.api.call('board:fullscreen', { on: false }); } catch { /* ignora */ } }
      B.gotoFrame(fi);
      B.view(); B.invalidate(); B.emit('present', false);
    },
  };
  window.addEventListener('resize', () => { if (P) resize(); });
  root.addEventListener('mousemove', () => { if (P) wake(); });
  B.presenter = api;
  return api;
}
