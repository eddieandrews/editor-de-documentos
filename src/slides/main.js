import '../theme.js';
// Modo Apresentações (no estilo do PowerPoint): miniaturas, palco, faixa de opções, arquivos .pptx,
// apresentação de slides, PDF, Google Drive e Claude.
import { hydrateIcons } from '../icons.js';
import { initCloud, cloudCall } from '../cloud.js';
import { initClaudeRibbon } from '../claude/ribbon.js';
import { initShell, select as shellSelect } from '../shell/shell.js';
import { initClaudeSlides } from '../claude/slides.js';
import { menu, openMenu, closeMenu, menuOpenFor, dialog, alertBox, esc, dialogOpen } from '../menu.js';
import {
  THEMES, LAYOUTS, SIZES, SHAPES, TRANSITIONS, ANIMATIONS, ANIM_KIND, animName, themeOf, themeById, uid, newDeck, newSlide,
  layoutElements, applyTheme, textEl, shapePath, plainText, clone, migrateAnims, hasAnims,
} from './model.js';
import { renderSlide, thumbnail, slideBg, isEmptyHtml } from './render.js';
import { createStage } from './stage.js';
import { initAnimUI, normalizeAnims } from './animui.js';
import { htmlToParas, mapRuns, mapParas, toHex } from './text.js';
import { playTransition } from './fx.js';
import { openFormulaDialog } from '../formula/editor.js';

const $ = (id) => document.getElementById(id);
// shell visual (menu lateral, cabeçalho, barra de ferramentas, gaveta Arquivo, Ctrl+K): ver src/shell/shell.js
initShell({
  id: 'slides', defaultTab: 'home',
  library: {
    kind: 'pptx', getPath: () => S.path, getTitle: () => S.name,
    insertRef: (_items, texts) => {
      const t = themeOf(deck);
      const html = texts.map((l) => `<p>${esc(l)}</p>`).join('');
      addElement(textEl({ ...center(Math.min(deck.size.w * 0.8, 640), 40 + texts.length * 44), html, font: t.fontBody, color: t.text, fontSize: 16 }));
    },
    leave: async (mode, payload) => { if (await confirmDiscard()) { window.api.setDirty(false); window.api.switchMode(mode, payload || {}); } },
  },
  onFile: (pane) => openBackstage(pane || 'home'),
  onSearchText: (q) => { lastFind = q; if (!findNext(q, false)) flash(`"${q}" não foi encontrado.`); },
});
hydrateIcons();

// ---------- estado ----------
let deck = newDeck('office');
let cur = 0;
const sel = new Set(); // elementos selecionados no slide atual
const slideSel = new Set(); // slides selecionados nas miniaturas (além do atual)
const S = { name: 'Apresentação1', path: null, dirty: false, autosave: false, view: 'normal' };
const undoStack = [];
const redoStack = [];
let clip = null; // { els } | { slides }
let focusArea = 'stage';
const prefs = (() => { try { return JSON.parse(localStorage.getItem('slides-prefs') || '{}'); } catch { return {}; } })();
const savePrefs = () => { try { localStorage.setItem('slides-prefs', JSON.stringify(prefs)); } catch { /* ignora */ } };
const slide = () => deck.slides[cur];
const elById = (id) => slide()?.elements.find((e) => e.id === id);
const selEls = () => [...sel].map(elById).filter(Boolean);
const CM = 28.3465; // pontos por centímetro

const stage = createStage({
  deck: () => deck,
  slide,
  sel,
  pushUndo: () => pushUndo(),
  dropUndo: () => { undoStack.pop(); },
  commit: () => commit(),
  selChanged: () => { stage.drawOverlay(); syncUI(); },
  editFormula: (id) => insertFormula(id),
  textInput: () => { markDirty(); clearTimeout(textInput.t); textInput.t = setTimeout(() => { updateThumb(cur); syncUI(); }, 250); },
  contextMenu: (x, y) => stageMenu(x, y),
  guides: () => $('showGuides').checked,
  badges: () => activeTab === 'animations' || !$('animPaneEl').hidden,
  selAnim: () => anim?.selAid || null,
  listLevel: (d) => listLevel(d),
});
const anim = initAnimUI({ $, deck: () => deck, slide, sel, selEls: () => selEls(), stage, act: (fn) => act(fn), flash: (m, ms) => flash(m, ms), syncUI: () => syncUI() });
function textInput() { /* guarda o temporizador da miniatura */ }

// ---------- desfazer/refazer ----------
const snap = () => ({ json: JSON.stringify({ ...deck, media: undefined }), cur, sel: [...sel] });
function pushUndo() {
  undoStack.push(snap());
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}
function restore(from, to) {
  if (stage.editing) stage.stopEdit();
  const s = from.pop();
  if (!s) return;
  to.push(snap());
  const media = deck.media;
  deck = JSON.parse(s.json);
  deck.media = media;
  cur = Math.min(s.cur, deck.slides.length - 1);
  sel.clear(); s.sel.forEach((i) => sel.add(i));
  slideSel.clear();
  markDirty();
  renderAll();
}
const undo = () => restore(undoStack, redoStack);
const redo = () => restore(redoStack, undoStack);
// toda alteração passa por aqui
function act(fn) {
  if (stage.editing) stage.stopEdit();
  pushUndo();
  try { fn(); } catch (e) { undoStack.pop(); alertBox('Apresentações', e.message); }
  commit();
}
function commit() {
  markDirty();
  if (cur >= deck.slides.length) cur = deck.slides.length - 1;
  normalizeAnims(slide());
  for (const id of [...sel]) if (!elById(id)) sel.delete(id);
  renderThumbs();
  if (!stage.editing) stage.render(); else stage.drawOverlay();
  if (S.view === 'sorter') renderSorter();
  syncUI();
}
function renderAll() {
  renderThumbs();
  stage.render();
  if (S.view === 'sorter') renderSorter();
  renderGalleries();
  syncUI();
}

// ---------- miniaturas ----------
const THUMB_W = 150;
function thumbItem(i, width) {
  const s = deck.slides[i];
  const d = document.createElement('div');
  d.className = `th${i === cur ? ' sel' : ''}${slideSel.has(i) && i !== cur ? ' sel multi' : ''}${s.hidden ? ' hiddenSlide' : ''}`;
  d.dataset.i = i;
  const anims = hasAnims(s) || (s.transition && s.transition.type !== 'none');
  d.innerHTML = `<div class="n">${i + 1}${anims ? '<span class="star" title="Tem transição ou animação">★</span>' : ''}</div><div class="box"></div>`;
  d.querySelector('.box').appendChild(thumbnail(s, deck, width));
  return d;
}
function renderThumbs() {
  const t = $('thumbs');
  const top = t.scrollTop;
  t.innerHTML = '';
  deck.slides.forEach((_, i) => t.appendChild(thumbItem(i, THUMB_W)));
  t.scrollTop = top;
  t.querySelector('.th.sel')?.scrollIntoView({ block: 'nearest' });
}
function updateThumb(i) {
  const old = $('thumbs').querySelector(`.th[data-i="${i}"]`);
  if (old) old.replaceWith(thumbItem(i, THUMB_W));
  if (S.view === 'sorter') { const o = $('sorter').querySelector(`.th[data-i="${i}"]`); if (o) o.replaceWith(thumbItem(i, 220)); }
}
function renderSorter() {
  const s = $('sorter');
  s.innerHTML = '';
  deck.slides.forEach((_, i) => s.appendChild(thumbItem(i, 220)));
}
function goTo(i, { keepSel = false } = {}) {
  if (stage.editing) stage.stopEdit();
  i = Math.max(0, Math.min(deck.slides.length - 1, i));
  if (!keepSel) slideSel.clear();
  if (i === cur && stage.editing === null && $('canvas').firstChild) { renderThumbs(); syncUI(); return; }
  cur = i;
  sel.clear();
  renderThumbs();
  stage.render();
  if (S.view === 'sorter') renderSorter();
  syncUI();
}
const selectedSlides = () => [...new Set([cur, ...slideSel])].sort((a, b) => a - b);
// clique, Ctrl/Shift+clique e arrastar para reordenar (miniaturas e Classificação de Slides)
function thumbsPointer(container) {
  let drag = null;
  container.addEventListener('pointerdown', (e) => {
    const th = e.target.closest('.th');
    focusArea = 'thumbs';
    container.focus({ preventScroll: true });
    if (!th) return;
    const i = +th.dataset.i;
    if (e.button === 2) { if (i !== cur && !slideSel.has(i)) goTo(i); return; }
    if (e.ctrlKey) { if (slideSel.has(i)) slideSel.delete(i); else slideSel.add(i); renderThumbs(); if (S.view === 'sorter') renderSorter(); return; }
    if (e.shiftKey) { const a = Math.min(cur, i); const b = Math.max(cur, i); slideSel.clear(); for (let k = a; k <= b; k++) slideSel.add(k); goTo(i, { keepSel: true }); return; }
    if (!slideSel.has(i)) goTo(i); else { cur = i; stage.render(); syncUI(); }
    drag = { y: e.clientY, x: e.clientX, i, on: false, pid: e.pointerId };
  });
  container.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    if (!drag.on) { drag.on = true; container.setPointerCapture(drag.pid); }
    container.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
    const t = dropTarget(container, e);
    if (t) t.th.classList.add(t.after ? 'drop-after' : 'drop-before');
  });
  container.addEventListener('pointerup', (e) => {
    const d = drag; drag = null;
    container.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
    if (!d?.on) return;
    const t = dropTarget(container, e);
    if (!t) return;
    let to = +t.th.dataset.i + (t.after ? 1 : 0);
    const moving = selectedSlides();
    act(() => {
      const items = moving.map((k) => deck.slides[k]);
      const curSlide = slide();
      to -= moving.filter((k) => k < to).length;
      deck.slides = deck.slides.filter((_, k) => !moving.includes(k));
      deck.slides.splice(to, 0, ...items);
      cur = deck.slides.indexOf(curSlide);
      slideSel.clear(); items.forEach((s) => slideSel.add(deck.slides.indexOf(s)));
    });
  });
  container.addEventListener('dblclick', (e) => { if (container.id === 'sorter' && e.target.closest('.th')) setView('normal'); });
  container.addEventListener('contextmenu', (e) => { e.preventDefault(); thumbMenu(e.clientX, e.clientY, !!e.target.closest('.th')); });
}
function dropTarget(container, e) {
  const ths = [...container.querySelectorAll('.th')];
  const sorter = container.id === 'sorter';
  let best = null;
  for (const th of ths) {
    const r = th.getBoundingClientRect();
    const d = sorter ? Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) : Math.abs(e.clientY - (r.top + r.height / 2));
    if (!best || d < best.d) best = { th, d, after: sorter ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2 };
  }
  return best;
}
thumbsPointer($('thumbs'));
thumbsPointer($('sorter'));
$('stage').addEventListener('pointerdown', () => { focusArea = 'stage'; if (slideSel.size) { slideSel.clear(); renderThumbs(); } }, true);

// ---------- slides ----------
function addSlide(layout) {
  act(() => {
    const base = slide();
    const lay = layout || (base?.layout === 'title' ? 'content' : base?.layout === 'blank' ? 'blank' : base?.layout || 'content');
    const s = newSlide(deck, lay);
    if (base?.bg) s.bg = clone(base.bg);
    deck.slides.splice(cur + 1, 0, s);
    cur++;
    sel.clear(); slideSel.clear();
  });
}
function duplicateSlides() {
  const idx = selectedSlides();
  act(() => {
    const copies = idx.map((k) => cloneSlide(deck.slides[k]));
    const at = idx.at(-1) + 1;
    deck.slides.splice(at, 0, ...copies);
    cur = at; slideSel.clear(); sel.clear();
  });
}
function cloneSlide(s) {
  const c = clone(s);
  c.id = uid('s');
  const gmap = {};
  for (const e of c.elements) { e.id = uid(); if (e.group) e.group = gmap[e.group] ||= uid('g'); }
  return c;
}
function deleteSlides() {
  const idx = selectedSlides();
  act(() => {
    deck.slides = deck.slides.filter((_, k) => !idx.includes(k));
    if (!deck.slides.length) deck.slides.push(newSlide(deck, 'title'));
    cur = Math.min(idx[0], deck.slides.length - 1);
    slideSel.clear(); sel.clear();
  });
}
function setLayout(layout) {
  const idx = selectedSlides();
  act(() => idx.forEach((k) => relayout(deck.slides[k], layout)));
}
// troca o layout mantendo o texto dos espaços reservados (título com título, corpo com corpo)
function relayout(s, layout, reset = false) {
  const fresh = layoutElements(layout, deck);
  const oldPh = s.elements.filter((e) => e.placeholder);
  const others = s.elements.filter((e) => !e.placeholder);
  const used = new Set();
  for (const f of fresh) {
    const o = oldPh.find((e) => !used.has(e) && (e.placeholder === f.placeholder || (f.placeholder === 'body' && e.placeholder === 'subtitle') || (f.placeholder === 'subtitle' && e.placeholder === 'body')));
    if (!o) continue;
    used.add(o);
    if (!isEmptyHtml(o.html)) {
      f.html = f.placeholder === 'body' && !/<li/i.test(o.html) ? mapParas(o.html, (p) => ({ ...p, bullet: 'char' })) : f.placeholder !== 'body' && /<li/i.test(o.html) ? mapParas(o.html, (p) => ({ ...p, bullet: null, level: 0 })) : o.html;
    }
    if (!reset) { f.anims = o.anims; f.id = o.id; }
  }
  // texto que não coube em nenhum espaço novo vira caixa de texto, como no PowerPoint
  const orphans = oldPh.filter((e) => !used.has(e) && !isEmptyHtml(e.html)).map((e) => ({ ...e, placeholder: undefined }));
  s.layout = layout;
  s.elements = [...fresh, ...others, ...orphans];
}
function resetSlide() { act(() => selectedSlides().forEach((k) => relayout(deck.slides[k], deck.slides[k].layout || 'content', true))); }
function toggleHidden() { const idx = selectedSlides(); const on = !idx.every((k) => deck.slides[k].hidden); act(() => idx.forEach((k) => { deck.slides[k].hidden = on; })); }

