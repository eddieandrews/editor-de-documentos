// Ferramenta Comentar: nota, caixa de comentário, marcações de texto, caneta, formas, com cor, espessura e opacidade.
import { h } from '../util.js';
import { getAuthor, setAuthor } from '../model.js';
import { section, toolBtn, palette, slider } from './ui.js';

const KINDS = [
  ['note', 'noteTool', 'Nota adesiva'], ['comment', 'textBox', 'Caixa de texto'],
  ['highlight', 'highlighter', 'Realçar'], ['underline', 'underlineT', 'Sublinhar'], ['strike', 'strikeT', 'Riscar'], ['squiggly', 'squigglyT', 'Ondulado'],
  ['ink', 'pen', 'Caneta'], ['rect', 'rectShape', 'Retângulo'], ['ellipse', 'ellipseShape', 'Elipse'], ['line', 'lineShape', 'Linha'], ['arrow', 'arrowShape', 'Seta'],
];
const NO_WIDTH = ['highlight', 'underline', 'strike', 'squiggly', 'note', 'comment'];

let off = [];

export default {
  id: 'comment', label: 'Comentar', icon: 'commentTool', color: '#F9A825', order: 2,
  open(panel, ctx) {
    const A = ctx.annot;
    let kind = A.current() || 'highlight';
    if (!KINDS.some((k) => k[0] === kind)) kind = 'highlight';
    const grid = h('div', { class: 'tp-grid' });
    const btns = {};
    for (const [k, icon, label] of KINDS) { btns[k] = toolBtn({ icon, label, key: k, onClick: () => { kind = k; A.setTool(A.current() === k ? null : k); refresh(); } }); grid.append(btns[k]); }
    const styleBox = h('div');
    const title = h('div', { class: 'tp-h' });
    const pal = palette('', (c) => { A.setStyle(kind, kind === 'comment' ? { color: c } : { color: c }); applyLive(); });
    const width = slider({ label: 'Espessura', min: 0.5, max: 20, step: 0.5, value: 2, unit: ' pt', onInput: (v) => { A.setStyle(kind, { width: v }); applyLive(); } });
    const op = slider({ label: 'Opacidade', min: 10, max: 100, step: 5, value: 100, unit: '%', onInput: (v) => { A.setStyle(kind, { opacity: v / 100 }); applyLive(); } });
    styleBox.append(title, pal, width, op);
    const author = h('input', { type: 'text', value: getAuthor(), placeholder: 'Autor' });
    author.addEventListener('change', () => { setAuthor(author.value.trim() || 'Autor'); ctx.toast('Nome do autor atualizado.'); });

    // aplica a mudança de estilo ao objeto selecionado do mesmo tipo
    function applyLive() {
      const { page, objs } = ctx.selection();
      const o = objs.length === 1 ? objs[0] : null;
      if (!o) return;
      const st = A.styleOf(o.type);
      const patch = {};
      if (['highlight', 'underline', 'strike', 'squiggly'].includes(o.type)) { patch.color = st.color; patch.opacity = st.opacity ?? 1; }
      else if (o.type === 'note') patch.color = st.color;
      else if (o.type === 'comment') patch.color = st.color;
      else { patch.stroke = st.color; if (st.width) patch.width = st.width; patch.opacity = st.opacity ?? 1; }
      if (o.type === kind || true) { ctx.updateObj(page, o.id, patch); clearTimeout(applyLive.t); applyLive.t = setTimeout(() => ctx.commit('Alterar estilo'), 400); }
    }
    function refresh() {
      const cur = A.current();
      for (const [k, b] of Object.entries(btns)) b.classList.toggle('on', cur === k);
      const st = A.styleOf(kind);
      const label = KINDS.find((k) => k[0] === kind)[2];
      title.textContent = `Estilo: ${label}`;
      pal.set(st.color);
      width.style.display = NO_WIDTH.includes(kind) ? 'none' : '';
      width.set(st.width ?? 2);
      op.style.display = ['note', 'comment'].includes(kind) ? 'none' : '';
      op.set(Math.round((st.opacity ?? 1) * 100));
    }
    panel.replaceChildren(
      section('Ferramentas de comentário', grid),
      h('div', { class: 'tp-sec' }, styleBox),
      section('Autor', author, h('p', { class: 'tp-note' }, 'O nome aparece em todos os comentários que você criar.')),
      section('', h('p', { class: 'tp-note' }, 'Dica: selecione o texto no documento para realçar, sublinhar ou riscar. Dê duplo clique em um comentário para escrever ou responder.')),
    );
    refresh();
    off = [ctx.on('tool', () => { const c = A.current(); if (c && KINDS.some((k) => k[0] === c)) kind = c; refresh(); }), ctx.on('select', ({ objs }) => { if (objs.length === 1 && KINDS.some((k) => k[0] === objs[0].type)) { kind = objs[0].type; refresh(); } })];
  },
  close(ctx) { off.forEach((f) => f()); off = []; ctx?.annot?.setTool(null); },
};
