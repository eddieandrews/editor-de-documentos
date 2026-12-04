// Faixa de opções: guias, ações dos botões, menus suspensos e sincronização com a seleção.
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { app, $, CM, setPage, enterHF, exitHF, newDoc, saveDoc, flash, PAGE_SIZES, relayout } from './app.js';
import { openMenu, closeMenu, menu, fillItems, menuOpenFor, esc } from './menu.js';
import { HIGHLIGHTS } from '../docx/common.js';
import * as D from './dialogs.js';
import * as P from './panels.js';
import { extraActions, extraMenus, initExtras } from './extras.js';
import { citeActions, citeMenus } from './citations.js';
import { select as shellSelect } from './shell/shell.js';

const ed = () => app.editor;
const chain = () => ed().chain().focus();

export const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
const THEME_FONTS = { body: 'Aptos', heading: 'Aptos Display' };

// ---------- paletas ----------
const THEME = ['FFFFFF', '000000', 'E8E8E8', '0E2841', '156082', 'E97132', '196B24', '0F9ED5', 'A02B93', '4EA72E'];
const STANDARD = ['C00000', 'FF0000', 'FFC000', 'FFFF00', '92D050', '00B050', '00B0F0', '0070C0', '002060', '7030A0'];
const HL_ORDER = ['yellow', 'green', 'cyan', 'magenta', 'blue', 'red', 'darkBlue', 'darkCyan', 'darkGreen', 'darkMagenta', 'darkRed', 'darkYellow', 'darkGray', 'lightGray', 'black'];
const HL_NAMES = { yellow: 'Amarelo', green: 'Verde Brilhante', cyan: 'Turquesa', magenta: 'Rosa', blue: 'Azul', red: 'Vermelho', darkBlue: 'Azul Escuro', darkCyan: 'Azul-petróleo', darkGreen: 'Verde', darkMagenta: 'Violeta', darkRed: 'Vermelho Escuro', darkYellow: 'Amarelo Escuro', darkGray: 'Cinza 50%', lightGray: 'Cinza 25%', black: 'Preto' };

function shade(hex, f) {
  const n = parseInt(hex, 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(f >= 0 ? c + (255 - c) * f : c * (1 + f)));
  return ch.map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase();
}
function themeRows() {
  return THEME.map((c) => {
    const lum = parseInt(c.slice(0, 2), 16) + parseInt(c.slice(2, 4), 16) + parseInt(c.slice(4), 16);
    const steps = lum > 700 ? [-0.05, -0.15, -0.25, -0.35, -0.5] : lum < 60 ? [0.5, 0.35, 0.25, 0.15, 0.05] : [0.8, 0.6, 0.4, -0.25, -0.5];
    return [c, ...steps.map((s) => shade(c, s))];
  });
}
function colorPalette(anchor, { auto, autoLabel = 'Automático', onPick, more = true }) {
  openMenu(anchor, (el, close) => {
    const pal = document.createElement('div');
    pal.className = 'palette';
    const cols = themeRows();
    let html = '';
    if (auto) html += `<button class="mi" data-c="auto"><span class="swatch" style="background:${auto};margin-right:4px"></span>${esc(autoLabel)}</button>`;
    html += '<div class="plabel">Cores do Tema</div>';
    for (let r = 0; r < 6; r++) {
      html += `<div class="prow" style="${r === 1 ? 'margin-top:4px' : ''}">${cols.map((col) => `<button class="swatch" data-c="${col[r]}" style="background:#${col[r]}" title="#${col[r]}"></button>`).join('')}</div>`;
    }
    html += `<div class="plabel">Cores Padrão</div><div class="prow">${STANDARD.map((c) => `<button class="swatch" data-c="${c}" style="background:#${c}" title="#${c}"></button>`).join('')}</div>`;
    if (more) html += '<div class="msep"></div><label class="mi" style="cursor:default"><span class="ck"></span>Mais Cores... <input type="color" style="margin-left:auto;width:36px;height:22px;border:none;padding:0"></label>';
    pal.innerHTML = html;
    pal.addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      close();
      onPick(b.dataset.c === 'auto' ? null : `#${b.dataset.c}`);
    });
    pal.querySelector('input[type=color]')?.addEventListener('change', (e) => { close(); onPick(e.target.value.toUpperCase()); });
    el.appendChild(pal);
  });
}

// ---------- estado atual ----------
let lastFontColor = '#FF0000';
let lastHighlight = '#FFFF00';
let lastShading = null;
let painter = null; // { marks, sticky }