// ---------- elementos ----------
function addElement(el, { edit = false } = {}) {
  act(() => {
    slide().elements.push(el);
    sel.clear(); sel.add(el.id);
  });
  if (edit) stage.startEdit(el.id, 'all');
}
const center = (w, h) => ({ x: Math.round((deck.size.w - w) / 2), y: Math.round((deck.size.h - h) / 2), w, h });
function insertTextBox(html = '', props = {}) {
  const t = themeOf(deck);
  const el = textEl({ ...center(320, 50), html, font: t.fontBody, color: t.text, fontSize: 18, ...props });
  addElement(el, { edit: !html });
  if (html) { stage.startEdit(el.id, 'all'); }
}
function insertWordArt() {
  const t = themeOf(deck);
  insertTextBox('<p>Seu texto aqui</p>', { ...center(560, 100), fontSize: 54, bold: true, align: 'center', color: t.accents[1], font: t.fontTitle, valign: 'middle' });
}
function insertShape(kind) {
  const t = themeOf(deck);
  if (kind === 'line' || kind === 'arrow' || kind === 'dblArrow') {
    addElement({ id: uid(), type: 'line', ...center(240, 0), rot: 0, line: { color: t.accents[0], width: 2, head: kind !== 'line' ? 'arrow' : undefined, tail: kind === 'dblArrow' ? 'arrow' : undefined } });
    return;
  }
  const sq = ['ellipse', 'star5', 'star4', 'heart', 'plus', 'octagon', 'hexagon', 'pentagon', 'diamond', 'cloud'].includes(kind);
  addElement({ id: uid(), type: 'shape', shape: kind, ...center(sq ? 150 : 200, sq ? 150 : 120), rot: 0, fill: t.accents[0], html: '', fontSize: 18, align: 'center', valign: 'middle', color: '#ffffff' });
}
async function insertImages(replace) {
  const r = await window.api.call('slides:pick-image', {});
  if (!r.ok) { alertBox('Inserir Imagem', r.error); return; }
  const files = r.value || [];
  if (!files.length) return;
  if (replace) {
    const el = selEls().find((e) => e.type === 'image');
    if (!el) return;
    const id = uid('m');
    deck.media[id] = files[0].data;
    const { w, h } = await imgSize(files[0].data);
    act(() => { el.image = id; el.natW = w; el.natH = h; el.h = Math.round(el.w * (h / w)); });
    return;
  }
  for (const f of files) await addImage(f.data);
}
async function addImage(data, at) {
  const id = uid('m');
  deck.media[id] = data;
  const nat = await imgSize(data);
  const s = Math.min(1, (deck.size.w * 0.7) / nat.w, (deck.size.h * 0.7) / nat.h);
  const w = Math.round(nat.w * s); const h = Math.round(nat.h * s);
  const box = at ? { x: at.x, y: at.y, w, h } : center(w, h);
  addElement({ id: uid(), type: 'image', image: id, ...box, rot: 0, natW: nat.w, natH: nat.h });
}
// fórmula LaTeX: imagem com a fonte guardada em el.formula (reabre no editor com duplo clique)
async function insertFormula(id) {
  const el = id ? slide().elements.find((e) => e.id === id) : null;
  const r = await openFormulaDialog(el?.formula || {});
  if (!r) return;
  const mid = uid('m');
  deck.media[mid] = r.png;
  const formula = { latex: r.latex, display: r.display, color: r.color, size: r.size, w: r.width };
  if (el) {
    const k = el.formula?.w ? el.w / el.formula.w : 1;
    act(() => { const cx = el.x + el.w / 2; const cy = el.y + el.h / 2; el.image = mid; el.natW = r.png ? r.width * 3 : el.natW; el.natH = r.height * 3; el.w = Math.round(r.width * k); el.h = Math.round(r.height * k); el.x = Math.round(cx - el.w / 2); el.y = Math.round(cy - el.h / 2); el.formula = formula; });
    return;
  }
  const w = Math.min(r.width, deck.size.w * 0.9); const h = Math.round(r.height * (w / r.width));
  addElement({ id: uid(), type: 'image', image: mid, ...center(Math.round(w), h), rot: 0, natW: r.width * 3, natH: r.height * 3, formula });
}
const imgSize = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth || 400, h: i.naturalHeight || 300 }); i.onerror = () => res({ w: 400, h: 300 }); i.src = src; });
function insertTable(rows, cols) {
  const m = deck.size.w * 0.0875 * 0.75;
  const w = deck.size.w - 2 * m;
  addElement({ id: uid(), type: 'table', x: Math.round(m), y: Math.round(deck.size.h * 0.27), w: Math.round(w), h: rows * 34, rot: 0, fontSize: 16, table: { rows: Array.from({ length: rows }, () => Array(cols).fill('')), header: true, band: true } });
}
function deleteEls() {
  if (!sel.size) return;
  act(() => { slide().elements = slide().elements.filter((e) => !sel.has(e.id)); sel.clear(); });
}
function nudge(dx, dy) {
  if (!sel.size) return;
  act(() => selEls().forEach((e) => { e.x = Math.round((e.x + dx) * 10) / 10; e.y = Math.round((e.y + dy) * 10) / 10; }));
}
function selectAll() {
  if (stage.editing) { document.execCommand('selectAll'); return; }
  if (focusArea === 'thumbs') { deck.slides.forEach((_, i) => slideSel.add(i)); renderThumbs(); return; }
  sel.clear(); slide().elements.forEach((e) => sel.add(e.id)); stage.drawOverlay(); syncUI();
}

// ---------- área de transferência ----------
function copySel(cut) {
  if (focusArea === 'thumbs' || (!sel.size && !stage.editing)) {
    clip = { slides: selectedSlides().map((k) => clone(deck.slides[k])), at: Date.now() };
    writeSys(clip.slides.map((s) => s.elements.map((e) => plainText(e.html)).filter(Boolean).join('\n')).join('\n\n'));
    if (cut) deleteSlides();
    return;
  }
  const els = selEls();
  clip = { els: clone(els), at: Date.now() };
  writeSys(els.map((e) => plainText(e.html) || (e.table ? e.table.rows.map((r) => r.map(plainText).join('\t')).join('\n') : '')).filter(Boolean).join('\n') || ' ');
  if (cut) deleteEls();
}
function writeSys(text) { clip.text = text; navigator.clipboard.writeText(text).catch(() => {}); }
function pasteClip(sysText, plain = false) {
  if (!plain && clip && (sysText === undefined || sysText === clip.text)) {
    if (clip.slides) {
      act(() => {
        const copies = clip.slides.map(cloneSlide);
        deck.slides.splice(cur + 1, 0, ...copies);
        cur += copies.length; slideSel.clear(); sel.clear();
      });
      return;
    }
    act(() => {
      sel.clear();
      const gmap = {};
      const same = clip.els.every((c) => slide().elements.some((e) => e.x === c.x && e.y === c.y && e.type === c.type));
      for (const c of clip.els) {
        const e = clone(c);
        e.id = uid();
        if (e.group) e.group = gmap[e.group] ||= uid('g');
        if (same) { e.x += 12; e.y += 12; }
        slide().elements.push(e);
        sel.add(e.id);
      }
      clip.els.forEach((c) => { if (same) { c.x += 12; c.y += 12; } });
    });
    return;
  }
  if (sysText && sysText.trim()) {
    const t = themeOf(deck);
    const html = sysText.replace(/\r/g, '').split('\n').map((l) => `<p>${esc(l) || '<br>'}</p>`).join('');
    const lines = sysText.split('\n').length;
    addElement(textEl({ ...center(Math.min(deck.size.w * 0.8, 420), Math.min(deck.size.h * 0.8, 30 + lines * 24)), html, font: t.fontBody, color: t.text }));
  }
}
document.addEventListener('copy', (e) => {
  if (stage.editing || isField(document.activeElement) || dialogOpen() || !$('backstage').hidden) return;
  e.preventDefault(); copySel(false);
});
document.addEventListener('cut', (e) => {
  if (stage.editing || isField(document.activeElement) || dialogOpen() || !$('backstage').hidden) return;
  e.preventDefault(); copySel(true);
});
document.addEventListener('paste', (e) => {
  if (stage.editing || isField(document.activeElement) || dialogOpen() || !$('backstage').hidden) return;
  e.preventDefault();
  const img = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
  const text = e.clipboardData?.getData('text/plain');
  if (img && !(clip && text === clip.text)) { const f = img.getAsFile(); const rd = new FileReader(); rd.onload = () => addImage(rd.result); rd.readAsDataURL(f); return; }
  pasteClip(text ?? undefined);
});
const isField = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
async function pasteButton() {
  if (stage.editing) { const t = await navigator.clipboard.readText().catch(() => ''); stage.editNode()?.focus(); document.execCommand('insertText', false, t); return; }
  try {
    const items = await navigator.clipboard.read();
    for (const it of items) {
      const type = it.types.find((t) => t.startsWith('image/'));
      if (type && !(clip && it.types.includes('text/plain'))) { const b = await it.getType(type); const rd = new FileReader(); rd.onload = () => addImage(rd.result); rd.readAsDataURL(b); return; }
    }
  } catch { /* sem permissão: segue com o texto */ }
  const t = await navigator.clipboard.readText().catch(() => undefined);
  pasteClip(t);
}
// arrastar imagens do Explorador para o slide
$('stage').addEventListener('dragover', (e) => { if ([...e.dataTransfer.items].some((i) => i.kind === 'file')) e.preventDefault(); });
$('stage').addEventListener('drop', (e) => {
  const files = [...e.dataTransfer.files];
  if (!files.length) return;
  e.preventDefault();
  if (files.some((f) => /\.pptx$/i.test(f.name))) { openFile(window.api.pathForFile(files.find((f) => /\.pptx$/i.test(f.name)))); return; }
  for (const f of files.filter((x) => x.type.startsWith('image/'))) { const rd = new FileReader(); rd.onload = () => addImage(rd.result); rd.readAsDataURL(f); }
});

