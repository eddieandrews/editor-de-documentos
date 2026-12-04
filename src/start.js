import './theme.js';
// Tela inicial: só as ferramentas. Clicar numa ferramenta abre a tela de projetos dela (#ferramenta), com "Voltar".
import { hydrateIcons } from './icons.js';
import { esc, menu, dialog, alertBox, menuOpenFor, closeMenu } from './menu.js';
import { TOOLS, iconHtml } from './startTools.js';
import { initUpdateNotice } from './update/notice.js';
import { initDefaultApp } from './update/defaultApp.js';

const $ = (id) => document.getElementById(id);
const go = (mode, payload) => window.api.switchMode(mode, payload);
const call = (ch, arg) => window.api.call(ch, arg).catch((e) => ({ ok: false, error: String(e.message || e) }));

const h = new Date().getHours();
$('greet').textContent = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';

// ---------- ferramentas ----------
$('modes').innerHTML = TOOLS.map((t) => `<button class="mode app-${t.id}" data-tool="${t.id}" style="--tc:${t.cor}"><span class="head">${iconHtml(t)}${esc(t.nome)}</span><p>${esc(t.desc)}</p></button>`).join('');
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tool]');
  if (b) location.hash = b.dataset.tool;
  if (e.target.closest('[data-go="palette"]')) import('./paletteDialog.js').then((m) => m.openPaletteDialog());
});

// ---------- tela de projetos ----------
let tool = null;
let lastTool = null; // última ferramenta aberta (para devolver o foco ao voltar)
let items = [];
let drafts = [];
const ls = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const fmtDate = (t) => (t ? new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

async function loadItems(t) {
  let list = [];
  if (t.id === 'library') {
    try {
      list = (await window.api.library.projects()).map((p) => ({ path: p.id, name: `${p.emoji ? p.emoji + ' ' : ''}${p.name}`, dir: `${p.itemCount} ${p.itemCount === 1 ? 'referência' : 'referências'}${p.documents?.length ? ` · ${p.documents.length} ${p.documents.length === 1 ? 'documento' : 'documentos'}` : ''}`, mtime: p.modifiedAt || p.createdAt }));
    } catch { list = []; }
  } else if (t.id === 'latex') {
    const r = await call('start:latex-list');
    list = (r.ok ? r.value : []).map((p) => ({ path: p.root, name: p.name, dir: p.root.replace(/[\\/][^\\/]*$/, ''), mtime: p.mtime, canForget: p.recent }));
  } else {
    let paths;
    if (t.channel) { const r = await call(t.channel, {}); paths = (r.ok ? r.value : []).map((p) => p.path); } else paths = ls(t.store, []);
    const st = await call('start:stat', { paths });
    list = (st.ok ? st.value : []).filter((s) => s.exists).map((s) => ({ ...s, canForget: true }));
  }
  return list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
}
function loadDrafts(t) {
  const d = t.draft ? ls(t.draft, null) : null;
  if (!d) return [];
  if (t.id === 'word' ? !d.dirty : !(d.at && Date.now() - d.at < 7 * 864e5)) return [];
  return [{ name: `Recuperar: ${d.name || t.item}`, sub: 'Alterações não salvas da última sessão' }];
}

function render() {
  const q = $('pjSearch').value.trim().toLowerCase();
  const rows = items.filter((i) => !q || `${i.name} ${i.dir}`.toLowerCase().includes(q));
  const ic = iconHtml(tool);
  const rec = q ? '' : drafts.map((d) => `<div class="pj rec" data-recover="1" tabindex="0">${ic}<div class="tx"><div class="nm">${esc(d.name)}</div><small>${esc(d.sub)}</small></div></div>`).join('');
  $('pjGrid').innerHTML = rec + rows.map((i) => `<div class="pj" data-path="${esc(i.path)}" tabindex="0" title="${esc(tool.id === 'library' ? i.name : i.path)}">${ic}<div class="tx"><div class="nm">${esc(i.name)}</div><small>${esc(i.dir)}</small><small>Modificado: ${esc(fmtDate(i.mtime))}</small></div><button class="mn" data-menu="1" title="Mais opções" aria-label="Mais opções"><i data-icon="more"></i></button></div>`).join('')
    || `<div class="pj-empty">${q ? 'Nada encontrado.' : `Nenhum item recente. Use "Novo" ou "Abrir…".`}</div>`;
  hydrateIcons($('pjGrid'));
}

async function showTool(id) {
  tool = TOOLS.find((t) => t.id === id) || null;
  $('tools').hidden = !!tool;
  $('projects').hidden = !tool;
  if (!tool) {
    document.title = 'Editor';
    // ao voltar, o foco volta ao cartão da ferramenta de onde veio (ou ao primeiro)
    if (lastTool) ($('modes').querySelector(`[data-tool="${lastTool}"]`) || $('modes').querySelector('.mode'))?.focus();
    return;
  }
  lastTool = tool.id;
  document.title = `${tool.nome} - Editor`;
  $('projects').style.setProperty('--tc', tool.cor);
  $('pjTitle').innerHTML = `${iconHtml(tool)}${esc(tool.nome)}`;
  $('pjOpen').textContent = tool.abrirLabel || 'Abrir…';
  $('pjSearch').value = '';
  hydrateIcons($('pjTitle'));
  $('pjSearch').focus(); // o teclado já cai na pesquisa (e Esc volta)
  items = []; drafts = loadDrafts(tool);
  render();
  const mine = tool;
  const list = await loadItems(mine);
  if (tool !== mine) return;
  items = list;
  render();
}
window.addEventListener('hashchange', () => showTool(location.hash.slice(1)));
$('back').addEventListener('click', () => { location.hash = ''; });
// Esc: fecha o menu/diálogo (cuidam de si); na tela de projetos limpa a pesquisa e, vazia, volta às ferramentas
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !tool || $('projects').hidden || document.querySelector('#layer .menu, #layer .overlay')) return;
  if (e.target === $('pjSearch') && $('pjSearch').value) { $('pjSearch').value = ''; render(); return; }
  e.preventDefault();
  location.hash = '';
});
$('pjSearch').addEventListener('input', render);
$('pjOpen').addEventListener('click', () => go(tool.mode, tool.abrir));
$('pjNew').addEventListener('click', (e) => {
  if (tool.novo.length === 1) return go(tool.mode, tool.novo[0].payload);
  if (menuOpenFor(e.currentTarget)) return closeMenu(); // apertar de novo fecha o menu
  menu(e.currentTarget, tool.novo.map((n) => ({ label: n.label, run: () => go(tool.mode, n.payload) })));
});