function blockDom() {
  const { view, state } = ed();
  try {
    const dom = view.domAtPos(state.selection.from).node;
    return dom.nodeType === 1 ? dom : dom.parentElement;
  } catch { return null; }
}
export function currentFontSize() {
  const fs = ed().getAttributes('textStyle').fontSize;
  if (fs) return parseFloat(fs);
  const el = blockDom();
  if (!el) return 11;
  return Math.round(parseFloat(getComputedStyle(el).fontSize) * 0.75 * 2) / 2;
}
export function currentFontLabel() {
  const ff = ed().getAttributes('textStyle').fontFamily;
  if (ff) return ff.split(',')[0].replace(/["']/g, '');
  const headingish = ed().isActive('heading', { level: 1 }) || ed().isActive('heading', { level: 2 }) || ed().isActive('paragraph', { pstyle: 'title' });
  return headingish ? `${THEME_FONTS.heading} (Títulos)` : `${THEME_FONTS.body} (Corpo)`;
}
export function currentStyle() {
  for (let l = 1; l <= 6; l++) if (ed().isActive('heading', { level: l })) return `h${l}`;
  const ps = ed().getAttributes('paragraph').pstyle;
  return ps || 'normal';
}

// ---------- estilos ----------
export const STYLES = [
  { id: 'normal', label: 'Normal', css: 'font-size:15px' },
  { id: 'noSpacing', label: 'Sem Espaçamento', css: 'font-size:15px' },
  { id: 'h1', label: 'Título 1', css: "font:26px 'Aptos Display',Aptos,sans-serif;color:#0F4761" },
  { id: 'h2', label: 'Título 2', css: "font:21px 'Aptos Display',Aptos,sans-serif;color:#0F4761" },
  { id: 'h3', label: 'Título 3', css: 'font-size:18px;color:#0F4761' },
  { id: 'h4', label: 'Título 4', css: 'font-size:15px;font-style:italic;color:#0F4761' },
  { id: 'title', label: 'Título', css: "font:30px 'Aptos Display',Aptos,sans-serif;letter-spacing:-.5px" },
  { id: 'subtitle', label: 'Subtítulo', css: 'font-size:17px;color:#595959;letter-spacing:.8px' },
  { id: 'quote', label: 'Citação', css: 'font-size:15px;font-style:italic;color:#404040' },
  { id: 'intenseQuote', label: 'Citação Intensa', css: 'font-size:15px;font-style:italic;color:#0F4761' },
];
export const applyStyle = (id) => chain().setStyle(id).run();

function buildGallery() {
  // o seletor de estilos (#stylePick) abre menus.styles; a galeria em grade só existe se o HTML ainda a tiver
  const g = $('styleGallery');
  if (!g) return;
  g.innerHTML = STYLES.map((s) => `<button data-style="${s.id}" title="${esc(s.label)}"><span style="${s.css}">${esc(s.label)}</span></button>`).join('');
  g.addEventListener('mousedown', (e) => e.preventDefault());
  g.addEventListener('click', (e) => {
    const b = e.target.closest('[data-style]');
    if (b) applyStyle(b.dataset.style);
  });
}

// ---------- mudança de maiúsculas/minúsculas ----------
function changeCase(mode) {
  const { state, view } = ed();
  const { from, to } = state.selection;
  if (from === to) return;
  const tr = state.tr;
  let sentenceStart = true;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return;
    const s = Math.max(from, pos);
    const e = Math.min(to, pos + node.text.length);
    const text = node.text.slice(s - pos, e - pos);
    let out = text;
    if (mode === 'upper') out = text.toLocaleUpperCase('pt-BR');
    else if (mode === 'lower') out = text.toLocaleLowerCase('pt-BR');
    else if (mode === 'title') out = text.toLocaleLowerCase('pt-BR').replace(/(^|[\s(“"'-])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('pt-BR'));
    else if (mode === 'toggle') out = [...text].map((c) => (c === c.toLocaleUpperCase('pt-BR') ? c.toLocaleLowerCase('pt-BR') : c.toLocaleUpperCase('pt-BR'))).join('');
    else if (mode === 'sentence') {
      out = '';
      for (const c of text.toLocaleLowerCase('pt-BR')) {
        if (sentenceStart && /\p{L}/u.test(c)) { out += c.toLocaleUpperCase('pt-BR'); sentenceStart = false; } else out += c;
        if (/[.!?]/.test(c)) sentenceStart = true;
      }
    }
    if (out !== text) tr.replaceWith(tr.mapping.map(s), tr.mapping.map(e), state.schema.text(out, node.marks));
  });
  tr.setSelection(TextSelection.create(tr.doc, from, to));
  view.dispatch(tr);
  view.focus();
}

// ---------- classificar parágrafos ----------
function sortParagraphs() {
  const { state, view } = ed();
  const { $from, $to } = state.selection;
  const parentDepth = $from.sharedDepth($to.pos);
  const parent = $from.node(parentDepth);
  const startIdx = $from.index(parentDepth);
  const endIdx = $to.index(parentDepth);
  if (endIdx <= startIdx) { flash('Selecione os parágrafos que deseja classificar'); return; }
  const nodes = [];
  for (let i = startIdx; i <= endIdx; i++) nodes.push(parent.child(i));
  const sorted = [...nodes].sort((a, b) => a.textContent.localeCompare(b.textContent, 'pt-BR', { sensitivity: 'base', numeric: true }));
  let start = $from.start(parentDepth);
  for (let i = 0; i < startIdx; i++) start += parent.child(i).nodeSize;
  const end = start + nodes.reduce((s, n) => s + n.nodeSize, 0);
  view.dispatch(state.tr.replaceWith(start, end, sorted));
  view.focus();
}

// ---------- pincel de formatação ----------
function startPainter(sticky) {
  const { state } = ed();
  const marks = state.selection.$from.marks();
  painter = { marks, sticky, para: ed().getAttributes('paragraph') };
  document.body.style.cursor = 'copy';
  $('editor').querySelector('.ProseMirror').style.cursor = 'copy';
  document.querySelector('[data-act="painter"]').classList.add('on');
}
function stopPainter() {
  painter = null;
  document.body.style.cursor = '';
  const pm = $('editor').querySelector('.ProseMirror');
  if (pm) pm.style.cursor = '';
  document.querySelector('[data-act="painter"]')?.classList.remove('on');
}
function applyPainter() {
  if (!painter) return;
  const { state, view } = ed();
  const { from, to, empty } = state.selection;
  if (empty) return;
  let tr = state.tr;
  for (const t of Object.values(state.schema.marks)) tr = tr.removeMark(from, to, t);
  for (const m of painter.marks) tr = tr.addMark(from, to, m);
  view.dispatch(tr);
  if (!painter.sticky) stopPainter();
}
export const painterActive = () => !!painter;
export { stopPainter };

// ---------- inserções ----------
export function insertImageFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/png,image/jpeg,image/gif,image/bmp,image/webp,image/svg+xml';
  inp.multiple = true;
  inp.onchange = async () => {
    for (const f of inp.files) {
      const src = await imageToDataUrl(f);
      if (src) chain().setImage({ src, alt: f.name.replace(/\.[^.]+$/, '') }).run();
    }
  };
  inp.click();
}
// O Word não lê WebP/SVG embutidos: converte para PNG.
export function imageToDataUrl(file) {
  return new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => {
      const url = fr.result;
      if (/^data:image\/(png|jpe?g|gif|bmp);/i.test(url)) return resolve(url);
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || 600;
        c.height = img.naturalHeight || 400;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => resolve(null);
      img.src = url;
    };
    fr.readAsDataURL(file);
  });
}
function tableGrid(anchor) {
  openMenu(anchor, (el, close) => {
    el.innerHTML = `<div class="tgrid"><div class="tg-head">Inserir Tabela</div><div class="cells">${'<span></span>'.repeat(80)}</div></div><div class="msep"></div>`;
    const cells = [...el.querySelectorAll('.cells span')];
    const head = el.querySelector('.tg-head');
    let pick = [0, 0];
    el.querySelector('.cells').addEventListener('mousemove', (e) => {
      const i = cells.indexOf(e.target);
      if (i < 0) return;
      pick = [Math.floor(i / 10) + 1, (i % 10) + 1];
      cells.forEach((c, j) => c.classList.toggle('on', Math.floor(j / 10) < pick[0] && j % 10 < pick[1]));
      head.textContent = `Tabela ${pick[1]}x${pick[0]}`;
    });
    el.querySelector('.cells').addEventListener('click', () => {
      if (!pick[0]) return;
      close();
      chain().insertTable({ rows: pick[0], cols: pick[1], withHeaderRow: false }).run();
    });
    fillItems(el, [{ label: 'Inserir Tabela...', icon: 'table', run: D.insertTableDialog }], close);
  });
}
const SYMBOLS = '©®™§¶†‡•…–—‰€£¥¢°±×÷≠≈≤≥∞√∑∏∫∂µπΩαβγδλσφ←↑→↓↔⇒⇔✓✔✗☐☑★☆♥♦♣♠☺¼½¾¹²³ªº«»¿¡'.split('');
function symbolGrid(anchor) {
  openMenu(anchor, (el, close) => {
    el.innerHTML = `<div class="symgrid">${SYMBOLS.map((s) => `<button title="U+${s.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}">${s}</button>`).join('')}</div>`;
    el.querySelector('.symgrid').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      close();
      chain().insertContent(b.textContent).run();
    });
  });
}

