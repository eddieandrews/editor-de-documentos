// Backend "git" do celular: operações Git/GitHub do modo LaTeX com isomorphic-git (puro JS) sobre o sistema de arquivos em memória
// (espelhado no Filesystem do Capacitor) e a API REST do GitHub. Sem GitHub CLI: a conta é conectada com um token pessoal
// (git:login-start abre a página para criar um token "fine-grained" e pede o token; git:set-token também aceita o token direto).
// HTTP do Git: com o plugin nativo CapacitorHttp (sem CORS). Fora do Android (navegador/testes) usa o cliente web com o proxy
// https://cors.isomorphic-git.org (o token passa por ele: só para desenvolvimento).
import git from 'isomorphic-git';
import webHttp from 'isomorphic-git/http/web';
import fs from 'fs';
import pathMod from 'path';
import * as P from '../../../latex/project.js';
import { fsx, host, hydrateDir, seedTree, nativeHttp, makeEmitter } from './common.js';

const PROJECTS = '/Documents/Projetos LaTeX';
const STORE = '/userData/git.json';
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
const API = 'https://api.github.com';
const CORS_PROXY = 'https://cors.isomorphic-git.org';
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

// ---- cliente HTTP do isomorphic-git pelo plugin nativo ----
const nativeClient = {
  async request({ url, method = 'GET', headers = {}, body }) {
    const H = nativeHttp();
    let data;
    if (body) { const parts = []; for await (const c of body) parts.push(c); const all = new Uint8Array(parts.reduce((n, c) => n + c.length, 0)); let o = 0; for (const c of parts) { all.set(c, o); o += c.length; } data = b64(all); }
    const r = await H.request({ url, method, headers, data, dataType: data ? 'file' : undefined, responseType: 'blob', connectTimeout: 30000, readTimeout: 120000 });
    const bin = typeof r.data === 'string' ? Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)) : new Uint8Array(0);
    const rh = {}; for (const k of Object.keys(r.headers || {})) rh[k.toLowerCase()] = r.headers[k];
    return { url: r.url || url, method, statusCode: r.status, statusMessage: '', headers: rh, body: (async function* () { yield bin; })() };
  },
};

const friendly = (e) => {
  const m = String((e && e.message) || e || '');
  if (/401|403|Authentication|HttpError: HTTP Error: 40[13]/i.test(m)) return 'Sem permissão no repositório. Conecte a conta do GitHub (token) com acesso de leitura e escrita a "Contents" e tente de novo.';
  if (/rejected|non-fast-forward|PushRejected/i.test(m) || (e && e.code === 'PushRejectedError')) return 'O GitHub tem alterações que ainda não estão aqui. Use "Receber atualizações" primeiro e depois envie de novo.';
  if (e && (e.code === 'MergeConflictError' || e.code === 'MergeNotSupportedError' || /conflict/i.test(m))) return 'As mesmas linhas foram alteradas aqui e no GitHub. Nada foi alterado; resolva no GitHub ou edite um dos lados e tente de novo.';
  if (/Failed to fetch|NetworkError|Load failed|timed out|Could not resolve/i.test(m)) return 'Não foi possível falar com o GitHub. Verifique a conexão com a internet.';
  if (/404|not found/i.test(m)) return 'Repositório não encontrado. Confira o endereço e se o seu token tem acesso a ele.';
  return m;
};

