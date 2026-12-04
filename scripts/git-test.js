// Testa o fluxo do GitHub com um repositório remoto LOCAL (não cria nada na sua conta).
// Uso: node scripts/git-test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const G = require('../latex/git');
const P = require('../latex/project');

(async () => {
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'git-teste-'));
  const remote = path.join(base, 'remoto.git');
  execFileSync('git', ['init', '--bare', '-b', 'main', remote]);
  const a = path.join(base, 'a');
  P.createProject(a, 'example', 'Teste');

  // vincular + enviar
  await G.link(a, remote);
  let r = await G.push(a, 'Primeira versão');
  check(r.committed, 'primeiro envio não criou commit');
  let s = await G.status(a);
  check(s.repo && s.changes.length === 0 && s.ahead === 0, `status após envio: ${JSON.stringify(s)}`);

  // outra pessoa altera pelo "GitHub" (outra cópia) e envia
  const b = path.join(base, 'b');
  await G.clone(remote, b);
  fs.appendFileSync(path.join(b, 'referencias.bib'), '\n% comentário vindo do GitHub\n');
  await G.push(b, 'Alteração remota');

  // aqui: edição local em outro arquivo + puxar = junta as duas
  fs.appendFileSync(path.join(a, 'main.tex'), '\n% edição local\n');
  r = await G.pull(a);
  check(r.updated, 'puxar não trouxe a alteração remota');
  check(fs.readFileSync(path.join(a, 'referencias.bib'), 'utf8').includes('vindo do GitHub'), 'arquivo remoto não chegou');
  check(fs.readFileSync(path.join(a, 'main.tex'), 'utf8').includes('edição local'), 'edição local se perdeu');
  r = await G.push(a, 'Junta tudo');
  s = await G.status(a);
  check(s.ahead === 0 && s.behind === 0, `após juntar e enviar: ${JSON.stringify(s)}`);

  // conflito: mesma linha alterada nos dois lados -> nada muda e a mensagem explica
  await G.pull(b);
  const edit = (dir, txt) => { const f = path.join(dir, 'main.tex'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('Seu Nome', txt)); };
  edit(b, 'Autor B');
  await G.push(b, 'B muda o autor');
  edit(a, 'Autor A');
  let conflict = null;
  try { await G.pull(a); } catch (e) { conflict = e.message; }
  check(conflict && conflict.includes('main.tex'), `conflito não detectado: ${conflict}`);
  check(fs.readFileSync(path.join(a, 'main.tex'), 'utf8').includes('Autor A') && !fs.readFileSync(path.join(a, 'main.tex'), 'utf8').includes('<<<<<<<'), 'conflito deixou o arquivo bagunçado');
  let pushErr = null;
  try { await G.push(a, 'tentativa'); } catch (e) { pushErr = e.message; }
  check(pushErr && /Receber atualizações/.test(pushErr), `envio rejeitado sem explicação: ${pushErr}`);

  // histórico, diferença e restauração
  const h = await G.history(a, 'main.tex');
  check(h.length >= 3 && h[0].files.length, `histórico: ${h.length}`);
  const d = await G.diff(a, h[0].hash, 'main.tex');
  check(d.includes('Autor A') || d.includes('edição local') || d.length > 0, 'diff vazio');
  const old = await G.fileAt(a, h[h.length - 1].hash, 'main.tex');
  check(old.includes('Seu Nome'), 'versão antiga não recuperada');

  // vincular a um repositório que já tem arquivos e usa o ramo "master" (histórias sem relação)
  const remote2 = path.join(base, 'remoto2.git');
  execFileSync('git', ['init', '--bare', '-b', 'master', remote2]);
  const seed = path.join(base, 'semente');
  execFileSync('git', ['clone', remote2, seed], { stdio: 'ignore' });
  fs.writeFileSync(path.join(seed, 'LEIAME.md'), '# Repositório existente\n');
  execFileSync('git', ['-C', seed, '-c', 'user.name=T', '-c', 'user.email=t@t', 'add', '-A']);
  execFileSync('git', ['-C', seed, '-c', 'user.name=T', '-c', 'user.email=t@t', 'commit', '-m', 'inicial']);
  execFileSync('git', ['-C', seed, 'push', 'origin', 'master'], { stdio: 'ignore' });
  const c = path.join(base, 'c');
  P.createProject(c, 'blank', 'Novo');
  await G.link(c, remote2);
  r = await G.pull(c);
  check(fs.existsSync(path.join(c, 'LEIAME.md')) && fs.existsSync(path.join(c, 'main.tex')), 'vincular a repositório existente não juntou os arquivos');
  s = await G.status(c);
  check(s.branch === 'master', `ramo local deveria seguir o do GitHub (master): ${s.branch}`);
  await G.push(c, 'Projeto LaTeX');
  s = await G.status(c);
  check(s.ahead === 0 && s.changes.length === 0, `envio após vincular: ${JSON.stringify(s)}`);
  check(G.friendly('fatal: unable to access ... Could not resolve host: github.com').includes('internet'), 'mensagem amigável de rede');
  check(/Git .*não foi encontrado/.test(G.friendly('spawn git ENOENT')), 'mensagem amigável: sem git');
  check(/não está conectado/.test(G.friendly('To get started with GitHub CLI, please run:  gh auth login')), 'mensagem amigável: sem login');
  check(/mesmas linhas/.test(G.friendly('CONFLICT (content): Merge conflict in main.tex')), 'mensagem amigável: conflito');
  check(/Puxar|Receber/.test(G.friendly('! [rejected] main -> main (fetch first)')), 'mensagem amigável: envio rejeitado');

  fs.rmSync(base, { recursive: true, force: true });
  if (errors.length) { console.error('FALHOU:\n - ' + errors.join('\n - ')); process.exit(1); }
  console.log('GIT OK');
})().catch((e) => { console.error(e); process.exit(1); });
