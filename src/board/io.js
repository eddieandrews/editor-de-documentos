// Entrada e saída do Quadro branco: arquivos .quadro, imagens, colar, arrastar e soltar, PDF e exportações.
import * as M from './model.js';
import { dialog, alertBox, esc } from '../menu.js';
import { openFormulaDialog } from '../formula/editor.js';
import { renderFramePng, textBoxHeight } from './render.js';

const blobToDataURL = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

// carrega a imagem e a reduz se for enorme (mantém o arquivo .quadro leve)
export async function prepImage(src) {
  const url = typeof src === 'string' ? src : await blobToDataURL(src);
  const img = new Image();
  img.src = url;
  await img.decode();
  let w = img.naturalWidth || 300, h = img.naturalHeight || 300;
  const mime = (/^data:([^;,]+)/.exec(url) || [])[1] || 'image/png';
  if (Math.max(w, h) <= 2400 && url.length <= 6e6) return { url, w, h };
  const s = Math.min(1, 2400 / Math.max(w, h));
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * s); cv.height = Math.round(h * s);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  const keepAlpha = /png|webp|gif|svg/.test(mime);
  return { url: keepAlpha ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.9), w: cv.width, h: cv.height };
}

export function installIO(B, { toast, stage }) {
  const call = (ch, arg) => window.api.call(ch, arg);
  B.call = call;
  const baseName = (p) => String(p || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');

  // ---------- inserir imagens ----------
  B.insertImages = async (list, at) => {
    const items = [];
    const [cx, cy] = at || B.viewCenter();
    const v = B.view();
    const maxSide = Math.max(160, Math.min(560, Math.min(B.W, B.H) / v.z * 0.6));
    let k = 0;
    for (const src of list) {
      let p;
      try { p = await prepImage(src); } catch { toast('Não foi possível ler uma das imagens.'); continue; }
      const s = Math.min(1, maxSide / Math.max(p.w, p.h));
      const w = Math.max(24, p.w * s), h = Math.max(24, p.h * s);
      const id = B.addAsset(p.url);
      items.push(M.makeImage(cx - w / 2 + k * 32, cy - h / 2 + k * 32, w, h, id));
      k++;
    }
    if (!items.length) return [];
    B.addItems(items, { label: 'Inserir imagem' });
    if (B.tool !== 'select') B.setTool('select');
    return items;
  };
  B.pickImages = async () => {
    const r = await call('board:pick-image', { multi: true });
    if (!r.ok) { alertBox('Inserir imagem', r.error); return; }
    if (r.value.length) await B.insertImages(r.value.map((f) => f.data));
  };

  // ---------- fórmula LaTeX (imagem com a fonte em item.latex; duplo clique reabre) ----------
  B.insertFormula = async (item) => {
    const r = await openFormulaDialog(item?.latex || {});
    if (!r) return null;
    const asset = B.addAsset(r.png);
    const latex = { latex: r.latex, display: r.display, color: r.color, size: r.size };
    if (item) {
      const k = item.latexW ? item.w / item.latexW : 1;
      const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
      Object.assign(item, { asset, w: r.width * k, h: r.height * k, latex, latexW: r.width });
      item.x = cx - item.w / 2; item.y = cy - item.h / 2;
      B.commit('Editar fórmula'); B.invalidate();
      return item;
    }
    const [cx, cy] = B.viewCenter();
    const it = { ...M.makeImage(cx - r.width / 2, cy - r.height / 2, r.width, r.height, asset, 'Fórmula'), latex, latexW: r.width };
    B.addItems([it], { label: 'Inserir fórmula' });
    if (B.tool !== 'select') B.setTool('select');
    return it;
  };

  // ---------- texto ----------
  B.insertText = (text, at) => {
    text = String(text || '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
    if (!text.trim()) return null;
    const [cx, cy] = at || B.viewCenter();
    let it;
    if (text.length <= 160 && text.split('\n').length <= 5) {
      it = M.makeNote(cx - 105, cy - 105, B.noteColor, text);
    } else {
      it = M.makeText(cx - 220, cy - 60, 440, { text, color: B.text.color, fs: 22 });
      it.h = textBoxHeight(it);
    }
    B.addItems([it], { label: 'Colar texto' });
    return it;
  };

  // ---------- colar ----------
  B.copyEvent = (e, cut) => {
    if (!B.sel.size) return false;
    B.copySel();
    const texts = B.selItems().filter((i) => i.text).map((i) => i.text).join('\n');
    B.clip.text = `${texts}​`;
    e.clipboardData.setData('text/plain', B.clip.text);
    e.preventDefault();
    if (cut) B.deleteSel();
    toast(cut ? 'Recortado' : 'Copiado');
    return true;
  };
  B.pasteEvent = async (e) => {
    const cd = e.clipboardData;
    if (!cd) return;
    const files = [...cd.items].filter((i) => i.kind === 'file' && /^image\//.test(i.type)).map((i) => i.getAsFile()).filter(Boolean);
    const text = cd.getData('text/plain');
    e.preventDefault();
    if (files.length) { await B.insertImages(files); toast(files.length > 1 ? `${files.length} imagens coladas` : 'Imagem colada'); return; }
    if (B.clip && text === B.clip.text) { B.pasteClip(); return; }
    if (text && text.trim()) { B.insertText(text); return; }
    if (B.clip) B.pasteClip();
  };
  document.addEventListener('copy', (e) => { if (!B.isEditing() && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) B.copyEvent(e, false); });
  document.addEventListener('cut', (e) => { if (!B.isEditing() && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) B.copyEvent(e, true); });
  document.addEventListener('paste', (e) => { if (!B.isEditing() && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) B.pasteEvent(e); });

  // ---------- arrastar e soltar ----------
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].some((t) => t === 'Files' || t === 'text/plain');
  stage.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; document.body.classList.add('dropping'); } });
  stage.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dropping'); });
  stage.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  stage.addEventListener('drop', async (e) => {
    e.preventDefault(); depth = 0; document.body.classList.remove('dropping');
    const r = stage.getBoundingClientRect();
    const at = B.toWorld(e.clientX - r.left, e.clientY - r.top);
    const files = [...(e.dataTransfer.files || [])];
    const imgs = files.filter((f) => /^image\//.test(f.type));
    const quadro = files.find((f) => /\.quadro$/i.test(f.name));
    const pdf = files.find((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (quadro) { const p = window.api.pathForFile(quadro); if (p) B.openPath(p); return; }
    if (pdf) { await B.importPdfBytes(new Uint8Array(await pdf.arrayBuffer()), baseName(pdf.name)); }
    if (imgs.length) { await B.insertImages(imgs, at); return; }
    const txt = files.find((f) => /\.(txt|md)$/i.test(f.name));
    if (txt) { B.insertText(await txt.text(), at); return; }
    const t = e.dataTransfer.getData('text/plain');
    if (!files.length && t) B.insertText(t, at);
  });

  // ---------- PDF como fundo ----------
  B.importPdfBytes = async (bytes, name) => {
    let pdf, task;
    try {
      const { pdfjs } = await import('../pdf/pdfjs.js');
      task = pdfjs.getDocument({ data: bytes.slice(), cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/', wasmUrl: 'pdfjs/wasm/', iccUrl: 'pdfjs/iccs/', isEvalSupported: false });
      pdf = await task.promise;
    } catch (e) { alertBox('Inserir PDF', /password/i.test(String(e.message)) ? 'Este PDF está protegido por senha.' : 'Não foi possível abrir este PDF.'); return 0; }
    const n = Math.min(pdf.numPages, 60);
    if (pdf.numPages > n) toast(`Só as primeiras ${n} páginas foram inseridas.`);
    const frames = [];
    for (let i = 1; i <= n; i++) {
      toast(`Inserindo página ${i} de ${n}…`, 900);
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const s = Math.min(2, 1700 / Math.max(base.width, base.height));
      const vp = page.getViewport({ scale: s });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const c = cv.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: c, viewport: vp }).promise;
      const id = B.addAsset(cv.toDataURL('image/jpeg', 0.9));
      const k = 1100 / Math.max(base.width, base.height);
      const w = base.width * k, h = base.height * k;
      const img = M.makeImage(-w / 2, -h / 2, w, h, id, `${name || 'PDF'} p.${i}`);
      img.lock = true;
      frames.push(img);
      page.cleanup();
    }
    try { await task.destroy(); } catch { /* já liberado */ }
    // a primeira página vai para o quadro atual se estiver vazio
    const start = B.items().length === 0 ? B.fi : B.fi + 1;
    frames.forEach((img, k) => {
      if (k === 0 && B.items().length === 0) B.items().push(img);
      else { const f = M.newFrame('white'); f.items = [img]; B.doc.frames.splice(start + k, 0, f); }
    });
    B.fi = start; B.sel = new Set();
    B.commit('Inserir PDF'); B.emit('frame'); B.emit('sel');
    B.fit();
    toast(`${n} página${n > 1 ? 's' : ''} inserida${n > 1 ? 's' : ''} como fundo (travadas)`);
    return n;
  };
  B.pickPdf = async () => {
    const r = await call('board:pick-pdf');
    if (!r.ok) { alertBox('Inserir PDF', r.error); return; }
    if (r.value) await B.importPdfBytes(r.value.data, r.value.name);
  };

  // ---------- arquivos ----------
  B.confirmDiscard = () => new Promise((res) => {
    if (!B.dirty) { res(true); return; }
    let decided = false;
    const d = dialog({
      title: 'Quadro branco', width: 420,
      body: `<div style="line-height:1.5">Deseja salvar as alterações em <b>${esc(B.doc.name)}</b>?</div>`,
      buttons: [
        { label: 'Salvar', primary: true, run: () => { decided = true; B.save(false).then((r) => res(!!r)); } },
        { label: 'Não salvar', run: () => { decided = true; res(true); } },
        { label: 'Cancelar', cancel: true, run: () => { decided = true; res(false); } },
      ],
    });
    // fechar pelo X também é cancelar (senão a promessa ficaria pendente para sempre)
    const layer = document.getElementById('layer');
    new MutationObserver((_m, ob) => { if (!d.el.isConnected) { ob.disconnect(); if (!decided) res(false); } }).observe(layer, { childList: true, subtree: true });
  });
  B.save = async (saveAs) => {
    B.cancelEdit();
    B.pruneAssets();
    const r = await call('board:save', { doc: { name: B.doc.name, frames: B.doc.frames, assets: B.doc.assets }, path: B.path, saveAs, suggested: B.doc.name });
    if (!r.ok) { alertBox('Salvar quadro', r.error); return null; }
    if (!r.value) return null;
    B.path = r.value.path;
    B.doc.name = r.value.name;
    B.setDirty(false);
    B.emit('meta');
    toast(`Salvo: ${r.value.name}`);
    return r.value;
  };
  const normalize = (doc) => {
    doc.assets = doc.assets || {};
    doc.frames = (doc.frames || []).map((f) => {
      const o = { id: f.id || M.uid(), bg: M.BGS.some((b) => b.id === f.bg) ? f.bg : 'white', items: (f.items || []).filter((i) => i && i.t && Number.isFinite(i.x ?? 0)) };
      if (f.fmt && f.fmt.w > 0 && f.fmt.h > 0) o.fmt = { id: M.FORMATS.some((x) => x.id === f.fmt.id) ? f.fmt.id : 'custom', w: Math.min(6000, Math.round(f.fmt.w)), h: Math.min(6000, Math.round(f.fmt.h)) };
      if (f.mold && M.MOLDS.some((m) => m.id === f.mold)) o.mold = f.mold;
      return o;
    });
    if (!doc.frames.length) doc.frames = [M.newFrame()];
    for (const f of doc.frames) for (const i of f.items) { i.id = i.id || M.uid(); i.r = i.r || 0; if (i.w == null) i.w = 1; if (i.h == null) i.h = 1; if (i.x == null) i.x = 0; if (i.y == null) i.y = 0; }
    return doc;
  };
  const applyOpened = (v) => { B.load(normalize(v.doc), v.path, v.name); B.fit(); toast(`Aberto: ${v.name}`); };
  B.openDialog = async () => {
    if (!(await B.confirmDiscard())) return;
    const r = await call('board:open');
    if (!r.ok) { alertBox('Abrir quadro', r.error); return; }
    if (r.value) applyOpened(r.value);
  };
  B.openPath = async (p) => {
    if (!(await B.confirmDiscard())) return;
    const r = await call('board:open-path', { path: p });
    if (!r.ok) { alertBox('Abrir quadro', r.error); return; }
    applyOpened(r.value);
  };
  B.newBoard = async () => {
    if (!(await B.confirmDiscard())) return;
    B.load(M.newDoc(), null);
    B.emit('meta');
  };

  // ---------- exportações ----------
  B.exportPng = async () => {
    B.cancelEdit();
    const img = await renderFramePng(B.doc, B.frame(), { scale: 2 });
    const r = await call('board:export-png', { data: img.data, suggested: B.doc.name });
    if (!r.ok) { alertBox('Exportar PNG', r.error); return null; }
    if (r.value) toast(`PNG salvo: ${r.value.path.split(/[\\/]/).pop()}`);
    return r.value;
  };
  B.exportPdf = async () => {
    B.cancelEdit();
    const pages = [];
    for (const f of B.doc.frames) { const img = await renderFramePng(B.doc, f, { scale: 1.5, maxSide: 4200 }); pages.push({ data: img.data, w: img.lw, h: img.lh }); }
    const r = await call('board:export-pdf', { pages, suggested: B.doc.name });
    if (!r.ok) { alertBox('Exportar PDF', r.error); return null; }
    if (r.value) toast(`PDF salvo: ${r.value.path.split(/[\\/]/).pop()} (${r.value.pages} páginas)`);
    return r.value;
  };
}
