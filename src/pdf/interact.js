// Interação com os objetos: seleção, mover, redimensionar (8 alças), teclado, copiar/colar, menu de contexto
// e o balão de comentário das anotações.
import { bbox, union, translate, resize, RESIZABLE, isMarkup, TYPE_LABEL, hit, isAnnot } from './model.js';
import { clone, uid, h, fmtDate, esc } from './util.js';
import { menu } from '../menu.js';
import { hydrateIcons } from '../icons.js';

const HANDLES = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };

export function installInteract(ctx, { inner, scroller }) {
  const V = ctx.view;
  ctx.clip = null;

  const restoreFrom = (o, orig) => { for (const k of Object.keys(o)) delete o[k]; Object.assign(o, clone(orig)); };
  const typing = (t) => !!t?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"], .dialog, .overlay');

  // ---------- desenho da seleção ----------
  function drawSel() {
    for (const i of ctx.mountedPages()) { const el = ctx.seluiEl(i); if (el && el.firstChild) el.replaceChildren(); }
    const { page, objs } = ctx.selection();
    if (page < 0 || !objs.length) return;
    const ui = ctx.seluiEl(page);
    if (!ui) return;
    const s = V.s;
    const editing = V.editing && V.editing.page === page;
    const b = union(objs.map(bbox));
    const single = objs.length === 1 ? objs[0] : null;
    const pad = single && ['line', 'arrow'].includes(single.type) ? 0 : 0;
    const box = h('div', { class: `selbox${objs.length > 1 ? ' multi' : ''}${editing ? ' editing' : ''}` });
    Object.assign(box.style, { left: `${b.x * s - pad}px`, top: `${b.y * s - pad}px`, width: `${Math.max(2, b.w * s)}px`, height: `${Math.max(2, b.h * s)}px` });
    if (single && ['line', 'arrow'].includes(single.type)) box.classList.add('thin');
    ui.append(box);
    if (editing) return;
    if (single && ['line', 'arrow'].includes(single.type)) {
      for (const k of ['p1', 'p2']) {
        const hd = h('div', { class: 'hd round', 'data-h': k });
        Object.assign(hd.style, { left: `${(k === 'p1' ? single.x1 : single.x2) * s}px`, top: `${(k === 'p1' ? single.y1 : single.y2) * s}px`, cursor: 'crosshair' });
        ui.append(hd);
      }
    } else if (single && RESIZABLE.includes(single.type)) {
      for (const [k, [fx, fy]] of Object.entries(HANDLES)) {
        const hd = h('div', { class: 'hd', 'data-h': k });
        Object.assign(hd.style, { left: `${(b.x + b.w * fx) * s}px`, top: `${(b.y + b.h * fy) * s}px`, cursor: CURSORS[k] });
        ui.append(hd);
      }
    }
    ctx.emit('selui', { page });
  }
  ctx.drawSel = drawSel;
  ctx.on('select', drawSel);
  ctx.on('overlay', ({ page }) => { if (page === ctx.S.sel.page) drawSel(); });
  ctx.on('pgscale', ({ page }) => { if (page === ctx.S.sel.page) drawSel(); });
  ctx.on('pgrendered', ({ page }) => { if (page === ctx.S.sel.page) drawSel(); });

  // ---------- mover e redimensionar ----------
  let gesture = null;
  function selectFor(e, page, id) {
    const sel = ctx.S.sel;
    const has = sel.page === page && sel.ids.includes(id);
    if (e.shiftKey) {
      if (sel.page === page) ctx.select(page, has ? sel.ids.filter((x) => x !== id) : [...sel.ids, id]);
      else ctx.select(page, [id]);
      return !has;
    }
    if (!has) ctx.select(page, [id]);
    return true;
  }

  inner.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || V.pointer || V.hand) return;
    const hd = e.target.closest?.('.hd');
    const pgEl = e.target.closest?.('.pg');
    if (!pgEl) return;
    const page = +pgEl.dataset.i;
    if (hd) { startResize(e, page, hd.dataset.h); return; }
    const obEl = e.target.closest('.ob');
    if (!obEl) return;
    if (V.editing && V.editing.id === obEl.dataset.id) return; // edição de texto em andamento
    if (obEl.classList.contains('ob-markup')) return;
    const id = obEl.dataset.id;
    const ok = selectFor(e, page, id);
    if (!ok) return;
    startMove(e, page);
    e.preventDefault();
  });

  function startMove(e, page) {
    const objs = ctx.selection().objs;
    const origs = objs.map((o) => clone(o));
    const p0 = ctx.toPage(page, e.clientX, e.clientY);
    const g = { moved: false, sx: e.clientX, sy: e.clientY };
    gesture = g;
    const mv = (ev) => {
      if (!g.moved && Math.hypot(ev.clientX - g.sx, ev.clientY - g.sy) < 3) return;
      g.moved = true;
      const p = ctx.toPage(page, ev.clientX, ev.clientY);
      let dx = p.x - p0.x; let dy = p.y - p0.y;
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      objs.forEach((o, k) => { restoreFrom(o, origs[k]); translate(o, dx, dy); });
      ctx.refreshOverlay(page);
    };
    const upf = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', upf); window.removeEventListener('pointercancel', upf);
      gesture = null;
      if (g.moved) { ctx.emit('objs', { page }); ctx.emit('change', { kind: 'obj', page }); ctx.commit('Mover'); }
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', upf); window.addEventListener('pointercancel', upf);
  }

  function startResize(e, page, hname) {
    const o = ctx.selection().objs[0];
    if (!o) return;
    const orig = clone(o);
    const b0 = bbox(o);
    const p0 = ctx.toPage(page, e.clientX, e.clientY);
    const lock = ['image', 'signature', 'stamp'].includes(o.type) && !['p1', 'p2'].includes(hname);
    let moved = false;
    e.preventDefault();
    const mv = (ev) => {
      const p = ctx.toPage(page, ev.clientX, ev.clientY);
      const dx = p.x - p0.x; const dy = p.y - p0.y;
      moved = true;
      restoreFrom(o, orig);
      if (hname === 'p1') { o.x1 = orig.x1 + dx; o.y1 = orig.y1 + dy; if (ev.shiftKey) snap(o, 1); } else if (hname === 'p2') { o.x2 = orig.x2 + dx; o.y2 = orig.y2 + dy; if (ev.shiftKey) snap(o, 2); } else {
        let { x, y, w, h: hh } = b0;
        if (hname.includes('e')) w += dx;
        if (hname.includes('w')) { x += dx; w -= dx; }
        if (hname.includes('s')) hh += dy;
        if (hname.includes('n')) { y += dy; hh -= dy; }
        const ratio = b0.w / (b0.h || 1);
        if ((lock || ev.shiftKey) && hname.length === 2) {
          if (Math.abs(w / b0.w) > Math.abs(hh / b0.h)) { const nh = w / ratio; if (hname.includes('n')) y -= nh - hh; hh = nh; } else { const nw = hh * ratio; if (hname.includes('w')) x -= nw - w; w = nw; }
        }
        if (w < 3) { if (hname.includes('w')) x -= 3 - w; w = 3; }
        if (hh < 3) { if (hname.includes('n')) y -= 3 - hh; hh = 3; }
        resize(o, b0, { x, y, w, h: hh });
      }
      ctx.refreshOverlay(page);
      drawSel();
    };
    const upf = () => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', upf);
      if (moved) { ctx.emit('objs', { page }); ctx.emit('change', { kind: 'obj', page }); ctx.commit('Redimensionar'); }
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', upf);
  }
  function snap(o, which) { // linha com Shift: ângulos de 45 graus
    const [ax, ay, bx, by] = which === 1 ? [o.x2, o.y2, o.x1, o.y1] : [o.x1, o.y1, o.x2, o.y2];
    const ang = Math.round(Math.atan2(by - ay, bx - ax) / (Math.PI / 4)) * (Math.PI / 4);
    const L = Math.hypot(bx - ax, by - ay);
    const nx = ax + L * Math.cos(ang); const ny = ay + L * Math.sin(ang);
    if (which === 1) { o.x1 = nx; o.y1 = ny; } else { o.x2 = nx; o.y2 = ny; }
  }

  // clique simples: seleciona marcações de texto (que não recebem ponteiro) ou limpa a seleção
  let downAt = null;
  inner.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; }, true);
  inner.addEventListener('click', (e) => {
    if (V.pointer || V.hand || !downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 3) return;
    if (e.target.closest?.('.ob, .hd, .annotationLayer a, .annotationLayer input, .annotationLayer select, .annotationLayer textarea, .annotationLayer button')) return;
    const pgEl = e.target.closest?.('.pg');
    if (!pgEl) { if (!e.target.closest('.selbox')) ctx.select(-1, []); return; }
    const page = +pgEl.dataset.i;
    const sc = window.getSelection();
    if (sc && !sc.isCollapsed) return;
    const pt = ctx.toPage(page, e.clientX, e.clientY);
    const hits = ctx.doc.pages[page].objs.filter((o) => isMarkup(o) && o.rects.some((r) => hit(r, pt.x, pt.y, 1)));
    if (hits.length) { selectFor(e, page, hits[hits.length - 1].id); return; }
    if (!e.shiftKey) ctx.select(-1, []);
  });

  // duplo clique: edita texto ou abre o balão do comentário
  inner.addEventListener('dblclick', (e) => {
    if (V.pointer || V.hand) return;
    const pgEl = e.target.closest?.('.pg');
    if (!pgEl) return;
    const page = +pgEl.dataset.i;
    const obEl = e.target.closest('.ob');
    let o = obEl ? ctx.getObj(page, obEl.dataset.id) : null;
    if (!o) {
      const pt = ctx.toPage(page, e.clientX, e.clientY);
      o = ctx.doc.pages[page].objs.find((x) => isMarkup(x) && x.rects.some((r) => hit(r, pt.x, pt.y, 1)));
      if (!o) return;
    }
    if (o.type === 'image' && o.formula) ctx.insertFormula(page, o.id);
    else if (o.type === 'text' || o.type === 'comment') ctx.editText?.(page, o.id, { select: 'end' });
    else if (isAnnot(o) && o.type !== 'stamp') ctx.editComment(page, o.id);
    else if (o.type === 'link') ctx.editLink?.(page, o.id);
  });

  // ---------- comando: excluir, mover com setas, duplicar, copiar/colar ----------
  ctx.deleteSelection = () => {
    const { page, ids } = ctx.selection();
    if (page < 0 || !ids.length) return false;
    for (const id of ids) ctx.removeObj(page, id, { commit: false });
    ctx.select(-1, []);
    ctx.commit(ids.length > 1 ? 'Excluir objetos' : 'Excluir objeto');
    return true;
  };
  ctx.nudge = (dx, dy) => {
    const { page, objs } = ctx.selection();
    if (page < 0 || !objs.length) return false;
    for (const o of objs) translate(o, dx, dy);
    ctx.emit('objs', { page }); ctx.emit('change', { kind: 'obj', page });
    ctx.commit('Mover');
    return true;
  };
  ctx.copySelection = () => {
    const { page, objs } = ctx.selection();
    if (!objs.length) return false;
    ctx.clip = { page, objs: clone(objs) };
    ctx.toast('Copiado.');
    return true;
  };
  ctx.pasteObjs = (page = ctx.S.cur, at = null) => {
    if (!ctx.clip) return false;
    const objs = clone(ctx.clip.objs);
    const b = union(objs.map(bbox));
    let dx = ctx.clip.page === page ? 14 : 0;
    let dy = ctx.clip.page === page ? 14 : 0;
    if (at) { dx = at.x - b.x; dy = at.y - b.y; }
    const ids = [];
    for (const o of objs) {
      o.id = uid(); delete o.ref; delete o.date; delete o.author;
      translate(o, dx, dy);
      ctx.addObj(page, o, { commit: false, select: false });
      ids.push(o.id);
    }
    ctx.select(page, ids);
    ctx.commit('Colar');
    if (ctx.clip.page === page) ctx.clip.objs = clone(objs);
    return true;
  };
  ctx.duplicateSelection = () => {
    const { page, objs } = ctx.selection();
    if (!objs.length) return false;
    const keep = ctx.clip;
    ctx.clip = { page, objs: clone(objs) };
    ctx.pasteObjs(page);
    ctx.clip = keep;
    return true;
  };
  ctx.selectAllOnPage = (page = ctx.S.cur) => { const ids = ctx.doc.pages[page]?.objs.map((o) => o.id) || []; ctx.select(page, ids); };

  document.addEventListener('keydown', (e) => {
    if (typing(e.target) || V.editing) return;
    const mod = e.ctrlKey || e.metaKey;
    const sel = ctx.selection();
    const has = sel.objs.length > 0;
    if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && has) { e.preventDefault(); ctx.deleteSelection(); return; }
    if (!mod && e.key.startsWith('Arrow') && has) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      ctx.nudge(e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0);
      return;
    }
    if (!mod && e.key === 'Escape' && has) { ctx.select(-1, []); return; }
    if (mod && e.key.toLowerCase() === 'c' && has && window.getSelection()?.isCollapsed) { e.preventDefault(); ctx.copySelection(); return; }
    if (mod && e.key.toLowerCase() === 'x' && has) { e.preventDefault(); ctx.copySelection(); ctx.deleteSelection(); return; }
    if (mod && e.key.toLowerCase() === 'd' && has) { e.preventDefault(); ctx.duplicateSelection(); return; }
    if (mod && e.key.toLowerCase() === 'v' && ctx.clip) { e.preventDefault(); ctx.pasteObjs(); return; }
    if (mod && e.key.toLowerCase() === 'a' && ctx.S.loaded && !V.pointer) { e.preventDefault(); ctx.selectAllOnPage(); }
  });

  // ---------- menu de contexto ----------
  inner.addEventListener('contextmenu', (e) => {
    const pgEl = e.target.closest?.('.pg');
    if (!pgEl) return;
    e.preventDefault();
    const page = +pgEl.dataset.i;
    const pt = ctx.toPage(page, e.clientX, e.clientY);
    const obEl = e.target.closest('.ob');
    let o = obEl ? ctx.getObj(page, obEl.dataset.id) : null;
    if (!o) o = ctx.doc.pages[page].objs.find((x) => isMarkup(x) && x.rects.some((r) => hit(r, pt.x, pt.y, 1)));
    const items = [];
    if (o) {
      if (!(ctx.S.sel.page === page && ctx.S.sel.ids.includes(o.id))) ctx.select(page, [o.id]);
      if (o.type === 'text' || o.type === 'comment') items.push({ label: 'Editar texto', icon: 'textCursor', run: () => ctx.editText(page, o.id, { select: 'end' }) });
      if (isAnnot(o) && o.type !== 'stamp') items.push({ label: o.type === 'note' ? 'Abrir nota' : 'Adicionar comentário', icon: 'commentsP', run: () => ctx.editComment(page, o.id) });
      if (o.type === 'link') items.push({ label: 'Editar link...', icon: 'link', run: () => ctx.editLink?.(page, o.id) });
      items.push('-',
        { label: 'Recortar', icon: 'cut', run: () => { ctx.copySelection(); ctx.deleteSelection(); } },
        { label: 'Copiar', icon: 'copy', run: () => ctx.copySelection() },
        { label: 'Duplicar', sub: 'Ctrl+D', run: () => ctx.duplicateSelection() },
        '-',
        { label: 'Trazer para a frente', run: () => { ctx.reorderObj(page, o.id, 'front'); ctx.commit('Ordem'); } },
        { label: 'Avançar', run: () => { ctx.reorderObj(page, o.id, 'forward'); ctx.commit('Ordem'); } },
        { label: 'Recuar', run: () => { ctx.reorderObj(page, o.id, 'backward'); ctx.commit('Ordem'); } },
        { label: 'Enviar para trás', run: () => { ctx.reorderObj(page, o.id, 'back'); ctx.commit('Ordem'); } },
        '-',
        { label: 'Excluir', icon: 'trash', sub: 'Del', run: () => ctx.deleteSelection() });
    } else {
      items.push({ label: 'Colar', icon: 'paste', disabled: !ctx.clip, run: () => ctx.pasteObjs(page, pt) });
      items.push({ label: 'Selecionar todos os objetos da página', run: () => ctx.selectAllOnPage(page) });
      const ts = ctx.getTextSelection?.();
      if (ts) items.unshift({ label: 'Copiar texto', icon: 'copy', run: () => document.execCommand('copy') }, { label: 'Realçar', icon: 'highlighter', run: () => ctx.markSelection?.('highlight') }, '-');
    }
    menu(null, items, { x: e.clientX, y: e.clientY });
  });

  // ---------- balão de comentário ----------
  let pop = null;
  ctx.closePopover = () => { if (pop) { pop.close(); pop = null; } };
  ctx.editComment = (page, id) => {
    ctx.closePopover();
    const o = ctx.getObj(page, id);
    if (!o) return;
    ctx.select(page, [id]);
    const isNote = o.type === 'note' || o.type === 'comment';
    const key = isNote ? 'text' : 'comment';
    const before = o[key] || '';
    const el = h('div', { class: 'notepop' });
    el.innerHTML = `<div class="np-h"><b>${esc(o.author || 'Autor')}</b><span>${esc(fmtDate(o.date))}</span><button class="np-x" title="Fechar"><i data-icon="close"></i></button></div>
      <div class="np-t">${esc(TYPE_LABEL[o.type] || '')}${o.type !== 'note' && o.text && key === 'comment' ? `: “${esc(o.text.slice(0, 80))}”` : ''}</div>
      <textarea placeholder="Escreva um comentário..." spellcheck="true"></textarea>
      ${(o.replies || []).map((r) => `<div class="np-r"><b>${esc(r.author)}</b> <span>${esc(fmtDate(r.date))}</span><div>${esc(r.text)}</div></div>`).join('')}
      <div class="np-f"><button class="np-del"><i data-icon="trash"></i>Excluir</button><span style="flex:1"></span><button class="np-ok">Concluído</button></div>`;
    const ta = el.querySelector('textarea');
    ta.value = before;
    document.getElementById('layer').append(el);
    hydrateIcons(el);
    const place = () => {
      const pg = ctx.pageEl(page);
      if (!pg) return;
      const b = bbox(o);
      const c = ctx.toClient(page, b.x + b.w, b.y);
      const r = scroller.getBoundingClientRect();
      let x = (c?.x ?? r.left + 100) + 10; let y = c?.y ?? r.top + 100;
      x = Math.min(Math.max(r.left + 6, x), innerWidth - 300); y = Math.min(Math.max(r.top + 6, y), innerHeight - el.offsetHeight - 10);
      el.style.left = `${x}px`; el.style.top = `${y}px`;
    };
    place();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.addEventListener('input', () => { o[key] = ta.value; ctx.emit('change', { kind: 'obj', page, id }); ctx.emit('objs', { page, id }); });
    const done = () => { ctx.closePopover(); if ((o[key] || '') !== before) ctx.commit('Editar comentário'); };
    el.querySelector('.np-ok').addEventListener('click', done);
    el.querySelector('.np-x').addEventListener('click', done);
    el.querySelector('.np-del').addEventListener('click', () => { ctx.closePopover(); ctx.removeObj(page, id); });
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') done(); });
    const onDoc = (ev) => { if (!el.contains(ev.target)) done(); };
    setTimeout(() => document.addEventListener('mousedown', onDoc, true), 0);
    pop = { close: () => { document.removeEventListener('mousedown', onDoc, true); el.remove(); } };
  };

  return { drawSel };
}
