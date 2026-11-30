// Editor de fórmulas LaTeX reutilizável (KaTeX, offline).
//
// API
//   openFormulaDialog({ latex = '', display = true, color = '#000000', size = 24 }) -> Promise<result|null>
//     Abre o diálogo "Inserir fórmula (LaTeX)" (caixa de texto + prévia ao vivo + paleta de símbolos,
//     alternância exibida/em linha, cor e tamanho). Resolve com null se cancelado.
//     result = { latex, display, color, size, png, svg, width, height, scale }
//       png/svg: data URLs; width/height em px CSS (1x); o png tem width*scale x height*scale pixels (scale = 3).
//   renderFormula(latex, { display = true, color = '#000', size = 24, scale = 3 }) -> Promise<{ latex, display, color, size, png, svg, width, height, scale } | { ..., error }>
//     Rasteriza sem interface (KaTeX -> SVG foreignObject com CSS/fontes embutidos -> canvas). Erro de LaTeX => { error }.
//   encodeFormulaMeta(r) -> string "latex:{json}"; decodeFormulaMeta(str) -> { latex, display, color, size } | null
//     Para guardar a fonte LaTeX junto do objeto (descr/alt do .pptx, propriedades do item etc.).
//   katexCss — CSS do KaTeX com as fontes em data URL (funciona offline, inclusive empacotado).
//
// Uso típico: const r = await openFormulaDialog(prev); if (r) guardar r.png + encodeFormulaMeta(r).
import katex from 'katex';
import { dialog, esc } from '../menu.js';
import { katexCss, formulaCss } from './assets.generated.js';

let styled = false;
function ensureStyle() {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.id = 'formula-style';
  st.textContent = `${katexCss}\n${formulaCss}`;
  document.head.appendChild(st);
}
export { katexCss };

export const encodeFormulaMeta = (r) => 'latex:' + JSON.stringify({ l: r.latex, d: r.display !== false ? 1 : 0, c: r.color || '#000000', s: r.size || 24 });
export function decodeFormulaMeta(str) {
  if (typeof str !== 'string' || !str.startsWith('latex:')) return null;
  try {
    const o = JSON.parse(str.slice(6));
    if (typeof o.l !== 'string') return null;
    return { latex: o.l, display: o.d !== 0, color: o.c || '#000000', size: o.s || 24 };
  } catch { return { latex: str.slice(6), display: true, color: '#000000', size: 24 }; }
}

const toHtml = (latex, display) => katex.renderToString(latex, { displayMode: !!display, throwOnError: true, output: 'html', strict: 'ignore', trust: false });
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Falha ao rasterizar a fórmula.')); i.src = src; });
const cleanErr = (e) => String(e.message || e).replace(/^KaTeX parse error: /, '');

export async function renderFormula(latex, opts = {}) {
  const display = opts.display !== false;
  const color = opts.color || '#000000';
  const size = opts.size || 24;
  const scale = opts.scale || 3;
  const base = { latex, display, color, size, scale };
  let html;
  try { html = toHtml(latex, display); } catch (e) { return { ...base, error: cleanErr(e) }; }
  ensureStyle();
  const sty = `font-size:${size}px;color:${color};line-height:1.2;white-space:nowrap;padding:4px;display:inline-block`;
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;visibility:hidden;${sty}`;
  host.innerHTML = html;
  document.body.appendChild(host);
  try {
    // as fontes embutidas carregam sob demanda: força o carregamento antes de medir
    const keys = new Set();
    host.querySelectorAll('.katex *').forEach((n) => { const c = getComputedStyle(n); keys.add(`${c.fontStyle} ${c.fontWeight} 20px ${c.fontFamily}`); });
    try { await Promise.all([...keys].map((k) => document.fonts.load(k))); await document.fonts.ready; } catch { /* segue */ }
    const r = host.getBoundingClientRect();
    const width = Math.max(4, Math.ceil(r.width)); const height = Math.max(4, Math.ceil(r.height));
    const svgText = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" style="${sty}"><style>${katexCss}</style>${host.innerHTML}</div></foreignObject></svg>`;
    const svg = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
    const img = await loadImg(svg);
    const cv = document.createElement('canvas');
    cv.width = Math.round(width * scale); cv.height = Math.round(height * scale);
    const cx = cv.getContext('2d');
    cx.scale(scale, scale);
    cx.drawImage(img, 0, 0, width, height);
    return { ...base, png: cv.toDataURL('image/png'), svg, width, height };
  } catch (e) {
    return { ...base, error: cleanErr(e) };
  } finally { host.remove(); }
}

