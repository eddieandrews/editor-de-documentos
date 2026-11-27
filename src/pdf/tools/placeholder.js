import { h } from '../util.js';
import { hydrateIcons } from '../../icons.js';

// cria um módulo de ferramenta "em breve"
export function placeholder({ id, label, icon, color, order }) {
  return {
    id, label, icon, color, order,
    open(panel) {
      panel.replaceChildren(h('div', { class: 'tp-soon' }, h('div', { class: 'ti big', style: { background: color } }, h('i', { 'data-icon': icon })), h('b', {}, label), h('p', {}, 'Esta ferramenta chega em breve.')));
      hydrateIcons(panel);
    },
  };
}
