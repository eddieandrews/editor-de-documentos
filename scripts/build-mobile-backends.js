// Gera os pacotes dos backends do celular (src/mobile/backends/*): mobile/www/mobile-backends.js (registro, pequeno) e
// mobile/www/mobile-backend-<nome>.js (library, latex, git, claude, update; carregados no primeiro uso) + siglum-worker.js.
// Rode depois de scripts/build-mobile.js (que cria mobile/www); injeta <script src="mobile-backends.js"> nas páginas.
// Uso: node scripts/build-mobile-backends.js [--no-html]    (os testes usam bundleBackend() direto)
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const S = (f) => path.join(root, 'src/mobile/shims', f);
const B = (f) => path.join(root, 'src/mobile/backends', f);
const NAMES = ['library', 'latex', 'git', 'claude', 'update'];

const alias = {
  path: 'path-browserify', 'node:path': 'path-browserify',
  fs: S('core-fs.js'), 'node:fs': S('core-fs.js'), 'fs/promises': S('core-fs.js'),
  electron: S('core-electron.js'),
  os: S('os.js'), 'node:os': S('os.js'), zlib: S('zlib.js'), 'node:zlib': S('zlib.js'),
  crypto: S('crypto.js'), 'node:crypto': S('crypto.js'), url: S('url.js'), 'node:url': S('url.js'),
  https: S('empty.js'), http: S('empty.js'), child_process: S('empty.js'), 'node:child_process': S('empty.js'), async_hooks: S('empty.js'),
  stream: 'readable-stream', buffer: 'buffer', 'node:buffer': 'buffer', util: 'util', events: 'events', 'node:events': 'events',
};

// 1) pdfmeta do desktop usa import() de arquivo local: no celular usa pdf.js empacotado (worker em pdfjs/pdf.worker.min.mjs)
// 2) store.js: a gravação "tmp + rename" duplicaria cada escrita no Filesystem do Capacitor; vira writeFileSync
const plugin = {
  name: 'mobile-backends',
  setup(b) {
    b.onResolve({ filter: /^\.\/pdfmeta$/ }, () => ({ path: B('pdfmeta-mobile.js') }));
    b.onLoad({ filter: /library[\\/]store\.js$/ }, (a) => ({
      contents: fs.readFileSync(a.path, 'utf8').replace('function atomicWrite(file, content) {', 'function atomicWrite(file, content) { fs.writeFileSync(file, content); return;'),
      loader: 'js',
    }));
    // isomorphic-git/http/web e o node: usamos http próprio (git.js)
  },
};

const common = (extra = {}) => ({
  bundle: true, platform: 'browser', target: 'chrome110', logLevel: 'warning', absWorkingDir: root, legalComments: 'none', format: 'iife',
  alias, inject: [S('globals.js')], plugins: [plugin], mainFields: ['browser', 'module', 'main'], loader: { '.node': 'empty' },
  define: { MOBILE: 'true', 'process.env.NODE_ENV': '"production"', global: 'globalThis', __dirname: '"/app/library"' },
  external: ['blake3-wasm/browser.js'],
  ...extra,
});

// entrada de um backend: registra a fábrica em window.__mobileBackendImpl[nome]
const entry = (name) => ({ stdin: { contents: `import create from './${name}.js'; (window.__mobileBackendImpl = window.__mobileBackendImpl || {}).${name} = create;`, resolveDir: B('.'), sourcefile: `entry-${name}.js`, loader: 'js' } });

async function bundleBackend(name, outfile, opts = {}) {
  return esbuild.build({ ...common(opts), ...entry(name), outfile });
}

async function main() {
  const www = path.join(root, 'mobile/www');
  fs.mkdirSync(www, { recursive: true });
  await esbuild.build({ ...common({ minify: true }), entryPoints: [B('index.js')], outfile: path.join(www, 'mobile-backends.js') });
  for (const n of NAMES) await bundleBackend(n, path.join(www, `mobile-backend-${n}.js`), { minify: true });
  fs.copyFileSync(path.join(root, 'node_modules/@siglum/engine/src/worker.js'), path.join(www, 'siglum-worker.js'));
  if (!process.argv.includes('--no-html')) {
    for (const f of fs.readdirSync(www).filter((x) => x.endsWith('.html'))) {
      const p = path.join(www, f);
      let h = fs.readFileSync(p, 'utf8');
      if (h.includes('mobile-backends.js') || !h.includes('mobile-api.js')) continue;
      h = h.replace(/(<script[^>]*src="mobile-api\.js"[^>]*><\/script>)/, '$1\n    <script src="mobile-backends.js"></script>');
      fs.writeFileSync(p, h);
    }
  }
  for (const n of ['mobile-backends', ...NAMES.map((x) => `mobile-backend-${x}`)]) console.log(n, (fs.statSync(path.join(www, `${n}.js`)).size / 1024).toFixed(0) + ' KB');
}
module.exports = { bundleBackend, common, alias, NAMES };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
