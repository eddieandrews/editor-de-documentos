// Baixa e extrai (com versões fixas e SHA256) os binários oficiais embutidos no app:
// Tectonic (LaTeX), MinGit (só Windows) e GitHub CLI -> vendor/<ferramenta>/<plataforma>-<arq>/.
// Uso: node scripts/fetch-vendor.js [--force] [--only win32|linux] [--tool tectonic|git|gh]
// Para atualizar uma versão: troque url/sha256 abaixo (o sha256 é o "digest" publicado na página da release).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', 'vendor');
const GH_V = '2.106.1';
const TECT_V = '0.17.0';
const GIT_TAG = 'v2.56.1.windows.2';
const GIT_ZIP = 'MinGit-2.56.1.2-busybox-64-bit.zip';

const ITEMS = [
  { tool: 'tectonic', plat: 'win32', version: TECT_V, license: 'MIT', exe: 'tectonic.exe',
    url: `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECT_V}/tectonic-${TECT_V}-x86_64-pc-windows-msvc.zip`,
    sha256: 'f61ce51f0b0ade1015b7de7ef368541c5424e9756ecbd0d7af97d6d48030845f',
    licenseUrl: `https://raw.githubusercontent.com/tectonic-typesetting/tectonic/tectonic%40${TECT_V}/LICENSE` },
  { tool: 'tectonic', plat: 'linux', version: TECT_V, license: 'MIT', exe: 'tectonic',
    url: `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECT_V}/tectonic-${TECT_V}-x86_64-unknown-linux-musl.tar.gz`,
    sha256: '8533d07f9ccbd7a65824b9e0459041bca34af1eb33daba48f59215593753a3b7',
    licenseUrl: `https://raw.githubusercontent.com/tectonic-typesetting/tectonic/tectonic%40${TECT_V}/LICENSE` },
  { tool: 'git', plat: 'win32', version: '2.56.1.2 (MinGit busybox)', license: 'GPL-2.0', exe: 'cmd/git.exe',
    url: `https://github.com/git-for-windows/git/releases/download/${GIT_TAG}/${GIT_ZIP}`,
    sha256: '5384d777e7254568dc79a137e7d04e2b6070076af399d574bff06c3f3ffa53f0',
    licenseUrl: `https://raw.githubusercontent.com/git-for-windows/git/${GIT_TAG}/COPYING` },
  { tool: 'gh', plat: 'win32', version: GH_V, license: 'MIT', exe: 'bin/gh.exe',
    url: `https://github.com/cli/cli/releases/download/v${GH_V}/gh_${GH_V}_windows_amd64.zip`,
    sha256: '13a7ffb0aee8d0a172a6749916dd6d7b6b5013d4c3b08ef0533c6be769f61425' },
  { tool: 'gh', plat: 'linux', version: GH_V, license: 'MIT', exe: 'bin/gh', strip: 1,
    url: `https://github.com/cli/cli/releases/download/v${GH_V}/gh_${GH_V}_linux_amd64.tar.gz`,
    sha256: '1bbab1a7006c882dcfb729ea48dd592958b0a681b38da26692018f941955266d' },
];

const args = process.argv.slice(2);
const force = args.includes('--force');
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

function get(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'fetch-vendor' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 8) { res.resume(); return resolve(get(new URL(res.headers.location, url).href, redirects + 1)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode} em ${url}`)); }
      const chunks = []; res.on('data', (d) => chunks.push(d)); res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

async function fetchItem(it) {
  const dir = path.join(ROOT, it.tool, `${it.plat}-x64`);
  const stamp = path.join(dir, '.version');
  const want = `${it.version}|${it.sha256}`;
  if (!force && fs.existsSync(path.join(dir, it.exe)) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === want) { console.log(`ok   ${it.tool}/${it.plat}-x64 (${it.version})`); return; }
  console.log(`baixando ${it.tool}/${it.plat}-x64 ${it.version} ...`);
  const buf = await get(it.url);
  const sum = crypto.createHash('sha256').update(buf).digest('hex');
  if (sum !== it.sha256) throw new Error(`SHA256 diferente para ${it.url}\n esperado ${it.sha256}\n obtido   ${sum}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vendor-'));
  const archive = path.join(tmp, path.basename(it.url).replace(/%40/g, '@'));
  fs.writeFileSync(archive, buf);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  // bsdtar (Windows 10+) e GNU tar (Linux) leem zip e tar.gz
  execFileSync(process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', archive, '-C', dir, ...(it.strip ? ['--strip-components', String(it.strip)] : [])], { stdio: 'inherit' });
  if (it.licenseUrl) fs.writeFileSync(path.join(dir, 'LICENSE'), await get(it.licenseUrl));
  if (!fs.existsSync(path.join(dir, it.exe))) throw new Error(`${it.exe} não encontrado após extrair ${archive}`);
  if (it.plat === 'linux') fs.chmodSync(path.join(dir, it.exe), 0o755);
  fs.writeFileSync(stamp, want);
  fs.rmSync(tmp, { recursive: true, force: true });
}

(async () => {
  for (const it of ITEMS) {
    if (opt('--only') && it.plat !== opt('--only')) continue;
    if (opt('--tool') && it.tool !== opt('--tool')) continue;
    await fetchItem(it);
  }
  const notes = ['# Binários de terceiros embutidos (gerado por scripts/fetch-vendor.js)', '',
    ...ITEMS.map((i) => `- ${i.tool} ${i.version} (${i.plat}-x64) - ${i.license} - ${i.url} - sha256 ${i.sha256}`), ''].join('\n');
  fs.writeFileSync(path.join(ROOT, 'VERSIONS.md'), notes);
})().catch((e) => { console.error(e.message); process.exit(1); });
