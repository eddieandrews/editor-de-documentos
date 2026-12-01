// Nós do editor para citações e bibliografia (Biblioteca de referências).
//   citation:     inline, atômico. attrs: items [{ id, citeKey, item (CSL-JSON), locator, label, prefix, suffix, suppress }],
//                 html (texto já formatado pelo estilo), style (id do estilo), cid.
//   bibliography: bloco atômico. attrs: style, title, hanging, entries [html de cada referência].
// O texto formatado é recalculado por src/citations.js (citeproc via window.api.library.citeClusters).
import { Node } from '@tiptap/core';

const TAGS = { i: 'i', em: 'i', b: 'b', strong: 'b', sup: 'sup', sub: 'sub' };
// HTML do citeproc -> HTML seguro e simples (i, b, sup, sub e versalete); divs viram espaços
export function safeHtml(html) {
  const t = document.createElement('template');
  t.innerHTML = String(html || '').replace(/<\/div>\s*<div/gi, '</div> <div');
  const walk = (n) => {
    let out = '';
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out += c.textContent.replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x]));
      else if (c.nodeType === 1) {
        const tag = c.tagName.toLowerCase();
        const inner = walk(c);
        if (TAGS[tag]) out += `<${TAGS[tag]}>${inner}</${TAGS[tag]}>`;
        else if (tag === 'span' && /small-caps/.test(c.getAttribute('style') || '')) out += `<span style="font-variant:small-caps">${inner}</span>`;
        else if (tag === 'br') out += ' ';
        else out += inner;
      }
    }
    return out;
  };
  return walk(t.content);
}
export const plainText = (html) => { const t = document.createElement('template'); t.innerHTML = safeHtml(html); return t.content.textContent.replace(/\s+/g, ' ').trim(); };

const CSS = `
.ProseMirror .cite { background: var(--accent-soft2, #e4eef0); border-radius: 4px; padding: 0 1px; cursor: default; }
.ProseMirror .cite:hover { outline: 1px solid var(--accent-mid, #7fb3b8); }
.ProseMirror .cite.sel, .ProseMirror .cite.ProseMirror-selectednode { outline: 2px solid var(--accent, #0e6b73); }
.ProseMirror .cite.empty { color: #b3261e; }
.ProseMirror .bib-block { margin: 12px 0; padding: 4px 8px; border-left: 3px solid var(--accent-mid, #7fb3b8); background: color-mix(in srgb, var(--accent-soft2, #e4eef0) 35%, transparent); }
.ProseMirror .bib-block .bib-title { font-weight: 700; font-size: 16pt; margin: 8px 0 8px; }
.ProseMirror .bib-block .bib-e { margin: 0 0 6pt; }
.ProseMirror .bib-block.hang .bib-e { padding-left: 1.27cm; text-indent: -1.27cm; }
.ProseMirror .bib-block .bib-empty { color: var(--muted, #6b6b6b); font-style: italic; }
.ProseMirror .bib-block.ProseMirror-selectednode { outline: 2px solid var(--accent, #0e6b73); }
`;
let styled = false;
function ensureStyle() {
  if (styled) return;
  styled = true;
  const s = document.createElement('style');
  s.id = 'cite-style';
  s.textContent = CSS;
  document.head.appendChild(s);
}

export const onCiteEdit = { fn: null }; // preenchido por citations.js (evita importação circular)

export const Citation = Node.create({
  name: 'citation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return { items: { default: [] }, html: { default: '' }, style: { default: '' }, cid: { default: '' } };
  },
  parseHTML() {
    return [{ tag: 'span[data-cite]', getAttrs: (el) => { try { const o = JSON.parse(el.getAttribute('data-cite')); return { items: o.items || [], html: o.html || '', style: o.style || '', cid: o.cid || '' }; } catch { return false; } } }];
  },
  renderHTML({ node }) {
    const a = node.attrs;
    return ['span', { 'data-cite': JSON.stringify({ items: a.items, html: a.html, style: a.style, cid: a.cid }), class: 'cite' }, plainText(a.html) || '[?]'];
  },
  renderText({ node }) { return plainText(node.attrs.html) || '[?]'; },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      ensureStyle();
      const dom = document.createElement('span');
      dom.className = 'cite';
      dom.contentEditable = 'false';
      dom.title = 'Citação. Clique duas vezes (ou clique de novo) para editar';
      let cur = node;
      const paint = (n) => { const h = safeHtml(n.attrs.html); dom.innerHTML = h || '[?]'; dom.classList.toggle('empty', !h); dom.dataset.cite = (n.attrs.items || []).map((e) => e.id).join(','); };
      paint(node);
      let selected = false;
      const edit = () => { const p = getPos(); if (typeof p === 'number' && onCiteEdit.fn) onCiteEdit.fn(editor, p); };
      dom.addEventListener('dblclick', (e) => { e.preventDefault(); edit(); });
      let was = false;
      dom.addEventListener('mousedown', () => { was = selected; });
      dom.addEventListener('click', () => { if (was) edit(); });
      return {
        dom,
        update(n) {
          if (n.type !== cur.type) return false;
          if (n.attrs.html !== cur.attrs.html || n.attrs.items !== cur.attrs.items) paint(n);
          cur = n;
          return true;
        },
        selectNode() { selected = true; dom.classList.add('sel'); },
        deselectNode() { selected = false; dom.classList.remove('sel'); },
        stopEvent: (e) => e.type === 'dblclick' || e.type === 'click',
        ignoreMutation: () => true,
      };
    };
  },
});

export const Bibliography = Node.create({
  name: 'bibliography',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return { style: { default: '' }, title: { default: 'Referências' }, hanging: { default: false }, entries: { default: [] } };
  },
  parseHTML() {
    return [{ tag: 'div[data-bib]', getAttrs: (el) => { try { const o = JSON.parse(el.getAttribute('data-bib')); return { style: o.style || '', title: o.title == null ? 'Referências' : o.title, hanging: !!o.hanging, entries: o.entries || [] }; } catch { return false; } } }];
  },
  renderHTML({ node }) {
    const a = node.attrs;
    return ['div', { 'data-bib': JSON.stringify({ style: a.style, title: a.title, hanging: a.hanging, entries: a.entries }), class: 'bib-block' }, ...(a.entries || []).map((h) => ['p', plainText(h)])];
  },
  renderText({ node }) { return [node.attrs.title, ...(node.attrs.entries || []).map(plainText)].filter(Boolean).join('\n'); },
  addNodeView() {
    return ({ node }) => {
      ensureStyle();
      const dom = document.createElement('div');
      dom.contentEditable = 'false';
      dom.title = 'Bibliografia: atualizada automaticamente quando as citações mudam';
      let cur = node;
      const paint = (n) => {
        const a = n.attrs;
        dom.className = `bib-block${a.hanging ? ' hang' : ''}`;
        const es = (a.entries || []).map((h) => `<div class="bib-e">${safeHtml(h)}</div>`).join('') || '<div class="bib-empty">Bibliografia: insira citações para que as referências apareçam aqui.</div>';
        dom.innerHTML = `${a.title ? `<div class="bib-title">${String(a.title).replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x]))}</div>` : ''}${es}`;
      };
      paint(node);
      return {
        dom,
        update(n) { if (n.type !== cur.type) return false; if (n.attrs !== cur.attrs) paint(n); cur = n; return true; },
        selectNode() { dom.classList.add('ProseMirror-selectednode'); },
        deselectNode() { dom.classList.remove('ProseMirror-selectednode'); },
        stopEvent: () => false,
        ignoreMutation: () => true,
      };
    };
  },
});
