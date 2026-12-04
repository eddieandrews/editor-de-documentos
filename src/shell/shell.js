// SHELL DO APLICATIVO (visual próprio, não copia a faixa de opções do Office). Usado por todos os modos "de faixa".
//
// Estrutura que o shell monta sobre o HTML existente do modo (nenhum id/classe de ação muda):
//   * menu lateral (#tabs vira o "rail"): logo do modo no topo, seções (ícone + rótulo curto) empilhadas, guias de contexto
//     com marcador de destaque e, embaixo, Arquivo / Claude / Ajuda / Cores;
//   * cabeçalho fino (#titlebar): nome do documento editável (#doctitle) + estado (#saveState), campo central
//     "Buscar comandos (Ctrl+K)", ações à direita (desfazer/refazer/salvar, Salvamento Automático, Claude, Apresentar, Exportar);
//   * barra de ferramentas (#ribbon): UMA linha em cartão flutuante com os comandos da seção ativa; os grupos
//     (.group) são separados por divisores finos, sem legenda (o nome vira dica) e o que não cabe vai para "Mais";
//   * gaveta "Arquivo" (#backstage) deslizando da esquerda sobre um véu, em vez de tela cheia;
//   * barra de status discreta (zoom compacto à direita);
//   * paleta de comandos (Ctrl+K) que varre todos os botões das seções do modo (src/shell/palette.js).
//
// COMO UM MODO ADOTA (um init + pequenos ajustes de marcação):
//   1. HTML: <body class="shell">; <nav id="tabs"> com <button class="tab" data-tab="x" data-rail-icon="nomeDoIcone"
//      data-short="Rótulo curto" [data-pos="bottom"] [class="ctx" + hidden]> (o texto do botão é o nome completo/dica);
//      guias de contexto: class="tab ctx" hidden. Painéis: #ribbon > .panel[data-panel="x"] > .group > .gbody (como antes;
//      <div class="glabel"> vira dica do grupo e seus .launcher viram botões no fim do grupo).
//      Cabeçalho: .tb-doc (#doctitle contenteditable + #saveState), <button class="cmd-field" data-shell="palette">,
//      .tb-actions (… .tb-present-split, .tb-primary), .tb-right (espaço dos botões nativos da janela).
//      Barra de status: como no Documentos (#statusbar com .zoom compacto). Gaveta: #backstage > .bs-nav + .bs-content (inalterado).
//   2. JS (depois de montar o editor e ANTES de ligar os atalhos globais do modo, para o Ctrl+K vir primeiro):
//        import { initShell, select } from './shell/shell.js';
//        initShell({ id: 'word', defaultTab: 'text', onFile: () => openBackstage('home'),
//                    onSearchText: (q) => ..., extraCommands: () => [{ id, label, section, run }] });
//      Troque de seção com select('x') (não mexa em .active à mão). Mostrar/esconder guia de contexto: tab.hidden = true/false.
//      Se um script mexer nos grupos depois (ex.: recriar um .group), chame refresh().
//   3. Overflow, tooltips, divisores e a paleta são automáticos. A paleta coleta os comandos de button[data-act],
//      button[data-menu], checkboxes, caixas numéricas/combos e selects de todas as seções visíveis (título = nome do comando;
//      "(Ctrl+X)" no título vira o atalho exibido).
//   4. CSS: src/shell/shell.css.js é injetado aqui (funciona nas duas paletas; só usa variáveis --accent*, --chrome, --card...).
import { hydrateIcons } from '../icons.js';
import { createPalette } from './palette.js';
import { shellCss } from './shell.css.js';
import { homeButton, homeItem, homeCss, railKeys } from './home.js';
import { initUpdateNotice, updateCommands, addHelpButton } from '../update/notice.js';
import { defaultAppCommands, addDefaultAppButton, initDefaultApp } from '../update/defaultApp.js';
import { libraryRailItem, setupLibrary, libraryCommands } from './library.js';

const $ = (id) => document.getElementById(id);
const CMD_SEL = 'button[data-act], button[data-menu], input[type=checkbox], .combo > input, .spin > input, select, button.stylepick';
let cfg = null;
let nav; let ribbon; let more; let pop; let palette; let active = null; let ro = null;

const secLabel = (tab) => (tab.querySelector('.rl')?.textContent || tab.textContent).trim();
const tabFull = (tab) => (tab.dataset.full || tab.title || secLabel(tab)).trim();
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

// última seção usada em cada modo (só cliques de verdade do usuário; nada de seleção programática)
const memKey = () => `rail-sec-${cfg.id || 'app'}`;
function remember(name) { try { localStorage.setItem(memKey(), name); } catch { /* sem armazenamento */ } }
function recalled() {
  try {
    const n = localStorage.getItem(memKey());
    const t = n && nav.querySelector(`[data-tab="${n}"]`);
    return t && !t.hidden && !t.classList.contains('ctx') && n !== (cfg.fileTab || 'file') ? n : null;
  } catch { return null; }
}

