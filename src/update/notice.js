// AVISO DE ATUALIZAÇÃO (compartilhado por todos os modos e pela tela inicial).
//   * pílula discreta no cabeçalho ("Nova versão X") -> popover com Novidades (Markdown simples) e os botões
//     Atualizar agora / Depois / Pular esta versão; barra de progresso durante o download;
//   * na tela inicial, um cartão no topo (mode: 'banner');
//   * "Verificar atualizações" (Ajuda e paleta Ctrl+K) mostra o resultado: atualizado / disponível / gh ausente ou sem login.
// O estado vem do processo principal (updater/updater.js) por window.api.getUpdateState / onUpdateState.
import { hydrateIcons } from '../icons.js';
import { dialog, esc } from '../menu.js';

const CSS = `
.upd-pill { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px 0 9px; border-radius: 999px; cursor: pointer; font: 600 12px/1 inherit; white-space: nowrap;
  background: var(--accent-soft2, #e8f0fe); color: var(--accent-dark, var(--accent, #1a56db)); box-shadow: inset 0 0 0 1px var(--accent-mid, rgba(0,0,0,.12)); -webkit-app-region: no-drag; }
.upd-pill:hover { background: var(--accent-soft, var(--accent-soft2, #dce8fd)); }
.upd-pill:focus-visible { outline: 2px solid var(--accent, #1a56db); outline-offset: 2px; }
.upd-pill i { width: 15px; height: 15px; }
.upd-pill .upd-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent, #1a56db); animation: upd-pulse 2s ease-in-out infinite; }
@keyframes upd-pulse { 50% { opacity: .35; } }
.upd-pop { position: fixed; z-index: 2000; width: 360px; max-width: calc(100vw - 24px); max-height: calc(100vh - 80px); display: flex; flex-direction: column; border-radius: 14px; background: var(--card, #fff); color: var(--text, #242424);
  border: 1px solid rgba(0,0,0,.12); box-shadow: 0 14px 44px rgba(0,0,0,.24); font: 13px/1.45 inherit; overflow: hidden; }
.upd-pop[hidden] { display: none; }
.upd-head { padding: 14px 16px 6px; }
.upd-head b { display: block; font-size: 15px; }
.upd-head small, .upd-sub { color: var(--muted, #616161); font-size: 12px; }
.upd-notes { padding: 4px 16px 8px; overflow: auto; min-height: 40px; }
.upd-notes h4 { margin: 10px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--accent-dark, var(--accent)); }
.upd-notes p { margin: 4px 0; }
.upd-notes ul { margin: 4px 0; padding-left: 18px; }
.upd-notes code { background: rgba(0,0,0,.06); border-radius: 4px; padding: 0 4px; font-family: Consolas, "DejaVu Sans Mono", monospace; font-size: 12px; }
.upd-notes a { color: var(--accent, #1a56db); cursor: pointer; text-decoration: underline; }
.upd-bar { margin: 4px 16px 6px; height: 8px; border-radius: 99px; background: rgba(0,0,0,.09); overflow: hidden; }
.upd-bar > i { display: block; height: 100%; width: 0; background: var(--accent, #1a56db); transition: width .25s; }
.upd-msg { margin: 0 16px 6px; color: var(--muted, #616161); font-size: 12px; }
.upd-msg.err { color: #b3261e; }
.upd-foot { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 16px 14px; align-items: center; }
.upd-foot .btn { height: 30px; padding: 0 14px; }
.upd-foot .sp { flex: 1; }
.upd-link { all: unset; cursor: pointer; font-size: 12px; color: var(--muted, #616161); text-decoration: underline; }
.upd-link:hover { color: var(--text, #242424); }
.upd-banner { margin: 0 0 16px; border-radius: 14px; background: var(--card, #fff); border: 1px solid var(--accent-mid, rgba(0,0,0,.12)); box-shadow: 0 2px 10px rgba(0,0,0,.06); }
.upd-banner[hidden] { display: none; }
.upd-banner .upd-pop { position: static; width: auto; max-width: none; max-height: 340px; border: 0; box-shadow: none; background: transparent; }
.upd-banner .upd-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
`;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escx = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ESC[c]);
const inline = (t) => escx(t)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a data-ext="$2">$1</a>');