// ---------- ações ----------
const can = (fn) => () => fn(chain()).run();
export const actions = {
  // arquivo
  save: () => saveDoc(false),
  undo: can((c) => c.undo()),
  redo: can((c) => c.redo()),
  // área de transferência
  paste: () => { ed().commands.focus(); window.api.clipboard('paste'); },
  pastePlain: () => { ed().commands.focus(); window.api.clipboard('pasteAndMatchStyle'); },
  cut: () => { ed().commands.focus(); window.api.clipboard('cut'); },
  copy: () => { ed().commands.focus(); window.api.clipboard('copy'); },
  painter: () => (painter ? stopPainter() : startPainter(false)),
  // fonte
  bold: can((c) => c.toggleBold()),
  italic: can((c) => c.toggleItalic()),
  underline: can((c) => c.toggleUnderline()),
  strike: can((c) => c.toggleStrike()),
  sub: can((c) => c.unsetSuperscript().toggleSubscript()),
  sup: can((c) => c.unsetSubscript().toggleSuperscript()),
  grow: () => stepFont(1),
  shrink: () => stepFont(-1),
  clearFormat: can((c) => c.unsetAllMarks().setParagraph().updateAttributes('paragraph', { pstyle: null, textAlign: null, lineHeight: null, indentLeft: null, indentRight: null, spaceBefore: null, spaceAfter: null, shading: null })),
  fontColor: () => chain().setColor(lastFontColor).run(),
  highlight: () => chain().toggleHighlight({ color: lastHighlight }).run(),
  fontDialog: () => D.fontDialog(),
  // parágrafo
  bullets: can((c) => c.toggleBulletList()),
  numbering: can((c) => c.toggleOrderedList()),
  tasks: can((c) => c.toggleTaskList()),
  outdent: can((c) => c.changeIndent(-1)),
  indent: can((c) => c.changeIndent(1)),
  sort: sortParagraphs,
  marks: () => { document.body.classList.toggle('marks'); relayout(); app.emit('selection'); },
  alignLeft: can((c) => c.setTextAlign('left')),
  alignCenter: can((c) => c.setTextAlign('center')),
  alignRight: can((c) => c.setTextAlign('right')),
  justify: can((c) => c.setTextAlign('justify')),
  shading: () => chain().setParagraphAttrs({ shading: lastShading }).run(),
  paragraphDialog: () => D.paragraphDialog(),
  // estilos
  galleryUp: () => { if ($('styleGallery')) $('styleGallery').scrollTop -= 76; },
  galleryDown: () => { if ($('styleGallery')) $('styleGallery').scrollTop += 76; },
  // edição
  find: () => P.openNav(true),
  navOpen: () => ($('navpane').hidden ? P.openNav(false) : P.closeNav()), // o mesmo botão abre e fecha
  goto: () => D.replaceDialog('goto'),
  exportDoc: () => P.openBackstage('export'),
  replace: () => D.replaceDialog('replace'),
  selectAll: () => ed().commands.focus() && ed().commands.selectAll(),
  // inserir
  blankPage: can((c) => c.insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }, { type: 'pageBreak' }])),
  pageBreak: can((c) => c.setPageBreak()),
  image: insertImageFile,
  link: () => D.linkDialog(),
  dateTime: () => D.dateTimeDialog(),
  hr: can((c) => c.setHorizontalRule()),
  // layout
  pageDialog: () => D.pageDialog(),
  // revisão
  spelling: () => {
    const pm = ed().view.dom;
    const onNow = pm.getAttribute('spellcheck') !== 'false';
    pm.setAttribute('spellcheck', onNow ? 'false' : 'true');
    $('spellBtn').classList.toggle('on', !onNow);
    flash(onNow ? 'Verificação ortográfica desativada' : 'Verificação ortográfica ativada (sublinhado vermelho; clique com o botão direito para sugestões)');
  },
  wordCount: () => D.wordCountDialog(),
  // exibir
  printLayout: () => P.setWeb(false),
  webLayout: () => P.setWeb(true),
  zoomDialog: () => D.zoomDialog(),
  zoom100: () => P.setZoom(1),
  zoomIn: () => P.setZoom(Math.min(5, Math.round((app.zoom + 0.1) * 10) / 10)),
  zoomOut: () => P.setZoom(Math.max(0.1, Math.round((app.zoom - 0.1) * 10) / 10)),
  onePage: () => P.fitPage(),
  pageWidth: () => P.fitWidth(),
  closeNav: () => P.closeNav(),
  // ajuda
  shortcuts: () => D.shortcutsDialog(),
  ...extraActions,
  ...citeActions,
  // tabela
  rowAbove: can((c) => c.addRowBefore()),
  rowBelow: can((c) => c.addRowAfter()),
  colLeft: can((c) => c.addColumnBefore()),
  colRight: can((c) => c.addColumnAfter()),
  mergeCells: can((c) => c.mergeCells()),
  splitCell: can((c) => c.splitCell()),
  // imagem
  imgReset: () => updateImage({ width: null }),
  altText: () => D.altTextDialog(),
  // cabeçalho e rodapé
  closeHF: exitHF,
  // backstage
  closeBackstage: () => P.closeBackstage(),
  closeDoc: () => { P.closeBackstage(); newDoc(); },
  goStart: async () => {
    const { confirmDiscard } = await import('./app.js');
    if (await confirmDiscard()) window.api.switchMode('start');
  },
  goSheet: async () => {
    const { confirmDiscard } = await import('./app.js');
    if (await confirmDiscard()) window.api.switchMode('sheet');
  },
  goSlides: async () => {
    const { confirmDiscard } = await import('./app.js');
    if (await confirmDiscard()) window.api.switchMode('slides');
  },
  goPdf: async () => {
    const { confirmDiscard } = await import('./app.js');
    if (await confirmDiscard()) window.api.switchMode('pdf');
  },
  goBoard: async () => {
    const { confirmDiscard } = await import('./app.js');
    if (await confirmDiscard()) window.api.switchMode('board');
  },
  goLatex: async () => {
    const { confirmDiscard } = await import('./app.js');
    if (await confirmDiscard()) window.api.switchMode('latex');
  },
};