// ---------- menu lateral ----------
function buildRail() {
  nav.classList.add('rail');
  if (nav.querySelector('.rail-main')) return;
  const tabs = [...nav.querySelectorAll(':scope > .tab')];
  const top = document.createElement('div'); top.className = 'rail-top';
  const main = document.createElement('div'); main.className = 'rail-main';
  const ctx = document.createElement('div'); ctx.className = 'rail-ctx';
  const bottom = document.createElement('div'); bottom.className = 'rail-bottom';
  const logo = document.querySelector('#titlebar .app-icon');
  const goHome = () => document.querySelector('[data-act="goStart"]')?.click();
  if (logo) top.appendChild(homeButton(logo, goHome));
  for (const t of tabs) {
    const full = t.textContent.trim();
    t.dataset.full = full;
    t.title = t.title || full;
    t.type = 'button';
    t.classList.add('rail-item');
    t.innerHTML = `<i data-icon="${t.dataset.railIcon || 'more'}"></i><span class="rl">${(t.dataset.short || full).replace(/</g, '&lt;')}</span>`;
    (t.dataset.pos === 'bottom' ? bottom : t.classList.contains('ctx') ? ctx : main).appendChild(t);
  }
  bottom.prepend(homeItem(goHome)); // "Início": primeiro item do grupo de baixo, igual em todos os modos
  bottom.appendChild(libraryRailItem()); // "Biblioteca": painel de referências, igual em todos os modos
  // atalho para a paleta de cores (cada modo continua tendo "Paleta de cores" na gaveta Arquivo)
  const pal = document.createElement('button');
  pal.className = 'rail-item rail-pal'; pal.type = 'button'; pal.title = 'Paleta de cores do aplicativo';
  pal.innerHTML = '<i data-icon="palette"></i><span class="rl">Cores</span>';
  pal.addEventListener('click', () => import('../paletteDialog.js').then((m) => m.openPaletteDialog()));
  bottom.appendChild(pal);
  nav.replaceChildren(top, main, ctx, bottom);
  hydrateIcons(nav);
  railKeys(nav);
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || !nav.contains(b)) return;
    if (b.dataset.tab === (cfg.fileTab || 'file')) cfg.onFile?.('home');
    else { select(b.dataset.tab); if (e.isTrusted) remember(b.dataset.tab); }
  });
}

// ---------- grupos da barra de ferramentas ----------
function normalizeGroup(g, sec) {
  g.dataset.sec = sec;
  if (g.dataset.shell) return;
  g.dataset.shell = '1';
  const gl = g.querySelector(':scope > .glabel');
  const body = g.querySelector(':scope > .gbody') || g;
  if (gl) {
    const clone = gl.cloneNode(true);
    clone.querySelectorAll('.launcher').forEach((l) => l.remove());
    g.dataset.name = g.dataset.name || clone.textContent.trim();
    gl.querySelectorAll('.launcher').forEach((l) => { l.classList.add('sm'); body.appendChild(l); });
    gl.remove();
  }
  for (const b of g.querySelectorAll('button')) {
    for (const n of [...b.childNodes]) {
      if (n.nodeType === 3 && n.textContent.trim()) { const s = document.createElement('span'); s.className = 'lb'; s.textContent = n.textContent.trim(); n.replaceWith(s); }
    }
    b.querySelectorAll(':scope > span:not([class])').forEach((s) => s.classList.add('lb'));
    b.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
    if (!b.title && !b.classList.contains('dd')) { const t = b.textContent.replace(/\s+/g, ' ').trim(); if (t) b.title = t; }
  }
}
function normalize() {
  if (!ribbon) return;
  for (const panel of ribbon.querySelectorAll('.panel')) {
    for (const g of panel.querySelectorAll(':scope > .group')) normalizeGroup(g, panel.dataset.panel);
  }
  hydrateIcons(ribbon);
}

