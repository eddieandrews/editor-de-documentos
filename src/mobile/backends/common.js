// Utilidades comuns dos backends do celular. Usam o sistema de arquivos em memória do núcleo (window.__mc.fs),
// espelhado no Filesystem do Capacitor pelos hooks de mobile-api.js; arquivos grandes ficam "preguiçosos" (null) até serem hidratados.
const mc = () => globalThis.__mc || (typeof window !== 'undefined' && window.__mc);
export const MC = mc;
export const fsx = () => mc().fs;
export const host = () => mc().host;

export async function hydrate(p) {
  const fs = fsx();
  if (fs.__isLazy && fs.__isLazy(p)) fs.__put(p, await host().fsRead(p));
}
export async function hydrateDir(dir) {
  const fs = fsx();
  const pre = dir.replace(/\/+$/, '') + '/';
  for (const f of fs.__list()) if (f.startsWith(pre) && fs.__isLazy(f)) await hydrate(f);
}
// carrega para a memória uma pasta de /Documents que o núcleo não conhece (ex.: Biblioteca do Editor, Projetos LaTeX)
const seeded = new Set();
export async function seedTree(vroot, { eagerMax = 2 * 1024 * 1024, lazy = () => false } = {}) {
  if (seeded.has(vroot)) return;
  seeded.add(vroot);
  const fs = fsx(), h = host();
  fs.__seedDir(vroot);
  if (!vroot.startsWith('/Documents/')) return;
  const rel = vroot.slice('/Documents/'.length);
  let t;
  try { t = await h.fsTree(vroot, 'DOCUMENTS', rel); } catch { return; }
  t.dirs.forEach((d) => fs.__seedDir(d));
  for (const f of t.files) {
    if (fs.__has(f.path)) continue;
    if (!lazy(f.path) && (f.size || 0) <= eagerMax) { try { fs.__seed(f.path, await h.fsRead(f.path), f.mtime, f.size); continue; } catch { /* lazy */ } }
    fs.__seed(f.path, null, f.mtime, f.size);
  }
}
export const forget = (vroot) => seeded.delete(vroot);

// rede: com o plugin nativo CapacitorHttp (sem CORS) quando existir; senão fetch
export const nativeHttp = () => { const C = globalThis.Capacitor; return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.CapacitorHttp; };
// fetch original do WebView (com streaming real; o Capacitor troca window.fetch por uma versão nativa sem streaming)
export const webFetch = (...a) => (globalThis.CapacitorWebFetch || globalThis.fetch)(...a);

// baixa/compartilha um arquivo do app (Android abre o seletor "Abrir com"/Salvar)
export async function share(p, title) { try { await host().shareFile(p, title); } catch { /* sem plugin */ } }
export const toast = (m) => { try { host().toast(m); } catch { /* sem interface */ } };

// eventos para a interface: o stub registra o callback
export const makeEmitter = () => { const L = []; return { on: (cb) => { L.push(cb); return () => { const i = L.indexOf(cb); if (i >= 0) L.splice(i, 1); }; }, emit: (d) => L.slice().forEach((cb) => { try { cb(d); } catch { /* ignora */ } }) }; };

export const loadAsset = async (rel) => {
  if (globalThis.__mobileAssetLoader) return globalThis.__mobileAssetLoader(rel);
  const r = await webFetch(new URL(rel, document.baseURI).href);
  if (!r.ok) throw new Error('Arquivo do app não encontrado: ' + rel);
  return new Uint8Array(await r.arrayBuffer());
};