function stepFont(dir) {
  const cur = currentFontSize();
  let next;
  if (dir > 0) next = SIZES.find((s) => s > cur) || cur + 10;
  else next = [...SIZES].reverse().find((s) => s < cur) || Math.max(1, cur - 1);
  chain().setFontSize(`${next}pt`).run();
}
export function updateImage(attrs) {
  const sel = ed().state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'image') return;
  ed().view.dispatch(ed().state.tr.setNodeMarkup(sel.from, undefined, { ...sel.node.attrs, ...attrs }).setSelection(NodeSelection.create(ed().state.doc, sel.from)));
}

// ---------- menus ----------
const MARGINS = [
  { label: 'Normal', m: { top: 2.5, bottom: 2.5, left: 3, right: 3 } },
  { label: 'Estreita', m: { top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 } },
  { label: 'Moderada', m: { top: 2.54, bottom: 2.54, left: 1.91, right: 1.91 } },
  { label: 'Larga', m: { top: 2.54, bottom: 2.54, left: 5.08, right: 5.08 } },
  { label: 'Office 2003 Padrão', m: { top: 2.54, bottom: 2.54, left: 3.17, right: 3.17 } },
];
const fmt = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
const sameMargins = (a, b) => ['top', 'bottom', 'left', 'right'].every((k) => Math.abs(a[k] - b[k]) < 0.01);

