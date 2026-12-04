// Projeto aberto: árvore de arquivos, abrir/salvar, compilar, logs, estrutura e barra de status.
import { S, $, call, emit, flash, ENGINE_NAMES, projectFiles } from './state.js';
import { esc, menu, dialog, alertBox } from '../menu.js';
import { hydrateIcons } from '../icons.js';

// ---------- abrir projeto ----------
export async function openProject(root) {
  await flushSave();
  const p = await call('latex:open', { root });
  clearProject();
  Object.assign(S, { root: p.root, name: p.name, settings: p.settings, tree: p.tree });
  S.expanded = new Set(p.tree.filter((f) => f.type === 'dir' && f.path.split('/').length === 1).map((f) => f.path));
  $('doctitle').textContent = p.name;
  document.title = `${p.name} - LaTeX`;
  renderTree();
  syncSettingsUI();
  const first = S.settings.main || projectFiles().find((f) => /\.tex$/i.test(f)) || projectFiles()[0];
  if (first) await openFile(first);
  refreshSymbols();
  emit('project');
  compile();
}

// limpa toda a interface (fechar projeto / antes de abrir outro)
export function clearProject() {
  clearTimeout(compileTimer);
  Object.assign(S, { root: null, name: '', tree: [], problems: [], lastCompile: null, shownPdf: null, file: null, tabs: [], git: null, symbols: { labels: [], cites: [] } });
  S.editor.reset();
  S.pdf.clear();
  showPane('cm');
  document.body.classList.remove('has-pdf', 'pdf-stale');
  toggleLogs(false);
  $('fileName').textContent = '';
  renderTabs();
  $('saveState').textContent = '';
  $('doctitle').textContent = 'Projeto LaTeX';
  document.title = 'LaTeX - Editor';
  $('tree').innerHTML = '';
  $('outline').innerHTML = '';
  for (const id of ['sbMain', 'sbEngine', 'sbCompile', 'sbGit']) $(id).textContent = '';
  renderLogs();
}

// ---------- árvore de arquivos ----------
const icon = (f) => {
  if (f.type === 'dir') return '<span class="fi dir">▰</span>';
  const ext = (f.path.split('.').pop() || '').toLowerCase();
  if (ext === 'tex') return '<span class="fi tex">TEX</span>';
  if (ext === 'bib') return '<span class="fi bib">BIB</span>';
  if (/^(png|jpe?g|gif|svg|eps|bmp)$/.test(ext)) return '<span class="fi img">IMG</span>';
  if (ext === 'pdf') return '<span class="fi pdf">PDF</span>';
  return `<span class="fi other">${esc(ext.slice(0, 3).toUpperCase() || '—')}</span>`;
};
export function renderTree() {
  const el = $('tree');
  const html = [];
  for (const f of S.tree) {
    const parts = f.path.split('/');
    // escondido se alguma pasta acima estiver fechada
    let hidden = false;
    for (let i = 1; i < parts.length; i++) if (!S.expanded.has(parts.slice(0, i).join('/'))) hidden = true;
    if (hidden) continue;
    const depth = parts.length - 1;
    const open = S.expanded.has(f.path);
    const isMain = f.path === S.settings.main;
    html.push(`<button class="ti${f.path === S.file ? ' sel' : ''}" data-path="${esc(f.path)}" data-type="${f.type}" style="padding-left:${6 + depth * 14}px" draggable="true">
      <span class="tw">${f.type === 'dir' ? (open ? '▾' : '▸') : ''}</span>${icon(f)}<span class="nm">${esc(parts[parts.length - 1])}</span>${isMain ? '<span class="main-star" title="Documento principal">★</span>' : ''}</button>`);
  }
  el.innerHTML = html.join('') || '<div class="outline empty">Projeto vazio.</div>';
}
export async function refreshTree() {
  S.tree = await call('latex:tree', { root: S.root });
  renderTree();
  syncSettingsUI();
  refreshSymbols();
}

