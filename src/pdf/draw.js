// Ferramentas de anotação/colocação de objetos (usadas pela barra rápida e pelos painéis Comentar e Editar PDF)
// e a mini barra que aparece ao selecionar texto.
import { newObj, getAuthor, isMarkup, NOTE_SIZE } from './model.js';
import { h, normalizeImage, clamp } from './util.js';
import { dialog } from '../menu.js';
import { hydrateIcons } from '../icons.js';
import { openFormulaDialog } from '../formula/editor.js';

export const CHERRY = '#A4133C';
export const PALETTE = ['#FFEB3B', '#FFB300', '#FF7043', '#E5322D', '#A4133C', '#D81B60', '#8E24AA', '#3949AB', '#1E88E5', '#00ACC1', '#43A047', '#9CCC65', '#000000', '#616161', '#BDBDBD', '#FFFFFF'];
const DEFAULTS = {
  highlight: { color: '#FFEB3B', opacity: 0.5 }, underline: { color: CHERRY, opacity: 1 }, strike: { color: '#E5322D', opacity: 1 }, squiggly: { color: CHERRY, opacity: 1 },
  ink: { color: CHERRY, width: 2.5, opacity: 1 }, rect: { color: CHERRY, width: 1.5, opacity: 1, fill: null }, ellipse: { color: CHERRY, width: 1.5, opacity: 1, fill: null },
  line: { color: CHERRY, width: 1.5, opacity: 1 }, arrow: { color: CHERRY, width: 1.5, opacity: 1 }, note: { color: '#FFD54F' }, comment: { color: '#000000', size: 12, bg: null, border: null },
};
const MARKUP_KINDS = ['highlight', 'underline', 'strike', 'squiggly'];
const MARKUP_LABEL = { highlight: 'Realçar', underline: 'Sublinhar', strike: 'Riscar', squiggly: 'Ondulado' };

