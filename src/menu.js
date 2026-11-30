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
  c.anchor?.classList.remove('on-menu');
  c.onClose?.();
}
export const menuOpenFor = (anchor) => current && current.anchor === anchor;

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
  anchor?.classList.add('on-menu');
  return el;
}

document.addEventListener('mousedown', (e) => {
  if (current && !current.el.contains(e.target) && !(current.anchor && current.anchor.contains(e.target))) closeMenu();
}, true);
window.addEventListener('blur', closeMenu);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); closeMenu(); } }, true);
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

// buttons: [{ label, primary, cancel, run }] — run() que retorna false mantém o diálogo aberto.
export function dialog({ title, body, buttons = [], onOpen, width }) {
  closeMenu();
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="dialog" role="dialog"${width ? ` style="width:${width}px"` : ''}><div class="dlg-title"><span>${esc(title)}</span><button class="x" title="Fechar"><i data-icon="close"></i></button></div><div class="dlg-body"></div><div class="dlg-foot"></div></div>`;
  const dlg = overlay.firstElementChild;
  const bodyEl = dlg.querySelector('.dlg-body');
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.appendChild(body);
  const close = () => {
    if (!overlay.isConnected) return;
    overlay.remove();
    openDialogs--;
    restoreFocus?.focus?.();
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
  hydrateIcons(overlay);
  const api = { el: dlg, body: bodyEl, close, $: (s) => dlg.querySelector(s), $$: (s) => [...dlg.querySelectorAll(s)] };
  onOpen?.(api);
  const first = bodyEl.querySelector('input:not([type=checkbox]):not([type=radio]), select, textarea');
  (first || primary)?.focus();
  if (first && first.select) first.select();
  return api;
}

export function alertBox(title, text) {
  dialog({ title, body: `<div style="max-width:420px;line-height:1.5">${esc(text)}</div>`, buttons: [{ label: 'OK', primary: true, cancel: true }] });
}
