// Diálogo "Paleta de cores": duas cartas grandes (Cereja e Tradicional) com amostras de cada app e uma
// miniatura da interface. Clicar numa carta aplica a paleta na hora, em todas as janelas abertas.
import { dialog, esc } from './menu.js';
import { hydrateIcons } from './icons.js';
import { APPS, CEREJA, TRADICIONAL, getPalette, setPalette } from './theme.js';

const OPCOES = [
  { id: 'cereja', titulo: 'Cereja', sub: 'padrão do app', desc: 'Identidade própria: a cereja do PDF como base e matizes complementares em cada ferramenta (verde-azulado, sálvia, âmbar, ardósia, ameixa), com superfícies quentes.', cores: CEREJA, marca: CEREJA.pdf.accent },
  { id: 'tradicional', titulo: 'Tradicional', sub: 'cinzas clássicos', desc: 'Os mesmos matizes de cada ferramenta, um pouco mais vivos, sobre as superfícies cinzas clássicas e neutras.', cores: TRADICIONAL, marca: TRADICIONAL.word.accent },
];

const CSS = `
.pal-intro { margin: 0 0 14px; color: #424242; line-height: 1.45; }
.pal-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.pal-card { display: flex; flex-direction: column; gap: 10px; text-align: left; padding: 14px; border: 2px solid #d6d6d6; border-radius: 12px; background: #fff; cursor: pointer; }
.pal-card:hover { border-color: #a8a8a8; }
.pal-card.on { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft2, #dbe8fb); }
.pal-head { display: flex; align-items: flex-start; gap: 10px; }
.pal-head b { font-size: 16px; font-weight: 600; display: block; }
.pal-head small { color: #616161; font-size: 12px; }
.pal-head > span:first-child { flex: 1; }
.pal-tick { width: 24px; height: 24px; border-radius: 50%; border: 2px solid #c6c6c6; display: grid; place-items: center; color: #fff; flex: none; }
.pal-tick i { width: 14px; height: 14px; visibility: hidden; }
.pal-card.on .pal-tick { background: var(--accent); border-color: var(--accent); }
.pal-card.on .pal-tick i { visibility: visible; }
.pal-card.on .pal-tick svg { stroke-width: 2.4; }
.pal-desc { font-size: 12px; color: #424242; line-height: 1.4; min-height: 34px; }
.pal-prev { display: flex; height: 74px; border-radius: 8px; overflow: hidden; border: 1px solid #e1e1e1; background: #f5f5f5; }
.pal-prev .nav { width: 54px; flex: none; padding: 8px 8px; display: flex; flex-direction: column; gap: 5px; }
.pal-prev .nav i { display: block; height: 5px; border-radius: 3px; background: rgba(255,255,255,.55); }
.pal-prev .nav i:first-child { background: #fff; width: 60%; margin-bottom: 4px; }
.pal-prev .main { flex: 1; padding: 8px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; align-content: start; }
.pal-prev .main span { height: 24px; border-radius: 4px; background: #fff; border-top: 4px solid; }
.pal-prev .main em { grid-column: 1 / 4; height: 14px; width: 46px; border-radius: 3px; background: var(--btn); }
.pal-sw { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.pal-sw div { display: flex; flex-direction: column; gap: 4px; font-size: 11.5px; color: #333; min-width: 0; }
.pal-sw .bar { display: flex; height: 34px; border-radius: 7px; overflow: hidden; border: 1px solid rgba(0,0,0,.08); }
.pal-sw .bar i { display: block; }
.pal-sw .bar i:nth-child(1) { flex: 1.1; } .pal-sw .bar i:nth-child(2) { flex: 2.4; } .pal-sw .bar i:nth-child(3) { flex: 1.1; } .pal-sw .bar i:nth-child(4) { flex: 1; }
.pal-note { margin: 12px 0 0; font-size: 12px; color: #616161; }
`;

function card(o) {
  const nav = `<div class="nav" style="background:${o.marca}"><i></i><i></i><i></i><i></i></div>`;
  const cards = ['word', 'sheet', 'slides'].map((a) => `<span style="border-top-color:${o.cores[a].accent}"></span>`).join('');
  const prev = `<div class="pal-prev" style="--btn:${o.cores.word.accent}">${nav}<div class="main">${cards}<em></em></div></div>`;
  const sw = APPS.map((a) => {
    const c = o.cores[a.id];
    return `<div><span class="bar"><i style="background:${c.dark}"></i><i style="background:${c.accent}"></i><i style="background:${c.hover}"></i><i style="background:${c.soft2}"></i></span>${esc(a.nome)}</div>`;
  }).join('');
  return `<button class="pal-card" data-pal="${o.id}" role="radio" aria-checked="false"><div class="pal-head"><span><b>${esc(o.titulo)} <small>(${esc(o.sub)})</small></b></span><span class="pal-tick"><i data-icon="check"></i></span></div>${prev}<div class="pal-sw">${sw}</div><div class="pal-desc">${esc(o.desc)}</div></button>`;
}

export function openPaletteDialog() {
  const body = document.createElement('div');
  body.innerHTML = `<style>${CSS}</style><p class="pal-intro">Escolha as cores do aplicativo. A mudança vale na hora, para todas as janelas abertas, e fica salva.</p><div class="pal-cards" role="radiogroup">${OPCOES.map(card).join('')}</div><p class="pal-note">Cada amostra mostra, da esquerda para a direita: cor escura, cor principal, cor de destaque e cor de seleção.</p>`;
  hydrateIcons(body);
  const mark = () => {
    const atual = getPalette();
    body.querySelectorAll('.pal-card').forEach((b) => {
      const on = b.dataset.pal === atual;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
  };
  body.addEventListener('click', (e) => {
    const b = e.target.closest('.pal-card');
    if (!b) return;
    setPalette(b.dataset.pal);
    mark();
  });
  window.addEventListener('palettechange', mark);
  mark();
  dialog({ title: 'Paleta de cores', width: 780, body, buttons: [{ label: 'Fechar', primary: true }] });
}
