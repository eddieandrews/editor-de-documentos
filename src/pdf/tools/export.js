// Ferramenta "Exportar PDF": imagens (PNG/JPEG), Word (.docx editável), texto (.txt) e cópia otimizada do PDF.
import { h, clamp, baseName } from '../util.js';
import { ico, injectCss, parseRange, fmtBytes } from './combine.js';

const CSS = `
.pdf-export-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.pdf-export-seg button { min-height: 58px; border: 1px solid #e6dde0; border-radius: 10px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: 12.5px; color: #3d3236; background: #fff; }
.pdf-export-seg button .pdf-ico { color: #5a4e52; }
.pdf-export-seg button:hover { background: var(--accent-soft); border-color: #eec3cd; }
.pdf-export-seg button.on { background: var(--accent-soft2); border-color: var(--accent); color: var(--accent-dark); } .pdf-export-seg button.on .pdf-ico { color: var(--accent); }
.pdf-export-row { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.pdf-export-row > span:first-child { width: 78px; flex: none; color: #6d6064; }
.pdf-export-row select, .pdf-export-row input[type=text] { flex: 1; min-width: 0; height: 30px; border: 1px solid #cfc4c8; border-radius: 6px; padding: 0 8px; background: #fff; }
.pdf-export-row input:focus, .pdf-export-row select:focus { outline: 2px solid var(--accent-soft2); border-color: var(--accent); }
.pdf-export-row input.bad { border-color: #d32f2f; background: #fff3f3; }
.pdf-export-opt { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; } .pdf-export-opt input { accent-color: var(--accent); }
.pdf-export-bar { height: 8px; background: var(--accent-soft2); border-radius: 4px; overflow: hidden; }
.pdf-export-bar i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, var(--accent), var(--accent-hover)); transition: width .15s; }
.pdf-export-prog { display: none; flex-direction: column; gap: 6px; font-size: 12.5px; color: #4a3f43; }
.pdf-export-prog.on { display: flex; }
.pdf-export-prog .top { display: flex; justify-content: space-between; align-items: center; }
.pdf-export-go { width: 100%; display: inline-flex; justify-content: center; align-items: center; gap: 6px; }
.pdf-export-res { font-size: 12.5px; color: #2e6b3a; background: #eaf6ed; border-radius: 8px; padding: 8px 10px; display: none; word-break: break-all; }
.pdf-export-res.on { display: block; }
`;

