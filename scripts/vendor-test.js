// Confere se os binários embutidos (vendor/) são encontrados e funcionam: Tectonic, Git, GitHub CLI.
// Uso: node scripts/vendor-test.js   (rode "npm run fetch-vendor" antes se faltar algo)
const { execFileSync } = require('child_process');
const { bundledTectonic } = require('../latex/engine');
const T = require('../latex/tools');
const { engineInfo } = require('../latex/compile');

const errors = [];
const check = (c, m) => { if (!c) errors.push(m); };
const ver = (exe, args, env) => { try { return execFileSync(exe, args, { env, windowsHide: true, timeout: 20000 }).toString().trim().split(/\r?\n/)[0]; } catch (e) { return ''; } };
const win = process.platform === 'win32';

const tect = bundledTectonic();
check(tect, 'Tectonic embutido não encontrado em vendor/tectonic/' + process.platform + '-' + process.arch);
check(tect && /Tectonic/i.test(ver(tect, ['--version'])), 'Tectonic embutido não executa');
const gh = T.bundledGh();
check(gh, 'GitHub CLI embutido não encontrado');
check(gh && /gh version/.test(ver(gh, ['--version'])), 'gh embutido não executa');
if (win) {
  const git = T.bundledGit();
  check(git, 'MinGit embutido não encontrado');
  check(git && /git version/.test(ver(git, ['--version'], T.toolEnv())), 'MinGit embutido não executa');
  check(T.resolveGit() === git, 'resolveGit deveria preferir o MinGit embutido');
  const env = T.toolEnv(); const pth = String(env[Object.keys(env).find((k) => k.toLowerCase() === 'path')]).toLowerCase();
  check(pth.includes(['git', 'win32-x64', 'cmd'].join(require('path').sep)), 'PATH do filho sem a pasta cmd do MinGit');
}
check(T.resolveGh() === gh, 'resolveGh deveria preferir o gh embutido');
const info = engineInfo('pdflatex');
check(info.kind === 'system' || info.kind === 'tectonic', 'engineInfo sem compilador: ' + JSON.stringify(info));
process.env.EDITOR_LATEX_ENGINE = 'tectonic';
check(engineInfo('pdflatex').kind === 'tectonic', 'EDITOR_LATEX_ENGINE=tectonic deveria escolher o embutido');
check(engineInfo('pdflatex').firstUse === true || engineInfo('pdflatex').firstUse === false, 'firstUse inválido');

if (errors.length) { console.error('FALHOU:\n- ' + errors.join('\n- ')); process.exit(1); }
console.log('vendor-test OK (tectonic, gh' + (win ? ', git' : '') + ')');
