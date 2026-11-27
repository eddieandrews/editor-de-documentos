// Núcleo do editor de PDF: documento (ver pdfedit/MODELO.md), fontes pdf.js, histórico, importação de anotações,
// montagem/salvamento e o objeto `ctx` entregue às ferramentas (ver API.md).
import { pdfjs } from './pdfjs.js';
import { clone, uid, rgb2hex, baseName } from './util.js';
import { annotToObj, SUPPORTED } from './annots.js';
import { paintObjs, pageMatrix } from './paint.js';
import { bbox, overlaps, isAnnot, stampObj, NOTE_SIZE } from './model.js';

const A4 = { w: 595.28, h: 841.89 };

export function createCore() {
  const listeners = {};
  const emit = (ev, data) => { for (const f of [...(listeners[ev] || [])]) { try { f(data); } catch (e) { console.error(e); } } };
  const on = (ev, fn) => { (listeners[ev] ||= new Set()).add(fn); return () => listeners[ev].delete(fn); };
  const evs = (names, fn) => { const offs = names.split(' ').map((n) => on(n, fn)); return () => offs.forEach((o) => o()); };

  const newDoc = () => ({ name: 'Sem título', path: null, sources: {}, passwords: {}, pages: [], fields: {}, meta: {}, decor: null });
  const S = { pdfs: {}, gen: 0, cur: 0, dirty: false, sel: { page: -1, ids: [] }, imported: new Set(), srcN: 0, loaded: false, systemFonts: [] };
  const undoStack = [];
  const redoStack = [];
  let base = null;
  const MAX_HISTORY = 200;

  const ctx = {
    doc: newDoc(),
    S,
    on, emit, evs,
    prefs: (() => { try { return JSON.parse(localStorage.getItem('pdf-prefs') || '{}'); } catch { return {}; } })(),
    savePrefs() { try { localStorage.setItem('pdf-prefs', JSON.stringify(ctx.prefs)); } catch { /* sem armazenamento */ } },
    askPassword: async () => null,
    toast: (m) => console.log(m),
    dialog: null,
  };
  ctx.state = {
    on, emit, evs,
    get doc() { return ctx.doc; },
    get page() { return S.cur; },
    get dirty() { return S.dirty; },
    get loaded() { return S.loaded; },
    get selection() { return S.sel; },
    get pageCount() { return ctx.doc.pages.length; },
  };

  // ---------- IPC ----------
  ctx.call = async (channel, arg) => {
    const r = await window.api.call(channel, arg);
    if (!r || !r.ok) throw new Error(r?.error || 'Falha na operação');
    return r.value;
  };

  // ---------- fontes pdf.js ----------
  async function loadPdf(bytes, srcId, password) {
    for (;;) {
      let task;
      try {
        task = pdfjs.getDocument({ data: bytes.slice(), password, cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/', wasmUrl: 'pdfjs/wasm/', iccUrl: 'pdfjs/iccs/', isEvalSupported: false });
        return { pdf: await task.promise, password };
      } catch (e) {
        try { task?.destroy(); } catch { /* já destruído */ }
        if (e && e.name === 'PasswordException') {
          const pw = await ctx.askPassword(e.code === 2, srcId);
          if (pw == null) { const c = new Error('cancelado'); c.cancelled = true; throw c; }
          password = pw;
          continue;
        }
        throw e;
      }
    }
  }

  async function registerSource(srcId, bytes, password, { detached = false } = {}) {
    const { pdf, password: pw } = await loadPdf(bytes, srcId, password);
    const P = { pdf, count: pdf.numPages, sizes: [], pagePromises: new Map(), hidden: new Set(), widgets: new Set(), annots: new Map(), text: new Map(), widgetPages: new Set(), widgetInfo: new Map() };
    if (!detached) S.pdfs[srcId] = P;
    const get = async (i) => {
      if (!P.pagePromises.has(i)) P.pagePromises.set(i, pdf.getPage(i + 1));
      const pg = await P.pagePromises.get(i);
      const [x0, y0, x1, y1] = pg.view;
      P.sizes[i] = { w: x1 - x0, h: y1 - y0, rotate: ((pg.rotate % 360) + 360) % 360, view: pg.view };
    };
    for (let i = 0; i < P.count; i += 40) await Promise.all(Array.from({ length: Math.min(40, P.count - i) }, (_, k) => get(i + k)));
    return { pdf: P, password: pw };
  }

  function getPdfPage(srcId, index) {
    const P = S.pdfs[srcId];
    if (!P) return Promise.reject(new Error('fonte inexistente'));
    if (!P.pagePromises.has(index)) P.pagePromises.set(index, P.pdf.getPage(index + 1));
    return P.pagePromises.get(index);
  }
  ctx.pdfPage = (i) => { const p = ctx.doc.pages[i]; return p?.src && S.pdfs[p.src] ? getPdfPage(p.src, p.index) : Promise.resolve(null); };
  ctx.pdfDoc = (srcId = 'main') => S.pdfs[srcId]?.pdf || null;
  ctx.sourceCount = (srcId) => S.pdfs[srcId]?.count || 0;

  // adiciona um PDF como nova fonte (para inserir/combinar páginas). Devolve { src, count }
  ctx.addSource = async (bytes, { password } = {}) => {
    const src = `s${++S.srcN}`;
    const { password: pw } = await registerSource(src, bytes, password);
    ctx.doc.sources[src] = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (pw) ctx.doc.passwords[src] = pw;
    return { src, count: S.pdfs[src].count };
  };

  // ---------- geometria das páginas ----------
  ctx.pageBase = (i) => {
    const p = ctx.doc.pages[i];
    if (!p) return { ...A4 };
    if (!p.src) return { w: p.size?.w || A4.w, h: p.size?.h || A4.h };
    const s = S.pdfs[p.src]?.sizes[p.index];
    return s ? { w: s.w, h: s.h } : { ...A4 };
  };
  // tamanho em pontos: w/h sem rotação, rw/rh já girados (como aparece na tela)
  ctx.pageSize = (i) => {
    const b = ctx.pageBase(i);
    const rot = ctx.doc.pages[i]?.rotate || 0;
    const sw = rot % 180 !== 0;
    return { w: b.w, h: b.h, rw: sw ? b.h : b.w, rh: sw ? b.w : b.h, rotate: rot };
  };
  ctx.pageView = (i) => { const p = ctx.doc.pages[i]; return (p?.src && S.pdfs[p.src]?.sizes[p.index]?.view) || [0, 0, A4.w, A4.h]; };

  // ---------- anotações existentes -> objetos ----------
  async function annotsOf(srcId, index) {
    const P = S.pdfs[srcId];
    if (!P.annots.has(index)) P.annots.set(index, getPdfPage(srcId, index).then((pg) => pg.getAnnotations({ intent: 'display' })).catch(() => []));
    return P.annots.get(index);
  }
  ctx.annotsOf = annotsOf;

  ctx.ensureImported = async (i) => {
    const p0 = ctx.doc.pages[i];
    if (!p0?.src || !S.pdfs[p0.src]) return;
    const { src, index } = p0;
    const key = `${src}:${index}`;
    if (S.imported.has(key)) return;
    S.imported.add(key);
    const P = S.pdfs[src];
    const list = await annotsOf(src, index);
    const view = P.sizes[index].view;
    const types = SUPPORTED();
    const objs = [];
    const ids = [];
    for (const a of list) {
      if (a.annotationType === pdfjs.AnnotationType.WIDGET) {
        P.widgets.add(a.id); P.widgetPages.add(key);
        if (a.fieldName) P.widgetInfo.set(a.id, { name: a.fieldName, type: a.checkBox ? 'checkbox' : a.radioButton ? 'radiobutton' : a.fieldType, exportValue: a.exportValue ?? a.buttonValue,
          // valor que o arquivo já traz (volta a ele ao desfazer a primeira alteração do campo)
          initial: a.checkBox ? (a.fieldValue != null && a.fieldValue !== 'Off' && a.fieldValue === (a.exportValue ?? a.fieldValue)) : a.radioButton ? a.fieldValue === a.buttonValue : (a.fieldValue ?? '') });
        continue;
      }
      if (!types.includes(a.annotationType) || !a.rect) continue;
      let o = null;
      try { o = annotToObj(a, view); } catch { o = null; }
      if (!o) continue;
      for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
      objs.push(o); ids.push(a.id); P.hidden.add(a.id);
    }
    if (!objs.length) return;
    const target = ctx.doc.pages.find((pp) => pp.src === src && pp.index === index);
    if (!target) return;
    target.objs.push(...objs);
    target.removeAnnots = [...new Set([...(target.removeAnnots || []), ...ids])];
    // mantém o histórico coerente: as páginas das versões antigas também ganham os objetos importados
    for (const st of [...undoStack, ...redoStack]) {
      const q = st.state.pages.find((pp) => pp.src === src && pp.index === index);
      if (q && !q.objs.some((o) => objs.some((n) => n.ref && n.ref === o.ref))) { q.objs.push(...clone(objs)); q.removeAnnots = [...new Set([...(q.removeAnnots || []), ...ids])]; }
    }
    if (base) { const q = base.pages.find((pp) => pp.src === src && pp.index === index); if (q && !q.objs.some((o) => objs.some((n) => n.ref === o.ref))) { q.objs.push(...clone(objs)); q.removeAnnots = [...new Set([...(q.removeAnnots || []), ...ids])]; } }
    const at = ctx.doc.pages.indexOf(target);
    emit('objs', { page: at, imported: true });
    emit('change', { kind: 'import', page: at });
  };
  ctx.importAll = async () => {
    const gen = S.gen;
    for (let i = 0; i < ctx.doc.pages.length && gen === S.gen; i++) {
      await ctx.ensureImported(i);
      if (i % 25 === 24) await new Promise((r) => setTimeout(r, 0));
    }
  };

  // marca no armazenamento do pdf.js o que não deve ser pintado no canvas: anotações importadas (viram objetos)
  // e, na tela, os campos de formulário (o pdf.js os mostra como HTML)
  ctx.prepareStorage = (srcId, forView) => {
    const P = S.pdfs[srcId];
    if (!P) return;
    const st = P.pdf.annotationStorage;
    for (const id of P.hidden) st.setValue(id, { noView: true });
    for (const id of P.widgets) st.setValue(id, { noView: !!forView });
  };
  // ids de anotações originais removidas pelo usuário (apagadas) também somem do canvas
  ctx.hideAnnot = (srcId, id) => { S.pdfs[srcId]?.hidden.add(id); };

  // ---------- texto das páginas ----------
  async function rawText(srcId, index) {
    const P = S.pdfs[srcId];
    if (!P.text.has(index)) P.text.set(index, getPdfPage(srcId, index).then((pg) => pg.getTextContent({ includeMarkedContent: false })).catch(() => ({ items: [], styles: {} })));
    return P.text.get(index);
  }
  const cleanFont = (n) => String(n || '').replace(/^[A-Z]{6}\+/, '').replace(/[-,](Bold|Italic|Oblique|BoldItalic|BoldOblique|Regular|Roman|Semibold|Light|Medium|MT|PS|PSMT).*$/i, '').replace(/(MT|PSMT)$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  function fontOf(pg, name, styles) {
    let real = ''; let bold = false; let italic = false;
    try { if (pg.commonObjs.has(name)) { const f = pg.commonObjs.get(name); real = f?.name || ''; bold = !!f?.bold; italic = !!f?.italic; } } catch { /* ainda não resolvida */ }
    if (/bold|black|heavy/i.test(real)) bold = true;
    if (/italic|oblique/i.test(real)) italic = true;
    const ff = styles?.[name]?.fontFamily || '';
    const nm = cleanFont(real);
    let family = 'Helvetica';
    if (/courier|mono|consolas|typewriter/i.test(nm + ff)) family = 'Courier';
    else if (/times|georgia|garamond|palatino|cambria|book|minion|roman/i.test(nm) || (/serif/i.test(ff) && !/sans/i.test(ff) && !/arial|helvet|calibri|verdana|segoe|tahoma/i.test(nm))) family = 'Times';
    else if (nm && !/arial|helvet/i.test(nm) && ctx.S.systemFonts.some((f) => f.toLowerCase() === nm.toLowerCase())) family = ctx.S.systemFonts.find((f) => f.toLowerCase() === nm.toLowerCase());
    return { family, bold, italic, real };
  }
  // itens de texto horizontais com caixas em coordenadas da página (pontos, topo-esquerda, sem rotação)
  ctx.pageText = async (i) => {
    const p = ctx.doc.pages[i];
    if (!p?.src || !S.pdfs[p.src]) return [];
    const [tc, pg] = await Promise.all([rawText(p.src, p.index), getPdfPage(p.src, p.index)]);
    const view = S.pdfs[p.src].sizes[p.index].view;
    const out = [];
    const fontCache = {};
    for (const it of tc.items) {
      if (!it.str || !it.transform) continue;
      const [a, b, , , e, f] = it.transform;
      if (Math.abs(b) > 0.01 * Math.abs(a)) continue; // só texto horizontal
      const size = Math.abs(it.height) || Math.hypot(a, b);
      const st = tc.styles[it.fontName] || {};
      const asc = st.ascent ?? 0.9; const desc = st.descent ?? -0.22;
      const fm = (fontCache[it.fontName] ||= fontOf(pg, it.fontName, tc.styles));
      const base = view[3] - f;
      out.push({ str: it.str, x: e - view[0], y: base - size * asc, w: it.width, h: size * (asc - desc), size: Math.hypot(a, b) || size, baseline: base, hasEOL: !!it.hasEOL, fontName: it.fontName, family: fm.family, bold: fm.bold, italic: fm.italic, realFont: fm.real });
    }
    return out;
  };

  // ---------- renderização (miniaturas, impressão, redação) ----------
  ctx.renderPage = async (i, scale, { objs = true, rotate = 'page', background = '#ffffff', forView = false, signal } = {}) => {
    const p = ctx.doc.pages[i];
    const { w: w0, h: h0 } = ctx.pageBase(i);
    const rot = rotate === 'page' ? (p.rotate || 0) : rotate;
    const sw = rot % 180 !== 0;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((sw ? h0 : w0) * scale));
    canvas.height = Math.max(1, Math.round((sw ? w0 : h0) * scale));
    const g = canvas.getContext('2d');
    g.fillStyle = background; g.fillRect(0, 0, canvas.width, canvas.height);
    if (p.src && S.pdfs[p.src]) {
      await ctx.ensureImported(i);
      const pg = await getPdfPage(p.src, p.index);
      const viewport = pg.getViewport({ scale, rotation: rot });
      ctx.prepareStorage(p.src, forView);
      const task = pg.render({ canvasContext: g, viewport, annotationMode: pdfjs.AnnotationMode.ENABLE_STORAGE, background });
      signal?.addEventListener('abort', () => task.cancel());
      await task.promise;
    }
    if (objs && p.objs.length) {
      const [a, b, c, d, e, f] = pageMatrix(rot, w0, h0, scale);
      g.setTransform(a, b, c, d, e, f);
      await paintObjs(g, p.objs);
    }
    return canvas;
  };

  // ---------- seleção ----------
  ctx.selection = () => ({ page: S.sel.page, ids: [...S.sel.ids], objs: S.sel.page >= 0 ? S.sel.ids.map((id) => ctx.getObj(S.sel.page, id)).filter(Boolean) : [] });
  ctx.select = (page, ids = []) => {
    ids = Array.isArray(ids) ? ids : [ids];
    const same = S.sel.page === page && S.sel.ids.length === ids.length && S.sel.ids.every((x, k) => x === ids[k]);
    if (same) return;
    S.sel = { page: ids.length ? page : -1, ids: [...ids] };
    emit('select', ctx.selection());
  };

  // ---------- objetos ----------
  ctx.getObj = (page, id) => ctx.doc.pages[page]?.objs.find((o) => o.id === id) || null;
  ctx.findObj = (id) => { for (let i = 0; i < ctx.doc.pages.length; i++) { const o = ctx.getObj(i, id); if (o) return { page: i, obj: o }; } return null; };
  ctx.addObj = (page, obj, { commit = true, label = 'Adicionar objeto', select = true } = {}) => {
    const p = ctx.doc.pages[page];
    if (!p) return null;
    obj.id ||= uid();
    stampObj(obj);
    p.objs.push(obj);
    emit('objs', { page });
    emit('change', { kind: 'obj', page, id: obj.id });
    if (select) ctx.select(page, [obj.id]);
    if (commit) ctx.commit(label);
    return obj;
  };
  // altera campos do objeto; com `label`, já confirma no histórico
  ctx.updateObj = (page, id, patch, label) => {
    const o = ctx.getObj(page, id);
    if (!o) return null;
    Object.assign(o, typeof patch === 'function' ? patch(o) || {} : patch);
    emit('objs', { page, id });
    emit('change', { kind: 'obj', page, id });
    if (label) ctx.commit(label);
    return o;
  };
  ctx.removeObj = (page, id, { commit = true, label = 'Excluir objeto' } = {}) => {
    const p = ctx.doc.pages[page];
    if (!p) return false;
    const k = p.objs.findIndex((o) => o.id === id);
    if (k < 0) return false;
    const [o] = p.objs.splice(k, 1);
    if (o.ref && !(p.removeAnnots || []).includes(o.ref)) (p.removeAnnots ||= []).push(o.ref);
    if (S.sel.page === page && S.sel.ids.includes(id)) ctx.select(page, S.sel.ids.filter((x) => x !== id));
    emit('objs', { page });
    emit('change', { kind: 'obj', page, id });
    if (commit) ctx.commit(label);
    return true;
  };
  // reordena (z-order): 'front' | 'back' | 'forward' | 'backward'
  ctx.reorderObj = (page, id, how) => {
    const arr = ctx.doc.pages[page]?.objs;
    const k = arr?.findIndex((o) => o.id === id);
    if (k == null || k < 0) return;
    const [o] = arr.splice(k, 1);
    const to = how === 'front' ? arr.length : how === 'back' ? 0 : how === 'forward' ? Math.min(arr.length, k + 1) : Math.max(0, k - 1);
    arr.splice(to, 0, o);
    emit('objs', { page });
    emit('change', { kind: 'obj', page, id });
  };
  ctx.objsAt = (page, x, y) => ctx.doc.pages[page]?.objs.filter((o) => { const b = bbox(o); const pad = ['line', 'arrow', 'ink'].includes(o.type) ? 4 + (o.width || 2) : 0; return x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad; }) || [];

  // ---------- páginas ----------
  ctx.setPages = (pages, { commit = true, label = 'Organizar páginas' } = {}) => {
    ctx.doc.pages = pages;
    S.cur = Math.max(0, Math.min(S.cur, pages.length - 1));
    if (S.sel.page >= pages.length) ctx.select(-1, []);
    emit('pages', {});
    emit('change', { kind: 'pages' });
    if (commit) ctx.commit(label);
  };
  // página nova do modelo: src+index de uma fonte (rotate herda a original) ou em branco (src null, extra.size)
  ctx.newPage = (src, index, extra = {}) => ({
    src: src || null,
    index: index ?? 0,
    ...(src ? {} : { size: extra.size || { ...A4 } }),
    rotate: extra.rotate ?? (src ? S.pdfs[src]?.sizes[index]?.rotate || 0 : 0),
    objs: [], removeAnnots: [], raster: null,
  });
  ctx.rotatePages = (indexes, delta = 90) => {
    for (const i of indexes) { const p = ctx.doc.pages[i]; if (p) p.rotate = (((p.rotate || 0) + delta) % 360 + 360) % 360; }
    emit('pages', {}); emit('change', { kind: 'pages' });
    ctx.commit('Girar páginas');
  };

  // ---------- campos de formulário ----------
  ctx.syncFields = async (srcId = 'main') => {
    const P = S.pdfs[srcId];
    if (!P || srcId !== 'main' || !P.widgetInfo.size) return false;
    const sm = P.pdf.annotationStorage.serializable?.map;
    const all = sm ? Object.fromEntries(sm) : {};
    let changed = false;
    const fields = ctx.doc.fields;
    const byName = new Map();
    for (const [id, inf] of P.widgetInfo) { if (!byName.has(inf.name)) byName.set(inf.name, []); byName.get(inf.name).push({ id, ...inf }); }
    for (const [name, arr] of byName) {
      let val;
      let touched = false;
      for (const f of arr) {
        const e = all[f.id];
        if (!e || !('value' in e)) continue;
        touched = true;
        if (f.type === 'radiobutton') { if (e.value) val = f.exportValue ?? true; } else val = e.value;
      }
      if (!touched) continue;
      if (val === undefined) val = false;
      if (JSON.stringify(fields[name]) !== JSON.stringify(val)) { fields[name] = val; changed = true; }
    }
    if (changed) emit('change', { kind: 'fields' });
    return changed;
  };
  // grava no armazenamento do pdf.js os valores de doc.fields (depois de desfazer/refazer)
  ctx.applyFields = async () => {
    const P = S.pdfs.main;
    if (!P) return;
    for (const [id, f] of P.widgetInfo) {
      if (!(f.name in ctx.doc.fields)) { P.pdf.annotationStorage.setValue(id, { value: f.initial ?? (f.type === 'checkbox' || f.type === 'radiobutton' ? false : '') }); continue; }
      const v = ctx.doc.fields[f.name];
      P.pdf.annotationStorage.setValue(id, { value: f.type === 'radiobutton' ? v === (f.exportValue ?? true) : v });
    }
  };

  // ---------- histórico ----------
  const snapshot = () => ({ pages: clone(ctx.doc.pages), fields: { ...ctx.doc.fields }, meta: { ...ctx.doc.meta }, decor: clone(ctx.doc.decor) });
  const restore = (st) => {
    ctx.doc.pages = clone(st.pages);
    ctx.doc.fields = { ...st.fields };
    ctx.doc.meta = { ...st.meta };
    ctx.doc.decor = clone(st.decor);
    S.cur = Math.max(0, Math.min(S.cur, ctx.doc.pages.length - 1));
    const sel = S.sel;
    if (sel.page >= 0 && (!ctx.doc.pages[sel.page] || !sel.ids.every((id) => ctx.getObj(sel.page, id)))) { S.sel = { page: -1, ids: [] }; emit('select', ctx.selection()); }
    emit('pages', { history: true });
    emit('change', { kind: 'history' });
    ctx.applyFields().then(() => emit('fields-restored', {}));
  };
  const setDirty = (v) => { if (S.dirty !== v) { S.dirty = v; try { window.api.setDirty(v); } catch { /* sem ponte */ } emit('dirty', v); } };
  ctx.setDirty = setDirty;
  ctx.rebase = () => { base = snapshot(); };
  ctx.commit = (label = 'Alteração') => {
    if (!base) base = snapshot();
    undoStack.push({ label, state: base });
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    base = snapshot();
    setDirty(true);
    emit('history', { label });
    emit('commit', { label });
  };
  ctx.undo = () => {
    if (!undoStack.length) return false;
    const e = undoStack.pop();
    redoStack.push({ label: e.label, state: base });
    base = e.state;
    restore(e.state);
    setDirty(true);
    emit('history', { undone: e.label });
    return true;
  };
  ctx.redo = () => {
    if (!redoStack.length) return false;
    const e = redoStack.pop();
    undoStack.push({ label: e.label, state: base });
    base = e.state;
    restore(e.state);
    setDirty(true);
    emit('history', { redone: e.label });
    return true;
  };
  ctx.discardChanges = () => { if (base) restore(base); };
  ctx.history = () => ({ undo: undoStack.map((e) => e.label), redo: redoStack.map((e) => e.label), canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });

  // ---------- abrir / novo / recarregar ----------
  async function resetSources() {
    S.gen++;
    for (const P of Object.values(S.pdfs)) { try { P.pdf.destroy(); } catch { /* ok */ } }
    S.pdfs = {};
    S.imported = new Set();
    S.srcN = 0;
  }

  async function loadInto(_d, { data, name, path, keepView = false, password }) {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const { pdf: P, password: pw } = await registerSource('main', bytes, password, { detached: true });
    await resetSources();
    S.pdfs.main = P;
    const d = Object.assign(ctx.doc, newDoc());
    d.sources = { main: bytes };
    d.passwords = pw ? { main: pw } : {};
    d.name = name || baseName(path) || 'Documento';
    d.path = path || null;
    d.pages = Array.from({ length: P.count }, (_, i) => ({ src: 'main', index: i, rotate: P.sizes[i].rotate, objs: [], removeAnnots: [], raster: null }));
    d.fields = {};
    d.decor = null;
    d.meta = {};
    try { const m = await P.pdf.getMetadata(); const inf = m?.info || {}; d.meta = { title: inf.Title || '', author: inf.Author || '', subject: inf.Subject || '', keywords: inf.Keywords || '' }; } catch { /* sem metadados */ }
    S.loaded = true;
    if (!keepView) S.cur = 0; else S.cur = Math.min(S.cur, d.pages.length - 1);
    S.sel = { page: -1, ids: [] };
    undoStack.length = 0; redoStack.length = 0;
    base = snapshot();
    setDirty(false);
    emit('open', { keepView });
    emit('change', { kind: 'open' });
    emit('history', {});
    emit('select', ctx.selection());
    if (d.pages.length <= 400) ctx.importAll(); else ctx.ensureImported(0);
  }
  ctx.open = (file, opts = {}) => loadInto(null, { ...file, ...opts });
  ctx.reload = (bytes, { path, name, keepView = true, password } = {}) => loadInto(null, { data: bytes, path: path ?? ctx.doc.path, name: name ?? ctx.doc.name, keepView, password: password ?? ctx.doc.passwords.main });

  // documento novo sem fonte (páginas em branco e/ou imagens)
  ctx.newDocument = async (pages) => {
    await resetSources();
    const d = Object.assign(ctx.doc, newDoc());
    d.pages = pages?.length ? pages : [ctx.newPage(null, 0, { size: { ...A4 } })];
    S.loaded = true; S.cur = 0; S.sel = { page: -1, ids: [] };
    undoStack.length = 0; redoStack.length = 0;
    base = snapshot();
    setDirty(pages?.length ? true : false);
    emit('open', { keepView: false });
    emit('change', { kind: 'open' });
    emit('history', {});
  };
  ctx.close = async () => {
    await resetSources();
    Object.assign(ctx.doc, newDoc());
    S.loaded = false; S.cur = 0; S.sel = { page: -1, ids: [] };
    undoStack.length = 0; redoStack.length = 0; base = null;
    setDirty(false);
    emit('close', {});
    emit('change', { kind: 'open' });
    emit('history', {});
  };

  // ---------- montagem e salvamento ----------
  // pontos de redação: rasteriza as páginas com objetos `redact` (200 dpi) e devolve uma CÓPIA das páginas
  // com `raster` preenchido; anotações/objetos sob as tarjas somem. O documento da tela não é alterado.
  ctx.rasterizeForRedaction = async (pages = ctx.doc.pages, dpi = 200) => {
    const out = clone(pages);
    const scale = dpi / 72;
    for (let i = 0; i < out.length; i++) {
      const pg = out[i];
      const reds = pg.objs.filter((o) => o.type === 'redact');
      if (!reds.length) continue;
      const live = ctx.doc.pages.indexOf(pages[i]);
      const idx = live >= 0 ? live : i;
      const tmp = { ...ctx.doc.pages[idx], objs: pg.objs.filter((o) => !['redact', 'note', 'comment', 'link'].includes(o.type)) };
      const keep = ctx.doc.pages[idx];
      // renderiza com os objetos "de conteúdo" da cópia (sem girar: o raster vale para a página sem rotação)
      const saved = keep.objs;
      keep.objs = tmp.objs;
      let canvas;
      try { canvas = await ctx.renderPage(idx, scale, { objs: true, rotate: 0 }); } finally { keep.objs = saved; }
      const g = canvas.getContext('2d');
      g.setTransform(scale, 0, 0, scale, 0, 0);
      await paintObjs(g, reds.map((r) => ({ ...r, type: 'redact', opacity: 1 })));
      pg.raster = canvas.toDataURL('image/png');
      // fica só o que não está sob uma tarja e é anotação "leve"
      const boxes = reds.map(bbox);
      pg.objs = pg.objs.filter((o) => ['note', 'comment', 'link'].includes(o.type) && !boxes.some((b) => overlaps(b, bbox(o))));
      if (pg.src && S.pdfs[pg.src]) {
        const list = await annotsOf(pg.src, pg.index);
        const view = S.pdfs[pg.src].sizes[pg.index].view;
        const ids = list.filter((a) => a.rect && boxes.some((b) => overlaps(b, { x: a.rect[0] - view[0], y: view[3] - a.rect[3], w: a.rect[2] - a.rect[0], h: a.rect[3] - a.rect[1] }))).map((a) => a.id);
        pg.removeAnnots = [...new Set([...(pg.removeAnnots || []), ...ids])];
      }
    }
    return out;
  };

  const withReplies = (pages) => {
    for (const p of pages) for (const o of p.objs) {
      if (o.replies?.length) { o.comment = [o.comment || o.text || '', ...o.replies.map((r) => `${r.author}: ${r.text}`)].filter(Boolean).join('\n'); }
      delete o.replies;
    }
    return pages;
  };

  ctx.buildDoc = async ({ raster = true } = {}) => {
    const d = ctx.doc;
    await ctx.syncFields();
    let pages = withReplies(clone(d.pages));
    if (raster && pages.some((p) => p.objs.some((o) => o.type === 'redact'))) pages = await ctx.rasterizeForRedaction(pages);
    return { name: d.name, path: d.path, sources: d.sources, passwords: d.passwords, pages, fields: { ...d.fields }, meta: { ...d.meta }, decor: clone(d.decor) };
  };
  ctx.isModified = () => S.dirty || ctx.doc.pages.some((p, i) => p.src !== 'main' || p.index !== i || p.objs.length || p.removeAnnots?.length || p.raster || (p.src && p.rotate !== (S.pdfs[p.src]?.sizes[p.index]?.rotate || 0))) || Object.keys(ctx.doc.fields).length > 0 || ctx.doc.pages.length !== ctx.sourceCount('main');
  ctx.build = async (options = {}) => {
    if (!ctx.isModified() && ctx.doc.sources.main && !options.encrypt && !options.flatten && !options.flattenForms) return ctx.doc.sources.main.slice();
    const doc = await ctx.buildDoc();
    const v = await ctx.call('pdf:build', { doc, options });
    return v instanceof Uint8Array ? v : new Uint8Array(v);
  };
  // salva; depois recarrega os bytes gravados como a fonte 'main' (documento limpo, posição mantida)
  ctx.save = async ({ saveAs = false, options = {} } = {}) => {
    const d = ctx.doc;
    if (!S.loaded) return null;
    const doc = await ctx.buildDoc();
    const r = await ctx.call('pdf:save', { doc, options, saveAs: saveAs || !d.path, suggested: `${d.name || 'Documento'}.pdf` });
    if (!r) return null;
    let bytes = null;
    try { const o = await ctx.call('pdf:open-path', { path: r.path }); bytes = o.data; } catch (e) { console.warn('não foi possível recarregar o arquivo salvo', e); }
    if (bytes) {
      if (options.encrypt?.userPassword) ctx.doc.passwords.main = options.encrypt.userPassword;
      const pw = options.encrypt?.userPassword || d.passwords.main;
      await ctx.reload(bytes, { path: r.path, name: r.name ? baseName(r.name) : baseName(r.path), keepView: true, password: pw });
    } else { d.path = r.path; d.name = baseName(r.path); setDirty(false); }
    ctx.call('pdf:recent', { add: r.path }).catch(() => {});
    emit('saved', r);
    return r;
  };

  return ctx;
}