// ---------- formatação do texto ----------
const textEls = () => selEls().filter((e) => e.type === 'text' || e.type === 'shape' || e.type === 'table');
const editingText = () => stage.editing;
function exec(cmd, val = null, css = true) {
  stage.editNode()?.focus({ preventScroll: true });
  document.execCommand('styleWithCSS', false, css);
  document.execCommand(cmd, false, val);
  afterTextEdit();
}
function afterTextEdit() { stage.syncText(); markDirty(); clearTimeout(afterTextEdit.t); afterTextEdit.t = setTimeout(() => { updateThumb(cur); syncUI(); }, 200); syncUI(); }
// aplica nas execuções de todas as caixas selecionadas (sem estar editando)
function eachText(fn) {
  const list = textEls();
  if (!list.length) return;
  act(() => list.forEach((el) => {
    if (el.type === 'table') { el.table.rows = el.table.rows.map((row) => row.map((c) => mapRuns(c, (r) => fn(r, el)))); return; }
    el.html = mapRuns(el.html, (r) => fn(r, el));
  }));
}
const runsOf = (el) => (el.type === 'table' ? el.table.rows.flat().flatMap((c) => htmlToParas(c).flatMap((p) => p.runs)) : htmlToParas(el.html).flatMap((p) => p.runs));
const allRuns = (pred) => { const r = textEls().flatMap(runsOf); return r.length > 0 && r.every(pred); };
function toggleStyle(cmd, key, elKey) {
  if (editingText()) { exec(cmd); return; }
  const list = textEls();
  if (!list.length) return;
  const on = !(list.every((e) => elKey && e[elKey]) || allRuns((r) => r[key]));
  act(() => list.forEach((el) => {
    if (elKey) el[elKey] = on;
    const f = (r) => { if (elKey) delete r[key]; else r[key] = on || undefined; return r; };
    if (el.type === 'table') el.table.rows = el.table.rows.map((row) => row.map((c) => mapRuns(c, f)));
    else el.html = mapRuns(el.html, f);
  }));
}
const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];
const nextSize = (s, d) => (d > 0 ? FONT_SIZES.find((x) => x > s) || s + 8 : [...FONT_SIZES].reverse().find((x) => x < s) || Math.max(1, s - 1));
function caretStyle() {
  const s = getSelection();
  let n = s.anchorNode;
  if (n && n.nodeType === 3) n = n.parentElement;
  return n && stage.editNode()?.contains(n) ? getComputedStyle(n) : null;
}
function setFontSize(px) {
  if (editingText()) {
    const s = getSelection();
    if (!s.rangeCount) return;
    const r = s.getRangeAt(0);
    if (r.collapsed) {
      const span = document.createElement('span');
      span.style.fontSize = `${px}px`;
      span.textContent = '​';
      r.insertNode(span);
      const nr = document.createRange(); nr.setStart(span.firstChild, 1); nr.collapse(true); s.removeAllRanges(); s.addRange(nr);
      afterTextEdit();
      return;
    }
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontSize', false, '7');
    const root = stage.editNode();
    const spans = [];
    root.querySelectorAll('font[size="7"]').forEach((f) => {
      const sp = document.createElement('span'); sp.style.fontSize = `${px}px`;
      while (f.firstChild) sp.appendChild(f.firstChild);
      f.replaceWith(sp); spans.push(sp);
      sp.querySelectorAll('[style*="font-size"]').forEach((x) => { x.style.fontSize = ''; });
    });
    if (spans.length) { const nr = document.createRange(); nr.setStartBefore(spans[0]); nr.setEndAfter(spans.at(-1)); s.removeAllRanges(); s.addRange(nr); }
    afterTextEdit();
    return;
  }
  const list = textEls();
  if (!list.length) return;
  act(() => list.forEach((el) => {
    el.fontSize = px;
    if (el.type === 'table') el.table.rows = el.table.rows.map((row) => row.map((c) => mapRuns(c, (r) => { delete r.size; return r; })));
    else el.html = mapRuns(el.html, (r) => { delete r.size; return r; });
  }));
}
function growShrink(d) {
  if (editingText()) { const cs = caretStyle(); setFontSize(nextSize(Math.round(parseFloat(cs?.fontSize || '18') * 2) / 2, d)); return; }
  eachTextScale(d);
}
function eachTextScale(d) {
  const list = textEls();
  if (!list.length) return;
  act(() => list.forEach((el) => {
    el.fontSize = nextSize(el.fontSize || 18, d);
    const f = (r) => { if (r.size) r.size = nextSize(r.size, d); return r; };
    if (el.type === 'table') el.table.rows = el.table.rows.map((row) => row.map((c) => mapRuns(c, f)));
    else el.html = mapRuns(el.html, f);
  }));
}
function setFont(f) {
  if (editingText()) { exec('fontName', f); return; }
  eachTextProp('font', f);
}
function setColor(c) {
  if (editingText()) { exec('foreColor', c); return; }
  eachTextProp('color', c);
}
function eachTextProp(key, v) {
  const list = textEls();
  if (!list.length) return;
  act(() => list.forEach((el) => {
    if (v == null) delete el[key]; else el[key] = v;
    const runKey = key === 'font' ? 'font' : key === 'color' ? 'color' : key;
    const f = (r) => { delete r[runKey]; return r; };
    if (el.type === 'table') el.table.rows = el.table.rows.map((row) => row.map((c) => mapRuns(c, f)));
    else el.html = mapRuns(el.html, f);
  }));
}
function clearFormat() {
  if (editingText()) { exec('removeFormat'); return; }
  const list = textEls();
  act(() => list.forEach((el) => {
    el.bold = false; el.italic = false;
    const f = (r) => ({ t: r.t, link: r.link });
    if (el.type === 'table') el.table.rows = el.table.rows.map((row) => row.map((c) => mapRuns(c, f)));
    else el.html = mapRuns(el.html, f);
    const t = themeOf(deck);
    if (el.type === 'text') { el.color = el.placeholder === 'title' ? t.title : t.text; el.font = el.placeholder === 'title' ? t.fontTitle : t.fontBody; }
  }));
}
function setAlign(a) {
  if (editingText()) { exec({ left: 'justifyLeft', center: 'justifyCenter', right: 'justifyRight', justify: 'justifyFull' }[a]); return; }
  const list = textEls();
  act(() => list.forEach((el) => { el.align = a; if (el.html) el.html = mapParas(el.html, (p) => ({ ...p, align: null })); }));
}
function toggleList(kind) {
  if (editingText()) { exec(kind === 'num' ? 'insertOrderedList' : 'insertUnorderedList'); return; }
  const list = textEls().filter((e) => e.type !== 'table');
  if (!list.length) return;
  const on = !list.every((el) => htmlToParas(el.html).every((p) => p.bullet === kind));
  act(() => list.forEach((el) => { el.html = mapParas(el.html || '<p><br></p>', (p) => ({ ...p, bullet: on ? kind : null })); }));
}
// nível da lista (Tab / Shift+Tab, Aumentar/Diminuir Nível)
function listLevel(d) {
  if (editingText()) {
    const root = stage.editNode();
    const s = getSelection();
    if (!root || !s.rangeCount) return;
    const r = s.getRangeAt(0);
    const lis = [...root.querySelectorAll('li')].filter((li) => r.intersectsNode(li));
    if (!lis.length) { if (d > 0) exec('insertUnorderedList'); return; }
    for (const li of lis) {
      const m = /\blv(\d)\b/.exec(li.className);
      const lv = Math.max(0, Math.min(4, (m ? +m[1] : 0) + d));
      li.className = li.className.replace(/\blv\d\b/g, '').trim();
      if (lv) li.classList.add(`lv${lv}`);
      if (!li.className) li.removeAttribute('class');
    }
    afterTextEdit();
    return;
  }
  const list = textEls().filter((e) => e.type !== 'table');
  act(() => list.forEach((el) => { el.html = mapParas(el.html, (p) => (p.bullet ? { ...p, level: Math.max(0, Math.min(4, p.level + d)) } : p)); }));
}
function changeCase(kind) {
  const conv = (t, first) => {
    if (kind === 'upper') return t.toLocaleUpperCase('pt-BR');
    if (kind === 'lower') return t.toLocaleLowerCase('pt-BR');
    if (kind === 'title') return t.toLocaleLowerCase('pt-BR').replace(/(^|[\s(“"'-])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('pt-BR'));
    if (kind === 'toggle') return [...t].map((c) => (c === c.toLocaleUpperCase('pt-BR') ? c.toLocaleLowerCase('pt-BR') : c.toLocaleUpperCase('pt-BR'))).join('');
    const low = t.toLocaleLowerCase('pt-BR');
    return first ? low.replace(/^(\s*)(\p{L})/u, (m, a, b) => a + b.toLocaleUpperCase('pt-BR')) : low;
  };
  if (editingText()) {
    const t = getSelection().toString();
    if (!t) return;
    exec('insertText', conv(t, true));
    return;
  }
  const list = textEls().filter((e) => e.type !== 'table');
  act(() => list.forEach((el) => { el.html = mapParas(el.html, (p) => ({ ...p, runs: p.runs.map((r, i) => ({ ...r, t: conv(r.t, i === 0) })) })); }));
}
function setElProp(fn) {
  const list = selEls();
  if (!list.length) return;
  act(() => list.forEach(fn));
}

// ---------- organizar ----------
function zOrder(kind) {
  const els = slide().elements;
  const chosen = els.filter((e) => sel.has(e.id));
  if (!chosen.length) return;
  act(() => {
    let rest = els.filter((e) => !sel.has(e.id));
    if (kind === 'front') slide().elements = [...rest, ...chosen];
    else if (kind === 'back') slide().elements = [...chosen, ...rest];
    else {
      const arr = [...els];
      const order = kind === 'forward' ? [...chosen].reverse() : chosen;
      for (const e of order) {
        const i = arr.indexOf(e);
        const j = kind === 'forward' ? i + 1 : i - 1;
        if (j < 0 || j >= arr.length || sel.has(arr[j].id)) continue;
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      slide().elements = arr;
    }
    rest = null;
  });
}
function align(kind) {
  const list = selEls();
  if (!list.length) return;
  const toSlide = list.length === 1;
  const x1 = toSlide ? 0 : Math.min(...list.map((e) => e.x)); const y1 = toSlide ? 0 : Math.min(...list.map((e) => e.y));
  const x2 = toSlide ? deck.size.w : Math.max(...list.map((e) => e.x + e.w)); const y2 = toSlide ? deck.size.h : Math.max(...list.map((e) => e.y + e.h));
  act(() => {
    if (kind === 'distH' || kind === 'distV') {
      const h = kind === 'distH';
      const sorted = [...list].sort((a, b) => (h ? a.x - b.x : a.y - b.y));
      const total = sorted.reduce((a, e) => a + (h ? e.w : e.h), 0);
      const span = toSlide ? (h ? deck.size.w : deck.size.h) : h ? x2 - x1 : y2 - y1;
      const gap = (span - total) / Math.max(1, sorted.length - 1 + (toSlide ? 2 : 0));
      let p = (toSlide ? gap : 0) + (h ? x1 : y1);
      for (const e of sorted) { if (h) e.x = Math.round(p); else e.y = Math.round(p); p += (h ? e.w : e.h) + gap; }
      return;
    }
    for (const e of list) {
      if (kind === 'left') e.x = x1;
      if (kind === 'center') e.x = Math.round((x1 + x2) / 2 - e.w / 2);
      if (kind === 'right') e.x = x2 - e.w;
      if (kind === 'top') e.y = y1;
      if (kind === 'middle') e.y = Math.round((y1 + y2) / 2 - e.h / 2);
      if (kind === 'bottom') e.y = y2 - e.h;
    }
  });
}
function group() { if (sel.size < 2) return; const g = uid('g'); setElProp((e) => { e.group = g; }); }
function ungroup() { setElProp((e) => { delete e.group; }); }
const arrangeItems = () => [
  { head: 'Ordenar Objetos' },
  { label: 'Trazer para a Frente', run: () => zOrder('front') }, { label: 'Enviar para Trás', run: () => zOrder('back') },
  { label: 'Avançar', run: () => zOrder('forward') }, { label: 'Recuar', run: () => zOrder('backward') }, '-',
  { head: 'Agrupar Objetos' },
  { label: 'Agrupar', sub: 'Ctrl+G', disabled: sel.size < 2, run: group }, { label: 'Desagrupar', sub: 'Ctrl+Shift+G', disabled: !selEls().some((e) => e.group), run: ungroup }, '-',
  { head: 'Posicionar Objetos' },
  { label: 'Alinhar à Esquerda', icon: 'alignLeft', run: () => align('left') }, { label: 'Alinhar no Centro', icon: 'alignCenter', run: () => align('center') },
  { label: 'Alinhar à Direita', icon: 'alignRight', run: () => align('right') }, { label: 'Alinhar Parte Superior', icon: 'alignTop', run: () => align('top') },
  { label: 'Alinhar ao Meio', icon: 'alignMiddle', run: () => align('middle') }, { label: 'Alinhar Parte Inferior', icon: 'alignBottom', run: () => align('bottom') },
  { label: 'Distribuir Horizontalmente', run: () => align('distH') }, { label: 'Distribuir Verticalmente', run: () => align('distV') }, '-',
  { label: 'Girar 90° para a Direita', run: () => setElProp((e) => { e.rot = ((e.rot || 0) + 90) % 360; }) },
  { label: 'Girar 90° para a Esquerda', run: () => setElProp((e) => { e.rot = ((e.rot || 0) + 270) % 360; }) },
  { label: 'Inverter Horizontalmente', run: () => setElProp((e) => { e.flipH = !e.flipH; }) },
  { label: 'Inverter Verticalmente', run: () => setElProp((e) => { e.flipV = !e.flipV; }) },
];

// ---------- tabelas ----------
function tableOp(kind) {
  const el = selEls().find((e) => e.type === 'table');
  if (!el) return;
  const cell = stage.tableCell() || { r: el.table.rows.length - 1, c: el.table.rows[0].length - 1 };
  act(() => {
    const rows = el.table.rows;
    const cols = rows[0]?.length || 1;
    if (kind === 'rowBelow') { rows.splice(cell.r + 1, 0, Array(cols).fill('')); el.h += 34; }
    if (kind === 'rowAbove') { rows.splice(cell.r, 0, Array(cols).fill('')); el.h += 34; }
    if (kind === 'colRight') rows.forEach((r) => r.splice(cell.c + 1, 0, ''));
    if (kind === 'colLeft') rows.forEach((r) => r.splice(cell.c, 0, ''));
    if (kind === 'delRow' && rows.length > 1) { rows.splice(cell.r, 1); el.h = Math.max(20, el.h - 34); }
    if (kind === 'delCol' && cols > 1) rows.forEach((r) => r.splice(cell.c, 1));
  });
}

// ---------- menus ----------
const PALETTE = [
  ['#ffffff', '#000000', '#e8e8e8', '#0e2841', '#156082', '#e97132', '#196b24', '#0f9ed5', '#a02b93', '#4ea72e'],
  ['#f2f2f2', '#7f7f7f', '#d0d0d0', '#a6c9ec', '#c0e4f5', '#fbe2d5', '#c1f0c8', '#caeefb', '#f2cfee', '#daf2d0'],
  ['#d9d9d9', '#595959', '#aeaeae', '#4e95d9', '#83cbeb', '#f7c7ac', '#84e291', '#94dcf8', '#e59edd', '#b5e6a2'],
  ['#bfbfbf', '#404040', '#757575', '#215f9a', '#0f4761', '#c04f15', '#124f1a', '#0b76a0', '#78206e', '#3a7d22'],
];
const STD = ['#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0'];
function colorMenu(anchor, onPick, noneLabel) {
  const t = themeOf(deck);
  const themeRow = [t.bg, t.text, ...t.accents].slice(0, 10);
  // preserva a seleção do texto em edição enquanto o menu está aberto
  const s = getSelection(); const saved = stage.editing && s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
  openMenu(anchor, (el, close) => {
    el.innerHTML = `${noneLabel ? `<button class="mi" data-none><span class="ck"></span><span class="lbl">${esc(noneLabel)}</span></button><div class="msep"></div>` : ''}<div class="mhead">Cores do Tema</div><div class="swatches">${[themeRow, ...PALETTE.slice(1)].flat().map((c) => `<button data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div><div class="mhead">Cores Padrão</div><div class="swatches">${STD.map((c) => `<button data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div><div class="msep"></div><button class="mi" data-more><span class="ck"></span><span class="lbl">Mais Cores...</span></button>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const apply = (c) => { if (saved) { stage.editNode()?.focus({ preventScroll: true }); const ss = getSelection(); ss.removeAllRanges(); ss.addRange(saved); } onPick(c); };
      if (b.dataset.more !== undefined) { const inp = document.createElement('input'); inp.type = 'color'; inp.onchange = () => apply(inp.value); inp.click(); }
      else apply(b.dataset.none !== undefined ? null : b.dataset.c);
      close();
    });
  });
}
let fontList = null;
// a lista de fontes do sistema pode demorar (registro do Windows): carrega em segundo plano e o menu abre na hora
const fontsLoading = new Promise((res) => setTimeout(res, 300)).then(() => window.api.listFonts()).then((r) => { fontList = Array.isArray(r) ? r : [...new Set([...(r?.system || []), ...(r?.cloud || []).map((f) => f.family)])].sort((x, y) => x.localeCompare(y, 'pt-BR')); }).catch(() => { fontList = FONTS_DEFAULT; });
const FONTS_DEFAULT = ['Aptos', 'Aptos Display', 'Calibri', 'Calibri Light', 'Arial', 'Segoe UI', 'Times New Roman', 'Georgia', 'Century Gothic', 'Trebuchet MS', 'Verdana', 'Tahoma', 'Consolas', 'Tw Cen MT', 'Cambria'];
let lastFont = '#c00000'; let lastFill = '#156082';
const SYMBOLS = ['★', '☆', '✓', '✔', '✗', '✘', '➜', '➔', '⇨', '←', '↑', '↓', '♥', '☺', '☀', '☁', '☂', '❄', '✉', '☎', '⚑', '⚠', '⚙', '♪', '✈', '⌛', '✿', '♛', '⚡', '∞', '✚', '●', '■', '▲', '◆', '①', '②', '③', '④', '⑤', '€', '©', '°', '±', '×', '÷', '≈', '≠', '≤', '≥', 'π', 'Σ', 'Ω', 'α', 'β', 'λ', 'μ'];
function shapeGrid(anchor, onPick) {
  openMenu(anchor, (el, close) => {
    const sec = (title, keys) => `<div class="mhead">${title}</div><div class="shape-grid">${keys.map((k) => `<button data-k="${k}" title="${esc(k === 'line' ? 'Linha' : k === 'arrow' ? 'Seta' : k === 'dblArrow' ? 'Seta Dupla' : SHAPES[k].name)}">${shapeIcon(k)}</button>`).join('')}</div>`;
    el.innerHTML = sec('Linhas', ['line', 'arrow', 'dblArrow']) + sec('Retângulos e Formas Básicas', ['rect', 'roundRect', 'ellipse', 'triangle', 'rtTriangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'parallelogram', 'trapezoid', 'plus', 'heart', 'cloud']) + sec('Setas Largas', ['rightArrow', 'leftArrow', 'upArrow', 'downArrow', 'chevron', 'homePlate']) + sec('Estrelas, Textos Explicativos e Fluxograma', ['star5', 'star4', 'wedgeRectCallout', 'flowChartDecision']);
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) { close(); onPick(b.dataset.k); } });
  }, { className: 'shape-menu' });
}
function shapeIcon(k) {
  if (k === 'line') return '<svg width="22" height="22"><path d="M3 19L19 3" stroke="#444" stroke-width="1.4"/></svg>';
  if (k === 'arrow') return '<svg width="22" height="22"><path d="M3 19L18 4M18 4h-6M18 4v6" stroke="#444" stroke-width="1.4" fill="none"/></svg>';
  if (k === 'dblArrow') return '<svg width="22" height="22"><path d="M4 18L18 4M18 4h-6M18 4v6M4 18h6M4 18v-6" stroke="#444" stroke-width="1.4" fill="none"/></svg>';
  return `<svg width="22" height="22"><g transform="translate(2 3)"><path d="${shapePath(k, 18, 16)}" fill="#fff" stroke="#444" stroke-width="1.2"/></g></svg>`;
}
function tablePicker(anchor) {
  openMenu(anchor, (el, close) => {
    el.innerHTML = '<div class="mhead" id="tpLabel">Tabela</div><div class="table-pick"></div><div class="msep"></div><button class="mi" data-more><span class="ck"></span><span class="lbl">Inserir Tabela...</span></button>';
    const grid = el.querySelector('.table-pick');
    for (let r = 0; r < 8; r++) for (let c = 0; c < 10; c++) { const b = document.createElement('button'); b.dataset.r = r; b.dataset.c = c; grid.appendChild(b); }
    grid.addEventListener('mouseover', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const R = +b.dataset.r; const C = +b.dataset.c;
      grid.querySelectorAll('button').forEach((x) => x.classList.toggle('on', +x.dataset.r <= R && +x.dataset.c <= C));
      el.querySelector('#tpLabel').textContent = `Tabela ${C + 1}x${R + 1}`;
    });
    grid.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { close(); insertTable(+b.dataset.r + 1, +b.dataset.c + 1); } });
    el.querySelector('[data-more]').addEventListener('click', () => { close(); tableDialog(); });
  });
}
function tableDialog() {
  dialog({
    title: 'Inserir Tabela', width: 300,
    body: '<div style="display:grid;grid-template-columns:auto 80px;gap:10px;align-items:center"><label>Número de colunas:</label><input type="number" id="tdC" value="5" min="1" max="30"><label>Número de linhas:</label><input type="number" id="tdR" value="2" min="1" max="60"></div>',
    buttons: [{ label: 'OK', primary: true, run: (d) => insertTable(Math.max(1, +d.$('#tdR').value || 2), Math.max(1, +d.$('#tdC').value || 5)) }, { label: 'Cancelar', cancel: true }],
  });
}
const layoutIcon = (id) => {
  const box = (x, y, w, h, fill = '#d9d9d9') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
  const inner = { title: box(8, 10, 44, 9, '#bbb') + box(14, 22, 32, 5), content: box(6, 4, 48, 6, '#bbb') + box(6, 13, 48, 18), section: box(6, 12, 48, 9, '#bbb') + box(6, 24, 48, 4), two: box(6, 4, 48, 6, '#bbb') + box(6, 13, 23, 18) + box(31, 13, 23, 18), titleOnly: box(6, 4, 48, 6, '#bbb'), blank: '' }[id] || '';
  return `<svg width="60" height="34"><rect x=".5" y=".5" width="59" height="33" fill="#fff" stroke="#bbb"/>${inner}</svg>`;
};
function layoutGallery(anchor, onPick) {
  openMenu(anchor, (el, close) => {
    el.innerHTML = `<div class="mhead">${esc(themeOf(deck).name)}</div><div class="layout-grid">${LAYOUTS.map((l) => `<button data-l="${l.id}" class="${slide()?.layout === l.id ? 'on' : ''}">${layoutIcon(l.id)}<span>${esc(l.name)}</span></button>`).join('')}</div>`;
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-l]'); if (b) { close(); onPick(b.dataset.l); } });
  });
}
const LINE_W = [0.75, 1, 1.5, 2.25, 3, 4.5, 6];
const menus = {
  paste: (a) => menu(a, [
    { label: 'Usar Tema de Destino', icon: 'paste', run: pasteButton },
    { label: 'Manter Somente Texto', run: async () => { const t = await navigator.clipboard.readText().catch(() => ''); if (stage.editing) exec('insertText', t); else pasteClip(t, true); } },
    { label: 'Imagem da Área de Transferência', run: pasteButton },
  ]),
  newSlide: (a) => layoutGallery(a, (l) => addSlide(l)),
  layout: (a) => layoutGallery(a, setLayout),
  font: (a) => {
    const render = () => {
      const t = themeOf(deck);
      const item = (f) => ({ label: f, style: `font-family:"${f}"`, run: () => setFont(f) });
      menu(a, [{ head: 'Fontes do Tema' }, { label: t.fontTitle, sub: 'Títulos', style: `font-family:"${t.fontTitle}"`, run: () => setFont(t.fontTitle) }, { label: t.fontBody, sub: 'Corpo', style: `font-family:"${t.fontBody}"`, run: () => setFont(t.fontBody) }, '-', { head: 'Todas as Fontes' }, ...[...new Set([...FONTS_DEFAULT, ...(fontList || [])])].slice(0, 300).map(item)]);
    };
    render();
    if (!fontList) fontsLoading.then(() => { if (menuOpenFor(a)) render(); });
  },
  size: (a) => menu(a, FONT_SIZES.map((s) => ({ label: String(s).replace('.', ','), run: () => setFontSize(s) }))),
  case: (a) => menu(a, [
    { label: 'Primeira letra da frase em maiúscula.', run: () => changeCase('sentence') }, { label: 'minúscula', run: () => changeCase('lower') },
    { label: 'MAIÚSCULAS', run: () => changeCase('upper') }, { label: 'Colocar Cada Palavra em Maiúscula', run: () => changeCase('title') }, { label: 'aLTERNAR mAIÚSC./mINÚSC.', run: () => changeCase('toggle') },
  ]),
  fontColor: (a) => colorMenu(a, (c) => { if (c) lastFont = c; $('fcBar').style.background = c || '#000'; setColor(c || themeOf(deck).text); }, 'Automático'),
  lineSpacing: (a) => menu(a, [1, 1.15, 1.5, 2, 2.5, 3].map((v) => ({ label: String(v).replace('.', ','), checked: (textEls()[0]?.lineHeight || 1.15) === v, run: () => setElProp((e) => { e.lineHeight = v; }) }))),
  valign: (a) => menu(a, [
    { label: 'Em Cima', icon: 'alignTop', run: () => setElProp((e) => { e.valign = 'top'; }) },
    { label: 'No Meio', icon: 'alignMiddle', run: () => setElProp((e) => { e.valign = 'middle'; }) },
    { label: 'Embaixo', icon: 'alignBottom', run: () => setElProp((e) => { e.valign = 'bottom'; }) },
  ]),
  addAnim: (a) => menu(a, anim.animMenu()),
  shapes: (a) => shapeGrid(a, insertShape),
  arrange: (a) => menu(a, arrangeItems()),
  shapeFill: (a) => colorMenu(a, (c) => { if (c) lastFill = c; $('sfBar').style.background = c || 'transparent'; setElProp((e) => { if (e.type === 'shape') e.fill = c || 'none'; else if (e.type === 'text') { if (c) e.fill = c; else delete e.fill; } else if (e.type === 'table') e.table.color = c || undefined; }); }, 'Sem Preenchimento'),
  shapeLine: (a) => openMenu(a, (el, close) => {
    el.innerHTML = `<button class="mi" data-none><span class="ck"></span><span class="lbl">Sem Contorno</span></button><div class="msep"></div><div class="mhead">Cor</div><div class="swatches">${[...PALETTE[0], ...STD].map((c) => `<button data-c="${c}" style="background:${c}"></button>`).join('')}</div><div class="mhead">Espessura</div>${LINE_W.map((w) => `<button class="mi" data-w="${w}"><span class="ck"></span><span class="lbl">${String(w).replace('.', ',')} pt <span style="display:inline-block;width:60px;height:${w}px;background:#333;vertical-align:middle;margin-left:8px"></span></span></button>`).join('')}<div class="mhead">Traços</div><button class="mi" data-d="solid"><span class="ck"></span><span class="lbl">Sólido</span></button><button class="mi" data-d="dash"><span class="ck"></span><span class="lbl">Tracejado</span></button><button class="mi" data-d="dot"><span class="ck"></span><span class="lbl">Pontilhado</span></button>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      close();
      setElProp((x) => {
        const l = { ...(x.line || {}) };
        if (b.dataset.none !== undefined) { l.color = 'none'; l.width = 0; }
        if (b.dataset.c) { l.color = b.dataset.c; if (!l.width) l.width = 1; }
        if (b.dataset.w) { l.width = +b.dataset.w; if (!l.color || l.color === 'none') l.color = '#000000'; }
        if (b.dataset.d) l.dash = b.dataset.d === 'solid' ? undefined : b.dataset.d;
        x.line = l;
      });
    });
  }),
  table: (a) => tablePicker(a),
  icons: (a) => openMenu(a, (el, close) => {
    el.innerHTML = `<div class="mhead">Ícones e Símbolos</div><div class="symbol-grid">${SYMBOLS.map((s) => `<button data-s="${s}">${s}</button>`).join('')}</div>`;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-s]'); if (!b) return;
      close();
      if (stage.editing) { exec('insertText', b.dataset.s); return; }
      const t = themeOf(deck);
      addElement(textEl({ ...center(110, 110), html: `<p>${b.dataset.s}</p>`, fontSize: 72, align: 'center', valign: 'middle', color: t.accents[0], font: 'Segoe UI Symbol' }));
    });
  }),
  slideSize: (a) => menu(a, [
    { label: SIZES.standard.label, checked: deck.size.w === 720, run: () => resizeDeck('standard') },
    { label: SIZES.wide.label, checked: deck.size.w === 960, run: () => resizeDeck('wide') }, '-',
    { label: 'Tamanho Personalizado do Slide...', run: slideSizeDialog },
  ]),
  tblColor: (a) => colorMenu(a, (c) => setElProp((e) => { if (e.type === 'table') e.table.color = c || undefined; })),
  showMenu: (a) => menu(a, [
    { label: 'Do Começo', sub: 'F5', run: () => startShow(0) }, { label: 'Do Slide Atual', sub: 'Shift+F5', run: () => startShow(cur) }, '-',
    { label: 'Usar Modo do Apresentador', checked: $('usePresenter').checked, run: () => { $('usePresenter').checked = !$('usePresenter').checked; $('usePresenter').dispatchEvent(new Event('change')); } },
    { label: 'Apresentar no outro monitor', checked: $('showOther').checked, run: () => { $('showOther').checked = !$('showOther').checked; $('showOther').dispatchEvent(new Event('change')); } },
  ]),
};
function resizeDeck(kind, custom) {
  const to = custom || SIZES[kind];
  if (deck.size.w === to.w && deck.size.h === to.h) return;
  const sx = to.w / deck.size.w; const sy = to.h / deck.size.h;
  const s = Math.min(sx, sy);
  const ox = (to.w - deck.size.w * s) / 2; const oy = (to.h - deck.size.h * s) / 2;
  act(() => {
    for (const sl of deck.slides) for (const e of sl.elements) {
      e.x = Math.round(e.x * s + ox); e.y = Math.round(e.y * s + oy); e.w = Math.round(e.w * s); e.h = Math.round(e.h * s);
      if (e.fontSize) e.fontSize = Math.round(e.fontSize * s * 2) / 2;
      if (e.html && s !== 1) e.html = mapRuns(e.html, (r) => { if (r.size) r.size = Math.round(r.size * s * 2) / 2; return r; });
    }
    deck.size = { w: to.w, h: to.h };
  });
}
function slideSizeDialog() {
  dialog({
    title: 'Tamanho do Slide', width: 320,
    body: `<div style="display:grid;grid-template-columns:auto 90px auto;gap:10px;align-items:center"><label>Largura:</label><input type="number" id="ssW" step="0.1" value="${(deck.size.w / CM).toFixed(2)}"><span>cm</span><label>Altura:</label><input type="number" id="ssH" step="0.1" value="${(deck.size.h / CM).toFixed(2)}"><span>cm</span></div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => { const w = Math.round(+d.$('#ssW').value * CM); const h = Math.round(+d.$('#ssH').value * CM); if (w > 50 && h > 50 && w < 5000 && h < 5000) resizeDeck(null, { w, h }); } }, { label: 'Cancelar', cancel: true }],
  });
}

// ---------- plano de fundo ----------
function backgroundDialog() {
  const s = slide();
  const bg = s.bg || {};
  const t = themeOf(deck);
  dialog({
    title: 'Formatar Plano de Fundo', width: 360,
    body: `<div style="display:flex;flex-direction:column;gap:10px">
      <label class="ck"><input type="radio" name="bgk" value="theme" ${!bg.color && !bg.image ? 'checked' : ''}> Do tema (${esc(t.name)})</label>
      <label class="ck"><input type="radio" name="bgk" value="color" ${bg.color && !bg.image ? 'checked' : ''}> Preenchimento sólido <input type="color" id="bgC" value="${toHex(bg.color || t.bg) || '#ffffff'}"></label>
      <label class="ck"><input type="radio" name="bgk" value="image" ${bg.image ? 'checked' : ''}> Imagem <button class="btn" id="bgPick" type="button">Inserir...</button></label>
    </div>`,
    onOpen: (d) => {
      const apply = (kind) => act(() => {
        if (kind === 'theme') s.bg = null;
        if (kind === 'color') s.bg = { color: d.$('#bgC').value };
      });
      d.$$('input[name=bgk]').forEach((r) => r.addEventListener('change', () => { if (r.value !== 'image') apply(r.value); }));
      d.$('#bgC').addEventListener('input', () => { d.$('input[value=color]').checked = true; apply('color'); });
      d.$('#bgPick').addEventListener('click', async () => {
        const r = await window.api.call('slides:pick-image', {});
        const f = r.ok && r.value?.[0];
        if (!f) return;
        const id = uid('m'); deck.media[id] = f.data;
        d.$('input[value=image]').checked = true;
        act(() => { s.bg = { ...(s.bg || {}), image: id }; });
      });
    },
    buttons: [
      { label: 'Aplicar a Todos', run: () => { const b = slide().bg ? clone(slide().bg) : null; act(() => deck.slides.forEach((x) => { x.bg = b ? clone(b) : null; })); } },
      { label: 'Redefinir Plano de Fundo', run: () => { act(() => { slide().bg = null; }); return false; } },
      { label: 'Fechar', primary: true, cancel: true },
    ],
  });
}

// ---------- galerias (Design, Transições, Animações, Estilos de Forma) ----------
function renderGalleries() {
  const t = themeOf(deck);
  $('themeGallery').innerHTML = THEMES.map((th) => `<button data-theme="${th.id}" class="${deck.theme === th.id && !deck.themeOverride ? 'on' : ''}" title="${esc(th.name)}" style="background:${th.bg}"><span class="ttl" style="color:${th.title};font-family:'${th.fontTitle}'">Aa</span><span class="bars">${th.accents.slice(0, 4).map((c) => `<i style="background:${c}"></i>`).join('')}</span><span class="nm" style="color:${th.text}">${esc(th.name)}</span>${th.band ? `<span style="position:absolute;left:0;right:0;bottom:0;height:3px;background:${th.band}"></span>` : ''}</button>`).join('')
    + (deck.themeOverride ? `<button class="on" title="Tema do arquivo" style="background:${t.bg}"><span class="ttl" style="color:${t.title};font-family:'${t.fontTitle}'">Aa</span><span class="bars">${t.accents.slice(0, 4).map((c) => `<i style="background:${c}"></i>`).join('')}</span><span class="nm" style="color:${t.text}">Do arquivo</span></button>` : '');
  const TI = { none: '∅', fade: '◐', push: '⇧', wipe: '▶', cover: '⇦', split: '⇹', zoom: '⊕', morph: '∿' };
  $('transGallery').innerHTML = TRANSITIONS.map((x) => `<button data-trans="${x.id}"><span class="ic" style="background:${x.id === 'none' ? '#8a8a8a' : '#c43e1c'}">${TI[x.id]}</span>${esc(x.name)}</button>`).join('');
  const AI = { appear: '✦', fade: '◐', flyIn: '⇧', flyLeft: '⇨', wipe: '▼', zoom: '⊕', bounce: '⤒', spin: '↻', pulse: '◉', grow: '⤢', teeter: '≀', colorPulse: '✺', disappear: '✧', fadeOut: '◑', flyOut: '⇩', zoomOut: '⊖' };
  const KC = { entrance: '#4caf50', emphasis: '#e0a800', exit: '#e04848' };
  const LBL = { entrance: 'Entrada', emphasis: 'Ênfase', exit: 'Saída' };
  $('animGallery').innerHTML = `<button data-anim="none"><span class="ic" style="background:#8a8a8a">∅</span>Nenhuma</button>${Object.entries(ANIMATIONS).map(([k, list]) => `<span class="sep"></span><span class="lbl">${LBL[k]}</span>${list.map((a) => `<button data-anim="${a.id}"><span class="ic" style="background:${KC[k]}">${AI[a.id] || '★'}</span>${esc(a.name)}</button>`).join('')}`).join('')}`;
  $('styleGallery').innerHTML = [...t.accents.map((c) => ({ fill: c, line: null, color: '#ffffff' })), ...t.accents.slice(0, 4).map((c) => ({ fill: 'none', line: c, color: c }))]
    .map((st, i) => `<button data-style="${i}" title="Estilo ${i + 1}"><span class="ic" style="background:${st.fill === 'none' ? '#fff' : st.fill};border:2px solid ${st.line || st.fill};color:${st.color}">Abc</span></button>`).join('');
  $('styleGallery').styles = [...t.accents.map((c) => ({ fill: c, line: null, color: '#ffffff' })), ...t.accents.slice(0, 4).map((c) => ({ fill: 'none', line: c, color: c }))];
}
$('themeGallery').addEventListener('click', (e) => { const b = e.target.closest('[data-theme]'); if (b) act(() => applyTheme(deck, b.dataset.theme)), renderGalleries(); });
$('themeGallery').addEventListener('mouseover', (e) => { const b = e.target.closest('[data-theme]'); if (b) b.title = `${themeById(b.dataset.theme).name} (${themeById(b.dataset.theme).fontTitle})`; });
$('transGallery').addEventListener('click', (e) => {
  const b = e.target.closest('[data-trans]'); if (!b) return;
  const type = b.dataset.trans;
  const dur = Math.round((parseFloat($('transDur').value) || 0.7) * 1000);
  act(() => selectedSlides().forEach((k) => { deck.slides[k].transition = type === 'none' ? null : { type, dur }; }));
  if (type !== 'none') previewTransition();
});
$('animGallery').addEventListener('click', (e) => { const b = e.target.closest('[data-anim]'); if (b) anim.applyEffect(b.dataset.anim); });
$('styleGallery').addEventListener('click', (e) => {
  const b = e.target.closest('[data-style]'); if (!b) return;
  const st = $('styleGallery').styles[+b.dataset.style];
  setElProp((x) => {
    if (x.type !== 'shape' && x.type !== 'text') return;
    x.fill = x.type === 'text' && st.fill === 'none' ? undefined : st.fill;
    if (x.fill === undefined) delete x.fill;
    x.line = st.line ? { color: st.line, width: 2 } : { color: 'none', width: 0 };
    x.color = st.color;
  });
});
// anima o slide no palco (Transições > Visualizar)
function previewTransition() {
  const s = slide();
  if (!s?.transition) return;
  const sl = $('canvas').querySelector('.sl');
  if (!sl) return;
  const prev = cur > 0 ? renderSlide(deck.slides[cur - 1], deck) : Object.assign(document.createElement('div'), { className: 'sl' });
  Object.assign(prev.style, { position: 'absolute', left: '0', top: '0', width: `${deck.size.w}px`, height: `${deck.size.h}px`, background: prev.style.background || '#000' });
  $('canvas').style.overflow = 'hidden';
  $('canvas').style.width = `${deck.size.w}px`; $('canvas').style.height = `${deck.size.h}px`;
  $('canvas').insertBefore(prev, sl);
  sl.style.position = 'absolute'; sl.style.left = '0'; sl.style.top = '0';
  const a = playTransition(prev, sl, s.transition);
  if (a) a.finished.then(() => { prev.remove(); stage.render(); }).catch(() => {});
}
const previewAnimations = () => anim.preview();

// ---------- localizar e substituir ----------
let lastFind = '';
function findDialog(replace) {
  dialog({
    title: replace ? 'Substituir' : 'Localizar', width: 400,
    body: `<div style="display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:center"><label>Localizar:</label><input id="fdQ" value="${esc(lastFind)}">${replace ? '<label>Substituir por:</label><input id="fdR">' : ''}</div><label class="ck" style="margin-top:8px"><input type="checkbox" id="fdCase"> Diferenciar maiúsculas de minúsculas</label><p id="fdMsg" style="color:#666;min-height:18px;margin:6px 0 0"></p>`,
    buttons: [
      { label: 'Localizar Próxima', primary: !replace, keepOpen: true, run: (d) => { lastFind = d.$('#fdQ').value; const r = findNext(lastFind, d.$('#fdCase').checked); d.$('#fdMsg').textContent = r ? '' : 'Não encontrado.'; } },
      ...(replace ? [{ label: 'Substituir Tudo', primary: true, keepOpen: true, run: (d) => { lastFind = d.$('#fdQ').value; const n = replaceAll(lastFind, d.$('#fdR').value, d.$('#fdCase').checked); d.$('#fdMsg').textContent = n ? `${n} substituição(ões) feita(s).` : 'Não encontrado.'; } }] : []),
      { label: 'Fechar', cancel: true },
    ],
  });
}
let findPos = { s: 0, e: -1 };
function findNext(q, cs) {
  if (!q) return false;
  const norm = (t) => (cs ? t : t.toLocaleLowerCase('pt-BR'));
  const n = deck.slides.length;
  for (let k = 0; k <= n; k++) {
    const si = (findPos.s + (k === 0 ? 0 : k)) % n;
    const els = deck.slides[si].elements;
    for (let ei = k === 0 ? findPos.e + 1 : 0; ei < els.length; ei++) {
      const txt = plainText(els[ei].html) + (els[ei].table ? els[ei].table.rows.flat().map(plainText).join(' ') : '');
      if (norm(txt).includes(norm(q)) || norm(deck.slides[si].notes || '').includes(norm(q))) {
        findPos = { s: si, e: ei };
        goTo(si);
        sel.clear(); sel.add(els[ei].id); stage.drawOverlay(); syncUI();
        return true;
      }
    }
  }
  findPos = { s: 0, e: -1 };
  return false;
}
function replaceAll(q, r, cs) {
  if (!q) return 0;
  let n = 0;
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cs ? 'g' : 'gi');
  const f = (run) => { const m = run.t.match(re); if (m) { n += m.length; run.t = run.t.replace(re, r); } return run; };
  act(() => {
    for (const s of deck.slides) {
      for (const e of s.elements) {
        if (e.html && re.test(plainText(e.html))) e.html = mapRuns(e.html, f);
        re.lastIndex = 0;
        if (e.table) e.table.rows = e.table.rows.map((row) => row.map((c) => (re.test(plainText(c)) ? mapRuns(c, f) : c)));
        re.lastIndex = 0;
      }
      if (s.notes && re.test(s.notes)) { re.lastIndex = 0; n += (s.notes.match(re) || []).length; s.notes = s.notes.replace(re, r); }
      re.lastIndex = 0;
    }
  });
  if (!n) undoStack.pop();
  return n;
}
function linkDialog() {
  const s = getSelection();
  const saved = stage.editing && s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
  dialog({
    title: 'Inserir Link', width: 420,
    body: `<div style="display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:center"><label>Texto para exibição:</label><input id="lkT" value="${esc(saved ? saved.toString() : '')}"><label>Endereço:</label><input id="lkU" placeholder="https://"></div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => {
      let url = d.$('#lkU').value.trim();
      if (!url) return;
      if (!/^(https?:|mailto:)/i.test(url)) url = `https://${url}`;
      const text = d.$('#lkT').value || url;
      if (saved) {
        stage.editNode()?.focus(); const ss = getSelection(); ss.removeAllRanges(); ss.addRange(saved);
        if (saved.collapsed || saved.toString() !== text) exec('insertHTML', `<a href="${esc(url)}">${esc(text)}</a>`); else exec('createLink', url);
        return;
      }
      const one = textEls().filter((e) => e.type !== 'table');
      if (one.length === 1 && !isEmptyHtml(one[0].html)) { act(() => { one[0].html = mapRuns(one[0].html, (r) => ({ ...r, link: url })); }); return; }
      insertTextBox(`<p><a href="${esc(url)}">${esc(text)}</a></p>`);
    } }, { label: 'Cancelar', cancel: true }],
  });
}
function insertTextHere(text) {
  if (stage.editing) { exec('insertText', text); return; }
  insertTextBox(`<p>${esc(text)}</p>`);
}
function shortcutsDialog() {
  const rows = [['Novo slide', 'Ctrl+M'], ['Duplicar', 'Ctrl+D'], ['Apresentar do começo / do slide atual', 'F5 / Shift+F5'], ['Negrito / Itálico / Sublinhado', 'Ctrl+N / Ctrl+I / Ctrl+S'], ['Desfazer / Refazer', 'Ctrl+Z / Ctrl+Y'], ['Salvar / Salvar Como', 'Ctrl+B / F12'], ['Agrupar / Desagrupar', 'Ctrl+G / Ctrl+Shift+G'], ['Aumentar / Diminuir fonte', 'Ctrl+Shift+> / Ctrl+Shift+<'], ['Selecionar tudo', 'Ctrl+T'], ['Localizar / Substituir', 'Ctrl+L / Ctrl+U'], ['Mover objeto (fino)', 'Setas (Ctrl+Setas)'], ['Editar o texto do objeto', 'F2 ou Enter'], ['Sair da edição / tirar a seleção', 'Esc'], ['Nível da lista', 'Tab / Shift+Tab'], ['Sem guias ao arrastar', 'Alt'], ['Proporção / girar de 15 em 15°', 'Shift'], ['Claude', 'Ctrl+Shift+E']];
  dialog({ title: 'Atalhos de Teclado', width: 460, body: `<table style="width:100%;border-collapse:collapse;font-size:13px">${rows.map(([a, b]) => `<tr><td style="padding:4px 0">${a}</td><td style="text-align:right;color:#555"><b>${b}</b></td></tr>`).join('')}</table>`, buttons: [{ label: 'OK', primary: true, cancel: true }] });
}

