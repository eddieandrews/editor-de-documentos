// Modo Visual do editor LaTeX (estilo Overleaf) e pré-visualização flutuante de fórmulas (KaTeX).
// - Visual: títulos, \textbf/\textit/\emph, itens de lista e matemática renderizados; ao entrar com o cursor,
//   o código-fonte do trecho reaparece.
// - Pré-visualização: com o cursor dentro de uma fórmula (nos dois modos), mostra a fórmula renderizada
//   num balão que acompanha a digitação.
import { StateField } from '@codemirror/state';
import { EditorView, Decoration, WidgetType, ViewPlugin } from '@codemirror/view';
import katex from 'katex';

// ---------- KaTeX ----------
// Devolve null se renderizou, ou a mensagem de erro (que também é exibida em vermelho dentro do elemento).
export function renderMath(el, tex, display, macros = {}) {
  try {
    katex.render(tex, el, { displayMode: display, throwOnError: true, strict: 'ignore', trust: false, output: 'html', maxExpand: 1000, macros: { ...macros } });
    return null;
  } catch (e) {
    const msg = String((e && e.message) || e).replace(/^KaTeX parse error:\s*/, '');
    el.textContent = '';
    const s = document.createElement('span');
    s.className = 'cm-math-err';
    s.textContent = `Erro na fórmula: ${msg}`;
    el.appendChild(s);
    return msg;
  }
}

// ---------- leitura do texto ----------
const ENV_WRAP = { align: 'aligned', eqnarray: 'aligned', gather: 'gathered', multline: 'gathered', flalign: 'aligned', alignat: 'aligned' };
const MATH_RE = /\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|eqnarray\*?|displaymath|flalign\*?)\}([\s\S]*?)\\end\{\1\}|\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)|(?<!\\)\$((?:\\[\s\S]|[^$\\\n])+?)\$/g;
const SECTIONS = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5 };
const FMT = { textbf: 'cm-vis-bold', textit: 'cm-vis-italic', emph: 'cm-vis-italic', underline: 'cm-vis-underline', texttt: 'cm-vis-mono', textsc: 'cm-vis-caps', textsf: '' };