// ---------- texto: linhas -> parágrafos (blocos com tamanho/negrito/itálico) ----------
function buildLines(items) {
  const its = items.filter((i) => i.str && i.str.trim() !== '' || i.str === ' ').slice().sort((a, b) => a.baseline - b.baseline || a.x - b.x);
  const lines = [];
  for (const it of its) {
    let ln = lines[lines.length - 1];
    if (!ln || Math.abs(it.baseline - ln.baseline) > Math.max(it.size, ln.size) * 0.35) { ln = { baseline: it.baseline, items: [] }; lines.push(ln); }
    ln.items.push(it);
  }
  const out = [];
  for (const ln of lines) {
    ln.items.sort((a, b) => a.x - b.x);
    let text = ''; let end = null; let bold = 0; let ital = 0; let chars = 0; let sz = 0;
    for (const it of ln.items) {
      if (end != null && it.x - end > it.size * 0.15 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
      text += it.str; end = it.x + it.w;
      const n = it.str.trim().length; chars += n; sz += it.size * n; if (it.bold) bold += n; if (it.italic) ital += n;
    }
    if (!text.trim() || !chars) continue;
    out.push({ text: text.replace(/\s+$/, ''), x: ln.items[0].x, y: Math.min(...ln.items.map((i) => i.y)), baseline: ln.baseline, size: sz / chars, bold: bold / chars > 0.5, italic: ital / chars > 0.5, chars });
  }
  return out;
}

function buildBlocks(lines, bodySize) {
  const blocks = [];
  let b = null;
  for (const l of lines) {
    const last = b?.lines[b.lines.length - 1];
    const heading = l.size > bodySize * 1.18;
    const sameStyle = last && Math.abs(l.size - last.size) / last.size < 0.1 && l.bold === last.bold && l.italic === last.italic;
    if (b && sameStyle && !heading && l.baseline - last.baseline > 0 && l.baseline - last.baseline < last.size * 1.65 && Math.abs(l.x - last.x) < last.size * 3) b.lines.push(l);
    else { b = { lines: [l], y: l.y }; blocks.push(b); }
  }
  return blocks.map((bk) => {
    let text = '';
    for (const l of bk.lines) text = text ? (/[-­]$/.test(text) && /^[a-zà-ú]/.test(l.text) ? text.slice(0, -1) + l.text : `${text} ${l.text}`) : l.text;
    const chars = bk.lines.reduce((a, l) => a + l.chars, 0);
    return { text, size: Math.round((bk.lines.reduce((a, l) => a + l.size * l.chars, 0) / chars) * 2) / 2, bold: bk.lines.filter((l) => l.bold).length > bk.lines.length / 2, italic: bk.lines.filter((l) => l.italic).length > bk.lines.length / 2, y: bk.y };
  });
}

export async function pageBlocks(ctx, i) {
  const lines = buildLines(await ctx.pageText(i));
  const freq = new Map();
  for (const l of lines) { const k = Math.round(l.size); freq.set(k, (freq.get(k) || 0) + l.chars); }
  let body = 11; let best = 0;
  for (const [k, v] of freq) if (v > best) { best = v; body = k; }
  const blocks = buildBlocks(lines, body);
  // textos adicionados no editor também entram
  for (const o of ctx.doc.pages[i].objs) if (o.type === 'text' && String(o.text || '').trim()) blocks.push({ text: o.text, size: o.size || body, bold: !!o.bold, italic: !!o.italic, y: o.y });
  blocks.sort((a, b) => a.y - b.y);
  return blocks.map(({ text, size, bold, italic }) => ({ text, size, bold, italic }));
}

const pad = (n, t) => String(n).padStart(String(t).length, '0');

let S = null;

function open(panel, ctx) {
  injectCss('pdf-export', CSS);
  const st = { ctx, fmt: 'image', cancel: false, running: false };
  S = st;
  const fmts = [['image', 'image', 'Imagem'], ['docx', 'file', 'Word'], ['txt', 'clip', 'Texto'], ['pdf', 'extract', 'Cópia do PDF']];
  const seg = h('div', { class: 'pdf-export-seg' });
  const opts = h('div', { class: 'tp-sec' });
  const rangeIn = h('input', { type: 'text', placeholder: 'Todas (ex.: 1-3, 7)' });
  rangeIn.addEventListener('keydown', (e) => e.stopPropagation());
  rangeIn.addEventListener('input', () => rangeIn.classList.remove('bad'));
  const imgFmt = h('select', {}, h('option', { value: 'png' }, 'PNG'), h('option', { value: 'jpeg' }, 'JPEG'));
  const dpi = h('select', {}, ...[72, 150, 300].map((d) => h('option', { value: d, selected: d === 150 }, `${d} dpi`)));
  const flat = h('input', { type: 'checkbox' }); const flatF = h('input', { type: 'checkbox' });
  const row = (l, el) => h('div', { class: 'pdf-export-row' }, h('span', {}, l), el);
  const opt = (inp, t) => h('label', { class: 'pdf-export-opt' }, inp, t);
  const note = h('p', { class: 'tp-note' });
  const prog = h('div', { class: 'pdf-export-prog' });
  const bar = h('div', { class: 'pdf-export-bar' }, h('i'));
  const ptxt = h('span');
  const cancelB = h('button', { class: 'btn' }, 'Cancelar'); cancelB.addEventListener('click', () => { st.cancel = true; ptxt.textContent = 'Cancelando...'; });
  prog.append(h('div', { class: 'top' }, ptxt, cancelB), bar);
  const go = h('button', { class: 'btn primary pdf-export-go' }, ico('extract'), h('span', {}, 'Exportar...'));
  const res = h('div', { class: 'pdf-export-res' });
  st.ui = { bar, ptxt, prog, go, res };

  const draw = () => {
    for (const b of seg.children) b.classList.toggle('on', b.dataset.f === st.fmt);
    const kids = [h('div', { class: 'tp-h' }, 'Opções')];
    if (st.fmt !== 'pdf') kids.push(row('Páginas', rangeIn));
    if (st.fmt === 'image') { kids.push(row('Formato', imgFmt), row('Resolução', dpi)); note.textContent = 'Cada página vira uma imagem, com anotações e objetos incluídos. Você escolhe a pasta de destino.'; }
    if (st.fmt === 'docx') note.textContent = 'Extrai o texto (títulos, negrito e itálico) para um documento do Word editável. A diagramação original não é mantida; PDFs digitalizados (só imagem) não têm texto.';
    if (st.fmt === 'txt') note.textContent = 'Salva o texto das páginas escolhidas em um arquivo .txt.';
    if (st.fmt === 'pdf') { kids.push(opt(flat, 'Achatar anotações'), opt(flatF, 'Achatar campos de formulário')); note.textContent = 'Salva uma cópia otimizada do PDF (com as alterações atuais) sem mudar o documento aberto.'; }
    kids.push(note);
    opts.replaceChildren(...kids);
    go.lastChild.textContent = st.fmt === 'image' ? 'Exportar imagens...' : st.fmt === 'docx' ? 'Exportar para Word...' : st.fmt === 'txt' ? 'Exportar texto...' : 'Salvar cópia...';
  };
  for (const [f, icon, label] of fmts) {
    const b = h('button', { 'data-f': f }, ico(icon, 22), label);
    b.addEventListener('click', () => { if (st.running) return; st.fmt = f; res.classList.remove('on'); draw(); });
    seg.append(b);
  }
  go.addEventListener('click', () => run(st, { fmt: st.fmt, range: rangeIn.value, image: imgFmt.value, dpi: +dpi.value, flatten: flat.checked, flattenForms: flatF.checked }, rangeIn));
  panel.replaceChildren(h('div', { class: 'tp-sec' }, h('div', { class: 'tp-h' }, 'Exportar para'), seg), opts, h('div', { class: 'tp-sec' }, go, prog, res));
  draw();
  window.__pdfTools = window.__pdfTools || {};
  window.__pdfTools.export = { run: (o) => run(st, o) };
}

function progress(st, n, total, label) {
  st.ui.prog.classList.add('on');
  st.ui.bar.firstChild.style.width = `${Math.round((n / total) * 100)}%`;
  st.ui.ptxt.textContent = `${label} ${n} de ${total}`;
}

async function run(st, o, rangeEl) {
  const { ctx } = st;
  if (st.running) return null;
  if (!ctx.S.loaded) { ctx.toast('Abra um PDF para exportar.'); return null; }
  const total = ctx.doc.pages.length;
  const idx = o.fmt === 'pdf' ? null : parseRange(o.range, total);
  if (o.fmt !== 'pdf' && !idx) { rangeEl?.classList.add('bad'); ctx.toast(`Intervalo inválido (1 a ${total}).`); return null; }
  st.running = true; st.cancel = false; st.ui.go.disabled = true; st.ui.res.classList.remove('on');
  const name = ctx.doc.name || 'Documento';
  let result = null;
  try {
    if (o.fmt === 'image') {
      const png = o.image !== 'jpeg';
      const files = [];
      for (let k = 0; k < idx.length; k++) {
        if (st.cancel) throw Object.assign(new Error('cancelado'), { cancelled: true });
        progress(st, k, idx.length, 'Renderizando página');
        const i = idx[k];
        const ps = ctx.pageSize(i);
        const scale = Math.min((o.dpi || 150) / 72, 9000 / Math.max(ps.rw, ps.rh));
        const cv = await ctx.renderPage(i, scale);
        files.push({ name: `${name}-página-${pad(i + 1, total)}.${png ? 'png' : 'jpg'}`, data: png ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.92) });
        cv.width = cv.height = 1;
        await new Promise((r) => setTimeout(r, 0));
      }
      progress(st, idx.length, idx.length, 'Gravando página');
      const r = await ctx.call('pdf:save-images', { files });
      if (r) { result = { kind: 'image', ...r }; ctx.toast(`${r.count} ${r.count === 1 ? 'imagem salva' : 'imagens salvas'}.`); st.ui.res.textContent = `${r.count} imagens salvas em ${r.dir}`; }
    } else if (o.fmt === 'docx' || o.fmt === 'txt') {
      const pages = [];
      let empty = 0;
      for (let k = 0; k < idx.length; k++) {
        if (st.cancel) throw Object.assign(new Error('cancelado'), { cancelled: true });
        progress(st, k, idx.length, 'Lendo texto da página');
        const blocks = await pageBlocks(ctx, idx[k]);
        if (!blocks.length) empty++;
        pages.push({ blocks });
        if (k % 5 === 4) await new Promise((r) => setTimeout(r, 0));
      }
      progress(st, idx.length, idx.length, 'Gravando página');
      let r;
      if (o.fmt === 'docx') r = await ctx.call('pdf:export-docx', { pages, suggested: `${name}.docx` });
      else r = await ctx.call('pdf:save-text', { text: pages.map((p) => p.blocks.map((b) => b.text).join('\n\n')).join('\n\n\n'), suggested: `${name}.txt` });
      if (r) {
        result = { kind: o.fmt, path: r.path, pages: pages.length, empty };
        st.ui.res.textContent = `Salvo em ${r.path}`;
        ctx.toast(empty === pages.length ? 'Exportado, mas nenhuma página tem texto (documento digitalizado?).' : `Exportado${empty ? ` (${empty} páginas sem texto)` : ''}.`);
      }
    } else {
      progress(st, 0, 1, 'Montando arquivo');
      const doc = await ctx.buildDoc();
      const r = await ctx.call('pdf:save', { doc, options: { compress: true, flatten: !!o.flatten, flattenForms: !!o.flattenForms }, saveAs: true, suggested: `${name}-cópia.pdf` });
      if (r) { result = { kind: 'pdf', path: r.path }; st.ui.res.textContent = `Cópia salva em ${r.path}`; ctx.toast('Cópia salva.'); }
    }
    if (result) st.ui.res.classList.add('on');
  } catch (e) {
    if (e.cancelled) ctx.toast('Exportação cancelada.'); else ctx.dialog.alert('Exportar PDF', String(e.message || e));
  } finally {
    st.running = false; st.ui.go.disabled = false; st.ui.prog.classList.remove('on');
  }
  return result;
}

function close() {
  if (S) S.cancel = true;
  S = null;
  if (window.__pdfTools) delete window.__pdfTools.export;
}

export default { id: 'export', label: 'Exportar PDF', icon: 'exportPdf', color: '#F4511E', order: 6, open, close };
void clamp; void baseName; void fmtBytes;
