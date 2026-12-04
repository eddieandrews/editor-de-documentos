// Notas de rodapé (minimas): nó inline atômico com o texto da nota; o número é automático (contador CSS)
// e a lista de notas aparece no fim do documento. No .docx viram w:footnoteReference + word/footnotes.xml.
import { Node } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { dialog, esc } from './menu.js';

const CSS = `
.ProseMirror { counter-reset: fn; }
.ProseMirror .fn-ref { counter-increment: fn; vertical-align: super; font-size: 0.75em; color: var(--accent, #0e6b73); cursor: pointer; }
.ProseMirror .fn-ref::after { content: counter(fn); }
.ProseMirror .fn-ref.ProseMirror-selectednode { outline: 2px solid var(--accent, #0e6b73); }
.ProseMirror .fn-list { counter-reset: fnl; margin-top: 24pt; padding-top: 6pt; border-top: 1px solid #888; width: 30%; min-width: 120px; font-size: 10pt; user-select: none; }
.ProseMirror .fn-list .fn-item { counter-increment: fnl; width: max-content; max-width: 600%; }
.ProseMirror .fn-list .fn-item::before { content: counter(fnl) ' '; vertical-align: super; font-size: 0.75em; }
`;
let styled = false;
const ensureStyle = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

export const editFootnote = { fn: null };

export const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() { return { text: { default: '' } }; },
  parseHTML() { return [{ tag: 'span[data-footnote]', getAttrs: (el) => ({ text: el.getAttribute('data-footnote') || '' }) }]; },
  renderHTML({ node }) { return ['span', { 'data-footnote': node.attrs.text, class: 'fn-ref', title: node.attrs.text }]; },
  renderText() { return ''; },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      ensureStyle();
      const dom = document.createElement('span');
      dom.className = 'fn-ref';
      dom.contentEditable = 'false';
      dom.title = node.attrs.text;
      dom.addEventListener('dblclick', (e) => { e.preventDefault(); const p = getPos(); if (typeof p === 'number') openNote(editor, p); });
      return {
        dom,
        update(n) { if (n.type.name !== 'footnote') return false; dom.title = n.attrs.text; return true; },
        stopEvent: (e) => e.type === 'dblclick',
        ignoreMutation: () => true,
      };
    };
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        decorations(state) {
          const notes = [];
          state.doc.descendants((n) => { if (n.type.name === 'footnote') notes.push(n.attrs.text); });
          if (!notes.length) return null;
          ensureStyle();
          return DecorationSet.create(state.doc, [Decoration.widget(state.doc.content.size, () => {
            const d = document.createElement('div');
            d.className = 'fn-list';
            d.contentEditable = 'false';
            notes.forEach((t) => { const p = document.createElement('div'); p.className = 'fn-item'; p.textContent = t; d.appendChild(p); });
            return d;
          }, { side: 1, key: 'fn:' + notes.join('\u0001') })]);
        },
      },
    })];
  },
});

function openNote(editor, pos) {
  const node = pos == null ? null : editor.state.doc.nodeAt(pos);
  const cur = node && node.type.name === 'footnote' ? node.attrs.text : '';
  dialog({
    title: node ? 'Editar Nota de Rodapé' : 'Inserir Nota de Rodapé',
    width: 420,
    body: `<textarea id="fnText" rows="4" style="width:100%">${esc(cur)}</textarea>`,
    buttons: [
      { label: 'OK', primary: true, run: (d) => {
        const text = d.$('#fnText').value.trim();
        if (node) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { text }));
        else editor.chain().focus().insertContent({ type: 'footnote', attrs: { text } }).run();
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
export const insertFootnote = (editor) => openNote(editor, null);