// fecha a chave que abre em `open` (índice do "{"); devolve o índice do "}" ou -1
function matchBrace(text, open) {
  let depth = 0;
  const end = Math.min(text.length, open + 20000);
  for (let i = open; i < end; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

// fonte KaTeX de um trecho de matemática (tira \label, \nonumber... e adapta align/gather)
export function katexSource(m) {
  let b = m.body.replace(/\\(?:label|tag)\*?\{[^}]*\}/g, '').replace(/\\(?:nonumber|notag)\b/g, '').trim();
  const wrap = m.env && ENV_WRAP[m.env.replace(/\*$/, '')];
  if (wrap) b = `\\begin{${wrap}}${b}\\end{${wrap}}`;
  return b;
}

const cache = new WeakMap();
// Estrutura do documento (matemática, títulos, formatação, itens). Guardada por documento: só é refeita quando o texto muda.
export function parseDoc(doc) {
  let r = cache.get(doc);
  if (r) return r;
  const text = doc.toString();
  const masked = text.replace(/(?<!\\)%.*$/gm, (m) => ' '.repeat(m.length)); // comentários não contam
  const math = [];
  MATH_RE.lastIndex = 0;
  for (let m = MATH_RE.exec(masked); m; m = MATH_RE.exec(masked)) {
    const from = m.index;
    const to = from + m[0].length;
    if (m[1] !== undefined) math.push({ from, to, body: m[2], display: true, env: m[1] });
    else if (m[3] !== undefined) math.push({ from, to, body: m[3], display: true });
    else if (m[4] !== undefined) math.push({ from, to, body: m[4], display: true });
    else if (m[5] !== undefined) math.push({ from, to, body: m[5], display: false });
    else math.push({ from, to, body: m[6], display: false });
  }
  const inMath = (i) => math.some((x) => i >= x.from && i < x.to);
  // macros simples do usuário (\newcommand{\R}{\mathbb{R}}, \DeclareMathOperator)
  const macros = {};
  for (const m of masked.matchAll(/\\(?:re)?newcommand\*?\s*\{?\\([A-Za-z]+)\}?\s*(?:\[(\d)\])?\s*\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}/g)) macros[`\\${m[1]}`] = m[3];
  for (const m of masked.matchAll(/\\DeclareMathOperator\*?\s*\{\\([A-Za-z]+)\}\s*\{([^{}]*)\}/g)) macros[`\\${m[1]}`] = `\\operatorname{${m[2]}}`;

  const sections = [];
  for (const m of masked.matchAll(/^([ \t]*)\\(part|chapter|section|subsection|subsubsection|paragraph)(\*?)(?:[ \t]*\[[^\]\n]*\])?[ \t]*\{/gm)) {
    const open = m.index + m[0].length - 1;
    const close = matchBrace(masked, open);
    if (close < 0 || inMath(m.index)) continue;
    sections.push({ from: m.index + m[1].length, open: open + 1, close, level: SECTIONS[m[2]] });
  }
  const fmts = [];
  for (const m of masked.matchAll(/\\(textbf|textit|emph|underline|texttt|textsc|textsf)\{/g)) {
    const open = m.index + m[0].length - 1;
    const close = matchBrace(masked, open);
    if (close < 0 || inMath(m.index)) continue;
    fmts.push({ from: m.index, open: open + 1, close, cls: FMT[m[1]] });
  }
  const items = [];
  const stack = [];
  for (const m of masked.matchAll(/\\(begin|end)\{(itemize|enumerate|description)\}|\\item\b[ \t]*(\[[^\]\n]*\])?[ \t]?/g)) {
    if (m[1]) {
      if (m[1] === 'begin') stack.push({ type: m[2], n: 0 });
      else if (stack.length) stack.pop();
      items.push({ kind: 'env', from: m.index, to: m.index + m[0].length });
    } else if (stack.length && !inMath(m.index)) {
      const top = stack[stack.length - 1];
      top.n++;
      if (!m[3] && top.type !== 'description') items.push({ kind: top.type === 'itemize' ? 'bullet' : 'num', n: top.n, from: m.index, to: m.index + m[0].length, depth: stack.length });
      else items.push({ kind: 'plainitem', from: m.index, to: m.index + m[0].length });
    }
  }
  r = { text, math, macros, sections, fmts, items };
  cache.set(doc, r);
  return r;
}

// ---------- Widgets ----------
class MathWidget extends WidgetType {
  constructor(tex, display, macros) { super(); this.tex = tex; this.display = display; this.macros = macros; this.key = `${display ? 'D' : 'I'}${tex}${JSON.stringify(macros)}`; }
  eq(o) { return o.key === this.key; }
  toDOM() {
    const el = document.createElement('span');
    el.className = `cm-math-widget${this.display ? ' display' : ''}`;
    if (!this.tex.trim()) { el.textContent = '∅'; return el; }
    renderMath(el, this.tex, this.display, this.macros);
    return el;
  }
  ignoreEvent() { return false; } // o clique leva o cursor para a fórmula, revelando o código
}
class BulletWidget extends WidgetType {
  constructor(label) { super(); this.label = label; }
  eq(o) { return o.label === this.label; }
  toDOM() { const el = document.createElement('span'); el.className = 'cm-vis-bullet'; el.textContent = this.label; return el; }
  ignoreEvent() { return false; }
}

const hide = Decoration.replace({});
const dim = Decoration.mark({ class: 'cm-vis-dim' });
const srcMark = Decoration.mark({ class: 'cm-math-src' });

