import { Extension, Node } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Fator entre o "múltiplo" de espaçamento do Word e o line-height do CSS (altura natural da linha da Aptos).
export const LH = 1.22;

const num = (v) => (v == null || v === '' || isNaN(+v) ? null : +v);

export const FontSize = Extension.create({
  name: 'fontSize',
  addGlobalAttributes() {
    return [{
      types: ['textStyle'],
      attributes: {
        fontSize: {
          default: null,
          parseHTML: (el) => el.style.fontSize || null,
          renderHTML: (a) => (a.fontSize ? { style: `font-size:${a.fontSize}` } : {}),
        },
      },
    }];
  },
  addCommands() {
    return {
      setFontSize: (size) => ({ chain }) => chain().setMark('textStyle', { fontSize: size }).run(),
    };
  },
});

// Formatação de parágrafo no modelo do Word: espaçamento, recuos, sombreamento e estilo.
export const ParagraphFormat = Extension.create({
  name: 'paragraphFormat',
  addGlobalAttributes() {
    const style = (prop, unit, el) => {
      const v = el.style[prop];
      return v && v.endsWith(unit) ? parseFloat(v) : null;
    };
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (el) => el.getAttribute('data-lh') || null,
            renderHTML: (a) => (a.lineHeight ? { 'data-lh': a.lineHeight, style: `line-height:${(+a.lineHeight * LH).toFixed(3)}` } : {}),
          },
          indentLeft: {
            default: null,
            parseHTML: (el) => style('marginLeft', 'cm', el),
            renderHTML: (a) => (a.indentLeft ? { style: `margin-left:${a.indentLeft}cm` } : {}),
          },
          indentRight: {
            default: null,
            parseHTML: (el) => style('marginRight', 'cm', el),
            renderHTML: (a) => (a.indentRight ? { style: `margin-right:${a.indentRight}cm` } : {}),
          },
          spaceBefore: {
            default: null,
            parseHTML: (el) => style('marginTop', 'pt', el),
            renderHTML: (a) => (num(a.spaceBefore) != null ? { style: `margin-top:${a.spaceBefore}pt` } : {}),
          },
          spaceAfter: {
            default: null,
            parseHTML: (el) => style('marginBottom', 'pt', el),
            renderHTML: (a) => (num(a.spaceAfter) != null ? { style: `margin-bottom:${a.spaceAfter}pt` } : {}),
          },
          shading: {
            default: null,
            parseHTML: (el) => el.getAttribute('data-shading'),
            renderHTML: (a) => (a.shading ? { 'data-shading': a.shading, style: `background-color:${a.shading}` } : {}),
          },
        },
      },
      {
        types: ['paragraph'],
        attributes: {
          pstyle: {
            default: null,
            parseHTML: (el) => el.getAttribute('data-pstyle'),
            renderHTML: (a) => (a.pstyle ? { 'data-pstyle': a.pstyle } : {}),
          },
        },
      },
    ];
  },
  addCommands() {
    const blocks = (state) => {
      const out = [];
      const { from, to } = state.selection;
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name === 'paragraph' || node.type.name === 'heading') out.push({ node, pos });
      });
      return out;
    };
    return {
      setParagraphAttrs: (attrs) => ({ state, tr, dispatch }) => {
        for (const { node, pos } of blocks(state)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
        if (dispatch) dispatch(tr);
        return true;
      },
      // Igual ao Word: dentro de lista muda o nível; fora dela, recua em passos de 1,25 cm.
      changeIndent: (dir) => ({ editor, state, tr, dispatch }) => {
        if (editor.isActive('listItem')) return dir > 0 ? editor.commands.sinkListItem('listItem') : editor.commands.liftListItem('listItem');
        if (editor.isActive('taskItem')) return dir > 0 ? editor.commands.sinkListItem('taskItem') : editor.commands.liftListItem('taskItem');
        for (const { node, pos } of blocks(state)) {
          const cur = node.attrs.indentLeft || 0;
          const next = Math.max(0, Math.round((cur + dir * 1.25) * 100) / 100);
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, indentLeft: next || null });
        }
        if (dispatch) dispatch(tr);
        return true;
      },
      // Aplica um estilo da galeria (Normal, Título 1..., Citação...)
      setStyle: (name) => ({ chain }) => {
        const m = /^h(\d)$/.exec(name);
        if (m) return chain().setHeading({ level: +m[1] }).run();
        return chain().setParagraph().updateAttributes('paragraph', { pstyle: name === 'normal' ? null : name }).run();
      },
    };
  },
  addKeyboardShortcuts() {
    return {
      // Título, Subtítulo e Citação voltam para Normal no próximo parágrafo, como no Word.
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        const node = $from.parent;
        const ps = node.type.name === 'paragraph' && node.attrs.pstyle;
        if (!ps || ps === 'noSpacing' || !empty || $from.parentOffset !== node.content.size) return false;
        return editor.chain().splitBlock().updateAttributes('paragraph', { pstyle: null }).run();
      },
    };
  },
});

