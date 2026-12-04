// SHELL "LEVE": a mesma linguagem visual do shell (menu lateral, cabeçalho fino, paleta Ctrl+K, barra de ferramentas em
// cartão) para os modos que NÃO têm faixa de opções com abas (PDF e Quadro branco). Reaproveita shell.css.js e palette.js;
// cada modo monta o próprio menu lateral e fornece os comandos da paleta.
//
//   HTML: <body class="pdfmode"> (a classe "shell" é adicionada aqui); <nav id="tabs"></nav>; #titlebar com .app-icon, .tb-doc
//         (#doctitle + #saveState), <button class="cmd-field" data-shell="palette">, .tb-actions, .tb-right.
//   JS:   const rail = buildRail($('tabs'), { main: [...], bottom: [...], onSelect });  rail.setActive(id | null)
//         initLiteShell({ id, collect, onText })  -> { palette }
//   collect() devolve [{ id, label, section, kbd?, icon?, run() }]; collectButtons(raiz, secao) varre botões com título.
import { hydrateIcons } from '../icons.js';
import { createPalette } from './palette.js';
import { shellCss } from './shell.css.js';
import { homeButton, homeItem, homeCss, railKeys } from './home.js';
import { initUpdateNotice, updateCommands } from '../update/notice.js';
import { defaultAppCommands, initDefaultApp } from '../update/defaultApp.js';
import { libraryRailItem, setupLibrary, libraryCommands } from './library.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// "Salvar (Ctrl+S)" -> { label: 'Salvar', kbd: 'Ctrl+S' }
export function parseLabel(raw) {
  raw = String(raw || '').replace(/\s+/g, ' ').trim();
  const m = raw.match(/^(.*?)\s*\(([^)]*)\)/);
  if (m && /Ctrl|Shift|Alt|\bF\d|Enter|Esc|Espaço|Page|^[A-Z]$/.test(m[2])) return { label: m[1].trim(), kbd: m[2].trim() };
  return { label: raw.split(/\.\s|\s\(/)[0].trim(), kbd: '' };
}

