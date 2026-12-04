// Backend "update" do celular: consulta a última release pública no GitHub e procura um arquivo .apk; mostra o aviso de atualização
// existente (estado igual ao do desktop) e "instalar" abre o link do APK no navegador do sistema (o Android baixa e oferece instalar).
import { evaluateRelease, classifyHttpError } from '../../../updater/core.js';
import pkg from '../../../package.json';
import { host } from './common.js';

const REPO = 'eddieandrews/editor-de-documentos-releases';
export const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const FIRST_CHECK_MS = 15 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;
const PREFS = 'update-prefs';

export default function create({ emit }) {
  let prefs = { autoCheck: true, skipped: '' };
  let state = { status: 'idle', current: pkg.version, version: '', notes: '', publishedAt: '', asset: null, sumsUrl: '', pct: 0, message: '', dismissed: false, lastCheck: 0, packaged: true, platform: 'android' };
  let busy = false, started = false;
  const view = () => ({ ...state, autoCheck: prefs.autoCheck, skipped: prefs.skipped });
  const set = (patch) => { state = { ...state, ...patch }; emit(view()); };
  const savePrefs = async () => { try { await host().prefSet(PREFS, prefs); } catch { /* sem persistência */ } };

  async function version() {
    try { const info = await host().App.getInfo(); if (info && info.version) return info.version; } catch { /* fora do Android */ }
    return pkg.version;
  }
  async function init() {
    if (started) return;
    started = true;
    try { const p = await host().prefGet(PREFS); if (p) prefs = { ...prefs, ...p }; } catch { /* ignora */ }
    state = { ...state, current: await version() };
    const tick = () => { if (prefs.autoCheck) check(); };
    setTimeout(tick, globalThis.__mobileUpdateFirstCheckMs == null ? FIRST_CHECK_MS : globalThis.__mobileUpdateFirstCheckMs);
    setInterval(tick, EVERY_MS);
  }

  async function fetchRelease() {
    let r;
    try { r = await fetch(API_URL, { headers: { Accept: 'application/vnd.github+json' } }); } catch { return classifyHttpError(0); }
    if (!r.ok) return classifyHttpError(r.status);
    try { return { release: await r.json() }; } catch { return { status: 'error', message: 'Resposta inesperada do GitHub.', quiet: true }; }
  }
  const apkOf = (assets) => { const a = (Array.isArray(assets) ? assets : []).find((x) => x && /\.apk$/i.test(x.name || '')); return a ? { name: a.name, size: Number(a.size) || 0, url: String(a.browser_download_url || '') } : null; };

  async function check({ manual = false } = {}) {
    if (busy || state.status === 'downloading') return view();
    busy = true;
    const keep = state.status === 'available' || state.status === 'ready';
    if (manual || !keep) set({ status: 'checking', message: '' });
    try {
      const r = await fetchRelease();
      state = { ...state, lastCheck: Date.now() };
      if (r.status) {
        if (r.quiet && !manual) set(keep ? {} : { status: 'idle', message: '' });
        else set({ status: r.status, message: r.message || '', version: '', notes: '', asset: null });
      } else {
        const info = evaluateRelease(r.release, state.current, { platform: 'linux' });
        const apk = r.release && apkOf(r.release.assets);
        if (!info || !apk) set({ status: 'uptodate', message: '', version: '', notes: '', asset: null });
        else set({ ...info, asset: apk, sumsUrl: '', status: 'available', pct: 0, message: '', dismissed: state.version === info.version && state.dismissed });
      }
    } catch (e) { set({ status: 'error', message: String((e && e.message) || e).slice(0, 200) }); }
    busy = false;
    return view();
  }

  async function install() {
    if (!state.asset || !/^https:\/\//i.test(state.asset.url)) { set({ status: 'error', message: 'Esta versão não tem um arquivo .apk para baixar.' }); return view(); }
    await host().openExternal(state.asset.url);
    set({ status: 'ready', pct: 100, message: 'Abra o arquivo baixado para instalar. Se o Android pedir, permita instalar apps deste navegador.' });
    return view();
  }

  const M = {
    getState: () => view(),
    check: () => check({ manual: true }),
    install,
    later: () => { set({ dismissed: true }); return view(); },
    skip: (v) => { prefs.skipped = String(v || state.version || ''); savePrefs(); emit(view()); return view(); },
    setAuto: (on) => { prefs.autoCheck = !!on; savePrefs(); emit(view()); return view(); },
    openReleasePage: () => host().openExternal(RELEASES_URL),
  };
  return {
    async invoke(m, a) {
      if (!M[m]) throw new Error(`Método desconhecido: ${m}`);
      await init();
      return M[m](a);
    },
  };
}
