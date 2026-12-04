// Núcleo da Biblioteca (sem Electron): itens, coleções, projetos, buscas salvas, arquivos, importação/exportação,
// resolvedores e citações. Todos os métodos recebem UM objeto de argumentos (mapeia 1:1 para IPC) e emitem 'change'.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { Store, atomicWrite } = require('./store');
const model = require('./model');
const bibtex = require('./bibtex');
const formats = require('./formats');
const resolvers = require('./resolvers');
const cite = require('./cite');
const pdfmeta = require('./pdfmeta');
const ids = require('../src/library-core/identifiers');
const { makeCiteKey, validCiteKey } = require('../src/library-core/citekey');

const DEFAULT_SETTINGS = { defaultStyle: 'abnt', defaultLocale: 'pt-BR', backups: 10, renameFiles: true, autoEnrich: true, watchFolders: [], goals: { weeklyMinutes: 0, yearlyItems: 0 } };
const DOC_KINDS = { docx: 'docx', doc: 'docx', tex: 'tex', pptx: 'pptx', ppsx: 'pptx', xlsx: 'xlsx', xlsm: 'xlsx', csv: 'xlsx', quadro: 'quadro', pdf: 'pdf' };
const REF_EXT = /\.(bib|bibtex|ris|json|enw|xml)$/i;

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const arg = (a, key = 'id') => (a && typeof a === 'object' && !Array.isArray(a) ? a : { [key]: a });

function fileBaseName(item) {
  const au = item.author || item.editor || [];
  const fam = (n) => (n && (n.family || n.literal)) || '';
  let a = fam(au[0]) || 'Anônimo';
  if (au.length === 2) a += ' & ' + fam(au[1]); else if (au.length > 2) a += ' et al.';
  const y = ids.yearOf(item.issued) || 's.d.';
  let t = String(item.title || 'Sem título').replace(/<[^>]+>/g, '');
  if (t.length > 80) t = t.slice(0, 80).replace(/\s+\S*$/, '');
  return `${a} ${y} - ${t}`.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/[. ]+$/, '').slice(0, 150).trim() || 'Arquivo';
}

class Library extends EventEmitter {
  // opts: { dir, settingsFile (JSON local com { dir }), backupGapMs, offline }
  constructor(opts = {}) {
    super();
    this.opts = opts;
    this.local = this._readLocal();
    this.dir = opts.dir || this.local.dir || opts.defaultDir || path.join(os.homedir(), 'Documents', 'Biblioteca do Editor');
    this._open();
  }
  _readLocal() { try { return JSON.parse(fs.readFileSync(this.opts.settingsFile, 'utf8')); } catch { return {}; } }
  _writeLocal() { if (this.opts.settingsFile) { try { fs.mkdirSync(path.dirname(this.opts.settingsFile), { recursive: true }); atomicWrite(this.opts.settingsFile, JSON.stringify(this.local)); } catch { /* ignora */ } } }
  _open() {
    this._stopWatching();
    this.store = new Store(this.dir, { backups: (this.local.backups != null ? this.local.backups : DEFAULT_SETTINGS.backups), backupGapMs: this.opts.backupGapMs });
    this._idx = null;
    this._startWatching();
  }
  get data() { return this.store.data; }
  _sync() { if (this.store.refreshIfChanged()) { this._idx = null; this.emit('change', { kind: 'all', external: true, at: Date.now() }); } }
  _index() {
    if (!this._idx || this._idxLen !== this.data.items.length) {
      this._idx = { byId: new Map(), byKey: new Map() };
      for (const it of this.data.items) { this._idx.byId.set(it.id, it); if (it.citeKey) this._idx.byKey.set(it.citeKey, it); }
      this._idxLen = this.data.items.length;
    }
    return this._idx;
  }
  _item(idOrKey) { const x = this._index(); return x.byId.get(idOrKey) || x.byKey.get(idOrKey) || null; }
  _need(idOrKey) { const it = this._item(idOrKey); if (!it) throw new Error('Item não encontrado: ' + idOrKey); return it; }
  _commit(kind, idList, extra) { this._idx = null; this.store.save(); this.emit('change', { kind, ids: idList || [], at: Date.now(), ...extra }); }
  get filesDir() { return this.store.filesDir; }

  // ---------- configurações ----------
  settings() {
    this._sync();
    return { ...DEFAULT_SETTINGS, ...(this.data.meta.settings || {}), dir: this.dir, filesDir: this.filesDir, recovered: this.store.recovered || null, defaultDir: this.opts.defaultDir || null };
  }
  setSettings(a = {}) {
    const { dir, move, ...rest } = a;
    const cur = this.data.meta.settings || {};
    const next = { ...cur };
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (rest[k] !== undefined) next[k] = rest[k];
    if (next.backups != null) { next.backups = Math.max(0, Math.min(100, Number(next.backups) || 0)); this.store.maxBackups = next.backups; }
    this.data.meta.settings = next;
    this._commit('settings', []);
    if (dir && path.resolve(dir) !== path.resolve(this.dir)) {
      const target = path.resolve(dir);
      if (move && !fs.existsSync(path.join(target, 'library.json'))) { fs.mkdirSync(target, { recursive: true }); fs.cpSync(this.dir, target, { recursive: true }); }
      this.dir = target;
      this.local.dir = target;
      this._writeLocal();
      this._open();
      this.emit('change', { kind: 'all', at: Date.now(), reopened: true });
    }
    return this.settings();
  }

