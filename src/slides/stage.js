// Palco do editor: desenha o slide atual com zoom e cuida da seleção, mover/redimensionar/girar
// (com guias inteligentes), seleção por retângulo e edição de texto (contenteditable).
import { renderSlide, isEmptyHtml } from './render.js';
import { ANIM_KIND, sortedAnims } from './model.js';
import { paraNodes } from './text.js';

const HANDLES = [
  ['nw', -1, -1], ['n', 0, -1], ['ne', 1, -1], ['e', 1, 0], ['se', 1, 1], ['s', 0, 1], ['sw', -1, 1], ['w', -1, 0],
];
const CURSOR = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
const rad = (d) => (d * Math.PI) / 180;
const rotate = (x, y, deg) => { const a = rad(deg); return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; };

// host: { deck(), slide(), sel: Set, pushUndo(), dropUndo(), commit(light), selChanged(), textInput(el), contextMenu(x, y), guides(), badges() }
export function createStage(host) {
  const stage = document.getElementById('stage');
  const wrap = document.getElementById('canvasWrap');
  const canvas = document.getElementById('canvas');
  const overlay = document.getElementById('overlay');
  let zoom = 1;
  let fitMode = true;
  let editing = null; // { id, node, before }
  const els = () => host.slide()?.elements || [];
  const byId = (id) => els().find((e) => e.id === id);
  const nodeOf = (id) => canvas.querySelector(`.el[data-id="${CSS.escape(id)}"]`);

  // ---------- desenho ----------
  function render() {
    const slide = host.slide();
    const deck = host.deck();
    if (editing) stopEdit();
    canvas.innerHTML = '';
    if (!slide) return;
    canvas.appendChild(renderSlide(slide, deck, { editor: true }));
    if (fitMode) zoom = fitZoom();
    applyZoom();
  }
  function applyZoom() {
    const { w, h } = host.deck().size;
    Object.assign(canvas.style, { width: `${w}px`, height: `${h}px`, overflow: '' });
    canvas.style.transform = `scale(${zoom})`;
    wrap.style.width = `${w * zoom}px`;
    wrap.style.height = `${h * zoom}px`;
    drawOverlay();
  }
  function fitZoom() {
    const { w, h } = host.deck().size;
    const W = stage.clientWidth - 64; const H = stage.clientHeight - 64;
    if (W <= 0 || H <= 0) return zoom;
    return Math.max(0.1, Math.floor(Math.min(W / w, H / h) * 100) / 100);
  }
  function setZoom(z, fit = false) {
    fitMode = fit;
    zoom = fit ? fitZoom() : Math.max(0.1, Math.min(4, z));
    applyZoom();
  }
  let roFrame = 0;
  new ResizeObserver(() => { cancelAnimationFrame(roFrame); roFrame = requestAnimationFrame(() => { if (fitMode && host.slide()) { zoom = fitZoom(); applyZoom(); } }); }).observe(stage);

  // atualiza só um elemento (depois de mover/redimensionar) sem redesenhar o slide
  function refreshEl(el) {
    const old = nodeOf(el.id);
    if (!old) return;
    const n = renderSlide({ ...host.slide(), elements: [el] }, host.deck(), { editor: true }).querySelector('.el');
    old.replaceWith(n);
  }
  function placeEl(el) {
    const n = nodeOf(el.id);
    if (!n) return;
    if (n.style.width !== `${el.w}px` || n.style.height !== `${el.h}px` || el.type === 'line' || el.type === 'shape') { refreshEl(el); return; }
    n.style.left = `${el.x}px`; n.style.top = `${el.y}px`;
    n.style.transform = (el.rot ? `rotate(${el.rot}deg)` : '') + (el.flipH || el.flipV ? ` scale(${el.flipH ? -1 : 1}, ${el.flipV ? -1 : 1})` : '');
  }

  function drawOverlay(guides = []) {
    overlay.innerHTML = '';
    const z = zoom;
    const sel = [...host.sel].map(byId).filter(Boolean);
    const single = sel.length === 1;
    for (const el of sel) {
      const b = document.createElement('div');
      b.className = `selbox${single ? '' : ' multi'}${editing?.id === el.id ? ' editing' : ''}`;
      Object.assign(b.style, { left: `${el.x * z}px`, top: `${el.y * z}px`, width: `${Math.max(1, el.w * z)}px`, height: `${Math.max(1, el.h * z)}px`, transform: el.rot ? `rotate(${el.rot}deg)` : '' });
      if (single) {
        for (const [k, hx, hy] of HANDLES) {
          if (el.type === 'line' && (hx === 0 || hy === 0)) continue;
          const h = document.createElement('div');
          h.className = 'hd';
          h.dataset.h = k;
          Object.assign(h.style, { left: `${((hx + 1) / 2) * 100}%`, top: `${((hy + 1) / 2) * 100}%`, cursor: CURSOR[k] });
          b.appendChild(h);
        }
        if (el.type !== 'line') { const r = document.createElement('div'); r.className = 'rot'; b.appendChild(r); }
      }
      overlay.appendChild(b);
    }
    if (host.badges()) drawBadges(z);
    for (const g of guides) {
      const d = document.createElement('div');
      d.className = `guide ${g.v ? 'v' : 'h'}`;
      if (g.v) Object.assign(d.style, { left: `${g.v * z}px`, top: '0', height: '100%' });
      else Object.assign(d.style, { top: `${g.h * z}px`, left: '0', width: '100%' });
      overlay.appendChild(d);
    }
  }

  // números das animações ao lado dos objetos e dos parágrafos animados (como no PowerPoint)
  function drawBadges(z) {
    const wr = wrap.getBoundingClientRect();
    const slot = new Map(); // alvo -> quantos números já ficaram ali (empilham para a esquerda)
    const selA = host.selAnim?.();
    for (const { el, a, n } of animBadges(host.slide())) {
      const txi = a.para ? nodeOf(el.id)?.querySelector('.txi') : null;
      const ns = txi ? paraNodes(txi) : [];
      const targets = a.para ? a.para.map((p) => ({ key: `${el.id}:${p}`, r: ns[p]?.getBoundingClientRect() })).filter((t) => t.r) : [{ key: el.id, r: null }];
      for (const t of targets) {
        const k = slot.get(t.key) || 0; slot.set(t.key, k + 1);
        const d = document.createElement('div');
        d.className = `anim-badge ${ANIM_KIND[a.type] || ''}${a.id === selA ? ' on' : ''}`;
        d.dataset.aid = a.id;
        d.textContent = n;
        d.title = 'Animação ' + n;
        const left = t.r ? t.r.left - wr.left : el.x * z;
        const top = t.r ? t.r.top - wr.top : el.y * z;
        Object.assign(d.style, { left: `${Math.max(0, left - 20 - k * 19)}px`, top: `${Math.max(0, top)}px` });
        overlay.appendChild(d);
        if (a.id === selA && t.r) {
          const h = document.createElement('div');
          h.className = 'para-hl';
          Object.assign(h.style, { left: `${t.r.left - wr.left - 2}px`, top: `${t.r.top - wr.top - 1}px`, width: `${t.r.width + 4}px`, height: `${t.r.height + 2}px` });
          overlay.appendChild(h);
        }
      }
    }
  }
  // parágrafos (índices) tocados pelo cursor/seleção no texto em edição; null se não estiver editando texto
  function caretParas() {
    if (!editing?.txi) return null;
    const s = getSelection();
    if (!s.rangeCount || !editing.txi.contains(s.anchorNode)) return null;
    const r = s.getRangeAt(0);
    const out = [];
    paraNodes(editing.txi).forEach((n, i) => {
      if (r.collapsed) { if (n.contains(r.startContainer)) out.push(i); return; }
      if (!r.intersectsNode(n)) return;
      const rr = document.createRange(); rr.selectNodeContents(n);
      const c = r.cloneRange();
      if (c.compareBoundaryPoints(Range.START_TO_START, rr) < 0) c.setStart(rr.startContainer, rr.startOffset);
      if (c.compareBoundaryPoints(Range.END_TO_END, rr) > 0) c.setEnd(rr.endContainer, rr.endOffset);
      if (c.toString().length || (n.contains(r.startContainer) && n.contains(r.endContainer))) out.push(i);
    });
    return out;
  }

  // ---------- coordenadas ----------
  const toSlide = (e) => { const r = wrap.getBoundingClientRect(); return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom]; };
  const groupOf = (el) => (el.group ? els().filter((x) => x.group === el.group).map((x) => x.id) : [el.id]);

  // ---------- ponteiro ----------
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    const t = e.target;
    if (!(t instanceof Element) || !host.slide()) return;
    stage.focus({ preventScroll: true });
    const hd = t.closest('.hd, .rot');
    if (hd && e.button === 0) { beginTransform(e, hd); return; }
    const n = t.closest('#canvas .el');
    if (editing && n && n.dataset.id === editing.id) return; // clique dentro do texto em edição: cursor normal
    if (editing) stopEdit();
    if (!n) {
      if (e.button === 2) { host.sel.clear(); host.selChanged(); return; }
      if (!e.shiftKey && !e.ctrlKey) { host.sel.clear(); host.selChanged(); }
      beginMarquee(e);
      return;
    }
    const el = byId(n.dataset.id);
    if (!el) return;
    const ids = groupOf(el);
    const was = host.sel.has(el.id);
    if (e.shiftKey || e.ctrlKey) {
      if (was) ids.forEach((i) => host.sel.delete(i)); else ids.forEach((i) => host.sel.add(i));
      host.selChanged();
      if (was || e.button === 2) return;
    } else if (!was) { host.sel.clear(); ids.forEach((i) => host.sel.add(i)); host.selChanged(); }
    if (e.button === 2) return;
    e.preventDefault();
    beginMove(e, el, was && host.sel.size === ids.length);
  });
  stage.addEventListener('dblclick', (e) => {
    const n = e.target instanceof Element && e.target.closest('#canvas .el');
    if (!n || editing) return;
    const el = byId(n.dataset.id);
    if (el && el.type === 'image' && el.formula) { host.editFormula(el.id); return; }
    if (el && (el.type === 'text' || el.type === 'shape' || el.type === 'table')) startEdit(el.id, { x: e.clientX, y: e.clientY });
  });
  stage.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); host.contextMenu(e.clientX, e.clientY); });

  function beginMove(e, el, wasSelected) {
    const [sx, sy] = toSlide(e);
    const items = [...host.sel].map(byId).filter(Boolean).map((x) => ({ el: x, x: x.x, y: x.y }));
    drag = { kind: 'move', sx, sy, items, moved: false, el, wasSelected, cx: e.clientX, cy: e.clientY, alt: false };
    stage.setPointerCapture(e.pointerId);
  }
  function beginMarquee(e) {
    const [sx, sy] = toSlide(e);
    const m = document.createElement('div');
    m.className = 'marquee';
    overlay.appendChild(m);
    drag = { kind: 'marquee', sx, sy, m, base: new Set(host.sel) };
    stage.setPointerCapture(e.pointerId);
  }
  function beginTransform(e, hd) {
    e.preventDefault();
    const el = byId([...host.sel][0]);
    if (!el) return;
    host.pushUndo();
    const o = { x: el.x, y: el.y, w: el.w, h: el.h, rot: el.rot || 0, flipH: !!el.flipH, flipV: !!el.flipV };
    if (hd.classList.contains('rot')) drag = { kind: 'rotate', el, o };
    else { const [, hx, hy] = HANDLES.find((h) => h[0] === hd.dataset.h); const [sx, sy] = toSlide(e); drag = { kind: 'resize', el, o, hx, hy, sx, sy }; }
    stage.setPointerCapture(e.pointerId);
  }
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [px, py] = toSlide(e);
    if (drag.kind === 'move') {
      if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 4) return;
      if (!drag.moved) { drag.moved = true; host.pushUndo(); }
      let dx = px - drag.sx; let dy = py - drag.sy;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const guides = [];
      if (!e.altKey && host.guides()) [dx, dy] = snapMove(drag.items, dx, dy, guides);
      for (const it of drag.items) { it.el.x = round(it.x + dx); it.el.y = round(it.y + dy); placeEl(it.el); }
      drawOverlay(guides);
    } else if (drag.kind === 'marquee') {
      const x = Math.min(px, drag.sx); const y = Math.min(py, drag.sy); const w = Math.abs(px - drag.sx); const h = Math.abs(py - drag.sy);
      Object.assign(drag.m.style, { left: `${x * zoom}px`, top: `${y * zoom}px`, width: `${w * zoom}px`, height: `${h * zoom}px` });
      drag.rect = { x, y, w, h };
    } else if (drag.kind === 'rotate') {
      const { el, o } = drag;
      const cx = o.x + o.w / 2; const cy = o.y + o.h / 2;
      let a = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90;
      if (e.shiftKey) a = Math.round(a / 15) * 15;
      else for (const s of [0, 90, 180, 270, 360]) if (Math.abs(a - s) < 3) a = s;
      el.rot = Math.round(((a % 360) + 360) % 360);
      if (el.rot === 0) el.rot = 0;
      placeEl(el);
      drawOverlay();
    } else if (drag.kind === 'resize') {
      resizeTo(drag, px, py, e.shiftKey || (drag.el.type === 'image' && drag.hx && drag.hy && !e.ctrlKey), e.ctrlKey && !(drag.el.type === 'image'));
      refreshEl(drag.el);
      drawOverlay();
    }
  });
  stage.addEventListener('pointerup', (e) => {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.kind === 'move') {
      if (d.moved) { host.commit(); drawOverlay(); return; }
      // clique simples: caixa de texto entra direto em edição; forma/tabela só no segundo clique
      const el = d.el;
      if (!e.shiftKey && !e.ctrlKey && host.sel.size === 1 && (el.type === 'text' || (d.wasSelected && (el.type === 'shape' || el.type === 'table')))) startEdit(el.id, { x: e.clientX, y: e.clientY });
    } else if (d.kind === 'marquee') {
      d.m.remove();
      if (d.rect && (d.rect.w > 2 || d.rect.h > 2)) {
        const r = d.rect;
        host.sel.clear();
        d.base.forEach((i) => host.sel.add(i));
        for (const el of els()) if (el.x >= r.x && el.y >= r.y && el.x + el.w <= r.x + r.w && el.y + el.h <= r.y + r.h) groupOf(el).forEach((i) => host.sel.add(i));
        host.selChanged();
      }
    } else { host.commit(); drawOverlay(); }
  });

  function resizeTo(d, px, py, keepRatio, fromCenter) {
    const { el, o, hx, hy } = d;
    const [ldx, ldy] = rotate(px - d.sx, py - d.sy, -o.rot);
    let w = o.w + hx * ldx * (fromCenter ? 2 : 1);
    let h = o.h + hy * ldy * (fromCenter ? 2 : 1);
    if (el.type === 'line') { // linhas podem virar: troca o sentido em vez de ficar negativa
      if (w < 0) { el.flipH = !o.flipH; w = -w; } else el.flipH = o.flipH;
      if (h < 0) { el.flipV = !o.flipV; h = -h; } else el.flipV = o.flipV;
    }
    w = Math.max(el.type === 'line' ? 0 : 4, w); h = Math.max(el.type === 'line' ? 0 : 4, h);
    if (keepRatio && hx && hy && o.w && o.h) { const s = Math.max(w / o.w, h / o.h); w = o.w * s; h = o.h * s; }
    else if (keepRatio && o.w && o.h) { if (hx) h = o.h * (w / o.w); else w = o.w * (h / o.h); }
    let cx = o.x + o.w / 2; let cy = o.y + o.h / 2;
    if (!fromCenter) { const [mx, my] = rotate((hx * (w - o.w)) / 2, (hy * (h - o.h)) / 2, o.rot); cx += mx; cy += my; }
    el.w = round(w); el.h = round(h); el.x = round(cx - w / 2); el.y = round(cy - h / 2);
  }
  // guias inteligentes: alinha bordas/centros da seleção com o slide e com os outros elementos
  function snapMove(items, dx, dy, guides) {
    const deck = host.deck();
    const ids = new Set(items.map((i) => i.el.id));
    const x1 = Math.min(...items.map((i) => i.x)); const y1 = Math.min(...items.map((i) => i.y));
    const x2 = Math.max(...items.map((i) => i.x + i.el.w)); const y2 = Math.max(...items.map((i) => i.y + i.el.h));
    const vx = [0, deck.size.w / 2, deck.size.w]; const vy = [0, deck.size.h / 2, deck.size.h];
    for (const el of els()) { if (ids.has(el.id) || el.rot) continue; vx.push(el.x, el.x + el.w / 2, el.x + el.w); vy.push(el.y, el.y + el.h / 2, el.y + el.h); }
    const tol = 6 / zoom;
    const best = (edges, targets) => {
      let b = null;
      for (const e of edges) for (const t of targets) { const d = t - e; if (Math.abs(d) <= tol && (!b || Math.abs(d) < Math.abs(b.d))) b = { d, t }; }
      return b;
    };
    const bx = best([x1 + dx, (x1 + x2) / 2 + dx, x2 + dx], vx);
    const by = best([y1 + dy, (y1 + y2) / 2 + dy, y2 + dy], vy);
    if (bx) { dx += bx.d; guides.push({ v: bx.t }); }
    if (by) { dy += by.d; guides.push({ h: by.t }); }
    return [dx, dy];
  }

  // ---------- edição de texto ----------
  function startEdit(id, at) {
    const el = byId(id);
    if (!el || (el.type !== 'text' && el.type !== 'shape' && el.type !== 'table')) return false;
    if (editing) stopEdit();
    host.sel.clear(); host.sel.add(id);
    let n = nodeOf(id);
    if (!n) return false;
    host.pushUndo();
    const before = JSON.stringify(el.type === 'table' ? el.table : el.html);
    if (el.type === 'table') {
      n.classList.add('editing');
      n.querySelectorAll('td').forEach((td) => { td.contentEditable = 'true'; });
      editing = { id, node: n, before, el };
      const td = at?.x != null ? document.elementFromPoint(at.x, at.y)?.closest?.('td') : null;
      const target = td && n.contains(td) ? td : n.querySelector('td');
      target?.focus();
      if (at?.x != null && td) placeCaret(at); else selectEnd(target);
      host.selChanged();
      return true;
    }
    if (el.type === 'shape' && !n.querySelector('.txi')) { refreshEl(el); n = nodeOf(id); }
    const txi = n.querySelector('.txi');
    if (!txi) { host.dropUndo(); return false; }
    n.classList.add('editing');
    delete txi.dataset.prompt;
    if (isEmptyHtml(el.html)) txi.innerHTML = el.placeholder === 'body' || /<li/i.test(el.html || '') ? '<ul><li><br></li></ul>' : '<p><br></p>';
    txi.contentEditable = 'true';
    txi.spellcheck = true;
    editing = { id, node: n, before, el, txi };
    txi.focus({ preventScroll: true });
    if (at === 'all') { const r = document.createRange(); r.selectNodeContents(txi); setSel(r); }
    else if (at?.x != null && !isEmptyHtml(el.html)) placeCaret(at);
    else if (at === 'start' || isEmptyHtml(el.html)) { const first = txi.querySelector('li, p') || txi; const r = document.createRange(); r.setStart(first, 0); r.collapse(true); setSel(r); }
    else selectEnd(txi);
    host.selChanged();
    return true;
  }
  const setSel = (r) => { const s = getSelection(); s.removeAllRanges(); s.addRange(r); };
  function placeCaret(at) {
    const r = document.caretRangeFromPoint?.(at.x, at.y);
    if (r && editing?.node.contains(r.startContainer)) setSel(r); else selectEnd(editing?.txi || editing?.node);
  }
  function selectEnd(node) { if (!node) return; const r = document.createRange(); r.selectNodeContents(node); r.collapse(false); setSel(r); }
  function readBack() {
    if (!editing) return;
    const { el, node, txi } = editing;
    if (el.type === 'table') el.table.rows = [...node.querySelectorAll('tr')].map((tr) => [...tr.cells].map((td) => cleanHtml(td.innerHTML)));
    else el.html = isEmptyHtml(txi.innerHTML) ? (el.placeholder ? '' : el.html && isEmptyHtml(el.html) ? el.html : '') : cleanHtml(txi.innerHTML);
  }
  function stopEdit() {
    if (!editing) return;
    readBack();
    const { el, before } = editing;
    editing = null;
    const changed = JSON.stringify(el.type === 'table' ? el.table : el.html) !== before;
    getSelection().removeAllRanges();
    if (changed) host.commit(); else host.dropUndo();
    refreshEl(el);
    drawOverlay();
    host.selChanged();
  }
  canvas.addEventListener('input', () => {
    if (!editing) return;
    readBack();
    host.textInput(editing.el);
    if (editing.el.type === 'shape' || editing.el.type === 'text') drawOverlay();
  });
  // colar dentro do texto: só o texto simples (como "Manter Somente Texto")
  canvas.addEventListener('paste', (e) => {
    if (!editing) return;
    e.preventDefault();
    const t = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, t);
  });
  canvas.addEventListener('keydown', (e) => {
    if (!editing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const id = editing.id; stopEdit(); host.sel.clear(); host.sel.add(id); host.selChanged(); stage.focus(); }
    if (e.key === 'Tab' && editing.el.type !== 'table') { e.preventDefault(); host.listLevel(e.shiftKey ? -1 : 1); }
    if (e.key === 'Tab' && editing.el.type === 'table') {
      e.preventDefault();
      const tds = [...editing.node.querySelectorAll('td')];
      const i = tds.indexOf(document.activeElement?.closest?.('td'));
      const next = tds[i + (e.shiftKey ? -1 : 1)];
      if (next) { next.focus(); const r = document.createRange(); r.selectNodeContents(next); setSel(r); }
    }
  }, true);

  return {
    render, drawOverlay, setZoom, refreshEl, placeEl, startEdit, stopEdit,
    get zoom() { return zoom; }, get fit() { return fitMode; },
    get editing() { return editing; },
    editNode: () => editing?.txi || editing?.node || null,
    tableCell() {
      if (!editing || editing.el.type !== 'table') return null;
      const td = getSelection().anchorNode?.parentElement?.closest?.('td') || document.activeElement?.closest?.('td');
      return td ? { r: +td.dataset.r, c: +td.dataset.c } : null;
    },
    syncText: readBack, caretParas,
  };
}

const round = (v) => Math.round(v * 10) / 10;
// tira atributos que o contenteditable cria e que não fazem parte do modelo
function cleanHtml(h) {
  return String(h || '').replace(/\s(contenteditable|spellcheck|data-prompt)="[^"]*"/g, '').replace(/<span>([^<]*)<\/span>/g, '$1');
}
// efeitos do slide com o número do passo (clique) de cada um, para os números no editor e no painel: [{ el, a, n }]
export function animBadges(slide) {
  if (!slide) return [];
  let n = 0;
  return sortedAnims(slide).map(({ el, a }, i) => { if (i === 0 || (a.trigger || 'click') === 'click') n++; return { el, a, n }; });
}
export { ANIM_KIND };
