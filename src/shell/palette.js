// Paleta de comandos (Ctrl+K), compartilhada por todos os modos que usam o shell.
//   const pal = createPalette({ id: 'word', collect, onText });
//   collect() -> [{ id, label, section, kbd?, icon?, run() }]   (chamado a cada abertura: reflete o estado atual)
//   onText(q) (opcional) -> adiciona a linha "Pesquisar no documento: q" ao fim da lista.
// Busca "fuzzy" sem acentos/maiúsculas: cada palavra da consulta precisa casar (início de palavra > trecho > letras em
// ordem). Comandos usados recentemente aparecem primeiro e ganham prioridade nos empates (guardados em localStorage).
import { hydrateIcons } from '../icons.js';

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// letras em ordem, mas coladas (no máximo 1 letra de folga por letra) para não casar qualquer coisa
function subseq(hay, t) {
  let i = 0; let start = -1;
  for (let k = 0; k < hay.length; k++) {
    if (hay[k] === t[i]) { if (i === 0) start = k; if (++i === t.length) return k - start + 1 <= t.length * 2; }
  }
  return false;
}
export function scoreCommand(cmd, q) {
  const tokens = norm(q).split(/\s+/).filter(Boolean);
  if (!tokens.length) return 0;
  const hay = norm(cmd.label);
  const other = `${norm(cmd.section)} ${norm(cmd.keywords)}`;
  let s = 0;
  for (const t of tokens) {
    if (hay.startsWith(t)) s += 100;
    else if (hay.includes(` ${t}`)) s += 80;
    else if (hay.includes(t)) s += 60;
    else if (other.includes(t)) s += 30;
    else if (t.length > 2 && subseq(hay, t)) s += 12;
    else return -1;
  }
  return s - hay.length * 0.05;
}

function highlight(label, q) {
  const t = norm(q).split(/\s+/).filter(Boolean)[0];
  if (!t) return esc(label);
  const i = norm(label).indexOf(t);
  if (i < 0 || norm(label).length !== label.length) return esc(label);
  return `${esc(label.slice(0, i))}<b>${esc(label.slice(i, i + t.length))}</b>${esc(label.slice(i + t.length))}`;
}

