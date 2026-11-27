// Modo PDF no processo principal: abrir/salvar/assinar PDFs, exportar, lista de recentes e biblioteca de assinaturas.
const { app, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
// o motor (pdf-lib, fontkit, forge...) só carrega quando o modo PDF faz a primeira operação
const engine = () => require('./engine');

const PDF = [{ name: 'Documentos PDF', extensions: ['pdf'] }];
const FILTERS = {
  pdf: PDF,
  image: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'] }],
  p12: [{ name: 'Certificado digital', extensions: ['p12', 'pfx'] }, { name: 'Todos os arquivos', extensions: ['*'] }],
};
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
const MAX_RECENT = 12;

module.exports = function register(ipcMain, getWin) {
  let lastDir = null; // pasta do último arquivo aberto/salvo

  const friendly = (e) => {
    if (e && (e.code === 'EBUSY' || e.code === 'EPERM')) return 'O arquivo está aberto em outro programa (feche-o e tente de novo).';
    if (e && e.code === 'ENOENT') return 'Arquivo não encontrado.';
    if (e && e.code === 'EACCES') return 'Sem permissão para acessar este arquivo ou pasta.';
    if (e && /Failed to parse PDF|No PDF header|Invalid PDF|Expected instance of/i.test(e.message || '')) return 'Este arquivo não é um PDF válido ou está corrompido.';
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

  // ---------- recentes ----------
  const recentList = () => {
    const list = readJson('pdf-recent.json', []);
    return (Array.isArray(list) ? list : []).filter((r) => r && r.path && fs.existsSync(r.path)).slice(0, MAX_RECENT);
  };
  const addRecent = (p) => {
    if (!p || !fs.existsSync(p)) return;
    const list = recentList().filter((r) => path.resolve(r.path).toLowerCase() !== path.resolve(p).toLowerCase());
    list.unshift({ path: p, name: path.basename(p) });
    writeJson('pdf-recent.json', list.slice(0, MAX_RECENT));
  };

  // ---------- arquivos ----------
  const toU8 = (buf) => new Uint8Array(buf); // cópia: sobrevive ao clone estruturado do Electron
  async function openPath(p) {
    const data = toU8(fs.readFileSync(p));
    remember(p); addRecent(p);
    return { name: path.basename(p, path.extname(p)), path: p, data };
  }
  const withExt = (p, ext) => (new RegExp(`\\.${ext}$`, 'i').test(p) ? p : `${p}.${ext}`);
  const safeName = (s) => String(s || 'Documento').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Documento';

  async function pickSave({ title, name, filters, dir }) {
    const { canceled, filePath } = await dialog.showSaveDialog(getWin(), { title, defaultPath: path.join(dir || defaultDir(), name), filters });
    return canceled || !filePath ? null : filePath;
  }
  async function pickDir(title) {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title, defaultPath: defaultDir(), properties: ['openDirectory', 'createDirectory'] });
    return canceled || !filePaths[0] ? null : filePaths[0];
  }

  handle('pdf:open', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), { title: 'Abrir PDF', defaultPath: defaultDir(), filters: [...PDF, { name: 'Todos os arquivos', extensions: ['*'] }], properties: ['openFile'] });
    if (canceled || !filePaths[0]) return null;
    return openPath(filePaths[0]);
  });
  handle('pdf:open-path', ({ path: p }) => openPath(p));

  handle('pdf:pick-files', async ({ title, kind, multi }) => {
    const k = FILTERS[kind] ? kind : 'pdf';
    const { canceled, filePaths } = await dialog.showOpenDialog(getWin(), {
      title: title || (k === 'pdf' ? 'Escolher PDF' : k === 'image' ? 'Escolher imagem' : 'Escolher certificado'),
      defaultPath: defaultDir(), filters: FILTERS[k], properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
    });
    if (canceled || !filePaths.length) return [];
    remember(filePaths[0]);
    return filePaths.map((f) => {
      const buf = fs.readFileSync(f);
      const ext = path.extname(f).slice(1).toLowerCase();
      return { name: path.basename(f), path: f, data: k === 'image' ? `data:${MIME[ext] || 'image/png'};base64,${buf.toString('base64')}` : toU8(buf) };
    });
  });

  handle('pdf:build', async ({ doc, options }) => new Uint8Array(await engine().buildPdf(doc, options)));

  handle('pdf:save', async ({ doc, options, saveAs, suggested }) => {
    const bytes = await engine().buildPdf(doc, options);
    let target = doc.path;
    if (process.env.SMOKE_SAVE_PDF) target = process.env.SMOKE_SAVE_PDF;
    else if (!target || saveAs) {
      target = await pickSave({ title: 'Salvar PDF', name: safeName(suggested || `${doc.name || 'Documento'}.pdf`), filters: PDF, dir: doc.path ? path.dirname(doc.path) : undefined });
      if (!target) return null;
      target = withExt(target, 'pdf');
    }
    fs.writeFileSync(target, bytes);
    remember(target); addRecent(target);
    return { path: target, name: path.basename(target, path.extname(target)) };
  });

  handle('pdf:extract', async ({ doc, pages, each, options }) => {
    const outs = await engine().extractPages(doc, pages, !!each, options);
    const base = safeName(doc.name);
    const paths = [];
    if (each && outs.length > 1) {
      const dir = process.env.SMOKE_SAVE_PDF ? path.dirname(process.env.SMOKE_SAVE_PDF) : await pickDir('Escolha a pasta para as páginas');
      if (!dir) return null;
      const idx = (pages && pages.length ? pages : doc.pages.map((_, i) => i));
      outs.forEach((b, i) => { const p = path.join(dir, `${base}-página-${idx[i] + 1}.pdf`); fs.writeFileSync(p, b); paths.push(p); });
    } else {
      let target = process.env.SMOKE_SAVE_PDF;
      if (!target) { target = await pickSave({ title: 'Extrair páginas', name: `${base}-extraído.pdf`, filters: PDF }); if (!target) return null; target = withExt(target, 'pdf'); }
      fs.writeFileSync(target, outs[0]);
      paths.push(target);
    }
    remember(paths[0]);
    return { paths };
  });

  handle('pdf:save-images', async ({ files }) => {
    if (!files || !files.length) throw new Error('Nenhuma imagem para salvar.');
    const dir = process.env.SMOKE_SAVE_PDF ? path.dirname(process.env.SMOKE_SAVE_PDF) : await pickDir('Escolha a pasta para as imagens');
    if (!dir) return null;
    let count = 0;
    for (const f of files) {
      const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(f.data || '');
      if (!m) continue;
      fs.writeFileSync(path.join(dir, safeName(f.name)), m[1] ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]), 'binary'));
      count++;
    }
    remember(path.join(dir, 'x'));
    return { dir, count };
  });

  handle('pdf:save-text', async ({ text, suggested }) => {
    let target = process.env.SMOKE_SAVE_PDF;
    if (!target) { target = await pickSave({ title: 'Salvar texto', name: safeName(suggested || 'Texto.txt'), filters: [{ name: 'Texto', extensions: ['txt'] }] }); if (!target) return null; target = withExt(target, 'txt'); }
    fs.writeFileSync(target, String(text == null ? '' : text), 'utf8');
    remember(target);
    return { path: target };
  });

  handle('pdf:export-docx', async ({ pages, suggested }) => {
    const buf = await engine().toDocx(pages, path.basename(suggested || '', '.docx'));
    let target = process.env.SMOKE_SAVE_PDF;
    if (!target) { target = await pickSave({ title: 'Exportar para Word', name: safeName(suggested || 'Documento.docx'), filters: [{ name: 'Documento do Word', extensions: ['docx'] }] }); if (!target) return null; target = withExt(target, 'docx'); }
    fs.writeFileSync(target, buf);
    remember(target);
    return { path: target };
  });

  handle('pdf:sign-digital', async (a) => {
    const bytes = await engine().signDigital(a);
    let target = a.doc && a.doc.path;
    if (process.env.SMOKE_SAVE_PDF) target = process.env.SMOKE_SAVE_PDF;
    else {
      target = await pickSave({ title: 'Salvar PDF assinado', name: safeName(a.suggested || `${(a.doc && a.doc.name) || 'Documento'}-assinado.pdf`), filters: PDF, dir: target ? path.dirname(target) : undefined });
      if (!target) return null;
      target = withExt(target, 'pdf');
    }
    fs.writeFileSync(target, bytes);
    remember(target); addRecent(target);
    return { path: target, name: path.basename(target, path.extname(target)) };
  });

  handle('pdf:verify', async ({ data }) => engine().verify(data));

  handle('pdf:signatures', async ({ set }) => {
    if (Array.isArray(set)) { writeJson('pdf-signatures.json', set); return set; }
    const l = readJson('pdf-signatures.json', []);
    return Array.isArray(l) ? l : [];
  });

  handle('pdf:recent', async ({ add }) => {
    if (add) addRecent(add);
    return recentList();
  });

  require('./ipc-compress')(ipcMain, getWin); // pdf:compress
};
