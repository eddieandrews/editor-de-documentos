// Testes dos backends do celular (src/mobile/backends): empacota com esbuild (mesmos aliases do build) e roda em Node com mocks
// (Filesystem do Capacitor falso, fetch falso). A compilação LaTeX real roda numa janela oculta do Electron (se houver rede):
//   node scripts/mobile-backends-test.js            tudo (compilação real só se houver Electron e rede)
//   node scripts/mobile-backends-test.js --no-latex pula a compilação real
const esbuild = require('esbuild');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');
const { spawnSync } = require('child_process');
const B = require('./build-mobile-backends');

const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mobile-backends-'));
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + String((e && e.stack) || e).split('\n').slice(0, 4).join('\n       ')); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || 'esperado'}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`); };
const ok = (c, m) => { if (!c) throw new Error(m || 'falhou'); };
const rejects = async (p, re) => { try { await p; } catch (e) { if (!re.test(e.message)) throw new Error('erro inesperado: ' + e.message); return; } throw new Error('deveria falhar'); };

async function build() {
  await esbuild.build({ ...B.common(), entryPoints: [path.join(__dirname, 'mobile-test-env.js')], outfile: path.join(tmp, 'env.js'),
    alias: { ...B.alias, fs: path.join(root, 'src/mobile/shims/fs.js') } });
  await esbuild.build({ ...B.common(), entryPoints: [path.join(root, 'src/mobile/backends/index.js')], outfile: path.join(tmp, 'index.js') });
  for (const n of B.NAMES) await B.bundleBackend(n, path.join(tmp, `backend-${n}.js`));
}
const run = (f) => vm.runInThisContext(fs.readFileSync(path.join(tmp, f), 'utf8'), { filename: f });
const sse = (events) => new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); for (const [n, d] of events) c.enqueue(e.encode(`event: ${n}\ndata: ${JSON.stringify(d)}\n\n`)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

async function main() {
  await build();
  globalThis.window = globalThis;
  run('env.js');
  globalThis.__mobileBackendLoader = async (name) => run(`backend-${name}.js`);
  globalThis.__mobileAssetLoader = async (rel) => new Uint8Array(fs.readFileSync(path.join(root, rel)));
  globalThis.document = { baseURI: 'http://localhost/' };
  run('index.js');
  const BK = window.__mobileBackends, E = window.__env;
  const calls = [];
  globalThis.fetch = async (u, o) => { calls.push([String(u), o]); throw new Error('rede indisponível (mock)'); };

  console.log('registro');
  await t('5 backends registrados', () => eq(Object.keys(BK).sort(), ['claude', 'git', 'latex', 'library', 'update']));

  console.log('library');
  const L = (m, a) => BK.library.invoke(m, a);
  let changes = 0;
  BK.library.onChange(() => changes++);
  await t('settings / dir em Documentos/Biblioteca do Editor', async () => { const s = await L('settings'); eq(s.dir, '/Documents/Biblioteca do Editor'); eq(s.watchFolders, []); });
  const bib = '@article{silva2021aprendizado, author={Silva, Ana and Souza, Bruno}, title={Aprendizado de maquina}, journal={Revista X}, year={2021}, doi={10.1000/xyz123}}\n@book{lamport1994, author={Leslie Lamport}, title={LaTeX: A Document Preparation System}, publisher={Addison-Wesley}, year={1994}}';
  await t('importText .bib + list + stats + onChange', async () => {
    const r = await L('importText', { text: bib, filename: 'x.bib' });
    eq(r.added, 2);
    eq((await L('list', {})).total, 2);
    eq((await L('stats')).items, 2);
    ok(changes > 0, 'onChange não disparou');
  });
  await t('library.json gravado no Filesystem (mesmo layout)', () => { const j = JSON.parse(Buffer.from(E.disk.get('/Documents/Biblioteca do Editor/library.json')).toString()); eq(j.items.length, 2); });
  await t('busca com prefixo autor:', async () => eq((await L('list', { text: 'autor:lamport' })).total, 1));
  await t('exportItems bibtex / csl-json', async () => { const r = await L('exportItems', { format: 'bibtex' }); ok(/lamport1994/.test(r.text)); eq(JSON.parse((await L('exportItems', { format: 'csl-json' })).text).length, 2); });
  await t('citeproc: ABNT, APA e bibliografia', async () => {
    const it = (await L('list', { text: 'silva' })).items[0];
    ok(/SILVA/.test((await L('bibliography', { ids: [it.id], style: 'abnt', format: 'text' })).text));
    ok(/Silva/.test(await L('cite', { entries: [{ id: it.id }], style: 'apa', format: 'text' })));
    eq((await L('styles')).length, 8);
  });
  await t('detectIdentifiers', async () => eq((await L('detectIdentifiers', { text: 'veja 10.1000/xyz123' }))[0].type, 'doi'));
  await t('resolveIdentifier via fetch (Crossref falso)', async () => {
    globalThis.fetch = async (u) => (String(u).includes('api.crossref.org') ? json({ message: { type: 'journal-article', title: ['Titulo Crossref'], author: [{ family: 'Doe', given: 'Jane' }], issued: { 'date-parts': [[2020]] }, DOI: '10.5555/abc', 'container-title': ['Rev'] } }) : json({}, 404));
    const r = await L('resolveIdentifier', { text: '10.5555/abc', enrich: false });
    eq(r.item.title, 'Titulo Crossref'); eq(r.source, 'crossref');
  });
  await t('importDialog: PDF do seletor -> item + arquivo em arquivos/ + readFile', async () => {
    const { PDFDocument } = require('pdf-lib');
    const d = await PDFDocument.create(); d.setTitle('Um artigo importado do celular'); d.setAuthor('Maria Teste'); d.addPage([200, 200]);
    const bytes = await d.save();
    E.log.picks.push([{ name: 'artigo.pdf', bytes }]);
    globalThis.fetch = async () => { throw new Error('offline'); };
    const r = await L('importDialog', {});
    eq(r.added, 1);
    const it = (await L('list', { text: 'importado' })).items[0];
    eq(it.title, 'Um artigo importado do celular');
    const f = it.files[0];
    ok(E.disk.has(`/Documents/Biblioteca do Editor/arquivos/${f.path}`), 'PDF não foi para o Filesystem');
    const back = await L('readFile', { id: it.id });
    eq(Buffer.from(back).subarray(0, 5).toString(), '%PDF-');
    // arquivo preguiçoso (reabertura do app): hidrata na leitura
    E.fs.__seed(`/Documents/Biblioteca do Editor/arquivos/${f.path}`, null, 1, bytes.length);
    eq(Buffer.from(await L('readFile', { id: it.id })).length, bytes.length);
  });
  await t('anotações, coleções e projetos', async () => {
    const it = (await L('list', { text: 'lamport' })).items[0];
    const c = await L('createCollection', { name: 'Leituras' });
    await L('addToCollection', { ids: [it.id], collectionId: c.id });
    eq((await L('list', { collection: c.id })).total, 1);
    const a = await L('addAnnotation', { id: it.id, annotation: { type: 'highlight', page: 1, rects: [{ x: 0, y: 0, w: 1, h: 0.1 }], text: 'trecho' } });
    eq((await L('listAnnotations', {})).length, 1); ok(a.id);
    const p = await L('createProject', { name: 'Tese' }); eq((await L('projects', {}))[0].id, p.id);
  });
  await t('exportDialog compartilha o arquivo; chooseDir/importar pasta dão erro claro', async () => {
    const r = await L('exportDialog', { format: 'bibtex' }); ok(E.log.shared.some((s) => /referencias\.bib$/.test(s[0]))); ok(r.count >= 2);
    await rejects(L('chooseDir', {}), /celular/); await rejects(L('importDialog', { folder: true }), /celular/);
  });
  await t('método inexistente', () => rejects(L('naoExiste', {}), /desconhecido/));

  console.log('latex');
  const X = (c, a) => BK.latex.invoke(c, a);
  let proj;
  await t('create + open + tree + settings', async () => {
    proj = await X('latex:create', { template: 'example', name: 'Meu Artigo' });
    eq(proj, '/Documents/Projetos LaTeX/Meu Artigo');
    const o = await X('latex:open', { root: proj });
    eq(o.settings.main, 'main.tex'); ok(o.tree.some((f) => f.path === 'referencias.bib'));
    ok(E.disk.has(proj + '/main.tex'), 'projeto não persistiu');
    eq((await X('latex:recent', {})).length, 1);
  });
  await t('write/read/create/rename/delete/search/wordcount/symbols', async () => {
    await X('latex:write', { root: proj, file: 'cap.tex', text: 'Olá mundo \\label{sec:cap} teste' });
    eq((await X('latex:read', { root: proj, file: 'cap.tex' })).text, 'Olá mundo \\label{sec:cap} teste');
    await X('latex:rename', { root: proj, from: 'cap.tex', to: 'sub/cap2.tex' });
    ok((await X('latex:tree', { root: proj })).some((f) => f.path === 'sub/cap2.tex'));
    eq((await X('latex:search', { root: proj, query: 'mundo' }))[0].file, 'sub/cap2.tex');
    ok((await X('latex:wordcount', { root: proj, main: 'main.tex' })).words > 10);
    const s = await X('latex:symbols', { root: proj }); ok(s.labels.includes('sec:intro')); eq(s.cites[0].key, 'lamport1994');
    await X('latex:delete', { root: proj, file: 'sub' });
    ok(!(await X('latex:tree', { root: proj })).some((f) => f.path.startsWith('sub')));
    await rejects(X('latex:read', { root: proj, file: '../x' }), /fora do projeto/);
  });
  await t('ZIP: baixar e importar de volta; copy; delete-project', async () => {
    const z = await X('latex:save-zip', { root: proj });
    ok(E.disk.has(z) && E.log.shared.some((s) => s[0] === z));
    E.log.picks.push([{ name: 'Importado.zip', bytes: E.disk.get(z) }]);
    const dir = await X('latex:import-zip', {});
    eq(dir, '/Documents/Projetos LaTeX/Importado');
    ok(E.fs.existsSync(dir + '/main.tex'));
    const cp = await X('latex:copy', { root: proj, name: 'Cópia' }); ok(E.fs.existsSync(cp + '/main.tex'));
    await X('latex:delete-project', { path: cp }); ok(!E.fs.existsSync(cp)); ok(![...E.disk.keys()].some((k) => k.startsWith(cp + '/')));
  });
  await t('engine-info (wasm), SyncTeX indisponível, LuaLaTeX recusado com mensagem', async () => {
    const i = await X('latex:engine-info', {}); eq(i.kind, 'wasm'); eq(i.synctex, false);
    await rejects(X('latex:forward', {}), /SyncTeX/);
    const r = await X('latex:compile', { root: proj, main: 'main.tex', engine: 'lualatex' });
    eq(r.ok, false); ok(/LuaLaTeX/.test(r.problems[0].message));
  });
  await t('compile sem rede: mensagem clara (sem travar)', async () => {
    const r = await X('latex:compile', { root: proj, main: 'main.tex' });
    eq(r.ok, false); ok(/baixar o compilador/.test(r.problems[0].message), r.problems[0].message);
  });

  console.log('git');
  const G = (c, a) => BK.git.invoke(c, a);
  const gitOk = [];
  BK.git.onLoginDone((d) => gitOk.push(d));
  const ghMock = async (u, o = {}) => {
    u = String(u); const auth = (o.headers || {}).Authorization;
    if (u.endsWith('/user')) return auth === 'Bearer ghp_aaaaaaaaaaaaaaaaaaaaaaaa' ? json({ login: 'ana', id: 42, name: 'Ana Teste' }) : json({ message: 'Bad credentials' }, 401);
    if (/\/user\/repos\?/.test(u)) return json([{ full_name: 'ana/tese', description: 'd', private: true, updated_at: '2026-01-01T00:00:00Z', html_url: 'https://github.com/ana/tese' }]);
    if (u.endsWith('/user/repos') && o.method === 'POST') return json({ clone_url: 'https://github.com/ana/' + JSON.parse(o.body).name + '.git', html_url: 'https://github.com/ana/' + JSON.parse(o.body).name });
    return json({}, 404);
  };
  globalThis.fetch = ghMock;
  await t('sem conta: available/accounts; commit exige identidade', async () => {
    eq((await G('git:available', {})).ghAuth, false);
    eq((await G('git:status', { root: proj })).repo, false);
    await G('git:init', { root: proj }).then(() => { throw new Error('deveria exigir conta'); }, (e) => ok(/Conecte sua conta/.test(e.message), e.message));
  });
  await t('login: token ruim recusado; login-start abre a página do token e pede o token', async () => {
    await rejects(G('git:set-token', { token: 'abc' }), /não parece um token/);
    await rejects(G('git:set-token', { token: 'ghp_bbbbbbbbbbbbbbbbbbbbbbbb' }), /inválido/);
    E.log.asked.push('ghp_aaaaaaaaaaaaaaaaaaaaaaaa');
    const s = await G('git:login-start', {});
    ok(/personal-access-tokens/.test(s.url) && E.log.opened.some((u) => /personal-access-tokens/.test(u)));
    await new Promise((r) => setTimeout(r, 300));
    ok(gitOk.some((d) => d.ok && /ana/.test(d.message)), JSON.stringify(gitOk));
    eq((await G('git:accounts', {})).accounts[0].login, 'ana');
    eq((await G('git:user', {})).email, '42+ana@users.noreply.github.com');
  });
  await t('init + commit + status + history + diff + file-at (isomorphic-git real)', async () => {
    await G('git:init', { root: proj });
    let s = await G('git:status', { root: proj });
    eq(s.repo, true); eq(s.changes.length, 0); eq(s.hasCommits, true); eq(s.branch, 'main');
    await X('latex:write', { root: proj, file: 'main.tex', text: fs.readFileSync(path.join(root, 'scripts/fixtures/mobile-latex/main.tex'), 'utf8') });
    await X('latex:write', { root: proj, file: 'novo.tex', text: 'novo' });
    s = await G('git:status', { root: proj });
    eq(s.changes.map((c) => c.code + c.file).sort(), ['?novo.tex', 'Mmain.tex']);
    eq(await G('git:commit', { root: proj, message: 'segundo' }), true);
    eq(await G('git:commit', { root: proj, message: 'nada' }), false);
    const h = await G('git:history', { root: proj });
    eq(h.map((c) => c.subject), ['segundo', 'Início do histórico']);
    eq(h[0].author, 'Ana Teste'); ok(h[0].files.some((f) => f.file === 'novo.tex' && f.status === 'A') && h[0].files.some((f) => f.file === 'main.tex' && f.status === 'M'));
    ok(/^[-+]/m.test(await G('git:diff', { root: proj, hash: h[0].hash, file: 'main.tex' })));
    eq(await G('git:file-at', { root: proj, hash: h[0].hash, file: 'novo.tex' }), 'novo');
    eq((await G('git:history', { root: proj, file: 'novo.tex' })).length, 1);
    ok([...E.disk.keys()].some((k) => k.startsWith(proj + '/.git/')), '.git não persistiu');
    ok(E.fs.existsSync(proj + '/.gitignore'));
  });
  await t('repos (REST), create repo (REST + push via http injetado), link, push sem auth do servidor', async () => {
    eq((await G('git:repos', {}))[0].nameWithOwner, 'ana/tese');
    const reqs = [];
    globalThis.__mobileGitHttp = { request: async (r) => { reqs.push([r.method, r.url, r.headers.Authorization]); return { url: r.url, method: r.method, statusCode: 403, statusMessage: 'Forbidden', headers: {}, body: (async function* () { yield new Uint8Array(0); })() }; } };
    await rejects(G('git:create', { root: proj, name: 'meu-artigo', visibility: 'private' }), /permiss|Sem permissão/);
    ok(reqs.some((r) => /github\.com\/ana\/meu-artigo\.git\/info\/refs/.test(r[1])), 'push não chegou ao endereço do repositório: ' + JSON.stringify(reqs));
    await G('git:link', { root: proj, url: 'https://github.com/ana/meu-artigo.git' });
    eq((await G('git:status', { root: proj })).github, 'ana/meu-artigo');
    delete globalThis.__mobileGitHttp;
  });
  await t('logout', async () => { await G('git:logout', { login: 'ana' }); eq((await G('git:accounts', {})).accounts, []); });

  console.log('claude');
  const K = (c, a) => BK.claude.invoke(c, a);
  const evs = [];
  BK.claude.onEvent((e) => evs.push(e));
  await t('status: só chave de API, modelos sonnet/opus/haiku, padrão sonnet', async () => {
    const s = await K('claude:status', {});
    eq(s.model, 'claude-sonnet-5-5'); eq(s.models.map((m) => m.id), ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5']);
    eq(s.keySource, null); eq(s.canLogin, false);
  });
  await t('login da conta -> "No celular use a chave de API" + abre console.anthropic.com/settings/keys', async () => {
    await rejects(K('claude:login', {}), /No celular use a chave de API/);
    ok(E.log.opened.includes('https://console.anthropic.com/settings/keys'));
    await rejects(K('claude:cc-login', {}), /chave de API/);
  });
  await t('send sem chave / chave inválida', async () => {
    await rejects(K('claude:send', { conv: 'c0', mode: 'word', text: 'oi' }), /chave da API/);
    await rejects(K('claude:set-key', { key: 'xyz' }), /não parece uma chave/);
  });
  const seen = [];
  globalThis.CapacitorWebFetch = async (u, o) => {
    u = String(u); seen.push([u, Object.fromEntries(new Headers(o.headers))]);
    if (u.includes('/v1/models')) return json({ data: [{ id: 'claude-sonnet-5-5', display_name: 'Sonnet' }], has_more: false, first_id: null, last_id: null });
    if (u.includes('/v1/messages')) {
      seen.body = JSON.parse(o.body);
      return sse([
        ['message_start', { type: 'message_start', message: { id: 'm1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } }],
        ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
        ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Olá ' } }],
        ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'celular' } }],
        ['content_block_stop', { type: 'content_block_stop', index: 0 }],
        ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }],
        ['message_stop', { type: 'message_stop' }],
      ]);
    }
    return json({}, 404);
  };
  await t('set-key válida guarda (Preferences) e send faz streaming direto na API com o cabeçalho do navegador', async () => {
    const key = 'sk-ant-api03-' + 'a'.repeat(30);
    const s = await K('claude:set-key', { key });
    eq(s.keySource, 'saved'); ok(!JSON.stringify(s).includes(key.slice(12, 30)), 'chave vazou no status');
    eq(E.prefs.get('claude-api-key'), key);
    const r = await K('claude:send', { conv: 'c1', mode: 'word', text: 'Diga olá', context: 'doc' });
    ok(r.usage.input > 0);
    eq(evs.filter((e) => e.type === 'text').map((e) => e.text).join(''), 'Olá celular');
    ok(evs.some((e) => e.type === 'done'));
    const call = seen.find((x) => x[0].includes('/v1/messages'));
    ok(/^https:\/\/api\.anthropic\.com\/v1\/messages/.test(call[0])); eq(call[1]['anthropic-dangerous-direct-browser-access'], 'true'); eq(call[1].authorization, 'Bearer ' + key);
    eq(seen.body.model, 'claude-sonnet-5-5'); ok(seen.body.stream === true);
  });
  await t('save-settings: modelo desconhecido volta ao padrão; clear-key', async () => {
    eq((await K('claude:save-settings', { patch: { model: 'claude-opus-5-5' } })).model, 'claude-opus-5-5');
    eq((await K('claude:save-settings', { patch: { model: 'gpt-x' } })).model, 'claude-sonnet-5-5');
    eq((await K('claude:clear-key', {})).keySource, null);
  });

  console.log('update');
  const U = (m, a) => BK.update.invoke(m, a);
  const ustates = [];
  BK.update.onState((s) => ustates.push(s.status));
  const rel = (tag, assets) => ({ tag_name: tag, name: tag, body: 'Notas', published_at: '2026-12-01T00:00:00Z', draft: false, prerelease: false, assets });
  await t('release nova com .apk -> available (+ eventos) e install abre o APK no navegador', async () => {
    globalThis.fetch = async (u) => { calls.push(String(u)); return json(rel('v9.0.0', [{ name: 'Editor-de-Documentos-9.0.0.AppImage', browser_download_url: 'https://x/a.AppImage' }, { name: 'Editor-de-Documentos-9.0.0.apk', size: 1234, browser_download_url: 'https://github.com/eddieandrews/editor-de-documentos-releases/releases/download/v9.0.0/Editor-de-Documentos-9.0.0.apk' }])); };
    const s = await U('check');
    eq(s.status, 'available'); eq(s.version, '9.0.0'); eq(s.asset.name, 'Editor-de-Documentos-9.0.0.apk'); eq(s.current, '2.16.1');
    ok(calls.some((c) => c === 'https://api.github.com/repos/eddieandrews/editor-de-documentos-releases/releases/latest'));
    ok(ustates.includes('checking') && ustates.includes('available'));
    const r = await U('install'); eq(r.status, 'ready');
    ok(E.log.opened.some((u) => /\.apk$/.test(u)));
  });
  await t('later / skip / setAuto / sem .apk -> uptodate / sem rede -> erro só no manual', async () => {
    eq((await U('later')).dismissed, true);
    eq((await U('skip', '9.0.0')).skipped, '9.0.0'); eq((await U('setAuto', false)).autoCheck, false);
    eq(E.prefs.get('update-prefs').autoCheck, false);
    globalThis.fetch = async () => json(rel('v9.0.0', [{ name: 'x.deb', browser_download_url: 'https://x/x.deb' }]));
    eq((await U('check')).status, 'uptodate');
    globalThis.fetch = async () => { throw new Error('offline'); };
    eq((await U('check')).status, 'error');
    await U('openReleasePage'); ok(E.log.opened.some((u) => /releases\/latest$/.test(u)));
  });

  if (!process.argv.includes('--no-latex')) await realLatex();
  console.log(`\n${pass} ok, ${fail} falhas`);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
}

// Compilação real (BusyTeX/TeX Live em WebAssembly) numa janela oculta do Electron, servida por http://127.0.0.1 (contexto seguro).
async function realLatex() {
  console.log('latex (compilação real, janela oculta do Electron)');
  let electron;
  try { electron = require('electron'); } catch { /* fora do node_modules */ }
  if (typeof electron !== 'string') { console.log('  skip Electron indisponível'); return; }
  const { common, alias, bundleBackend } = B;
  await esbuild.build({ ...common(), entryPoints: [path.join(__dirname, 'mobile-test-env.js')], outfile: path.join(tmp, 'page-env.js'), alias: { ...alias, fs: path.join(root, 'src/mobile/shims/fs.js') } });
  await esbuild.build({ ...common(), entryPoints: [path.join(root, 'src/mobile/backends/index.js')], outfile: path.join(tmp, 'page-index.js') });
  await bundleBackend('latex', path.join(tmp, 'page-latex.js'));
  const main = fs.readFileSync(path.join(root, 'scripts/fixtures/mobile-latex/main.tex'), 'utf8');
  const bib = fs.readFileSync(path.join(root, 'scripts/fixtures/mobile-latex/refs.bib'), 'utf8');
  const runner = `