// ---------- menus de contexto ----------
function stageMenu(x, y) {
  const els = selEls();
  const one = els[0];
  menu(null, [
    { label: 'Recortar', icon: 'cut', disabled: !els.length, run: () => copySel(true) }, { label: 'Copiar', icon: 'copy', disabled: !els.length, run: () => copySel(false) },
    { label: 'Colar', icon: 'paste', run: pasteButton }, '-',
    ...(els.length ? [
      ...(one && (one.type === 'text' || one.type === 'shape' || one.type === 'table') && els.length === 1 ? [{ label: 'Editar Texto', run: () => stage.startEdit(one.id, 'end') }] : []),
      ...(one?.type === 'image' ? [{ label: 'Alterar Imagem...', icon: 'image', run: () => insertImages(true) }] : []),
      { label: 'Agrupar', disabled: els.length < 2, run: group }, { label: 'Desagrupar', disabled: !els.some((e) => e.group), run: ungroup },
      { label: 'Trazer para a Frente', run: () => zOrder('front') }, { label: 'Enviar para Trás', run: () => zOrder('back') }, '-',
      { label: 'Tamanho e Posição...', run: sizeDialog },
      { label: 'Excluir', icon: 'close', run: deleteEls },
    ] : [
      { label: 'Layout', icon: 'layoutIcon', run: () => layoutGallery(null, setLayout) },
      { label: 'Redefinir Slide', run: resetSlide },
      { label: 'Formatar Plano de Fundo...', run: backgroundDialog },
      { label: 'Novo Slide', run: () => addSlide() },
    ]),
  ], { x, y });
}
function thumbMenu(x, y, onSlide) {
  menu(null, [
    { label: 'Recortar', icon: 'cut', disabled: !onSlide, run: () => { focusArea = 'thumbs'; copySel(true); } },
    { label: 'Copiar', icon: 'copy', disabled: !onSlide, run: () => { focusArea = 'thumbs'; copySel(false); } },
    { label: 'Colar', icon: 'paste', disabled: !clip?.slides, run: () => pasteClip() }, '-',
    { label: 'Novo Slide', run: () => addSlide() },
    { label: 'Duplicar Slide', disabled: !onSlide, run: duplicateSlides },
    { label: 'Excluir Slide', disabled: !onSlide, run: deleteSlides }, '-',
    { label: 'Layout...', run: () => menus.layout({ getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y }) }) },
    { label: 'Redefinir Slide', run: resetSlide },
    { label: 'Formatar Plano de Fundo...', run: backgroundDialog }, '-',
    { label: slide()?.hidden ? 'Reexibir Slide' : 'Ocultar Slide', run: toggleHidden },
  ], { x, y });
}
function sizeDialog() {
  const e = selEls()[0]; if (!e) return;
  const f = (v) => (v / CM).toFixed(2);
  dialog({
    title: 'Tamanho e Posição', width: 340,
    body: `<div style="display:grid;grid-template-columns:auto 90px auto;gap:8px;align-items:center"><label>Altura:</label><input type="number" step="0.1" id="szH" value="${f(e.h)}"><span>cm</span><label>Largura:</label><input type="number" step="0.1" id="szW" value="${f(e.w)}"><span>cm</span><label>Rotação:</label><input type="number" id="szR" value="${e.rot || 0}"><span>°</span><label>Horizontal:</label><input type="number" step="0.1" id="szX" value="${f(e.x)}"><span>cm</span><label>Vertical:</label><input type="number" step="0.1" id="szY" value="${f(e.y)}"><span>cm</span></div>`,
    buttons: [{ label: 'OK', primary: true, run: (d) => act(() => { e.h = Math.max(1, +d.$('#szH').value * CM); e.w = Math.max(1, +d.$('#szW').value * CM); e.rot = ((+d.$('#szR').value % 360) + 360) % 360; e.x = +d.$('#szX').value * CM; e.y = +d.$('#szY').value * CM; }) }, { label: 'Cancelar', cancel: true }],
  });
}
// ortografia e área de transferência dentro do texto em edição (menu nativo do Electron)
window.api.onContextMenu((p) => {
  if (!stage.editing || dialogOpen()) return;
  menu(null, [
    ...(p.misspelledWord ? [...(p.suggestions || []).slice(0, 6).map((s) => ({ label: s, style: 'font-weight:600', run: () => { window.api.replaceMisspelling(s); setTimeout(afterTextEdit, 50); } })), ...(p.suggestions?.length ? [] : [{ label: '(Sem sugestões)', disabled: true }]), { label: 'Adicionar ao Dicionário', run: () => window.api.addToDictionary(p.misspelledWord) }, '-'] : []),
    { label: 'Recortar', icon: 'cut', disabled: !p.hasSelection, run: () => window.api.clipboard('cut') },
    { label: 'Copiar', icon: 'copy', disabled: !p.hasSelection, run: () => window.api.clipboard('copy') },
    { label: 'Colar', icon: 'paste', run: () => window.api.clipboard('paste') },
    { label: 'Link...', icon: 'link', run: linkDialog },
  ], { x: p.x, y: p.y });
});

