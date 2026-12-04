// Resolução do compilador: Tectonic embutido (resources/tectonic/<plataforma>-<arq>/ no app instalado,
// vendor/tectonic/<plataforma>-<arq>/ em desenvolvimento) e, na falta dele, o TeX do sistema.
// Basta colocar o binário na pasta e listá-la em extraResources; nada mais muda no código.
// EDITOR_LATEX_ENGINE=system ignora o embutido; =tectonic o força.
const fs = require('fs');
const path = require('path');

const platformDir = () => `${process.platform}-${process.arch}`; // win32-x64, linux-x64
const exeName = () => (process.platform === 'win32' ? 'tectonic.exe' : 'tectonic');

function bundledTectonic() {
  if (process.env.EDITOR_LATEX_ENGINE === 'system') return null;
  const roots = [];
  if (process.resourcesPath) roots.push(path.join(process.resourcesPath, 'tectonic'));
  roots.push(path.join(__dirname, '..', 'vendor', 'tectonic'));
  for (const r of roots) {
    const f = path.join(r, platformDir(), exeName());
    try { if (fs.statSync(f).isFile()) return f; } catch { /* não existe */ }
  }
  return null;
}

// pasta de cache dos pacotes baixados sob demanda pelo Tectonic: dentro da pasta de dados do app (userData)
function tectonicCache() {
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') return path.join(app.getPath('userData'), 'tectonic-cache');
  } catch { /* fora do Electron (testes) */ }
  const base = process.env.XDG_CACHE_HOME || (process.platform === 'win32' ? process.env.LOCALAPPDATA : path.join(process.env.HOME || '', '.cache'));
  return base ? path.join(base, 'editor-de-documentos', 'tectonic') : undefined;
}

// o primeiro uso baixa os pacotes do LaTeX; depois disso o cache já tem arquivos
function tectonicFirstUse() {
  const c = tectonicCache();
  if (!c) return true;
  try { return fs.readdirSync(path.join(c, 'files')).length === 0; } catch { return true; }
}

module.exports = { bundledTectonic, tectonicCache, tectonicFirstUse, platformDir };
