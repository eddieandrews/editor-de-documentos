// Paleta de cores do aplicativo. Duas opções, guardadas em localStorage ('app-palette'):
//   'cereja'     (padrão): cada app mantém o seu matiz (Word azul, Planilhas verde, Apresentações laranja,
//                LaTeX azul-petróleo, Claude terracota) mas adota o caráter da cereja do Editor de PDF:
//                tons profundos de joia, levemente frios, com a mesma escada de claridade/saturação.
//   'tradicional': exatamente as cores de hoje (Office); não injeta nada.
// Este módulo deve ser o PRIMEIRO import de cada janela: ele marca <html data-palette> e injeta o <style> de
// sobreposições antes de o resto da interface ser montada. Janelas abertas acompanham o evento 'storage'.
//
// Como as cores foram derivadas (em OKLCH): cada app usa o seu matiz H. O destaque ("accent") tem a claridade
// L e o croma C da cereja (L .465, C .175); "dark" = L-.075 e C×.83; "hover" = L+.075 e C×1.17; "soft" e "soft2"
// = L .966/.940 e C .015/.031, com o matiz levado ~6° para o lado "vinho" (o rosado frio de #FDF0F3/#FFE3E8).
// Valores fora da gama sRGB têm o croma reduzido. Ajustes finos: Planilhas C .125 (o verde não tem mais croma
// nessa claridade), Apresentações L .525 e Claude L .545 (para continuarem laranja/terracota e não virarem a
// própria cereja). Todos os "accent" têm texto branco ≥ 4,5:1 e texto sobre branco ≥ 4,5:1.

import { WARM, designTokens, designCss } from './design.js';

const KEY = 'app-palette';
export const PALETTE_IDS = ['cereja', 'tradicional'];
export const DEFAULT_PALETTE = 'cereja';

export const APPS = [
  { id: 'word', nome: 'Documentos' },
  { id: 'sheet', nome: 'Planilhas' },
  { id: 'slides', nome: 'Apresentações' },
  { id: 'pdf', nome: 'PDF' },
  { id: 'board', nome: 'Quadro' },
  { id: 'latex', nome: 'LaTeX' },
  { id: 'claude', nome: 'Claude' },
];

// Escada da cereja por app (accent, dark, hover, soft, soft2, mid, bd, ...).
export const CEREJA = {
  word: { accent: '#2250b7', dark: '#193e8f', hover: '#2b64e0', soft: '#eff4fe', soft2: '#e3ebfe', mid: '#b5caf9', bd: '#cbd8f3', hov: '#e5e6eb', prs: '#d9dbe2', line: '#dee0e5', hdr: '#dce6ff', hdr2: '#cfdcff', soft0: '#f7f9ff', rgb: '34,80,183' },
  sheet: { accent: '#0b6c43', dark: '#015533', hover: '#0d8553', soft: '#ebf7f1', soft2: '#daf2e5', mid: '#a3d9bb', bd: '#c2e0cf', hov: '#e3e8e5', prs: '#d6ddda', line: '#dce1de', hdr: '#d2eee0', hdr2: '#c0e7d3', soft0: '#f5fbf7', rgb: '11,108,67' },
  slides: { accent: '#b63921', dark: '#922f1c', hover: '#db4426', soft: '#fef0ee', soft2: '#ffe4e0', mid: '#f5baaf', bd: '#f1cec8', hov: '#eae5e4', prs: '#e1d9d8', line: '#e5dedd', hdr: '#fdded9', hdr2: '#fcd1ca', soft0: '#fef7f6', rgb: '182,57,33' },
  claude: { accent: '#a95533', dark: '#88452a', hover: '#ca653c', soft: '#fef1ed', soft2: '#ffe5dd', mid: '#f4bca9', bd: '#f0cfc4', hov: '#eae5e4', prs: '#e1d9d7', line: '#e4dedd', hdr: '#fcdfd6', hdr2: '#fbd2c5', soft0: '#fef7f5', rgb: '169,85,51' },
  pdf: { accent: '#A4133C', dark: '#800F2F', hover: '#C9184A', soft: '#FDF0F3', soft2: '#FFE3E8', mid: '#f5b8be', bd: '#f1cdd0', hov: '#EAE5E7', prs: '#E0D9DC', line: '#E4DEE0', hdr: '#fddddf', hdr2: '#fcd0d3', soft0: '#fef7f7', rgb: '164,19,61' },
  latex: { accent: '#055b9e', dark: '#00467e', hover: '#0571c2', soft: '#edf4fe', soft2: '#dfecff', mid: '#abcef8', bd: '#c5daf2', hov: '#e4e7eb', prs: '#d8dce1', line: '#dde0e5', hdr: '#d7e8fe', hdr2: '#c7defe', soft0: '#f6f9ff', rgb: '5,91,158' },
  board: { accent: '#9f6700', dark: '#835401', hover: '#bd7b06', soft: '#fbf2ea', soft2: '#f8e8d8', mid: '#e7c498', bd: '#e9d4bc', hov: '#e9e6e2', prs: '#dfdad4', line: '#e3dfdb', hdr: '#f7e2ce', hdr2: '#f4d7ba', soft0: '#fdf8f3', rgb: '159,103,0' },
  present: { accent: '#af2934', dark: '#8b2129', hover: '#d5313f', soft: '#fef0f0', soft2: '#ffe4e4', mid: '#f5b9b8', bd: '#f1cecd', hov: '#eae5e5', prs: '#e1d9d9', line: '#e5dede', hdr: '#fddddd', hdr2: '#fcd0d0', soft0: '#fff7f7', rgb: '175,41,52' },
};