export const menus = {
  ...extraMenus,
  ...citeMenus,
  paste: (a) => menu(a, [
    { head: 'Opções de Colagem:' },
    { label: 'Manter Formatação Original', icon: 'paste', run: actions.paste },
    { label: 'Manter Somente Texto', icon: 'paste', run: actions.pastePlain },
  ]),
  font: (a) => P.fontMenu(a),
  size: (a) => openMenu(a, (el, close) => {
    const cur = currentFontSize();
    fillItems(el, SIZES.map((s) => ({ label: String(s).replace('.', ','), checked: s === cur, run: () => chain().setFontSize(`${s}pt`).run() })), close);
  }, { className: 'sizes' }),
  case: (a) => menu(a, [
    { label: 'Primeira letra da frase em maiúscula.', run: () => changeCase('sentence') },
    { label: 'minúsculas', run: () => changeCase('lower') },
    { label: 'MAIÚSCULAS', run: () => changeCase('upper') },
    { label: 'Colocar Cada Palavra em Maiúscula', run: () => changeCase('title') },
    { label: 'aLTERNAR mAIÚSC./mINÚSC.', run: () => changeCase('toggle') },
  ]),
  highlight: (a) => openMenu(a, (el, close) => {
    el.innerHTML = `<div class="palette"><div class="prow" style="flex-wrap:wrap;width:${5 * 30}px;gap:6px">${HL_ORDER.map((k) => `<button class="swatch" style="width:24px;height:24px;background:#${HIGHLIGHTS[k]}" data-c="#${HIGHLIGHTS[k]}" title="${HL_NAMES[k]}"></button>`).join('')}</div></div><div class="msep"></div>`;
    el.querySelector('.palette').addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      close();
      lastHighlight = b.dataset.c;
      $('hlBar').style.background = lastHighlight;
      chain().setHighlight({ color: lastHighlight }).run();
    });
    fillItems(el, [{ label: 'Nenhuma Cor', run: () => chain().unsetHighlight().run() }], close);
  }),
  fontColor: (a) => colorPalette(a, {
    auto: '#000',
    onPick: (c) => {
      if (!c) return chain().unsetColor().run();
      lastFontColor = c;
      $('fcBar').style.background = c;
      chain().setColor(c).run();
    },
  }),
  shading: (a) => colorPalette(a, {
    auto: '#fff', autoLabel: 'Sem Cor',
    onPick: (c) => {
      lastShading = c;
      $('shBar').style.background = c || 'transparent';
      chain().setParagraphAttrs({ shading: c }).run();
    },
  }),
  cellShading: (a) => colorPalette(a, {
    auto: '#fff', autoLabel: 'Sem Cor',
    onPick: (c) => chain().setCellAttribute('background', c).run(),
  }),
  bullets: (a) => menu(a, [
    { head: 'Biblioteca de Marcadores' },
    { label: '●  Marcador', checked: ed().isActive('bulletList'), run: () => !ed().isActive('bulletList') && chain().toggleBulletList().run() },
    { label: 'Nenhum', run: () => ed().isActive('bulletList') && chain().toggleBulletList().run() },
    '-',
    { label: 'Alterar Nível da Lista: Aumentar', icon: 'indent', run: actions.indent },
    { label: 'Alterar Nível da Lista: Diminuir', icon: 'outdent', run: actions.outdent },
  ]),
  numbering: (a) => menu(a, [
    { head: 'Biblioteca de Numeração' },
    { label: '1.  2.  3.', checked: ed().isActive('orderedList'), run: () => !ed().isActive('orderedList') && chain().toggleOrderedList().run() },
    { label: 'Nenhum', run: () => ed().isActive('orderedList') && chain().toggleOrderedList().run() },
    '-',
    { label: 'Definir Valor de Numeração...', disabled: !ed().isActive('orderedList'), run: D.numberingStartDialog },
  ]),
  tasks: (a) => menu(a, [
    { label: 'Lista de Verificação (☐)', checked: ed().isActive('taskList'), run: actions.tasks },
  ]),
  lineSpacing: (a) => {
    const cur = ed().getAttributes(ed().isActive('heading') ? 'heading' : 'paragraph').lineHeight;
    const val = cur ? +cur : null;
    menu(a, [
      ...[1, 1.08, 1.15, 1.5, 2, 2.5, 3].map((v) => ({ label: fmt(v), checked: val === v || (!val && v === 1.08), run: () => chain().setParagraphAttrs({ lineHeight: v === 1.08 ? null : String(v) }).run() })),
      '-',
      { label: 'Opções de Espaçamento de Linha...', run: D.paragraphDialog },
      '-',
      { label: 'Adicionar Espaço Antes do Parágrafo', icon: 'lineSpacing', run: () => chain().setParagraphAttrs({ spaceBefore: 12 }).run() },
      { label: 'Remover Espaço Depois do Parágrafo', icon: 'lineSpacing', run: () => chain().setParagraphAttrs({ spaceAfter: 0 }).run() },
    ]);
  },
  styles: (a) => menu(a, [
    ...STYLES.map((s) => ({ label: s.label, style: s.css.replace(/font-size:\d+px/, 'font-size:14px').replace(/font:\d+px/, 'font:15px'), checked: currentStyle() === s.id, run: () => applyStyle(s.id) })),
    '-',
    { label: 'Limpar Formatação', icon: 'clear', run: actions.clearFormat },
  ]),
  find: (a) => menu(a, [
    { label: 'Localizar', icon: 'find', run: actions.find },
    { label: 'Localização Avançada...', icon: 'find', run: () => D.replaceDialog('find') },
    { label: 'Ir para...', icon: 'select', run: () => D.replaceDialog('goto') },
  ]),
  select: (a) => menu(a, [{ label: 'Selecionar Tudo', icon: 'select', sub: 'Ctrl+T', run: actions.selectAll }]),
  table: (a) => tableGrid(a),
  symbol: (a) => symbolGrid(a),
  header: (a) => menu(a, [
    { label: 'Editar Cabeçalho', icon: 'header', run: () => enterHF('head') },
    { label: 'Remover Cabeçalho', disabled: !app.page.header, run: () => setPage({ header: '' }) },
  ]),
  footer: (a) => menu(a, [
    { label: 'Editar Rodapé', icon: 'footer', run: () => enterHF('foot') },
    { label: 'Remover Rodapé', disabled: !app.page.footer, run: () => setPage({ footer: '' }) },
  ]),
  pageNumber: (a) => menu(a, [
    { label: 'Fim da Página (Centralizado)', icon: 'pageNumber', checked: app.page.pageNumbers, run: () => setPage({ pageNumbers: true }) },
    { label: 'Remover Números de Página', disabled: !app.page.pageNumbers, run: () => setPage({ pageNumbers: false }) },
  ]),
  margins: (a) => openMenu(a, (el, close) => {
    fillItems(el, [
      ...MARGINS.map((x) => ({
        label: x.label, icon: 'margins', checked: sameMargins(app.page.margins, x.m),
        sub: `Superior: ${fmt(x.m.top)} cm   Inferior: ${fmt(x.m.bottom)} cm   Esquerda: ${fmt(x.m.left)} cm   Direita: ${fmt(x.m.right)} cm`,
        run: () => setPage({ margins: x.m }),
      })),
      '-',
      { label: 'Margens Personalizadas...', run: () => D.pageDialog('margins') },
    ], close);
  }, { className: 'marginlist' }),
  orientation: (a) => menu(a, [
    { label: 'Retrato', icon: 'printLayout', checked: app.page.orientation === 'portrait', run: () => setPage({ orientation: 'portrait' }) },
    { label: 'Paisagem', icon: 'orientation', checked: app.page.orientation === 'landscape', run: () => setPage({ orientation: 'landscape' }) },
  ]),
  pageSize: (a) => menu(a, [
    ...Object.entries(PAGE_SIZES).map(([name, [w, h]]) => ({ label: name, sub: `${fmt(w)} cm x ${fmt(h)} cm`, icon: 'size', checked: app.page.size === name, run: () => setPage({ size: name, width: w, height: h }) })),
    '-',
    { label: 'Mais Tamanhos de Papel...', run: () => D.pageDialog('paper') },
  ]),
  breaks: (a) => menu(a, [
    { head: 'Quebras de Página' },
    { label: 'Página', sub: 'Marca o ponto em que uma página termina e a próxima começa.', icon: 'pageBreak', run: actions.pageBreak },
  ]),
  tableDelete: (a) => menu(a, [
    { label: 'Excluir Colunas', icon: 'deleteTable', run: () => chain().deleteColumn().run() },
    { label: 'Excluir Linhas', icon: 'deleteTable', run: () => chain().deleteRow().run() },
    { label: 'Excluir Tabela', icon: 'deleteTable', run: () => chain().deleteTable().run() },
  ]),
};

