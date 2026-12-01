// Citações e bibliografia no Documentos (guia Referências): inserir/editar citação, bibliografia automática,
// estilo de citação (ABNT padrão), atualizar do acervo e converter para texto. A formatação vem do citeproc da Biblioteca
// (window.api.library.citeClusters); cada citação guarda os ids e um "snapshot" CSL-JSON, então o documento funciona em
// outra máquina sem a Biblioteca. No .docx viram campos ADDIN CSL_CITATION (docx/citations.js).
import { app, flash, markDirty } from './app.js';
import { menu } from './menu.js';
import { L, entryFor, toSnapshot, styles, localeFor, defaultStyle, STYLE_NAMES, readDropped, hasDrop, formatReferences, esc } from './library-panel/lib.js';
import { pickReferences, modal } from './library-panel/ui.js';
import { onCiteEdit, plainText } from './citeNodes.js';
import { htmlToRuns } from '../docx/citations.js';

const ed = () => app.editor;
let lastSig = '';
let timer = 0;
let busy = false;
let again = false;

export const getStyle = () => app.citeStyle || 'abnt';
const styleName = (id) => STYLE_NAMES[id] || id;
function syncStyleLabel() { document.querySelectorAll('[data-cite-style-name]').forEach((e) => { e.textContent = styleName(getStyle()); }); }

// ---------- varredura do documento ----------
function scan(editor) {
  const cits = []; const bibs = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'citation') cits.push({ pos, node });
    else if (node.type.name === 'bibliography') bibs.push({ pos, node });
    return true;
  });
  return { cits, bibs };
}
const sigOf = ({ cits, bibs }) => JSON.stringify([getStyle(), bibs.length, cits.map((c) => (c.node.attrs.items || []).map((e) => [e.id, e.locator || '', e.label || '', e.prefix || '', e.suffix || '', e.suppress ? 1 : 0]))]);

// ---------- (re)formatação ----------
export async function renderAll(editor = ed(), { force = false } = {}) {
  if (!editor) return;
  if (busy) { again = true; return; }
  const found = scan(editor);
  const sig = sigOf(found);
  if (!force && sig === lastSig) return;
  busy = true;
  try {
    const style = getStyle();
    let res = null;
    if (found.cits.length) {
      const clusters = found.cits.map((c, i) => ({ id: String(i), citationItems: (c.node.attrs.items || []).map((e) => ({ item: e.item, locator: e.locator || undefined, label: e.label || 'page', prefix: e.prefix || undefined, suffix: e.suffix || undefined, 'suppress-author': !!e.suppress })) }));
      res = await L().citeClusters({ clusters, style, locale: await localeFor(style), format: 'html' });
    }
    // o documento pode ter mudado durante a espera: um novo ciclo cuida disso
    if (sigOf(scan(editor)) !== sig) { again = true; return; }
    const cur = scan(editor);
    const tr = editor.state.tr;
    cur.cits.forEach((c, i) => {
      const text = res && res.citations[i] ? res.citations[i].text : c.node.attrs.html;
      if (text !== c.node.attrs.html || c.node.attrs.style !== style) tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, html: text, style });
    });
    if (cur.bibs.length) {
      const entries = res ? res.bibliography.entries.map((e) => e.text) : [];
      const hanging = !!(res && res.bibliography.bibliographyOptions && res.bibliography.bibliographyOptions.hangingindent);
      cur.bibs.forEach((b, i) => {
        const a = b.node.attrs;
        const next = i === 0 ? { ...a, entries, hanging, style } : { ...a, entries: [], style };
        if (JSON.stringify(next) !== JSON.stringify(a)) tr.setNodeMarkup(b.pos, undefined, next);
      });
    }
    if (tr.docChanged) { tr.setMeta('addToHistory', false); tr.setMeta('preventUpdate', true); editor.view.dispatch(tr); }
    lastSig = sig;
  } catch (e) {
    flash(`Citações: ${e.message || e}`);
  } finally {
    busy = false;
    if (again) { again = false; schedule(); }
  }
}
function schedule(ms = 120) { clearTimeout(timer); timer = setTimeout(() => renderAll(), ms); }