  // ---------- itens ----------
  _descendants(colId) {
    const out = new Set([colId]);
    let grew = true;
    while (grew) { grew = false; for (const c of this.data.collections) if (c.parentId && out.has(c.parentId) && !out.has(c.id)) { out.add(c.id); grew = true; } }
    return out;
  }
  list(q = {}) {
    this._sync();
    let query = q;
    if (q.project) {
      const p = this.data.projects.find((x) => x.id === q.project);
      const cols = new Set((p ? p.collections : []).flatMap((c) => [...this._descendants(c)]));
      const allowed = new Set(this.data.items.filter((it) => it.projects.includes(q.project) || it.collections.some((c) => cols.has(c))).map((it) => it.id));
      query = { ...q, project: undefined, ids: q.ids ? q.ids.filter((i) => allowed.has(i)) : [...allowed] };
    }
    return model.runQuery(this.data.items, query, { descendants: (c) => this._descendants(c) });
  }
  get(a) { this._sync(); const { id, citeKey } = arg(a); return this._item(id || citeKey) || null; }
  getMany({ ids: list = [] } = {}) { this._sync(); return list.map((i) => this._item(i)).filter(Boolean); }
  byCiteKeys({ keys = [] } = {}) {
    this._sync();
    const found = [], missing = [];
    for (const k of keys) { const it = this._index().byKey.get(k); if (it && !it.deletedAt) found.push(it); else missing.push(k); }
    return { items: found, missing };
  }
  _citeKeyTaken(k, exceptId) { const it = this._index().byKey.get(k); return !!(it && it.id !== exceptId); }

  // a: { item, collections, tags, projects, onDuplicate: 'return' (padrão) | 'merge' | 'keep' | 'skip', files: [paths] }
  add(a = {}) {
    this._sync();
    const raw = { ...(a.item || {}) };
    if (a.collections) raw.collections = [...asArray(raw.collections), ...a.collections];
    if (a.tags) raw.tags = [...asArray(raw.tags), ...a.tags];
    if (a.projects) raw.projects = [...asArray(raw.projects), ...a.projects];
    const item = model.normalizeItem(raw);
    if (!item.title) item.title = 'Sem título';
    const dup = model.findDuplicate(this.data.items, item);
    const mode = a.onDuplicate || 'return';
    if (dup && mode !== 'keep') {
      if (mode === 'merge') { model.mergeInto(dup, item); this._commit('items', [dup.id]); return { item: dup, created: false, duplicate: dup, merged: true }; }
      return { item: dup, created: false, duplicate: dup };
    }
    item.id = model.newId('it');
    if (!item.citeKey || !validCiteKey(item.citeKey) || this._citeKeyTaken(item.citeKey)) item.citeKey = makeCiteKey(item, (k) => this._citeKeyTaken(k));
    this.data.items.push(item);
    this._commit('items', [item.id]);
    return { item, created: true, duplicate: null };
  }
  addMany(a = {}) {
    const out = [];
    for (const it of a.items || []) out.push(this.add({ ...a, items: undefined, item: it }));
    return out;
  }
  // a: { id, patch }  (patch parcial; listas e anotações são substituídas, ext é mesclado)
  update(a = {}) {
    this._sync();
    const old = this._need(a.id);
    const patch = { ...(a.patch || {}) };
    delete patch.id; delete patch.addedAt;
    if (patch.readStatus === 'lido' && old.readStatus !== 'lido' && !patch.finishedAt) patch.finishedAt = Date.now();
    const merged = model.normalizeItem({ ...old, ...patch, ext: { ...(old.ext || {}), ...(patch.ext || {}) }, id: old.id, addedAt: old.addedAt, modifiedAt: Date.now() });
    merged.id = old.id;
    if (!merged.citeKey || !validCiteKey(merged.citeKey)) merged.citeKey = old.citeKey;
    if (merged.citeKey !== old.citeKey && this._citeKeyTaken(merged.citeKey, old.id)) throw new Error('A citeKey "' + merged.citeKey + '" já está em uso.');
    if (!merged.title) merged.title = old.title;
    Object.keys(old).forEach((k) => delete old[k]);
    Object.assign(old, merged);
    this._commit('items', [old.id]);
    return old;
  }
  updateMany(a = {}) { return (a.ids || []).map((id) => this.update({ id, patch: a.patch })); }
  remove(a = {}) {
    this._sync();
    const list = asArray(a.ids || a.id);
    const now = Date.now();
    for (const id of list) {
      const it = this._item(id);
      if (!it) continue;
      if (a.permanent) this._purge(it); else it.deletedAt = now;
    }
    if (a.permanent) this.data.items = this.data.items.filter((it) => !list.includes(it.id));
    this._commit('items', list);
    return { removed: list.length };
  }
  restore(a = {}) {
    this._sync();
    const list = asArray(a.ids || a.id);
    for (const id of list) { const it = this._item(id); if (it) { delete it.deletedAt; it.modifiedAt = Date.now(); } }
    this._commit('items', list);
    return { restored: list.length };
  }
  emptyTrash() {
    this._sync();
    const gone = this.data.items.filter((it) => it.deletedAt);
    for (const it of gone) this._purge(it);
    this.data.items = this.data.items.filter((it) => !it.deletedAt);
    this._commit('items', gone.map((i) => i.id));
    return { removed: gone.length };
  }
  _purge(it) {
    for (const f of it.files) this._deleteInternalFile(f, it.id);
  }
  _deleteInternalFile(f, exceptItemId) {
    if (f.external) return;
    const used = this.data.items.some((o) => o.id !== exceptItemId && o.files.some((x) => !x.external && x.path === f.path));
    if (used) return;
    try { fs.unlinkSync(path.join(this.filesDir, f.path)); } catch { /* já removido */ }
  }