// Markdown simples (títulos, listas, negrito, itálico, código, links https); tudo é escapado antes
export function renderMarkdown(md) {
  const out = []; let list = false;
  const close = () => { if (list) { out.push('</ul>'); list = false; } };
  for (const raw of String(md || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    let m;
    if ((m = line.match(/^#{1,6}\s+(.*)$/))) { close(); out.push(`<h4>${inline(m[1])}</h4>`); }
    else if ((m = line.match(/^\s*[-*+]\s+(.*)$/))) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!line.trim()) close();
    else { close(); out.push(`<p>${inline(line)}</p>`); }
  }
  close();
  return out.join('');
}

let st = null;
let pill = null;
let pop = null;
let banner = null;
const api = () => window.api;
const live = () => !!(api() && api().getUpdateState);
const shown = (s) => !!s && (['downloading', 'installing'].includes(s.status) || (s.status === 'available' && !s.dismissed && s.skipped !== s.version) || (s.status === 'ready' && !s.dismissed));
const GH_HELP = 'Instale o GitHub CLI e rode `gh auth login` uma vez.';

function body(s) {
  const dl = s.status === 'downloading';
  const ready = s.status === 'ready';
  const busy = dl || s.status === 'installing';
  const primary = ready ? 'Reiniciar para atualizar' : s.status === 'error' ? 'Tentar de novo' : 'Atualizar agora';
  return `<div class="upd-head"><b>Nova versão ${escx(s.version)}</b><small>Você está na versão ${escx(s.current)}${s.publishedAt ? ` · ${escx(new Date(s.publishedAt).toLocaleDateString('pt-BR'))}` : ''}</small></div>
    <div class="upd-notes">${s.notes && s.notes.trim() ? `${/^s*#+s*novidades/i.test(s.notes) ? '' : '<h4>Novidades</h4>'}${renderMarkdown(s.notes)}` : '<span class="upd-sub">Sem notas de versão.</span>'}</div>
    ${dl ? `<div class="upd-bar" role="progressbar" aria-valuenow="${s.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${s.pct}%"></i></div><div class="upd-msg">Baixando… ${s.pct}%</div>` : ''}
    ${!dl && s.message ? `<div class="upd-msg${s.status === 'error' ? ' err' : ''}">${escx(s.message)}</div>` : ''}
    <div class="upd-foot">
      <button class="btn primary" data-upd="install"${busy ? ' disabled' : ''}>${busy ? (dl ? 'Baixando…' : 'Instalando…') : primary}</button>
      <button class="btn" data-upd="later"${busy ? ' disabled' : ''}>Depois</button>
      <span class="sp"></span>
      <button class="upd-link" data-upd="skip"${busy ? ' disabled' : ''}>Pular esta versão</button>
    </div>`;
}

function pillLabel(s) {
  if (s.status === 'downloading') return `Baixando… ${s.pct}%`;
  if (s.status === 'ready') return 'Reiniciar para atualizar';
  if (s.status === 'installing') return 'Instalando…';
  return `Nova versão ${s.version}`;
}

function place() {
  if (!pop || pop.hidden || !pill) return;
  const r = pill.getBoundingClientRect();
  const w = pop.offsetWidth;
  pop.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.right - w))}px`;
  pop.style.top = `${r.bottom + 8}px`;
}
function setOpen(open) {
  if (!pop) return;
  pop.hidden = !open;
  if (open) { pop.innerHTML = body(st); place(); }
}

function render() {
  const vis = shown(st);
  if (pill) {
    pill.hidden = !vis;
    if (vis) pill.innerHTML = `<span class="upd-dot"></span><span>${escx(pillLabel(st))}</span>`;
    if (!vis) setOpen(false);
  }
  if (pop && !pop.hidden && vis) {
    // atualiza sem recriar o popover durante o download (não perde a rolagem das notas)
    const bar = pop.querySelector('.upd-bar > i');
    if (bar && st.status === 'downloading') { bar.style.width = `${st.pct}%`; const m = pop.querySelector('.upd-msg'); if (m) m.textContent = `Baixando… ${st.pct}%`; } else pop.innerHTML = body(st);
    place();
  }
  if (banner) {
    banner.hidden = !vis;
    if (vis) { const t = banner.querySelector('.upd-pop'); const bar = t.querySelector('.upd-bar > i'); if (bar && st.status === 'downloading') { bar.style.width = `${st.pct}%`; const m = t.querySelector('.upd-msg'); if (m) m.textContent = `Baixando… ${st.pct}%`; } else t.innerHTML = body(st); }
  }
}

async function act(what) {
  if (!live()) return;
  if (what === 'install') await api().downloadAndInstall();
  else if (what === 'later') { await api().postponeUpdate(); setOpen(false); }
  else if (what === 'skip') { await api().skipUpdate(st.version); setOpen(false); }
}

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const ext = t.closest('.upd-notes a[data-ext]');
    if (ext) { e.preventDefault(); api().openExternal(ext.dataset.ext); return; }
    const b = t.closest('[data-upd]');
    if (b && !b.disabled) { act(b.dataset.upd); return; }
    if (t.closest('[data-update="check"]')) { checkUpdatesUi(); return; }
    if (pill && pill.contains(t)) { setOpen(pop.hidden); return; }
    if (pop && !pop.hidden && !pop.contains(t)) setOpen(false);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop && !pop.hidden) setOpen(false); });
  window.addEventListener('resize', place);
}

