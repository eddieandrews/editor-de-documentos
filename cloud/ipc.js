// Nuvem: trabalha junto com o Google Drive para computador (ou o OneDrive), que sincroniza uma pasta
// local com a nuvem. Aqui: achar essa pasta, gerar o PDF ao lado do arquivo salvo e perceber quando o
// arquivo mudou por fora (veio da nuvem) para a janela recarregar.
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const APP_DIR = 'Editor de Documentos';
const TEXT = /\.(tex|bib|sty|cls|bst|txt|md|csv|tikz|cfg|def|ist)$/i;

module.exports = function register(ipcMain, getWin, { pdfOptions }) {
  const store = path.join(app.getPath('userData'), 'cloud.json');
  const prefs = () => { try { return { pdf: 'cloud', latexNew: false, ...JSON.parse(fs.readFileSync(store, 'utf8')) }; } catch { return { pdf: 'cloud', latexNew: false }; } };
  const savePrefs = (p) => fs.writeFileSync(store, JSON.stringify({ ...prefs(), ...p }, null, 2));

  // ---------- pastas sincronizadas ----------
  let cache = null; let cacheAt = 0;
  function clouds() {
    if (cache && Date.now() - cacheAt < 15000) return cache;
    const out = [];
    if (process.env.SMOKE_CLOUD_DIR) out.push({ kind: 'google', label: 'Google Drive', root: process.env.SMOKE_CLOUD_DIR });
    // Google Drive para computador: uma unidade (G:, H:...) com "Meu Drive" / "My Drive"
    for (let c = 68; c <= 90 && !process.env.SMOKE_CLOUD_DIR && process.platform === 'win32'; c++) {
      const letter = String.fromCharCode(c);
      for (const name of ['Meu Drive', 'My Drive']) {
        const p = `${letter}:\\${name}`;
        try { if (fs.statSync(p).isDirectory()) out.push({ kind: 'google', label: 'Google Drive', root: p }); } catch { /* não existe */ }
      }
    }
    // modo "espelhar arquivos": pasta dentro do usuário
    for (const name of process.platform === 'win32' ? ['Meu Drive', 'My Drive'] : ['Meu Drive', 'My Drive', 'Google Drive', 'GoogleDrive']) {
      const p = path.join(app.getPath('home'), name);
      try { if (fs.statSync(p).isDirectory()) out.push({ kind: 'google', label: 'Google Drive', root: p }); } catch { /* não existe */ }
    }
    const od = process.env.OneDrive || path.join(app.getPath('home'), 'OneDrive');
    if (!process.env.SMOKE_CLOUD_DIR) { try { if (fs.statSync(od).isDirectory()) out.push({ kind: 'onedrive', label: 'OneDrive', root: od }); } catch { /* não existe */ } }
    cache = out; cacheAt = Date.now();
    return out;
  }
  const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const where = (p) => (p ? clouds().find((c) => norm(p).startsWith(norm(c.root) + path.sep) || norm(p) === norm(c.root)) || null : null);
  const main = () => clouds().find((c) => c.kind === 'google') || clouds()[0] || null;
  function appFolder(sub = '') {
    const c = main();
    if (!c) return null;
    const dir = path.join(c.root, APP_DIR, sub);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  // projetos LaTeX novos podem nascer na nuvem
  global.__cloudProjectsDir = () => (prefs().latexNew ? appFolder('Projetos LaTeX') : null);

  const handle = (ch, fn) => ipcMain.handle(ch, async (_e, arg) => {
    try { return { ok: true, value: await fn(arg || {}) }; } catch (e) { return { ok: false, error: e.message || String(e) }; }
  });
  handle('cloud:status', ({ path: p }) => {
    const c = where(p);
    return { clouds: clouds(), main: main(), prefs: prefs(), here: c ? c.label : null, folder: main() ? path.join(main().root, APP_DIR) : null };
  });
  handle('cloud:prefs', ({ patch }) => { savePrefs(patch); return prefs(); });
  handle('cloud:folder', ({ sub }) => appFolder(sub || ''));
  handle('cloud:open-folder', () => { const f = appFolder(); if (!f) throw new Error('Nenhuma pasta do Google Drive ou do OneDrive foi encontrada.'); return shell.openPath(f); });
  handle('cloud:install-help', () => shell.openExternal('https://www.google.com/intl/pt-BR/drive/download/'));
  // gera o PDF? ("cloud" = só quando o arquivo está na pasta da nuvem)
  handle('cloud:want-pdf', ({ path: p }) => { const m = prefs().pdf; return m === 'always' || (m === 'cloud' && !!where(p)); });

  // PDF ao lado do arquivo: imprime a janela (Documentos/Planilhas) ou copia o PDF compilado (LaTeX)
  handle('cloud:pdf', async ({ target, from }) => {
    if (!target) throw new Error('Sem destino para o PDF.');
    if (from) fs.copyFileSync(from, target);
    else fs.writeFileSync(target, await getWin().webContents.printToPDF(pdfOptions()));
    markOwn(target);
    return target;
  });

  // ---------- perceber mudanças vindas da nuvem ----------
  const own = new Map(); // caminho -> mtime da última gravação feita por este app
  function markOwn(p) { try { own.set(norm(p), fs.statSync(p).mtimeMs); } catch { /* sumiu */ } }
  handle('cloud:mark-own', ({ path: p }) => { markOwn(p); return true; });
  let watched = null;
  function unwatch() { if (watched) { fs.unwatchFile(watched); watched = null; } }
  handle('cloud:watch', ({ path: p }) => {
    unwatch();
    if (!p || !fs.existsSync(p)) return false;
    watched = p;
    markOwn(p);
    // consulta a cada 2 s (o Google Drive nem sempre avisa mudanças pelo sistema)
    fs.watchFile(p, { interval: 2000 }, (cur, prev) => {
      if (cur.mtimeMs === prev.mtimeMs || !cur.mtimeMs) return;
      setTimeout(() => {
        let m = 0;
        try { m = fs.statSync(p).mtimeMs; } catch { return; }
        if (own.get(norm(p)) === m) return; // fomos nós que gravamos
        own.set(norm(p), m);
        const w = getWin();
        if (w && !w.isDestroyed()) w.webContents.send('file-changed', { path: p, mtime: m });
      }, 1200);
    });
    return true;
  });
  handle('cloud:unwatch', () => { unwatch(); return true; });

  // LaTeX: fotografia das datas dos arquivos de texto do projeto (a janela compara de tempos em tempos)
  handle('cloud:scan', ({ root }) => {
    const out = {};
    const walk = (dir, rel) => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (d.name === '.saida-latex' || d.name === '.git' || d.name === 'node_modules') continue;
        const r = rel ? `${rel}/${d.name}` : d.name;
        if (d.isDirectory()) walk(path.join(dir, d.name), r);
        else if (TEXT.test(d.name)) { try { out[r] = fs.statSync(path.join(dir, d.name)).mtimeMs; } catch { /* sumiu */ } }
      }
    };
    walk(root, '');
    return out;
  });
  // copia um projeto LaTeX para a pasta da nuvem (sem os arquivos auxiliares da compilação)
  handle('cloud:copy-project', ({ root }) => {
    const base = appFolder('Projetos LaTeX');
    if (!base) throw new Error('Nenhuma pasta do Google Drive ou do OneDrive foi encontrada. Instale o Google Drive para computador.');
    const name = path.basename(root);
    let dest = path.join(base, name);
    for (let i = 2; fs.existsSync(dest); i++) dest = path.join(base, `${name} (${i})`);
    fs.cpSync(root, dest, { recursive: true, filter: (src) => !/[\\/]\.saida-latex([\\/]|$)/.test(src) });
    return dest;
  });

  return { markOwn, where, clouds };
};
