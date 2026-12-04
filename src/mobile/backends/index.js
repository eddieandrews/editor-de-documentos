// Registro dos backends do celular em window.__mobileBackends (contrato lido por src/mobile/api.js):
//   library: { invoke(method, arg), onChange(cb) }              -> window.api.library.<método>
//   latex | git | claude: { invoke('latex:xxx', arg) }          -> window.api.call('latex:xxx') (retorna o valor ou lança)
//   claude: onEvent(cb) e invoke('claude:tool-result', {id,result});  git: onLoginDone(cb)
//   update: { invoke('getState'|'check'|'install'|'later'|'skip'|'setAuto'|'openReleasePage', arg), onState(cb) }
// Cada backend pesado é um pacote separado (mobile-backend-<nome>.js, scripts/build-mobile-backends.js) carregado no 1º uso.
const NAMES = ['library', 'latex', 'git', 'claude', 'update'];
const EVENT = { library: 'onChange', claude: 'onEvent', git: 'onLoginDone', update: 'onState' };
const reg = (window.__mobileBackends = window.__mobileBackends || {});
const impls = (window.__mobileBackendImpl = window.__mobileBackendImpl || {});

const loadScript = (name) => (window.__mobileBackendLoader
  ? window.__mobileBackendLoader(name)
  : new Promise((res, rej) => { const s = document.createElement('script'); s.src = `mobile-backend-${name}.js`; s.onload = res; s.onerror = () => rej(new Error(`Falha ao carregar o recurso "${name}".`)); document.head.appendChild(s); }));

for (const name of NAMES) {
  if (reg[name] && reg[name].__real) continue;
  const listeners = [];
  let loading = null;
  const load = () => loading || (loading = (async () => {
    if (!impls[name]) await loadScript(name);
    const create = impls[name];
    if (!create) throw new Error(`Recurso "${name}" indisponível.`);
    return create({ emit: (d) => listeners.slice().forEach((cb) => { try { cb(d); } catch { /* ignora */ } }) });
  })().catch((e) => { loading = null; throw e; }));
  const b = { __real: true, invoke: async (m, a) => (await load()).invoke(m, a) };
  if (EVENT[name]) b[EVENT[name]] = (cb) => { listeners.push(cb); if (name === 'update') load().catch(() => {}); return () => { const i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); }; };
  reg[name] = b;
}