// comandos a partir dos botões (com título) de uma região; `skip(el)` descarta; `rename(el, label)` ajusta o nome
export function collectButtons(root, section, { skip, sel = 'button[data-act], button[data-tool], button[data-menu], button[data-layout]' } = {}) {
  const out = [];
  const seen = new Set();
  for (const el of root.querySelectorAll(sel)) {
    if (skip?.(el)) continue;
    if (el.classList.contains('qd') || el.classList.contains('dd')) continue; // seta de botão dividido
    const { label, kbd } = parseLabel(el.getAttribute('aria-label') || el.title || el.textContent);
    if (!label) continue;
    const id = `${section}|${label}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const ic = el.querySelector('i[data-icon]:not(.chev)');
    out.push({ id, label, kbd, section, icon: ic?.dataset.icon, run: () => el.click() });
  }
  return out;
}

// menu lateral: logo (o .app-icon do cabeçalho) no topo, seções empilhadas e itens fixos embaixo.
//   main / bottom: [{ id, icon, label (curto), title?, menu?, act?, hidden? }]; o item "Início" (onHome) é acrescentado aqui, uma vez só  (item com `menu`/`act` vira data-menu / data-act)
//   onSelect(id) é chamado ao clicar num item com `id` (sem menu/act). palette: true acrescenta o atalho "Cores".
export function buildRail(nav, { main = [], bottom = [], onSelect, onHome, palette = true } = {}) {
  nav.classList.add('rail');
  const top = document.createElement('div'); top.className = 'rail-top';
  const m = document.createElement('div'); m.className = 'rail-main';
  const b = document.createElement('div'); b.className = 'rail-bottom';
  const logo = document.querySelector('#titlebar .app-icon');
  const goHome = () => (onHome ? onHome() : document.querySelector('[data-act="goStart"]')?.click());
  if (logo) top.appendChild(homeButton(logo, goHome));
  const mk = (it) => {
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'rail-item tab';
    if (it.id) t.dataset.tab = it.id;
    if (it.menu) t.dataset.menu = it.menu;
    if (it.act) t.dataset.act = it.act;
    t.title = it.title || it.label;
    t.innerHTML = `<i data-icon="${esc(it.icon || 'more')}"></i><span class="rl">${esc(it.label)}</span>`;
    return t;
  };
  for (const it of main) m.appendChild(mk(it));
  b.appendChild(homeItem(goHome)); // "Início": primeiro item do grupo de baixo, igual em todos os modos
  for (const it of bottom) b.appendChild(mk(it));
  b.appendChild(libraryRailItem()); // "Biblioteca": painel de referências, igual em todos os modos
  if (palette) {
    const pal = document.createElement('button');
    pal.className = 'rail-item rail-pal'; pal.type = 'button'; pal.title = 'Paleta de cores do aplicativo';
    pal.innerHTML = '<i data-icon="palette"></i><span class="rl">Cores</span>';
    pal.addEventListener('click', () => import('../paletteDialog.js').then((x) => x.openPaletteDialog()));
    b.appendChild(pal);
  }
  nav.replaceChildren(top, m, b);
  hydrateIcons(nav);
  railKeys(nav);
  nav.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t && nav.contains(t)) onSelect?.(t.dataset.tab);
  });
  return {
    setActive(id) { nav.querySelectorAll('[data-tab]').forEach((t) => { const on = t.dataset.tab === id; t.classList.toggle('active', on); t.setAttribute('aria-current', on ? 'page' : 'false'); }); },
    item: (id) => nav.querySelector(`[data-tab="${id}"]`),
  };
}

// âncora para abrir um menu suspenso ao lado de um item do menu lateral (em vez de embaixo dele)
const railAnchors = new WeakMap(); // uma âncora estável por botão: menuOpenFor(railAnchor(b)) deixa o segundo clique fechar o menu
export function railAnchor(btn) {
  let an = railAnchors.get(btn);
  if (!an) {
    an = { getBoundingClientRect: () => { const r = btn.getBoundingClientRect(); return { left: r.right + 6, right: r.right + 6, top: r.top, bottom: r.top - 2 }; }, classList: btn.classList, contains: (n) => btn.contains(n) };
    railAnchors.set(btn, an);
  }
  return an;
}

// acabamentos que só os modos sem faixa precisam (o resto vem de shell.css.js)
const B = 'html body.shell';
const liteCss = () => `
${B} .rail-item:not(.rail-pal):not([data-tab]):hover { background: color-mix(in srgb, var(--s-card) 62%, transparent); }
${B} .tb-present-split > .tb-present:only-child { border-radius: 10px; padding-right: 13px; }
${B} .tb-primary:disabled { opacity: .45; }
${B} .hd-ico:disabled { opacity: .35; }
${B} .tb-actions .hd-ico.on { background: var(--accent-soft2); color: var(--accent-dark); }
@media (max-width: 1320px) { ${B} .tb-present-split > .tb-present:only-child { padding: 0 9px; } }
`;

export function initLiteShell({ id, collect, onText, library } = {}) {
  const st = document.createElement('style');
  st.id = 'shell-style';
  st.textContent = shellCss() + liteCss() + homeCss;
  document.head.appendChild(st);
  document.body.classList.add('shell');
  document.body.dataset.shell = id || '';
  hydrateIcons(document.body);
  const palette = createPalette({ id: id || 'app', collect: () => [...collect(), ...libraryCommands(), ...updateCommands(), ...defaultAppCommands()], onText });
  initUpdateNotice();
  initDefaultApp();
  setupLibrary(library, id);
  document.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('[data-shell="palette"]')) palette.open(); });
  // Ctrl+K em captura, antes dos atalhos do modo; com a paleta aberta, só ela recebe as teclas de navegação
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopImmediatePropagation(); palette.toggle(); return; }
    if (palette.isOpen()) { if (palette.key(e)) { e.stopImmediatePropagation(); return; } if (e.ctrlKey || e.metaKey) e.stopImmediatePropagation(); }
  }, true);
  return { palette };
}
