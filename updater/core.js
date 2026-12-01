// Funções puras do atualizador (sem Electron): comparação de versões, escolha do arquivo da plataforma e erros do gh.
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
  return a ? { name: a.name, size: Number(a.size) || 0 } : null;
}

// nome de arquivo de asset aceito para baixar (nunca caminhos): evita que um nome malicioso escape da pasta temporária
const safeAssetName = (n) => /^[A-Za-z0-9._-]+$/.test(String(n || '')) && !/^\.+$/.test(n);

// erro do gh (stderr) -> { status, message }
function classifyGhError(stderr) {
  const s = String(stderr || '');
  if (/release not found/i.test(s)) return { status: 'uptodate', message: '' };
  if (/could not resolve host|dial tcp|timeout|timed out|network|connection|EAI_AGAIN|ENOTFOUND/i.test(s)) return { status: 'error', message: 'Sem conexão com o GitHub. Tente de novo mais tarde.' };
  if (/not found|404|could not resolve to a repository|HTTP 403|HTTP 401|authentication/i.test(s)) return { status: 'error', message: 'Sem acesso ao repositório de versões. A conta usada no gh precisa ter acesso a ele.' };
  return { status: 'error', message: (s.split(/\r?\n/).find((l) => l.trim()) || 'Falha ao consultar o GitHub.').trim().slice(0, 200) };
}

// release (saída de `gh release view --json ...`) -> informações da atualização, ou null se não é mais nova
function evaluateRelease(rel, current, ctx) {
  if (!rel || !rel.tagName) return null;
  if (compareVersions(rel.tagName, current) <= 0) return null;
  return {
    version: String(rel.tagName).replace(/^v/i, ''),
    tag: rel.tagName,
    name: rel.name || rel.tagName,
    notes: String(rel.body || ''),
    publishedAt: rel.publishedAt || '',
    asset: pickAsset(rel.assets, ctx),
  };
}

module.exports = { parseVersion, compareVersions, pickAsset, safeAssetName, classifyGhError, evaluateRelease };
