// Paleta de cores do aplicativo. Duas opções, guardadas em localStorage ('app-palette'):
//   'cereja'     (padrão): identidade própria, sem as cores do Office. A base é a cereja (#A4133C, a cor do PDF e da
//                marca do app) e cada ferramenta ganha um matiz complementar/vizinho: Documentos verde-azulado,
//                Planilhas verde-sálvia, Apresentações âmbar, LaTeX azul-ardósia, PDF cereja, Quadro ameixa.
//                Superfícies quentes, cartões e estados do sistema de design (src/design.js).
//   'tradicional': os mesmos matizes, porém mais vivos e com as superfícies cinzas clássicas (CSS original dos modos).
// Este módulo deve ser o PRIMEIRO import de cada janela: ele marca <html data-palette> e injeta o <style> de
// sobreposições antes de o resto da interface ser montada. Janelas abertas acompanham o evento 'storage'.
//
// A escada de cada ferramenta (accent, dark, hover, soft, soft2, mid, bd, ...) é gerada em OKLCH a partir do accent:
// dark = L-.075 e C×.83; hover = L+.075 e C×1.17; soft/soft2/mid/bd/hdr = claridades fixas (.966/.940/.85/.88/.92)
// com croma baixo, no mesmo matiz. O accent é escurecido, se preciso, até ter texto branco com contraste ≥ 4,5:1 (AA).

import { WARM, designTokens, designCss } from './design.js';
import { BRAND } from './logos.js';

const KEY = 'app-palette';
export const PALETTE_IDS = ['cereja', 'tradicional'];
export const DEFAULT_PALETTE = 'cereja';

export const APPS = [
  { id: 'word', nome: 'Documentos' },
  { id: 'sheet', nome: 'Planilhas' },
  { id: 'slides', nome: 'Apresentações' },
  { id: 'pdf', nome: 'PDF' },
  { id: 'board', nome: 'Quadro' },
  { id: 'library', nome: 'Biblioteca' },
  { id: 'latex', nome: 'LaTeX' },
  { id: 'claude', nome: 'Claude' },
];

