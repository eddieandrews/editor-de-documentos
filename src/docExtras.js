// Extensões do documento: fórmula (LaTeX, em linha e exibida), sumário automático e comentários.
import { Node, Mark } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import katex from 'katex';
import { openFormulaDialog, ensureFormulaStyle } from './formula/editor.js';

// ---------- Fórmula ----------
// attrs: latex, display, color, size (px), png (data URL, usada se a equação não converter para OMML no .docx), w (largura da png, px)
const fxAttrs = () => ({
  latex: { default: '' },
  display: { default: false },
  color: { default: '#000000' },
  size: { default: 18 },
  png: { default: null },
  w: { default: null },
});
const fxData = (a) => JSON.stringify({ l: a.latex, d: a.display ? 1 : 0, c: a.color, s: a.size });
const fxParse = (el) => {
  try {
    const o = JSON.parse(el.getAttribute('data-fx'));
    return { latex: o.l, display: o.d === 1, color: o.c || '#000000', size: o.s || 18 };
  } catch { return false; }
};

function fxPaint(dom, a, block) {
  dom.style.color = a.color && a.color !== '#000000' ? a.color : '';
  dom.style.fontSize = a.size ? `${a.size}px` : '';
  try {
    dom.innerHTML = katex.renderToString(a.latex || '', { displayMode: block, throwOnError: true, output: 'html', strict: 'ignore', trust: false });
    dom.classList.remove('fx-bad');
  } catch {
    dom.textContent = a.latex || '';
    dom.classList.add('fx-bad');
  }
}

function formulaNode(name, block) {
  return Node.create({
    name,
    group: block ? 'block' : 'inline',
    inline: !block,
    atom: true,
    selectable: true,
    draggable: !block,
    addAttributes: fxAttrs,
    parseHTML: () => [{ tag: block ? 'div[data-fx]' : 'span[data-fx]', getAttrs: (el) => { const a = fxParse(el); return a ? { ...a, display: block } : false; } }],
    renderHTML: ({ node }) => [block ? 'div' : 'span', { 'data-fx': fxData(node.attrs), class: block ? 'fx-block' : 'fx-inline' }, node.attrs.latex],
    renderText: ({ node }) => (block ? `$$${node.attrs.latex}$$` : `$${node.attrs.latex}$`),
    addNodeView() {
      return ({ node, getPos, editor }) => {
        ensureFormulaStyle();
        const dom = document.createElement(block ? 'div' : 'span');
        dom.className = block ? 'fx-block' : 'fx-inline';
        dom.contentEditable = 'false';
        dom.title = 'Clique duas vezes para editar a fórmula';
        let cur = node.attrs;
        fxPaint(dom, cur, block);
        dom.addEventListener('dblclick', (e) => { e.preventDefault(); const p = getPos(); if (typeof p === 'number') editFormulaAt(editor, p); });
        return {
          dom,
          update(n) {
            if (n.type !== node.type) return false;
            node = n;
            if (['latex', 'color', 'size'].some((k) => n.attrs[k] !== cur[k])) fxPaint(dom, n.attrs, block);
            cur = n.attrs;
            return true;
          },
          selectNode() { dom.classList.add('sel'); },
          deselectNode() { dom.classList.remove('sel'); },
          stopEvent: (e) => e.type === 'dblclick',
          ignoreMutation: () => true,
        };
      };
    },
  });
}
export const Formula = formulaNode('formula', false);
export const FormulaBlock = formulaNode('formulaBlock', true);

const fromDialog = (r) => ({ latex: r.latex, color: r.color, size: r.size, png: r.png || null, w: r.width || null });

// Insere uma fórmula (resultado de openFormulaDialog) na posição do cursor.
export function insertFormula(editor, r) {
  const a = fromDialog(r);
  if (r.display) return editor.chain().focus().insertContent([{ type: 'formulaBlock', attrs: { ...a, display: true } }, { type: 'paragraph' }]).run();
  return editor.chain().focus().insertContent({ type: 'formula', attrs: { ...a, display: false } }).run();
}

export async function editFormulaAt(editor, pos) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || !/^formula/.test(node.type.name)) return;
  const block = node.type.name === 'formulaBlock';
  const r = await openFormulaDialog({ latex: node.attrs.latex, display: block, color: node.attrs.color, size: node.attrs.size });
  if (!r) return;
  // o documento pode ter mudado enquanto o diálogo estava aberto
  const now = editor.state.doc.nodeAt(pos);
  if (!now || now.type !== node.type || now.attrs.latex !== node.attrs.latex) return;
  if (!!r.display === block) {
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...fromDialog(r), display: block }));
  } else {
    editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
    insertFormula(editor, r);
  }
  editor.view.focus();
}

// Fórmula selecionada (ou null).
export function selectedFormulaPos(editor) {
  const s = editor.state.selection;
  return s instanceof NodeSelection && /^formula/.test(s.node.type.name) ? s.from : null;
}

