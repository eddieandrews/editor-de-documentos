// Visualizador de PDF (pdf.js) com zoom, posição preservada entre compilações e SyncTeX.
import * as pdfjs from 'pdfjs-dist';
import * as worker from 'pdfjs-dist/build/pdf.worker.mjs';

// o pdf.js roda sem worker separado (o arquivo do worker não carrega a partir de file://)
globalThis.pdfjsWorker = worker;

const CSS = 96 / 72; // pontos PDF -> px CSS

export function createPdfView(scroller, host, { onDblClick, onPage, onScale }) {
  let doc = null;
  let docTask = null;
  let pages = []; // { num, w, h (pt), el, canvas, rendered, task }
  let scale = 1;
  let mode = 'width';
  let loadId = 0;

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) render(pages[+e.target.dataset.i]);
  }, { root: scroller, rootMargin: '600px 0px' });

  function fitScale() {
    if (!pages.length) return 1;
    const avail = scroller.clientWidth - 30;
    const p = pages[0];
    if (mode === 'width') return Math.max(0.1, avail / (p.w * CSS));
    if (mode === 'page') return Math.max(0.1, Math.min(avail / (p.w * CSS), (scroller.clientHeight - 30) / (p.h * CSS)));
    return mode;
  }

  async function render(p) {
    if (!p || !doc || p.rendered === scale) return;
    const want = scale;
    p.rendered = want;
    try {
      p.task?.cancel();
      const page = await doc.getPage(p.num);
      const dpr = window.devicePixelRatio || 1;
      const vp = page.getViewport({ scale: want * CSS * dpr });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      p.task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp });
      await p.task.promise;
      if (p.rendered !== want) return;
      p.canvas?.remove();
      p.canvas = canvas;
      p.el.prepend(canvas);
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') p.rendered = 0;
    }
  }

  function layout() {
    for (const p of pages) {
      p.el.style.width = `${p.w * CSS * scale}px`;
      p.el.style.height = `${p.h * CSS * scale}px`;
    }
    for (const p of pages) {
      const r = p.el.getBoundingClientRect();
      const s = scroller.getBoundingClientRect();
      if (r.bottom > s.top - 600 && r.top < s.bottom + 600) render(p);
    }
  }

  // posição de leitura: página + fração dentro dela (para restaurar depois de recompilar/zoom)
  function position() {
    const top = scroller.scrollTop;
    for (const p of pages) {
      if (p.el.offsetTop + p.el.offsetHeight > top) return { i: pages.indexOf(p), frac: (top - p.el.offsetTop) / p.el.offsetHeight, left: scroller.scrollLeft / Math.max(1, scroller.scrollWidth) };
    }
    return { i: 0, frac: 0, left: 0 };
  }
  function restore(pos) {
    const p = pages[Math.min(pos.i, pages.length - 1)];
    if (!p) return;
    scroller.scrollTop = p.el.offsetTop + pos.frac * p.el.offsetHeight;
    scroller.scrollLeft = pos.left * scroller.scrollWidth;
  }

  function current() {
    const mid = scroller.scrollTop + scroller.clientHeight / 3;
    let n = 1;
    for (const p of pages) if (p.el.offsetTop <= mid) n = p.num;
    return n;
  }
  scroller.addEventListener('scroll', () => onPage(current(), pages.length), { passive: true });
  // reajusta "largura"/"página inteira" quando o painel muda de tamanho (no quadro seguinte, sem laço de layout)
  let resizeRaf = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => { if (typeof mode === 'string' && pages.length) { const pos = position(); setScale(mode, false); restore(pos); } });
  }).observe(scroller);

  function setScale(m, keep = true) {
    const pos = keep && position();
    mode = m;
    scale = fitScale();
    layout();
    if (pos) restore(pos);
    onScale(scale, mode);
  }

  host.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.pdfpage');
    if (!el) return;
    const r = el.getBoundingClientRect();
    const f = (r.width / (pages[+el.dataset.i].w * CSS * scale)) || 1; // zoom de página do Chromium
    onDblClick(+el.dataset.i + 1, (e.clientX - r.left) / f / (CSS * scale), (e.clientY - r.top) / f / (CSS * scale));
  });
  scroller.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setScale(Math.min(4, Math.max(0.25, scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1))));
  }, { passive: false });

  return {
    async load(data) {
      const id = ++loadId;
      const pos = pages.length ? position() : null;
      // no pdf.js 6 quem libera a memória é a tarefa de carregamento
      const nextTask = pdfjs.getDocument({ data, cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/', wasmUrl: 'pdfjs/wasm/', iccUrl: 'pdfjs/iccs/', isEvalSupported: false });
      const next = await nextTask.promise;
      if (id !== loadId) { nextTask.destroy(); return; }
      const sizes = [];
      for (let i = 1; i <= next.numPages; i++) {
        const vp = (await next.getPage(i)).getViewport({ scale: 1 });
        sizes.push([vp.width, vp.height]);
      }
      if (id !== loadId) { nextTask.destroy(); return; }
      const old = docTask;
      doc = next;
      docTask = nextTask;
      io.disconnect();
      host.innerHTML = '';
      pages = sizes.map(([w, h], i) => {
        const el = document.createElement('div');
        el.className = 'pdfpage';
        el.dataset.i = String(i);
        el.classList.toggle('portrait', h > w * 1.1); // marca da metade (modo Apresentação)
        host.appendChild(el);
        io.observe(el);
        return { num: i + 1, w, h, el, rendered: 0 };
      });
      scale = fitScale();
      layout();
      if (pos) restore(pos);
      onScale(scale, mode);
      onPage(current(), pages.length);
      old?.destroy();
    },
    clear() { loadId++; io.disconnect(); host.innerHTML = ''; pages = []; docTask?.destroy(); doc = null; docTask = null; onPage(0, 0); },
    // ponto (em pt) no centro da área visível, para o "PDF → Código"
    centerPoint() {
      if (!pages.length) return null;
      const s = scroller.getBoundingClientRect();
      const cx = s.left + s.width / 2;
      const cy = s.top + s.height / 2;
      for (const p of pages) {
        const r = p.el.getBoundingClientRect();
        if (cy >= r.top && cy <= r.bottom) {
          const k = (r.width / p.w) || 1;
          return { page: p.num, x: Math.min(Math.max(cx - r.left, 0), r.width) / k, y: (cy - r.top) / k };
        }
      }
      return null;
    },
    setScale,
    zoomBy(f) { setScale(Math.min(4, Math.max(0.25, Math.round(scale * f * 100) / 100))); },
    get scale() { return scale; },
    get mode() { return mode; },
    get pageCount() { return pages.length; },
    // mostra no PDF o ponto vindo do SyncTeX (código -> PDF)
    show({ page, box }) {
      const p = pages[page - 1];
      if (!p) return;
      const k = CSS * scale;
      scroller.scrollTop = p.el.offsetTop + box.top * k - scroller.clientHeight / 3;
      const mark = document.createElement('div');
      mark.className = 'sync-mark';
      Object.assign(mark.style, { left: `${box.left * k - 4}px`, top: `${box.top * k - 3}px`, width: `${box.w * k + 8}px`, height: `${box.h * k + 6}px` });
      p.el.appendChild(mark);
      setTimeout(() => mark.remove(), 2600);
    },
  };
}
