// Estado e operações do Quadro branco (sem interface): documento, seleção, histórico, edição de itens e quadros.
import * as M from './model.js';
import { textBoxHeight } from './render.js';

export function createCore() {
  const B = {
    doc: M.newDoc(), path: null, dirty: false, fi: 0, views: {}, sel: new Set(), tool: 'select', handlers: {},
    pen: {
      pen: { color: 'auto', sw: 4, alpha: 1 }, marker: { color: '#e53935', sw: 14, alpha: 1 }, hl: { color: '#fdd835', sw: 24 },
      gouache: { color: '#1e88e5', sw: 22, alpha: 1 }, oil: { color: '#d81b60', sw: 30, alpha: 1 }, pencil: { color: '#1f1f1f', sw: 2, alpha: 1 },
    },
    recent: [],
    shape: { kind: 'rect', color: 'auto', fill: 'none', sw: 3 },
    noteColor: M.NOTE_COLORS[0], text: { color: 'auto', fs: 28 }, conn: { color: 'auto', sw: 3, arrow: true },
    eraser: { mode: 'stroke', r: 16 },
    hist: M.createHistory(), clip: null, live: [], W: 1000, H: 640,
  };
  try { const r = JSON.parse(localStorage.getItem('board-recent-colors') || '[]'); if (Array.isArray(r)) B.recent = r.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8); } catch { /* sem armazenamento */ }
  // cores usadas recentemente (aparecem ao lado da paleta dos pincéis)
  B.rememberColor = (c) => {
    if (!/^#[0-9a-f]{6}$/i.test(c || '')) return;
    B.recent = [c.toLowerCase(), ...B.recent.filter((x) => x !== c.toLowerCase())].slice(0, 8);
    try { localStorage.setItem('board-recent-colors', JSON.stringify(B.recent)); } catch { /* sem armazenamento */ }
  };
  B.on = (ev, fn) => { (B.handlers[ev] ||= []).push(fn); };
  B.emit = (ev, ...a) => { for (const fn of B.handlers[ev] || []) fn(...a); };
  B.frame = () => B.doc.frames[B.fi];
  B.items = () => B.frame().items;
  B.byId = (id) => B.items().find((i) => i.id === id);

  // ---------- histórico ----------
  B.snap = () => JSON.stringify({ f: B.doc.frames, i: B.fi });
  B.resetHistory = () => { B.hist.reset(B.snap()); B.emit('history'); };
  B.setDirty = (v) => { if (B.dirty !== v) { B.dirty = v; try { window.api.setDirty(v); } catch { /* fora do Electron */ } B.emit('dirty'); } };
  B.commit = (label) => {
    if (B.hist.push(B.snap())) { B.setDirty(true); B.emit('history'); }
    B.emit('change', label);
  };
  B.restore = (snap) => {
    if (!snap) return;
    const o = JSON.parse(snap);
    B.doc.frames = o.f;
    B.fi = Math.max(0, Math.min(o.i, o.f.length - 1));
    const ids = new Set(B.items().map((i) => i.id));
    B.sel = new Set([...B.sel].filter((id) => ids.has(id)));
    B.setDirty(true);
    B.emit('history'); B.emit('frame'); B.emit('sel'); B.emit('change');
  };
  B.undo = () => { B.cancelEdit?.(); B.restore(B.hist.undo()); };
  B.redo = () => { B.cancelEdit?.(); B.restore(B.hist.redo()); };

  // ---------- seleção ----------
  B.select = (ids, { add = false } = {}) => {
    let set = new Set(ids);
    set = M.withGroups(B.frame(), set);
    if (add) for (const id of B.sel) set.add(id);
    B.sel = set;
    B.emit('sel');
  };
  B.toggle = (id) => {
    const g = M.withGroups(B.frame(), new Set([id]));
    const on = B.sel.has(id);
    const s = new Set(B.sel);
    for (const x of g) (on ? s.delete(x) : s.add(x));
    B.sel = s;
    B.emit('sel');
  };
  B.clearSel = () => { if (B.sel.size) { B.sel = new Set(); B.emit('sel'); } };
  B.selItems = () => B.items().filter((i) => B.sel.has(i.id));
  B.selectAll = () => { B.sel = new Set(B.items().filter((i) => !i.lock).map((i) => i.id)); B.emit('sel'); };

  // ---------- imagens ----------
  const fnv = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  B.addAsset = (url) => { const id = `${fnv(url)}${url.length.toString(36)}`; B.doc.assets[id] = url; return id; };
  B.pruneAssets = () => {
    const used = new Set();
    for (const f of B.doc.frames) for (const i of f.items) if (i.t === 'image') used.add(i.asset);
    for (const id of Object.keys(B.doc.assets)) if (!used.has(id)) delete B.doc.assets[id];
  };

  // ---------- itens ----------
  B.addItems = (items, { select = true, label = 'Adicionar' } = {}) => {
    B.frame().items.push(...items);
    if (select) { B.sel = new Set(items.map((i) => i.id)); B.emit('sel'); }
    B.commit(label);
  };
  B.deleteSel = () => {
    const ids = [...B.sel].filter((id) => B.byId(id));
    if (!ids.length) return;
    M.removeItems(B.frame(), ids);
    B.sel = new Set(); B.emit('sel');
    B.commit('Excluir');
  };
  const cloneSet = (items, dx, dy) => {
    const map = new Map();
    const gmap = new Map();
    const out = items.map((it) => {
      const c = M.clone(it);
      map.set(it.id, c.id = M.uid());
      if (c.g) { if (!gmap.has(c.g)) gmap.set(c.g, M.uid()); c.g = gmap.get(c.g); }
      if (c.t !== 'conn') { c.x += dx; c.y += dy; }
      return c;
    });
    const fr = B.frame();
    for (const c of out) {
      if (c.t !== 'conn') continue;
      const orig = items.find((i) => map.get(i.id) === c.id);
      const ends = M.connEnds(fr, orig);
      ['a', 'b'].forEach((k, n) => {
        const e = orig[k];
        if (e.id && map.has(e.id)) c[k] = { ...e, id: map.get(e.id) };
        else c[k] = { x: ends[n].p[0] + dx, y: ends[n].p[1] + dy };
      });
    }
    return out;
  };
  B.cloneItems = cloneSet;
  B.dupSel = (dx = 28, dy = 28) => {
    const items = B.selItems();
    if (!items.length) return [];
    const out = cloneSet(items, dx, dy);
    B.frame().items.push(...out);
    B.sel = new Set(out.map((i) => i.id)); B.emit('sel');
    B.commit('Duplicar');
    return out;
  };
  B.copySel = () => {
    const items = B.selItems();
    if (!items.length) return false;
    const assets = {};
    for (const i of items) if (i.t === 'image') assets[i.asset] = B.doc.assets[i.asset];
    // a cópia congela conectores soltos de itens que não vão junto
    B.clip = { items: M.clone(items), assets, n: (B.clip?.n || 0) + 1, frame: M.clone({ items: B.frame().items }) };
    return true;
  };
  B.pasteClip = () => {
    if (!B.clip) return false;
    Object.assign(B.doc.assets, B.clip.assets);
    const fake = { items: B.clip.frame.items };
    const keep = B.frame;
    // clona usando o quadro de origem para resolver as pontas dos conectores
    B.frame = () => fake;
    let out;
    try { out = cloneSet(B.clip.items, 0, 0); } finally { B.frame = keep; }
    // posiciona perto do centro da vista, deslocando a cada colagem sucessiva
    const b = M.unionBounds(out, { items: out });
    const v = B.view();
    const cx = v.x + B.W / v.z / 2, cy = v.y + B.H / v.z / 2;
    B.clip.k = ((B.clip.k || 0) + 1) % 6;
    const dx = cx - (b.x0 + b.x1) / 2 + B.clip.k * 22, dy = cy - (b.y0 + b.y1) / 2 + B.clip.k * 22;
    for (const c of out) { if (c.t === 'conn') { for (const k of ['a', 'b']) if (c[k].x != null) { c[k].x += dx; c[k].y += dy; } } else { c.x += dx; c.y += dy; } }
    B.addItems(out, { label: 'Colar' });
    return true;
  };
  B.group = () => {
    const items = B.selItems().filter((i) => i.t !== 'conn');
    if (items.length < 2) return;
    const g = M.uid();
    items.forEach((i) => { i.g = g; });
    B.commit('Agrupar'); B.emit('sel');
  };
  B.ungroup = () => {
    const items = B.selItems();
    if (!items.some((i) => i.g)) return;
    items.forEach((i) => { delete i.g; });
    B.commit('Desagrupar'); B.emit('sel');
  };
  B.setLock = (v, ids) => {
    const set = ids ? new Set(ids) : B.sel;
    const items = B.items().filter((i) => set.has(i.id));
    if (!items.length) return;
    items.forEach((i) => { if (v) i.lock = true; else delete i.lock; });
    if (v) B.sel = new Set();
    B.commit(v ? 'Travar' : 'Destravar'); B.emit('sel');
  };
  B.unlockAll = () => { const ids = B.items().filter((i) => i.lock && !i.paint).map((i) => i.id); if (ids.length) { B.setLock(false, ids); B.sel = new Set(ids); B.emit('sel'); } };
  B.order = (how) => {
    const items = B.items();
    const sel = items.filter((i) => B.sel.has(i.id));
    if (!sel.length) return;
    const rest = items.filter((i) => !B.sel.has(i.id));
    let out;
    if (how === 'front') out = [...rest, ...sel];
    else if (how === 'back') out = [...sel, ...rest];
    else {
      out = items.slice();
      const dir = how === 'forward' ? 1 : -1;
      const idx = sel.map((i) => out.indexOf(i));
      (dir > 0 ? idx.reverse() : idx).forEach((k) => {
        const j = k + dir;
        if (j < 0 || j >= out.length || B.sel.has(out[j].id)) return;
        [out[k], out[j]] = [out[j], out[k]];
      });
    }
    B.frame().items = out;
    B.commit('Ordem');
  };
  B.moveSel = (dx, dy) => {
    for (const i of B.selItems()) if (i.t !== 'conn' && !i.lock) { i.x += dx; i.y += dy; }
    B.commit('Mover'); B.emit('sel');
  };
  // altera uma propriedade dos itens selecionados (cor, preenchimento, espessura, fonte...)
  B.setProp = (key, val, { ids, label = 'Propriedade' } = {}) => {
    const set = ids ? new Set(ids) : B.sel;
    let n = 0;
    for (const i of B.items()) {
      if (!set.has(i.id)) continue;
      if (key === 'fill' && i.t !== 'shape') continue;
      if (key === 'sw' && !['stroke', 'shape', 'conn'].includes(i.t)) continue;
      if (key === 'fs' && !['note', 'text'].includes(i.t)) continue;
      if ((key === 'bold' || key === 'align') && i.t !== 'text') continue;
      if (key === 'arrow' && i.t !== 'conn') continue;
      i[key] = val; n++;
      if (i.t === 'text') i.h = textBoxHeight(i);
    }
    if (n) { B.commit(label); B.emit('sel'); }
    return n;
  };
  B.flip = (axis) => {
    for (const i of B.selItems()) {
      if (i.t === 'stroke') i.pts = i.pts.map(([u, v, p]) => (axis === 'h' ? [1 - u, v, p] : [u, 1 - v, p]));
      else if (i.t === 'shape' && (i.shape === 'line' || i.shape === 'arrow')) { if (axis === 'h') i.fx = !i.fx; else i.fy = !i.fy; }
      else if (i.t === 'shape' && i.shape === 'tri' && axis === 'v') i.r = (i.r || 0) + Math.PI;
    }
    B.commit('Espelhar'); B.emit('sel');
  };

  // ---------- quadros ----------
  B.gotoFrame = (i) => {
    i = Math.max(0, Math.min(B.doc.frames.length - 1, i));
    if (i === B.fi) return;
    B.cancelEdit?.();
    B.fi = i; B.sel = new Set();
    B.emit('frame'); B.emit('sel');
  };
  B.addFrame = (at, { bg, items } = {}) => {
    const cur = B.frame();
    const f = M.newFrame(bg || cur.bg, cur.fmt, cur.mold);
    if (items) f.items = items;
    const idx = at == null ? B.fi + 1 : at;
    B.doc.frames.splice(idx, 0, f);
    B.fi = idx; B.sel = new Set();
    B.commit('Novo quadro'); B.emit('frame'); B.emit('sel');
    return f;
  };
  B.dupFrame = (i = B.fi) => {
    const src = B.doc.frames[i];
    const f = M.clone(src);
    f.id = M.uid();
    const gmap = new Map(), imap = new Map();
    f.items.forEach((it) => { imap.set(it.id, it.id = M.uid()); if (it.g) { if (!gmap.has(it.g)) gmap.set(it.g, M.uid()); it.g = gmap.get(it.g); } });
    f.items.forEach((it) => { if (it.t === 'conn') for (const k of ['a', 'b']) if (it[k].id) it[k].id = imap.get(it[k].id) || it[k].id; });
    B.doc.frames.splice(i + 1, 0, f);
    B.fi = i + 1; B.sel = new Set();
    B.commit('Duplicar quadro'); B.emit('frame'); B.emit('sel');
  };
  B.deleteFrame = (i = B.fi) => {
    B.cancelEdit?.();
    if (B.doc.frames.length === 1) { B.doc.frames[0] = M.newFrame(B.doc.frames[0].bg, B.doc.frames[0].fmt, B.doc.frames[0].mold); B.fi = 0; }
    else { B.doc.frames.splice(i, 1); B.fi = Math.min(B.fi > i ? B.fi - 1 : B.fi, B.doc.frames.length - 1); }
    B.sel = new Set();
    B.pruneAssets();
    B.commit('Excluir quadro'); B.emit('frame'); B.emit('sel');
  };
  B.moveFrame = (from, to) => {
    const n = B.doc.frames.length;
    to = Math.max(0, Math.min(n - 1, to));
    if (from === to || from < 0 || from >= n) return;
    const cur = B.frame();
    const [f] = B.doc.frames.splice(from, 1);
    B.doc.frames.splice(to, 0, f);
    B.fi = B.doc.frames.indexOf(cur);
    B.commit('Reordenar quadros'); B.emit('frame');
  };
  B.setBg = (bg, all) => {
    if (all) B.doc.frames.forEach((f) => { f.bg = bg; }); else B.frame().bg = bg;
    B.commit('Fundo'); B.emit('frame');
  };

  // ---------- formato da tela e molduras ----------
  // id: 'free' (infinita) ou um formato de M.FORMATS; w/h só para 'custom'
  B.setFormat = (id, { w, h, all = false } = {}) => {
    const def = M.FORMATS.find((x) => x.id === id);
    if (!def) return false;
    let fmt = null;
    if (id !== 'free') {
      const W = Math.round(Math.max(64, Math.min(6000, id === 'custom' ? w : def.w))), H = Math.round(Math.max(64, Math.min(6000, id === 'custom' ? h : def.h)));
      if (!Number.isFinite(W) || !Number.isFinite(H)) return false;
      fmt = { id, w: W, h: H };
    }
    for (const f of all ? B.doc.frames : [B.frame()]) { if (fmt) f.fmt = { ...fmt }; else { delete f.fmt; delete f.mold; } }
    B.commit('Formato da tela');
    B.emit('frame');
    B.fit();
    return true;
  };
  // moldura da área de arte do quadro (precisa de um formato definido)
  B.setMold = (kind, all = false) => {
    const fr = all ? B.doc.frames : [B.frame()];
    if (!fr.some((f) => f.fmt)) return false;
    for (const f of fr) { if (!f.fmt) continue; if (kind && kind !== 'none') f.mold = kind; else delete f.mold; }
    B.commit('Moldura da tela'); B.emit('frame');
    return true;
  };
  // moldura dos itens selecionados (imagens, formas, notas, textos)
  B.setItemMold = (kind) => {
    let n = 0;
    for (const i of B.selItems()) { if (i.t === 'stroke' || i.t === 'conn') continue; if (kind && kind !== 'none') i.mold = kind; else delete i.mold; n++; }
    if (n) { B.commit('Moldura'); B.emit('sel'); }
    return n;
  };

  // ---------- novo documento ----------
  B.load = (doc, path, name) => {
    B.cancelEdit?.();
    B.doc = doc;
    if (name) B.doc.name = name;
    B.path = path || null;
    B.fi = 0; B.sel = new Set(); B.views = {}; B.live = [];
    B.resetHistory();
    B.setDirty(false);
    B.emit('frame'); B.emit('sel'); B.emit('load');
  };
  return B;
}