// ---------- Sumário ----------
const TOC_LEVELS = 3;
function pageOf(el) {
  const app = window.__app;
  if (!app || app.web || !app.pages.length) return 1;
  const sheet = document.getElementById('sheet');
  const t = (el.getBoundingClientRect().top - sheet.getBoundingClientRect().top) / (app.zoom || 1);
  const i = app.pages.findIndex((p) => t >= p.top && t < p.top + p.height);
  return (i < 0 ? 0 : i) + 1;
}
export function collectHeadings(editor) {
  const out = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'heading' || node.attrs.level > TOC_LEVELS || !node.textContent.trim()) return;
    const dom = editor.view.nodeDOM(pos);
    out.push({ text: node.textContent.trim(), level: node.attrs.level, page: dom && dom.getBoundingClientRect ? pageOf(dom) : 1, idx: out.length });
  });
  return out;
}
export function gotoHeading(editor, idx) {
  let n = -1;
  let at = null;
  editor.state.doc.descendants((node, pos) => {
    if (at != null || node.type.name !== 'heading' || node.attrs.level > TOC_LEVELS || !node.textContent.trim()) return;
    if (++n === idx) at = pos;
  });
  if (at == null) return false;
  editor.chain().focus().setTextSelection(at + 1).run();
  const dom = editor.view.nodeDOM(at);
  dom?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  return true;
}
// Atualiza todos os sumários do documento; devolve quantos foram atualizados.
export function refreshToc(editor) {
  const entries = collectHeadings(editor);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const tr = editor.state.tr;
  let n = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'toc') return;
    n++;
    if (!same(node.attrs.entries, entries)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, entries });
  });
  if (tr.docChanged || tr.steps.length) editor.view.dispatch(tr);
  return n;
}
export function insertToc(editor) {
  editor.chain().focus().insertContent([{ type: 'toc', attrs: { entries: collectHeadings(editor) } }, { type: 'paragraph' }]).run();
  // a página de cada título só fica certa depois que o layout assenta com o sumário no lugar
  setTimeout(() => refreshToc(editor), 700);
}

export const Toc = Node.create({
  name: 'toc',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return { entries: { default: [], parseHTML: (el) => { try { return JSON.parse(el.getAttribute('data-toc')); } catch { return []; } }, renderHTML: (a) => ({ 'data-toc': JSON.stringify(a.entries || []) }) } };
  },
  parseHTML: () => [{ tag: 'div[data-toc]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', { ...HTMLAttributes, class: 'toc-block' }, ['p', {}, 'Sumário'], ...(node.attrs.entries || []).map((e) => ['p', {}, e.text])],
  addNodeView() {
    return ({ node, editor }) => {
      const dom = document.createElement('div');
      dom.className = 'toc-block';
      dom.contentEditable = 'false';
      const paint = (n) => {
        const es = n.attrs.entries || [];
        dom.innerHTML = `<div class="toc-head"><span>Sumário</span><button type="button" class="toc-refresh" title="Atualizar sumário">Atualizar</button></div>${es.length
          ? es.map((e) => `<a class="toc-row" data-idx="${e.idx}" style="padding-left:${((e.level || 1) - 1) * 0.55}cm" href="#"><span class="toc-t"></span><span class="toc-dots"></span><span class="toc-p">${e.page || ''}</span></a>`).join('')
          : '<div class="toc-empty">Nenhum título encontrado. Use os estilos Título 1 a Título 3 e clique em Atualizar.</div>'}`;
        [...dom.querySelectorAll('.toc-t')].forEach((s, i) => { s.textContent = es[i].text; });
      };
      paint(node);
      dom.addEventListener('click', (e) => {
        const a = e.target.closest('.toc-row');
        const b = e.target.closest('.toc-refresh');
        if (a) { e.preventDefault(); gotoHeading(editor, +a.dataset.idx); } else if (b) { e.preventDefault(); refreshToc(editor); }
      });
      return {
        dom,
        update(n) { if (n.type !== node.type) return false; node = n; paint(n); return true; },
        selectNode() { dom.classList.add('sel'); },
        deselectNode() { dom.classList.remove('sel'); },
        stopEvent: (e) => e.type === 'click' || e.type === 'mousedown' && !!e.target.closest?.('.toc-refresh, .toc-row'),
        ignoreMutation: () => true,
      };
    };
  },
});

// ---------- Comentários ----------
// A marca guarda só o id; texto, autor e data ficam em app.page.comments (salvos em word/comments.xml no .docx).
export const Comment = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '',
  addAttributes() {
    return { id: { default: null, parseHTML: (el) => el.getAttribute('data-comment'), renderHTML: (a) => (a.id != null ? { 'data-comment': a.id } : {}) } };
  },
  parseHTML: () => [{ tag: 'span[data-comment]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', { ...HTMLAttributes, class: 'cmt' }, 0],
});