export function createPalette({ id = 'app', collect, onText, placeholder = 'Buscar comandos...' }) {
  const KEY = `shell-recent:${id}`;
  const readRecent = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
  const pushRecent = (cid) => { try { localStorage.setItem(KEY, JSON.stringify([cid, ...readRecent().filter((x) => x !== cid)].slice(0, 8))); } catch { /* sem armazenamento */ } };

  let root = null; let input; let list; let items = []; let sel = 0; let all = []; let recent = []; let opened = false; let prevFocus = null; let lastBack = null;

  function build() {
    root = document.createElement('div');
    root.className = 'cmdk';
    root.hidden = true;
    root.innerHTML = `<div class="cmdk-box" role="dialog" aria-label="Buscar comandos"><div class="cmdk-in"><i data-icon="search"></i><input type="text" spellcheck="false" autocomplete="off" placeholder="${esc(placeholder)}"><kbd>Esc</kbd></div><div class="cmdk-list" role="listbox"></div><div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> navegar</span><span><kbd>Enter</kbd> executar</span><span><kbd>Esc</kbd> fechar</span></div></div>`;
    document.body.appendChild(root);
    hydrateIcons(root);
    input = root.querySelector('input');
    list = root.querySelector('.cmdk-list');
    input.addEventListener('input', () => render());
    root.addEventListener('mousedown', (e) => { if (e.target === root) { e.preventDefault(); close(); } else if (!e.target.closest('input')) e.preventDefault(); });
    list.addEventListener('mousemove', (e) => { const b = e.target.closest('.cmdk-it'); if (b && +b.dataset.i !== sel) setSel(+b.dataset.i, false); });
    list.addEventListener('click', (e) => { const b = e.target.closest('.cmdk-it'); if (b) exec(+b.dataset.i); });
  }

  function render() {
    const q = input.value.trim();
    let rows = [];
    let html = '';
    if (!q) {
      const rec = recent.map((r) => all.find((c) => c.id === r)).filter(Boolean);
      const rest = all.filter((c) => !rec.includes(c));
      if (rec.length) { html += '<div class="cmdk-head">Recentes</div>'; rows.push(...rec.map((c) => ({ c, head: 0 }))); }
      rows.push(...rest.map((c) => ({ c })));
    } else {
      rows = all.map((c) => {
        let s = scoreCommand(c, q);
        const r = recent.indexOf(c.id);
        if (s >= 0 && r >= 0) s += 25 - r * 2;
        return { c, s };
      }).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, 40);
    }
    items = rows.map((r) => r.c);
    let n = 0;
    const row = (c, i) => `<button class="cmdk-it" role="option" data-i="${i}">${c.icon ? `<i data-icon="${esc(c.icon)}"></i>` : '<span class="dot"></span>'}<span class="nm">${highlight(c.label, q)}</span>${c.kbd ? `<kbd>${esc(c.kbd)}</kbd>` : ''}<span class="sec">${esc(c.section)}</span></button>`;
    const recCount = !q ? recent.map((r) => all.find((c) => c.id === r)).filter(Boolean).length : 0;
    if (!q && recCount) {
      html = '<div class="cmdk-head">Recentes</div>' + items.slice(0, recCount).map((c) => row(c, n++)).join('') + '<div class="cmdk-head">Todos os comandos</div>' + items.slice(recCount).map((c) => row(c, n++)).join('');
    } else {
      html = items.map((c) => row(c, n++)).join('');
    }
    if (q && onText) {
      items.push({ text: q });
      html += `<div class="cmdk-head">No documento</div><button class="cmdk-it" role="option" data-i="${n}"><i data-icon="find"></i><span class="nm">Pesquisar no documento: <b>${esc(q)}</b></span><span class="sec">Texto</span></button>`;
    }
    if (!items.length) html = '<div class="cmdk-empty">Nenhum comando encontrado.</div>';
    list.innerHTML = html;
    hydrateIcons(list);
    sel = 0;
    setSel(0);
  }

  function setSel(i, scroll = true) {
    const els = list.querySelectorAll('.cmdk-it');
    if (!els.length) return;
    sel = (i + els.length) % els.length;
    els.forEach((e, k) => { e.classList.toggle('on', k === sel); e.setAttribute('aria-selected', k === sel); });
    if (scroll) els[sel].scrollIntoView({ block: 'nearest' });
  }

  function exec(i) {
    const c = items[i];
    if (!c) return;
    const q = input.value.trim();
    close(false); // o comando cuida do foco (restaurar antes apagaria marcas pendentes como o itálico sem seleção)
    const settle = () => setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || a.closest?.('.cmdk')) lastBack?.focus?.(); }, 80);
    if (c.text) { onText(c.text); settle(); return; }
    pushRecent(c.id);
    // espera a paleta sumir antes de rodar (menus se ancoram no botão); depois garante que o foco não ficou no vazio
    setTimeout(() => { c.run(); settle(); }, 30);
    void q;
  }

  function open() {
    if (!root) build();
    all = collect();
    recent = readRecent();
    prevFocus = document.activeElement;
    opened = true;
    root.hidden = false;
    input.value = '';
    render();
    input.focus();
  }
  function close(restore = true) {
    if (!opened) return;
    opened = false;
    root.hidden = true;
    // devolve o foco a quem estava com ele (ou ao editor): Esc/clique fora não deixam o cursor no vazio
    const back = prevFocus && prevFocus.isConnected && prevFocus !== document.body && prevFocus.getClientRects().length ? prevFocus : document.querySelector('[data-focus-home], .ProseMirror, [contenteditable=true]');
    prevFocus = null;
    if (restore) back?.focus?.();
    else lastBack = back;
  }

  // chamada pelo shell (ouvinte de teclado em captura): devolve true se tratou a tecla
  function key(e) {
    if (!opened) return false;
    if (e.key === 'Escape') { e.preventDefault(); close(); return true; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(sel + 1); return true; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel(sel - 1); return true; }
    if (e.key === 'Enter') { e.preventDefault(); exec(sel); return true; }
    if (e.key === 'Tab') { e.preventDefault(); setSel(sel + (e.shiftKey ? -1 : 1)); return true; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); close(); return true; } // o atalho que abre (LaTeX) também fecha
    return false;
  }

  return { open, close, key, isOpen: () => opened, toggle: () => (opened ? close() : open()) };
}