// ---------- interface: estado da faixa ----------
let activeTab = 'home';
function selectTab(name) {
  if (name === 'file') { openBackstage('home'); return; }
  activeTab = name;
  shellSelect(name);
  stage.drawOverlay();
}
function syncUI() {
  const s = slide();
  if (!s) return;
  $('sbSlide').textContent = `Slide ${cur + 1} de ${deck.slides.length}${s.hidden ? ' (oculto)' : ''}`;
  const els = selEls();
  const one = els[0];
  // guias contextuais
  const types = new Set(els.map((e) => e.type));
  const ctx = { shapeFormat: els.length > 0 && [...types].some((t) => t === 'shape' || t === 'text' || t === 'line'), pictureFormat: types.has('image'), tableDesign: types.has('table') };
  for (const [k, v] of Object.entries(ctx)) document.querySelector(`.tab[data-tab="${k}"]`).hidden = !v;
  if (ctx[activeTab] === false) selectTab('home');
  // fonte
  const ed = stage.editing;
  let font = ''; let size = ''; let b = false; let i = false; let u = false; let st = false;
  if (ed) {
    const cs = caretStyle();
    if (cs) { font = cs.fontFamily.split(',')[0].replace(/["']/g, ''); size = String(Math.round(parseFloat(cs.fontSize) * 2) / 2); }
    try { b = document.queryCommandState('bold'); i = document.queryCommandState('italic'); u = document.queryCommandState('underline'); st = document.queryCommandState('strikeThrough'); } catch { /* ignora */ }
  } else if (one && (one.type === 'text' || one.type === 'shape' || one.type === 'table')) {
    const runs = runsOf(one);
    const t = themeOf(deck);
    font = runs[0]?.font || one.font || t.fontBody;
    size = String(runs.find((r) => r.size)?.size || one.fontSize || 18);
    b = !!one.bold || (runs.length > 0 && runs.every((r) => r.b)); i = !!one.italic || (runs.length > 0 && runs.every((r) => r.i));
    u = runs.length > 0 && runs.every((r) => r.u); st = runs.length > 0 && runs.every((r) => r.s);
  }
  if (document.activeElement !== $('fontInput')) $('fontInput').value = font;
  if (document.activeElement !== $('sizeInput')) $('sizeInput').value = size.replace('.', ',');
  const on = (act, v) => document.querySelectorAll(`[data-act="${act}"]`).forEach((x) => x.classList.toggle('on', !!v));
  on('bold', b); on('italic', i); on('underline', u); on('strike', st);
  const al = one?.align || (one?.type === 'shape' ? 'center' : 'left');
  on('alignLeft', !ed && one && al === 'left'); on('alignCenter', !ed && one && al === 'center'); on('alignRight', !ed && one && al === 'right'); on('justify', !ed && one && al === 'justify');
  // galerias
  document.querySelectorAll('#transGallery [data-trans]').forEach((x) => x.classList.toggle('on', x.dataset.trans === (s.transition?.type || 'none')));
  if (s.transition && document.activeElement !== $('transDur')) $('transDur').value = String((s.transition.dur || 700) / 1000);
  document.querySelectorAll('#themeGallery [data-theme]').forEach((x) => x.classList.toggle('on', x.dataset.theme === deck.theme && !deck.themeOverride));
  on('hideSlide', s.hidden);
  // formato da forma
  if (one) {
    for (const [id, v] of [['elH', (one.h / CM).toFixed(2)], ['elW', (one.w / CM).toFixed(2)], ['elR', String(one.rot || 0)]]) if (document.activeElement !== $(id)) $(id).value = v;
    if (document.activeElement !== $('elOpacity')) $('elOpacity').value = String(Math.round((1 - (one.opacity ?? 1)) * 100));
  }
  if (one?.type === 'table') { $('tblHeader').checked = one.table.header !== false; $('tblBand').checked = one.table.band !== false; }
  if (document.activeElement !== $('notes')) $('notes').value = s.notes || '';
  on('viewNormal', S.view === 'normal'); on('viewSorter', S.view === 'sorter');
  $('zoomPct').textContent = `${Math.round(stage.zoom * 100)}%`;
  if (document.activeElement !== $('zoom')) $('zoom').value = String(Math.round(stage.zoom * 100));
  anim.syncRibbon();
}

// ---------- ações da faixa ----------
const actions = {
  save: () => save(false), undo, redo,
  closeBackstage: () => closeBackstage(), closeDeck: () => newPresentation(), goStart: () => leave('start'), goWord: () => leave('word'), goSheet: () => leave('sheet'), goPdf: () => leave('pdf'), goBoard: () => leave('board'),
  paste: pasteButton, cut: () => (stage.editing ? window.api.clipboard('cut') : copySel(true)), copy: () => (stage.editing ? window.api.clipboard('copy') : copySel(false)),
  duplicate: () => (sel.size && focusArea !== 'thumbs' ? (copySel(false), pasteClip()) : duplicateSlides()),
  newSlide: () => addSlide(), resetSlide, deleteSlide: deleteSlides,
  grow: () => growShrink(1), shrink: () => growShrink(-1), clearFormat,
  bold: () => toggleStyle('bold', 'b', 'bold'), italic: () => toggleStyle('italic', 'i', 'italic'), underline: () => toggleStyle('underline', 'u'), strike: () => toggleStyle('strikeThrough', 's'),
  fontColor: () => setColor(lastFont),
  bullets: () => toggleList('char'), numbering: () => toggleList('num'), indent: () => listLevel(1), outdent: () => listLevel(-1),
  alignLeft: () => setAlign('left'), alignCenter: () => setAlign('center'), alignRight: () => setAlign('right'), justify: () => setAlign('justify'),
  shapeFill: () => setElProp((e) => { if (e.type === 'shape' || e.type === 'text') e.fill = lastFill; }),
  shapeLine: () => menus.shapeLine(document.querySelector('[data-menu="shapeLine"]')),
  find: () => findDialog(false), replace: () => findDialog(true), selectAll,
  insertImage: () => insertImages(false), insertFormula: () => insertFormula(), insertTextBox: () => insertTextBox(), insertWordArt, insertLink: linkDialog,
  insertDate: () => insertTextHere(new Date().toLocaleDateString('pt-BR')), insertSlideNumber: () => insertTextHere(String(cur + 1)),
  formatBackground: backgroundDialog,
  previewTransition, transitionAll: () => { const t = slide().transition; act(() => deck.slides.forEach((s) => { s.transition = t ? clone(t) : null; })); flash('Transição aplicada a todos os slides.'); },
  previewAnimations, animPane: () => anim.togglePane(), animPlayFrom: () => anim.previewFrom(), goAnimations: () => selectTab('animations'),
  animEarlier: () => anim.moveBy(-1), animLater: () => anim.moveBy(1), animRemove: () => anim.remove(),
  showStart: () => startShow(0), showCurrent: () => startShow(cur), hideSlide: toggleHidden,
  viewNormal: () => setView('normal'), viewSorter: () => setView('sorter'), viewReading: () => startShow(cur, { windowed: true }),
  zoomFit: () => { stage.setZoom(0, true); syncUI(); }, zoomIn: () => { stage.setZoom(stage.zoom + 0.1); syncUI(); }, zoomOut: () => { stage.setZoom(stage.zoom - 0.1); syncUI(); },
  toggleNotes: () => { $('showNotes').checked = !$('showNotes').checked; $('notesWrap').hidden = !$('showNotes').checked; },
  shortcuts: shortcutsDialog,
  replaceImage: () => insertImages(true),
  resetImage: () => setElProp((e) => { if (e.type !== 'image' || !e.natW) return; const s = Math.min(1, (deck.size.w * 0.9) / e.natW, (deck.size.h * 0.9) / e.natH); const cx = e.x + e.w / 2; const cy = e.y + e.h / 2; e.w = Math.round(e.natW * s); e.h = Math.round(e.natH * s); e.x = Math.round(cx - e.w / 2); e.y = Math.round(cy - e.h / 2); e.rot = 0; delete e.flipH; delete e.flipV; }),
  tblRowBelow: () => tableOp('rowBelow'), tblColRight: () => tableOp('colRight'), tblDelRow: () => tableOp('delRow'), tblDelCol: () => tableOp('delCol'),
  tblColor: () => menus.tblColor(document.querySelector('[data-menu="tblColor"]')),
};
function setView(v) {
  if (stage.editing) stage.stopEdit();
  S.view = v;
  const sorter = v === 'sorter';
  $('sorter').hidden = !sorter;
  $('stage').hidden = sorter;
  $('thumbs').hidden = sorter;
  $('notesWrap').hidden = sorter || !$('showNotes').checked;
  if (sorter) { renderSorter(); focusArea = 'thumbs'; $('sorter').tabIndex = -1; $('sorter').focus({ preventScroll: true }); } else { stage.render(); focusArea = 'stage'; $('stage').focus({ preventScroll: true }); }
  syncUI();
}

// cliques na faixa, na barra de título e na barra de status
// as guias (menu lateral) são tratadas pelo shell; o gancho abaixo só guarda a guia ativa
$('tabs').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t && t.dataset.tab !== 'file') activeTab = t.dataset.tab; });
document.addEventListener('mousedown', (e) => {
  // botões não tiram o foco do texto em edição
  if (e.target instanceof Element && e.target.closest('#ribbon button, #titlebar button, #statusbar button, .menu button, #themeGallery, #transGallery, #animGallery, #styleGallery') && !e.target.closest('.dialog')) e.preventDefault();
});
document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element)) return;
  const b = e.target.closest('[data-act], [data-menu]');
  if (!b || b.closest('.dialog') || b.closest('.menu') || b.closest('#bsContent') || b.closest('.cl-panel')) return;
  if (b.closest('#backstage') && !b.dataset.act) return;
  if (b.dataset.menu && menus[b.dataset.menu]) { if (menuOpenFor(b)) { closeMenu(); return; } menus[b.dataset.menu](b); return; }
  const fn = actions[b.dataset.act];
  if (fn) { closeMenu(); if (b.closest('#backstage') && b.dataset.act !== 'closeBackstage') closeBackstage(); fn(); }
});
const enterValue = (id, fn) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(e.target.value); if (stage.editing) stage.editNode()?.focus(); else $('stage').focus(); } });
enterValue('fontInput', (v) => v.trim() && setFont(v.trim()));
enterValue('sizeInput', (v) => { const n = parseFloat(String(v).replace(',', '.')); if (n > 0 && n < 4000) setFontSize(n); });
$('transDur').addEventListener('change', () => { const dur = Math.round((parseFloat($('transDur').value) || 0.7) * 1000); if (slide().transition) act(() => selectedSlides().forEach((k) => { if (deck.slides[k].transition) deck.slides[k].transition.dur = dur; })); });
for (const [id, key] of [['elH', 'h'], ['elW', 'w']]) $(id).addEventListener('change', () => { const v = parseFloat($(id).value) * CM; if (v > 0) setElProp((e) => { e[key] = Math.round(v * 10) / 10; }); });
$('elR').addEventListener('change', () => { const v = parseFloat($('elR').value) || 0; setElProp((e) => { e.rot = ((v % 360) + 360) % 360; }); });
$('elOpacity').addEventListener('change', () => { const v = 1 - (+$('elOpacity').value / 100); setElProp((e) => { if (v >= 1) delete e.opacity; else e.opacity = Math.round(v * 100) / 100; }); });
$('tblHeader').addEventListener('change', () => setElProp((e) => { if (e.type === 'table') e.table.header = $('tblHeader').checked; }));
$('tblBand').addEventListener('change', () => setElProp((e) => { if (e.type === 'table') e.table.band = $('tblBand').checked; }));
$('showNotes').addEventListener('change', () => { $('notesWrap').hidden = !$('showNotes').checked || S.view === 'sorter'; prefs.notes = $('showNotes').checked; savePrefs(); });
$('showGuides').checked = prefs.guides !== false;
$('showGuides').addEventListener('change', () => { prefs.guides = $('showGuides').checked; savePrefs(); });
$('showNotes').checked = prefs.notes !== false;
$('notesWrap').hidden = !$('showNotes').checked;
for (const id of ['usePresenter', 'showOther', 'loopShow']) {
  if (prefs[id] !== undefined) $(id).checked = prefs[id];
  $(id).addEventListener('change', () => { prefs[id] = $(id).checked; savePrefs(); if (id === 'showOther') window.api.presentSetMonitor($(id).checked ? 'other' : 'same'); });
}
$('zoom').addEventListener('input', () => { stage.setZoom(+$('zoom').value / 100); $('zoomPct').textContent = `${$('zoom').value}%`; });
// galerias de uma linha (sem barra de rolagem): a roda do mouse rola na horizontal
// galerias roláveis: esmaece a borda que ainda tem itens escondidos
for (const g of ['themeGallery', 'transGallery', 'animGallery']) { const el = $(g); const fade = () => { el.classList.toggle('fade-r', el.scrollLeft + el.clientWidth < el.scrollWidth - 2); el.classList.toggle('fade-l', el.scrollLeft > 2); }; el.addEventListener('scroll', fade, { passive: true }); new ResizeObserver(fade).observe(el); new MutationObserver(fade).observe(el, { childList: true }); }
for (const g of ['themeGallery', 'transGallery', 'animGallery', 'styleGallery']) $(g).addEventListener('wheel', (e) => { if (e.deltaY && !e.shiftKey && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) { e.preventDefault(); e.currentTarget.scrollLeft += e.deltaY; } }, { passive: false });
$('stage').addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); stage.setZoom(stage.zoom + (e.deltaY < 0 ? 0.1 : -0.1)); syncUI(); }, { passive: false });
$('doctitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); commitTitle(); $('stage').focus({ preventScroll: true }); } else if (e.key === 'Escape') { e.target.textContent = S.name; e.target.blur(); $('stage').focus({ preventScroll: true }); } });
function commitTitle() {
  const t = $('doctitle').textContent.replace(/\s+/g, ' ').trim();
  if (!S.path && t && t !== S.name) { S.name = t.slice(0, 120); markDirty(); }
  updateTitle();
}
$('doctitle').addEventListener('blur', commitTitle);
// anotações: uma entrada de desfazer por edição
let notesSnap = null;
$('notes').addEventListener('focus', () => { notesSnap = snap(); });
$('notes').addEventListener('input', () => { slide().notes = $('notes').value; markDirty(); });
$('notes').addEventListener('blur', () => { if (notesSnap && JSON.parse(notesSnap.json).slides[notesSnap.cur]?.notes !== slide()?.notes) { undoStack.push(notesSnap); redoStack.length = 0; } notesSnap = null; });
document.addEventListener('selectionchange', () => { if (stage.editing) { clearTimeout(syncUI.t); syncUI.t = setTimeout(syncUI, 80); } });

// ---------- teclado ----------
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('backstage').hidden) { closeBackstage(); return; }
  if (dialogOpen() || !$('backstage').hidden) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const inField = isField(document.activeElement) && !stage.editing;
  const editing = !!stage.editing;
  if (e.key === 'F5') { e.preventDefault(); startShow(e.shiftKey ? cur : 0); return; }
  if (e.key === 'F12') { e.preventDefault(); save(true); return; }
  if (ctrl && k === 'b' && !e.shiftKey) { e.preventDefault(); save(false); return; }
  if (ctrl && e.shiftKey && k === 'e') { e.preventDefault(); actions.claudeToggle?.(); return; }
  if (ctrl && k === 'm') { e.preventDefault(); addSlide(); return; }
  if (inField) return;
  if (ctrl && k === 'z' && !editing) { e.preventDefault(); undo(); return; }
  if (ctrl && k === 'y' && !editing) { e.preventDefault(); redo(); return; }
  if (ctrl && k === 'n' && !e.shiftKey) { e.preventDefault(); actions.bold(); return; }
  if (ctrl && k === 'i') { e.preventDefault(); actions.italic(); return; }
  if (ctrl && k === 's') { e.preventDefault(); actions.underline(); return; }
  if (ctrl && k === 'e' && !e.shiftKey) { e.preventDefault(); setAlign('center'); return; }
  if (ctrl && k === 'j') { e.preventDefault(); setAlign('justify'); return; }
  if (ctrl && k === 'g' && !editing) { e.preventDefault(); (e.shiftKey ? ungroup : group)(); return; }
  if (ctrl && e.shiftKey && (e.key === '>' || e.key === '.')) { e.preventDefault(); growShrink(1); return; }
  if (ctrl && e.shiftKey && (e.key === '<' || e.key === ',')) { e.preventDefault(); growShrink(-1); return; }
  if (ctrl && e.shiftKey && k === 'k') { e.preventDefault(); linkDialog(); return; }
  if (ctrl && k === 'l' && !editing) { e.preventDefault(); findDialog(false); return; }
  if (ctrl && k === 'u' && !editing) { e.preventDefault(); findDialog(true); return; }
  if (editing) {
    if (ctrl && k === 't') { e.preventDefault(); document.execCommand('selectAll'); }
    return;
  }
  if (ctrl && k === 't') { e.preventDefault(); selectAll(); return; }
  if (ctrl && k === 'd') { e.preventDefault(); actions.duplicate(); return; }
  if (focusArea === 'thumbs' || S.view === 'sorter') {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSlides(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); goTo(cur + 1); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); goTo(cur - 1); return; }
    if (e.key === 'Home') { e.preventDefault(); goTo(0); return; }
    if (e.key === 'End') { e.preventDefault(); goTo(deck.slides.length - 1); return; }
    if (e.key === 'Enter') { e.preventDefault(); addSlide(); return; }
    return;
  }
  // palco
  if (e.key === 'Delete' || e.key === 'Backspace') { if (sel.size) { e.preventDefault(); deleteEls(); } return; }
  if (e.key === 'Escape') { if (sel.size) { sel.clear(); stage.drawOverlay(); syncUI(); } return; }
  if (e.key === 'Tab') { e.preventDefault(); const els = slide().elements; if (!els.length) return; const i = els.findIndex((x) => sel.has(x.id)); const n = els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length]; sel.clear(); sel.add(n.id); stage.drawOverlay(); syncUI(); return; }
  if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    if (!sel.size) { if (e.key === 'ArrowDown' || e.key === 'ArrowRight') goTo(cur + 1); else goTo(cur - 1); return; }
    const d = ctrl ? 1 : 6;
    nudge(e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0);
    return;
  }
  if (e.key === 'PageDown') { e.preventDefault(); goTo(cur + 1); return; }
  if (e.key === 'PageUp') { e.preventDefault(); goTo(cur - 1); return; }
  const one = selEls().length === 1 ? selEls()[0] : null;
  if (one && (e.key === 'F2' || e.key === 'Enter') && (one.type === 'text' || one.type === 'shape' || one.type === 'table')) { e.preventDefault(); stage.startEdit(one.id, 'end'); return; }
  // digitar com um objeto selecionado substitui o texto dele (como no PowerPoint)
  if (one && !ctrl && !e.altKey && e.key.length === 1 && (one.type === 'text' || one.type === 'shape')) { e.preventDefault(); if (stage.startEdit(one.id, 'all')) document.execCommand('insertText', false, e.key); }
});

