// Primitivas de interface: menus suspensos e caixas de diálogo no estilo do Word.
import { hydrateIcons } from './icons.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const layer = () => document.getElementById('layer');

let current = null;

export function closeMenu() {
  if (!current) return;
  const c = current;
  current = null;
  c.el.remove();
  c.anchor?.classList?.remove('on-menu');
  c.onClose?.();
}
export const menuOpenFor = (anchor) => current && current.anchor === anchor;
export const menuIsOpen = () => !!current;

// build(el, close) preenche o menu. Posiciona abaixo do anchor ou em (x, y).
export function openMenu(anchor, build, { x, y, onClose, className = '' } = {}) {
  closeMenu();
  const el = document.createElement('div');
  el.className = `menu ${className}`;
  el.addEventListener('mousedown', (e) => {
    if (!e.target.closest('input, textarea, select')) e.preventDefault();
  });
  build(el, closeMenu);
  layer().appendChild(el);
  hydrateIcons(el);
  const r = anchor ? anchor.getBoundingClientRect() : { left: x, right: x, top: y, bottom: y };
  let left = r.left;
  let top = r.bottom + 2;
  const mw = el.offsetWidth;
  const mh = el.offsetHeight;
  if (left + mw > innerWidth - 6) left = Math.max(6, innerWidth - mw - 6);
  if (top + mh > innerHeight - 6) top = Math.max(6, anchor ? r.top - mh - 2 : innerHeight - mh - 6);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  current = { el, anchor, onClose };
  anchor?.classList?.add('on-menu');
  return el;
}

// pointerdown também: áreas que tratam o ponteiro e cancelam o evento (grade da planilha, palco dos slides) não geram mousedown
for (const ev of ['mousedown', 'pointerdown']) {
  document.addEventListener(ev, (e) => {
    if (current && !current.el.contains(e.target) && !(current.anchor && current.anchor.contains(e.target))) closeMenu();
  }, true);
}
window.addEventListener('blur', closeMenu);
// teclado do menu aberto: Esc fecha; setas/Home/End movem o destaque (.kb) sem tirar o foco do texto; Enter/Espaço ativam;
// Tab fecha (o foco segue para o próximo controle)
const KB_SEL = 'button.mi:not(:disabled), button.swatch, .symgrid button, .gallery button, .mi:not(button)';
const kbList = () => [...current.el.querySelectorAll(KB_SEL)].filter((b) => b.getClientRects().length);
function kbMove(to) {
  const items = kbList();
  if (!items.length) return;
  const cur = items.findIndex((b) => b.classList.contains('kb'));
  const i = to === 'first' ? 0 : to === 'last' ? items.length - 1 : cur < 0 ? (to > 0 ? 0 : items.length - 1) : (cur + to + items.length) % items.length;
  items.forEach((b) => { b.classList.remove('kb'); b.removeAttribute('aria-selected'); });
  items[i].classList.add('kb');
  items[i].setAttribute('aria-selected', 'true');
  items[i].scrollIntoView?.({ block: 'nearest' });
}
document.addEventListener('keydown', (e) => {
  if (!current || e.defaultPrevented) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
  if (e.target instanceof Element && e.target.closest('input, textarea, select') && !e.target.closest('.menu')) return;
  if (e.target instanceof Element && e.target.closest('.menu input, .menu textarea, .menu select') && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const nav = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, Home: 'first', End: 'last' }[e.key];
  if (nav !== undefined) { e.preventDefault(); e.stopPropagation(); kbMove(nav); return; }
  if (e.key === 'Enter' || e.key === ' ') {
    const on = current.el.querySelector('.kb');
    if (on) { e.preventDefault(); e.stopPropagation(); on.click(); }
    return;
  }
  if (e.key === 'Tab') closeMenu();
}, true);
window.addEventListener('resize', closeMenu);

// Lista de itens: { label, sub, icon, checked, run, style, disabled } | '-' | { head }
export function fillItems(el, list, close) {
  for (const it of list) {
    if (!it) continue;
    if (it === '-') {
      el.insertAdjacentHTML('beforeend', '<div class="msep"></div>');
      continue;
    }
    if (it.head) {
      el.insertAdjacentHTML('beforeend', `<div class="mhead">${esc(it.head)}</div>`);
      continue;
    }
    const b = document.createElement('button');
    b.className = 'mi';
    b.disabled = !!it.disabled;
    if (it.disabled) b.style.opacity = '.45';
    b.innerHTML = `<span class="ck">${it.checked ? '✓' : ''}</span>${it.icon ? `<i data-icon="${it.icon}"></i>` : ''}<span class="two"><span class="lbl">${esc(it.label)}</span>${it.sub ? `<span class="sub">${esc(it.sub)}</span>` : ''}</span>`;
    if (it.style) b.querySelector('.lbl').style.cssText = it.style;
    b.addEventListener('click', () => {
      close();
      it.run?.();
    });
    el.appendChild(b);
  }
}

