// Integração com Git/GitHub usando os programas oficiais (git e GitHub CLI).
// O aplicativo nunca lida com senhas: a autenticação é do "gh auth login" (ou do
// Gerenciador de Credenciais do Git), que o usuário faz no navegador.
const { execFile, spawn } = require('child_process');
const { AsyncLocalStorage } = require('async_hooks');
const fs = require('fs');
const path = require('path');

const { resolveGit, resolveGh, toolEnv } = require('./tools');
const GH = process.env.GH_CMD || // GH_CMD: só para testes (um .js que imita o gh)
   resolveGh();
const GIT = process.env.GIT_CMD || resolveGit();
const isJs = (c) => /\.js$/i.test(String(c));

// Várias contas do GitHub: cada operação roda com o token da conta escolhida (GH_TOKEN só naquele
// comando), sem trocar a conta ativa do "gh" que o usuário usa no terminal.
const ctx = new AsyncLocalStorage();
const tokens = new Map();
async function tokenFor(login) {
  if (tokens.has(login)) return tokens.get(login);
  const r = await exec(GH, ['auth', 'token', '--hostname', 'github.com', '--user', login]);
  const t = r.ok ? r.out.trim() : null;
  if (t) tokens.set(login, t);
  return t;
}
async function withAccount(login, fn) {
  if (!login) return fn();
  const token = await tokenFor(login);
  if (!token) throw new Error(`A conta ${login} não está mais conectada. Entre de novo em GitHub > Contas do GitHub.`);
  return ctx.run({ login, env: { GH_TOKEN: token } }, fn);
}

function exec(cmd, args, cwd, timeout = 120000) {
  const extra = (ctx.getStore() || {}).env || {};
  return new Promise((resolve) => {
    const js = isJs(cmd);
    execFile(js ? process.execPath : cmd, js ? [cmd, ...args] : args, { cwd, timeout, windowsHide: true, maxBuffer: 32 * 1024 * 1024, env: { ...toolEnv(), ...extra, ...(js ? { ELECTRON_RUN_AS_NODE: '1' } : {}), GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' } }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? err.code : 0, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') });
    });
  });
}
// Credenciais do GitHub CLI só para estes comandos (não altera a configuração global do git).
const cred = () => (fs.existsSync(GH) && !isJs(GH) ? ['-c', 'credential.helper=', '-c', `credential.helper=!"${GH.replace(/\\/g, '/')}" auth git-credential`] : []);
const git = (cwd, args, timeout) => exec(GIT, [...cred(), ...args], cwd, timeout);
const gh = (args, cwd) => exec(GH, args, cwd);

// Contas conectadas no GitHub CLI: [{ login, active }]
async function accounts() {
  const r = await exec(GH, ['auth', 'status', '--hostname', 'github.com']);
  const text = r.out + r.err;
  const out = [];
  for (const block of text.split(/\n(?=\s*[✓X×!] )/)) {
    const m = block.match(/Logged in to github\.com account (\S+)/);
    if (m) out.push({ login: m[1], active: /Active account:\s*true/i.test(block) });
  }
  return out;
}

async function available() {
  const [g, h, accs] = await Promise.all([exec(GIT, ['--version']), exec(GH, ['--version']), accounts()]);
  return { git: g.ok, gh: h.ok, ghAuth: accs.length > 0, accounts: accs };
}

const userCache = new Map();
async function ghUser() {
  const key = (ctx.getStore() || {}).login || '(ativa)';
  if (userCache.has(key)) return userCache.get(key);
  const r = await gh(['api', 'user']);
  if (!r.ok) return null;
  try {
    const u = JSON.parse(r.out);
    const user = { login: u.login, name: u.name || u.login, id: u.id, email: `${u.id}+${u.login}@users.noreply.github.com` };
    userCache.set(key, user);
    return user;
  } catch { return null; }
}

