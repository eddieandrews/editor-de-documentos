// Constantes compartilhadas entre exportação e importação de .docx.

// Tamanhos de papel (retrato, em cm), com os nomes usados pelo Word em português.
const PAGE_SIZES = {
  Carta: [21.59, 27.94],
  Ofício: [21.59, 35.56],
  Executivo: [18.41, 26.67],
  A3: [29.7, 42],
  A4: [21, 29.7],
  A5: [14.8, 21],
  B5: [17.6, 25],
};

// Padrões de um documento novo no Word 2024 (pt-BR), lidos do próprio Word.
const DEFAULT_PAGE = {
  size: 'A4',
  width: 21,
  height: 29.7,
  orientation: 'portrait',
  margins: { top: 2.5, right: 3, bottom: 2.5, left: 3 },
  headerDist: 1.25,
  footerDist: 1.25,
  header: '',
  footer: '',
  pageNumbers: false,
};

// Cores de realce do Word (w:highlight) — a paleta do botão "Cor do Realce do Texto".
const HIGHLIGHTS = {
  yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF',
  red: 'FF0000', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000',
  darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080',
  lightGray: 'C0C0C0', black: '000000',
};

const cmToTw = (cm) => Math.round((cm * 1440) / 2.54);
const twToCm = (tw) => Math.round(((+tw * 2.54) / 1440) * 100) / 100;

// "#abc", "#aabbcc", "rgb(1, 2, 3)" -> "AABBCC"
function hex(c) {
  if (!c) return null;
  const s = String(c).trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split('').map((x) => x + x).join('').toUpperCase();
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return m[1].toUpperCase();
  m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (m) return [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('').toUpperCase();
  return null;
}

module.exports = { PAGE_SIZES, DEFAULT_PAGE, HIGHLIGHTS, cmToTw, twToCm, hex };
