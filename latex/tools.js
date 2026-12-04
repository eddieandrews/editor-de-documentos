// Localiza os programas embutidos no app (Git, GitHub CLI): primeiro resources/<ferramenta>/<plataforma>-<arq>/
// (app instalado), depois vendor/... (desenvolvimento) e, por fim, o que estiver no PATH.
// EDITOR_BUNDLED_TOOLS=off ignora os embutidos.
const fs = require('fs');
const path = require('path');

const platformDir = () => `${process.platform}-${process.arch}`;
const win = process.platform === 'win32';

function bundledPath(tool, rel) {
  if (process.env.EDITOR_BUNDLED_TOOLS === 'off') return null;
  const roots = [];
  if (process.resourcesPath) roots.push(path.join(process.resourcesPath, tool));
  roots.push(path.join(__dirname, '..', 'vendor', tool));
  for (const r of roots) {
    const f = path.join(r, platformDir(), ...rel.split('/'));
    try { if (fs.statSync(f).isFile()) return f; } catch { /* próximo */ }
  }
  return null;
}

const bundledGit = () => bundledPath('git', win ? 'cmd/git.exe' : 'bin/git');
const bundledGh = () => bundledPath('gh', win ? 'bin/gh.exe' : 'bin/gh');

// Linux/mac: o app aberto pelo menu pode não ter o PATH do terminal, então procura também nos lugares usuais
function findInPath(name) {
  const dirs = [...(process.env.PATH || '').split(path.delimiter), ...(win ? [] : ['/usr/bin', '/usr/local/bin', '/snap/bin', '/opt/homebrew/bin', path.join(require('os').homedir(), '.local', 'bin')])];
  for (const d of dirs) {
    for (const ext of win ? ['.exe', '.cmd'] : ['']) {
      const f = d && path.join(d, name + ext);
      try { if (f && fs.statSync(f).isFile()) return f; } catch { /* próximo */ }
    }
  }
  return null;
}

function resolveGit() {
  return bundledGit() || findInPath('git') || 'git';
}
function resolveGh() {
  if (win) {
    const known = [path.join(process.env.ProgramFiles || 'C:\Program Files', 'GitHub CLI', 'gh.exe'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'GitHub CLI', 'gh.exe')];
    return bundledGh() || findInPath('gh') || known.find((c) => fs.existsSync(c)) || 'gh';
  }
  return bundledGh() || findInPath('gh') || 'gh';
}

// PATH do processo filho: o MinGit precisa da pasta cmd/ (e dos utilitários em usr/bin) no PATH.
function toolEnv(base = process.env) {
  const extra = [];
  const g = bundledGit();
  if (g && win) {
    const root = path.resolve(path.dirname(g), '..');
    extra.push(path.dirname(g), path.join(root, 'mingw64', 'bin'), path.join(root, 'usr', 'bin'));
  } else if (g) extra.push(path.dirname(g));
  const h = bundledGh();
  if (h) extra.push(path.dirname(h));
  if (!extra.length) return { ...base };
  const key = Object.keys(base).find((k) => k.toLowerCase() === 'path') || 'PATH';
  return { ...base, [key]: [...extra, base[key] || ''].join(path.delimiter) };
}

const isBundled = (exe) => !!exe && (exe === bundledGit() || exe === bundledGh());

module.exports = { bundledGit, bundledGh, resolveGit, resolveGh, toolEnv, isBundled, findInPath };
