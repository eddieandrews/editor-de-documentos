// Modo Quadro branco no processo principal: abrir/salvar arquivos .quadro (zip com quadro.json + imagens),
// recentes, escolher imagens/PDF, exportar PNG e PDF, tela cheia da apresentação.
const { app, dialog } = require('electron');
const fs = require('fs');
const path = require('path');

const QUADRO = [{ name: 'Quadro branco', extensions: ['quadro'] }];
const IMG = [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'] }];
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
const MAX_RECENT = 12;

module.exports = function register(ipcMain, getWin) {
  let lastDir = null;

  const friendly = (e) => {
    if (e && (e.code === 'EBUSY' || e.code === 'EPERM')) return 'O arquivo está aberto em outro programa (feche-o e tente de novo).';
    if (e && e.code === 'ENOENT') return 'Arquivo não encontrado.';
    if (e && e.code === 'EACCES') return 'Sem permissão para acessar este arquivo ou pasta.';
    return (e && e.message) || String(e);
  };
  const handle = (ch, fn) => ipcMain.handle(ch, async (_e, arg) => {
    try { return { ok: true, value: await fn(arg || {}) }; } catch (e) { return { ok: false, error: friendly(e) }; }
  });

  const dataDir = () => { try { return app.getPath('userData'); } catch { return process.cwd(); } };
  const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(path.join(dataDir(), f), 'utf8')); } catch { return dflt; } };
  const writeJson = (f, v) => { try { fs.mkdirSync(dataDir(), { recursive: true }); fs.writeFileSync(path.join(dataDir(), f), JSON.stringify(v)); } catch { /* sem persistência */ } };
  const defaultDir = (p) => lastDir || (p ? path.dirname(p) : app.getPath('documents'));
  const remember = (p) => { if (p) lastDir = path.dirname(p); };
  const withExt = (p, ext) => (new RegExp(`\\.${ext}$`, 'i').test(p) ? p : `${p}.${ext}`);
  const safeName = (s) => String(s || 'Quadro').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Quadro';

  // ---------- recentes ----------
  const recentList = () => {
    const list = readJson('board-recent.json', []);
    return (Array.isArray(list) ? list : []).filter((r) => r && r.path && fs.existsSync(r.path)).slice(0, MAX_RECENT);
  };
  const addRecent = (p) => {
    if (!p || !fs.existsSync(p)) return;
    const list = recentList().filter((r) => path.resolve(r.path).toLowerCase() !== path.resolve(p).toLowerCase());
    list.unshift({ path: p, name: path.basename(p) });
    writeJson('board-recent.json', list.slice(0, MAX_RECENT));
  };

  // ---------- formato .quadro ----------
  // zip: quadro.json ({ app, v, name, frames, assets: { id: mime } }) e assets/<id>.<ext> com os bytes das imagens.
  // Também lê .quadro em JSON puro (imagens como data URL em "assetsData").
  async function pack(doc) {
    const JSZip = require('jszip');
    const zip = new JSZip();
    const meta = {};
    const assets = doc.assets || {};
    for (const [id, url] of Object.entries(assets)) {
      const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(url || '');
      if (!m) continue;
      const mime = m[1] || 'image/png';
      meta[id] = mime;
      zip.file(`assets/${id}.${EXT[mime] || 'bin'}`, m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'binary'));
    }
    zip.file('quadro.json', JSON.stringify({ app: 'quadro-branco', v: 1, name: doc.name, frames: doc.frames, assets: meta }));
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  }
  async function unpack(buf) {
    const doc = { name: 'Quadro', frames: [], assets: {} };
    if (buf[0] === 0x50 && buf[1] === 0x4b) {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(buf);
      const f = zip.file('quadro.json');
      if (!f) throw new Error('Este arquivo não é um quadro branco válido.');
      const j = JSON.parse(await f.async('string'));
      Object.assign(doc, { name: j.name || doc.name, frames: j.frames || [] });
      for (const [id, mime] of Object.entries(j.assets || {})) {
        const a = zip.file(`assets/${id}.${EXT[mime] || 'bin'}`);
        if (a) doc.assets[id] = `data:${mime};base64,${(await a.async('nodebuffer')).toString('base64')}`;
      }
    } else {
      let j;
      try { j = JSON.parse(buf.toString('utf8')); } catch { throw new Error('Este arquivo não é um quadro branco válido.'); }
      Object.assign(doc, { name: j.name || doc.name, frames: j.frames || [], assets: j.assetsData || j.assets || {} });
    }
    if (!Array.isArray(doc.frames) || !doc.frames.length) throw new Error('O quadro não tem nenhuma página.');
    return doc;
  }

  async function openPath(p) {
    const doc = await unpack(fs.readFileSync(p));
    remember(p); addRecent(p);
    return { path: p, name: path.basename(p, path.extname(p)), doc };
  }
  async function pickSave({ title, name, filters }) {
    const { canceled, filePath } = await dialog.showSaveDialog(getWin(), { title, defaultPath: path.join(defaultDir(), name), filters });
    return canceled || !filePath ? null : filePath;
  }

  handle('board:open', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title: 'Abrir quadro', defaultPath: defaultDir(), filters: [...QUADRO, { name: 'Todos os arquivos', extensions: ['*'] }], properties: ['openFile'] });
    if (canceled || !filePaths[0]) return null;
    return openPath(filePaths[0]);
  });
  handle('board:open-path', ({ path: p }) => openPath(p));
  handle('board:recent', ({ add }) => { if (add) addRecent(add); return recentList(); });

  handle('board:save', async ({ doc, path: cur, saveAs, suggested }) => {
    const bytes = await pack(doc);
    let target = cur;
    if (process.env.SMOKE_SAVE_BOARD) target = process.env.SMOKE_SAVE_BOARD;
    else if (!target || saveAs) {
      target = await pickSave({ title: 'Salvar quadro', name: safeName(suggested || doc.name) + '.quadro', filters: QUADRO });
      if (!target) return null;
      target = withExt(target, 'quadro');
    }
    fs.writeFileSync(target, bytes);
    remember(target); addRecent(target);
    return { path: target, name: path.basename(target, path.extname(target)) };
  });

  handle('board:pick-image', async ({ multi }) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title: 'Inserir imagem', defaultPath: defaultDir(), filters: IMG, properties: multi ? ['openFile', 'multiSelections'] : ['openFile'] });
    if (canceled || !filePaths.length) return [];
    remember(filePaths[0]);
    return filePaths.map((f) => ({ name: path.basename(f), data: `data:${MIME[path.extname(f).slice(1).toLowerCase()] || 'image/png'};base64,${fs.readFileSync(f).toString('base64')}` }));
  });
  handle('board:pick-pdf', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title: 'Inserir páginas de um PDF', defaultPath: defaultDir(), filters: [{ name: 'Documentos PDF', extensions: ['pdf'] }], properties: ['openFile'] });
    if (canceled || !filePaths[0]) return null;
    remember(filePaths[0]);
    return { name: path.basename(filePaths[0], '.pdf'), data: new Uint8Array(fs.readFileSync(filePaths[0])) };
  });

  const outDir = () => process.env.SMOKE_BOARD_OUT || null;
  const decode = (url) => { const m = /^data:[^;,]*;base64,(.*)$/s.exec(url || ''); if (!m) throw new Error('Imagem inválida.'); return Buffer.from(m[1], 'base64'); };

  handle('board:export-png', async ({ data, suggested }) => {
    const bytes = decode(data);
    let target;
    if (outDir()) { fs.mkdirSync(outDir(), { recursive: true }); target = path.join(outDir(), 'quadro.png'); }
    else { target = await pickSave({ title: 'Exportar como PNG', name: safeName(suggested) + '.png', filters: [{ name: 'Imagem PNG', extensions: ['png'] }] }); if (!target) return null; target = withExt(target, 'png'); }
    fs.writeFileSync(target, bytes);
    remember(target);
    return { path: target };
  });

  handle('board:export-pdf', async ({ pages, suggested }) => {
    if (!pages || !pages.length) throw new Error('Não há quadros para exportar.');
    const { PDFDocument } = require('pdf-lib');
    const pdf = await PDFDocument.create();
    for (const p of pages) {
      const img = await pdf.embedPng(decode(p.data));
      const k = Math.min(1, 1800 / Math.max(p.w, p.h)) * 0.75; // px da tela -> pontos
      const page = pdf.addPage([p.w * k, p.h * k]);
      page.drawImage(img, { x: 0, y: 0, width: p.w * k, height: p.h * k });
    }
    pdf.setTitle(String(suggested || 'Quadro'));
    pdf.setCreator('Editor de Documentos - Quadro branco');
    const bytes = await pdf.save();
    let target;
    if (outDir()) { fs.mkdirSync(outDir(), { recursive: true }); target = path.join(outDir(), 'quadro.pdf'); }
    else { target = await pickSave({ title: 'Exportar todos os quadros como PDF', name: safeName(suggested) + '.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] }); if (!target) return null; target = withExt(target, 'pdf'); }
    fs.writeFileSync(target, bytes);
    remember(target);
    return { path: target, pages: pages.length };
  });

  // apresentação em tela cheia (a interface do quadro se esconde sozinha)
  handle('board:fullscreen', ({ on }) => { const w = getWin(); if (w) w.setFullScreen(!!on); return true; });
};