// ---------- guias ----------
export function selectTab(name) {
  if (name === 'file') { P.openBackstage('home'); return; }
  shellSelect(name);
}
const activeTab = () => document.querySelector('#tabs .tab.active')?.dataset.tab;

function showCtx(name, show) {
  const t = document.querySelector(`#tabs [data-tab="${name}"]`);
  if (!t || t.hidden === !show) return;
  t.hidden = !show;
  if (!show && activeTab() === name) selectTab('text');
}

// ---------- sincronização ----------
const on = (act, v) => document.querySelectorAll(`[data-act="${act}"]`).forEach((b) => b.classList.toggle('on', !!v));
export function sync() {
  const e = ed();
  if (!e) return;
  on('bold', e.isActive('bold')); on('italic', e.isActive('italic'));
  on('underline', e.isActive('underline')); on('strike', e.isActive('strike'));
  on('sub', e.isActive('subscript')); on('sup', e.isActive('superscript'));
  on('bullets', e.isActive('bulletList')); on('numbering', e.isActive('orderedList')); on('tasks', e.isActive('taskList'));
  const align = e.getAttributes(e.isActive('heading') ? 'heading' : 'paragraph').textAlign || 'left';
  on('alignLeft', align === 'left'); on('alignCenter', align === 'center'); on('alignRight', align === 'right'); on('justify', align === 'justify');
  on('marks', document.body.classList.contains('marks'));
  on('printLayout', !app.web); on('webLayout', app.web);
  if (document.activeElement !== $('fontInput')) $('fontInput').value = currentFontLabel();
  if (document.activeElement !== $('sizeInput')) $('sizeInput').value = String(currentFontSize()).replace('.', ',');
  const st = currentStyle();
  document.querySelectorAll('#styleGallery [data-style]').forEach((b) => b.classList.toggle('on', b.dataset.style === st));
  if ($('stylePickLabel')) $('stylePickLabel').textContent = STYLES.find((x) => x.id === st)?.label || 'Normal';
  document.querySelectorAll('.hd-ico[data-act="undo"]').forEach((b) => (b.style.opacity = e.can().undo() ? 1 : 0.4));
  document.querySelectorAll('.hd-ico[data-act="redo"]').forEach((b) => (b.style.opacity = e.can().redo() ? 1 : 0.4));

  // campos de parágrafo (guia Layout)
  const el = blockDom()?.closest('p, h1, h2, h3, h4, h5, h6');
  if (el) {
    const cs = getComputedStyle(el);
    const setv = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
    setv('indL', Math.round((parseFloat(cs.marginLeft) / CM) * 100) / 100);
    setv('indR', Math.round((parseFloat(cs.marginRight) / CM) * 100) / 100);
    setv('spB', Math.round(parseFloat(cs.marginTop) * 0.75 * 10) / 10);
    setv('spA', Math.round(parseFloat(cs.marginBottom) * 0.75 * 10) / 10);
  }

  // guias contextuais
  const sel = e.state.selection;
  const inTable = e.isActive('table') || sel instanceof CellSelection;
  const isImg = sel instanceof NodeSelection && sel.node.type.name === 'image';
  showCtx('table', inTable);
  showCtx('picture', isImg);
  showCtx('hf', !!app.hfEdit);
  if (inTable) {
    const $f = sel.$from;
    for (let d = $f.depth; d > 0; d--) {
      if ($f.node(d).type.name === 'table') {
        $('tblHeaderRow').checked = $f.node(d).firstChild.firstChild.type.name === 'tableHeader';
        break;
      }
    }
  }
  if (isImg && document.activeElement !== $('imgW')) {
    const dom = e.view.nodeDOM(sel.from);
    const img = dom && dom.querySelector ? dom.querySelector('img') : null;
    const px = sel.node.attrs.width || (img && img.offsetWidth) || 0;
    $('imgW').value = Math.round((px / CM) * 100) / 100;
  }
  if (app.hfEdit) { $('hfPageNum').checked = !!app.page.pageNumbers; $('hfTop').value = app.page.headerDist; $('hfBottom').value = app.page.footerDist; }
}

