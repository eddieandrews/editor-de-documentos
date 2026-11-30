// Fórmulas no .docx: LaTeX -> MathML (KaTeX) -> OMML (equação nativa do Word).
// A fonte LaTeX viaja em um controle de conteúdo (w:sdt) com w:tag = "latex:{json}" (mesmo formato de
// encodeFormulaMeta em src/formula/editor.js), para que o Editor reabra a fórmula editável.
const katex = require('katex');
const { DOMParser } = require('@xmldom/xmldom');

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const encodeMeta = (a) => 'latex:' + JSON.stringify({ l: a.latex, d: a.display !== false ? 1 : 0, c: a.color || '#000000', s: a.size || 18 });
function decodeMeta(str) {
  if (typeof str !== 'string' || !str.startsWith('latex:')) return null;
  try {
    const o = JSON.parse(str.slice(6));
    if (typeof o.l !== 'string') return null;
    return { latex: o.l, display: o.d !== 0, color: o.c || '#000000', size: o.s || 18 };
  } catch { return null; }
}

const NARY = new Set(['∑', '∏', '∐', '∫', '∬', '∭', '∮', '⋃', '⋂', '⋁', '⋀', '⨁', '⨂', '⨀']);
const SCR = { 'double-struck': 'double-struck', script: 'script', 'bold-script': 'script', fraktur: 'fraktur', 'bold-fraktur': 'fraktur', 'sans-serif': 'sans-serif', 'bold-sans-serif': 'sans-serif', monospace: 'monospace' };

const els = (el) => { const out = []; for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) out.push(n); return out; };
const nm = (el) => el.localName || el.nodeName;
const txt = (el) => el.textContent || '';

