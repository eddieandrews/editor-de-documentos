// Paginação visual estilo "Layout de Impressão", seguindo as regras do Word:
//  - parágrafos se dividem entre páginas linha a linha, com controle de linhas órfãs/viúvas
//    (pelo menos 2 linhas em cada página; senão o parágrafo inteiro vai para a próxima);
//  - títulos não se dividem e ficam na mesma página que o parágrafo seguinte;
//  - linhas de tabela não se dividem;
//  - o espaço entre parágrafos é o MAIOR entre "depois" e "antes" (colapso de margens).
// Espaçadores (widgets) empurram o conteúdo para a próxima folha:
//  - entre blocos: <div> de altura zero com margin-bottom (colapsa como no Word);
//  - entre linhas de tabela: <tr> vazia;
//  - dentro de um parágrafo: <span> inline-block de largura total, antes da 1ª linha da nova página.
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const pageKey = new PluginKey('pagination');

const CONTAINERS = new Set(['bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote']);
const SPLITTABLE = new Set(['paragraph', 'codeBlock']);
const px = (v) => parseFloat(v) || 0;

// getLayout(): null no Layout da Web, ou { contentH, mt, mb, gap } em px CSS.
// onLayout({ pages: [{ top, height }], total }) é chamado depois de cada medição.
export function pagination(getLayout, onLayout) {
  let view = null;
  let raf = 0;
  let lastSig = '';

  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(measure);
  };

  function measure() {
    raf = 0;
    if (!view || view.isDestroyed) return;
    const L = getLayout();
    if (!L) {
      if (lastSig !== 'web') {
        lastSig = 'web';
        view.dispatch(view.state.tr.setMeta(pageKey, DecorationSet.empty));
      }
      onLayout({ pages: [], total: 0, web: true });
      return;
    }
    const root = view.dom.getBoundingClientRect();
    const zoom = root.width / view.dom.offsetWidth || 1;
    const y = (v) => (v - root.top) / zoom;

    // ---- quanto cada espaçador existente deslocou o que vem depois dele ----
    const sibling = (el, dir) => {
      let s = el[dir];
      while (s && s.classList.contains('pg-gap')) s = s[dir];
      return s;
    };
    const shifts = [...view.dom.querySelectorAll('.pg-gap')].map((g) => {
      const r = g.getBoundingClientRect();
      if (g.dataset.kind !== 'block') return [y(r.top), +g.dataset.x];
      const prev = sibling(g, 'previousElementSibling');
      const next = sibling(g, 'nextElementSibling');
      const natural = Math.max(prev ? px(getComputedStyle(prev).marginBottom) : 0, next ? px(getComputedStyle(next).marginTop) : 0);
      return [y(r.top), +g.dataset.x - natural];
    });
    const natural = (v) => {
      let s = 0;
      for (const [t, h] of shifts) if (t < v - 0.25) s += h;
      return v - s;
    };

    // ---- 1) unidades em ordem de leitura ----
    const units = [];
    const add = (node, pos, anchor, row) => {
      const el = view.nodeDOM(pos);
      if (!el || el.nodeType !== 1) return;
      const r = el.getBoundingClientRect();
      const isBreak = node.type.name === 'pageBreak';
      if (!r.height && !isBreak) return;
      const cs = getComputedStyle(el);
      const lh = px(cs.lineHeight) || r.height;
      units.push({
        node, pos, el, anchor, row, isBreak,
        mt: row ? 0 : px(cs.marginTop),
        top: natural(y(r.top)),
        bottom: natural(y(r.bottom)),
        lh,
        split: SPLITTABLE.has(node.type.name) && !row,
        keepNext: node.type.name === 'heading',
      });
    };
    // anchor = onde o espaçador entra se a quebra cair antes desta unidade: antes do contêiner
    // mais externo do qual ela é o primeiro filho (não separa o marcador da lista do texto).
    const walk = (node, pos, anchor) => {
      const name = node.type.name;
      if (CONTAINERS.has(name)) {
        let i = 0;
        node.forEach((child, off) => {
          const cpos = pos + 1 + off;
          walk(child, cpos, i++ === 0 ? anchor : { pos: cpos });
        });
      } else if (name === 'table') {
        let cols = 0;
        node.firstChild?.forEach((c) => { cols += c.attrs.colspan || 1; });
        // linha de cabeçalho (só células de cabeçalho) se repete no topo de cada página, como no Word
        let hdr = null;
        if (node.childCount > 1 && node.firstChild.childCount && [...Array(node.firstChild.childCount).keys()].every((k) => node.firstChild.child(k).type.name === 'tableHeader')) hdr = pos + 1;
        let i = 0;
        node.forEach((row, off) => {
          const rpos = pos + 1 + off;
          add(row, rpos, i++ === 0 ? anchor : { pos: rpos, row: cols, hdr: i > 1 ? hdr : null }, true);
        });
      } else add(node, pos, anchor, false);
    };
    view.state.doc.forEach((node, off) => walk(node, off, { pos: off }));

    // Linhas reais de um parágrafo: [{ top, bottom (naturais), left, cy (tela) }].
    // Mede os fragmentos de texto, então funciona com tamanhos de fonte misturados.
    const linesOf = (u) => {
      if (u.lines) return u.lines;
      const frags = [];
      const tw = document.createTreeWalker(u.el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.pg-gap, .fx-inline') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const range = document.createRange();
      for (let n = tw.nextNode(); n; n = tw.nextNode()) {
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) if (r.width > 0.1) frags.push(r);
      }
      for (const img of u.el.querySelectorAll('img')) frags.push(img.getBoundingClientRect());
      // fórmula em linha (KaTeX): uma caixa só; o texto interno tem vários níveis (frações, índices) e não são linhas
      for (const fx of u.el.querySelectorAll('.fx-inline')) frags.push(fx.getBoundingClientRect());
      frags.sort((a, b) => a.top - b.top || a.left - b.left);
      const lines = [];
      for (const r of frags) {
        const last = lines[lines.length - 1];
        if (last && r.top < last.b - 1) { // mesma linha (sobreposição vertical)
          last.b = Math.max(last.b, r.bottom);
          if (r.left < last.left) { last.left = r.left; last.cy = (r.top + r.bottom) / 2; }
        } else lines.push({ t: r.top, b: r.bottom, left: r.left, cy: (r.top + r.bottom) / 2 });
      }
      if (!lines.length) return (u.lines = [{ top: u.top, bottom: u.bottom }]);
      const t0 = natural(y(lines[0].t));
      u.lines = lines.map((l, i) => ({
        top: i === 0 ? u.top : u.top + natural(y(l.t)) - t0,
        left: l.left,
        cy: l.cy,
      }));
      u.lines.forEach((l, i) => { l.bottom = i + 1 < u.lines.length ? u.lines[i + 1].top : u.bottom; });
      return u.lines;
    };
    // posição no documento do começo da linha "k"
    const lineStart = (u, k) => {
      const l = linesOf(u)[k];
      if (!l || l.left == null) return null;
      const hit = view.posAtCoords({ left: l.left + 0.5, top: l.cy });
      if (!hit) return null;
      return hit.pos > u.pos + 1 && hit.pos < u.pos + u.node.nodeSize - 1 ? hit.pos : null;
    };

    // ---- 2) distribui as unidades nas páginas ----
    const breaks = [];
    const heights = [];
    let pageStart = 0;
    let prevBottom = 0;
    let force = false;
    let pageFirst = 0; // índice da primeira unidade da página atual

    // natural = quebra automática: como no Word, o "espaço antes" do 1º parágrafo da página some
    const newPageBefore = (i, natural = true) => {
      const u = units[i];
      const before = natural ? 0 : u.mt;
      const end = Math.max(pageStart + L.contentH, prevBottom);
      heights.push(L.mt + (end - pageStart) + L.mb);
      let hdrH = 0;
      let hdrEl = null;
      if (u.anchor.hdr != null) {
        hdrEl = view.nodeDOM(u.anchor.hdr);
        hdrH = hdrEl ? hdrEl.getBoundingClientRect().height / zoom : 0;
      }
      breaks.push({ kind: u.anchor.row ? 'row' : 'block', pos: u.anchor.pos, cols: u.anchor.row, hdrEl, hdrH, x: end - prevBottom + L.mb + L.gap + L.mt + before + hdrH });
      pageStart = u.top - before - hdrH;
      pageFirst = i;
    };

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const pageEnd = pageStart + L.contentH;
      if (force && i > pageFirst) newPageBefore(i, false);
      else if (u.bottom > pageEnd + 0.5 && u.top - u.mt > pageStart + 0.5) {
        const ls = u.split ? linesOf(u) : [];
        const n = ls.length;
        // quantas linhas cabem a partir de "from" até o fim da página que começa em "start"
        const fitFrom = (from, start) => {
          let f = from;
          while (f < n && ls[f].bottom <= start + L.contentH + 0.5) f++;
          return f;
        };
        let fit = n >= 2 ? fitFrom(0, pageStart) : 0;
        if (fit > 0 && n - fit < 2) fit = n - 2; // viúva: leva mais uma linha
        if (fit < 2) fit = 0; // órfã: o parágrafo inteiro vai para a próxima página
        const at = fit > 0 ? lineStart(u, fit) : null;
        if (at != null) {
          // divide o parágrafo: as linhas que cabem ficam, o resto continua na(s) próxima(s) página(s)
          let k = fit;
          let pos = at;
          let start = pageStart;
          for (;;) {
            const lineTop = ls[k].top;
            const end = start + L.contentH;
            heights.push(L.mt + (end - start) + L.mb);
            breaks.push({ kind: 'line', pos, x: end - lineTop + L.mb + L.gap + L.mt });
            start = lineTop;
            pageFirst = i;
            if (u.bottom <= start + L.contentH + 0.5) break; // o resto cabe
            let next = fitFrom(k, start);
            if (n - next < 2) next = n - 2;
            if (next <= k) break;
            const p2 = lineStart(u, next);
            if (p2 == null) break;
            k = next;
            pos = p2;
          }
          pageStart = start;
        } else {
          // títulos ficam na mesma página que o que vem depois (também em sequência: Título 1 + Título 2)
          let j = i;
          while (j - 1 > pageFirst && units[j - 1].keepNext && !units[j - 1].anchor.row) j--;
          if (j < i) prevBottom = j - 1 >= 0 ? Math.max(...units.slice(0, j).map((x) => x.bottom)) : 0;
          newPageBefore(j);
        }
      }
      force = u.isBreak;
      prevBottom = Math.max(prevBottom, u.bottom);
    }

    // documento que termina com quebra de página tem uma página em branco no fim
    if (force) {
      const end = Math.max(pageStart + L.contentH, prevBottom);
      heights.push(L.mt + (end - pageStart) + L.mb);
      breaks.push({ kind: 'block', pos: view.state.doc.content.size, x: end - prevBottom + L.mb + L.gap + L.mt });
      pageStart = prevBottom = end;
    }
    heights.push(L.mt + Math.max(L.contentH, prevBottom - pageStart) + L.mb);

    const sig = breaks.map((b) => `${b.kind}${b.pos}:${Math.round(b.x * 10)}${b.hdrEl ? `h${b.hdrEl.textContent.length}` : ''}`).join('|');
    // o estado pode ter sido recriado (ex.: ao abrir um arquivo), levando as decorações embora
    const present = pageKey.getState(view.state).find().length;
    if (sig !== lastSig || present !== breaks.length) {
      lastSig = sig;
      const decos = breaks.map((b, i) => Decoration.widget(b.pos, () => {
        let d;
        if (b.kind === 'row') {
          d = document.createElement('tr');
          d.innerHTML = `<td colspan="${b.cols}" style="border:none;padding:0;height:${b.x}px;vertical-align:bottom"></td>`;
          if (b.hdrEl) {
            // cópia visual da linha de cabeçalho no topo da nova página
            const td = d.firstChild;
            const widths = [...b.hdrEl.children].map((c) => c.getBoundingClientRect().width / zoom);
            const t = document.createElement('table');
            t.className = 'pg-rephead';
            t.innerHTML = `<colgroup>${widths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup><tbody></tbody>`;
            const row = b.hdrEl.cloneNode(true);
            row.querySelectorAll('.column-resize-handle').forEach((h) => h.remove());
            t.tBodies[0].appendChild(row);
            td.appendChild(t);
          }
        } else if (b.kind === 'line') {
          d = document.createElement('span');
          d.style.height = `${b.x}px`;
        } else {
          d = document.createElement('div');
          d.style.marginBottom = `${b.x}px`;
        }
        d.className = `pg-gap pg-${b.kind}`;
        d.contentEditable = 'false';
        d.dataset.kind = b.kind;
        d.dataset.page = String(i + 1);
        d.dataset.x = String(b.x);
        return d;
      }, { side: b.kind === 'line' ? 1 : -1, marks: [], key: `pg${i}-${b.kind}-${Math.round(b.x * 10)}`, ignoreSelection: true }));
      view.dispatch(view.state.tr.setMeta(pageKey, DecorationSet.create(view.state.doc, decos)));
    }
    let top = 0;
    const pages = heights.map((h) => {
      const p = { top, height: h };
      top += h + L.gap;
      return p;
    });
    onLayout({ pages, total: top - L.gap });
  }

  const plugin = new Plugin({
    key: pageKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, old) {
        const meta = tr.getMeta(pageKey);
        if (meta) return meta;
        return old.map(tr.mapping, tr.doc);
      },
    },
    props: { decorations: (state) => pageKey.getState(state) },
    view(v) {
      view = v;
      schedule();
      return {
        update(_v, prev) {
          if (_v.state.doc !== prev.doc) schedule();
        },
        destroy() { view = null; },
      };
    },
  });
  // schedule() permite pedir nova medição de fora (margens, zoom, fontes carregadas...).
  return { plugin, schedule };
}