export function installDraw(ctx, { layer, scroller }) {
  const A = { markup: null, style: {} };
  ctx.annot = A;
  const stored = ctx.prefs.annot || {};
  for (const k of Object.keys(DEFAULTS)) A.style[k] = { ...DEFAULTS[k], ...(stored[k] || {}) };
  const persist = () => { ctx.prefs.annot = A.style; ctx.savePrefs(); };
  A.styleOf = (k) => A.style[k] || {};
  A.setStyle = (k, patch) => { A.style[k] = { ...(A.style[k] || {}), ...patch }; persist(); ctx.emit('annotstyle', k); };
  Object.defineProperty(A, 'tool', { get: () => A.markup || ctx.pointerTool()?.id || null });

  // ---------- marcação de texto ----------
  ctx.markSelection = (type = 'highlight', { comment = false } = {}) => {
    const ts = ctx.getTextSelection();
    if (!ts) return false;
    const st = A.styleOf(type);
    let last = null;
    for (const { page, rects, text } of ts) {
      const o = newObj(type, { rects, color: st.color, opacity: st.opacity ?? 1, text });
      ctx.addObj(page, o, { commit: false, select: false });
      last = { page, id: o.id };
    }
    ctx.commit(MARKUP_LABEL[type] || 'Marcação');
    window.getSelection()?.removeAllRanges();
    selbar.hide();
    if (last) { ctx.select(last.page, [last.id]); if (comment) ctx.editComment(last.page, last.id); }
    return true;
  };

  // ---------- ferramentas ----------
  const done = (keep) => { if (!keep) A.setTool(null); };
  const sizeOfPage = (i) => ctx.pageBase(i);
  const clampPt = (i, x, y) => { const { w, h: hh } = sizeOfPage(i); return [clamp(x, 0, w), clamp(y, 0, hh)]; };

  // arrasta para definir um retângulo; cria o objeto no primeiro movimento
  const dragShape = (kind, make, { onDone, minSize = 3, lockSquare = true } = {}) => {
    let st = null;
    return {
      id: kind,
      cursor: 'crosshair',
      onDown: ({ page, x, y }) => { st = { page, x0: x, y0: y, obj: null }; },
      onMove: ({ x, y, e, down }) => {
        if (!st || !down) return;
        let [cx, cy] = clampPt(st.page, x, y);
        let w = cx - st.x0; let hh = cy - st.y0;
        if (e.shiftKey && lockSquare) { const m = Math.max(Math.abs(w), Math.abs(hh)); w = Math.sign(w || 1) * m; hh = Math.sign(hh || 1) * m; cx = st.x0 + w; cy = st.y0 + hh; }
        if (!st.obj) {
          if (Math.hypot(w, hh) < 2) return;
          st.obj = make(st.x0, st.y0);
          ctx.addObj(st.page, st.obj, { commit: false, select: false });
        }
        ctx.updateObj(st.page, st.obj.id, make.update(st.obj, st.x0, st.y0, cx, cy, e));
      },
      onUp: () => {
        const s = st; st = null;
        if (!s) return;
        if (!s.obj) { onDone?.(null); return; }
        const b = make.size?.(s.obj) ?? 0;
        if (b < minSize) { ctx.removeObj(s.page, s.obj.id, { commit: false }); onDone?.(null); return; }
        ctx.select(s.page, [s.obj.id]);
        ctx.commit(make.label);
        onDone?.(s);
      },
      onCancel: () => { if (st?.obj) ctx.removeObj(st.page, st.obj.id, { commit: false }); st = null; },
    };
  };
  const boxMake = (type, props, label) => {
    const f = (x, y) => newObj(type, { x, y, w: 0, h: 0, ...props() });
    f.update = (o, x0, y0, cx, cy) => ({ x: Math.min(x0, cx), y: Math.min(y0, cy), w: Math.abs(cx - x0), h: Math.abs(cy - y0) });
    f.size = (o) => Math.min(o.w, o.h);
    f.label = label;
    return f;
  };
  const lineMake = (type, label) => {
    const f = (x, y) => { const st = A.styleOf(type); return newObj(type, { x1: x, y1: y, x2: x, y2: y, stroke: st.color, width: st.width, opacity: st.opacity ?? 1 }); };
    f.update = (o, x0, y0, cx, cy, e) => {
      if (e.shiftKey) { const ang = Math.round(Math.atan2(cy - y0, cx - x0) / (Math.PI / 4)) * (Math.PI / 4); const L = Math.hypot(cx - x0, cy - y0); cx = x0 + L * Math.cos(ang); cy = y0 + L * Math.sin(ang); }
      return { x2: cx, y2: cy };
    };
    f.size = (o) => Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
    f.label = label;
    return f;
  };

  const TOOLS = {
    note: () => ({
      id: 'note', cursor: 'copy',
      onDown: ({ page, x, y }) => {
        const [cx, cy] = clampPt(page, x - NOTE_SIZE / 2, y - NOTE_SIZE / 2);
        const o = ctx.addObj(page, newObj('note', { x: cx, y: cy, text: '', color: A.styleOf('note').color }), { label: 'Adicionar nota' });
        A.setTool(null);
        setTimeout(() => ctx.editComment(page, o.id), 30);
      },
    }),
    comment: () => {
      let st = null;
      return {
        id: 'comment', cursor: 'text',
        onDown: ({ page, x, y }) => { st = { page, x0: x, y0: y, obj: null }; },
        onMove: ({ x, y, down }) => {
          if (!st || !down) return;
          if (!st.obj && Math.hypot(x - st.x0, y - st.y0) > 4) { const s = A.styleOf('comment'); st.obj = ctx.addObj(st.page, newObj('comment', { x: st.x0, y: st.y0, w: 10, h: 10, text: '', size: s.size, color: s.color, bg: s.bg, border: s.border }), { commit: false, select: false }); }
          if (st.obj) ctx.updateObj(st.page, st.obj.id, { x: Math.min(st.x0, x), y: Math.min(st.y0, y), w: Math.max(20, Math.abs(x - st.x0)), h: Math.max(16, Math.abs(y - st.y0)) });
        },
        onUp: ({ page, x, y }) => {
          const s = st; st = null;
          if (!s) return;
          let o = s.obj;
          if (!o) { const c = A.styleOf('comment'); const [px, py] = clampPt(page, x, y); o = ctx.addObj(page, newObj('comment', { x: px, y: py, w: 170, h: (c.size || 12) * 1.2 + 6, text: '', size: c.size, color: c.color, bg: c.bg, border: c.border }), { commit: false, select: false }); }
          A.setTool(null);
          ctx.editText(page, o.id, { isNew: true });
        },
        onCancel: () => { if (st?.obj) ctx.removeObj(st.page, st.obj.id, { commit: false }); st = null; },
      };
    },
    rect: () => dragShape('rect', boxMake('rect', () => { const s = A.styleOf('rect'); return { stroke: s.color, width: s.width, opacity: s.opacity ?? 1, fill: s.fill || null }; }, 'Retângulo'), { onDone: () => A.setTool(null) }),
    ellipse: () => dragShape('ellipse', boxMake('ellipse', () => { const s = A.styleOf('ellipse'); return { stroke: s.color, width: s.width, opacity: s.opacity ?? 1, fill: s.fill || null }; }, 'Elipse'), { onDone: () => A.setTool(null) }),
    line: () => dragShape('line', lineMake('line', 'Linha'), { onDone: () => A.setTool(null), lockSquare: false }),
    arrow: () => dragShape('arrow', lineMake('arrow', 'Seta'), { onDone: () => A.setTool(null), lockSquare: false }),
    whiteout: () => dragShape('whiteout', boxMake('whiteout', () => ({ color: '#ffffff' }), 'Tarja branca'), { onDone: () => A.setTool(null), lockSquare: false }),
    redact: () => dragShape('redact', boxMake('redact', () => ({ color: '#000000' }), 'Marcar para redação'), { lockSquare: false }),
    link: () => dragShape('link', boxMake('link', () => ({ url: '' }), 'Link'), {
      lockSquare: false,
      onDone: (s) => { A.setTool(null); if (s) ctx.editLink(s.page, s.obj.id, { isNew: true }); },
    }),
    ink: () => {
      let st = null;
      return {
        id: 'ink', cursor: 'crosshair',
        onDown: ({ page, x, y }) => {
          const s = A.styleOf('ink');
          const o = newObj('ink', { strokes: [[[x, y]]], stroke: s.color, width: s.width, opacity: s.opacity ?? 1 });
          ctx.addObj(page, o, { commit: false, select: false });
          st = { page, obj: o, pts: [[x, y]] };
        },
        onMove: ({ x, y, down }) => {
          if (!st || !down) return;
          const l = st.pts[st.pts.length - 1];
          if (Math.hypot(x - l[0], y - l[1]) < 0.9) return;
          st.pts.push([x, y]);
          st.obj.strokes = [st.pts.map((p) => [...p])];
          ctx.emit('objs', { page: st.page, id: st.obj.id });
        },
        onUp: () => {
          const s = st; st = null;
          if (!s) return;
          s.obj.strokes = [smoothStroke(s.pts)];
          ctx.emit('objs', { page: s.page, id: s.obj.id });
          ctx.commit('Desenho');
        },
        onCancel: () => { if (st) ctx.removeObj(st.page, st.obj.id, { commit: false }); st = null; },
      };
    },
    text: () => {
      let st = null;
      return {
        id: 'text', cursor: 'text',
        onDown: ({ page, x, y }) => {
          // clicar em um texto existente edita esse texto
          const hitT = ctx.objsAt(page, x, y).filter((o) => o.type === 'text' || o.type === 'comment').pop();
          if (hitT) { st = { edit: { page, id: hitT.id } }; return; }
          st = { page, x0: x, y0: y, obj: null };
        },
        onMove: ({ x, y, down }) => {
          if (!st || st.edit || !down) return;
          if (!st.obj && Math.abs(x - st.x0) > 6) st.obj = true;
        },
        onUp: ({ page, x, y }) => {
          const s = st; st = null;
          if (!s) return;
          if (s.edit) { A.setTool(null); ctx.editText(s.edit.page, s.edit.id, { select: 'end' }); return; }
          const t = ctx.prefs.text || {};
          const size = t.size || 14;
          const pw = ctx.pageBase(page).w;
          const w = s.obj ? Math.max(40, Math.abs(x - s.x0)) : Math.min(220, Math.max(60, pw - s.x0 - 12));
          const left = s.obj ? Math.min(s.x0, x) : s.x0;
          const o = newObj('text', { x: left, y: s.y0 - size * 0.6, w, h: size * 1.2, text: '', font: t.font || 'Helvetica', size, color: t.color || '#000000', bold: !!t.bold, italic: !!t.italic, underline: false, align: 'left', lineHeight: 1.2, bg: null });
          ctx.addObj(page, o, { commit: false, select: false });
          A.setTool(null);
          ctx.editText(page, o.id, { isNew: true });
        },
        onCancel: () => { st = null; },
      };
    },
  };

  function smoothStroke(pts) {
    if (pts.length < 4) return pts;
    // 1) descarta pontos muito próximos 2) média móvel leve 3) mantém as pontas
    const a = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) { const l = a[a.length - 1]; if (Math.hypot(pts[i][0] - l[0], pts[i][1] - l[1]) >= 1.2) a.push(pts[i]); }
    a.push(pts[pts.length - 1]);
    const out = a.map((p, i) => (i === 0 || i === a.length - 1 ? p : [(a[i - 1][0] + 2 * p[0] + a[i + 1][0]) / 4, (a[i - 1][1] + 2 * p[1] + a[i + 1][1]) / 4]));
    return out.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
  }

  // kind: null | 'select' | 'hand' | note | comment | ink | rect | ellipse | line | arrow | text | whiteout | redact | link | highlight | underline | strike | squiggly
  A.setTool = (kind) => {
    if (!ctx.S.loaded && kind) { ctx.toast('Abra um PDF para usar esta ferramenta.'); return; }
    if (kind === 'select') kind = null;
    ctx.endEdit?.();
    ctx.closePopover?.();
    A.markup = null;
    ctx.setHand(kind === 'hand');
    if (kind === 'hand') kind = null;
    if (MARKUP_KINDS.includes(kind)) {
      ctx.setPointerTool(null);
      A.markup = kind;
      scroller.classList.add('markup-mode');
      if (ctx.getTextSelection()) ctx.markSelection(kind);
    } else {
      scroller.classList.remove('markup-mode');
      ctx.setPointerTool(kind && TOOLS[kind] ? TOOLS[kind]() : null);
    }
    if (kind) ctx.select(-1, []);
    ctx.emit('tool', A.tool || (ctx.view.hand ? 'hand' : null));
  };
  A.current = () => A.markup || ctx.pointerTool()?.id || (ctx.view.hand ? 'hand' : null);
  ctx.setAnnotTool = A.setTool;

  // ---------- link ----------
  ctx.editLink = (page, id, { isNew = false } = {}) => {
    const o = ctx.getObj(page, id);
    if (!o) return;
    const isPage = o.page != null;
    const total = ctx.doc.pages.length;
    const dlg = dialog({
      title: 'Propriedades do link',
      width: 420,
      body: h('div', { class: 'grid2', html: `
        <label style="grid-column:1/3"><input type="radio" name="lk" value="url" ${isPage ? '' : 'checked'}> Abrir um endereço da Web</label>
        <span>Endereço</span><input type="text" id="lkUrl" placeholder="https://..." value="${(o.url || '').replace(/"/g, '&quot;')}">
        <label style="grid-column:1/3"><input type="radio" name="lk" value="page" ${isPage ? 'checked' : ''}> Ir para uma página deste documento</label>
        <span>Página</span><input type="number" id="lkPage" min="1" max="${total}" value="${isPage ? o.page + 1 : 1}">` }),
      buttons: [
        { label: 'Cancelar', cancel: true, run: () => { if (isNew) ctx.removeObj(page, id, { commit: false }); } },
        { label: 'OK', primary: true, run: (d) => {
          const kind = d.$('input[name=lk]:checked').value;
          if (kind === 'url') { let u = d.$('#lkUrl').value.trim(); if (u && !/^[a-z]+:/i.test(u)) u = `https://${u}`; if (!u) { d.$('#lkUrl').focus(); return false; } ctx.updateObj(page, id, { url: u, page: undefined }); delete ctx.getObj(page, id).page; } else {
            const n = clamp(+d.$('#lkPage').value || 1, 1, total); ctx.updateObj(page, id, { page: n - 1 }); delete ctx.getObj(page, id).url;
          }
          ctx.commit(isNew ? 'Adicionar link' : 'Editar link');
          return true;
        } },
      ],
    });
    void dlg;
  };

  // ---------- imagens ----------
  ctx.addImageObj = async (page, dataUrl, { x, y, w, select = true, label = 'Adicionar imagem' } = {}) => {
    const img = await normalizeImage(dataUrl);
    const pb = ctx.pageBase(page);
    let ww = w || Math.min(img.w * 0.75, pb.w * 0.6);
    let hh = ww * (img.h / img.w);
    if (hh > pb.h * 0.8) { hh = pb.h * 0.8; ww = hh * (img.w / img.h); }
    const o = newObj('image', { x: x ?? (pb.w - ww) / 2, y: y ?? (pb.h - hh) / 3, w: ww, h: hh, data: img.data, opacity: 1, rotation: 0 });
    return ctx.addObj(page, o, { label, select });
  };

  // ---------- fórmula LaTeX (imagem com a fonte em obj.formula; duplo clique reabre) ----------
  ctx.insertFormula = async (page = ctx.S.cur, objId) => {
    const o0 = objId ? ctx.getObj(page, objId) : null;
    const r = await openFormulaDialog(o0?.formula || {});
    if (!r) return null;
    const formula = { latex: r.latex, display: r.display, color: r.color, size: r.size };
    const pw = r.width * 0.75; const ph = r.height * 0.75;
    if (o0) {
      const k = o0.fw ? o0.w / o0.fw : 1;
      const cx = o0.x + o0.w / 2; const cy = o0.y + o0.h / 2;
      const w = pw * k; const hh = ph * k;
      return ctx.updateObj(page, o0.id, { data: r.png, formula, fw: pw, w, h: hh, x: cx - w / 2, y: cy - hh / 2 }, 'Editar fórmula');
    }
    const pb = ctx.pageBase(page);
    const w = Math.min(pw, pb.w * 0.8); const hh = ph * (w / pw);
    return ctx.addObj(page, newObj('image', { x: (pb.w - w) / 2, y: (pb.h - hh) / 3, w, h: hh, data: r.png, opacity: 1, rotation: 0, formula, fw: pw }), { label: 'Inserir fórmula' });
  };

  // ---------- mini barra ao selecionar texto ----------
  const selbar = (() => {
    const el = h('div', { class: 'selbar', style: { display: 'none' } });
    el.innerHTML = `
      <button data-k="highlight" title="Realçar"><i data-icon="highlighter"></i></button>
      <button data-k="underline" title="Sublinhar"><i data-icon="underlineT"></i></button>
      <button data-k="strike" title="Riscar"><i data-icon="strikeT"></i></button>
      <button data-k="squiggly" title="Ondulado"><i data-icon="squigglyT"></i></button>
      <span class="sb-sep"></span>
      <button data-k="copy" title="Copiar"><i data-icon="copy"></i></button>
      <button data-k="comment" title="Comentar"><i data-icon="commentTool"></i><span>Comentar</span></button>`;
    layer.append(el);
    hydrateIcons(el);
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const k = b.dataset.k;
      if (k === 'copy') { document.execCommand('copy'); window.getSelection()?.removeAllRanges(); selbar.hide(); ctx.toast('Texto copiado.'); } else if (k === 'comment') ctx.markSelection('highlight', { comment: true });
      else ctx.markSelection(k);
    });
    const api = {
      el,
      hide() { el.style.display = 'none'; },
      show() {
        const ts = ctx.getTextSelection();
        if (!ts || ctx.isEditing?.()) { api.hide(); return; }
        const last = ts[ts.length - 1];
        const r = last.rects[last.rects.length - 1];
        const c = ctx.toClient(last.page, r.x + r.w, r.y + r.h);
        const f = ts[0].rects[0];
        const c0 = ctx.toClient(ts[0].page, f.x, f.y);
        if (!c) { api.hide(); return; }
        el.style.display = '';
        const bw = el.offsetWidth; const bh = el.offsetHeight;
        const wr = scroller.getBoundingClientRect();
        let x = Math.min(Math.max(wr.left + 6, (c0 ? (c0.x + c.x) / 2 : c.x) - bw / 2), innerWidth - bw - 8);
        let y = (c0 ? c0.y : c.y) - bh - 10;
        if (y < wr.top + 4) y = c.y + 12;
        y = Math.min(y, innerHeight - bh - 8);
        el.style.left = `${x}px`; el.style.top = `${y}px`;
      },
    };
    return api;
  })();
  ctx.selbar = selbar;
  scroller.addEventListener('mouseup', (e) => {
    if (e.target.closest?.('.ob, .hd, .annotationLayer')) return;
    setTimeout(() => {
      const ts = ctx.getTextSelection();
      if (!ts) { selbar.hide(); return; }
      if (A.markup) { ctx.markSelection(A.markup); return; }
      selbar.show();
    }, 0);
  });
  scroller.addEventListener('mousedown', () => selbar.hide(), true);
  scroller.addEventListener('scroll', () => selbar.hide(), { passive: true });
  document.addEventListener('selectionchange', () => { const s = window.getSelection(); if (!s || s.isCollapsed) selbar.hide(); });
  void isMarkup; void getAuthor;
  return A;
}