export default function create({ emit }) {
  const ev = makeEmitter();
  void ev;
  const db = () => { try { return JSON.parse(fs.readFileSync(STORE, 'utf8')); } catch { return { accounts: {}, default: null, projects: {} }; } };
  const saveDb = (d) => fs.writeFileSync(STORE, JSON.stringify(d));
  // tokens: Preferences (armazenamento privado do app) quando existir; cópia em memória/arquivo interno como reserva
  const tokens = () => db().accounts;
  const http = () => globalThis.__mobileGitHttp || (nativeHttp() ? nativeClient : webHttp);
  const proxy = () => (globalThis.__mobileGitHttp || nativeHttp() ? undefined : CORS_PROXY);
  let ready = null;
  const prepare = () => ready || (ready = seedTree(PROJECTS, { eagerMax: 0 }).then(() => fs.mkdirSync(PROJECTS, { recursive: true })).catch((e) => { ready = null; throw e; }));

  // ---- fs para o isomorphic-git ----
  const F = () => fsx();
  const stat = (p) => {
    const s = fs.statSync(p);
    const dir = s.isDirectory();
    return { isFile: () => !dir, isDirectory: () => dir, isSymbolicLink: () => false, size: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.mtimeMs, mode: dir ? 0o40000 : 0o100644, ino: 0, dev: 0, uid: 0, gid: 0 };
  };
  const enoent = (p) => Object.assign(new Error(`ENOENT: ${p}`), { code: 'ENOENT' });
  const gfs = { promises: {
    async readFile(p, o) { const b = fs.readFileSync(p); const enc = typeof o === 'string' ? o : o && o.encoding; return enc ? b.toString(enc) : b; },
    async writeFile(p, d, o) { fs.mkdirSync(pathMod.dirname(p), { recursive: true }); fs.writeFileSync(p, d, o); },
    async unlink(p) { fs.rmSync(p); },
    async readdir(p) { return fs.readdirSync(p); },
    async mkdir(p) { fs.mkdirSync(p, { recursive: true }); },
    async rmdir(p) { fs.rmSync(p, { recursive: true, force: true }); },
    async stat(p) { return stat(p); },
    async lstat(p) { return stat(p); },
    async readlink(p) { throw enoent(p); },
    async symlink(p) { throw enoent(p); },
    async chmod() {},
  } };
  const base = (dir) => ({ fs: gfs, dir });
  const opened = new Set();
  const use = async (root) => { if (!opened.has(root)) { await hydrateDir(root); opened.add(root); } return base(root); };

  // ---- GitHub REST ----
  const gh = async (path, { token, method = 'GET', body } = {}) => {
    const r = await fetch(path.startsWith('http') ? path : API + path, { method, headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch { /* sem JSON */ }
    if (!r.ok) { const e = new Error(r.status === 401 ? 'Token do GitHub inválido ou expirado. Conecte a conta de novo.' : (j && j.message) || `GitHub respondeu ${r.status}.`); e.status = r.status; throw e; }
    return j;
  };
  const userCache = new Map();
  const ghUser = async (login) => {
    if (userCache.has(login)) return userCache.get(login);
    const t = tokens()[login];
    if (!t) return null;
    const u = await gh('/user', { token: t.token });
    const user = { login: u.login, name: u.name || u.login, id: u.id, email: `${u.id}+${u.login}@users.noreply.github.com` };
    userCache.set(login, user);
    return user;
  };
  const accountsList = () => { const d = db(); const logins = Object.keys(d.accounts); return logins.map((l) => ({ login: l, active: l === (d.default || logins[0]) })); };
  const parseRemote = (url) => { const m = url && url.match(/github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/i); return m ? m[1] : null; };
  async function accountFor(root) {
    const d = db(); const logins = Object.keys(d.accounts);
    if (!logins.length) return null;
    const pick = (l) => l && logins.find((x) => x.toLowerCase() === String(l).toLowerCase());
    if (root) {
      const url = await git.getConfig({ ...base(root), path: 'remote.origin.url' }).catch(() => null);
      const owner = pick(parseRemote(url) && parseRemote(url).split('/')[0]);
      if (owner) return owner;
      const proj = pick(d.projects[root] && d.projects[root].ghAccount);
      if (proj) return proj;
    }
    return pick(d.default) || logins[0];
  }
  const authFor = async (root, account) => { const l = account || (await accountFor(root)); const t = l && tokens()[l]; return t ? () => ({ username: t.token, password: 'x-oauth-basic' }) : undefined; };
  const identity = async (root, account) => {
    const l = account || (await accountFor(root));
    const u = l && (await ghUser(l).catch(() => null));
    if (u) return { name: u.name, email: u.email };
    const name = await git.getConfig({ ...base(root), path: 'user.name' }).catch(() => null);
    const email = await git.getConfig({ ...base(root), path: 'user.email' }).catch(() => null);
    if (name && email) return { name, email };
    throw new Error('Conecte sua conta do GitHub (token) para assinar os commits.');
  };
  const uniqueDir = (name) => {
    const clean = String(name || 'Projeto').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'Projeto';
    let dir = pathMod.join(PROJECTS, clean);
    for (let i = 2; fs.existsSync(dir); i++) dir = pathMod.join(PROJECTS, `${clean} (${i})`);
    return dir;
  };

  // ---- status / commit ----
  const isRepo = (root) => fs.existsSync(pathMod.join(root, '.git'));
  async function matrix(root) {
    const g = await use(root);
    const rows = await git.statusMatrix({ ...g, filter: (f) => !f.startsWith('.saida-latex') });
    return rows.filter(([, h, w, s]) => !(h === 1 && w === 1 && s === 1));
  }
  const codeOf = ([, h, w, s]) => (h === 0 ? (s === 0 ? '?' : 'A') : w === 0 ? 'D' : 'M');
  async function hasCommits(root) { try { await git.resolveRef({ ...base(root), ref: 'HEAD' }); return true; } catch { return false; } }
  async function status(root) {
    if (!isRepo(root)) return { repo: false };
    const g = await use(root);
    const branch = (await git.currentBranch({ ...g }).catch(() => null)) || 'main';
    const url = await git.getConfig({ ...g, path: 'remote.origin.url' }).catch(() => null);
    const rows = await matrix(root);
    const changes = rows.map((r) => ({ code: codeOf(r), file: r[0] }));
    let ahead = 0, behind = 0;
    const hc = await hasCommits(root);
    if (url && hc) {
      try {
        const remoteOid = await git.resolveRef({ ...g, ref: `refs/remotes/origin/${branch}` });
        const [a, b] = await Promise.all([git.log({ ...g, ref: branch, depth: 500 }), git.log({ ...g, ref: remoteOid, depth: 500 })]);
        const A = new Set(a.map((c) => c.oid)), B = new Set(b.map((c) => c.oid));
        ahead = a.filter((c) => !B.has(c.oid)).length; behind = b.filter((c) => !A.has(c.oid)).length;
      } catch { /* sem ramo remoto ainda */ }
    }
    return { repo: true, branch, remote: url, github: parseRemote(url), changes, ahead, behind, hasCommits: hc };
  }
  async function commitAll(root, message, account) {
    const rows = await matrix(root);
    if (!rows.length) return false;
    const author = await identity(root, account);
    const g = await use(root);
    for (const r of rows) { if (r[2] === 0) await git.remove({ ...g, filepath: r[0] }); else await git.add({ ...g, filepath: r[0] }); }
    await git.commit({ ...g, message: message || 'Atualização feita no Editor', author });
    return true;
  }
  const initRepo = async (root) => { await git.init({ ...base(root), defaultBranch: 'main' }); };

  // ---- diff simples (unificado, LCS) ----
  function unified(a, b, name) {
    const A = a.split('\n'), B = b.split('\n');
    if (A.length * B.length > 4e6) return `--- a/${name}\n+++ b/${name}\n(arquivo grande demais para mostrar as diferenças)\n`;
    const n = A.length, m = B.length;
    const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const ops = [];
    let i = 0, j = 0;
    while (i < n && j < m) { if (A[i] === B[j]) { ops.push([' ', A[i]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) ops.push(['-', A[i++]]); else ops.push(['+', B[j++]]); }
    while (i < n) ops.push(['-', A[i++]]);
    while (j < m) ops.push(['+', B[j++]]);
    const keep = new Array(ops.length).fill(false);
    ops.forEach((o, k) => { if (o[0] !== ' ') for (let x = Math.max(0, k - 3); x <= Math.min(ops.length - 1, k + 3); x++) keep[x] = true; });
    let out = `--- a/${name}\n+++ b/${name}\n`;
    let k = 0, la = 1, lb = 1;
    while (k < ops.length) {
      if (!keep[k]) { if (ops[k][0] !== '+') la++; if (ops[k][0] !== '-') lb++; k++; continue; }
      let e = k; while (e < ops.length && keep[e]) e++;
      const hunk = ops.slice(k, e);
      const ca = hunk.filter((o) => o[0] !== '+').length, cb = hunk.filter((o) => o[0] !== '-').length;
      out += `@@ -${la},${ca} +${lb},${cb} @@\n` + hunk.map((o) => o[0] + o[1]).join('\n') + '\n';
      la += ca; lb += cb; k = e;
    }
    return out;
  }
  const blobText = async (g, oid, file) => { try { return Buffer.from((await git.readBlob({ ...g, oid, filepath: file })).blob).toString('utf8'); } catch { return null; } };
  async function changedFiles(g, commit) {
    const parent = commit.commit.parent[0];
    const entries = [];
    await git.walk({ ...g, trees: [git.TREE({ ref: parent || commit.oid }), git.TREE({ ref: commit.oid })], async map(filepath, [A, B]) {
      if (filepath === '.') return;
      const ta = A && (await A.type()), tb = B && (await B.type());
      if ((ta === 'tree' || !A) && (tb === 'tree' || !B)) return;
      const oa = A && ta === 'blob' ? await A.oid() : null, ob = B && tb === 'blob' ? await B.oid() : null;
      if (!parent) { if (ob) entries.push({ status: 'A', file: filepath }); return; }
      if (oa !== ob) entries.push({ status: !oa ? 'A' : !ob ? 'D' : 'M', file: filepath });
    } });
    return entries;
  }

  // ---- login (token) ----
  let loginTimer = null, loginCancelled = false;
  async function connect(token) {
    token = String(token || '').trim();
    if (!/^(github_pat_|ghp_|gho_|ghu_|ghs_)[\w]{10,}$/.test(token)) throw new Error('Isso não parece um token do GitHub (começa com github_pat_ ou ghp_).');
    const u = await gh('/user', { token });
    const d = db();
    d.accounts[u.login] = { token, savedAt: Date.now() };
    if (!d.default) d.default = u.login;
    saveDb(d);
    userCache.delete(u.login);
    try { await host().prefSet('git-accounts-hint', Object.keys(d.accounts)); } catch { /* ignora */ }
    return u.login;
  }

  const H = {
    'git:available': async () => { const accounts = accountsList(); return { git: true, gh: false, ghAuth: accounts.length > 0, accounts, mobile: true }; },
    'git:accounts': async ({ root }) => ({ accounts: accountsList(), default: db().default, project: root ? await accountFor(root) : null }),
    'git:set-default': ({ login }) => { const d = db(); d.default = login; saveDb(d); return login; },
    'git:set-project-account': ({ root, login }) => { const d = db(); d.projects[root] = { ...(d.projects[root] || {}), ghAccount: login }; saveDb(d); return login; },
    'git:user': async ({ root, account }) => ghUser(account || (await accountFor(root))),
    'git:status': async ({ root }) => ({ ...(await status(root)), account: await accountFor(root) }),
    'git:push': async ({ root, message }) => {
      P.ensureGitignore(root);
      const s = await status(root);
      if (!s.repo) throw new Error('Este projeto ainda não está vinculado a um repositório.');
      if (!s.remote) throw new Error('O repositório não tem um endereço remoto (origin).');
      const onAuth = await authFor(root);
      if (!onAuth) throw new Error('Conecte sua conta do GitHub (token) antes de enviar.');
      const committed = await commitAll(root, message);
      const r = await git.push({ ...(await use(root)), http: http(), corsProxy: proxy(), remote: 'origin', ref: s.branch, onAuth });
      if (r && r.ok === false) throw new Error(friendly(new Error(r.error || 'rejected')));
      return { committed, output: r && r.ok ? `Enviado para origin/${s.branch}` : '' };
    },
    'git:pull': async ({ root }) => {
      const s = await status(root);
      if (!s.repo || !s.remote) throw new Error('Este projeto não está vinculado a um repositório do GitHub.');
      if (s.changes.length) await commitAll(root, 'Alterações locais (antes de puxar do GitHub)');
      const g = await use(root);
      const author = await identity(root);
      const before = await hasCommits(root) ? await git.resolveRef({ ...g, ref: 'HEAD' }) : null;
      try { await git.pull({ ...g, http: http(), corsProxy: proxy(), remote: 'origin', ref: s.branch, singleBranch: true, author, onAuth: await authFor(root) }); } catch (e) {
        if (/not find refs\/heads|Could not find|NotFound/i.test(String(e && e.message)) && e.code !== 'MergeConflictError') return { updated: false, message: 'O repositório no GitHub ainda está vazio.' };
        throw new Error(friendly(e));
      }
      const after = await git.resolveRef({ ...g, ref: 'HEAD' });
      return { updated: before !== after, message: before !== after ? 'Atualizado.' : 'Já está atualizado.' };
    },
    'git:create': async ({ root, name, description, visibility, account }) => {
      P.ensureGitignore(root);
      const login = account || (await accountFor(root));
      const t = login && tokens()[login];
      if (!t) throw new Error('Entre na sua conta do GitHub primeiro (token).');
      if (!isRepo(root)) await initRepo(root);
      await commitAll(root, 'Primeiro commit', login);
      let repo;
      try { repo = await gh('/user/repos', { token: t.token, method: 'POST', body: { name, description: description || '', private: visibility !== 'public' } }); } catch (e) { throw new Error(/already exists|name already/i.test(e.message) ? 'Já existe um repositório com esse nome na sua conta. Escolha outro nome.' : e.message); }
      const g = await use(root);
      await git.setConfig({ ...g, path: 'remote.origin.url', value: repo.clone_url });
      await git.setConfig({ ...g, path: 'remote.origin.fetch', value: '+refs/heads/*:refs/remotes/origin/*' });
      const branch = (await git.currentBranch(g)) || 'main';
      await git.push({ ...g, http: http(), corsProxy: proxy(), remote: 'origin', ref: branch, onAuth: () => ({ username: t.token, password: 'x-oauth-basic' }) });
      const d = db(); d.projects[root] = { ...(d.projects[root] || {}), ghAccount: login }; saveDb(d);
      return { url: repo.html_url };
    },
    'git:link': async ({ root, url }) => {
      if (!isRepo(root)) await initRepo(root);
      const g = await use(root);
      await git.setConfig({ ...g, path: 'remote.origin.url', value: url });
      await git.setConfig({ ...g, path: 'remote.origin.fetch', value: '+refs/heads/*:refs/remotes/origin/*' });
    },
    'git:repos': async () => {
      const all = [], seen = new Set(), errors = [];
      for (const login of Object.keys(tokens())) {
        try {
          for (let page = 1; page <= 5; page++) {
            const list = await gh(`/user/repos?per_page=100&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`, { token: tokens()[login].token });
            for (const r of list) if (!seen.has(r.full_name)) { seen.add(r.full_name); all.push({ nameWithOwner: r.full_name, description: r.description, isPrivate: r.private, updatedAt: r.updated_at, url: r.html_url, account: login }); }
            if (list.length < 100) break;
          }
        } catch (e) { errors.push(`${login}: ${e.message}`); }
      }
      if (!all.length && errors.length) throw new Error(errors.join('\n'));
      return all.sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)));
    },
    'git:clone': async ({ url, name, account }) => {
      await prepare();
      const dir = uniqueDir(name);
      const login = account || (await accountFor(null));
      try { await git.clone({ fs: gfs, dir, url, http: http(), corsProxy: proxy(), singleBranch: true, onAuth: login && tokens()[login] ? () => ({ username: tokens()[login].token, password: 'x-oauth-basic' }) : undefined }); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw new Error(friendly(e)); }
      opened.add(dir);
      P.ensureGitignore(dir);
      const d = db(); d.projects[dir] = { ...(d.projects[dir] || {}), ghAccount: login }; saveDb(d);
      return dir;
    },
    'git:login-start': async () => {
      loginCancelled = false;
      try { await host().openExternal(TOKEN_URL); } catch { /* sem navegador */ }
      clearTimeout(loginTimer);
      loginTimer = setTimeout(async () => {
        try {
          const t = await host().askName('Cole o token do GitHub (Contents: leitura e escrita)', '');
          if (loginCancelled) return;
          if (!t) { emit({ ok: false, message: 'Login cancelado.' }); return; }
          const login = await connect(t);
          emit({ ok: true, message: `Conta ${login} conectada.` });
        } catch (e) { emit({ ok: false, message: (e && e.message) || String(e) }); }
      }, 50);
      return { code: 'TOKEN', url: TOKEN_URL, token: true };
    },
    'git:set-token': async ({ token }) => { const login = await connect(token); emit({ ok: true, message: `Conta ${login} conectada.` }); return { login }; },
    'git:login-cancel': () => { loginCancelled = true; clearTimeout(loginTimer); return true; },
    'git:logout': ({ login }) => { const d = db(); delete d.accounts[login]; if (d.default === login) d.default = null; saveDb(d); userCache.delete(login); return true; },
    'git:init': async ({ root }) => { P.ensureGitignore(root); await initRepo(root); return commitAll(root, 'Início do histórico'); },
    'git:commit': async ({ root, message }) => commitAll(root, message),
    'git:history': async ({ root, file }) => {
      if (!isRepo(root) || !(await hasCommits(root))) return [];
      const g = await use(root);
      const log = await git.log({ ...g, depth: 200, filepath: file || undefined }).catch(() => []);
      const out = [];
      for (const c of log) out.push({ hash: c.oid, author: c.commit.author.name, date: new Date(c.commit.author.timestamp * 1000).toISOString(), subject: c.commit.message.split('\n')[0], files: await changedFiles(g, c).catch(() => []) });
      return out;
    },
    'git:diff': async ({ root, hash, file }) => {
      const g = await use(root);
      const c = (await git.log({ ...g, ref: hash, depth: 1 }))[0];
      const parent = c.commit.parent[0];
      const after = (await blobText(g, hash, file)) || '';
      const before = parent ? (await blobText(g, parent, file)) || '' : '';
      return unified(before, after, file);
    },
    'git:file-at': async ({ root, hash, file }) => { const t = await blobText(await use(root), hash, file); if (t == null) throw new Error('Arquivo não existe nesta versão.'); return t; },
  };
  return {
    async invoke(ch, arg) {
      const h = H[ch];
      if (!h) throw new Error(`Canal desconhecido: ${ch}`);
      await prepare();
      try { return await h(arg || {}); } catch (e) { throw new Error(friendly(e)); }
    },
  };
}