class Conv {
  constructor({ color, size }) {
    const c = String(color || '').replace('#', '').toUpperCase();
    const sz = Math.round((size || 18) * 1.5);
    this.rpr = `<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>${/^[0-9A-F]{6}$/.test(c) && c !== '000000' ? `<w:color w:val="${c}"/>` : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
  }

  run(text, { sty, scr, nor } = {}) {
    if (!text) return '';
    const p = (sty ? `<m:sty m:val="${sty}"/>` : '') + (scr ? `<m:scr m:val="${scr}"/>` : '') + (nor ? '<m:nor/>' : '');
    return `<m:r>${p ? `<m:rPr>${p}</m:rPr>` : ''}${this.rpr}<m:t xml:space="preserve">${esc(text)}</m:t></m:r>`;
  }
  ctrl() { return `<m:ctrlPr>${this.rpr}</m:ctrlPr>`; }
  e(inner) { return `<m:e>${inner || this.run('​')}</m:e>`; } // célula vazia precisa de conteúdo para o Word

  // sequência de irmãos (trata operadores n-ários, que levam o termo seguinte como operando)
  seq(list) {
    let out = '';
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      const nary = this.naryParts(n);
      if (nary) {
        const operand = list[i + 1] && !(nm(list[i + 1]) === 'mo' && txt(list[i + 1]).trim() === '⁡') ? (i++, this.conv(list[i])) : '';
        out += this.nary(nary, operand);
      } else out += this.conv(n);
    }
    return out;
  }

  // { chr, sub, sup, under } se n for um somatório/integral etc. (com ou sem limites)
  naryParts(n) {
    const t = nm(n);
    const k = els(n);
    const isOp = (x) => nm(x) === 'mo' && NARY.has(txt(x).trim());
    if (t === 'mo' && isOp(n)) return { chr: txt(n).trim() };
    if (!k.length || !isOp(k[0])) return null;
    const chr = txt(k[0]).trim();
    if (t === 'msub') return { chr, sub: k[1] };
    if (t === 'msup') return { chr, sup: k[1] };
    if (t === 'msubsup') return { chr, sub: k[1], sup: k[2] };
    if (t === 'munder') return { chr, sub: k[1], under: true };
    if (t === 'mover') return { chr, sup: k[1], under: true };
    if (t === 'munderover') return { chr, sub: k[1], sup: k[2], under: true };
    return null;
  }
  nary(p, operand) {
    const pr = `<m:chr m:val="${esc(p.chr)}"/><m:limLoc m:val="${p.under ? 'undOvr' : 'subSup'}"/>${p.sub ? '' : '<m:subHide m:val="1"/>'}${p.sup ? '' : '<m:supHide m:val="1"/>'}${this.ctrl()}`;
    return `<m:nary><m:naryPr>${pr}</m:naryPr><m:sub>${p.sub ? this.conv(p.sub) : ''}</m:sub><m:sup>${p.sup ? this.conv(p.sup) : ''}</m:sup>${this.e(operand)}</m:nary>`;
  }

  fenced(n) {
    const k = els(n);
    if (k.length < 2) return null;
    const isF = (x) => nm(x) === 'mo' && x.getAttribute('fence') === 'true';
    if (!isF(k[0])) return null;
    const last = k[k.length - 1];
    const closed = isF(last);
    if (!closed && nm(k[1]) !== 'mtable') return null;
    const inner = k.slice(1, closed ? -1 : undefined);
    const beg = txt(k[0]).trim();
    const end = closed ? txt(last).trim() : '';
    return `<m:d><m:dPr><m:begChr m:val="${esc(beg)}"/><m:endChr m:val="${esc(end)}"/>${this.ctrl()}</m:dPr>${this.e(this.seq(inner))}</m:d>`;
  }

  conv(n) {
    const t = nm(n);
    const k = els(n);
    switch (t) {
      case 'math': case 'semantics': case 'mstyle': case 'mpadded': case 'mrow': case 'mtd': case 'merror': {
        if (t === 'mrow') { const f = this.fenced(n); if (f) return f; }
        return this.seq(k.filter((x) => !/^annotation/.test(nm(x))));
      }
      case 'mi': {
        const s = txt(n);
        const v = n.getAttribute('mathvariant');
        const o = {};
        if (v === 'normal' || (!v && [...s].length > 1)) o.sty = 'p';
        else if (v === 'bold') o.sty = 'b';
        else if (v === 'italic') o.sty = 'i';
        else if (v === 'bold-italic') o.sty = 'bi';
        else if (SCR[v]) o.scr = SCR[v];
        return this.run(s, o);
      }
      case 'mn': return this.run(txt(n), { sty: 'p' });
      case 'mo': {
        const s = txt(n).replace(/[⁡⁢⁣]/g, '');
        return this.run(s, { sty: 'p' });
      }
      case 'mtext': return this.run(txt(n).replace(/ /g, ' '), { nor: true });
      case 'mspace': return /^0/.test(n.getAttribute('width') || '0') ? '' : this.run(' ');
      case 'mfrac': {
        const nobar = /^0/.test(n.getAttribute('linethickness') || '');
        return `<m:f><m:fPr>${nobar ? '<m:type m:val="noBar"/>' : ''}${this.ctrl()}</m:fPr><m:num>${this.conv(k[0])}</m:num><m:den>${this.conv(k[1])}</m:den></m:f>`;
      }
      case 'msup': return `<m:sSup><m:sSupPr>${this.ctrl()}</m:sSupPr>${this.e(this.conv(k[0]))}<m:sup>${this.conv(k[1])}</m:sup></m:sSup>`;
      case 'msub': return `<m:sSub><m:sSubPr>${this.ctrl()}</m:sSubPr>${this.e(this.conv(k[0]))}<m:sub>${this.conv(k[1])}</m:sub></m:sSub>`;
      case 'msubsup': return `<m:sSubSup><m:sSubSupPr>${this.ctrl()}</m:sSubSupPr>${this.e(this.conv(k[0]))}<m:sub>${this.conv(k[1])}</m:sub><m:sup>${this.conv(k[2])}</m:sup></m:sSubSup>`;
      case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/>${this.ctrl()}</m:radPr><m:deg/>${this.e(this.seq(k))}</m:rad>`;
      case 'mroot': return `<m:rad><m:radPr>${this.ctrl()}</m:radPr><m:deg>${this.conv(k[1])}</m:deg>${this.e(this.conv(k[0]))}</m:rad>`;
      case 'munder': case 'mover': {
        const over = t === 'mover';
        const mark = k[1];
        const ch = nm(mark) === 'mo' ? txt(mark).trim() : '';
        if (ch && n.getAttribute(over ? 'accent' : 'accentunder') === 'true') {
          if (ch === '‾' || ch === '¯' || ch === '_') return `<m:bar><m:barPr><m:pos m:val="${over ? 'top' : 'bot'}"/>${this.ctrl()}</m:barPr>${this.e(this.conv(k[0]))}</m:bar>`;
          if (over) return `<m:acc><m:accPr><m:chr m:val="${esc(ch)}"/>${this.ctrl()}</m:accPr>${this.e(this.conv(k[0]))}</m:acc>`;
        }
        return over
          ? `<m:limUpp><m:limUppPr>${this.ctrl()}</m:limUppPr>${this.e(this.conv(k[0]))}<m:lim>${this.conv(mark)}</m:lim></m:limUpp>`
          : `<m:limLow><m:limLowPr>${this.ctrl()}</m:limLowPr>${this.e(this.conv(k[0]))}<m:lim>${this.conv(mark)}</m:lim></m:limLow>`;
      }
      case 'munderover': {
        const low = `<m:limLow><m:limLowPr>${this.ctrl()}</m:limLowPr>${this.e(this.conv(k[0]))}<m:lim>${this.conv(k[1])}</m:lim></m:limLow>`;
        return `<m:limUpp><m:limUppPr>${this.ctrl()}</m:limUppPr>${this.e(low)}<m:lim>${this.conv(k[2])}</m:lim></m:limUpp>`;
      }
      case 'mtable': {
        const rows = k.map((tr) => `<m:mr>${els(tr).map((td) => this.e(this.conv(td))).join('')}</m:mr>`).join('');
        return `<m:m><m:mPr>${this.ctrl()}</m:mPr>${rows}</m:m>`;
      }
      case 'menclose': return `<m:borderBox><m:borderBoxPr>${this.ctrl()}</m:borderBoxPr>${this.e(this.seq(k))}</m:borderBox>`;
      case 'mphantom': return `<m:phant><m:phantPr>${this.ctrl()}</m:phantPr>${this.e(this.seq(k))}</m:phant>`;
      case 'annotation': case 'annotation-xml': return '';
      default: throw new Error(`MathML sem equivalente em OMML: ${t}`);
    }
  }
}

// Devolve o OMML (<m:oMath> ou <m:oMathPara>) ou lança erro (o chamador usa a imagem PNG).
function latexToOmml(latex, { display = true, color, size } = {}) {
  const html = katex.renderToString(latex, { displayMode: !!display, throwOnError: true, output: 'mathml', strict: 'ignore', trust: false });
  const doc = new DOMParser({ onError: () => {} }).parseFromString(html, 'text/xml');
  const math = doc.getElementsByTagName('math')[0];
  if (!math) throw new Error('KaTeX não gerou MathML');
  const inner = new Conv({ color, size }).conv(math);
  if (!inner) throw new Error('fórmula vazia');
  const o = `<m:oMath>${inner}</m:oMath>`;
  return display ? `<m:oMathPara><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${o}</m:oMathPara>` : o;
}

module.exports = { latexToOmml, encodeMeta, decodeMeta };