// ---------- inserir / editar ----------
async function projectOfDoc() {
  if (!app.path) return undefined;
  try { const r = await L().projectsForDocument({ path: app.path, includeParents: true }); return r && r[0] && r[0].id; } catch { return undefined; }
}
function selectedCitation(editor) {
  const s = editor.state.selection;
  return s.node && s.node.type.name === 'citation' ? { pos: s.from, node: s.node } : null;
}
export function insertEntries(entries, pos) {
  const e = ed();
  if (!entries || !entries.length) return;
  const node = { type: 'citation', attrs: { items: entries.map((x) => ({ id: String(x.id), citeKey: x.citeKey || '', item: x.item, locator: x.locator || '', label: x.label || 'page', prefix: x.prefix || '', suffix: x.suffix || '', suppress: !!x.suppress })), html: '', style: getStyle(), cid: `c${Math.random().toString(36).slice(2, 10)}` } };
  const chain = e.chain().focus();
  if (pos != null) chain.insertContentAt(pos, node).run(); else chain.insertContent(node).run();
  schedule(30);
}
export async function citeDialog() {
  const e = ed();
  const sel = selectedCitation(e);
  if (sel) return editCitationAt(e, sel.pos);
  const entries = await pickReferences({ title: 'Inserir citação', projectId: await projectOfDoc() });
  if (entries) insertEntries(entries);
}
async function editCitationAt(editor, pos) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'citation') return;
  const entries = await pickReferences({ title: 'Editar citação', initial: node.attrs.items, confirm: 'Atualizar', projectId: await projectOfDoc() });
  if (!entries) return;
  const now = editor.state.doc.nodeAt(pos);
  if (!now || now.type.name !== 'citation') return;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, items: entries.map((x) => ({ id: String(x.id), citeKey: x.citeKey || '', item: x.item, locator: x.locator || '', label: x.label || 'page', prefix: x.prefix || '', suffix: x.suffix || '', suppress: !!x.suppress })) }));
  schedule(30);
  editor.view.focus();
}
onCiteEdit.fn = (editor, pos) => editCitationAt(editor, pos);

export function insertBibliography() {
  const e = ed();
  const { bibs } = scan(e);
  if (bibs.length) {
    e.chain().focus().setNodeSelection(bibs[0].pos).run();
    e.view.dom.querySelector('.bib-block')?.scrollIntoView({ block: 'center' });
    flash('A bibliografia já existe e é atualizada automaticamente.');
    return;
  }
  const style = getStyle();
  e.chain().focus().insertContent([{ type: 'bibliography', attrs: { style, title: style === 'abnt' ? 'REFERÊNCIAS' : 'Referências', hanging: false, entries: [] } }, { type: 'paragraph' }]).run();
  lastSig = '';
  schedule(30);
}

