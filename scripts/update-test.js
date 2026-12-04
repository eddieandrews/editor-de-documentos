// Teste do atualizador: comparação de versões, escolha do arquivo da plataforma SHA256SUMS e erros HTTP.
const assert = require('assert');
const { compareVersions, pickAsset, evaluateRelease, classifyHttpError, parseSums, safeAssetName } = require('../updater/core');

assert.strictEqual(compareVersions('v2.15.0', '2.14.0'), 1);
assert.strictEqual(compareVersions('2.14.0', 'v2.14.0'), 0);
assert.strictEqual(compareVersions('2.9.0', '2.10.0'), -1, 'comparação numérica, não de texto');
assert.strictEqual(compareVersions('3.0', '2.99.99'), 1);
assert.strictEqual(compareVersions('2.15.0-beta.1', '2.15.0'), -1);
assert.strictEqual(compareVersions('2.15.0-beta.2', '2.15.0-beta.10'), -1);
assert.strictEqual(compareVersions('2.15.0-rc.1', '2.15.0-beta.9'), 1);
assert.strictEqual(compareVersions('lixo', '2.0.0'), 0);

const assets = [
  { name: 'Editor-de-Documentos-Setup-2.15.0.exe', size: 100, browser_download_url: 'https://x/s.exe' },
  { name: 'Editor-de-Documentos-2.15.0-amd64.deb', size: 90 },
  { name: 'Editor-de-Documentos-2.15.0-x86_64.AppImage', size: 110 },
  { name: 'SHA256SUMS.txt', size: 1, browser_download_url: 'https://x/sums' },
];
assert.strictEqual(pickAsset(assets, { platform: 'win32' }).name, 'Editor-de-Documentos-Setup-2.15.0.exe');
assert.strictEqual(pickAsset(assets, { platform: 'linux', appImage: true }).name, 'Editor-de-Documentos-2.15.0-x86_64.AppImage');
assert.strictEqual(pickAsset(assets, { platform: 'linux', appImage: false }).size, 90);
assert.strictEqual(pickAsset(assets, { platform: 'darwin' }), null);
assert.strictEqual(pickAsset([], { platform: 'win32' }), null);
assert.ok(safeAssetName('Editor-de-Documentos-Setup-2.15.0.exe') && !safeAssetName('../x.exe') && !safeAssetName('a/b') && !safeAssetName('..'));

const rel = { tag_name: 'v2.15.0', name: 'Versão 2.15', body: '- novo', assets };
assert.strictEqual(evaluateRelease(rel, '2.14.0', { platform: 'win32' }).version, '2.15.0');
assert.strictEqual(evaluateRelease(rel, '2.15.0', { platform: 'win32' }), null);
assert.strictEqual(evaluateRelease(rel, '2.16.0', { platform: 'win32' }), null);
assert.strictEqual(evaluateRelease({ tag_name: 'v9.0.0', assets: [] }, '2.14.0', { platform: 'win32' }).asset, null);

assert.strictEqual(pickAsset(assets, { platform: 'win32' }).url, 'https://x/s.exe');
assert.strictEqual(evaluateRelease(rel, '2.14.0', { platform: 'win32' }).sumsUrl, 'https://x/sums');
assert.strictEqual(evaluateRelease({ ...rel, prerelease: true }, '2.14.0', { platform: 'win32' }), null);
assert.strictEqual(classifyHttpError(404).status, 'uptodate');
assert.match(classifyHttpError(403).message, /limitou/);
assert.match(classifyHttpError(0).message, /conexão/);
const h = 'a'.repeat(64);
assert.deepStrictEqual(parseSums(`${h}  a.exe
${h.toUpperCase()} *b.deb
lixo`), { 'a.exe': h, 'b.deb': h });
console.log('UPDATE TEST OK');