export const menu = (anchor, list, opts) => openMenu(anchor, (el, close) => fillItems(el, list, close), opts);

// ---------- diálogos ----------
let openDialogs = 0;
export const dialogOpen = () => openDialogs > 0;
const stack = []; // diálogos abertos (o último é o de cima): só ele recebe Esc e prende o foco
const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), [contenteditable=true], [contenteditable=plaintext-only]';
const focusables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((e) => e.tabIndex >= 0 && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
document.addEventListener('keydown', (e) => {
  const top = stack[stack.length - 1];
  if (!top || e.defaultPrevented || !top.overlay.isConnected) return;
  const t = e.target instanceof Element ? e.target : null;
  if (e.key === 'Escape') {
    if (t && t.closest('.cmdk')) return;
    e.preventDefault(); e.stopPropagation();
    (top.cancel || { click: top.close }).click();
    return;
  }
  if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
    if (t && t.closest('.cmdk')) return;
    const f = focusables(top.overlay);
    if (!f.length) { e.preventDefault(); return; }
    const a = document.activeElement;
    const inside = a && top.overlay.contains(a);
    const i = f.indexOf(a);
    if (!inside) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); return; }
    if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }
}, true);
// foco que escapa de um diálogo (clique em controle fora do véu, script) volta para dentro
document.addEventListener('focusin', (e) => {
  const top = stack[stack.length - 1];
  if (!top || !top.overlay.isConnected || !(e.target instanceof Element)) return;
  if (top.overlay.contains(e.target) || e.target.closest('.menu, .cmdk, .toast')) return;
  (focusables(top.overlay)[0] || top.overlay).focus?.();
});

// buttons: [{ label, primary, cancel, run }] — run() que retorna false mantém o diálogo aberto.
export function dialog({ title, body, buttons = [], onOpen, width }) {
  closeMenu();
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}"${width ? ` style="width:${width}px"` : ''}><div class="dlg-title"><span>${esc(title)}</span><button class="x" title="Fechar"><i data-icon="close"></i></button></div><div class="dlg-body"></div><div class="dlg-foot"></div></div>`;
  const dlg = overlay.firstElementChild;
  const bodyEl = dlg.querySelector('.dlg-body');
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.appendChild(body);
  const close = () => {
    if (!overlay.isConnected) return;
    overlay.remove();
    openDialogs--;
    const si = stack.findIndex((d) => d.overlay === overlay);
    if (si >= 0) stack.splice(si, 1);
    // devolve o foco a quem abriu; se esse controle sumiu, vai para o editor (nunca fica no vazio)
    const back = restoreFocus && restoreFocus.isConnected && restoreFocus !== document.body ? restoreFocus : document.querySelector('.ProseMirror, [data-focus-home]');
    back?.focus?.();
  };
  const restoreFocus = document.activeElement;
  const foot = dlg.querySelector('.dlg-foot');
  let primary = null;
  let cancel = null;
  for (const b of buttons) {
    const el = document.createElement('button');
    el.className = `btn${b.primary ? ' primary' : ''}`;
    el.textContent = b.label;
    el.addEventListener('click', () => {
      if (b.run && b.run(api) === false) return;
      if (!b.keepOpen) close();
    });
    foot.appendChild(el);
    if (b.primary) primary = el;
    if (b.cancel) cancel = el;
  }
  if (!buttons.length) foot.remove();
  dlg.querySelector('.x').addEventListener('click', close);
  overlay.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); (cancel || { click: close }).click(); }
    if (e.key === 'Enter' && primary && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') { e.preventDefault(); primary.click(); }
  });
  layer().appendChild(overlay);
  openDialogs++;
  stack.push({ overlay, get cancel() { return cancel; }, close });
  hydrateIcons(overlay);
  const api = { el: dlg, body: bodyEl, close, $: (s) => dlg.querySelector(s), $$: (s) => [...dlg.querySelectorAll(s)] };
  onOpen?.(api);
  // primeiro campo VISÍVEL (abas escondidas não recebem foco); sem campo, o botão principal
  const first = [...bodyEl.querySelectorAll('input:not([type=checkbox]):not([type=radio]), select, textarea')].find((e) => e.getClientRects().length) || null;
  (first || primary)?.focus();
  if (first && first.select) first.select();
  return api;
}

export function alertBox(title, text) {
  dialog({ title, body: `<div style="max-width:420px;line-height:1.5">${esc(text)}</div>`, buttons: [{ label: 'OK', primary: true, cancel: true }] });
}