// ---------- estilo / atualizar / converter ----------
export async function setStyle(id) {
  app.citeStyle = id;
  syncStyleLabel();
  markDirty();
  await renderAll(ed(), { force: true });
  flash(`Estilo de citação: ${styleName(id)}`);
}
export async function updateFromLibrary() {
  const e = ed();
  const { cits } = scan(e);
  let changed = 0; let missing = 0;
  const tr = e.state.tr;
  for (const c of cits) {
    const items = [];
    for (const en of c.node.attrs.items || []) {
      let it = null;
      try { it = (await L().get({ id: en.id })) || (en.citeKey ? await L().get({ citeKey: en.citeKey }) : null); } catch { it = null; }
      if (it) { const f = entryFor(it); if (JSON.stringify(f.item) !== JSON.stringify(en.item)) changed++; items.push({ ...en, id: f.id, citeKey: f.citeKey, item: f.item }); } else { missing++; items.push(en); }
    }
    tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, items });
  }
  if (tr.docChanged) { tr.setMeta('addToHistory', false); e.view.dispatch(tr); }
  await renderAll(e, { force: true });
  markDirty();
  flash(`Citações atualizadas${changed ? `: ${changed} referência(s) atualizada(s) pela Biblioteca` : ''}${missing ? `; ${missing} fora da Biblioteca (mantidas como estão)` : ''}.`);
}
// html -> nós de texto com marcas
function textNodes(schema, html) {
  const out = [];
  for (const r of htmlToRuns(html)) {
    const marks = [];
    if (r.i) marks.push(schema.marks.italic.create());
    if (r.b) marks.push(schema.marks.bold.create());
    if (r.sup && schema.marks.superscript) marks.push(schema.marks.superscript.create());
    if (r.sub && schema.marks.subscript) marks.push(schema.marks.subscript.create());
    if (r.text) out.push(schema.text(r.text, marks));
  }
  return out;
}
export function convertToPlain() {
  const e = ed();
  const { schema } = e.state;
  const range = e.state.selection.empty ? null : [e.state.selection.from, e.state.selection.to];
  const { cits, bibs } = scan(e);
  const inRange = (p) => !range || (p >= range[0] && p <= range[1]);
  const tr = e.state.tr;
  const all = [...cits.map((c) => ({ ...c, kind: 'c' })), ...bibs.map((b) => ({ ...b, kind: 'b' }))].filter((x) => inRange(x.pos)).sort((a, b) => b.pos - a.pos);
  if (!all.length) { flash('Não há citações para converter.'); return; }
  for (const x of all) {
    if (x.kind === 'c') tr.replaceWith(x.pos, x.pos + x.node.nodeSize, textNodes(schema, x.node.attrs.html || '[?]'));
    else {
      const a = x.node.attrs;
      const paras = [];
      if (a.title) paras.push(schema.nodes.heading.create({ level: 1 }, schema.text(a.title)));
      for (const h of a.entries || []) { const t = textNodes(schema, h); paras.push(schema.nodes.paragraph.create(null, t)); }
      if (!paras.length) paras.push(schema.nodes.paragraph.create());
      tr.replaceWith(x.pos, x.pos + x.node.nodeSize, paras);
    }
  }
  e.view.dispatch(tr);
  flash('Citações convertidas em texto simples.');
}

// ---------- referências deste documento (para o painel) ----------
export async function docItems() {
  const { cits } = scan(ed());
  const seen = new Map();
  for (const c of cits) for (const en of c.node.attrs.items || []) if (!seen.has(en.id)) seen.set(en.id, en);
  const out = [];
  for (const en of seen.values()) {
    let live = null;
    try { live = await L().get({ id: en.id }); } catch { /* sem Biblioteca */ }
    out.push(live ? { ...live } : { ...en.item, id: en.id, citeKey: en.citeKey, missing: true });
  }
  return out;
}

// ---------- ao abrir: estilo do documento e itens que faltam na Biblioteca ----------
let offered = false;
async function afterLoad() {
  const e = ed();
  const found = scan(e);
  const first = found.cits.find((c) => c.node.attrs.style) || found.bibs.find((b) => b.node.attrs.style);
  app.citeStyle = (first && (first.node.attrs.style || first.node.attrs.style)) || (await defaultStyle());
  syncStyleLabel();
  lastSig = sigOf(found); // não reformata sozinho ao abrir (respeita o que veio do arquivo)
  if (!found.cits.length) return;
  await offerMissing(found.cits);
}
async function offerMissing(cits) {
  const byId = new Map();
  for (const c of cits) for (const en of c.node.attrs.items || []) if (en.item && !byId.has(en.id)) byId.set(en.id, en);
  const missing = [];
  for (const en of byId.values()) {
    let live = null;
    try { live = await L().get({ id: en.id }); } catch { return; }
    if (!live) missing.push(en);
  }
  if (!missing.length) return;
  const ok = await new Promise((resolve) => {
    let v = false;
    modal({
      title: 'Referências fora da Biblioteca',
      body: `<div style="line-height:1.5">Este documento cita <b>${missing.length}</b> referência${missing.length > 1 ? 's' : ''} que ${missing.length > 1 ? 'não estão' : 'não está'} na sua Biblioteca (documento de outro computador, Mendeley ou Zotero). Adicionar à Biblioteca agora?<br><small style="color:var(--lb-muted)">As citações continuam funcionando mesmo sem isso.</small></div>`,
      buttons: [{ label: 'Agora não' }, { label: 'Adicionar', primary: true, run: () => { v = true; } }],
      onClose: () => resolve(v),
    });
  });
  if (!ok) return;
  const map = new Map();
  for (const en of missing) {
    try {
      const { id, ...rest } = en.item;
      const r = await L().add({ item: rest, onDuplicate: 'return' });
      map.set(en.id, { id: r.item.id, citeKey: r.item.citeKey });
    } catch { /* não adicionou */ }
  }
  const e = ed();
  const tr = e.state.tr;
  for (const c of scan(e).cits) {
    let ch = false;
    const items = (c.node.attrs.items || []).map((en) => { const m = map.get(en.id); if (!m) return en; ch = true; return { ...en, id: m.id, citeKey: m.citeKey, item: { ...en.item, id: m.id } }; });
    if (ch) tr.setNodeMarkup(c.pos, undefined, { ...c.node.attrs, items });
  }
  if (tr.docChanged) { tr.setMeta('addToHistory', false); tr.setMeta('preventUpdate', true); e.view.dispatch(tr); }
  flash(`${map.size} referência(s) adicionada(s) à Biblioteca.`);
}

