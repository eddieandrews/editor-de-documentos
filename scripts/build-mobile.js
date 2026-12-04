// Gera mobile/www: roda o build normal (esbuild) com MOBILE=true, copia páginas/CSS/pacotes/assets, injeta mobile-api.js
// antes dos scripts do app e sincroniza o projeto Android (npx cap sync android). Use --no-sync para só montar o www.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const www = path.join(root, 'mobile/www');
const sh = (c, cwd = root) => execSync(c, { cwd, stdio: 'inherit' });

// 1) build normal do desktop (também gera katex css, pdfjs/, formula assets) com MOBILE=true
sh(`node scripts/build.js`);
// 2) pacote do núcleo (window.api) e das ferramentas
const S = (f) => path.join(root, 'src/mobile/shims', f);
const alias = (tools) => ({
  'path': 'path-browserify', 'node:path': 'path-browserify',
  'fs': tools ? S('core-fs.js') : S('fs.js'), 'node:fs': tools ? S('core-fs.js') : S('fs.js'), 'fs/promises': S('fs.js'),
  'electron': tools ? S('core-electron.js') : S('electron.js'),
  'os': S('os.js'), 'node:os': S('os.js'), 'zlib': S('zlib.js'), 'node:zlib': S('zlib.js'),
  'crypto': S('crypto.js'), 'node:crypto': S('crypto.js'), 'url': S('url.js'), 'node:url': S('url.js'),
  'https': S('empty.js'), 'http': S('empty.js'), 'node:https': S('empty.js'), 'node:http': S('empty.js'), 'child_process': S('empty.js'), 'node:child_process': S('empty.js'),
  'stream': 'readable-stream', 'node:stream': 'readable-stream', 'buffer': 'buffer', 'node:buffer': 'buffer', 'util': 'util', 'node:util': 'util', 'events': 'events', 'node:events': 'events',
});
const common = (tools) => ({ bundle: true, platform: 'browser', target: 'chrome110', logLevel: 'warning', absWorkingDir: root, legalComments: 'none', alias: alias(tools), inject: [S('globals.js')], define: { MOBILE: 'true', 'process.env.NODE_ENV': '"production"', global: 'globalThis' }, mainFields: ['browser', 'module', 'main'], external: [], loader: { '.node': 'empty' } });
const build = async () => {
  fs.rmSync(www, { recursive: true, force: true });
  fs.mkdirSync(www, { recursive: true });
  await esbuild.build({ ...common(false), entryPoints: ['src/mobile/api.js'], outfile: path.join(www, 'mobile-api.js'), format: 'iife', minify: true });
  await esbuild.build({ ...common(true), entryPoints: ['src/mobile/tools.js'], outfile: path.join(www, 'mobile-tools.js'), format: 'iife', minify: true });
  // 3) páginas, CSS e pacotes
  const pages = fs.readdirSync(root).filter((f) => /\.html$/.test(f));
  for (const f of fs.readdirSync(root)) if (/\.(css|bundle\.js|html)$/.test(f) || f === 'mobile.js') fs.copyFileSync(path.join(root, f), path.join(www, f));
  for (const p of pages) {
    const f = path.join(www, p);
    let h = fs.readFileSync(f, 'utf8');
    h = h.replace(/(<script[^>]*src="[^"]*\.bundle\.js"[^>]*>)/, '<script src="mobile-api.js"></script>\n    $1');
    h = h.replace(/(<meta[^>]*Content-Security-Policy[^>]*>)/i, '');
    if (!/viewport/.test(h)) h = h.replace('<head>', '<head>\n    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">');
    fs.writeFileSync(f, h);
  }
  // 4) assets: pdf.js (worker + dados), KaTeX, estilos CSL, fontes
  fs.cpSync(path.join(root, 'pdfjs'), path.join(www, 'pdfjs'), { recursive: true });
  fs.cpSync(path.join(root, 'katex'), path.join(www, 'katex'), { recursive: true });
  for (const d of ['library/csl', 'build/fonts', 'fonts', 'assets', 'bin/fonts']) if (fs.existsSync(path.join(root, d))) fs.cpSync(path.join(root, d), path.join(www, d), { recursive: true });
  const w = path.join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs');
  if (fs.existsSync(w)) fs.copyFileSync(w, path.join(www, 'pdfjs/pdf.worker.min.mjs'));
  fs.copyFileSync(path.join(root, 'build/icon.png'), path.join(www, 'icon.png'));
};
build().then(() => {
  sh('node scripts/build-mobile-backends.js'); // backends (Biblioteca, LaTeX, git, Claude, atualização) + injeta mobile-backends.js
  console.log('mobile/www pronto');
  if (!process.argv.includes('--no-sync')) sh('npx cap sync android', path.join(root, 'mobile'));
}).catch((e) => { console.error(e); process.exit(1); });