  tags() {
    this._sync();
    const m = new Map();
    for (const it of this.data.items) if (!it.deletedAt) for (const t of it.tags) m.set(t, (m.get(t) || 0) + 1);
    return [...m].map(([tag, count]) => ({ tag, count })).sort((a, b) => a.tag.localeCompare(b.tag, 'pt'));
  }
  addTags(a = {}) { return this._bulkTags(a, (cur, tags) => [...new Set([...cur, ...tags])]); }
  removeTags(a = {}) { return this._bulkTags(a, (cur, tags) => cur.filter((t) => !tags.includes(t))); }
  _bulkTags(a, fn) {
    this._sync();
    const tags = asArray(a.tags).map((t) => String(t).trim()).filter(Boolean);
    for (const id of asArray(a.ids)) { const it = this._item(id); if (it) { it.tags = fn(it.tags, tags); it.modifiedAt = Date.now(); } }
    this._commit('items', asArray(a.ids));
    return true;
  }
  renameTag({ from, to } = {}) {
    this._sync();
    const ch = [];
    for (const it of this.data.items) if (it.tags.includes(from)) { it.tags = [...new Set(it.tags.map((t) => (t === from ? to : t)))]; it.modifiedAt = Date.now(); ch.push(it.id); }
    this._commit('items', ch);
    return { changed: ch.length };
  }
  findDuplicates() { this._sync(); return model.findDuplicateGroups(this.data.items); }
  // a: { ids: [keep, ...others] } — o primeiro é mantido; os demais vão para a lixeira depois de mesclados
  mergeDuplicates(a = {}) {
    this._sync();
    const [keepId, ...rest] = a.ids || [];
    const keep = this._need(keepId);
    for (const id of rest) { const o = this._need(id); model.mergeInto(keep, o); o.deletedAt = Date.now(); o.files = []; }
    this._commit('items', a.ids);
    return keep;
  }

  // ---------- anotações / progresso ----------
  addAnnotation(a = {}) {
    const it = this._need(a.id);
    const an = model.cleanAnnotation(a.annotation, Date.now());
    it.annotations.push(an);
    it.modifiedAt = Date.now();
    this._commit('items', [it.id], { annotation: an.id });
    return an;
  }
  updateAnnotation(a = {}) {
    const it = this._need(a.id);
    const an = it.annotations.find((x) => x.id === a.annotationId);
    if (!an) throw new Error('Anotação não encontrada.');
    Object.assign(an, a.patch || {}, { id: an.id, modifiedAt: Date.now() });
    it.modifiedAt = Date.now();
    this._commit('items', [it.id], { annotation: an.id });
    return an;
  }
  removeAnnotation(a = {}) {
    const it = this._need(a.id);
    it.annotations = it.annotations.filter((x) => x.id !== a.annotationId);
    it.modifiedAt = Date.now();
    this._commit('items', [it.id]);
    return true;
  }
  // todas as anotações (para a visão global); q filtra itens como em list()
  listAnnotations(q = {}) {
    const out = [];
    for (const it of this.list({ ...q, limit: 0 }).items) for (const an of it.annotations) out.push({ itemId: it.id, citeKey: it.citeKey, title: it.title, annotation: an });
    return out.sort((a, b) => b.annotation.createdAt - a.annotation.createdAt);
  }
  // a: { id, page, pages, addMinutes, fileId }
  setProgress(a = {}) {
    const it = this._need(a.id);
    const p = it.readingProgress;
    if (a.page != null) p.page = Number(a.page) || 0;
    if (a.pages != null) p.pages = Number(a.pages) || 0;
    if (a.addMinutes) p.minutes = Math.round((p.minutes + Number(a.addMinutes)) * 100) / 100;
    p.lastOpened = Date.now();
    if (a.addMinutes || a.page != null) {
      const log = (this.data.meta.readingLog = this.data.meta.readingLog || {});
      const d = new Date(); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      log[day] = Math.round(((log[day] || 0) + (Number(a.addMinutes) || 0)) * 100) / 100;
      const keys = Object.keys(log).sort(); for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete log[k];
    }
    if (p.pages && p.page >= p.pages && it.readStatus !== 'lido') { it.readStatus = 'lido'; it.finishedAt = Date.now(); }
    else if (p.page > 1 && it.readStatus === 'não lido') it.readStatus = 'lendo';
    this._commit('items', [it.id], { progress: true });
    return p;
  }