// As cores de hoje (só para os mostruários do seletor; a interface "tradicional" usa o CSS original).
export const TRADICIONAL = {
  word: { accent: '#185abd', dark: '#1651aa', hover: '#2b6fd6', soft2: '#dbe8fb' },
  sheet: { accent: '#217346', dark: '#185c37', hover: '#2a8a55', soft2: '#d2e4d8' },
  slides: { accent: '#c43e1c', dark: '#a5341a', hover: '#d8512e', soft2: '#fbe3da' },
  pdf: { accent: '#A4133C', dark: '#800F2F', hover: '#C9184A', soft2: '#FFE3E8' },
  latex: { accent: '#185abd', dark: '#1651aa', hover: '#2b6fd6', soft2: '#dbe8fb' },
  claude: { accent: '#d97757', dark: '#c4633f', hover: '#e58a6b', soft2: '#fbeee8' },
  board: { accent: '#d48806', dark: '#ad6f00', hover: '#e69a14', soft2: '#fdebc8' },
};

const ladder = (p) => `--accent:${p.accent};--accent-dark:${p.dark};--accent-hover:${p.hover};--accent-soft:${p.soft};--accent-soft2:${p.soft2};--accent-mid:${p.mid};--accent-bd:${p.bd};--accent-rgb:${p.rgb};--accent-soft0:${p.soft0};`;
// neutros comuns e quentes (os do PDF) em todos os modos; o matiz do app fica só no accent
const neutrals = () => `--hover:${WARM.hover};--pressed:${WARM.pressed};--line:${WARM.line};`;

