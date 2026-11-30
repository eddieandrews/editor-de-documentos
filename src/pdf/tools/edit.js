// Ferramenta Editar PDF: adicionar texto, editar texto existente, imagem, tarja branca e link.
import { h, uid } from '../util.js';
import { newObj } from '../model.js';
import { section, toolBtn } from './ui.js';

let off = [];
let cleanup = null;

// agrupa os itens de texto do pdf.js em linhas e blocos (parágrafos)
function buildBlocks(items) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    const end = cur ? cur.x + cur.w : 0;
    if (cur && Math.abs(it.baseline - cur.baseline) < it.size * 0.3 && it.x >= end - it.size * 0.4 && it.x - end < it.size * 2.5) {
      const gap = it.x - end;
      const sep = gap > it.size * 0.18 && !/\s$/.test(cur.text) && !/^\s/.test(it.str) ? ' ' : '';
      cur.text += sep + it.str; cur.w = it.x + it.w - cur.x; cur.items.push(it);
      cur.y = Math.min(cur.y, it.y); cur.h = Math.max(cur.h, it.h);
    } else { cur = { x: it.x, y: it.y, w: it.w, h: it.h, baseline: it.baseline, size: it.size, text: it.str, items: [it] }; lines.push(cur); }
  }
  const blocks = [];
  let b = null;
  for (const l of lines.filter((x) => x.text.trim())) {
    const last = b?.lines[b.lines.length - 1];
    if (b && Math.abs(l.size - last.size) / last.size < 0.12 && l.baseline - last.baseline > 0 && l.baseline - last.baseline < last.size * 1.9 && Math.abs(l.x - last.x) < last.size * 2 && l.x < b.x + b.w) {
      b.lines.push(l);
      const x0 = Math.min(b.x, l.x); const y0 = Math.min(b.y, l.y);
      const x1 = Math.max(b.x + b.w, l.x + l.w); const y1 = Math.max(b.y + b.h, l.y + l.h);
      Object.assign(b, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    } else { b = { x: l.x, y: l.y, w: l.w, h: l.h, lines: [l] }; blocks.push(b); }
  }
  return blocks;
}

// cor do texto e do fundo a partir de uma renderização da página
async function sampleColors(ctx, page, box) {
  try {
    const sc = 2;
    const cv = await ctx.renderPage(page, sc, { objs: false, rotate: 0 });
    const x = Math.max(0, Math.floor(box.x * sc)); const y = Math.max(0, Math.floor(box.y * sc));
    const w = Math.max(1, Math.min(cv.width - x, Math.ceil(box.w * sc))); const hh = Math.max(1, Math.min(cv.height - y, Math.ceil(box.h * sc)));
    const d = cv.getContext('2d').getImageData(x, y, w, hh).data;
    const hist = new Map();
    for (let i = 0; i < d.length; i += 4) { const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3); hist.set(k, (hist.get(k) || 0) + 1); }
    let bk = 0; let bc = 0;
    for (const [k, c] of hist) if (c > bc) { bc = c; bk = k; }
    const bg = [((bk >> 10) & 31) * 8 + 4, ((bk >> 5) & 31) * 8 + 4, (bk & 31) * 8 + 4];
    let md = 0;
    const dist = (i) => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
    for (let i = 0; i < d.length; i += 4) md = Math.max(md, dist(i));
    let r = 0; let g = 0; let b = 0; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (md > 60 && dist(i) > md * 0.8) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    const hx = (v) => Math.round(v).toString(16).padStart(2, '0');
    const fg = n ? `#${hx(r / n)}${hx(g / n)}${hx(b / n)}` : '#000000';
    return { fg, bg: `#${hx(bg[0])}${hx(bg[1])}${hx(bg[2])}` };
  } catch { return { fg: '#000000', bg: '#ffffff' }; }
}