// ---------- entrar / sair ----------
// "gh auth login --web" sem terminal: devolve o código de uso único para o app mostrar;
// onDone(ok, mensagem) é chamado quando o usuário termina (ou cancela) no navegador.
let loginChild = null;
function startLogin(onDone) {
  cancelLogin();
  return new Promise((resolve, reject) => {
    let out = '';
    let sent = false;
    // o navegador é aberto pelo app (botão "Abrir página"), não pelo gh
    const child = spawn(GH, ['auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key'], {
      windowsHide: true,
      env: { ...toolEnv(), GH_BROWSER: process.platform === 'win32' ? 'cmd /c rem' : 'true', GH_PROMPT_DISABLED: '1' },
    });
    loginChild = child;
    const onData = (d) => {
      out += d;
      const code = out.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/);
      const url = out.match(/https:\/\/github\.com\/login\/device\S*/);
      if (code && !sent) { sent = true; resolve({ code: code[1], url: url ? url[0] : 'https://github.com/login/device' }); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (e) => { if (!sent) reject(new Error(`Não foi possível iniciar o GitHub CLI: ${e.message}`)); });
    child.on('close', (code) => {
      if (loginChild === child) loginChild = null;
      tokens.clear();
      userCache.clear();
      if (!sent) reject(new Error(friendly(out) || 'O GitHub CLI não iniciou o login.'));
      else onDone(code === 0, code === 0 ? 'Conta conectada.' : friendly(out));
    });
  });
}
function cancelLogin() {
  if (loginChild) { loginChild.kill(); loginChild = null; }
}
async function logout(login) {
  const r = await exec(GH, ['auth', 'logout', '--hostname', 'github.com', '--user', login]);
  tokens.delete(login);
  userCache.clear();
  if (!r.ok) throw new Error(friendly(r.err));
}

async function status(root) {
  const inside = await git(root, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.out.trim() !== 'true') return { repo: false };
  const [br, remote, st, head] = await Promise.all([
    git(root, ['branch', '--show-current']),
    git(root, ['remote', 'get-url', 'origin']),
    git(root, ['status', '--porcelain=v1', '-uall']),
    git(root, ['rev-parse', '--verify', 'HEAD']),
  ]);
  const changes = st.out.split('\n').filter(Boolean).map((l) => ({ code: l.slice(0, 2).trim() || '?', file: l.slice(3).replace(/^"|"$/g, '') }));
  let ahead = 0;
  let behind = 0;
  if (remote.ok && head.ok) {
    const ab = await git(root, ['rev-list', '--left-right', '--count', `HEAD...@{upstream}`]);
    if (ab.ok) [ahead, behind] = ab.out.trim().split(/\s+/).map(Number);
  }
  const url = remote.ok ? remote.out.trim() : null;
  const m = url && url.match(/github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/i);
  return { repo: true, branch: br.out.trim() || 'main', remote: url, github: m ? m[1] : null, changes, ahead, behind, hasCommits: head.ok };
}

// Nome/e-mail do autor dos commits: se o git não tiver, usa a conta do GitHub (e-mail "noreply")
// e grava só neste repositório.
async function ensureIdentity(root) {
  const email = await git(root, ['config', 'user.email']);
  if (email.ok && email.out.trim()) return true;
  const u = await ghUser();
  if (!u) return false;
  await git(root, ['config', 'user.name', u.name]);
  await git(root, ['config', 'user.email', u.email]);
  return true;
}

async function init(root) {
  const r = await git(root, ['init', '-b', 'main']);
  if (!r.ok) throw new Error(r.err);
}

async function commitAll(root, message) {
  if (!(await ensureIdentity(root))) throw new Error('Configure seu nome e e-mail no git ou entre na sua conta do GitHub (gh auth login).');
  await git(root, ['add', '-A']);
  const st = await git(root, ['status', '--porcelain']);
  if (!st.out.trim()) return false;
  const r = await git(root, ['commit', '-m', message || 'Atualização feita no Editor']);
  if (!r.ok) throw new Error(r.err || r.out);
  return true;
}

