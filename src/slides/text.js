// Texto dos slides: html do editor <-> parágrafos/execuções (formato do gravador de .pptx).
// html: <p style="text-align">, <ul>/<ol> com <li class="lvN">, <span style="font-size/color/..."> e <b>/<i>/<u>/<s>/<a>.

const BLOCK = /^(P|DIV|LI|H[1-6])$/;

// html -> [{ align, bullet: 'char'|'num'|null, level, runs: [{ t, b, i, u, s, color, size, font, link }] }]
export function htmlToParas(html) {
  const root = document.createElement('div');
  root.innerHTML = html || '';
  const paras = [];
  let cur = null;
  const open = (props) => { cur = { align: null, bullet: null, level: 0, ...props, runs: [] }; paras.push(cur); return cur; };
  const close = () => { cur = null; };

  function inline(node, st) {
    if (node.nodeType === 3) {
      const t = node.textContent.replace(/ /g, ' ').replace(/​/g, '');
      if (!t) return;
      if (!cur) open({});
      const r = { t };
      for (const k of ['b', 'i', 'u', 's', 'color', 'size', 'font', 'link']) if (st[k] != null && st[k] !== false) r[k] = st[k];
      const last = cur.runs.at(-1);
      if (last && sameStyle(last, r)) last.t += t; else cur.runs.push(r);
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (tag === 'BR') { const p = cur || open({}); open({ align: p.align, bullet: null, level: p.level }); return; }
    if (tag === 'UL' || tag === 'OL') {
      for (const li of node.children) block(li, st, { bullet: tag === 'OL' ? 'num' : 'char' });
      return;
    }
    if (BLOCK.test(tag)) { block(node, st, {}); return; }
    const s = { ...st, ...styleOf(node) };
    for (const c of node.childNodes) inline(c, s);
  }
  function block(node, st, extra) {
    const lv = /\blv(\d)\b/.exec(node.className || '');
    const align = node.style?.textAlign || node.getAttribute?.('align') || null;
    open({ align: align || null, bullet: node.tagName === 'LI' ? extra.bullet || 'char' : null, level: lv ? +lv[1] : 0 });
    const s = { ...st, ...styleOf(node) };
    const mine = cur;
    for (const c of node.childNodes) inline(c, s);
    if (cur && cur !== mine && !cur.runs.length && paras.at(-1) === cur) paras.pop(); // <br> no fim do bloco
    close();
  }
  for (const c of root.childNodes) inline(c, {});
  // tira parágrafos vazios do fim, mas mantém pelo menos um
  while (paras.length > 1 && !paras.at(-1).runs.length) paras.pop();
  if (!paras.length) paras.push({ align: null, bullet: null, level: 0, runs: [] });
  return paras.map((p) => ({ ...p, align: normAlign(p.align) }));
}
// nós DOM dos parágrafos (blocos P/LI/DIV/H sem blocos dentro) de uma caixa de texto desenhada, na mesma ordem de htmlToParas
export function paraNodes(txi) {
  if (!txi) return [];
  const all = [...txi.querySelectorAll('p, li, div, h1, h2, h3, h4, h5, h6')];
  const leaves = all.filter((n) => !n.querySelector('p, li, div, h1, h2, h3, h4, h5, h6'));
  return leaves.length ? leaves : [txi];
}
// quantos parágrafos tem o html (como o gravador de .pptx conta)
export const paraCount = (html) => htmlToParas(html).length;
// resumo de um parágrafo (painel de animação)
export const paraText = (html, i, n = 36) => { const p = htmlToParas(html)[i]; const t = (p?.runs || []).map((r) => r.t).join('').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const normAlign =(a) => (a === 'center' ? 'center' : a === 'right' || a === 'end' ? 'right' : a === 'justify' ? 'justify' : a === 'left' || a === 'start' ? 'left' : null);
const sameStyle = (a, b) => ['b', 'i', 'u', 's', 'color', 'size', 'font', 'link'].every((k) => (a[k] ?? null) === (b[k] ?? null));

function styleOf(el) {
  const o = {};
  const tag = el.tagName;
  if (tag === 'B' || tag === 'STRONG') o.b = true;
  if (tag === 'I' || tag === 'EM') o.i = true;
  if (tag === 'U') o.u = true;
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') o.s = true;
  if (tag === 'A' && el.getAttribute('href')) o.link = el.getAttribute('href');
  if (tag === 'FONT') {
    if (el.getAttribute('color')) o.color = toHex(el.getAttribute('color'));
    if (el.getAttribute('face')) o.font = el.getAttribute('face').split(',')[0].replace(/['"]/g, '').trim();
  }
  const st = el.style;
  if (st) {
    if (st.fontWeight) o.b = st.fontWeight === 'bold' || +st.fontWeight >= 600;
    if (st.fontStyle) o.i = st.fontStyle === 'italic';
    const deco = `${st.textDecoration || ''} ${st.textDecorationLine || ''}`;
    if (/underline/.test(deco)) o.u = true;
    if (/line-through/.test(deco)) o.s = true;
    if (st.color) o.color = toHex(st.color);
    if (st.fontSize && /px|pt$/.test(st.fontSize)) o.size = Math.round(parseFloat(st.fontSize) * 2) / 2;
    if (st.fontFamily) o.font = st.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
  }
  return o;
}
export function toHex(c) {
  if (!c) return null;
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(c)) return `#${[...c.slice(1)].map((x) => x + x).join('')}`.toLowerCase();
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
  if (m) return `#${[m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('')}`;
  const ctx = toHex.ctx ||= document.createElement('canvas').getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillStyle = c;
  return /^#/.test(ctx.fillStyle) ? ctx.fillStyle : null;
}

const escH = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// parágrafos -> html (usado pelo Claude e pelas conversões da faixa)
export function parasToHtml(paras) {
  let html = '';
  let list = null;
  for (const p of paras) {
    const style = p.align && p.align !== 'left' ? ` style="text-align:${p.align}"` : '';
    const content = p.runs.length ? p.runs.map(runHtml).join('') : '<br>';
    if (!p.bullet) {
      if (list) { html += `</${list}>`; list = null; }
      html += `<p${style}>${content}</p>`;
    } else {
      const tag = p.bullet === 'num' ? 'ol' : 'ul';
      if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; }
      html += `<li${style}${p.level ? ` class="lv${Math.min(p.level, 4)}"` : ''}>${content}</li>`;
    }
  }
  if (list) html += `</${list}>`;
  return html;
}
function runHtml(r) {
  const css = [];
  if (r.b) css.push('font-weight:700');
  if (r.i) css.push('font-style:italic');
  const deco = [r.u && 'underline', r.s && 'line-through'].filter(Boolean).join(' ');
  if (deco) css.push(`text-decoration:${deco}`);
  if (r.color) css.push(`color:${r.color}`);
  if (r.size) css.push(`font-size:${r.size}px`);
  if (r.font) css.push(`font-family:'${String(r.font).replace(/'/g, '')}'`);
  const inner = escH(r.t);
  const span = css.length ? `<span style="${css.join(';')}">${inner}</span>` : inner;
  return r.link ? `<a href="${escH(r.link)}">${span}</a>` : span;
}
// texto simples (com quebras) -> html; linhas que começam com "- " ou "• " viram marcadores
export function textToHtml(text, { bullets = false } = {}) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  const paras = lines.map((l) => {
    const m = /^(\s*)([-•*]|\d+[.)])\s+(.*)$/.exec(l);
    if (m) return { bullet: /\d/.test(m[2]) ? 'num' : 'char', level: Math.min(4, Math.floor(m[1].length / 2)), runs: m[3] ? [{ t: m[3] }] : [] };
    return { bullet: bullets && l.trim() ? 'char' : null, level: 0, runs: l ? [{ t: l }] : [] };
  });
  return parasToHtml(paras);
}

// mexe em todas as execuções do html (formatação aplicada à caixa inteira)
export function mapRuns(html, fn) {
  const paras = htmlToParas(html);
  for (const p of paras) p.runs = p.runs.map((r) => fn({ ...r }) || r);
  return parasToHtml(paras);
}
export function mapParas(html, fn) {
  const paras = htmlToParas(html).map((p) => fn({ ...p }) || p);
  return parasToHtml(paras);
}