// ---------- ligação com o DOM ----------
export function initRibbon() {
  buildGallery();
  document.addEventListener('mousedown', (e) => {
    // botões da faixa não roubam o foco do texto
    if (!(e.target instanceof Element)) return;
    if (e.target.closest('#ribbon button, #titlebar button, #statusbar button, #tabs button, .menu button') && !e.target.closest('.dialog')) { e.preventDefault(); return; }
    // clique em área vazia (cinza ao redor da folha, barras): o cursor continua no texto (antes o foco ia para o vazio e a digitação se perdia)
    if (e.target.closest('#scroller, #titlebar, #statusbar, #ribbon, #tabs, #docarea') && !e.target.closest('#sheet, input, textarea, select, label, a, [contenteditable], .dialog, .menu, #doctitle')
      && document.activeElement?.closest?.('.ProseMirror')) e.preventDefault();
  });
  document.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const b = e.target.closest('[data-act], [data-menu]');
    if (!b || b.closest('.dialog')) return;
    if (b.dataset.menu) {
      if (menuOpenFor(b)) { closeMenu(); return; }
      menus[b.dataset.menu]?.(b);
      return;
    }
    if (menuOpenFor(b)) { closeMenu(); return; } // botão que abre menu (ex.: Apresentar ▾): apertar de novo fecha
    const fn = actions[b.dataset.act];
    if (fn) { closeMenu(); fn(); }
  });
  document.querySelector('[data-act="painter"]').addEventListener('dblclick', () => startPainter(true));
  $('editor').addEventListener('mouseup', () => setTimeout(applyPainter, 0));

  // caixas de fonte e tamanho
  const fontInput = $('fontInput');
  fontInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = fontInput.value.replace(/\s*\((Corpo|Títulos)\)$/, '').trim();
      if (v) chain().setFontFamily(v).run();
    } else if (e.key === 'Escape') { ed().commands.focus(); }
  });
  fontInput.addEventListener('focus', () => fontInput.select());
  const sizeInput = $('sizeInput');
  sizeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = parseFloat(sizeInput.value.replace(',', '.'));
      if (v >= 1 && v <= 1638) chain().setFontSize(`${Math.round(v * 2) / 2}pt`).run();
      else sync();
    } else if (e.key === 'Escape') { ed().commands.focus(); }
  });
  sizeInput.addEventListener('focus', () => sizeInput.select());

  // guia Layout: recuos e espaçamento
  const num = (id, fn) => $(id).addEventListener('change', () => { const v = parseFloat($(id).value); if (!isNaN(v)) fn(v); });
  num('indL', (v) => chain().setParagraphAttrs({ indentLeft: v || null }).run());
  num('indR', (v) => chain().setParagraphAttrs({ indentRight: v || null }).run());
  num('spB', (v) => chain().setParagraphAttrs({ spaceBefore: v }).run());
  num('spA', (v) => chain().setParagraphAttrs({ spaceAfter: v }).run());
  num('imgW', (v) => updateImage({ width: Math.round(v * CM) }));
  $('tblHeaderRow').addEventListener('change', () => chain().toggleHeaderRow().run());
  $('hfPageNum').addEventListener('change', (e) => setPage({ pageNumbers: e.target.checked }));
  num('hfTop', (v) => setPage({ headerDist: v }));
  num('hfBottom', (v) => setPage({ footerDist: v }));

  initExtras();
  app.on('change', sync);
  app.on('selection', sync);
  app.on('hf', sync);
  app.on('page', sync);
  sync();
}

