// Canais "start:*" da tela de projetos: metadados de arquivos, mostrar na pasta, Lixeira,
// lista de projetos LaTeX (recentes + pasta Projetos LaTeX) e remoção de recentes dos modos PDF/Quadro/LaTeX.
// (Recentes de Documentos/Planilhas/Apresentações ficam no localStorage e são tratados na própria tela.)
const { app, shell } = require('electron');
const fs = require('fs');
const path = require('path');

module.exports = function register(ipcMain, getWin) {
  const handle = (ch, fn) => ipcMain.handle(ch, async (_e, arg) => {
    try { return { ok: true, value: await fn(arg || {}) }; } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
  });
  const dataDir = () => app.getPath('userData');
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(dataDir(), f), 'utf8')); } catch { return d; } };
  const writeJson = (f, v, pretty) => fs.writeFileSync(path.join(dataDir(), f), JSON.stringify(v, null, pretty ? 2 : 0));
  const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  const projectsDir = () => process.env.SMOKE_LATEX_DIR || global.__cloudProjectsDir?.() || path.join(app.getPath('documents'), 'Projetos LaTeX');
  const hasTex = (d) => { try { return fs.statSync(d).isDirectory() && fs.readdirSync(d).some((f) => /\.tex$/i.test(f)); } catch { return false; } };
  const lastModified = (dir) => {
    // data do arquivo mais recente da pasta (um nível), sem descer em subpastas grandes
    let t = 0;
    try {
      t = fs.statSync(dir).mtimeMs;
      for (const f of fs.readdirSync(dir)) { try { const s = fs.statSync(path.join(dir, f)); if (s.isFile()) t = Math.max(t, s.mtimeMs); } catch { /* ignora */ } }
    } catch { /* ignora */ }
    return t;
  };

  handle('start:stat', ({ paths }) => (paths || []).map((p) => {
    try { const s = fs.statSync(p); return { path: p, name: path.basename(p), dir: path.dirname(p), mtime: s.mtimeMs, size: s.size, exists: true }; } catch { return { path: p, name: path.basename(p), dir: path.dirname(p), exists: false }; }
  }));
  handle('start:reveal', ({ path: p }) => {
    if (!p || !fs.existsSync(p)) throw new Error('Arquivo não encontrado.');
    if (fs.statSync(p).isDirectory()) shell.openPath(p); else shell.showItemInFolder(p);
    return true;
  });
  handle('start:trash', async ({ path: p }) => { if (!p || !fs.existsSync(p)) throw new Error('Arquivo não encontrado.'); await shell.trashItem(path.resolve(p)); return true; });

  // PDF / Quadro / LaTeX: tira da lista de recentes
  const forget = (tool, p) => {
    if (tool === 'pdf' || tool === 'board') {
      const f = `${tool}-recent.json`;
      const list = readJson(f, []);
      writeJson(f, (Array.isArray(list) ? list : []).filter((r) => !(r && r.path && same(r.path, p))));
    } else if (tool === 'latex') {
      const d = readJson('latex.json', { recent: [], projects: {} });
      d.recent = (d.recent || []).filter((r) => !same(r.root, p));
      writeJson('latex.json', d, true);
    }
  };
  handle('start:forget', ({ tool, path: p }) => { forget(tool, p); return true; });

  // Projetos LaTeX: recentes + pastas de "Documentos\Projetos LaTeX" que tenham .tex
  handle('start:latex-list', () => {
    const out = new Map();
    const d = readJson('latex.json', { recent: [] });
    for (const r of d.recent || []) if (r && r.root && fs.existsSync(r.root)) out.set(path.resolve(r.root).toLowerCase(), { root: r.root, name: path.basename(r.root), mtime: lastModified(r.root), recent: true });
    try {
      const base = projectsDir();
      for (const e of fs.readdirSync(base, { withFileTypes: true })) {
        const dir = path.join(base, e.name);
        if (e.isDirectory() && hasTex(dir) && !out.has(path.resolve(dir).toLowerCase())) out.set(path.resolve(dir).toLowerCase(), { root: dir, name: e.name, mtime: lastModified(dir), recent: false });
      }
    } catch { /* pasta ainda não existe */ }
    return [...out.values()].sort((a, b) => b.mtime - a.mtime);
  });
  // Excluir projeto LaTeX: pasta inteira vai para a Lixeira (só pastas que parecem projetos)
  handle('start:latex-delete', async ({ path: p }) => {
    if (!p || !fs.existsSync(p) || !fs.statSync(p).isDirectory()) throw new Error('Pasta do projeto não encontrada.');
    if (!hasTex(p)) throw new Error('A pasta não parece um projeto LaTeX.');
    await shell.trashItem(path.resolve(p));
    forget('latex', p);
    return true;
  });
};