// ---------- itens ----------
const find = (p) => items.find((i) => i.path === p);
const openItem = (i) => go(tool.mode, tool.openItem(i.path));
async function forget(i) {
  if (tool.store) { try { localStorage.setItem(tool.store, JSON.stringify(ls(tool.store, []).filter((x) => x !== i.path))); } catch { /* indisponível */ } }
  else await call('start:forget', { tool: tool.id, path: i.path });
  items = items.filter((x) => x !== i);
  render();
}
function askDelete(i) {
  if (tool.id === 'library') {
    dialog({
      title: 'Excluir projeto', width: 440,
      body: `<div style="line-height:1.5"><b>${esc(i.name)}</b><br>O projeto será excluído; as referências continuam na Biblioteca.</div>`,
      buttons: [
        { label: 'Excluir', primary: true, run: async () => { try { await window.api.library.removeProject({ id: i.path }); } catch (e) { alertBox('Não foi possível excluir', e.message); return; } items = items.filter((x) => x !== i); render(); } },
        { label: 'Cancelar', cancel: true },
      ],
    });
    return;
  }
  const what = tool.id === 'latex' ? 'A pasta inteira do projeto' : 'O arquivo';
  dialog({
    title: 'Excluir', width: 440,
    body: `<div style="line-height:1.5"><b>${esc(i.name)}</b><br>${what} será movido para a Lixeira.<br><small style="color:#616161">${esc(i.path)}</small></div>`,
    buttons: [
      { label: 'Excluir', primary: true, run: async () => {
        const r = await call(tool.id === 'latex' ? 'start:latex-delete' : 'start:trash', { path: i.path });
        if (!r.ok) { alertBox('Não foi possível excluir', r.error); return; }
        await forget(i);
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
function itemMenu(anchor, i, pos) {
  menu(anchor, [
    { label: 'Abrir', run: () => openItem(i) },
    tool.id === 'library' ? null : { label: 'Mostrar na pasta', run: () => call('start:reveal', { path: i.path }) },
    i.canForget ? { label: 'Remover da lista', run: () => forget(i) } : null,
    '-',
    { label: 'Excluir…', run: () => askDelete(i) },
  ], pos);
}
$('pjGrid').addEventListener('click', (e) => {
  if (e.target.closest('[data-recover]')) return go(tool.mode, { recover: true });
  const card = e.target.closest('.pj[data-path]');
  const i = card && find(card.dataset.path);
  if (!i) return;
  if (e.target.closest('[data-menu]') && menuOpenFor(e.target.closest('[data-menu]'))) closeMenu();
  else if (e.target.closest('[data-menu]')) itemMenu(e.target.closest('[data-menu]'), i);
  else openItem(i);
});
$('pjGrid').addEventListener('contextmenu', (e) => {
  const card = e.target.closest('.pj[data-path]');
  const i = card && find(card.dataset.path);
  if (i) { e.preventDefault(); itemMenu(null, i, { x: e.clientX, y: e.clientY }); }
});
$('pjGrid').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const card = e.target.closest('.pj');
  if (card?.dataset.recover) go(tool.mode, { recover: true });
  else if (card && find(card.dataset.path)) openItem(find(card.dataset.path));
});

initUpdateNotice({ mode: 'banner' });
initDefaultApp();
hydrateIcons();
showTool(location.hash.slice(1));