// ---------- overflow ("Mais") ----------
function buildMore() {
  more = document.createElement('button');
  more.className = 'more-btn'; more.type = 'button'; more.hidden = true; more.title = 'Mais comandos desta seção';
  more.innerHTML = '<i data-icon="more"></i><span>Mais</span>';
  pop = document.createElement('div');
  pop.className = 'more-pop'; pop.hidden = true;
  ribbon.append(more, pop);
  hydrateIcons(more);
  more.addEventListener('click', () => setPop(pop.hidden));
  // um comando comum escolhido no "Mais" fecha a janelinha (os que abrem menu a mantêm, o menu se ancora nela); Esc também fecha
  // um menu aberto a partir da lista leva a lista junto ao fechar (Esc, clique fora ou item escolhido): sem camada esquecida
  let popMenu = false;
  const layerEl = document.getElementById('layer');
  if (layerEl) new MutationObserver(() => {
    const open = !!layerEl.querySelector(':scope > .menu');
    if (open && pop.querySelector('.on-menu')) popMenu = true;
    else if (!open && popMenu) { popMenu = false; setPop(false); }
  }).observe(layerEl, { childList: true });
  pop.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.dataset.menu && !b.classList.contains('dd')) setTimeout(() => setPop(false), 0); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || pop.hidden || e.defaultPrevented || document.querySelector('.menu, .overlay')) return;
    e.preventDefault(); e.stopPropagation();
    const had = pop.contains(document.activeElement);
    setPop(false);
    if (had) more.focus();
  }, true);
  for (const ev of ['mousedown', 'pointerdown']) {
    document.addEventListener(ev, (e) => {
      if (!pop.hidden && !pop.contains(e.target) && !more.contains(e.target) && !e.target.closest('.menu')) setPop(false);
    }, true);
  }
  document.addEventListener('click', (e) => { if (!pop.hidden && e.target instanceof Element && e.target.closest('#layer .menu .mi, #layer .menu .swatch')) setPop(false); }, true);
}
function setPop(open) { pop.hidden = !open || !pop.children.length; more.classList.toggle('on', !pop.hidden); }
function restoreGroups() {
  for (const g of [...pop.children]) (ribbon.querySelector(`.panel[data-panel="${g.dataset.sec}"]`) || ribbon).appendChild(g);
}
export function relayout() {
  if (!ribbon || !active) return;
  restoreGroups();
  const panel = ribbon.querySelector(`.panel[data-panel="${active}"]`);
  if (!panel) return;
  more.hidden = true; pop.hidden = true; more.classList.remove('on');
  if (document.body.classList.contains('m-phone')) return; // celular: barra rolável + folha inferior, sem "Mais"
  const fits = () => panel.scrollWidth <= panel.clientWidth + 1;
  if (fits()) return;
  more.hidden = false;
  const groups = [...panel.querySelectorAll(':scope > .group')];
  while (!fits() && groups.length > 1) pop.prepend(groups.pop());
  if (!pop.children.length) more.hidden = true;
}

// ---------- seções ----------
export function select(name) {
  const tab = nav?.querySelector(`[data-tab="${name}"]`);
  if (!tab || name === (cfg.fileTab || 'file')) return;
  active = name;
  nav.querySelectorAll('[data-tab]').forEach((t) => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-current', on ? 'page' : 'false'); });
  ribbon.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === name));
  relayout();
}
export const activeSection = () => active;
export function refresh() { if (!cfg) return; normalize(); relayout(); }

// ---------- gaveta Arquivo ----------
function buildDrawer() {
  const bs = $('backstage');
  if (!bs || bs.querySelector('.bs-drawer')) return;
  const d = document.createElement('div');
  d.className = 'bs-drawer';
  d.append(...bs.children);
  bs.appendChild(d);
  const back = d.querySelector('.bs-back');
  if (back) { back.title = 'Fechar (Esc)'; back.innerHTML = '<span>Arquivo</span><span class="bs-x"><i data-icon="close"></i></span>'; hydrateIcons(back); }
  bs.addEventListener('mousedown', (e) => { if (e.target === bs) { e.preventDefault(); d.querySelector('[data-act="closeBackstage"]')?.click(); } });
}

