// LaTeX x Biblioteca: inserir \cite{chave} a partir da Biblioteca, autocompletar chaves e manter um .bib do projeto
// (ex.: referencias.bib) sincronizado com as referências citadas / do projeto / de toda a Biblioteca.
import { S, call, flash, projectFiles, on } from './state.js';
import { L, readDropped, hasDrop, shortAuthors } from '../library-panel/lib.js';
import { pickReferences } from '../library-panel/ui.js';

const HEADER = '% Gerado automaticamente pelo Editor de Documentos a partir da Biblioteca de referências.\n% Este arquivo é reescrito a cada sincronização: não edite à mão (use a Biblioteca).\n\n';
let libCites = [];
let syncTimer = 0;
let syncing = false;
let hooks = { openFile: null, refreshTree: null };
export function setHooks(h) { hooks = { ...hooks, ...h }; }

export const bibSettings = () => ({ sync: false, file: 'referencias.bib', scope: 'cited', ...(S.settings && S.settings.bib ? S.settings.bib : {}) });

// ---------- chaves da Biblioteca para o autocompletar ----------
export async function refreshLibCites() {
  try {
    const r = await L().list({ limit: 5000, light: true, sort: 'citeKey' });
    libCites = (r.items || []).filter((i) => i.citeKey).map((i) => ({ key: i.citeKey, author: `${shortAuthors(i, 2)}${i.issued ? ' ' + (((i.issued['date-parts'] || [[]])[0] || [])[0] || '') : ''} (Biblioteca)`.trim(), title: i.title || '' }));
  } catch { libCites = []; }
}
// chaves do projeto (.bib) + da Biblioteca (sem repetir)
export function allCites() {
  const seen = new Set(S.symbols.cites.map((c) => c.key));
  return [...S.symbols.cites, ...libCites.filter((c) => !seen.has(c.key))];
}

// ---------- varredura de \cite ----------
const CITE_RE = /\\(?:[A-Za-z]*cite[A-Za-z]*|nocite)\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]*)\}/g;
export function keysIn(text) {
  const out = [];
  for (const m of String(text).replace(/(^|[^\\])%.*$/gm, '$1').matchAll(CITE_RE)) for (const k of m[1].split(',')) { const t = k.trim(); if (t && t !== '*') out.push(t); }
  return out;
}
async function readTex(file) { try { return (await call('latex:read', { root: S.root, file })).text || ''; } catch { return ''; } }
export async function citedKeys() {
  const keys = new Set();
  const files = projectFiles().filter((f) => /\.tex$/i.test(f)).slice(0, 80);
  for (const f of files) for (const k of keysIn(f === S.file && S.editor ? S.editor.text() : await readTex(f))) keys.add(k);
  return [...keys];
}
export async function usesBiblatex() {
  const t = S.settings.main ? await readTex(S.settings.main) : '';
  return /\\usepackage(?:\[[^\]]*\])?\{[^}]*biblatex[^}]*\}|\\addbibresource/.test(t);
}