// Tab insere tabulação (listas e tabelas tratam o Tab antes, por terem prioridade maior).
export const TabKey = Extension.create({
  name: 'tabKey',
  priority: 50,
  addKeyboardShortcuts() {
    return { Tab: ({ editor }) => editor.commands.insertContent('\t') };
  },
});

export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: 'div[data-page-break]' }],
  renderHTML: () => ['div', { 'data-page-break': '', class: 'page-break' }],
  addCommands() {
    return { setPageBreak: () => ({ commands }) => commands.insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }]) };
  },
  addKeyboardShortcuts() {
    return { 'Mod-Enter': () => this.editor.commands.setPageBreak() };
  },
});

const bgAttr = {
  background: {
    default: null,
    parseHTML: (el) => el.getAttribute('data-bg'),
    renderHTML: (a) => (a.background ? { 'data-bg': a.background, style: `background-color:${a.background}` } : {}),
  },
};
export const Cell = TableCell.extend({ addAttributes() { return { ...this.parent?.(), ...bgAttr }; } });
export const HeaderCell = TableHeader.extend({ addAttributes() { return { ...this.parent?.(), ...bgAttr }; } });

// Imagem na linha do texto (como o "Alinhado com o Texto" do Word), com alça para redimensionar.
export const ResizableImage = Image.extend({
  inline: true,
  group: 'inline',
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => num(el.getAttribute('width')) || num(parseFloat(el.style.width)) || null,
        renderHTML: (a) => (a.width ? { width: a.width } : {}),
      },
    };
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const wrap = document.createElement('span');
      wrap.className = 'img-wrap';
      const img = document.createElement('img');
      const handle = document.createElement('span');
      handle.className = 'img-handle';
      wrap.append(img, handle);
      const apply = (n) => {
        img.src = n.attrs.src;
        img.alt = n.attrs.alt || '';
        img.style.width = n.attrs.width ? `${n.attrs.width}px` : '';
      };
      apply(node);
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const rect = img.getBoundingClientRect();
        const startCss = img.offsetWidth;
        const move = (ev) => {
          const w = Math.max(16, startCss * ((rect.width + ev.clientX - startX) / rect.width));
          img.style.width = `${w}px`;
        };
        const up = () => {
          document.removeEventListener('mousemove', move);
          document.removeEventListener('mouseup', up);
          const w = Math.round(parseFloat(img.style.width));
          const pos = getPos();
          if (typeof pos === 'number') editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, width: w }));
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
      });
      return {
        dom: wrap,
        update(n) {
          if (n.type !== node.type) return false;
          node = n;
          apply(n);
          return true;
        },
        selectNode() { wrap.classList.add('sel'); },
        deselectNode() { wrap.classList.remove('sel'); },
        stopEvent: (e) => e.target === handle,
        ignoreMutation: () => true,
      };
    };
  },
});

// Destaca no texto todos os resultados da pesquisa (Painel de Navegação).
export const searchKey = new PluginKey('search');
export const Search = Extension.create({
  name: 'search',
  addStorage() { return { query: '', caseSensitive: false, results: [] }; },
  addCommands() {
    return {
      setSearch: (query, caseSensitive = false) => ({ tr, dispatch }) => {
        this.storage.query = query;
        this.storage.caseSensitive = caseSensitive;
        if (dispatch) dispatch(tr.setMeta(searchKey, true));
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    const storage = this.storage;
    const find = (doc) => {
      const out = [];
      const q = storage.query;
      if (!q) return out;
      const needle = storage.caseSensitive ? q : q.toLowerCase();
      doc.descendants((node, pos) => {
        if (!node.isText) return;
        const hay = storage.caseSensitive ? node.text : node.text.toLowerCase();
        for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + needle.length)) out.push({ from: pos + i, to: pos + i + q.length });
      });
      return out;
    };
    return [new Plugin({
      key: searchKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, old) {
          if (!tr.docChanged && !tr.getMeta(searchKey)) return old;
          storage.results = find(tr.doc);
          return DecorationSet.create(tr.doc, storage.results.map((r) => Decoration.inline(r.from, r.to, { class: 'search-hit' })));
        },
      },
      props: { decorations(state) { return searchKey.getState(state); } },
    })];
  },
});