// ---------- paleta ----------
function parseLabel(raw) {
  raw = String(raw || '').replace(/\s+/g, ' ').trim();
  const m = raw.match(/^(.*?)\s*\(([^)]*)\)/);
  if (m && /Ctrl|Shift|Alt|\bF\d|Enter/.test(m[2])) return { label: m[1].trim(), kbd: m[2].trim() };
  return { label: raw.split(/\.\s|\s\(/)[0].trim(), kbd: '' };
}
function elLabel(el) {
  if (el.matches('input[type=checkbox]')) return el.closest('label')?.textContent.replace(/\s+/g, ' ').trim() || el.title;
  if (el.matches('input, select')) {
    const l = el.closest('label');
    const txt = l ? [...l.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/[:\s]+$/g, '').trim() : '';
    const head = el.closest('.fields')?.querySelector('.fhead')?.textContent.trim();
    return [head, txt || el.title].filter(Boolean).join(': ');
  }
  return el.getAttribute('aria-label') || el.title || el.textContent;
}
function collectCommands() {
  const out = []; const seen = new Set();
  const add = (cmd) => { let id = cmd.id; for (let n = 2; seen.has(id); n++) id = `${cmd.id}#${n}`; seen.add(id); out.push({ ...cmd, id }); };
  for (const g of ribbon.querySelectorAll('.group')) {
    const tab = nav.querySelector(`[data-tab="${g.dataset.sec}"]`);
    if (!tab || tab.hidden) continue;
    const section = secLabel(tab);
    for (const el of g.querySelectorAll(CMD_SEL)) {
      if (el.classList.contains('dd') && !el.title) continue; // seta de um botão dividido: o botão principal já está na lista
      const raw = elLabel(el);
      if (!raw || !raw.trim()) continue;
      const { label, kbd } = parseLabel(raw);
      if (!label) continue;
      const ic = el.querySelector('i[data-icon]:not(.chev)');
      add({ id: `${g.dataset.sec}|${label}`, label, kbd, section, icon: ic?.dataset.icon, keywords: g.dataset.name || '', run: () => runEl(g.dataset.sec, el) });
    }
  }
  const head = document.getElementById('titlebar');
  for (const el of head?.querySelectorAll('[data-act]') || []) {
    const { label, kbd } = parseLabel(el.title || el.textContent);
    if (!label || /Mais op/.test(label)) continue;
    const ic = el.querySelector('i[data-icon]:not(.chev)');
    add({ id: `geral|${label}`, label, kbd, section: 'Geral', icon: ic?.dataset.icon, run: () => el.click() });
  }
  for (const el of $('backstage')?.querySelectorAll('.bs-nav button:not(.bs-back)') || []) {
    const label = el.textContent.replace(/\s+/g, ' ').trim();
    if (label) add({ id: `arquivo|${label}`, label, section: 'Arquivo', icon: el.querySelector('i[data-icon]')?.dataset.icon || 'shFile', run: () => { if (el.dataset.bs) cfg.onFile?.(el.dataset.bs); else el.click(); } });
  }
  for (const t of nav.querySelectorAll('[data-tab]')) {
    if (t.hidden || t.dataset.tab === (cfg.fileTab || 'file')) continue;
    add({ id: `ir|${t.dataset.tab}`, label: `Ir para ${tabFull(t)}`, section: 'Navegação', icon: t.querySelector('i[data-icon]')?.dataset.icon, run: () => select(t.dataset.tab) });
  }
  for (const c of cfg.extraCommands?.() || []) add(c);
  return out;
}
async function runEl(sec, el) {
  if (sec !== active) select(sec);
  await frame(); await frame();
  const viaPop = !el.getClientRects().length;
  if (viaPop) { setPop(true); await frame(); }
  if (el.matches('input:not([type=checkbox]), select')) { el.focus(); el.select?.(); } else el.click();
  if (viaPop && !el.dataset.menu && !el.matches('input, select')) setPop(false); // comando comum vindo do "Mais": a lista fecha
}

// ---------- início ----------
export function initShell(opts = {}) {
  if (cfg) return;
  cfg = { fileTab: 'file', defaultTab: 'text', ...opts };
  const st = document.createElement('style');
  st.id = 'shell-style';
  st.textContent = shellCss() + homeCss;
  document.head.appendChild(st);
  document.body.classList.add('shell');
  document.body.dataset.shell = cfg.id || '';
  nav = $('tabs'); ribbon = $('ribbon');
  buildRail();
  buildMore();
  addHelpButton(ribbon);
  addDefaultAppButton(ribbon);
  initDefaultApp();
  normalize();
  buildDrawer();
  hydrateIcons(document.body);
  palette = createPalette({ id: cfg.id || 'app', collect: () => [...collectCommands(), ...libraryCommands(), ...updateCommands(), ...defaultAppCommands()], onText: cfg.onSearchText });
  initUpdateNotice();
  setupLibrary(cfg.library, cfg.id);
  document.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('[data-shell="palette"]')) palette.open(); });
  // Ctrl+K em captura, antes dos atalhos do modo; com a paleta aberta, só ela recebe as teclas de navegação
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopImmediatePropagation(); palette.toggle(); return; }
    if (palette.isOpen()) { if (palette.key(e)) { e.stopImmediatePropagation(); return; } if (e.ctrlKey || e.metaKey) e.stopImmediatePropagation(); }
  }, true);
  ro = new ResizeObserver(() => relayout());
  ro.observe(ribbon);
  select(recalled() || cfg.defaultTab);
  for (const f of document.querySelectorAll('[data-shell="palette"]')) if (!f.title) f.title = 'Buscar comandos (Ctrl+K)';
  document.fonts?.ready?.then(() => relayout());
  return { palette, select, refresh };
}
export const openPalette = () => palette?.open();