// Erros mais comuns do git/gh em português; o resto passa como veio.
function friendly(err) {
  const e = String(err || '').trim();
  if (/ENOENT|n[ãa]o [ée] reconhecido|command not found|spawn git/i.test(e)) return process.platform === 'win32' ? 'O Git embutido não foi encontrado (instalação incompleta). Reinstale o Editor de Documentos ou instale o Git em git-scm.com/downloads e tente de novo.' : 'O Git não foi encontrado. Instale-o (Debian/Ubuntu: sudo apt install git; Fedora: sudo dnf install git) e reabra o Editor. Quem usa o AppImage precisa ter o git instalado no sistema.';
  if (/CONFLICT|merge conflict|would be overwritten by merge|Your local changes/i.test(e)) return 'As mesmas linhas foram alteradas aqui e no GitHub. Nada foi perdido: edite um dos lados (ou resolva no GitHub) e tente de novo.';
  if (/not logged in|gh auth login|authentication required|HTTP 401|Bad credentials/i.test(e)) return 'Você não está conectado ao GitHub. Use "Entrar no GitHub" e tente de novo.';
  if (/rejected|non-fast-forward|fetch first/i.test(e)) return 'O GitHub tem alterações que ainda não estão aqui. Use "Receber atualizações" primeiro e depois envie de novo.';
  if (/Authentication failed|could not read Username|403|Permission to .* denied|denied to/i.test(e)) return 'Sem permissão no repositório. Entre na conta do GitHub (guia GitHub > Conta do GitHub) e tente de novo.';
  if (/Could not resolve host|unable to access|Failed to connect|timed out/i.test(e)) return 'Não foi possível falar com o GitHub. Verifique a conexão com a internet.';
  if (/Repository not found|repository '.*' not found/i.test(e)) return 'Repositório não encontrado. Confira o endereço e se a sua conta tem acesso a ele.';
  if (/already exists/i.test(e)) return 'Já existe um repositório com esse nome na sua conta. Escolha outro nome.';
  return e;
}

async function push(root, message) {
  const s = await status(root);
  if (!s.repo) throw new Error('Este projeto ainda não está vinculado a um repositório.');
  if (!s.remote) throw new Error('O repositório não tem um endereço remoto (origin).');
  const committed = await commitAll(root, message);
  const r = await git(root, ['push', '-u', 'origin', s.branch], 300000);
  if (!r.ok) throw new Error(friendly(r.err));
  return { committed, output: (r.err + r.out).trim() };
}