// ---------- ações e menus da faixa ----------
export const citeActions = {
  citeInsert: () => citeDialog(),
  citeBib: () => insertBibliography(),
  citeUpdate: () => updateFromLibrary(),
  citeUnlink: () => convertToPlain(),
};
export const citeMenus = {
  citeStyle: async (anchor) => {
    const list = await styles();
    menu(anchor, [{ head: 'Estilo de citação' }, ...list.map((s) => ({ label: STYLE_NAMES[s.id] ? `${STYLE_NAMES[s.id]}${s.id === 'abnt' ? ' (padrão)' : ''}` : s.title, sub: s.title !== STYLE_NAMES[s.id] ? s.title : undefined, checked: getStyle() === s.id, run: () => setStyle(s.id) }))]);
  },
};

// config do painel lateral para o Documentos
export function panelConfig() {
  return {
    kind: 'docx',
    getPath: () => app.path,
    getTitle: () => app.name,
    style: async () => getStyle(),
    cite: (entries) => { insertEntries(entries); },
    insertRef: async (items, texts) => {
      const e = ed();
      const nodes = texts.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] }));
      e.chain().focus().insertContent(nodes).run();
    },
    docItems,
    leave: async (mode, payload) => {
      const { confirmDiscard } = await import('./app.js');
      if (await confirmDiscard()) { window.api.setDirty(false); window.api.switchMode(mode, payload || {}); }
    },
  };
}

export function initCitations() {
  const e = ed();
  app.citeStyle = app.citeStyle || 'abnt';
  defaultStyle().then((s) => { if (!scan(ed()).cits.length) { app.citeStyle = s; syncStyleLabel(); } });
  syncStyleLabel();
  e.on('update', () => schedule());
  app.on('loaded', () => { afterLoad(); });
  // arrastar do painel da Biblioteca para o texto
  const dom = e.view.dom;
  dom.addEventListener('dragover', (ev) => { if (hasDrop(ev)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; } });
  dom.addEventListener('drop', (ev) => {
    const items = readDropped(ev);
    if (!items) return;
    ev.preventDefault(); ev.stopPropagation();
    const at = e.view.posAtCoords({ left: ev.clientX, top: ev.clientY });
    insertEntries(items.map((x) => ({ id: x.id, citeKey: x.citeKey, item: x.item })), at ? at.pos : undefined);
  }, true);
  window.__cite = { renderAll, setStyle, insertEntries, updateFromLibrary, convertToPlain, insertBibliography, scan: () => scan(ed()), docItems, getStyle };
}
export { plainText, esc, toSnapshot, formatReferences };

// balão de seleção compartilhado (dicionário, Wikipédia, tradução)
import { attachLookup } from './lookup/index.js';
export function initWordLookup() {
  const root = document.getElementById('editor');
  if (!root) return null;
  return attachLookup(root, { getSelectionText: () => { const s = ed().state.selection; return s.empty ? '' : ed().state.doc.textBetween(s.from, s.to, ' '); }, prefer: 'below' });
}
