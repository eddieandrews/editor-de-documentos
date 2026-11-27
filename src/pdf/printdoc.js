// Impressão: renderiza as páginas escolhidas em imagens dentro de #printArea e chama a impressão do sistema.
import { dialog } from '../menu.js';
import { h } from './util.js';

export function parseRange(txt, total) {
  const out = new Set();
  for (const part of String(txt).split(/[,;]/)) {
    const m = /^\s*(\d+)?\s*(?:-\s*(\d+)?)?\s*$/.exec(part);
    if (!m || (!m[1] && !m[2])) continue;
    const a = m[1] ? +m[1] : 1;
    const b = part.includes('-') ? (m[2] ? +m[2] : total) : a;
    for (let i = Math.max(1, Math.min(a, b)); i <= Math.min(total, Math.max(a, b)); i++) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}

export function installPrint(ctx, { area }) {
  ctx.printPages = async (pages) => {
    if (!pages.length) return false;
    area.replaceChildren();
    const urls = [];
    ctx.toast('Preparando a impressão...');
    for (const i of pages) {
      const ps = ctx.pageSize(i);
      const cv = await ctx.renderPage(i, 200 / 72);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const pp = h('div', { class: 'pp', style: { width: `${ps.rw}pt`, height: `${ps.rh}pt` } });
      const im = new Image();
      im.src = url;
      pp.append(im);
      area.append(pp);
    }
    await Promise.all([...area.querySelectorAll('img')].map((im) => im.decode().catch(() => {})));
    const first = ctx.pageSize(pages[0]);
    const same = pages.every((i) => { const s = ctx.pageSize(i); return Math.abs(s.rw - first.rw) < 1 && Math.abs(s.rh - first.rh) < 1; });
    let st = document.getElementById('printPageStyle');
    if (!st) { st = document.createElement('style'); st.id = 'printPageStyle'; document.head.append(st); }
    st.textContent = `@page { margin: 0; ${same ? `size: ${first.rw}pt ${first.rh}pt;` : ''} }`;
    try { await window.api.print({}); } finally { area.replaceChildren(); urls.forEach((u) => URL.revokeObjectURL(u)); }
    return true;
  };

  ctx.print = () => {
    if (!ctx.S.loaded) { ctx.toast('Abra um PDF para imprimir.'); return; }
    const total = ctx.doc.pages.length;
    dialog({
      title: 'Imprimir',
      width: 400,
      body: h('div', { class: 'grid2', style: { gridTemplateColumns: '1fr' }, html: `
        <label><input type="radio" name="pr" value="all" checked> Todas as páginas (${total})</label>
        <label><input type="radio" name="pr" value="cur"> Página atual (${ctx.S.cur + 1})</label>
        <label><input type="radio" name="pr" value="range"> Páginas: <input type="text" id="prRange" placeholder="ex.: 1-3, 5" style="flex:1"></label>` }),
      buttons: [{ label: 'Cancelar', cancel: true }, { label: 'Imprimir', primary: true, run: (d) => {
        const m = d.$('input[name=pr]:checked').value;
        const pages = m === 'all' ? [...Array(total).keys()] : m === 'cur' ? [ctx.S.cur] : parseRange(d.$('#prRange').value, total);
        if (!pages.length) { ctx.toast('Intervalo de páginas inválido.'); return false; }
        ctx.printPages(pages).catch((e) => ctx.toast(`Não foi possível imprimir: ${e.message}`));
        return true;
      } }],
    });
  };
}