// ---------- abrir arquivos ----------
// o editor fica sempre por baixo; pré-visualização, histórico e busca são camadas por cima dele
export function showPane(which) {
  for (const id of ['preview', 'historyView', 'searchView']) $(id).hidden = id !== which;
}
// Abas no estilo do VS Code: um clique na árvore abre numa aba de pré-visualização (título em itálico) que é
// reaproveitada pelo próximo arquivo; editar ou dar duplo clique a fixa como aba permanente.
function placeTab(file, preview) {
  const tab = S.tabs.find((t) => t.file === file);
  if (tab) { if (!preview) tab.preview = false; return; }
  const slot = preview ? S.tabs.findIndex((t) => t.preview) : -1;
  if (slot >= 0) S.tabs[slot] = { file, preview: true };
  else S.tabs.push({ file, preview });
}
export function pinTab(file) {
  const t = S.tabs.find((x) => x.file === file);
  if (t && t.preview) { t.preview = false; renderTabs(); }
}
export function dropTabs(path) {
  const n = S.tabs.length;
  S.tabs = S.tabs.filter((t) => t.file !== path && !t.file.startsWith(`${path}/`));
  if (S.tabs.length !== n) renderTabs();
}
export function renderTabs() {
  const el = $('fileTabs');
  if (!el) return;
  el.innerHTML = S.tabs.map((t) => `<div class="ftab${t.file === S.file ? ' active' : ''}${t.preview ? ' preview' : ''}" role="tab" data-file="${esc(t.file)}" title="${esc(t.file)}${t.preview ? ' (pré-visualização: clique duas vezes para fixar)' : ''}"><span class="nm">${esc(t.file.split('/').pop())}</span><button type="button" class="x" data-close-tab="${esc(t.file)}" title="Fechar aba" aria-label="Fechar aba">×</button></div>`).join('');
  el.querySelector('.ftab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
export function closeTab(file) {
  const i = S.tabs.findIndex((t) => t.file === file);
  if (i < 0) return;
  S.tabs.splice(i, 1);
  if (file !== S.file) { renderTabs(); return; }
  const next = S.tabs[Math.min(i, S.tabs.length - 1)];
  if (next) openFile(next.file);
  else openFile(S.settings.main || projectFiles()[0], undefined, { preview: true });
}
export async function openFile(file, line, { preview = false } = {}) {
  if (!file) return;
  await flushSave();
  const r = await call('latex:read', { root: S.root, file });
  S.file = file;
  placeTab(file, preview);
  $('fileName').textContent = file;
  if (r.binary) {
    const ext = file.split('.').pop().toLowerCase();
    const prev = $('preview');
    prev.innerHTML = /^(png|jpe?g|gif|svg|bmp|webp)$/.test(ext)
      ? `<img src="${esc(r.url)}" alt="${esc(file)}">`
      : `<div class="msg"><b>${esc(file)}</b><br>Este arquivo não é editado como texto aqui.<br><br><button class="btn" data-act="openExternalFile">Abrir no programa padrão</button></div>`;
    showPane('preview');
  } else {
    S.editor.open(file, r.text);
    showPane('cm');
    S.editor.setProblems(S.problems);
    if (line) S.editor.gotoLine(line, true);
  }
  $('saveState').textContent = '';
  renderTabs();
  renderTree();
  renderOutline();
  emit('file');
}

// ---------- salvamento automático ----------
let saveTimer = 0;
let pending = null; // { file, text }
let compileTimer = 0;
export function onEdit(file, text) {
  if (!file) return;
  pinTab(file); // editar fixa a aba de pré-visualização
  pending = { file, text };
  $('saveState').textContent = 'Salvando...';
  window.api.setDirty(true);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 500);
  document.body.classList.add('pdf-stale');
  clearTimeout(renderOutline.t);
  renderOutline.t = setTimeout(renderOutline, 300);
}
export async function flushSave() {
  clearTimeout(saveTimer);
  if (!pending || !S.root) return;
  const { file, text } = pending;
  pending = null;
  try {
    await call('latex:write', { root: S.root, file, text });
    if (!pending) { $('saveState').textContent = 'Todas as alterações foram salvas'; window.api.setDirty(false); }
  } catch (e) {
    $('saveState').textContent = 'Erro ao salvar';
    alertBox('Salvar', e.message);
    return;
  }
  if (/\.(tex|bib|sty|cls)$/i.test(file)) {
    clearTimeout(refreshSymbols.t);
    refreshSymbols.t = setTimeout(refreshSymbols, 1500);
  }
  if (S.settings.autoCompile) {
    clearTimeout(compileTimer);
    compileTimer = setTimeout(compile, 1500);
  }
  emit('saved');
}
export async function refreshSymbols() {
  if (!S.root) return;
  try { S.symbols = await call('latex:symbols', { root: S.root }); } catch { /* ignora */ }
}

// SyncTeX precisa do programa synctex (TeX Live/MiKTeX); com o Tectonic embutido os botões ficam desativados
function setSyncAvailable(ok) {
  document.querySelectorAll('[data-act="syncToPdf"], [data-act="syncToCode"]').forEach((b) => {
    if (!b.dataset.title) b.dataset.title = b.title;
    b.disabled = !ok;
    b.title = ok ? b.dataset.title : 'Indisponível com o compilador embutido (Tectonic). Instale o MiKTeX ou o TeX Live para usar o SyncTeX.';
  });
}

// ---------- compilação ----------
let again = false;
export async function compile() {
  if (!S.root) return;
  if (S.compiling) { again = true; return; }
  await flushSave();
  if (!S.settings.main) {
    S.problems = [{ type: 'error', file: null, line: null, message: 'Nenhum documento principal encontrado. Crie um arquivo .tex com \\documentclass ou escolha um em Compilar > Documento principal.' }];
    renderLogs();
    return;
  }
  S.compiling = true;
  document.body.classList.add('compiling');
  $('compileLabel').textContent = 'Compilando...';
  const root = S.root;
  let info = null;
  try {
    info = await call('latex:engine-info', { engine: S.settings.engine }).catch(() => null);
    if (info && info.kind === 'tectonic' && info.firstUse) $('compileLabel').textContent = 'Baixando pacotes LaTeX (só na primeira vez)…';
    const r = await call('latex:compile', { root, main: S.settings.main, engine: S.settings.engine, halt: S.settings.haltOnError, links: S.settings.links || 'off' });
    if (S.root !== root) return; // outro projeto foi aberto enquanto compilava
    (S.compileLog ||= []).push({ at: Date.now(), errors: r.problems.filter((p) => p.type === 'error').length, pdf: !!r.pdfData, seconds: r.seconds });
    S.lastCompile = r;
    setSyncAvailable(!info || info.synctex);
    S.problems = r.problems;
    if (r.pdfData) {
      // o que está no visualizador (o pdf.js toma posse dos bytes: guarda só caminho e tamanho para apresentar)
      S.shownPdf = { path: r.pdf, size: r.pdfData.length, root };
      await S.pdf.load(r.pdfData);
      document.body.classList.add('has-pdf');
      document.body.classList.remove('pdf-stale');
    }
    S.editor.setProblems(S.problems);
    renderLogs();
    const errs = r.problems.filter((p) => p.type === 'error').length;
    if (!r.pdfData) toggleLogs(true); // sem PDF: mostra o motivo
    if (errs) flash(`${errs} erro(s) na compilação`);
  } catch (e) {
    if (S.root === root) {
      S.problems = [{ type: 'error', file: null, line: null, message: e.message }];
      renderLogs();
      toggleLogs(true);
    }
  } finally {
    S.compiling = false;
    document.body.classList.remove('compiling');
    $('compileLabel').textContent = 'Recompilar';
    emit('compiled');
    if (again) { again = false; compile(); }
  }
}

// ---------- logs ----------
export function toggleLogs(show) {
  const v = show ?? $('logView').hidden;
  $('logView').hidden = !v;
  $('pdfView').hidden = v;
  document.querySelector('#titlebar .logs-btn').classList.toggle('on', v);
  if (!v && !document.activeElement?.closest?.('#cm') && (!document.activeElement || document.activeElement === document.body || $('logView').contains(document.activeElement))) S.editor?.view?.focus(); // o botão Fechar some: o foco volta ao editor
}
export function renderLogs() {
  const errs = S.problems.filter((p) => p.type === 'error');
  const warns = S.problems.filter((p) => p.type === 'warning');
  const boxes = S.problems.filter((p) => p.type === 'typesetting');
  $('badgeErr').hidden = !errs.length;
  $('badgeErr').textContent = errs.length;
  $('badgeWarn').hidden = !warns.length;
  $('badgeWarn').textContent = warns.length;
  const r = S.lastCompile;
  $('sbCompile').textContent = errs.length ? `${errs.length} erro(s), ${warns.length} aviso(s)` : r ? `Compilado em ${String(r.seconds).replace('.', ',')} s${warns.length ? ` · ${warns.length} aviso(s)` : ''}${r.engine === 'tectonic' ? ' · Tectonic (embutido)' : ''}` : '';
  const card = (p, i) => `<div class="log-card ${p.type}" data-problem="${i}">
    <div class="where">${p.file ? esc(p.file) : 'Documento'}${p.line ? `, linha ${p.line}` : ''}</div>
    <div>${esc(p.message)}</div>${p.context ? `<div class="ctx">${esc(p.context)}</div>` : ''}</div>`;
  const all = [...errs, ...warns, ...boxes];
  $('logView').innerHTML = `<div class="log-head"><b>Logs e saída</b><span>
      <button class="btn" data-act="logs" title="Fechar os logs (Esc)">Fechar</button>
      ${errs.length ? '<button class="btn log-fix" data-act="claudeFix"><i data-icon="claude"></i>Corrigir com o Claude</button>' : ''}
      <button class="btn" data-act="clean">Limpar arquivos auxiliares</button>
      <button class="btn" data-act="toggleRaw">Log bruto</button></span></div>
    ${!all.length && r ? '<div class="log-ok">✓ Nenhum erro ou aviso.</div>' : ''}
    ${all.map((p) => card(p, S.problems.indexOf(p))).join('')}
    <pre id="rawLog" hidden>${esc(r ? r.log : '')}</pre>`;
  hydrateIcons($('logView'));
}
export function gotoProblem(i) {
  const p = S.problems[i];
  if (!p) return;
  if (p.file && p.line) openFile(p.file, p.line);
  else if (p.line && S.file) S.editor.gotoLine(p.line, true);
}

// ---------- estrutura do arquivo ----------
const LEVEL = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5 };
export function renderOutline() {
  const el = $('outline');
  if (!S.file || !/\.tex$/i.test(S.file)) { el.innerHTML = '<div class="empty">Abra um arquivo .tex para ver as seções.</div>'; return; }
  const lines = S.editor.text().split('\n');
  const items = [];
  // título entre chaves, aceitando chaves aninhadas (\section{\textbf{X}}); comandos viram só o texto
  const title = (s, from) => {
    let depth = 0;
    for (let k = from; k < s.length; k++) {
      if (s[k] === '{') depth++;
      else if (s[k] === '}' && --depth === 0) return s.slice(from + 1, k);
    }
    return s.slice(from + 1);
  };
  lines.forEach((l, i) => {
    const m = l.match(/^[^%]*?\\(part|chapter|section|subsection|subsubsection|paragraph)(\*?)\s*(?:\[[^\]]*\])?(?=\{)/);
    if (!m) return;
    const text = title(l, m[0].length).replace(/\\[a-zA-Z@]+\*?\s*/g, '').replace(/[{}]/g, '').trim();
    items.push({ level: LEVEL[m[1]], text: text || '(sem título)', line: i + 1 });
  });
  const min = Math.min(...items.map((x) => x.level), 9);
  el.innerHTML = items.length
    ? items.map((x) => `<button class="ti" data-line="${x.line}" style="padding-left:${8 + (x.level - min) * 14}px"><span class="nm">${esc(x.text)}</span></button>`).join('')
    : '<div class="empty">Nenhuma seção encontrada. Use \\section{...} para organizar o texto.</div>';
}