function ensureStyle() {
  if (document.getElementById('upd-style')) return;
  const el = document.createElement('style');
  el.id = 'upd-style';
  el.textContent = CSS;
  document.head.appendChild(el);
}

// mode 'pill': pílula no cabeçalho (#titlebar .tb-actions); 'banner': cartão no topo da tela inicial
export async function initUpdateNotice({ mode = 'pill' } = {}) {
  if (!live() || document.getElementById('upd-style')) return;
  ensureStyle();
  wire();
  if (mode === 'banner') {
    banner = document.createElement('div');
    banner.className = 'upd-banner'; banner.hidden = true;
    banner.innerHTML = '<div class="upd-pop"></div>';
    const host = document.querySelector('.st-main') || document.body;
    host.prepend(banner);
  } else {
    const host = document.querySelector('#titlebar .tb-actions') || document.querySelector('#titlebar .tb-right');
    if (!host) return;
    pill = document.createElement('button');
    pill.type = 'button'; pill.className = 'upd-pill'; pill.hidden = true;
    pill.title = 'Há uma atualização do aplicativo';
    host.prepend(pill);
    pop = document.createElement('div');
    pop.className = 'upd-pop'; pop.hidden = true;
    pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Nova versão');
    document.body.appendChild(pop);
  }
  api().onUpdateState((s) => { st = s; render(); });
  st = await api().getUpdateState();
  render();
}

// resultado de "Verificar atualizações"
export async function checkUpdatesUi() {
  if (!live()) return;
  const s = await api().checkUpdates();
  const auto = `<label class="upd-auto"><input type="checkbox" id="updAuto"${s.autoCheck ? ' checked' : ''}> Verificar automaticamente</label>`;
  const onOpen = (d) => d.$('#updAuto')?.addEventListener('change', (e) => api().setAutoCheck(e.target.checked));
  const wrap = (html) => `<div style="max-width:420px;line-height:1.5">${html}</div>${auto}`;
  const ok = { label: 'OK', primary: true, cancel: true };
  if (s.status === 'available' || s.status === 'downloading' || s.status === 'ready') {
    dialog({
      title: 'Atualização disponível', width: 460, onOpen,
      body: wrap(`<b>Nova versão ${esc(s.version)}</b> (você está na ${esc(s.current)})<div class="upd-notes" style="max-height:220px;margin-top:6px;padding:0">${renderMarkdown(s.notes)}</div>`),
      buttons: [{ label: s.status === 'ready' ? 'Reiniciar para atualizar' : 'Atualizar agora', primary: true, run: () => { api().downloadAndInstall(); } }, { label: 'Depois', cancel: true }],
    });
  } else if (s.status === 'nogh' || s.status === 'noauth') {
    dialog({
      title: 'Verificar atualizações', width: 460, onOpen,
      body: wrap(`${s.status === 'nogh' ? 'O GitHub CLI (<code>gh</code>) não foi encontrado.' : 'O GitHub CLI não está conectado a uma conta.'}<br>${esc(GH_HELP).replace(/`([^`]+)`/g, '<code>$1</code>')}`),
      buttons: [{ label: 'Abrir página de versões', run: () => { api().openReleasePage(); return false; } }, ok],
    });
  } else if (s.status === 'error') {
    dialog({ title: 'Verificar atualizações', width: 460, onOpen, body: wrap(esc(s.message || 'Não foi possível verificar agora.')), buttons: [ok] });
  } else {
    dialog({ title: 'Verificar atualizações', width: 420, onOpen, body: wrap(`Você já está com a versão mais recente (${esc(s.current)}).`), buttons: [ok] });
  }
}

// comandos da paleta Ctrl+K
export function updateCommands(section = 'Ajuda') {
  return live() ? [{ id: 'ajuda|verificar-atualizacoes', label: 'Verificar atualizações', section, icon: 'download', keywords: 'atualizar versão update novidades', run: () => checkUpdatesUi() }] : [];
}

// botão "Atualizações" para o painel Ajuda de cada modo (antes de o shell normalizar os grupos)
export function addHelpButton(root = document) {
  if (!live()) return;
  const body = root.querySelector('.panel[data-panel="help"] .gbody:last-of-type') || root.querySelector('.panel[data-panel="help"] .gbody');
  if (!body || body.querySelector('[data-update="check"]')) return;
  const b = document.createElement('button');
  b.className = 'big'; b.type = 'button'; b.dataset.update = 'check'; b.title = 'Verificar atualizações';
  b.innerHTML = '<i data-icon="download" class="i32"></i><span>Atualizações</span>';
  body.appendChild(b);
}