function buildCss() {
  const C = CEREJA;
  const P = 'html[data-palette="cereja"]';
  const sl = `${P} body.slidesmode`;
  return `
${P} {
  ${ladder(C.word)}${neutrals()}${designTokens()}
  --ico-blue:${C.word.accent}; --app-word:${C.word.accent}; --app-sheet:${C.sheet.accent}; --app-slides:${C.slides.accent}; --app-slides-soft:${C.slides.soft2};
  --app-pdf:${C.pdf.accent}; --app-board:${C.board.accent}; --app-claude:${C.claude.accent}; --app-present:${C.present.accent};
  --blue:${C.word.accent}; --blue-dark:${C.word.dark}; --blue-bd:${C.word.bd}; --blue-soft:${C.word.soft}; --blue-soft2:${C.word.soft2}; --blue-rgb:${C.word.rgb};
  --cl-accent:${C.claude.accent}; --cl-accent-soft:${C.claude.soft}; --cl-ink:${C.claude.dark}; --cl-hover:${C.claude.hover}; --cl-mid:${C.claude.bd}; --cl-soft2:${C.claude.soft2}; --cl-soft0:${C.claude.soft0};
  --pr-accent:${C.claude.hover}; --pr-soft:${C.claude.mid};
}
${P} body.sheetmode { ${ladder(C.sheet)}${neutrals()} --grid-sel:rgba(${C.sheet.rgb},.12); --grid-hdr:${C.sheet.hdr}; --grid-hdr2:${C.sheet.hdr2}; }
${P} body.slidesmode { ${ladder(C.slides)}${neutrals()} --sl-sel:${C.slides.accent}; }
${P} body.latex { ${ladder(C.latex)}${neutrals()} }
${P} body.boardmode { ${ladder(C.board)}${neutrals()} --canvas:${WARM.canvas}; }
${P} body.pdfmode { --accent-soft0:${C.pdf.soft0}; --accent-mid:${C.pdf.mid}; --accent-bd:${C.pdf.bd}; --accent-rgb:${C.pdf.rgb}; --accent-hover:${C.pdf.hover}; }

/* Apresentações: o slides.css usa o laranja literal; sobrepõe cada regra com a escada nova */
${sl} .tab.active::after { background: var(--accent); }
${sl} .btn.primary { background: var(--accent); border-color: var(--accent); }
${sl} .btn.primary:hover { background: var(--accent-dark); }
${sl} .bs-nav { background: var(--accent); }
${sl} .bs-nav button:hover, ${sl} .bs-nav button.active { background: var(--accent-dark); }
${sl} .sm.on, ${sl} .big.on { background: var(--accent-soft2); border-color: var(--accent-mid); }
${P} .th .n .star { color: var(--accent); }
${P} .th.sel .box { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
${P} .th.sel.multi .box { border-color: var(--accent-mid); box-shadow: 0 0 0 1px var(--accent-mid); }
${P} .th.drop-before::before, ${P} .th.drop-after::after { background: var(--accent); }
${P} .ap-item.on, ${P} .layout-grid button.on { background: var(--accent-soft2); }
${P} .table-pick button.on { border-color: var(--accent) !important; background: var(--accent-soft2); }
${P} .theme-gallery button.on { outline-color: var(--accent); }
${P} .fx-gallery button.on { background: var(--accent-soft2); border-color: var(--accent-mid); }
${P} .selbox { border-color: var(--accent); }
${P} .marquee { border-color: var(--accent); background: rgba(var(--accent-rgb),.08); }

/* tela inicial: a barra lateral é a cereja (marca do app); cada cartão leva a cor do seu app */
${P}:has(.st-nav) { ${ladder(C.pdf)} }
${P} .st-nav { background: ${C.pdf.accent}; }
${P} .rec .tx { color: ${C.latex.accent}; }
${P} .st-nav button:hover { background: rgba(255,255,255,.16); }
${P} .st-nav { --app-pdf: #F0627F; }
${P} body.pdfmode .tb-present, ${P} body.pdfmode .tb-present-dd { color: var(--accent-dark); }
${P} .mode.app-word { ${ladder(C.word)} }
${P} .mode.app-sheet { ${ladder(C.sheet)} }
${P} .mode.app-slides { ${ladder(C.slides)} }
${P} .mode.app-latex { ${ladder(C.latex)} }
${P} .mode.app-present { ${ladder(C.present)} }
${P} .mode:hover { box-shadow: 0 6px 20px rgba(var(--accent-rgb),.14), 0 0 0 1px var(--accent); }
${P} .mode.pdf-mode { ${ladder(C.pdf)} }
${P} .mode.board-mode { ${ladder(C.board)} }
${P} .st-nav { --app-board: #F6B33D; }
${designCss(P)}`;
}

export function getPalette() {
  try {
    const v = localStorage.getItem(KEY);
    return PALETTE_IDS.includes(v) ? v : DEFAULT_PALETTE;
  } catch { return DEFAULT_PALETTE; }
}

let styleEl = null;
function apply(id) {
  const root = document.documentElement;
  if (root.dataset.palette !== id) root.dataset.palette = id;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'palette-style';
    (document.head || root).appendChild(styleEl);
  }
  styleEl.textContent = id === 'cereja' ? buildCss() : '';
  // quem desenha em canvas (grade da planilha etc.) relê as variáveis CSS
  window.dispatchEvent(new Event('palettechange'));
}

export function setPalette(id) {
  if (!PALETTE_IDS.includes(id)) return;
  try { localStorage.setItem(KEY, id); } catch { /* sem armazenamento: vale só nesta janela */ }
  apply(id);
}

apply(getPalette());
window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) apply(getPalette()); });

// Atalho "Paleta de cores" no menu Arquivo (backstage) de cada modo, sem mexer nos HTML dos modos.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act="goBoard"]');
  if (b && document.body.classList.contains('latex')) window.api.switchMode('board'); // o projeto LaTeX salva sozinho ao sair (beforeunload)
});

function addBackstageButton() {
  const nav = document.querySelector('#backstage .bs-nav');
  if (!nav || nav.querySelector('[data-pal]')) return;
  const b = document.createElement('button');
  b.dataset.pal = 'open';
  b.title = 'Escolher a paleta de cores do aplicativo';
  b.innerHTML = '<i data-icon="palette"></i>Paleta de cores';
  b.addEventListener('click', () => import('./paletteDialog.js').then((m) => m.openPaletteDialog()));
  const anchor = nav.querySelector('[data-act="goStart"]');
  nav.insertBefore(b, anchor || null);
  import('./icons.js').then((m) => m.hydrateIcons(nav));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addBackstageButton);
else addBackstageButton();