function buildDecorations(state) {
  const p = parseDoc(state.doc);
  const sel = state.selection.ranges;
  const touches = (a, b) => sel.some((r) => r.from <= b && r.to >= a);
  const ds = [];
  for (const m of p.math) {
    if (touches(m.from, m.to)) { ds.push(srcMark.range(m.from, m.to)); continue; }
    ds.push(Decoration.replace({ widget: new MathWidget(katexSource(m), m.display, p.macros) }).range(m.from, m.to));
  }
  for (const s of p.sections) {
    const line = state.doc.lineAt(s.from);
    ds.push(Decoration.line({ class: `cm-vis-sec cm-vis-sec-${s.level}` }).range(line.from));
    if (touches(s.from, s.close + 1)) continue;
    ds.push(hide.range(s.from, s.open), hide.range(s.close, s.close + 1));
  }
  for (const f of p.fmts) {
    const reveal = touches(f.from, f.close + 1);
    if (f.cls && f.open < f.close) ds.push(Decoration.mark({ class: f.cls }).range(f.open, f.close));
    if (reveal) ds.push(dim.range(f.from, f.open), dim.range(f.close, f.close + 1));
    else ds.push(hide.range(f.from, f.open), hide.range(f.close, f.close + 1));
  }
  for (const it of p.items) {
    if (it.kind === 'env') { if (it.to > it.from) ds.push(dim.range(it.from, it.to)); continue; }
    const line = state.doc.lineAt(it.from);
    ds.push(Decoration.line({ class: 'cm-vis-item' }).range(line.from));
    if (it.kind === 'plainitem' || touches(it.from, it.to)) continue;
    ds.push(Decoration.replace({ widget: new BulletWidget(it.kind === 'bullet' ? (it.depth > 1 ? '◦' : '•') : `${it.n}.`) }).range(it.from, it.to));
  }
  return Decoration.set(ds, true);
}

const visualField = StateField.define({
  create: (state) => buildDecorations(state),
  update(value, tr) { return tr.docChanged || tr.selection ? buildDecorations(tr.state) : value; },
  provide: (f) => EditorView.decorations.from(f),
});

// extensão do modo Visual (colocada num Compartment pelo editor)
export const visualExtension = [visualField, EditorView.editorAttributes.of({ class: 'cm-visual' })];

// ---------- balão com a fórmula sob o cursor ----------
export const mathPreview = ViewPlugin.fromClass(class {
  constructor(view) {
    this.dom = document.createElement('div');
    this.dom.className = 'cm-math-preview';
    this.dom.hidden = true;
    this.key = '';
    view.dom.appendChild(this.dom);
    this.refresh(view);
  }
  update(u) {
    if (u.docChanged || u.selectionSet || u.viewportChanged || u.geometryChanged) this.refresh(u.view);
  }
  refresh(view) {
    const st = view.state;
    const head = st.selection.main.head;
    const p = parseDoc(st.doc);
    const m = st.selection.ranges.length === 1 ? p.math.find((x) => head > x.from && head < x.to) : null;
    if (!m) { this.dom.hidden = true; return; }
    const tex = katexSource(m);
    const key = `${m.display}|${tex}`;
    if (key !== this.key) {
      this.key = key;
      this.dom.textContent = '';
      const inner = document.createElement('div');
      this.dom.appendChild(inner);
      if (!tex.trim()) inner.textContent = '…';
      else renderMath(inner, tex, m.display, p.macros);
    }
    this.dom.hidden = false;
    view.requestMeasure({
      read: () => ({ c: (() => { try { return view.coordsAtPos(Math.min(view.state.selection.main.head, view.state.doc.length)); } catch { return null; } })(), box: view.dom.getBoundingClientRect(), w: this.dom.offsetWidth, h: this.dom.offsetHeight }),
      write: ({ c, box, w, h }) => {
        if (!c) { this.dom.hidden = true; return; }
        let top = c.bottom - box.top + 6;
        if (top + h > box.height - 4) top = Math.max(4, c.top - box.top - h - 6); // sem espaço embaixo: vai para cima
        const left = Math.max(4, Math.min(c.left - box.left, box.width - w - 16));
        this.dom.style.top = `${top}px`;
        this.dom.style.left = `${left}px`;
      },
    });
  }
  destroy() { this.dom.remove(); }
});