// ---------- inserir citação ----------
const texNote = (s) => String(s || '').replace(/[&%$#_{}]/g, (c) => '\\' + c).replace(/~/g, '\\textasciitilde{}');
export function citeCommand(entries, biblatex, kind = 'p') {
  const keys = entries.map((e) => e.citeKey).filter(Boolean);
  if (!keys.length) return '';
  const cmd = biblatex ? (kind === 't' ? '\\textcite' : '\\parencite') : (kind === 't' ? '\\citet' : '\\cite');
  const one = entries.length === 1 ? entries[0] : null;
  const pre = one && one.prefix ? texNote(one.prefix) : '';
  const post = one ? [one.locator ? `${{ page: 'p.', chapter: 'cap.', section: 'seç.', paragraph: '§', figure: 'fig.', table: 'tab.', volume: 'v.', verse: 'v.', line: 'l.' }[one.label || 'page'] || 'p.'}~${texNote(one.locator)}` : '', one.suffix ? texNote(one.suffix) : ''].filter(Boolean).join(' ') : '';
  const opt = pre ? `[${pre}][${post}]` : post ? `[${post}]` : '';
  return `${cmd}${opt}{${keys.join(',')}}`;
}
export async function insertEntries(entries, { pos } = {}) {
  if (!S.root || !S.editor) { flash('Abra um projeto para inserir citações.'); return; }
  const text = citeCommand(entries, await usesBiblatex());
  if (!text) { flash('Os itens escolhidos não têm chave de citação.'); return; }
  if (pos != null && S.editor.view) S.editor.view.dispatch({ changes: { from: pos, insert: text }, selection: { anchor: pos + text.length } });
  else S.editor.insert(text);
  S.editor.view?.focus();
  scheduleSync(400);
}
export async function citeDialog() {
  if (!S.root) { flash('Abra um projeto para inserir citações.'); return; }
  let projectId;
  try { const r = await L().projectsForDocument({ path: S.root }); projectId = r && r[0] && r[0].id; } catch { /* sem projeto */ }
  const entries = await pickReferences({ title: 'Inserir citação (Biblioteca)', latex: true, projectId });
  if (entries) await insertEntries(entries);
}

// ---------- sincronização do .bib ----------
export async function syncBib({ force = false, quiet = true, manual = false } = {}) {
  const b = bibSettings();
  if (!S.root || (!b.sync && !manual && !force) || syncing) return null;
  syncing = true;
  try {
    const file = b.file || 'referencias.bib';
    let ids = [];
    let scopeAll = false;
    if (b.scope === 'all') scopeAll = true;
    else if (b.scope === 'project') {
      const pr = await L().projectsForDocument({ path: S.root }).catch(() => []);
      if (pr && pr[0]) ids = (await L().getProject({ id: pr[0].id })).itemIds || [];
      else { scopeAll = false; ids = null; }
    }
    if (!scopeAll && (b.scope !== 'project' || ids === null)) {
      const keys = await citedKeys();
      ids = keys.length ? ((await L().byCiteKeys({ keys })).items || []).map((i) => i.id) : [];
    }
    const sel = scopeAll ? { query: {} } : { ids };
    const r = (!scopeAll && !ids.length) ? { text: '', count: 0, keys: [] } : await L().exportItems({ format: 'bibtex', ...sel });
    const text = HEADER + r.text;
    let cur = null;
    try { cur = (await call('latex:read', { root: S.root, file })).text; } catch { cur = null; }
    if (cur != null && cur.trim() && !cur.startsWith('% Gerado automaticamente pelo Editor')) {
      if (!force) { flash(`${file} já existe e não foi criado pela Biblioteca: escolha outro nome em Projeto > Biblioteca.`, 7000); return null; }
    }
    if (cur === text) return { file, count: r.count, changed: false };
    if (cur == null) await call('latex:create-file', { root: S.root, file, text }).catch(() => call('latex:write', { root: S.root, file, text }));
    else await call('latex:write', { root: S.root, file, text });
    hooks.refreshTree && hooks.refreshTree();
    if (S.editor) S.editor.replaceIfOpen(file, text);
    if (!quiet) flash(`${file} sincronizado com a Biblioteca: ${r.count} referência(s).`);
    return { file, count: r.count, changed: true };
  } catch (e) {
    flash(`Sincronização do .bib: ${e.message || e}`, 6000);
    return null;
  } finally { syncing = false; }
}
export function scheduleSync(ms = 800) { clearTimeout(syncTimer); syncTimer = setTimeout(() => syncBib(), ms); }

export async function setBibSettings(patch, setSettings) {
  const next = { ...bibSettings(), ...patch };
  await setSettings({ bib: next });
  syncUI();
  if (next.sync) {
    const r = await syncBib({ quiet: false });
    if (r) {
      const main = S.settings.main ? await readTex(S.settings.main) : '';
      const base = (next.file || 'referencias.bib').replace(/\.bib$/i, '');
      if (!/\\bibliography\{|\\addbibresource\{/.test(main)) flash(`${next.file}: inclua \\bibliography{${base}} (ou \\addbibresource{${next.file}}) no documento para listar as referências.`, 9000);
    }
  }
}
export function syncUI() {
  const b = bibSettings();
  const set = (id, fn) => { const el = document.getElementById(id); if (el) fn(el); };
  set('bibSync', (el) => { el.checked = !!b.sync; });
  set('bibFile', (el) => { if (document.activeElement !== el) el.value = b.file; });
  set('bibScope', (el) => { el.value = b.scope; });
}

// ---------- para o painel lateral ----------
export async function docItems() {
  const keys = await citedKeys();
  if (!keys.length) return [];
  let r = { items: [], missing: keys };
  try { r = await L().byCiteKeys({ keys }); } catch { /* sem Biblioteca */ }
  return [...(r.items || []), ...(r.missing || []).map((k) => ({ id: `missing:${k}`, citeKey: k, title: k, missing: true, type: 'document' }))];
}
const escTex = (s) => String(s).replace(/\\/g, '\\textbackslash{}').replace(/[&%$#_{}]/g, (c) => '\\' + c).replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}');
export function panelConfig() {
  return {
    kind: 'tex',
    getPath: () => S.root,
    getTitle: () => S.name,
    cite: (entries) => insertEntries(entries),
    insertRef: async (items, texts) => { S.editor && S.editor.insert(texts.map(escTex).join('\n\n') + '\n'); scheduleSync(400); },
    docItems,
    leave: async (mode, payload) => { const { flushSave } = await import('./project.js'); await flushSave(); window.api.switchMode(mode, payload || {}); },
  };
}

// ---------- ligações ----------
export function initLatexLibrary({ setSettings }) {
  refreshLibCites();
  let t = 0;
  window.api.library.onChange(() => { clearTimeout(t); t = setTimeout(() => { refreshLibCites(); scheduleSync(600); }, 400); });
  on('saved', () => { if (bibSettings().sync) scheduleSync(300); });
  S.beforeCompile = async () => { if (bibSettings().sync) await syncBib(); };
  // arrastar do painel para o código
  const cm = document.getElementById('cm');
  if (cm) {
    cm.addEventListener('dragover', (e) => { if (hasDrop(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }, true);
    cm.addEventListener('drop', async (e) => {
      const items = readDropped(e);
      if (!items) return;
      e.preventDefault(); e.stopPropagation();
      const pos = S.editor.view ? S.editor.view.posAtCoords({ x: e.clientX, y: e.clientY }) : null;
      await insertEntries(items.map((x) => ({ id: x.id, citeKey: x.citeKey })), { pos: pos == null ? undefined : pos });
    }, true);
  }
  const bind = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
  bind('bibSync', 'change', (e) => setBibSettings({ sync: e.target.checked }, setSettings));
  bind('bibScope', 'change', (e) => setBibSettings({ scope: e.target.value }, setSettings));
  bind('bibFile', 'change', (e) => { const v = e.target.value.trim().replace(/[\\/:*?"<>|]/g, ''); setBibSettings({ file: /\.bib$/i.test(v) ? v : `${v || 'referencias'}.bib` }, setSettings); });
  syncUI();
}

// balão de seleção compartilhado (dicionário, Wikipédia, tradução) no editor de código
import { attachLookup } from '../lookup/index.js';
export function initLatexLookup() {
  const root = document.getElementById('cm');
  if (!root) return null;
  return attachLookup(root, { getSelectionText: () => { const v = S.editor && S.editor.view; if (!v) return ''; const r = v.state.selection.main; return r.empty ? '' : v.state.sliceDoc(r.from, r.to); }, prefer: 'below' });
}