// ---------- títulos, sujo e rascunho ----------
function flash(msg, ms = 4000) { $('sbMsg').textContent = msg; clearTimeout(flash.t); flash.t = setTimeout(() => { $('sbMsg').textContent = ''; }, ms); }
function updateTitle() {
  const dt = $('doctitle');
  if (document.activeElement !== dt) dt.textContent = S.name;
  dt.contentEditable = S.path ? 'false' : 'plaintext-only'; // com arquivo, renomear é "Salvar Como"
  dt.title = S.path || 'Nome da apresentação (clique para renomear)';
  const ss = $('saveState');
  if (ss) {
    const state = S.dirty ? 'dirty' : S.path ? (S.autosave ? 'auto' : 'saved') : 'new';
    ss.dataset.state = state;
    ss.title = ss.textContent = { dirty: 'Alterações não salvas', auto: 'Salvo automaticamente', saved: 'Salvo', new: 'Novo' }[state];
  }
  document.title = `${S.name}${S.dirty ? '*' : ''} - Apresentações`;
}
let draftTimer = 0;
function markDirty() {
  if (!S.dirty) { S.dirty = true; window.api.setDirty(true); updateTitle(); }
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => { if (S.autosave && S.path) save(false, true); else saveDraft(); }, 1500);
}
function saveDraft() {
  try { localStorage.setItem('slides-draft', JSON.stringify({ deck: pruneMedia(clone(deck)), name: S.name, at: Date.now() })); }
  catch { try { localStorage.setItem('slides-draft', JSON.stringify({ deck: { ...pruneMedia(clone(deck)), media: {} }, name: S.name, at: Date.now(), noMedia: true })); } catch { /* cheio */ } }
}
const draft = () => { try { return JSON.parse(localStorage.getItem('slides-draft') || 'null'); } catch { return null; } };
// tira do deck as imagens que nenhum slide usa mais
function pruneMedia(d) {
  const used = new Set();
  for (const s of d.slides) { if (s.bg?.image) used.add(s.bg.image); for (const e of s.elements) if (e.image) used.add(e.image); }
  d.media = Object.fromEntries(Object.entries(d.media || {}).filter(([k]) => used.has(k)));
  return d;
}

