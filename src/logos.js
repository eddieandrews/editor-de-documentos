// Logotipos originais do aplicativo e de cada ferramenta (família visual própria, sem relação com outros pacotes
// de escritório). Linguagem comum: uma "folha" de cantos assimétricos (dois cantos grandes, dois pequenos) na cor
// da ferramenta, com um símbolo geométrico branco de traços arredondados. Nenhum logotipo usa letra sobre quadrado.
// As cores são fixas (a paleta de marca); a interface das janelas usa as mesmas cores em src/theme.js (BRAND).

export const BRAND = {
  app: '#8F1D33',
  word: '#0E6B73',   // Documentos: verde-azulado profundo (complementar da cereja)
  sheet: '#4B7A2B',  // Planilhas: verde-sálvia
  slides: '#A5620B', // Apresentações: âmbar
  latex: '#4A57A6',  // LaTeX: azul-ardósia
  pdf: '#A4133C',    // PDF: cereja
  board: '#7B3F8E',  // Quadro branco: ameixa
  library: '#1A6FB0', // Biblioteca: azul-cerúleo (tinta de biblioteca)
};

const LEAF = 'M20 4H39a5 5 0 0 1 5 5V28a16 16 0 0 1-16 16H9a5 5 0 0 1-5-5V20A16 16 0 0 1 20 4Z';
const W = '#fff';
const stroke = (w = 3.2) => `fill="none" stroke="${W}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

const base = (color, glyph) =>
  `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="${LEAF}" fill="${color}"/><path d="M20 4H39a5 5 0 0 1 5 5v6C34 14 22 12 4 20 4 10.500 10.500 4 20 4Z" fill="#fff" opacity=".10"/>${glyph}</svg>`;

const GLYPH = {
  // linhas de texto de comprimentos variados e um ponto de cursor
  word: `<path d="M14 16h11" ${stroke(4)}/><path d="M14 24h20M14 31h12" ${stroke(3)} opacity=".72"/><circle cx="33.500" cy="31" r="2.300" fill="${W}"/>`,
  // quatro células arredondadas, em diagonal
  sheet: `<rect x="12.500" y="12.500" width="10" height="10" rx="3.200" fill="${W}"/><rect x="25.500" y="12.500" width="10" height="10" rx="3.200" fill="${W}" opacity=".5"/><rect x="12.500" y="25.500" width="10" height="10" rx="3.200" fill="${W}" opacity=".5"/><rect x="25.500" y="25.500" width="10" height="10" rx="3.200" fill="${W}"/>`,
  // tela com sol e morro, sobre um pé
  slides: `<rect x="12.500" y="12.500" width="23" height="16" rx="4" ${stroke(3)}/><circle cx="19" cy="19" r="2.200" fill="${W}"/><path d="M22 25l4-5 5 5" ${stroke(2.600)}/><path d="M24 29v5M18.500 35h11" ${stroke(3)}/>`,
  // radical com um ponto sob a barra (fórmulas)
  latex: `<path d="M12.500 25.500h4l4.500 8.500 9-20H36" ${stroke(3.400)}/><circle cx="29.500" cy="24" r="2.200" fill="${W}" opacity=".7"/><circle cx="23.500" cy="20" r="1.800" fill="${W}" opacity=".7"/>`,
  // página com dobra e um selo redondo
  pdf: `<path d="M18 11.500h9.500l5.500 5.500v17.500a2 2 0 0 1-2 2H18a2 2 0 0 1-2-2v-21a2 2 0 0 1 2-2Z" ${stroke(3)}/><path d="M27.500 11.500V17H33Z" fill="${W}" opacity=".6"/><circle cx="24" cy="28" r="3.600" fill="${W}"/>`,
  // traço livre com uma nota adesiva e um nó
  board: `<rect x="11.500" y="11.500" width="8" height="8" rx="2.500" fill="${W}" opacity=".6"/><path d="M12 32c4-12 8-12 10-5s7 8 12-8" ${stroke(3.400)}/><circle cx="35" cy="15.500" r="2.600" fill="${W}"/>`,
  // duas cerejas com cabo e folha
  app: `<path d="M15.500 25.500C17 19 21 14.500 25 12M32.500 25.500C31 19 28.500 15 25 12" ${stroke(2.800)}/><circle cx="15.500" cy="31.500" r="7" fill="${W}"/><circle cx="32.500" cy="31.500" r="7" fill="${W}" opacity=".8"/><path d="M25 12c2.500-4 7-5 11-3.500-1.500 4.500-6.500 6-11 3.500Z" fill="${W}" opacity=".6"/>`,
  // três lombadas (duas em pé, uma inclinada) com uma fita marcadora
  library: `<rect x="11.500" y="14" width="7.500" height="21" rx="2.400" fill="${W}"/><path d="M15.250 14v7l-2-1.500-2 1.500v-7Z" fill="${BRAND.library}"/><rect x="21" y="11" width="7.500" height="24" rx="2.400" fill="${W}" opacity=".78"/><path d="M31.200 16.500l6.800-1.800 4.300 16.300-6.800 1.800Z" fill="${W}" opacity=".55"/><path d="M9 38.500h31" ${stroke(2.600)} opacity=".7"/>`,
};

export const LOGOS = Object.fromEntries(Object.keys(GLYPH).map((k) => [k, base(BRAND[k], GLYPH[k])]));

// Logotipo como imagem (data URL), para <img>, janelas e ícone do aplicativo.
export const logoDataUrl = (id) => 'data:image/svg+xml;utf8,' + encodeURIComponent(LOGOS[id]);