const sym = (cmds) => cmds.map((c) => ({ html: katex.renderToString(c, { throwOnError: false, output: 'html' }), snip: c, title: c }));
const PALETTE = [
  ['Estruturas', [
    ['fração', '\\frac{a}{b}'], ['raiz', '\\sqrt{x}'], ['raiz n', '\\sqrt[n]{x}'], ['potência', 'x^{n}'], ['índice', 'x_{n}'], ['somatório', '\\sum_{i=1}^{n} i'], ['produtório', '\\prod_{i=1}^{n} i'],
    ['integral', '\\int_{a}^{b} f(x)\\,dx'], ['dupla', '\\iint f\\,dA'], ['limite', '\\lim_{x \\to 0} f(x)'], ['( )', '\\left( x \\right)'], ['[ ]', '\\left[ x \\right]'], ['{ }', '\\left\\{ x \\right\\}'], ['| |', '\\left| x \\right|'],
    ['matriz', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'], ['determinante', '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}'], ['casos', '\\begin{cases} x & x \\geq 0 \\\\ -x & x < 0 \\end{cases}'], ['binomial', '\\binom{n}{k}'],
    ['vetor', '\\vec{v}'], ['barra', '\\overline{x}'], ['chapéu', '\\hat{x}'], ['parcial', '\\frac{\\partial f}{\\partial x}'], ['derivada', '\\frac{d}{dx}'],
  ].map(([l, s]) => ({ text: l, snip: s, title: s }))],
  ['Letras gregas', sym(['\\alpha', '\\beta', '\\gamma', '\\delta', '\\epsilon', '\\varepsilon', '\\zeta', '\\eta', '\\theta', '\\lambda', '\\mu', '\\nu', '\\xi', '\\pi', '\\rho', '\\sigma', '\\tau', '\\phi', '\\varphi', '\\chi', '\\psi', '\\omega', '\\Gamma', '\\Delta', '\\Theta', '\\Lambda', '\\Pi', '\\Sigma', '\\Phi', '\\Psi', '\\Omega'])],
  ['Operadores', sym(['\\pm', '\\mp', '\\times', '\\div', '\\cdot', '\\leq', '\\geq', '\\neq', '\\approx', '\\equiv', '\\propto', '\\infty', '\\in', '\\notin', '\\subset', '\\subseteq', '\\cup', '\\cap', '\\forall', '\\exists', '\\neg', '\\land', '\\lor', '\\Rightarrow', '\\Leftrightarrow', '\\rightarrow', '\\nabla', '\\partial', '\\ldots', '\\cdots'])],
];

export function openFormulaDialog(init = {}) {
  ensureStyle();
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const st = { latex: init.latex || '', display: init.display !== false, color: init.color || '#000000', size: init.size || 24 };
    const pal = PALETTE.map(([name, items]) => `<div class="fx-pal" title="${esc(name)}">${items.map((i) => `<button type="button" data-s="${esc(i.snip)}" title="${esc(i.title)}">${i.html || esc(i.text)}</button>`).join('')}</div>`).join('');
    const body = `<div class="fx-dlg">
      <textarea id="fxSrc" spellcheck="false" placeholder="Digite LaTeX, por exemplo: \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}"></textarea>
      <div class="fx-prev"><div id="fxOut"></div></div>
      <div class="fx-err" id="fxErr"></div>
      <div class="fx-opts">
        <label><input type="radio" name="fxMode" value="d"> Exibida</label>
        <label><input type="radio" name="fxMode" value="i"> Em linha</label>
        <label>Cor <input type="color" id="fxColor"></label>
        <label>Tamanho <input type="number" id="fxSize" min="8" max="200" step="2"> px</label>
      </div>
      ${pal}</div>`;
    let timer = 0;
    const dlg = dialog({
      title: 'Inserir fórmula (LaTeX)', width: 680, body,
      buttons: [
        { label: 'Inserir', primary: true, keepOpen: true, run: (d) => {
          if (!st.latex.trim()) { d.$('#fxErr').textContent = 'Digite uma fórmula.'; return false; }
          renderFormula(st.latex, st).then((r) => {
            if (r.error) { d.$('#fxErr').textContent = r.error; return; }
            fin(r); d.close();
          });
          return false;
        } },
        { label: 'Cancelar', cancel: true, run: () => fin(null) },
      ],
      onOpen: (d) => {
        const src = d.$('#fxSrc'); const out = d.$('#fxOut'); const err = d.$('#fxErr');
        src.value = st.latex;
        d.$(`input[name=fxMode][value=${st.display ? 'd' : 'i'}]`).checked = true;
        d.$('#fxColor').value = /^#[0-9a-f]{6}$/i.test(st.color) ? st.color : '#000000';
        d.$('#fxSize').value = st.size;
        const upd = () => {
          out.style.color = st.color; out.style.fontSize = `${Math.min(st.size, 48)}px`;
          try { out.innerHTML = st.latex.trim() ? toHtml(st.latex, st.display) : ''; err.textContent = ''; } catch (e) { err.textContent = cleanErr(e); }
        };
        src.addEventListener('input', () => { st.latex = src.value; clearTimeout(timer); timer = setTimeout(upd, 40); });
        d.$$('input[name=fxMode]').forEach((r) => r.addEventListener('change', () => { st.display = d.$('input[name=fxMode]:checked').value === 'd'; upd(); }));
        d.$('#fxColor').addEventListener('input', (e) => { st.color = e.target.value; upd(); });
        d.$('#fxSize').addEventListener('input', (e) => { st.size = Math.max(8, Math.min(200, +e.target.value || 24)); upd(); });
        d.$('.fx-dlg').addEventListener('click', (e) => {
          const b = e.target.closest('button[data-s]'); if (!b) return;
          const s = b.dataset.s; src.focus();
          src.setRangeText(/[a-zA-Z]$/.test(s) ? `${s} ` : s, src.selectionStart, src.selectionEnd, 'end');
          st.latex = src.value; upd();
        });
        upd();
      },
    });
    // fechar pelo X/Esc também resolve com null
    const iv = setInterval(() => { if (!dlg.el.isConnected) { clearInterval(iv); fin(null); } }, 200);
  });
}
export { ensureStyle as ensureFormulaStyle }; // injeta o CSS do KaTeX na página (usado pelo editor de documentos para renderizar fórmulas ao vivo)
