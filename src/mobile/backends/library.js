// Backend "library" do celular: o núcleo desktop (library/core.js) roda na WebView sobre o sistema de arquivos em memória
// espelhado no Filesystem do Capacitor: /Documents/Biblioteca do Editor/{library.json, arquivos/, backups/} (mesmo layout do desktop).
// Diferenças: sem pastas monitoradas (watchFolders), sem escolher outra pasta (chooseDir), PDFs escolhidos pelo seletor de arquivos do Android.
import fs from 'fs';
import pathMod from 'path';
import { Library } from '../../../library/core.js';
import { METHODS } from '../../../library/ipc.js';
import * as resolvers from '../../../library/resolvers.js';
import * as cite from '../../../library/cite.js';
import { MC, host, hydrate, hydrateDir, seedTree, nativeHttp, loadAsset, share, toast } from './common.js';

export const DIR = '/Documents/Biblioteca do Editor';
const SETTINGS = '/userData/library-settings.json';
const CSL_FILES = ['associacao-brasileira-de-normas-tecnicas', 'apa', 'vancouver', 'ieee', 'chicago-author-date', 'harvard-cite-them-right', 'modern-language-association', 'nature'].map((f) => `${f}.csl`).concat(['locales/locales-pt-BR.xml', 'locales/locales-en-US.xml']);
const CSL_ROOT = '/app/library/csl'; // = __dirname/csl em library/cite.js (o build define __dirname como /app/library)

// fetch para os resolvedores: CapacitorHttp (sem CORS) quando o app está no Android
function nativeFetch(url, o = {}) {
  const H = nativeHttp();
  if (!H) return globalThis.fetch(url, o);
  return H.request({ url, method: 'GET', headers: o.headers || {}, responseType: 'blob', connectTimeout: 12000, readTimeout: 20000 }).then((r) => {
    const bin = typeof r.data === 'string' ? Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)) : new Uint8Array(0);
    return { status: r.status, ok: r.status >= 200 && r.status < 300, url: r.url || url, headers: r.headers || {}, arrayBuffer: async () => bin.buffer };
  });
}

export default function create({ emit }) {
  let lib = null;
  let init = null;
  const ensureCsl = async () => {
    for (const f of CSL_FILES) {
      const p = `${CSL_ROOT}/${f}`;
      if (!fs.existsSync(p)) fs.writeFileSync(p, Buffer.from(await loadAsset(`library/csl/${f}`)));
    }
  };
  const shell = {
    openPath: async (p) => { await share(p, pathMod.basename(p)); return ''; },
    showItemInFolder: () => toast('Os arquivos ficam em Documentos/Biblioteca do Editor'),
  };
  const open = () => init || (init = (async () => {
    await seedTree(DIR, { lazy: (p) => p.startsWith(DIR + '/arquivos/') });
    fs.mkdirSync(`${CSL_ROOT}/locales`, { recursive: true });
    await ensureCsl();
    resolvers.setFetch(nativeFetch);
    lib = new Library({ dir: DIR, defaultDir: DIR, settingsFile: SETTINGS, shell, offline: false });
    lib.on('change', (d) => emit(d));
    return lib;
  })().catch((e) => { init = null; throw e; }));

  const pick = async (multi) => {
    const files = await host().pickFiles({ multi });
    const tmp = `/tmp/lib-import-${Date.now().toString(36)}`;
    fs.mkdirSync(tmp, { recursive: true });
    return files.map((f) => { const p = pathMod.join(tmp, f.name.replace(/[\\/]/g, '_')); fs.writeFileSync(p, Buffer.from(f.bytes)); return p; });
  };
  const extra = {
    async importDialog(a = {}) {
      if (a.folder) throw new Error('Importar pastas inteiras não está disponível no celular. Escolha os PDFs ou arquivos .bib/.ris.');
      const paths = await pick(true);
      if (!paths.length) return { canceled: true };
      const r = await lib.importFiles({ ...a, paths });
      for (const p of paths) { try { fs.rmSync(p, { force: true }); } catch { /* ignora */ } }
      return r;
    },
    async exportDialog(a = {}) {
      const fmt = a.format || 'bibtex';
      const ext = { bibtex: 'bib', ris: 'ris', 'csl-json': 'json' }[fmt] || 'bib';
      const dir = `${DIR}/exportados`;
      fs.mkdirSync(dir, { recursive: true });
      const path = `${dir}/${(a.suggested || 'referencias').replace(/[\\/:*?"<>|]+/g, '_')}.${ext}`;
      const r = lib.exportItems({ ...a, path });
      await share(path, pathMod.basename(path));
      return r;
    },
    async chooseDir() { throw new Error('No celular a Biblioteca fica sempre em Documentos/Biblioteca do Editor.'); },
    async readFile(a = {}) { const p = lib.filePath(a); await hydrate(p); return new Uint8Array(lib.readFile(a)); },
    async renameFiles(a) { await hydrateDir(lib.filesDir); return lib.renameFiles(a); },
    async restoreBackup(a) { await hydrateDir(DIR + '/backups'); return lib.restoreBackup(a); },
    async openFile(a = {}) { const p = lib.filePath(a); await hydrate(p); return lib.openFile(a); },
    async attachFile(a = {}) { if (a.path) await hydrate(a.path); return lib.attachFile(a); },
    async importFiles(a = {}) { for (const p of [].concat(a.paths || [])) await hydrate(p).catch(() => {}); return lib.importFiles(a); },
    async settings() { return { ...lib.settings(), watchFolders: [], mobile: true }; },
    async setSettings(a = {}) { const { dir, move, watchFolders, ...rest } = a; lib.setSettings(rest); return { ...lib.settings(), watchFolders: [], mobile: true }; },
  };
  const known = new Set(METHODS);
  return {
    async invoke(m, a) {
      if (!known.has(m)) throw new Error('Método da Biblioteca desconhecido: ' + m);
      await open();
      const v = extra[m] ? await extra[m](a) : await lib[m](a === undefined ? {} : a);
      return v;
    },
    get lib() { return lib; },
    cite,
    MC,
  };
}