// --- OKLCH ---
const toLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLin = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16));
function hexToOk(h) {
  const [r, g, b] = rgbOf(h).map((v) => toLin(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, C: Math.hypot(a, bb), H: Math.atan2(bb, a) };
}
function okToHex(L, C, H) {
  for (let c = C; c >= 0; c -= 0.002) {
    const a = c * Math.cos(H), b = c * Math.sin(H);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return '#' + rgb.map((v) => Math.round(fromLin(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('');
  }
  return '#000000';
}
const lum = (h) => { const [r, g, b] = rgbOf(h).map((v) => toLin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrastWhite = (h) => 1.05 / (lum(h) + 0.05);
function ensureAA(hex) {
  const o = hexToOk(hex);
  let L = o.L, h = hex;
  while (contrastWhite(h) < 4.5 && L > 0.2) { L -= 0.005; h = okToHex(L, o.C, o.H); }
  return h;
}

// escada de uma ferramenta a partir do accent
export function ladder(hex) {
  const accent = ensureAA(hex);
  const { L, C, H } = hexToOk(accent);
  const at = (l, c) => okToHex(l, c, H);
  return {
    accent, dark: at(L - 0.075, C * 0.83), hover: at(L + 0.075, C * 1.17),
    soft: at(0.966, 0.016), soft2: at(0.94, 0.032), mid: at(0.85, 0.075), bd: at(0.88, 0.04),
    hdr: at(0.92, 0.045), hdr2: at(0.895, 0.06), soft0: at(0.985, 0.009), rgb: rgbOf(accent).join(','),
  };
}
const build = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, ladder(v)]));

// Cereja (padrão): a cor de marca de cada ferramenta (src/logos.js). Claude mantém o terracota da marca dele;
// "present" (apresentador) é um cereja mais viva.
export const CEREJA = build({ word: BRAND.word, sheet: BRAND.sheet, slides: BRAND.slides, pdf: BRAND.pdf, latex: BRAND.latex, board: BRAND.board, library: BRAND.library, claude: '#A95533', present: '#B52A3E' });
// Tradicional: mesmos matizes, mais claros e vivos.
export const TRADICIONAL = build({ word: '#12767F', sheet: '#4E8528', slides: '#AD6208', pdf: '#A4133C', latex: '#4F5FC0', board: '#8A46A0', library: '#2078BE', claude: '#C4633F', present: '#C42F45' });

const vars = (p) => `--accent:${p.accent};--accent-dark:${p.dark};--accent-hover:${p.hover};--accent-soft:${p.soft};--accent-soft2:${p.soft2};--accent-mid:${p.mid};--accent-bd:${p.bd};--accent-rgb:${p.rgb};--accent-soft0:${p.soft0};`;
// neutros comuns e quentes (os do PDF) em todos os modos; o matiz do app fica só no accent
const neutrals = () => `--hover:${WARM.hover};--pressed:${WARM.pressed};--line:${WARM.line};`;

function buildCss(id) {
  const C = id === 'cereja' ? CEREJA : TRADICIONAL;
  const P = `html[data-palette="${id}"]`;
  const cer = id === 'cereja';
  const nt = cer ? neutrals() : '';
  const sl = `${P} body.slidesmode`;
  return `
${P} {
  ${vars(C.word)}${cer ? neutrals() + designTokens() : ''}
  --ico-blue:${C.word.accent}; --app-word:${C.word.accent}; --app-latex:${C.latex.accent}; --app-sheet:${C.sheet.accent}; --app-slides:${C.slides.accent}; --app-slides-soft:${C.slides.soft2};
  --app-pdf:${C.pdf.accent}; --app-board:${C.board.accent}; --app-library:${C.library.accent}; --app-claude:${C.claude.accent}; --app-present:${C.present.accent};
  --blue:${C.word.accent}; --blue-dark:${C.word.dark}; --blue-bd:${C.word.bd}; --blue-soft:${C.word.soft}; --blue-soft2:${C.word.soft2}; --blue-rgb:${C.word.rgb};
  --cl-accent:${C.claude.accent}; --cl-accent-soft:${C.claude.soft}; --cl-ink:${C.claude.dark}; --cl-hover:${C.claude.hover}; --cl-mid:${C.claude.bd}; --cl-soft2:${C.claude.soft2}; --cl-soft0:${C.claude.soft0};
  --pr-accent:${C.claude.hover}; --pr-soft:${C.claude.mid};
}
${P} body.sheetmode { ${vars(C.sheet)}${nt} --grid-sel:rgba(${C.sheet.rgb},.12); --grid-hdr:${C.sheet.hdr}; --grid-hdr2:${C.sheet.hdr2}; }
${P} body.slidesmode { ${vars(C.slides)}${nt} --sl-sel:${C.slides.accent}; }
${P} body.latex { ${vars(C.latex)}${nt} }
${P} body.librarymode { ${vars(C.library)}${nt} --canvas:${WARM.canvas}; }
${P} body.boardmode { ${vars(C.board)}${nt} --canvas:${WARM.canvas}; }
${P} body.pdfmode { --accent-soft0:${C.pdf.soft0}; --accent-mid:${C.pdf.mid}; --accent-bd:${C.pdf.bd}; --accent-rgb:${C.pdf.rgb}; --accent-hover:${C.pdf.hover}; }

/* Apresentações: o slides.css usa o laranja literal; sobrepõe cada regra com a escada nova */
${sl} .tab.active::after { background: var(--accent); }
${sl} .btn.primary { background: var(--accent); border-color: var(--accent); }
${sl} .btn.primary:hover { background: var(--accent-dark); }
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
${P}:has(.st-nav) { ${vars(C.pdf)} }
${P} .st-nav { background: ${C.pdf.accent}; }
${P} .rec .tx { color: ${C.latex.accent}; }
${P} .st-nav button:hover { background: rgba(255,255,255,.16); }
${P} .st-nav { --app-pdf: #F0627F; }
${P} body.pdfmode .tb-present, ${P} body.pdfmode .tb-present-dd { color: var(--accent-dark); }
${P} .mode.app-word { ${vars(C.word)} }
${P} .mode.app-sheet { ${vars(C.sheet)} }
${P} .mode.app-slides { ${vars(C.slides)} }
${P} .mode.app-latex { ${vars(C.latex)} }
${P} .mode.app-present { ${vars(C.present)} }
${P} .mode:hover { box-shadow: 0 6px 20px rgba(var(--accent-rgb),.14), 0 0 0 1px var(--accent); }
${P} .mode.pdf-mode { ${vars(C.pdf)} }
${P} .mode.board-mode { ${vars(C.board)} }
${P} .mode.app-library { ${vars(C.library)} }
${P} .st-nav { --app-board: #F6B33D; }
${cer ? designCss(P) : ''}`;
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
  styleEl.textContent = buildCss(id);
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
