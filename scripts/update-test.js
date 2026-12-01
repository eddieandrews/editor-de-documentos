// Teste do atualizador: comparação de versões, escolha do arquivo da plataforma e classificação de erros do gh.
const assert = require('assert');
const { compareVersions, pickAsset, evaluateRelease, classifyGhError, safeAssetName } = require('../updater/core');

assert.strictEqual(compareVersions('v2.15.0', '2.14.0'), 1);
assert.strictEqual(compareVersions('2.14.0', 'v2.14.0'), 0);
assert.strictEqual(compareVersions('2.9.0', '2.10.0'), -1, 'comparação numérica, não de texto');
assert.strictEqual(compareVersions('3.0', '2.99.99'), 1);
assert.strictEqual(compareVersions('2.15.0-beta.1', '2.15.0'), -1);
assert.strictEqual(compareVersions('2.15.0-beta.2', '2.15.0-beta.10'), -1);
assert.strictEqual(compareVersions('2.15.0-rc.1', '2.15.0-beta.9'), 1);
assert.strictEqual(compareVersions('lixo', '2.0.0'), 0);

const assets = [
  { name: 'Editor-de-Documentos-Setup-2.15.0.exe', size: 100 },
  { name: 'Editor-de-Documentos-2.15.0-amd64.deb', size: 90 },
  { name: 'Editor-de-Documentos-2.15.0-x86_64.AppImage', size: 110 },
  { name: 'notas.txt', size: 1 },
];
assert.strictEqual(pickAsset(assets, { platform: 'win32' }).name, 'Editor-de-Documentos-Setup-2.15.0.exe');
assert.strictEqual(pickAsset(assets, { platform: 'linux', appImage: true }).name, 'Editor-de-Documentos-2.15.0-x86_64.AppImage');
assert.strictEqual(pickAsset(assets, { platform: 'linux', appImage: false }).size, 90);
assert.strictEqual(pickAsset(assets, { platform: 'darwin' }), null);
assert.strictEqual(pickAsset([], { platform: 'win32' }), null);
assert.ok(safeAssetName('Editor-de-Documentos-Setup-2.15.0.exe') && !safeAssetName('../x.exe') && !safeAssetName('a/b') && !safeAssetName('..'));

const rel = { tagName: 'v2.15.0', name: 'Versão 2.15', body: '- novo', assets };
assert.strictEqual(evaluateRelease(rel, '2.14.0', { platform: 'win32' }).version, '2.15.0');
assert.strictEqual(evaluateRelease(rel, '2.15.0', { platform: 'win32' }), null);
assert.strictEqual(evaluateRelease(rel, '2.16.0', { platform: 'win32' }), null);
assert.strictEqual(evaluateRelease({ tagName: 'v9.0.0', assets: [] }, '2.14.0', { platform: 'win32' }).asset, null);

assert.strictEqual(classifyGhError('release not found').status, 'uptodate');
assert.match(classifyGhError('Post "https://api.github.com": dial tcp: lookup api.github.com: no such host\ntimeout').message, /conexão/);
assert.match(classifyGhError('HTTP 404: Not Found (https://api.github.com/repos/x/y/releases/latest)').message, /acesso/);
console.log('UPDATE TEST OK');
