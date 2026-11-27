// Edição de texto no próprio lugar (objetos `text` e `comment`) com a barra flutuante de formatação.
import { styleText } from './objdom.js';
import { clone, h, esc } from './util.js';
import { hydrateIcons } from '../icons.js';

const SWATCHES = ['#000000', '#A4133C', '#C9184A', '#E85D04', '#F2A900', '#2E7D32', '#1565C0', '#6A1B9A', '#616161', '#FFFFFF'];

export function installTextEdit(ctx, { layer }) {
  const V = ctx.view;
  let session = null;
  let bar = null;

  const readText = (tx) => tx.innerText.replace(/ /g, ' ').replace(/\n$/, '');

  function buildBar() {
    const fonts = ['Helvetica', 'Times', 'Courier', ...ctx.S.systemFonts.filter((f) => !['Helvetica', 'Times', 'Courier'].includes(f))];
    bar = h('div', { class: 'fmtbar' });
    bar.innerHTML = `
      <select class="fb-font" title="Fonte">${fonts.map((f) => `<option value="${esc(f)}">${f === 'Helvetica' ? 'Helvetica (Arial)' : f === 'Times' ? 'Times (serifa)' : f === 'Courier' ? 'Courier (mono)' : esc(f)}</option>`).join('')}</select>
      <span class="fb-size"><button data-d="-1" title="Diminuir">−</button><input class="fb-sz" type="number" min="4" max="200" step="1" title="Tamanho (pt)"><button data-d="1" title="Aumentar">+</button></span>
      <span class="fb-sep"></span>
      <button class="fb-t" data-k="bold" title="Negrito"><b>N</b></button>
      <button class="fb-t" data-k="italic" title="Itálico"><i style="font-family:serif">I</i></button>
      <button class="fb-t" data-k="underline" title="Sublinhado"><u>S</u></button>
      <span class="fb-sep"></span>
      <span class="fb-colors">${SWATCHES.slice(0, 6).map((c) => `<button class="sw" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}<label class="sw custom" title="Outra cor"><input type="color" class="fb-color"></label></span>
      <span class="fb-sep"></span>
      <button class="fb-a" data-a="left" title="Alinhar à esquerda"><i data-icon="alignLeft"></i></button>
      <button class="fb-a" data-a="center" title="Centralizar"><i data-icon="alignCenter"></i></button>
      <button class="fb-a" data-a="right" title="Alinhar à direita"><i data-icon="alignRight"></i></button>
      <span class="fb-sep"></span>
      <button class="fb-del" title="Excluir caixa de texto"><i data-icon="trash"></i></button>`;
    layer.append(bar);
    hydrateIcons(bar);
    bar.addEventListener('mousedown', (e) => { if (!e.target.closest('input, select')) e.preventDefault(); });
    const set = (k, v) => {
      if (!session) return;
      const o = ctx.getObj(session.page, session.id);
      if (!o) return;
      o[k] = v;
      if (['font', 'size', 'bold', 'italic', 'color'].includes(k)) { ctx.prefs.text = { ...(ctx.prefs.text || {}), [k]: v }; ctx.savePrefs(); }
      if (o.type === 'comment') { session.tx.style.fontSize = `${o.size || 11}px`; session.tx.style.color = o.color || '#000'; } else styleText(session.tx, o);
      grow();
      sync();
      ctx.emit('change', { kind: 'obj', page: session.page, id: session.id });
    };
    const refocus = () => session?.tx.focus();
    bar.querySelector('.fb-font').addEventListener('change', (e) => { set('font', e.target.value); refocus(); });
    bar.querySelector('.fb-sz').addEventListener('input', (e) => { const v = +e.target.value; if (v >= 4 && v <= 200) set('size', v); });
    bar.querySelector('.fb-sz').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); refocus(); } });
    bar.querySelectorAll('.fb-size button').forEach((b) => b.addEventListener('click', () => { const o = cur(); if (o) set('size', Math.max(4, Math.min(200, Math.round((o.size || 12) + +b.dataset.d)))); sync(); refocus(); }));
    bar.querySelectorAll('.fb-t').forEach((b) => b.addEventListener('click', () => { const o = cur(); if (o) set(b.dataset.k, !o[b.dataset.k]); sync(); refocus(); }));
    bar.querySelectorAll('.fb-a').forEach((b) => b.addEventListener('click', () => { set('align', b.dataset.a); sync(); refocus(); }));
    bar.querySelectorAll('.sw[data-c]').forEach((b) => b.addEventListener('click', () => { set('color', b.dataset.c); sync(); refocus(); }));
    bar.querySelector('.fb-color').addEventListener('input', (e) => set('color', e.target.value));
    bar.querySelector('.fb-color').addEventListener('change', () => refocus());
    bar.querySelector('.fb-del').addEventListener('click', () => { const s = session; if (!s) return; finish({ discard: true }); ctx.removeObj(s.page, s.id); });
    bar.addEventListener('focusout', () => setTimeout(maybeEnd, 0));
  }

  const cur = () => (session ? ctx.getObj(session.page, session.id) : null);
  function sync() {
    const o = cur();
    if (!o || !bar) return;
    const isText = o.type === 'text';
    bar.querySelector('.fb-font').value = o.font || 'Helvetica';
    bar.querySelector('.fb-font').style.display = isText ? '' : 'none';
    const sz = bar.querySelector('.fb-sz');
    if (document.activeElement !== sz) sz.value = Math.round((o.size || (isText ? 12 : 11)) * 10) / 10;
    for (const b of bar.querySelectorAll('.fb-t')) { b.classList.toggle('on', !!o[b.dataset.k]); b.style.display = isText ? '' : 'none'; }
    for (const b of bar.querySelectorAll('.fb-a')) { b.classList.toggle('on', (o.align || 'left') === b.dataset.a); b.style.display = isText ? '' : 'none'; }
    bar.querySelector('.fb-color').value = /^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : '#000000';
    for (const b of bar.querySelectorAll('.sw[data-c]')) b.classList.toggle('on', (o.color || '#000000').toLowerCase() === b.dataset.c.toLowerCase());
    place();
  }
  function place() {
    if (!bar || !session) return;
    const o = cur();
    if (!o) return;
    const c = ctx.toClient(session.page, o.x, o.y);
    if (!c) { bar.style.visibility = 'hidden'; return; }
    bar.style.visibility = '';
    const bw = bar.offsetWidth; const bh = bar.offsetHeight;
    const wrap = document.getElementById('scroller').getBoundingClientRect();
    let y = c.y - bh - 10;
    if (y < wrap.top + 4) { const c2 = ctx.toClient(session.page, o.x, o.y + o.h); y = (c2?.y ?? c.y) + 10; }
    let x = c.x;
    x = Math.max(wrap.left + 4, Math.min(x, innerWidth - bw - 8));
    y = Math.max(wrap.top + 2, Math.min(y, innerHeight - bh - 30));
    bar.style.left = `${x}px`; bar.style.top = `${y}px`;
  }
  function grow() {
    if (!session) return;
    const o = cur();
    if (!o) return;
    const { el } = session;
    el.style.height = 'auto';
    const need = Math.ceil(el.scrollHeight);
    o.h = Math.max(session.minH, need);
    el.style.height = `${o.h}px`;
  }
  const maybeEnd = () => {
    if (!session) return;
    const a = document.activeElement;
    if (session.tx === a || bar?.contains(a) || session.tx.contains(a)) return;
    finish({});
  };

  function finish({ discard = false } = {}) {
    const s = session;
    if (!s) return;
    session = null;
    V.editing = null;
    const o = ctx.getObj(s.page, s.id);
    s.tx.removeEventListener('input', s.onInput);
    s.tx.removeEventListener('keydown', s.onKey);
    s.tx.removeEventListener('blur', s.onBlur);
    document.removeEventListener('selectionchange', s.onSel);
    scroller().removeEventListener('scroll', s.onScroll);
    s.tx.contentEditable = 'false';
    s.el.classList.remove('editing');
    if (bar) bar.style.display = 'none';
    if (!o) { ctx.refreshOverlay(s.page); ctx.drawSel?.(); return; }
    if (discard) { ctx.refreshOverlay(s.page); ctx.drawSel?.(); return; }
    const text = readText(s.tx);
    o.text = text;
    grow2(o, s);
    s.el.style.height = `${o.h}px`; s.el.style.minHeight = '';
    if (s.isNew && !text.trim()) {
      ctx.removeObj(s.page, s.id, { commit: false });
      ctx.select(-1, []);
      ctx.emit('edited', { page: s.page, id: s.id, removed: true });
      return;
    }
    const changed = s.isNew || JSON.stringify([o.text, o.font, o.size, o.color, o.bold, o.italic, o.underline, o.align]) !== JSON.stringify([s.before.text, s.before.font, s.before.size, s.before.color, s.before.bold, s.before.italic, s.before.underline, s.before.align]);
    ctx.refreshOverlay(s.page);
    ctx.drawSel?.();
    ctx.emit('objs', { page: s.page, id: s.id });
    ctx.emit('change', { kind: 'obj', page: s.page, id: s.id });
    if (changed) ctx.commit(s.isNew ? 'Adicionar texto' : 'Editar texto');
    ctx.emit('edited', { page: s.page, id: s.id });
  }
  const grow2 = (o, s) => { o.h = Math.max(s.minH, Math.ceil(s.el.scrollHeight)); };
  const scroller = () => document.getElementById('scroller');

  // select: 'end' | 'all' | 'start'
  ctx.editText = (page, id, { select = 'end', isNew = false } = {}) => {
    finish({});
    const o = ctx.getObj(page, id);
    if (!o || !['text', 'comment'].includes(o.type)) return false;
    if (!bar) buildBar();
    ctx.select(page, [id]);
    const el = ctx.objEl(page, id);
    const tx = el?.querySelector('.tx');
    if (!el || !tx) return false;
    session = { page, id, isNew, before: clone(o), tx, el, minH: o.h || 0 };
    V.editing = { page, id };
    el.classList.add('editing');
    el.style.height = 'auto';
    el.style.minHeight = `${o.h}px`;
    tx.contentEditable = 'plaintext-only';
    tx.spellcheck = true;
    tx.focus();
    const sel = window.getSelection();
    const r = document.createRange();
    r.selectNodeContents(tx);
    if (select === 'all') { sel.removeAllRanges(); sel.addRange(r); } else { r.collapse(select === 'start'); sel.removeAllRanges(); sel.addRange(r); }
    session.onInput = () => {
      const oo = cur();
      if (!oo) return;
      oo.text = readText(tx);
      grow();
      ctx.drawSel?.();
      place();
      ctx.emit('change', { kind: 'obj', page, id });
    };
    session.onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); finish({}); tx.blur(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); finish({}); }
      else if ((e.ctrlKey || e.metaKey) && ['b', 'i', 'u'].includes(e.key.toLowerCase()) && o.type === 'text') {
        e.preventDefault();
        const k = { b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()];
        o[k] = !o[k]; styleText(tx, o); sync();
      }
    };
    session.onBlur = () => setTimeout(maybeEnd, 0);
    session.onSel = () => {};
    session.onScroll = () => place();
    tx.addEventListener('input', session.onInput);
    tx.addEventListener('keydown', session.onKey);
    tx.addEventListener('blur', session.onBlur);
    scroller().addEventListener('scroll', session.onScroll, { passive: true });
    bar.style.display = '';
    sync();
    grow();
    ctx.drawSel?.();
    return true;
  };
  ctx.endEdit = (opts) => finish(opts || {});
  ctx.isEditing = () => !!session;
  ctx.on('zoom', () => place());
  ctx.on('layout', () => { if (session) finish({}); });
  ctx.on('page', () => place());
}