// ---------- configurações (compilador, documento principal...) ----------
export function syncSettingsUI() {
  const tex = projectFiles().filter((f) => /\.tex$/i.test(f));
  $('mainFile').innerHTML = (S.settings.main ? '' : '<option value="">(nenhum)</option>') + tex.map((f) => `<option ${f === S.settings.main ? 'selected' : ''}>${esc(f)}</option>`).join('');
  $('engine').value = S.settings.engine;
  $('haltOnError').checked = !!S.settings.haltOnError;
  $('pdfLinks').value = S.settings.links || 'off';
  $('autoCompile2').checked = !!S.settings.autoCompile;
  $('autoCompile').setAttribute('aria-checked', String(!!S.settings.autoCompile));
  $('sbMain').textContent = S.settings.main ? `Principal: ${S.settings.main}` : 'Sem documento principal';
  $('sbEngine').textContent = ENGINE_NAMES[S.settings.engine];
}
export async function setSettings(patch) {
  S.settings = await call('latex:settings', { root: S.root, patch });
  syncSettingsUI();
  renderTree();
}

// ---------- operações de arquivo ----------
export async function newFile(dir = '') {
  dialog({
    title: 'Novo Arquivo',
    width: 380,
    body: `<div class="grid2"><span>Nome:</span><input type="text" id="nf" value="${esc(dir ? `${dir}/` : '')}capitulo.tex"></div><div class="hint">Dica: use pastas no nome, ex.: capitulos/introducao.tex</div>`,
    buttons: [
      { label: 'Criar', primary: true, run: (d) => {
        const name = d.$('#nf').value.trim().replace(/\\/g, '/');
        if (!name) return false;
        const text = /\.tex$/i.test(name) ? `\\section{${name.split('/').pop().replace(/\.tex$/i, '')}}\n\n` : '';
        call('latex:create-file', { root: S.root, file: name, text }).then(async () => {
          name.split('/').slice(0, -1).forEach((_, i, a) => S.expanded.add(a.slice(0, i + 1).join('/')));
          await refreshTree();
          openFile(name);
        }).catch((e) => alertBox('Novo Arquivo', e.message));
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
export function newFolder(dir = '') {
  dialog({
    title: 'Nova Pasta',
    width: 360,
    body: `<div class="grid2"><span>Nome:</span><input type="text" id="nd" value="${esc(dir ? `${dir}/` : '')}imagens"></div>`,
    buttons: [
      { label: 'Criar', primary: true, run: (d) => {
        const name = d.$('#nd').value.trim().replace(/\\/g, '/');
        call('latex:create-dir', { root: S.root, dir: name }).then(() => { S.expanded.add(name); refreshTree(); }).catch((e) => alertBox('Nova Pasta', e.message));
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
export function renameItem(path) {
  dialog({
    title: 'Renomear',
    width: 380,
    body: `<div class="grid2"><span>Novo nome:</span><input type="text" id="rn" value="${esc(path)}"></div>`,
    buttons: [
      { label: 'Renomear', primary: true, run: (d) => {
        const to = d.$('#rn').value.trim().replace(/\\/g, '/');
        if (!to || to === path) return;
        call('latex:rename', { root: S.root, from: path, to }).then(async () => {
          S.editor.forget(path);
          const keep = S.tabs.find((t) => t.file === path);
          dropTabs(path);
          if (S.settings.main === path) await setSettings({ main: to });
          await refreshTree();
          if (S.file === path) openFile(to, undefined, { preview: !!keep?.preview });
        }).catch((e) => alertBox('Renomear', e.message));
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
export function deleteItem(path) {
  dialog({
    title: 'Excluir',
    width: 400,
    body: `<div style="line-height:1.5">Mover <b>${esc(path)}</b> para a Lixeira?</div>`,
    buttons: [
      { label: 'Excluir', primary: true, run: () => {
        call('latex:delete', { root: S.root, file: path }).then(async () => {
          S.editor.forget(path);
          dropTabs(path);
          await refreshTree();
          // o documento principal foi para a Lixeira: escolhe outro .tex (ou nenhum)
          const main = S.settings.main;
          if (main && (main === path || main.startsWith(`${path}/`))) await setSettings({ main: projectFiles().find((f) => /\.tex$/i.test(f)) || null });
          if (S.file === path || (S.file && S.file.startsWith(`${path}/`))) openFile(S.settings.main || projectFiles()[0]);
        }).catch((e) => alertBox('Excluir', e.message));
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
export async function upload(dir = '') {
  const done = await call('latex:upload', { root: S.root, dir });
  if (done.length) { if (dir) S.expanded.add(dir); await refreshTree(); flash(`${done.length} arquivo(s) enviado(s)`); }
}

// ---------- ligação com o DOM ----------
let dragPath = null;
export function initProjectUI() {
  const tree = $('tree');
  tree.addEventListener('click', (e) => {
    const b = e.target.closest('.ti');
    if (!b) return;
    if (b.dataset.type === 'dir') {
      if (S.expanded.has(b.dataset.path)) S.expanded.delete(b.dataset.path); else S.expanded.add(b.dataset.path);
      renderTree();
    } else openFile(b.dataset.path, undefined, { preview: true });
  });
  tree.addEventListener('dblclick', (e) => {
    const b = e.target.closest('.ti');
    if (b && b.dataset.type !== 'dir') openFile(b.dataset.path); // duplo clique: aba permanente
  });
  $('fileTabs').addEventListener('click', (e) => {
    const x = e.target.closest('[data-close-tab]');
    if (x) { closeTab(x.dataset.closeTab); return; }
    const t = e.target.closest('.ftab');
    if (t && t.dataset.file !== S.file) openFile(t.dataset.file, undefined, { preview: !!S.tabs.find((y) => y.file === t.dataset.file)?.preview });
  });
  $('fileTabs').addEventListener('dblclick', (e) => { const t = e.target.closest('.ftab'); if (t) pinTab(t.dataset.file); });
  $('fileTabs').addEventListener('auxclick', (e) => { const t = e.target.closest('.ftab'); if (t && e.button === 1) closeTab(t.dataset.file); });
  tree.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('.ti');
    e.preventDefault();
    e.stopPropagation();
    window.__ctxHandled = Date.now();
    const p = b ? b.dataset.path : '';
    const isDir = b && b.dataset.type === 'dir';
    const dir = isDir ? p : p.split('/').slice(0, -1).join('/');
    menu(null, [
      { label: 'Novo Arquivo...', icon: 'newDoc', run: () => newFile(dir) },
      { label: 'Nova Pasta...', icon: 'open', run: () => newFolder(dir) },
      { label: 'Enviar Arquivos...', icon: 'rowAbove', run: () => upload(dir) },
      b && '-',
      b && !isDir && /\.tex$/i.test(p) && { label: 'Definir como Documento Principal', checked: S.settings.main === p, run: () => setSettings({ main: p }).then(compile) },
      b && { label: 'Renomear...', run: () => renameItem(p) },
      b && { label: 'Excluir', icon: 'deleteTable', run: () => deleteItem(p) },
      '-',
      { label: 'Mostrar Pasta do Projeto', icon: 'open', run: () => call('latex:show-folder', { root: S.root }) },
    ], { x: e.clientX, y: e.clientY });
  });
  tree.addEventListener('keydown', (e) => {
    const sel = e.target.closest?.('.ti')?.dataset.path || S.file; // o item com foco (pasta ou arquivo)
    if (e.key === 'F2' && sel) renameItem(sel);
    if (e.key === 'Delete' && sel) deleteItem(sel);
  });
  // arrastar dentro da árvore move arquivos; arrastar do Windows envia arquivos
  tree.addEventListener('dragstart', (e) => { const b = e.target.closest('.ti'); dragPath = b ? b.dataset.path : null; });
  tree.addEventListener('dragover', (e) => {
    e.preventDefault();
    tree.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
    e.target.closest('.ti[data-type="dir"]')?.classList.add('drop');
  });
  tree.addEventListener('dragleave', () => tree.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop')));
  tree.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    tree.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
    const target = e.target.closest('.ti[data-type="dir"]');
    const dir = target ? target.dataset.path : '';
    const files = [...(e.dataTransfer?.files || [])];
    try {
      if (files.length) {
        const paths = files.map((f) => window.api.pathForFile(f)).filter(Boolean);
        await call('latex:import-paths', { root: S.root, dir, paths });
        if (dir) S.expanded.add(dir);
        flash(`${paths.length} arquivo(s) enviado(s)`);
      } else if (dragPath && dragPath !== dir && !dir.startsWith(`${dragPath}/`)) {
        const to = [dir, dragPath.split('/').pop()].filter(Boolean).join('/');
        if (to !== dragPath) {
          await call('latex:rename', { root: S.root, from: dragPath, to });
          S.editor.forget(dragPath);
          dropTabs(dragPath);
          if (S.settings.main === dragPath) await setSettings({ main: to });
          if (S.file === dragPath) { S.file = to; placeTab(to, false); renderTabs(); }
        }
      }
      await refreshTree();
    } catch (err) { alertBox('Mover arquivo', err.message); }
    dragPath = null;
  });
  $('outline').addEventListener('click', (e) => { const b = e.target.closest('[data-line]'); if (b) S.editor.gotoLine(+b.dataset.line); });
  $('logView').addEventListener('click', (e) => {
    const c = e.target.closest('[data-problem]');
    if (c) gotoProblem(+c.dataset.problem);
    if (e.target.closest('[data-act="toggleRaw"]')) $('rawLog').hidden = !$('rawLog').hidden;
  });

  // painéis redimensionáveis
  document.querySelectorAll('.resizer').forEach((r) => r.addEventListener('mousedown', (e) => {
    if (e.target.closest('.sync')) return;
    e.preventDefault();
    const kind = r.dataset.resize;
    const main = $('main').getBoundingClientRect();
    const move = (ev) => {
      if (kind === 'sidebar') document.body.style.setProperty('--side', `${Math.min(500, Math.max(160, ev.clientX - main.left - 10))}px`);
      else document.body.style.setProperty('--pdfw', `${Math.min(main.width - 380, Math.max(220, main.right - ev.clientX - 10))}px`);
    };
    const up = () => {
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up);
      try { localStorage.setItem(`latex-w-${kind === 'sidebar' ? 'side' : 'pdfw'}`, document.body.style.getPropertyValue(kind === 'sidebar' ? '--side' : '--pdfw')); } catch { /* indisponível */ }
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }));
  // a divisória entre arquivos e estrutura também pode ser arrastada
  $('sbSplit').addEventListener('mousedown', (e) => {
    e.preventDefault();
    const sb = $('sidebar').getBoundingClientRect();
    const move = (ev) => { const f = Math.min(0.85, Math.max(0.15, (ev.clientY - sb.top) / sb.height)); $('tree').style.flex = `1 1 ${f * 100}%`; $('outline').style.flex = `1 1 ${(1 - f) * 100}%`; };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
  $('sbSplit').style.cursor = 'row-resize';
  $('sbSplit').style.height = '5px';
}