async function pull(root) {
  const s = await status(root);
  if (!s.repo || !s.remote) throw new Error('Este projeto não está vinculado a um repositório do GitHub.');
  // alterações locais viram um commit antes de juntar com o GitHub (nada se perde)
  if (s.changes.length) await commitAll(root, 'Alterações locais (antes de puxar do GitHub)');
  const f = await git(root, ['fetch', 'origin'], 300000);
  if (!f.ok) throw new Error(friendly(f.err));
  let branch = s.branch;
  if (!(await git(root, ['rev-parse', '--verify', `origin/${branch}`])).ok) {
    // o ramo padrão do GitHub pode ter outro nome (ex.: master): passa a usar o dele
    await git(root, ['remote', 'set-head', 'origin', '--auto']);
    const head = await git(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
    if (!head.ok || !head.out.trim()) return { updated: false, message: 'O repositório no GitHub ainda está vazio.' };
    const remoteDefault = head.out.trim().replace(/^origin\//, '');
    if (remoteDefault !== branch) {
      const mv = await git(root, ['branch', '-m', remoteDefault]);
      if (!mv.ok) throw new Error(friendly(mv.err));
      branch = remoteDefault;
    }
  }
  // --allow-unrelated-histories: projeto criado aqui e vinculado a um repositório que já tinha arquivos
  const r = await git(root, ['merge', '--no-edit', '--allow-unrelated-histories', `origin/${branch}`]);
  if (!r.ok) {
    const conflicts = (await git(root, ['diff', '--name-only', '--diff-filter=U'])).out.split('\n').filter(Boolean);
    await git(root, ['merge', '--abort']);
    if (conflicts.length) throw new Error(`As mesmas linhas foram alteradas aqui e no GitHub em: ${conflicts.join(', ')}. Nada foi alterado; resolva o conflito no GitHub ou edite um dos lados e tente de novo.`);
    throw new Error(friendly(r.err || r.out));
  }
  if (!(await git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'])).ok) {
    await git(root, ['branch', '--set-upstream-to', `origin/${branch}`]);
  }
  return { updated: !/Already up to date|Já está atualizado/i.test(r.out), message: r.out.trim() };
}

async function createRepo(root, { name, description, visibility }) {
  const u = await ghUser();
  if (!u) throw new Error('Entre na sua conta do GitHub primeiro (gh auth login).');
  const s = await status(root);
  if (!s.repo) await init(root);
  await commitAll(root, 'Primeiro commit');
  const args = ['repo', 'create', name, visibility === 'public' ? '--public' : '--private'];
  if (description) args.push('--description', description);
  const r = await gh(args, root);
  if (!r.ok) throw new Error(friendly(r.err) || 'Não foi possível criar o repositório.');
  const url = `https://github.com/${u.login}/${name}.git`;
  const has = await git(root, ['remote', 'get-url', 'origin']);
  await git(root, has.ok ? ['remote', 'set-url', 'origin', url] : ['remote', 'add', 'origin', url]);
  const st = await status(root);
  const p = await git(root, ['push', '-u', 'origin', st.branch], 300000);
  if (!p.ok) throw new Error(friendly(p.err));
  return { url: `https://github.com/${u.login}/${name}` };
}

async function link(root, url) {
  const s = await status(root);
  if (!s.repo) await init(root);
  const has = await git(root, ['remote', 'get-url', 'origin']);
  const r = await git(root, has.ok ? ['remote', 'set-url', 'origin', url] : ['remote', 'add', 'origin', url]);
  if (!r.ok) throw new Error(r.err.trim());
}

// Repositórios de uma conta: os próprios, os de colaboração e os das organizações.
async function repos() {
  const r = await gh(['api', '--paginate', 'user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member',
    '--jq', '.[] | {nameWithOwner: .full_name, description, isPrivate: .private, updatedAt: .updated_at, url: .html_url}']);
  if (!r.ok) throw new Error(friendly(r.err) || 'Não foi possível listar os repositórios.');
  return r.out.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

async function clone(url, dest) {
  const r = await exec(GIT, [...cred(), 'clone', url, dest], path.dirname(dest), 600000);
  if (!r.ok) throw new Error(friendly(r.err));
  return dest;
}

// ---------- histórico ----------
async function history(root, file) {
  const args = ['log', '-n', '200', '--date=iso-strict', '--pretty=format:%H%x1f%an%x1f%ad%x1f%s', '--name-status'];
  if (file) args.push('--', file);
  const r = await git(root, args);
  if (!r.ok) return [];
  const commits = [];
  for (const block of r.out.split(/\n(?=[0-9a-f]{40}\x1f)/)) {
    const [head, ...files] = block.split('\n');
    const [hash, author, date, subject] = head.split('\x1f');
    if (!hash) continue;
    commits.push({ hash, author, date, subject, files: files.filter(Boolean).map((l) => { const [st, ...p] = l.split('\t'); return { status: st, file: p[p.length - 1] }; }) });
  }
  return commits;
}
async function diff(root, hash, file) {
  const r = await git(root, ['show', '--format=', '--unified=3', hash, '--', file]);
  return r.out;
}
async function fileAt(root, hash, file) {
  const r = await git(root, ['show', `${hash}:${file}`]);
  if (!r.ok) throw new Error(r.err.trim());
  return r.out;
}

// usado pelos testes: leitura remota com as credenciais da conta atual
const lsRemoteForTest = async (url) => (await exec(GIT, [...cred(), 'ls-remote', url, 'HEAD'], process.cwd())).ok;

module.exports = { lsRemoteForTest, friendly, withAccount, accounts, startLogin, cancelLogin, logout, available, ghUser, status, init, push, pull, createRepo, link, repos, clone, history, diff, fileAt, commitAll };