export default {
  id: 'edit', label: 'Editar PDF', icon: 'editPdf', color: '#E5322D', order: 1,
  open(panel, ctx) {
    const A = ctx.annot;
    const btns = {};
    const mk = (key, icon, label, title, fn) => { btns[key] = toolBtn({ icon, label, title, key, onClick: fn }); return btns[key]; };

    const startEditExisting = () => {
      if (!ctx.S.loaded) return;
      A.setTool(null);
      const cache = new Map();
      let hover = null;
      const getBlocks = (p) => { if (!cache.has(p)) cache.set(p, ctx.pageText(p).then(buildBlocks)); return cache.get(p); };
      const clearHover = () => { hover?.el.remove(); hover = null; };
      const find = (blocks, x, y) => blocks.find((b) => x >= b.x - 2 && x <= b.x + b.w + 2 && y >= b.y - 1 && y <= b.y + b.h + 1);
      ctx.setPointerTool({
        id: 'edittext', cursor: 'text',
        onMove: async ({ page, x, y }) => {
          const blocks = await getBlocks(page);
          const b = find(blocks, x, y);
          if (!b) { clearHover(); ctx.pageEl(page)?.classList.remove('over-text'); return; }
          if (hover && hover.b === b) return;
          clearHover();
          const ui = ctx.seluiEl(page);
          if (!ui) return;
          const s = ctx.view.s;
          const el = h('div', { class: 'hoverbox' });
          Object.assign(el.style, { left: `${b.x * s - 2}px`, top: `${b.y * s - 1}px`, width: `${b.w * s + 4}px`, height: `${b.h * s + 2}px` });
          ui.append(el);
          hover = { b, el, page };
        },
        onDown: async ({ page, x, y }) => {
          const b = find(await getBlocks(page), x, y);
          if (!b) { ctx.toast('Nenhum texto editável neste ponto.'); return; }
          clearHover();
          const first = b.lines[0].items[0];
          const size = Math.round(b.lines.reduce((a, l) => a + l.size, 0) / b.lines.length * 10) / 10;
          // se a renderização demorar (página ocupada), segue com preto sobre branco em vez de deixar o clique sem resposta
          const col = await Promise.race([sampleColors(ctx, page, b), new Promise((r) => setTimeout(() => r({ fg: '#000000', bg: '#ffffff' }), 2500))]);
          const pad = 1;
          const n = b.lines.length;
          // entrelinha real do bloco (para o texto novo não ficar mais apertado que o original)
          const lh = n > 1 ? Math.min(2.2, Math.max(1.05, (b.lines[n - 1].baseline - b.lines[0].baseline) / (n - 1) / size)) : 1.2;
          const o = newObj('text', {
            id: uid(), x: b.x, y: b.lines[0].baseline - (size * (lh - 1.12)) / 2 - 0.9 * size, w: b.w + size * 0.6, h: n * size * lh,
            text: b.lines.map((l) => l.text).join('\n'), font: first.family, size, color: col.fg, bold: first.bold, italic: first.italic, underline: false, align: 'left', lineHeight: lh, bg: null,
            cover: { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2, color: col.bg },
          });
          ctx.addObj(page, o, { commit: false, select: false });
          A.setTool(null);
          ctx.editText(page, o.id, { select: 'end', isNew: true });
        },
        onCancel: () => { clearHover(); },
      });
      ctx.emit('tool', 'edittext');
      refresh();
    };

    const pickImage = async () => {
      if (!ctx.S.loaded) return;
      const r = await ctx.call('pdf:pick-files', { title: 'Escolher imagem', kind: 'image', multi: true });
      for (const f of r || []) await ctx.addImageObj(ctx.S.cur, f.data);
    };

    panel.replaceChildren(
      section('Adicionar', h('div', { class: 'tp-grid' },
        mk('text', 'textBox', 'Adicionar texto', 'Clique na página para escrever', () => A.setTool(A.current() === 'text' ? null : 'text')),
        mk('edittext', 'textCursor', 'Editar texto', 'Clique em um trecho existente para editá-lo', () => (A.current() === 'edittext' || ctx.pointerTool()?.id === 'edittext' ? ctx.setPointerTool(null) : startEditExisting())),
        mk('image', 'imageAdd', 'Adicionar imagem', 'Inserir imagem do computador (também dá para colar ou arrastar)', pickImage),
        mk('formula', 'sigma', 'Fórmula LaTeX', 'Inserir uma fórmula matemática escrita em LaTeX (duplo clique reabre para editar)', () => { if (ctx.S.loaded) ctx.insertFormula(ctx.S.cur); }),
        mk('whiteout', 'whiteout', 'Tarja branca', 'Cobre uma área com um retângulo branco', () => A.setTool(A.current() === 'whiteout' ? null : 'whiteout')),
        mk('link', 'linkAdd', 'Link', 'Arraste uma área e escolha o destino', () => A.setTool(A.current() === 'link' ? null : 'link')),
      )),
      section('Como usar', h('p', { class: 'tp-note' }, 'Adicionar texto: clique na página e escreva. Editar texto: passe o mouse sobre o texto existente e clique para editá-lo no mesmo lugar. Imagens: use o botão, cole (Ctrl+V) ou arraste um arquivo para a janela.')),
      section('', h('p', { class: 'tp-note' }, 'Duplo clique em um texto também o edita. Arraste, redimensione pelas alças, use as setas para mover e Delete para excluir.')),
    );
    function refresh() {
      const cur = ctx.pointerTool()?.id || A.current();
      for (const [k, b] of Object.entries(btns)) b.classList.toggle('on', cur === k);
    }
    refresh();
    off = [ctx.on('tool', refresh), ctx.on('pointer', refresh)];
    cleanup = () => { if (ctx.pointerTool()?.id === 'edittext') ctx.setPointerTool(null); };
  },
  close() { off.forEach((f) => f()); off = []; cleanup?.(); cleanup = null; },
};
