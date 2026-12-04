// Funções puras do atualizador (sem Electron): comparação de versões, escolha do arquivo da plataforma, erros HTTP e SHA256SUMS.
// Testadas por scripts/update-test.js.

// "v2.15.0-beta.1" -> { nums: [2,15,0], pre: ['beta',1] } | null
function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)], pre: m[4] ? m[4].split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [] };
}

// -1 | 0 | 1 (semver; versão com sufixo "-beta" é menor que a final). Valor inválido conta como igual (0).
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] < y.nums[i] ? -1 : 1;
  if (!x.pre.length && !y.pre.length) return 0;
  if (!x.pre.length) return 1;
  if (!y.pre.length) return -1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]; const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    if (typeof p === 'number' && typeof q === 'number') return p < q ? -1 : 1;
    if (typeof p === 'number') return -1;
    if (typeof q === 'number') return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

// arquivo da versão para esta plataforma: Windows = instalador .exe; Linux = AppImage (se o app roda como AppImage) ou .deb
function pickAsset(assets, { platform, appImage } = {}) {
  const list = (Array.isArray(assets) ? assets : []).filter((a) => a && typeof a.name === 'string');
  const re = platform === 'win32' ? /^Editor-de-Documentos-Setup-.+\.exe$/i : platform === 'linux' ? (appImage ? /\.AppImage$/i : /\.deb$/i) : null;
  const a = re && list.find((x) => re.test(x.name));
  return a ? { name: a.name, size: Number(a.size) || 0, url: String(a.browser_download_url || a.url || '') } : null;
}

// nome de arquivo de asset aceito para baixar (nunca caminhos): evita que um nome malicioso escape da pasta temporária
const safeAssetName = (n) => /^[A-Za-z0-9._-]+$/.test(String(n || '')) && !/^\.+$/.test(n);

// resposta HTTP da API de releases -> { status, message } (silencioso nas verificações automáticas: quem chama decide mostrar)
function classifyHttpError(code, headers = {}) {
  if (code === 404) return { status: 'uptodate', message: '' }; // ainda não há versão publicada
  if (code === 403 || code === 429) return { status: 'error', message: 'O GitHub limitou as consultas por enquanto. Tente de novo mais tarde.', quiet: true };
  if (code === 0) return { status: 'error', message: 'Sem conexão com a internet. Tente de novo mais tarde.', quiet: true };
  return { status: 'error', message: `Não foi possível consultar as versões (erro ${code}).`, quiet: true };
}

// SHA256SUMS.txt ("<hash>  <arquivo>" por linha, com "*" opcional antes do nome) -> { arquivo: hash }
function parseSums(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (m) out[m[2].trim()] = m[1].toLowerCase();
  }
  return out;
}

// release da API (tag_name, body, published_at, assets[].browser_download_url) -> informações da atualização, ou null se não é mais nova
function evaluateRelease(rel, current, ctx) {
  if (!rel || !rel.tag_name || rel.draft || rel.prerelease) return null;
  if (compareVersions(rel.tag_name, current) <= 0) return null;
  const sums = (Array.isArray(rel.assets) ? rel.assets : []).find((a) => a && a.name === 'SHA256SUMS.txt');
  return {
    version: String(rel.tag_name).replace(/^v/i, ''),
    tag: rel.tag_name,
    name: rel.name || rel.tag_name,
    notes: String(rel.body || ''),
    publishedAt: rel.published_at || '',
    asset: pickAsset(rel.assets, ctx),
    sumsUrl: sums ? String(sums.browser_download_url || '') : '',
  };
}

module.exports = { parseVersion, compareVersions, pickAsset, safeAssetName, classifyHttpError, parseSums, evaluateRelease };