  // ---------- coleções ----------
  collections() {
    this._sync();
    const counts = new Map();
    for (const it of this.data.items) if (!it.deletedAt) for (const c of it.collections) counts.set(c, (counts.get(c) || 0) + 1);
    return this.data.collections.map((c) => ({ ...c, count: counts.get(c.id) || 0 })).sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name, 'pt'));
  }
  collectionTree() {
    const flat = this.collections();
    const byParent = new Map();
    for (const c of flat) { const k = c.parentId || ''; if (!byParent.has(k)) byParent.set(k, []); byParent.get(k).push(c); }
    const build = (pid) => (byParent.get(pid) || []).map((c) => ({ ...c, children: build(c.id) }));
    return build('');
  }
  createCollection(a = {}) {
    this._sync();
    const name = String(a.name || '').trim();
    if (!name) throw new Error('Informe o nome da coleção.');
    if (a.parentId && !this.data.collections.some((c) => c.id === a.parentId)) throw new Error('Coleção pai não encontrada.');
    const siblings = this.data.collections.filter((c) => (c.parentId || null) === (a.parentId || null));
    const col = { id: model.newId('co'), name, parentId: a.parentId || null, color: a.color || '', icon: a.icon || '', order: siblings.length, createdAt: Date.now() };
    this.data.collections.push(col);
    this._commit('collections', [col.id]);
    return col;
  }
  updateCollection(a = {}) {
    const col = this.data.collections.find((c) => c.id === a.id);
    if (!col) throw new Error('Coleção não encontrada.');
    for (const k of ['name', 'color', 'icon']) if (a[k] !== undefined) col[k] = String(a[k]);
    this._commit('collections', [col.id]);
    return col;
  }
  // a: { id, parentId (null = raiz), index }
  moveCollection(a = {}) {
    this._sync();
    const col = this.data.collections.find((c) => c.id === a.id);
    if (!col) throw new Error('Coleção não encontrada.');
    const parentId = a.parentId || null;
    if (parentId && this._descendants(col.id).has(parentId)) throw new Error('Não é possível mover uma coleção para dentro dela mesma.');
    if (parentId && !this.data.collections.some((c) => c.id === parentId)) throw new Error('Coleção de destino não encontrada.');
    col.parentId = parentId;
    const sibs = this.data.collections.filter((c) => (c.parentId || null) === parentId && c.id !== col.id).sort((x, y) => (x.order || 0) - (y.order || 0));
    const at = a.index == null ? sibs.length : Math.max(0, Math.min(sibs.length, a.index));
    sibs.splice(at, 0, col);
    sibs.forEach((c, i) => { c.order = i; });
    this._commit('collections', [col.id]);
    return col;
  }
  removeCollection(a = {}) {
    this._sync();
    const gone = this._descendants(a.id);
    this.data.collections = this.data.collections.filter((c) => !gone.has(c.id));
    const ch = [];
    for (const it of this.data.items) if (it.collections.some((c) => gone.has(c))) { it.collections = it.collections.filter((c) => !gone.has(c)); it.modifiedAt = Date.now(); ch.push(it.id); }
    for (const p of this.data.projects) p.collections = p.collections.filter((c) => !gone.has(c));
    if (a.deleteItems) for (const it of this.data.items) if (ch.includes(it.id)) it.deletedAt = Date.now();
    this._commit('collections', [...gone]);
    return { removedCollections: gone.size, affectedItems: ch.length };
  }
  addToCollection(a = {}) {
    this._sync();
    if (!this.data.collections.some((c) => c.id === a.collectionId)) throw new Error('Coleção não encontrada.');
    for (const id of asArray(a.ids)) { const it = this._item(id); if (it && !it.collections.includes(a.collectionId)) { it.collections.push(a.collectionId); it.modifiedAt = Date.now(); } }
    this._commit('items', asArray(a.ids));
    return true;
  }
  removeFromCollection(a = {}) {
    this._sync();
    for (const id of asArray(a.ids)) { const it = this._item(id); if (it) { it.collections = it.collections.filter((c) => c !== a.collectionId); it.modifiedAt = Date.now(); } }
    this._commit('items', asArray(a.ids));
    return true;
  }

  // ---------- projetos ----------
  projects() {
    this._sync();
    return this.data.projects.map((p) => ({ ...p, itemCount: this.list({ project: p.id, limit: 0 }).total }));
  }
  getProject(a = {}) {
    this._sync();
    const p = this.data.projects.find((x) => x.id === arg(a).id);
    if (!p) return null;
    const documents = p.documents.map((d) => ({ ...d, exists: fs.existsSync(d.path) }));
    return { ...p, documents, itemIds: this.list({ project: p.id, light: true }).items.map((i) => i.id) };
  }
  createProject(a = {}) {
    this._sync();
    const name = String(a.name || '').trim();
    if (!name) throw new Error('Informe o nome do projeto.');
    const p = { id: model.newId('pr'), name, description: a.description || '', color: a.color || '', emoji: a.emoji || '', deadline: a.deadline || '', collections: asArray(a.collections), documents: [], createdAt: Date.now(), modifiedAt: Date.now() };
    this.data.projects.push(p);
    this._commit('projects', [p.id]);
    return p;
  }
  updateProject(a = {}) {
    const p = this._project(a.id);
    for (const k of ['name', 'description', 'color', 'emoji', 'deadline']) if (a[k] !== undefined) p[k] = String(a[k]);
    if (a.collections) p.collections = [...new Set(a.collections)];
    p.modifiedAt = Date.now();
    this._commit('projects', [p.id]);
    return p;
  }
  removeProject(a = {}) {
    this._sync();
    this.data.projects = this.data.projects.filter((p) => p.id !== a.id);
    for (const it of this.data.items) if (it.projects.includes(a.id)) it.projects = it.projects.filter((x) => x !== a.id);
    this._commit('projects', [a.id]);
    return true;
  }
  _project(id) { this._sync(); const p = this.data.projects.find((x) => x.id === id); if (!p) throw new Error('Projeto não encontrado.'); return p; }
  projectAddItems(a = {}) {
    const p = this._project(a.id);
    for (const id of asArray(a.ids)) { const it = this._item(id); if (it && !it.projects.includes(p.id)) { it.projects.push(p.id); it.modifiedAt = Date.now(); } }
    p.modifiedAt = Date.now();
    this._commit('projects', [p.id], { itemIds: asArray(a.ids) });
    return true;
  }
  projectRemoveItems(a = {}) {
    const p = this._project(a.id);
    for (const id of asArray(a.ids)) { const it = this._item(id); if (it) { it.projects = it.projects.filter((x) => x !== p.id); it.modifiedAt = Date.now(); } }
    this._commit('projects', [p.id], { itemIds: asArray(a.ids) });
    return true;
  }
  projectAddCollection(a = {}) { const p = this._project(a.id); if (!p.collections.includes(a.collectionId)) p.collections.push(a.collectionId); this._commit('projects', [p.id]); return p; }
  projectRemoveCollection(a = {}) { const p = this._project(a.id); p.collections = p.collections.filter((c) => c !== a.collectionId); this._commit('projects', [p.id]); return p; }
  // vincula um documento do app ao projeto (.docx/.tex/.pptx/.xlsx/.quadro/.pdf ou pasta LaTeX)
  linkDocument(a = {}) {
    const p = this._project(a.projectId);
    if (!a.path) throw new Error('Informe o caminho do documento.');
    const abs = path.resolve(a.path);
    const same = (x) => (process.platform === 'win32' ? x.toLowerCase() === abs.toLowerCase() : x === abs);
    let d = p.documents.find((x) => same(x.path));
    if (!d) {
      const ext = path.extname(abs).slice(1).toLowerCase();
      d = { id: model.newId('dc'), path: abs, title: a.title || path.basename(abs), kind: a.kind || DOC_KINDS[ext] || (fs.existsSync(abs) && fs.statSync(abs).isDirectory() ? 'tex' : 'other'), addedAt: Date.now() };
      p.documents.push(d);
    } else if (a.title) d.title = a.title;
    p.modifiedAt = Date.now();
    this._commit('projects', [p.id]);
    return d;
  }
  unlinkDocument(a = {}) {
    const p = this._project(a.projectId);
    const abs = a.path ? path.resolve(a.path) : null;
    p.documents = p.documents.filter((d) => (a.docId ? d.id !== a.docId : !(abs && (process.platform === 'win32' ? d.path.toLowerCase() === abs.toLowerCase() : d.path === abs))));
    this._commit('projects', [p.id]);
    return true;
  }
  // projetos que contêm o documento (para modos Documentos/LaTeX descobrirem as referências do arquivo aberto)
  projectsForDocument(a = {}) {
    this._sync();
    const abs = path.resolve(a.path || '');
    const same = (x) => (process.platform === 'win32' ? x.toLowerCase() === abs.toLowerCase() : x === abs);
    return this.data.projects.filter((p) => p.documents.some((d) => same(d.path) || (a.includeParents && abs.startsWith(path.resolve(d.path) + path.sep)))).map((p) => ({ id: p.id, name: p.name }));
  }

  // ---------- buscas salvas ----------
  searches() { this._sync(); return this.data.searches; }
  saveSearch(a = {}) {
    this._sync();
    let s = a.id && this.data.searches.find((x) => x.id === a.id);
    if (!s) { s = { id: model.newId('ss'), createdAt: Date.now() }; this.data.searches.push(s); }
    s.name = String(a.name || s.name || 'Busca').trim();
    s.query = a.query || s.query || {};
    this._commit('searches', [s.id]);
    return s;
  }
  removeSearch(a = {}) { this._sync(); this.data.searches = this.data.searches.filter((s) => s.id !== a.id); this._commit('searches', [a.id]); return true; }
  runSearch(a = {}) { const s = this.data.searches.find((x) => x.id === a.id); if (!s) throw new Error('Busca salva não encontrada.'); return this.list(s.query); }

  // ---------- arquivos ----------
  _uniqueFileName(base, ext) {
    let name = base + ext, n = 2;
    while (fs.existsSync(path.join(this.filesDir, name))) name = `${base} (${n++})${ext}`;
    return name;
  }
  // a: { id, path, name?, copy (padrão true), rename (padrão: configuração) }
  attachFile(a = {}) {
    const it = this._need(a.id);
    const src = path.resolve(a.path);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error('Arquivo não encontrado: ' + src);
    const st = fs.statSync(src);
    const ext = path.extname(src).toLowerCase();
    let entry;
    if (a.copy === false) entry = { name: a.name || path.basename(src), path: src, external: true, size: st.size };
    else {
      const inside = path.resolve(path.dirname(src)) === path.resolve(this.filesDir);
      const rename = a.rename !== undefined ? a.rename : this.settings().renameFiles;
      let name = inside ? path.basename(src) : this._uniqueFileName(a.name ? a.name.replace(/\.[^.]+$/, '') : rename ? fileBaseName(it) : path.basename(src, path.extname(src)), ext);
      if (!inside) fs.copyFileSync(src, path.join(this.filesDir, name));
      entry = { name, path: name, size: st.size };
    }
    entry.mime = ext === '.pdf' ? 'application/pdf' : '';
    entry = model.cleanFile(entry);
    it.files.push(entry);
    it.modifiedAt = Date.now();
    this._commit('items', [it.id]);
    return entry;
  }
  attachBuffer(a = {}) {
    const tmp = path.join(os.tmpdir(), 'lib-' + model.newId('tmp') + path.extname(a.name || '.pdf'));
    fs.writeFileSync(tmp, Buffer.from(a.data));
    try { return this.attachFile({ id: a.id, path: tmp, name: a.name && a.rename === false ? a.name : undefined, rename: a.rename }); } finally { try { fs.unlinkSync(tmp); } catch { /* ignora */ } }
  }
  removeFile(a = {}) {
    const it = this._need(a.id);
    const f = it.files.find((x) => x.id === a.fileId);
    if (!f) return false;
    it.files = it.files.filter((x) => x.id !== a.fileId);
    it.annotations = a.keepAnnotations ? it.annotations : it.annotations.filter((an) => an.fileId !== a.fileId);
    if (a.deleteFromDisk !== false) this._deleteInternalFile(f, it.id);
    it.modifiedAt = Date.now();
    this._commit('items', [it.id]);
    return true;
  }
  filePath(a = {}) {
    const it = this._need(a.id);
    const f = a.fileId ? it.files.find((x) => x.id === a.fileId) : it.files.find((x) => /\.pdf$/i.test(x.name)) || it.files[0];
    if (!f) throw new Error('O item não tem arquivo anexado.');
    const p = f.external ? f.path : path.join(this.filesDir, f.path);
    if (!fs.existsSync(p)) throw new Error('Arquivo não encontrado no disco: ' + p);
    return p;
  }
  readFile(a = {}) { return fs.readFileSync(this.filePath(a)); }
  // renomeia os arquivos internos conforme "Autor Ano - Título" (depois de editar metadados)
  renameFiles(a = {}) {
    let n = 0;
    for (const id of asArray(a.ids || a.id)) {
      const it = this._need(id);
      for (const f of it.files) {
        if (f.external) continue;
        const ext = path.extname(f.path);
        const want = fileBaseName(it) + ext;
        if (f.path === want || !fs.existsSync(path.join(this.filesDir, f.path))) continue;
        const name = this._uniqueFileName(fileBaseName(it), ext);
        try { fs.renameSync(path.join(this.filesDir, f.path), path.join(this.filesDir, name)); f.path = name; f.name = name; n++; } catch { /* arquivo em uso */ }
      }
      this._commit('items', [id]);
    }
    return { renamed: n };
  }
  async openFile(a = {}) {
    const p = this.filePath(a);
    if (!this.opts.shell) return { path: p };
    const err = await this.opts.shell.openPath(p);
    if (err) throw new Error(err);
    return { path: p };
  }
  revealFile(a = {}) { const p = this.filePath(a); if (this.opts.shell) this.opts.shell.showItemInFolder(p); return { path: p }; }
  // baixa o PDF de acesso aberto (ext.oaPdfUrl) e anexa
  async downloadOaPdf(a = {}) {
    const it = this._need(a.id);
    const url = (it.ext && it.ext.oaPdfUrl) || '';
    if (!/^https?:/i.test(url)) throw new Error('Este item não tem PDF de acesso aberto conhecido.');
    const buf = await resolvers.fetchBinary(url, { timeout: 60000, maxBytes: 120 * 1024 * 1024 });
    if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('O endereço não retornou um PDF (talvez exija login).');
    return this.attachBuffer({ id: it.id, name: fileBaseName(it) + '.pdf', data: buf, rename: false });
  }

  // ---------- metadados online ----------
  detectIdentifiers(a = {}) { return ids.detect(arg(a, 'text').text); }
  async resolveIdentifier(a = {}) {
    const r = await resolvers.resolveIdentifier(arg(a, 'text').text, { enrich: a.enrich !== false });
    const dup = model.findDuplicate(this.data.items, model.normalizeItem(r.item));
    return { ...r, duplicateId: dup ? dup.id : null };
  }
  // resolve e adiciona (respeitando duplicados)
  async addFromIdentifier(a = {}) {
    const r = await resolvers.resolveIdentifier(a.text, { enrich: a.enrich !== false });
    const res = this.add({ item: r.item, collections: a.collections, tags: a.tags, projects: a.projects, onDuplicate: a.onDuplicate });
    return { ...res, source: r.source, type: r.type, warnings: r.warnings };
  }
  async searchCandidates(a = {}) {
    const list = await resolvers.searchCandidates(arg(a, 'query').query, { limit: a.limit || 8 });
    return list.map((c) => { const dup = model.findDuplicate(this.data.items, model.normalizeItem(c.item)); return { ...c, duplicateId: dup ? dup.id : null }; });
  }
  // a: { id, kind: 'related' (padrão) | 'references', limit } -> [{ item, source, sources[], duplicateId }]
  async relatedWorks(a = {}) {
    const it = this._need(a.id);
    const ext = it.ext || {};
    const list = await resolvers.worksByOpenAlexIds(a.kind === 'references' ? ext.referencedWorks : ext.relatedWorks, { limit: a.limit || 25 });
    return list.map((c) => { const dup = model.findDuplicate(this.data.items, model.normalizeItem(c.item)); return { ...c, duplicateId: dup ? dup.id : null }; });
  }
  async enrich(a = {}) {
    const it = this._need(a.id);
    const p = await resolvers.enrichOpenAlex(it);
    if (!p) return { enriched: false };
    const patch = { ext: p.ext };
    if (p.abstract) patch.abstract = p.abstract;
    return { enriched: true, item: this.update({ id: it.id, patch }) };
  }

  // ---------- importação ----------
  // a: { paths[], collections[], tags[], projects[], offline, onDuplicate }
  async importFiles(a = {}) {
    const report = [];
    for (const p of asArray(a.paths)) {
      try {
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) { report.push(...(await this.importFolder({ ...a, dir: p, paths: undefined })).report); continue; }
        if (REF_EXT.test(p) && !/\.pdf$/i.test(p)) { const txt = fs.readFileSync(p, 'utf8'); if (formats.detectFormat(txt, p)) { report.push(...(await this.importText({ ...a, text: txt, filename: p })).report); continue; } }
        report.push(await this._importOne(p, a));
      } catch (e) { report.push({ path: p, status: 'error', message: e.message }); }
    }
    return { report, added: report.filter((r) => r.status === 'added').length, duplicates: report.filter((r) => r.status === 'duplicate').length, errors: report.filter((r) => r.status === 'error').length };
  }
  async importFolder(a = {}) {
    const files = [];
    const walk = (d, depth) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name.startsWith('.')) continue;
        const f = path.join(d, e.name);
        if (e.isDirectory()) { if (a.recursive !== false && depth < 6 && path.resolve(f) !== path.resolve(this.dir)) walk(f, depth + 1); } else if (/\.pdf$/i.test(e.name)) files.push(f);
      }
    };
    walk(a.dir, 0);
    const report = [];
    for (const f of files) { try { report.push(await this._importOne(f, a)); } catch (e) { report.push({ path: f, status: 'error', message: e.message }); } }
    return { report, added: report.filter((r) => r.status === 'added').length };
  }
  async _importOne(p, a) {
    const ext = path.extname(p).toLowerCase();
    const base = path.basename(p, ext);
    let raw = { type: 'document', title: base };
    let source = 'arquivo';
    if (ext === '.pdf') {
      const buf = fs.readFileSync(p);
      const meta = await pdfmeta.extractPdfIdentifiers(buf);
      raw = { type: 'article-journal', title: meta.title || base, author: meta.author ? meta.author.split(/\s*(?:;|,| and | e )\s*/).filter(Boolean).slice(0, 8).map(model.parseName) : [], readingProgress: { pages: meta.pages } };
      if (meta.info.creationDate) raw.issued = ids.parseDate(meta.info.creationDate.toISOString().slice(0, 10));
      if (!meta.author) delete raw.author;
      if (!meta.doi && !meta.arxiv) { raw.type = 'document'; delete raw.issued; }
      const query = meta.doi ? meta.doi : meta.arxiv ? 'arXiv:' + meta.arxiv : meta.isbn ? meta.isbn : '';
      if (query && !a.offline && !this.opts.offline) {
        try { const r = await resolvers.resolveIdentifier(query, { enrich: this.settings().autoEnrich }); raw = { ...r.item, readingProgress: raw.readingProgress }; source = r.source; } catch { if (meta.doi) raw.DOI = meta.doi; }
      } else if (meta.doi) raw.DOI = meta.doi;
    }
    const res = this.add({ item: raw, collections: a.collections, tags: a.tags, projects: a.projects, onDuplicate: a.onDuplicate || 'return' });
    const target = res.item;
    if (res.created || !target.files.length) this.attachFile({ id: target.id, path: p });
    if (!res.created && !res.merged) {
      for (const col of asArray(a.collections)) if (!target.collections.includes(col)) this.addToCollection({ ids: [target.id], collectionId: col });
    }
    return { path: p, status: res.created ? 'added' : 'duplicate', id: target.id, title: target.title, source };
  }
  // a: { text, filename?, format?, collections, tags, projects, onDuplicate }
  async importText(a = {}) {
    const parsed = formats.parseAny(a.text, a.filename);
    const report = [];
    for (const entry of parsed.items) {
      try {
        const r = this.add({ item: { ...entry.item, citeKey: entry.item.citeKey }, collections: a.collections, tags: a.tags, projects: a.projects, onDuplicate: a.onDuplicate || 'return' });
        if (r.created) for (const f of entry.files || []) { try { if (fs.existsSync(f)) this.attachFile({ id: r.item.id, path: f }); } catch { /* arquivo inacessível */ } }
        report.push({ status: r.created ? 'added' : 'duplicate', id: r.item.id, title: r.item.title, citeKey: r.item.citeKey });
      } catch (e) { report.push({ status: 'error', message: e.message, title: entry.item.title }); }
    }
    return { format: parsed.format, report, parseErrors: parsed.errors, added: report.filter((r) => r.status === 'added').length, duplicates: report.filter((r) => r.status === 'duplicate').length };
  }

  // ---------- exportação ----------
  _selection(a) {
    if (a.items) return a.items;
    const q = { ...(a.query || {}), limit: 0 };
    if (a.ids) q.ids = a.ids;
    if (a.collectionId) q.collection = a.collectionId;
    if (a.projectId) q.project = a.projectId;
    let items = this.list(q).items;
    if (a.keys) items = this.byCiteKeys({ keys: a.keys }).items;
    return items;
  }
  // a: { format: 'bibtex'|'ris'|'csl-json', ids|keys|collectionId|projectId|query, path?, latex }
  exportItems(a = {}) {
    this._sync();
    const items = this._selection(a);
    const fmt = a.format || 'bibtex';
    const text = fmt === 'bibtex' ? bibtex.toBibtex(items, { latex: a.latex !== false }) : fmt === 'ris' ? formats.toRis(items) : fmt === 'csl-json' ? formats.toCslJson(items) : (() => { throw new Error('Formato de exportação desconhecido: ' + fmt); })();
    if (a.path) atomicWrite(a.path, text);
    return { text, count: items.length, path: a.path || null, keys: items.map((i) => i.citeKey) };
  }
  // grava/atualiza um .bib (sincronização com projetos LaTeX): mantém as chaves estáveis (citeKey)
  exportBibFile(a = {}) {
    if (!a.path) throw new Error('Informe o caminho do .bib.');
    return this.exportItems({ ...a, format: 'bibtex' });
  }

  // ---------- citações ----------
  styles() { return cite.listStyles(); }
  _citeOpts(a) { const s = this.settings(); return { style: a.style || s.defaultStyle, locale: a.locale || s.defaultLocale, format: a.format || 'html', items: (id) => this._item(id) }; }
  // a: { entries: [{ id|citeKey|item, locator, label, prefix, suffix, 'suppress-author' }], style, locale, format }
  cite(a = {}) { this._sync(); return cite.formatCitation(a.entries || [], this._citeOpts(a)); }
  bibliography(a = {}) {
    this._sync();
    const list = a.items || asArray(a.ids || a.keys).map((i) => this._need(i));
    return cite.formatBibliography(list, this._citeOpts(a));
  }
  // a: { clusters: [{ id?, citationItems: [entry] }], style, locale, format } -> { citations:[{id,text}], bibliography }
  citeClusters(a = {}) { this._sync(); return cite.formatCitationClusters(a.clusters || [], this._citeOpts(a)); }

  // ---------- estatísticas / backups ----------
  stats() {
    this._sync();
    const live = this.data.items.filter((i) => !i.deletedAt);
    return { items: live.length, trash: this.data.items.length - live.length, collections: this.data.collections.length, projects: this.data.projects.length, annotations: live.reduce((n, i) => n + i.annotations.length, 0), withFile: live.filter((i) => i.files.length).length, unread: live.filter((i) => i.readStatus === 'não lido').length, readingLog: { ...(this.data.meta.readingLog || {}) }, finished: live.filter((i) => i.readStatus === 'lido').map((i) => i.finishedAt || i.modifiedAt || 0), rev: this.data.rev };
  }
  backups() { return this.store.backups().map((f) => ({ file: f, name: path.basename(f), mtime: fs.statSync(f).mtimeMs })); }
  restoreBackup(a = {}) {
    if (!this.store.backups().includes(a.file)) throw new Error('Cópia de segurança desconhecida.');
    this.store._backup();
    fs.copyFileSync(a.file, this.store.file);
    this.store.load();
    this._idx = null;
    this.emit('change', { kind: 'all', at: Date.now() });
    return this.stats();
  }

  // ---------- pastas monitoradas (opcional) ----------
  _startWatching() {
    this._watchers = [];
    const folders = ((this.data.meta.settings || {}).watchFolders) || [];
    for (const f of folders) {
      try {
        if (!fs.existsSync(f)) continue;
        let timer = null;
        const w = fs.watch(f, { persistent: false }, () => {
          clearTimeout(timer);
          timer = setTimeout(() => this._scanWatched(f).catch(() => {}), 2500);
        });
        this._watchers.push(w);
      } catch { /* pasta indisponível */ }
    }
  }
  _stopWatching() { for (const w of this._watchers || []) { try { w.close(); } catch { /* ignora */ } } this._watchers = []; }
  async _scanWatched(dir) {
    const seen = (this.data.meta.watchSeen = this.data.meta.watchSeen || {});
    const fresh = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isFile() || !/\.pdf$/i.test(e.name)) continue;
      const f = path.join(dir, e.name);
      const s1 = fs.statSync(f);
      const key = f + '|' + s1.size;
      if (seen[key]) continue;
      await new Promise((r) => setTimeout(r, 600));
      if (fs.statSync(f).size !== s1.size) continue; // ainda sendo gravado
      seen[key] = Date.now();
      fresh.push(f);
    }
    if (fresh.length) { await this.importFiles({ paths: fresh }); this.emit('change', { kind: 'items', ids: [], at: Date.now(), watched: true }); }
  }
  close() { this._stopWatching(); }
}

module.exports = { Library, fileBaseName, DEFAULT_SETTINGS };