// ---------- arquivos ----------
function loadDeck(d, name, path) {
  if (stage.editing) stage.stopEdit();
  deck = d;
  deck.media ||= {};
  if (!deck.slides?.length) deck.slides = [newSlide(deck, 'title')];
  for (const s of deck.slides) { s.id ||= uid('s'); s.elements ||= []; for (const e of s.elements) e.id ||= uid(); migrateAnims(s); }
  cur = 0; sel.clear(); slideSel.clear();
  undoStack.length = 0; redoStack.length = 0;
  S.name = name; S.path = path; S.dirty = false;
  window.api.setDirty(false);
  updateTitle();
  renderAll();
  stage.setZoom(0, true);
  cloud?.setPath(path);
}
async function confirmDiscard() {
  if (!S.dirty) return true;
  return new Promise((resolve) => dialog({
    title: 'Apresentações', width: 420,
    body: `<p>Deseja salvar as alterações feitas em "${esc(S.name)}"?</p>`,
    buttons: [{ label: 'Salvar', primary: true, run: () => { save(false).then((ok) => resolve(!!ok)); } }, { label: 'Não Salvar', run: () => resolve(true) }, { label: 'Cancelar', cancel: true, run: () => resolve(false) }],
  }));
}
let untitled = 1;
async function newPresentation(theme = 'office', size = 'wide') {
  if (!(await confirmDiscard())) return;
  closeBackstage();
  loadDeck(newDeck(theme, size), `Apresentação${++untitled}`, null);
  try { localStorage.removeItem('slides-draft'); } catch { /* ignora */ }
}
async function openFile(path) {
  if (!path && !(await confirmDiscard())) return;
  if (path && path !== S.path && !(await confirmDiscard())) return;
  flash('Abrindo...');
  const r = await window.api.call(path ? 'slides:open-path' : 'slides:open', path ? { path } : {});
  if (!r.ok) { flash(''); alertBox('Abrir', r.error); return; }
  if (!r.value) { flash(''); return; }
  closeBackstage();
  loadDeck(r.value.deck, r.value.name, r.value.path);
  pushRecent(r.value.path);
  flash(r.value.warnings?.length ? r.value.warnings.join(' ') : `${deck.slides.length} slides.`, r.value.warnings?.length ? 9000 : 3000);
}
// o que vai para o gravador: textos em parágrafos, tema e fundos resolvidos, imagens usadas
export function deckForSave(d = deck) {
  const out = pruneMedia(clone(d));
  out.themeResolved = themeOf(d);
  for (const s of out.slides) {
    const bg = slideBg(s, d);
    s.bgResolved = { color: bg.color, image: s.bg?.image || null };
    for (const e of s.elements) {
      if (e.type !== 'text' && e.type !== 'shape') continue;
      if (isEmptyHtml(e.html)) { e.html = ''; delete e.paras; continue; }
      e.paras = htmlToParas(e.html);
    }
  }
  return out;
}
let saving = null;
async function save(saveAs = false, silent = false, dir) {
  if (saving) return saving;
  if (stage.editing) stage.syncText();
  saving = (async () => {
    const r = await window.api.call('slides:save', { deck: deckForSave(), saveAs: saveAs || !!dir, path: S.path, suggested: `${S.name}.pptx`, dir });
    if (!r.ok) { alertBox('Salvar', r.error); return false; }
    if (!r.value) return false;
    S.path = r.value.path; S.name = r.value.name; S.dirty = false;
    window.api.setDirty(false);
    updateTitle();
    pushRecent(r.value.path);
    try { localStorage.removeItem('slides-draft'); } catch { /* ignora */ }
    if (!silent) flash(`Salvo em ${r.value.path}`);
    cloud?.afterSave(r.value.path);
    return true;
  })();
  try { return await saving; } finally { saving = null; }
}
const RECENT = 'slides-recent';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } };
function pushRecent(p) { if (!p) return; try { localStorage.setItem(RECENT, JSON.stringify([p, ...recent().filter((x) => x !== p)].slice(0, 15))); } catch { /* ignora */ } }
function leave(mode) { confirmDiscard().then((ok) => { if (ok) { window.api.setDirty(false); window.api.switchMode(mode); } }); }
$('autosave').addEventListener('click', () => {
  if (!S.path) { save(true).then((ok) => { if (ok) { S.autosave = true; $('autosave').setAttribute('aria-checked', 'true'); } }); return; }
  S.autosave = !S.autosave;
  $('autosave').setAttribute('aria-checked', String(S.autosave));
  updateTitle();
});

