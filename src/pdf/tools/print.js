import { h } from '../util.js';
import { hydrateIcons } from '../../icons.js';

export default {
  id: 'print', label: 'Imprimir', icon: 'print', color: '#455A64', order: 11,
  open(panel, ctx) {
    const b = h('button', { class: 'btn primary' }, 'Imprimir...');
    b.addEventListener('click', () => ctx.print());
    panel.replaceChildren(h('div', { class: 'tp-sec' }, h('div', { class: 'tp-h' }, 'Imprimir'), h('p', { class: 'tp-note' }, 'Imprime todas as páginas, a página atual ou um intervalo, com as alterações feitas.'), b));
    hydrateIcons(panel);
  },
};
