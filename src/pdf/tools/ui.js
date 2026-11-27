// Pequenos blocos de interface para os painéis das ferramentas.
import { h } from '../util.js';
import { PALETTE } from '../draw.js';
import { hydrateIcons } from '../../icons.js';

export const section = (title, ...kids) => h('div', { class: 'tp-sec' }, title ? h('div', { class: 'tp-h' }, title) : null, ...kids);

// botão de ferramenta com ícone e rótulo
export function toolBtn({ icon, label, title, onClick, key }) {
  const b = h('button', { class: 'tp-btn', title: title || label, 'data-key': key || '' }, h('i', { 'data-icon': icon }), h('span', {}, label));
  b.addEventListener('click', onClick);
  hydrateIcons(b);
  return b;
}

export function palette(current, onPick) {
  const wrap = h('div', { class: 'tp-pal' });
  const draw = (cur) => {
    wrap.replaceChildren(...PALETTE.map((c) => {
      const b = h('button', { class: `sw${(cur || '').toLowerCase() === c.toLowerCase() ? ' on' : ''}`, style: { background: c }, title: c });
      b.addEventListener('click', () => { onPick(c); draw(c); });
      return b;
    }), h('label', { class: 'sw custom', title: 'Outra cor' }, Object.assign(h('input', { type: 'color' }), { value: /^#[0-9a-f]{6}$/i.test(cur || '') ? cur : '#000000', oninput: null })));
    wrap.querySelector('input').addEventListener('input', (e) => { onPick(e.target.value); });
  };
  draw(current);
  wrap.set = draw;
  return wrap;
}

export function slider({ label, min, max, step = 1, value, unit = '', onInput }) {
  const out = h('span', { class: 'tp-val' }, `${value}${unit}`);
  const inp = h('input', { type: 'range', min, max, step, value });
  inp.addEventListener('input', () => { out.textContent = `${inp.value}${unit}`; onInput(+inp.value); });
  const row = h('label', { class: 'tp-row' }, h('span', {}, label), inp, out);
  row.set = (v) => { inp.value = v; out.textContent = `${v}${unit}`; };
  return row;
}