const { app, BrowserWindow } = require('electron'); const http = require('http'); const fs = require('fs'); const path = require('path');
const dir = ${JSON.stringify(tmp)};
const files = { '/page-env.js': 'page-env.js', '/page-index.js': 'page-index.js', '/mobile-backend-latex.js': 'page-latex.js', '/siglum-worker.js': ${JSON.stringify(path.join(root, 'node_modules/@siglum/engine/src/worker.js'))} };
const srv = http.createServer((q, s) => { if (q.url === '/') { s.setHeader('content-type', 'text/html'); return s.end('<script src="page-env.js"></script><script src="page-index.js"></script>'); }
  const f = files[q.url]; if (!f) { s.statusCode = 404; return s.end(); } s.setHeader('content-type', 'text/javascript'); s.end(fs.readFileSync(path.isAbsolute(f) ? f : path.join(dir, f))); }).listen(0, '127.0.0.1');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadURL('http://127.0.0.1:' + srv.address().port + '/');
  const timer = setTimeout(() => { console.log('RESULT ' + JSON.stringify({ error: 'timeout' })); app.exit(0); }, 400000);
  const code = '(async () => { const X = (c, a) => window.__mobileBackends.latex.invoke(c, a); const root = await X("latex:create", { template: "blank", name: "Real" });' +
    ' await X("latex:write", { root, file: "main.tex", text: ' + JSON.stringify(${JSON.stringify(main)}) + ' }); await X("latex:write", { root, file: "refs.bib", text: ' + JSON.stringify(${JSON.stringify(bib)}) + ' });' +
    ' const t0 = Date.now(); const r = await X("latex:compile", { root, main: "main.tex", engine: "pdflatex" }); const t1 = Date.now(); const r2 = await X("latex:compile", { root, main: "main.tex", engine: "pdflatex" });' +
    ' return { ok: r.ok, head: r.pdfData ? String.fromCharCode(...r.pdfData.slice(0, 5)) : "", size: r.pdfData ? r.pdfData.length : 0, problems: r.problems.map((p) => p.type + ": " + p.message).slice(0, 5), bibtex: r.log.includes("bibtex"), undefinedCite: /Citation .lamport1994. .* undefined/.test(r.log), first: t1 - t0, second: Date.now() - t1, pdfOnDisk: window.__env.fs.existsSync(root + "/.saida-latex/main.pdf"), second_ok: r2.ok }; })()';
  try { console.log('RESULT ' + JSON.stringify(await win.webContents.executeJavaScript(code))); } catch (e) { console.log('RESULT ' + JSON.stringify({ error: String(e) })); }
  clearTimeout(timer); app.exit(0);
});`;
  const runnerFile = path.join(tmp, 'runner.js');
  fs.writeFileSync(runnerFile, runner);
  const r = spawnSync(electron, [runnerFile], { encoding: 'utf8', timeout: 420000, windowsHide: true });
  const line = (r.stdout || '').split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) { fail++; console.log('  FAIL sem resultado do Electron: ' + String(r.stderr || '').slice(0, 300)); return; }
  const res = JSON.parse(line.slice(7));
  console.log('  ' + JSON.stringify(res));
  if (res.error || (res.problems && res.problems.some((p) => /baixar/.test(p)))) { console.log('  skip sem rede para baixar o compilador: ' + (res.error || res.problems.join('; '))); return; }
  await t('compila artigo com amsmath/graphicx/booktabs/hyperref/BibTeX -> PDF válido', () => { ok(res.ok, JSON.stringify(res.problems)); eq(res.head, '%PDF-'); ok(res.size > 20000); ok(res.pdfOnDisk, 'PDF não foi gravado em .saida-latex'); ok(!res.undefinedCite, 'citação ficou indefinida'); ok(res.second_ok); });
}

main().catch((e) => { console.error(e); process.exit(1); });