// ---------- PDF e impressão: um slide por página, no tamanho do slide ----------
function buildPrint({ notes = false } = {}) {
  const area = $('printArea');
  area.innerHTML = '';
  for (const s of deck.slides) {
    if (s.hidden) continue;
    const pg = document.createElement('div');
    pg.className = 'pg';
    Object.assign(pg.style, { width: `${deck.size.w}pt`, height: `${deck.size.h}pt` });
    const sl = renderSlide(s, deck);
    Object.assign(sl.style, { transform: 'scale(1.3333333)', transformOrigin: '0 0' }); // 1 pt do slide = 1,333 px
    pg.appendChild(sl);
    area.appendChild(pg);
    if (notes && s.notes) { const n = document.createElement('div'); n.className = 'pg pg-notes'; n.textContent = s.notes; Object.assign(n.style, { width: `${deck.size.w}pt`, height: `${deck.size.h}pt` }); area.appendChild(n); }
  }
  let st = document.getElementById('printPage');
  if (!st) { st = document.createElement('style'); st.id = 'printPage'; document.head.appendChild(st); }
  st.textContent = `@page { size: ${deck.size.w}pt ${deck.size.h}pt; margin: 0; }`;
}
async function waitImages(root) { await Promise.all([...root.querySelectorAll('img')].map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; })))); await document.fonts?.ready; }
async function doPdf(open) { buildPrint(); await waitImages($('printArea')); const r = await window.api.exportPdf({ open, suggested: `${S.name}.pdf` }); if (r) flash(`PDF salvo em ${r}`); }
async function doPrint() { buildPrint(); await waitImages($('printArea')); await window.api.print({}); }

// ---------- apresentação de slides ----------
async function startShow(from = 0, { windowed = false } = {}) {
  if (stage.editing) stage.stopEdit();
  let start = from;
  while (deck.slides[start]?.hidden && start < deck.slides.length - 1) start++;
  const r = await window.api.presentOpen({
    source: 'deck', deck: pruneMedia(clone(deck)), title: S.name, start,
    presenter: $('usePresenter').checked, loop: $('loopShow').checked, windowed,
    monitor: $('showOther').checked ? 'other' : 'same',
  });
  if (r && r.ok === false) alertBox('Apresentação de Slides', r.error);
}

// ---------- Arquivo (backstage) ----------
function openBackstage(pane) {
  if (stage.editing) stage.stopEdit();
  $('backstage').hidden = false;
  document.querySelectorAll('.bs-nav [data-bs]').forEach((b) => b.classList.toggle('active', b.dataset.bs === pane));
  const c = $('bsContent');
  const rec = recent();
  const dr = draft();
  const themeCard = (th) => `<button class="bs-card" data-do="new" data-theme="${th.id}"><div class="thumb slide-thumb" style="background:${th.bg}"><span style="color:${th.title};font-family:'${th.fontTitle}'">${esc(th.name)}</span>${th.band ? `<i style="background:${th.band}"></i>` : ''}</div><span>${th.id === 'office' ? 'Apresentação em branco' : esc(th.name)}</span></button>`;
  if (pane === 'home' || pane === 'new' || pane === 'open') {
    c.innerHTML = `<h1>${pane === 'open' ? 'Abrir' : pane === 'new' ? 'Novo' : 'Apresentações'}</h1>
      ${pane !== 'open' ? `<div class="bs-cards">${(pane === 'new' ? THEMES : THEMES.slice(0, 5)).map(themeCard).join('')}</div>` : ''}
      <div style="display:flex;gap:8px;margin:16px 0"><button class="btn primary" data-do="open">Procurar arquivo (.pptx)...</button></div>
      ${dr ? `<div style="background:#fff4ce;border:1px solid #f0d58c;padding:10px 14px;border-radius:6px;max-width:560px;margin-bottom:14px">Há uma apresentação não salva: <b>${esc(dr.name)}</b> (${new Date(dr.at).toLocaleString('pt-BR')}). <button class="btn" data-do="recover" style="margin-left:8px">Recuperar</button></div>` : ''}
      <h2>Recentes</h2><div class="bs-list">${rec.length ? rec.map((p) => `<button data-path="${esc(p)}"><i data-icon="slidesApp"></i><span><b>${esc(p.split(/[\\/]/).pop())}</b><br><small>${esc(p)}</small></span></button>`).join('') : '<p style="color:#666">Nenhuma apresentação aberta recentemente.</p>'}</div>`;
  } else if (pane === 'saveas') {
    c.innerHTML = '<h1>Salvar Como</h1><div style="display:flex;flex-direction:column;gap:10px;max-width:420px"><button class="btn primary" data-do="savePptx">Apresentação do PowerPoint (.pptx)</button><button class="btn" data-do="pdf">PDF (.pdf)</button></div>';
  } else if (pane === 'print') {
    c.innerHTML = `<h1>Imprimir</h1><div style="display:flex;flex-direction:column;gap:10px;max-width:420px"><button class="btn primary" data-do="print">Imprimir...</button><button class="btn" data-do="pdfOpen">Visualizar como PDF</button><p style="color:#555">Um slide por página, no tamanho do slide (${(deck.size.w / CM).toFixed(1)} x ${(deck.size.h / CM).toFixed(1)} cm). Slides ocultos não são impressos.</p></div>`;
  } else if (pane === 'export') {
    c.innerHTML = '<h1>Exportar</h1><div style="display:flex;flex-direction:column;gap:10px;max-width:420px"><button class="btn primary" data-do="pdf">Criar PDF</button><button class="btn" data-do="savePptx">Salvar uma cópia como .pptx</button></div>';
  }
  hydrateIcons(c);
}
function closeBackstage() { $('backstage').hidden = true; $('stage').focus({ preventScroll: true }); }
document.querySelector('.bs-nav').addEventListener('click', (e) => { const b = e.target.closest('[data-bs]'); if (b) openBackstage(b.dataset.bs); });
$('bsContent').addEventListener('click', (e) => {
  const b = e.target.closest('[data-do], [data-path]');
  if (!b) return;
  if (b.dataset.path) { openFile(b.dataset.path); return; }
  const k = b.dataset.do;
  if (k === 'new') newPresentation(b.dataset.theme || 'office');
  if (k === 'recover') { const d = draft(); if (d) { closeBackstage(); loadDeck(d.deck, d.name, null); markDirty(); if (d.noMedia) flash('O rascunho foi recuperado sem as imagens (eram grandes demais para guardar).', 8000); } }
  if (k === 'open') openFile();
  if (k === 'savePptx') save(true).then((ok) => ok && closeBackstage());
  if (k === 'pdf') doPdf(false);
  if (k === 'pdfOpen') doPdf(true);
  if (k === 'print') { closeBackstage(); doPrint(); }
});

// ---------- início ----------
window.api.onSaveThenClose(async () => { if (await save(false)) window.api.closeNow(); });
var cloud = initCloud({
  getPath: () => S.path,
  isDirty: () => S.dirty,
  reload: () => openFile(S.path),
  saveMine: () => save(false),
  saveAsIn: (dir) => save(true, false, dir || undefined),
  makePdf: async (target) => { buildPrint(); await waitImages($('printArea')); return cloudCall('cloud:pdf', { target }); },
  flash: (m) => flash(m, 6000),
});
const claude = initClaudeSlides({
  deck: () => deck, cur: () => cur, sel: () => [...sel], act, goTo, name: () => S.name,
  restore: (json) => { const media = deck.media; deck = JSON.parse(json); deck.media = media; cur = Math.min(cur, deck.slides.length - 1); sel.clear(); markDirty(); renderAll(); },
  snapshot: () => JSON.stringify({ ...deck, media: undefined }),
  stopEdit: () => { if (stage.editing) stage.stopEdit(); },
}, $('work'));
claude.onToggle((open) => document.querySelectorAll('[data-act="claudeToggle"]').forEach((b) => b.classList.toggle('on', open)));
Object.assign(actions, {
  claudeToggle: () => claude.toggle(),
  claudeOpen: () => claude.open(),
  claudeNew: () => { claude.open(); claude.reset(); },
  claudeSettings: () => claude.settings(),
  claudeDeck: () => claude.prefill('Crie uma apresentação sobre: '),
  claudeImprove: () => claude.ask(`Melhore o slide ${cur + 1}: deixe o título mais claro, os tópicos mais curtos e diretos (no máximo 6 por slide) e corrija o português. Mantenha o assunto e não apague imagens.`),
  claudeNotes: () => claude.ask('Escreva as anotações do apresentador de cada slide (2 a 4 frases, em linguagem falada, explicando o que dizer). Não mude o conteúdo dos slides.'),
  claudeReview: () => claude.ask('Revise a ortografia, a gramática e a pontuação de todos os textos da apresentação e corrija os erros. Não mude o sentido nem o estilo. No fim, liste o que foi corrigido.'),
});
initClaudeRibbon(claude);
window.__claude = claude;
window.__slides = { anim, get deck() { return deck; }, get cur() { return cur; }, sel, stage, actions, S, save, openFile, loadDeck, deckForSave, addSlide, insertShape, insertTable, insertTextBox, addImage, insertFormula, goTo, act, startShow, buildPrint, setLayout, undo, redo, exec, setView, previewAnimations };
// rascunho recuperável de uma sessão anterior
loadDeck(deck, S.name, null);
window.api.getLaunch().then((l) => {
  if (!l) return;
  if (l.open) openFile(l.open);
  else if (l.action === 'open') openFile();
  else if (l.theme) loadDeck(newDeck(l.theme), S.name, null);
  else if (l.recover) { const d = draft(); if (d) { loadDeck(d.deck, d.name, null); markDirty(); } }
});
{
  const d = draft();
  if (d && Date.now() - d.at < 7 * 864e5) flash(`Há uma apresentação não salva ("${d.name}"). Arquivo > Página Inicial para recuperar.`, 9000);
}
$('stage').focus({ preventScroll: true });
