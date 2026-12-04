// Palco do quadro: canvas com pan/zoom, ferramentas (selecionar, desenhar, borracha, laser, notas, formas, conectores),
// transformação da seleção e edição de texto no lugar.
import * as M from './model.js';
import { drawFrame, fitView, textBoxHeight, FONT, LH, PAD, setImageReadyHandler, drawLaser, pruneTrails } from './render.js';

const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const CURSORS = ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MIN_Z = 0.03, MAX_Z = 8;

export function installStage(B, { stage, cv, textLayer }) {
  const ctx = cv.getContext('2d');
  let dpr = 1, raf = 0, drag = null, editing = null, space = false, pinch = null;
  let hover = null; // posição do ponteiro (tela) para a borracha e o laser
  let accent = '#9f6700';
  const trails = [];
  const touches = new Map();
  B.trails = trails;

  // ---------- vista ----------
  B.view = () => {
    const f = B.frame();
    return (B.views[f.id] ||= f.items.length || f.fmt ? fitView(f, B.W, B.H, 70, 1) : { x: -B.W / 2, y: -B.H / 2, z: 1 });
  };
  const toWorld = (sx, sy) => { const v = B.view(); return [v.x + sx / v.z, v.y + sy / v.z]; };
  const toScreen = (x, y) => { const v = B.view(); return [(x - v.x) * v.z, (y - v.y) * v.z]; };
  B.toWorld = toWorld; B.toScreen = toScreen;
  B.viewCenter = () => toWorld(B.W / 2, B.H / 2);
  B.invalidate = () => { if (!raf) raf = requestAnimationFrame(paint); };
  B.zoomAt = (sx, sy, nz) => {
    const v = B.view();
    nz = clamp(nz, MIN_Z, MAX_Z);
    const wx = v.x + sx / v.z, wy = v.y + sy / v.z;
    v.z = nz; v.x = wx - sx / nz; v.y = wy - sy / nz;
    B.invalidate(); B.emit('view');
  };
  B.zoomBy = (f) => B.zoomAt(B.W / 2, B.H / 2, B.view().z * f);
  B.zoomTo = (z) => B.zoomAt(B.W / 2, B.H / 2, z);
  B.fit = () => { const f = B.frame(); B.views[f.id] = fitView(f, B.W, B.H, 70, 1.5); B.invalidate(); B.emit('view'); };
  B.panBy = (dx, dy) => { const v = B.view(); v.x += dx / v.z; v.y += dy / v.z; B.invalidate(); B.emit('view'); };
  B.setSpace = (v) => { space = v; setCursor(); };

  const resize = () => {
    const r = stage.getBoundingClientRect();
    B.W = Math.max(50, Math.round(r.width)); B.H = Math.max(50, Math.round(r.height));
    dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(B.W * dpr); cv.height = Math.round(B.H * dpr);
    cv.style.width = `${B.W}px`; cv.style.height = `${B.H}px`;
    B.invalidate(); B.emit('view');
  };
  new ResizeObserver(resize).observe(stage);
  setImageReadyHandler(() => { B.invalidate(); B.emit('thumbs'); });
  const readAccent = () => { accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || accent; B.invalidate(); };
  window.addEventListener('palettechange', () => setTimeout(readAccent, 0));
  readAccent();
  B.on('frame', () => { B.invalidate(); B.emit('view'); });
  B.on('sel', () => B.invalidate());
  B.on('change', () => B.invalidate());

  // ---------- seleção e acertos ----------
  B.hitTest = (wx, wy) => {
    const f = B.frame(), tol = 6 / B.view().z;
    for (let i = f.items.length - 1; i >= 0; i--) { const it = f.items[i]; if (!it.lock && M.hit(it, wx, wy, tol, f)) return it; }
    return null;
  };
  function selBox() {
    const items = B.selItems().filter((i) => i.t !== 'conn');
    if (!items.length) return null;
    if (items.length === 1) { const it = items[0]; return { x: it.x, y: it.y, w: it.w, h: it.h, r: it.r || 0, single: it }; }
    const b = M.unionBounds(items, B.frame());
    return { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, r: 0, multi: items };
  }
  const boxPt = (b, lx, ly) => M.rot(b.x + lx, b.y + ly, b.x + b.w / 2, b.y + b.h / 2, b.r);
  function handleAt(sx, sy) {
    const b = selBox();
    if (!b || B.tool !== 'select') return null;
    const z = B.view().z;
    const near = (wx, wy) => { const [px, py] = toScreen(wx, wy); return Math.hypot(px - sx, py - sy) <= 9; };
    if (near(...boxPt(b, b.w / 2, -30 / z))) return { type: 'rotate' };
    for (let i = 0; i < 8; i++) {
      if (b.single?.t === 'text' && HANDLES[i][1] !== 0) continue;
      const [hx, hy] = HANDLES[i];
      if (near(...boxPt(b, ((hx + 1) / 2) * b.w, ((hy + 1) / 2) * b.h))) return { type: 'resize', hx, hy, idx: i };
    }
    return null;
  }

  // ---------- desenho ----------
  function paint() {
    raf = 0;
    const f = B.frame(), v = B.view();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawFrame(ctx, f, B.doc, v, B.W, B.H, { live: B.live, editingId: editing?.it.id });
    overlays(f, v);
    if (editing) placeEditor();
    const now = performance.now();
    pruneTrails(trails, now);
    if (trails.length) { drawLaser(ctx, trails, v, now); B.invalidate(); }
  }
  function overlays(f, v) {
    const S = (x, y) => toScreen(x, y);
    const path = (pts, close) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (close) ctx.closePath(); };
    // seleção
    if (B.tool === 'select' || B.tool === 'lasso') {
      const sel = B.selItems();
      ctx.save();
      ctx.strokeStyle = accent; ctx.lineWidth = 1.5;
      const multi = sel.length > 1;
      for (const it of sel) {
        if (it.t === 'conn') { ctx.setLineDash([5, 4]); path(M.connPoly(f, it).map(([x, y]) => S(x, y))); ctx.stroke(); ctx.setLineDash([]); continue; }
        if (multi) { ctx.globalAlpha = 0.55; path(M.corners(it).map(([x, y]) => S(x, y)), true); ctx.stroke(); ctx.globalAlpha = 1; }
      }
      const b = selBox();
      if (b && !(drag && drag.type === 'move' && drag.moved && false)) {
        const cs = [[0, 0], [b.w, 0], [b.w, b.h], [0, b.h]].map(([x, y]) => S(...boxPt(b, x, y)));
        ctx.lineWidth = 1.5; path(cs, true); ctx.stroke();
        if (B.tool === 'select') {
          const handleSq = (p) => { ctx.fillStyle = '#fff'; ctx.strokeStyle = accent; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.rect(p[0] - 4.5, p[1] - 4.5, 9, 9); ctx.fill(); ctx.stroke(); };
          for (let i = 0; i < 8; i++) { if (b.single?.t === 'text' && HANDLES[i][1] !== 0) continue; const [hx, hy] = HANDLES[i]; handleSq(S(...boxPt(b, ((hx + 1) / 2) * b.w, ((hy + 1) / 2) * b.h))); }
          const top = S(...boxPt(b, b.w / 2, 0)), rp = S(...boxPt(b, b.w / 2, -30 / v.z));
          ctx.strokeStyle = accent; ctx.beginPath(); ctx.moveTo(top[0], top[1]); ctx.lineTo(rp[0], rp[1]); ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(rp[0], rp[1], 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
      ctx.restore();
    }
    // arrasto em andamento
    if (drag?.type === 'marquee') {
      ctx.save();
      ctx.fillStyle = accent + '22'; ctx.strokeStyle = accent; ctx.lineWidth = 1;
      const x = Math.min(drag.sx, drag.cx), y = Math.min(drag.sy, drag.cy), w = Math.abs(drag.cx - drag.sx), h = Math.abs(drag.cy - drag.sy);
      ctx.fillRect(x, y, w, h); ctx.strokeRect(x + 0.5, y + 0.5, w, h);
      ctx.globalAlpha = 0.8;
      for (const it of drag.hits || []) { path(M.corners(it).map(([px, py]) => S(px, py)), true); ctx.stroke(); }
      ctx.restore();
    }
    if (drag?.type === 'lasso') {
      ctx.save();
      ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.fillStyle = accent + '18';
      path(drag.pts.map(([x, y]) => S(x, y)), true); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    if (drag?.type === 'conn' || (B.tool === 'connector' && hover)) {
      const tgt = drag?.type === 'conn' ? drag.target : B.hitTest(...toWorld(hover.x, hover.y));
      const items = [];
      if (tgt && tgt.t !== 'conn') items.push(tgt);
      if (drag?.type === 'conn' && drag.from && drag.from.t !== 'conn') items.push(drag.from);
      ctx.save();
      for (const it of items) {
        ctx.strokeStyle = accent; ctx.lineWidth = 2; path(M.corners(it).map(([x, y]) => S(x, y)), true); ctx.stroke();
        ctx.fillStyle = accent;
        for (const a of M.anchors(it)) { const p = S(...a); ctx.beginPath(); ctx.arc(p[0], p[1], 4, 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.restore();
    }
    // cursor da borracha
    if (B.tool === 'eraser' && hover) {
      ctx.save();
      ctx.strokeStyle = '#666'; ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(hover.x, hover.y, B.eraser.mode === 'area' ? B.eraser.r : 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    if (B.tool === 'laser' && hover && !trails.length) {
      ctx.save(); ctx.fillStyle = 'rgba(255,40,40,.85)'; ctx.beginPath(); ctx.arc(hover.x, hover.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }

  // ---------- edição de texto ----------
  const FAMILY = '"Segoe UI Variable Text", "Segoe UI", Ubuntu, Cantarell, "Noto Sans", system-ui, sans-serif';
  function placeEditor() {
    const { it, ta } = editing, v = B.view();
    const [cx, cy] = toScreen(it.x + it.w / 2, it.y + it.h / 2);
    const dark = M.isDark(B.frame().bg);
    Object.assign(ta.style, {
      left: `${cx - (it.w * v.z) / 2}px`, top: `${cy - (it.h * v.z) / 2}px`, width: `${it.w * v.z}px`, height: `${it.h * v.z}px`,
      transform: it.r ? `rotate(${it.r}rad)` : '', fontSize: `${it.fs * v.z}px`, lineHeight: String(LH), padding: `${PAD[it.t] * v.z}px`,
      color: it.t === 'note' ? '#2a2a2a' : M.inkColor(it.color, dark), textAlign: it.align || 'left', fontWeight: it.bold ? '600' : '400', fontFamily: FAMILY,
    });
  }
  B.startEdit = (it, isNew = false) => {
    endEdit(true);
    if (!it || !['note', 'text'].includes(it.t)) return;
    const ta = document.createElement('textarea');
    ta.className = `be-ta ${it.t}`;
    ta.value = it.text || '';
    ta.spellcheck = true;
    textLayer.append(ta);
    editing = { it, ta, startText: it.text || '', isNew };
    B.sel = new Set([it.id]); B.emit('sel');
    ta.addEventListener('input', () => { it.text = ta.value; if (it.t === 'text') it.h = textBoxHeight(it); placeEditor(); B.invalidate(); });
    ta.addEventListener('blur', () => { if (editing && editing.ta === ta) endEdit(true); });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); endEdit(true); }
    });
    placeEditor(); B.invalidate();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  };
  function endEdit() {
    if (!editing) return;
    const { it, ta, startText, isNew } = editing;
    editing = null;
    const val = ta.value;
    ta.remove();
    it.text = val;
    if (it.t === 'text') it.h = textBoxHeight(it);
    if (it.t === 'text' && !val.trim()) {
      M.removeItems(B.frame(), [it.id]);
      B.sel = new Set(); B.emit('sel');
      if (!isNew) B.commit('Excluir texto');
    } else if (isNew || val !== startText) B.commit(isNew ? (it.t === 'note' ? 'Nota' : 'Texto') : 'Editar texto');
    B.invalidate(); B.emit('change');
  }
  B.endEdit = endEdit; B.cancelEdit = endEdit;
  B.isEditing = () => !!editing;
  B.createNote = (wx, wy) => {
    const n = M.makeNote(wx - 105, wy - 105, B.noteColor);
    B.items().push(n);
    B.startEdit(n, true);
    return n;
  };
  B.createText = (wx, wy, w = 280) => {
    const t = M.makeText(wx, wy, w, { color: B.text.color, fs: B.text.fs });
    t.h = textBoxHeight(t);
    B.items().push(t);
    B.startEdit(t, true);
    return t;
  };

  // ---------- ponteiro ----------
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const pressure = (e) => (e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5);

  function setCursor() {
    let c = 'default';
    const t = B.tool;
    if (space || t === 'hand') c = drag?.type === 'pan' ? 'grabbing' : 'grab';
    else if (['pen', 'marker', 'hl', 'gouache', 'oil', 'pencil', 'fill', 'shape', 'connector', 'lasso'].includes(t)) c = 'crosshair';
    else if (t === 'eraser' || t === 'laser') c = 'none';
    else if (t === 'text') c = 'text';
    else if (t === 'note') c = 'copy';
    cv.style.cursor = c;
  }
  B.on('tool', () => { setCursor(); B.live = []; hover = null; B.invalidate(); });
  const hoverCursor = (sx, sy) => {
    if (drag || space || B.tool !== 'select') return;
    const h = handleAt(sx, sy);
    if (h) {
      const b = selBox();
      cv.style.cursor = h.type === 'rotate' ? 'alias' : (b.r ? 'move' : CURSORS[h.idx]);
      return;
    }
    const [wx, wy] = toWorld(sx, sy);
    cv.style.cursor = B.hitTest(wx, wy) ? 'move' : 'default';
  };

  cv.addEventListener('pointerdown', (e) => {
    if (e.target !== cv) return;
    if (editing) endEdit(true);
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur?.();
    const [sx, sy] = local(e);
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, [sx, sy]);
      if (touches.size === 2) { startPinch(); return; }
      if (touches.size > 2) return;
    }
    if (e.button === 2) return;
    cv.setPointerCapture(e.pointerId);
    const v = B.view();
    if (e.button === 1 || space || B.tool === 'hand') { drag = { type: 'pan', sx, sy, vx: v.x, vy: v.y }; setCursor(); e.preventDefault(); return; }
    const [wx, wy] = toWorld(sx, sy);
    const T = TOOLS[B.tool];
    if (T?.down) T.down(sx, sy, wx, wy, e);
  });
  cv.addEventListener('pointermove', (e) => {
    const [sx, sy] = local(e);
    hover = { x: sx, y: sy };
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
      touches.set(e.pointerId, [sx, sy]);
      if (pinch) { movePinch(); return; }
    }
    if (drag?.type === 'pan') {
      const v = B.view();
      v.x = drag.vx - (sx - drag.sx) / v.z; v.y = drag.vy - (sy - drag.sy) / v.z;
      B.invalidate(); B.emit('view');
      return;
    }
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const list = evs.length ? evs : [e];
    for (const ev of list) {
      const [ex, ey] = local(ev);
      const [wx, wy] = toWorld(ex, ey);
      const T = TOOLS[drag?.tool || B.tool];
      if (drag && T?.move) T.move(ex, ey, wx, wy, ev);
      else if (!drag && T?.hover) T.hover(ex, ey, wx, wy, ev);
    }
    if (!drag) hoverCursor(sx, sy);
    if (B.tool === 'eraser' || B.tool === 'connector' || B.tool === 'laser' || drag) B.invalidate();
  });
  const finish = (e, cancel) => {
    if (e.pointerType === 'touch') { touches.delete(e.pointerId); if (pinch) { if (touches.size < 2) pinch = null; return; } }
    if (!drag) return;
    const [sx, sy] = local(e);
    const [wx, wy] = toWorld(sx, sy);
    const d = drag;
    drag = null;
    if (d.type === 'pan') { setCursor(); return; }
    const T = TOOLS[d.tool];
    if (T?.up) T.up(d, sx, sy, wx, wy, e, cancel);
    B.invalidate();
  };
  cv.addEventListener('pointerup', (e) => finish(e, false));
  cv.addEventListener('pointercancel', (e) => finish(e, true));
  cv.addEventListener('pointerleave', () => { hover = null; B.invalidate(); });
  cv.addEventListener('lostpointercapture', () => {});
  cv.addEventListener('dblclick', (e) => {
    const [sx, sy] = local(e);
    const it = B.hitTest(...toWorld(sx, sy));
    if (it && it.t === 'image' && it.latex && ['select', 'lasso'].includes(B.tool)) { B.insertFormula(it); return; }
    if (it && ['note', 'text'].includes(it.t) && ['select', 'lasso', 'note', 'text'].includes(B.tool)) B.startEdit(it);
  });
  cv.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const [sx, sy] = local(e);
    const it = B.hitTest(...toWorld(sx, sy));
    if (it && !B.sel.has(it.id)) B.select([it.id]);
    B.emit('contextmenu', { x: e.clientX, y: e.clientY, item: it });
  });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [sx, sy] = local(e);
    const k = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    if (e.ctrlKey || e.metaKey) B.zoomAt(sx, sy, B.view().z * Math.exp(-e.deltaY * k * (e.ctrlKey && Math.abs(e.deltaY) < 30 ? 0.01 : 0.0018)));
    else B.panBy(e.shiftKey && !e.deltaX ? e.deltaY * k : e.deltaX * k, e.shiftKey && !e.deltaX ? 0 : e.deltaY * k);
  }, { passive: false });

  function startPinch() {
    drag = null; B.live = [];
    const [a, b] = [...touches.values()];
    pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v: { ...B.view() } };
  }
  function movePinch() {
    const [a, b] = [...touches.values()];
    if (!b) return;
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const z = clamp(pinch.v.z * (d / pinch.d), MIN_Z, MAX_Z);
    const wx = pinch.v.x + pinch.mid[0] / pinch.v.z, wy = pinch.v.y + pinch.mid[1] / pinch.v.z;
    const v = B.view();
    v.z = z; v.x = wx - mid[0] / z; v.y = wy - mid[1] / z;
    B.invalidate(); B.emit('view');
  }

  // ---------- ferramentas ----------
  const TOOLS = {};
  const startedPens = ['pen', 'marker', 'hl', 'gouache', 'oil', 'pencil'];

  // selecionar
  TOOLS.select = {
    down(sx, sy, wx, wy, e) {
      const box = selBox();
      const h = box && handleAt(sx, sy);
      if (h) {
        const items = box.multi || [box.single];
        drag = { tool: 'select', type: h.type, box, hx: h.hx, hy: h.hy, wx, wy, orig: items.map((i) => ({ it: i, x: i.x, y: i.y, w: i.w, h: i.h, r: i.r || 0 })), a0: Math.atan2(wy - (box.y + box.h / 2), wx - (box.x + box.w / 2)) };
        return;
      }
      const it = B.hitTest(wx, wy);
      if (it) {
        if (e.shiftKey) { B.toggle(it.id); return; }
        let narrow = null;
        if (!B.sel.has(it.id)) B.select([it.id]); else narrow = it.id;
        if (e.altKey) B.dupSel(0, 0);
        const moving = B.selItems().filter((i) => i.t !== 'conn' && !i.lock);
        drag = { tool: 'select', type: 'move', wx, wy, sx, sy, moved: false, narrow, orig: moving.map((i) => [i, i.x, i.y]) };
      } else {
        if (!e.shiftKey) B.clearSel();
        drag = { tool: 'select', type: 'marquee', sx, sy, cx: sx, cy: sy, base: new Set(B.sel), hits: [] };
      }
    },
    move(sx, sy, wx, wy, e) {
      const d = drag;
      if (d.type === 'move') {
        if (!d.moved && Math.hypot(sx - d.sx, sy - d.sy) < 3) return;
        d.moved = true;
        const dx = wx - d.wx, dy = wy - d.wy;
        for (const [i, x, y] of d.orig) { i.x = x + dx; i.y = y + dy; }
      } else if (d.type === 'marquee') {
        d.cx = sx; d.cy = sy;
        const [ax, ay] = toWorld(Math.min(d.sx, sx), Math.min(d.sy, sy)), [bx, by] = toWorld(Math.max(d.sx, sx), Math.max(d.sy, sy));
        const f = B.frame();
        d.hits = f.items.filter((i) => { if (i.lock) return false; const b = M.bounds(i, f); return b.x1 >= ax && b.x0 <= bx && b.y1 >= ay && b.y0 <= by; });
      } else if (d.type === 'resize') resizeSel(d, wx, wy, e.shiftKey);
      else if (d.type === 'rotate') rotateSel(d, wx, wy, e.shiftKey);
    },
    up(d, sx, sy, wx, wy, e, cancel) {
      if (d.type === 'move') {
        if (d.moved) B.commit('Mover'); else if (d.narrow) B.select([d.narrow]);
        B.emit('sel');
      } else if (d.type === 'marquee') {
        if (Math.hypot(sx - d.sx, sy - d.sy) < 3) { B.invalidate(); return; }
        B.select([...d.base, ...d.hits.map((i) => i.id)]);
      } else if (d.type === 'resize' || d.type === 'rotate') { B.commit(d.type === 'rotate' ? 'Girar' : 'Redimensionar'); B.emit('sel'); }
    },
  };

  function resizeSel(d, wx, wy, shift) {
    const { hx, hy, box } = d;
    if (box.single) {
      const o = d.orig[0], it = o.it;
      const geo = { x: o.x, y: o.y, w: o.w, h: o.h, r: o.r };
      const [px, py] = M.toLocal(geo, wx, wy);
      const min = it.t === 'stroke' || (it.t === 'shape' && (it.shape === 'line' || it.shape === 'arrow')) ? 2 : 24;
      let nw = hx ? Math.max(min, hx > 0 ? px : o.w - px) : o.w;
      let nh = hy ? Math.max(min, hy > 0 ? py : o.h - py) : o.h;
      const prop = (shift || it.t === 'image') && hx && hy;
      if (prop) { const s = Math.max(nw / o.w, nh / o.h); nw = o.w * s; nh = o.h * s; }
      const lx0 = hx > 0 ? 0 : hx < 0 ? o.w - nw : (o.w - nw) / 2;
      const ly0 = hy > 0 ? 0 : hy < 0 ? o.h - nh : (o.h - nh) / 2;
      const [cxw, cyw] = M.toWorld(geo, lx0 + nw / 2, ly0 + nh / 2);
      it.w = nw; it.h = it.t === 'text' ? 0 : nh;
      if (it.t === 'text') { it.h = textBoxHeight(it); it.x = cxw - nw / 2; it.y = o.y + (hy < 0 ? o.h - it.h : 0); it.r = o.r; if (o.r) { it.x = cxw - nw / 2; it.y = cyw - nh / 2; } }
      else { it.x = cxw - nw / 2; it.y = cyw - nh / 2; }
      return;
    }
    // vários itens: escala em torno do canto/lado oposto
    const ax = hx > 0 ? box.x : hx < 0 ? box.x + box.w : box.x + box.w / 2;
    const ay = hy > 0 ? box.y : hy < 0 ? box.y + box.h : box.y + box.h / 2;
    let sx = hx ? Math.max(0.05, (hx > 0 ? wx - box.x : box.x + box.w - wx) / box.w) : 1;
    let sy = hy ? Math.max(0.05, (hy > 0 ? wy - box.y : box.y + box.h - wy) / box.h) : 1;
    if (shift && hx && hy) sx = sy = Math.max(sx, sy);
    for (const o of d.orig) {
      const cx = ax + (o.x + o.w / 2 - ax) * sx, cy = ay + (o.y + o.h / 2 - ay) * sy;
      o.it.w = Math.max(2, o.w * sx); o.it.h = Math.max(2, o.h * sy);
      if (o.it.t === 'text') o.it.h = textBoxHeight(o.it);
      o.it.x = cx - o.it.w / 2; o.it.y = cy - o.it.h / 2;
    }
  }
  function rotateSel(d, wx, wy, shift) {
    const { box } = d;
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    let delta = Math.atan2(wy - cy, wx - cx) - d.a0;
    const step = Math.PI / 12;
    if (box.single) {
      let r = d.orig[0].r + delta;
      if (shift) r = Math.round(r / step) * step;
      box.single.r = r;
      return;
    }
    if (shift) delta = Math.round(delta / step) * step;
    for (const o of d.orig) {
      const [nx, ny] = M.rot(o.x + o.w / 2, o.y + o.h / 2, cx, cy, delta);
      o.it.x = nx - o.w / 2; o.it.y = ny - o.h / 2; o.it.r = o.r + delta;
    }
  }

  // laço
  TOOLS.lasso = {
    down(sx, sy, wx, wy, e) { if (!e.shiftKey) B.clearSel(); drag = { tool: 'lasso', type: 'lasso', pts: [[wx, wy]], base: new Set(B.sel) }; },
    move(sx, sy, wx, wy) { drag.pts.push([wx, wy]); },
    up(d) {
      if (d.pts.length < 3) return;
      const f = B.frame();
      const hits = f.items.filter((i) => {
        if (i.lock) return false;
        const b = M.bounds(i, f);
        const pts = [[(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2], [b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
        const inside = pts.map(([x, y]) => M.pointInPoly(x, y, d.pts));
        return inside[0] || inside.filter(Boolean).length >= 3;
      });
      B.select([...d.base, ...hits.map((i) => i.id)]);
    },
  };

  // canetas
  const penFor = (t) => B.pen[t];
  for (const t of startedPens) {
    TOOLS[t] = {
      down(sx, sy, wx, wy, e) {
        const p = penFor(t);
        const live = { id: 'live', t: 'stroke', kind: t, color: p.color, sw: p.sw, x: 0, y: 0, w: 1, h: 1, r: 0, pts: [[wx, wy, pressure(e)]] };
        if (p.alpha != null && p.alpha < 1 && t !== 'hl') live.alpha = p.alpha;
        if (['gouache', 'oil', 'pencil'].includes(t)) live.seed = 1 + Math.floor(Math.random() * 1e6);
        B.live = [live];
        drag = { tool: t, type: 'draw', live };
      },
      move(sx, sy, wx, wy, e) {
        const pts = drag.live.pts, last = pts[pts.length - 1], z = B.view().z;
        if (e.shiftKey) { drag.live.pts = [pts[0], [wx, wy, pressure(e)]]; return; }
        if (Math.hypot(wx - last[0], wy - last[1]) * z < 1.2) return;
        pts.push([wx, wy, pressure(e)]);
      },
      up(d, sx, sy, wx, wy, e, cancel) {
        B.live = [];
        if (cancel) return;
        const z = B.view().z;
        let pts = d.live.pts;
        if (pts.length === 1) pts = [pts[0], [pts[0][0] + 0.01, pts[0][1] + 0.01, pts[0][2]]];
        pts = M.simplify(pts, 0.35 / z);
        const s = M.makeStroke(t, d.live.color, d.live.sw, pts, { ...(d.live.alpha != null ? { alpha: d.live.alpha } : {}), ...(d.live.seed ? { seed: d.live.seed } : {}) });
        B.frame().items.push(s);
        B.rememberColor?.(d.live.color);
        B.commit('Desenhar');
      },
    };
  }

  // borracha
  const eraseAt = (wx, wy) => {
    const f = B.frame(), z = B.view().z;
    if (B.eraser.mode === 'stroke') {
      const tol = 4 / z;
      for (let i = f.items.length - 1; i >= 0; i--) {
        const it = f.items[i];
        if ((it.lock && !it.paint) || drag.gone.has(it.id)) continue;
        if (M.hit(it, wx, wy, tol, f)) { drag.gone.add(it.id); M.removeItems(f, [it.id]); drag.n++; B.sel.delete(it.id); return; }
      }
      return;
    }
    const R = B.eraser.r / z;
    const out = [];
    let changed = false;
    for (const it of f.items) {
      if (it.t !== 'stroke' || it.lock) { out.push(it); continue; }
      const b = M.bounds(it, f);
      if (wx < b.x0 - R || wx > b.x1 + R || wy < b.y0 - R || wy > b.y1 + R) { out.push(it); continue; }
      const wpts = densify(M.strokeLocalPts(it).map(([x, y, p]) => [...M.toWorld(it, x, y), p]), R * 0.45);
      if (!wpts.some((p) => Math.hypot(p[0] - wx, p[1] - wy) <= R + it.sw / 2)) { out.push(it); continue; }
      changed = true;
      let run = [];
      const flush = () => { if (run.length >= 2) { const s = M.makeStroke(it.kind, it.color, it.sw, run, { ...(it.alpha != null ? { alpha: it.alpha } : {}), ...(it.seed ? { seed: it.seed } : {}) }); if (it.g) s.g = it.g; out.push(s); } run = []; };
      for (const p of wpts) { if (Math.hypot(p[0] - wx, p[1] - wy) <= R + it.sw / 2) flush(); else run.push(p); }
      flush();
    }
    if (changed) { f.items = out; drag.n++; B.sel = new Set([...B.sel].filter((id) => out.some((i) => i.id === id))); }
  };
  const densify = (pts, step) => {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
      for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, (a[2] ?? 0.5) + (((b[2] ?? 0.5) - (a[2] ?? 0.5)) * k) / n]);
    }
    return out;
  };
  TOOLS.eraser = {
    down(sx, sy, wx, wy) { drag = { tool: 'eraser', type: 'erase', n: 0, gone: new Set() }; eraseAt(wx, wy); },
    move(sx, sy, wx, wy) { eraseAt(wx, wy); },
    up(d) { if (d.n) { B.emit('sel'); B.commit('Apagar'); } },
  };

  // balde de tinta: clique numa área fechada para preenchê-la
  TOOLS.fill = {
    down() { drag = { tool: 'fill', type: 'fill' }; },
    move() {},
    up(d, sx, sy, wx, wy, e, cancel) { if (!cancel) B.fillAt(wx, wy); },
  };
  // pelo teclado: preenche no ponto sob o ponteiro (ou no centro da vista)
  B.fillHere = () => (hover ? B.fillAt(...toWorld(hover.x, hover.y)) : B.fillAt(...B.viewCenter()));

  // laser
  const laserPoint = (wx, wy, newTrail) => {
    const now = performance.now();
    let t = trails[trails.length - 1];
    if (newTrail || !t || now - t.pts[t.pts.length - 1].t > 350) { t = { pts: [] }; trails.push(t); }
    t.pts.push({ x: wx, y: wy, t: now });
    B.invalidate();
  };
  TOOLS.laser = {
    down(sx, sy, wx, wy) { drag = { tool: 'laser', type: 'laser' }; laserPoint(wx, wy, true); },
    move(sx, sy, wx, wy) { laserPoint(wx, wy); },
    hover(sx, sy, wx, wy) { laserPoint(wx, wy); },
    up() {},
  };

  // nota e texto
  TOOLS.note = {
    down(sx, sy, wx, wy) { drag = { tool: 'note', type: 'note', wx, wy }; },
    move() {},
    up(d, sx, sy, wx, wy) { setTool('select'); B.createNote(wx, wy); },
  };
  TOOLS.text = {
    down(sx, sy, wx, wy) { drag = { tool: 'text', type: 'text', wx, wy, sx, sy }; },
    move(sx, sy, wx, wy) { B.live = [{ id: 'live', t: 'shape', shape: 'rect', x: Math.min(drag.wx, wx), y: Math.min(drag.wy, wy), w: Math.abs(wx - drag.wx), h: Math.abs(wy - drag.wy), r: 0, color: accent, fill: 'none', sw: 1.5 / B.view().z }]; },
    up(d, sx, sy, wx, wy) {
      B.live = [];
      const w = Math.abs(wx - d.wx);
      setTool('select');
      B.createText(Math.min(d.wx, wx), Math.min(d.wy, wy), w > 50 ? w : 280);
    },
  };

  // formas
  const shapeFromDrag = (d, wx, wy, shift) => {
    const P = B.shape;
    const line = P.kind === 'line' || P.kind === 'arrow';
    let dx = wx - d.wx, dy = wy - d.wy;
    if (shift) {
      if (line) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(dx, dy); dx = Math.cos(a) * l; dy = Math.sin(a) * l; }
      else { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m; }
    }
    const it = M.makeShape(P.kind, Math.min(d.wx, d.wx + dx), Math.min(d.wy, d.wy + dy), Math.abs(dx), Math.abs(dy), { color: P.color, fill: line ? 'none' : P.fill, sw: P.sw });
    if (line) { it.fx = dx < 0; it.fy = dy < 0; }
    it.id = 'live';
    return it;
  };
  TOOLS.shape = {
    down(sx, sy, wx, wy) { drag = { tool: 'shape', type: 'shape', wx, wy, sx, sy }; },
    move(sx, sy, wx, wy, e) { B.live = [shapeFromDrag(drag, wx, wy, e.shiftKey)]; },
    up(d, sx, sy, wx, wy, e, cancel) {
      B.live = [];
      if (cancel) return;
      let it = shapeFromDrag(d, wx, wy, e.shiftKey);
      const line = it.shape === 'line' || it.shape === 'arrow';
      if (Math.max(it.w, it.h) * B.view().z < 8) {
        if (line) return;
        it = M.makeShape(it.shape, d.wx - 80, d.wy - 55, 160, 110, { color: it.color, fill: it.fill, sw: it.sw });
      }
      it.id = M.uid();
      B.addItems([it], { label: 'Forma' });
      setTool('select');
    },
  };

  // conector
  TOOLS.connector = {
    hover() {},
    down(sx, sy, wx, wy) {
      const from = B.hitTest(wx, wy);
      drag = { tool: 'connector', type: 'conn', wx, wy, from: from && from.t !== 'conn' ? from : null, target: null, px: wx, py: wy };
    },
    move(sx, sy, wx, wy) {
      const t = B.hitTest(wx, wy);
      drag.target = t && t.t !== 'conn' && t !== drag.from ? t : null;
      drag.px = wx; drag.py = wy;
      const a = drag.from ? { id: drag.from.id, side: -1 } : { x: drag.wx, y: drag.wy };
      const b = drag.target ? { id: drag.target.id, side: -1 } : { x: wx, y: wy };
      const c = M.makeConn(a, b, { color: B.conn.color, sw: B.conn.sw, arrow: B.conn.arrow });
      c.id = 'live';
      B.live = [c];
    },
    up(d, sx, sy, wx, wy, e, cancel) {
      B.live = [];
      if (cancel) return;
      if (!d.target && Math.hypot(wx - d.wx, wy - d.wy) * B.view().z < 12) return;
      const a = d.from ? { id: d.from.id, side: -1 } : { x: d.wx, y: d.wy };
      const b = d.target ? { id: d.target.id, side: -1 } : { x: wx, y: wy };
      const c = M.makeConn(a, b, { color: B.conn.color, sw: B.conn.sw, arrow: B.conn.arrow });
      B.addItems([c], { label: 'Conector' });
      setTool('select');
    },
  };

  function setTool(t) { B.setTool(t); }
  B.setTool = (t) => {
    if (t !== B.tool) { endEdit(true); B.tool = t; B.emit('tool', t); }
  };
  resize();
}
