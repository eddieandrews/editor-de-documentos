// Teste de fumaça da tela inicial: grade de ferramentas, tela de projetos, voltar, remover da lista, excluir (Lixeira),
// e a entrada nos modos LaTeX e Documentos.
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (win) => {
  const fail = (m) => { console.error('FALHOU:', m); process.exit(1); };
  setTimeout(() => fail('timeout'), 90000);
  const run = (js) => win.webContents.executeJavaScript(js).catch((e) => { console.error('JS:', js.slice(0, 200)); throw e; });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => { if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const reloaded = () => new Promise((r) => win.webContents.once('did-finish-load', r));
  const ok = async (js, msg) => { if (!(await run(js))) fail(msg); };
  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      await wait(600);
      // arquivos temporários (nunca arquivos reais do usuário)
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'start-smoke-'));
      const fDel = path.join(tmp, 'apagar-me.xlsx');
      const fKeep = path.join(tmp, 'tirar-da-lista.xlsx');
      fs.writeFileSync(fDel, 'x'); fs.writeFileSync(fKeep, 'y');
      await run(`localStorage.setItem('sheet-recent', ${JSON.stringify(JSON.stringify([fDel, fKeep]))}); true`);

      // 1) grade de ferramentas, sem listas de recentes
      await ok(`document.querySelectorAll('#modes .mode').length >= 6 && ['word','sheet','slides','latex','pdf','board'].every((id) => !!document.querySelector('#modes [data-tool="'+id+'"]'))`, 'grade de ferramentas incompleta');
      await ok(`!document.querySelector('#recDocs, #recTex, .cols') && document.getElementById('projects').hidden`, 'a tela inicial ainda mostra recentes');
      await shot('s1-ferramentas');

      // 1a) aviso de atualização (versão falsa via UPDATE_MOCK, sem rede nem gh): cartão no topo com as Novidades,
      // "Atualizar agora" só simula o download (nada é instalado) e "Depois" esconde o cartão
      const until = async (js, ms = 8000) => { for (let t = 0; t < ms; t += 150) { if (await run(js)) return true; await wait(150); } return false; };
      if (!(await until(`!!document.querySelector('.upd-banner:not([hidden])') && document.querySelector('.upd-banner').textContent.includes('Nova versão 99.0.0')`))) fail('o aviso de atualização não apareceu na tela inicial');
      await ok(`document.querySelectorAll('.upd-banner .upd-notes li').length === 2 && !!document.querySelector('.upd-banner .upd-notes b') && !!document.querySelector('.upd-banner .upd-notes code')`, 'as novidades da versão não foram renderizadas');
      await ok(`document.querySelector('.upd-banner').getBoundingClientRect().top < document.getElementById('modes').getBoundingClientRect().top`, 'o cartão de atualização não fica acima das ferramentas');
      await shot('s1a-atualizacao');
      await run(`document.querySelector('.upd-banner [data-upd="install"]').click(); true`);
      if (!(await until(`document.querySelector('.upd-banner').textContent.includes('Modo de teste')`))) fail('o download simulado não terminou (ou tentou instalar de verdade)');
      await run(`document.querySelector('.upd-banner [data-upd="later"]').click(); true`);
      if (!(await until(`document.querySelector('.upd-banner').hidden`))) fail('"Depois" não escondeu o aviso');

      // 1b) cada cartão abre a tela de projetos (com Novo/Abrir/pesquisa) e o botão voltar retorna
      for (const id of ['word', 'sheet', 'slides', 'latex', 'pdf', 'board']) {
        await run(`document.querySelector('#modes [data-tool="${id}"]').click(); true`);
        await wait(700);
        await ok(`!document.getElementById('projects').hidden && document.getElementById('tools').hidden && document.getElementById('pjTitle').textContent.trim().length > 0 && !!document.getElementById('pjNew') && !!document.getElementById('pjOpen')`, `cartão ${id}: tela de projetos incompleta`);
        await ok(`document.getElementById('pjTitle').getBoundingClientRect().width > 0 && document.getElementById('pjNew').getBoundingClientRect().width > 0`, `cartão ${id}: título/botão Novo invisíveis`);
        await run(`document.getElementById('back').click(); true`);
        await wait(250);
        await ok(`document.getElementById('projects').hidden && !document.getElementById('tools').hidden`, `cartão ${id}: voltar não funcionou`);
      }

      // 2) clicar numa ferramenta mostra a tela de projetos
      await run(`document.querySelector('#modes [data-tool="sheet"]').click(); true`);
      await wait(800);
      await ok(`!document.getElementById('projects').hidden && document.getElementById('tools').hidden && /Planilhas/.test(document.getElementById('pjTitle').textContent)`, 'não abriu a tela de projetos');
      await ok(`document.querySelectorAll('#pjGrid .pj[data-path]').length === 2 && !!document.getElementById('pjNew') && !!document.getElementById('pjOpen') && !!document.getElementById('pjSearch')`, 'projetos recentes não listados');
      await run(`{ const s = document.getElementById('pjSearch'); s.value = 'apagar'; s.dispatchEvent(new Event('input')); } true`);
      await ok(`document.querySelectorAll('#pjGrid .pj[data-path]').length === 1`, 'a pesquisa não filtrou');
      await run(`{ const s = document.getElementById('pjSearch'); s.value = ''; s.dispatchEvent(new Event('input')); } true`);
      await shot('s2-projetos');

      // 3) voltar
      await run(`document.getElementById('back').click(); true`);
      await wait(300);
      await ok(`document.getElementById('projects').hidden && !document.getElementById('tools').hidden`, 'voltar não funcionou');
      await run(`document.querySelector('#modes [data-tool="sheet"]').click(); true`);
      await wait(800);

      // 4) remover da lista (o arquivo continua no disco)
      const item = (name) => `[...document.querySelectorAll('#pjGrid .pj[data-path]')].find((e) => e.dataset.path.endsWith(${JSON.stringify(name)}))`;
      const clickMenu = (label) => run(`[...document.querySelectorAll('.menu .mi')].find((b) => b.textContent.includes(${JSON.stringify(label)})).click(); true`);
      await run(`${item('tirar-da-lista.xlsx')}.querySelector('[data-menu]').click(); true`);
      await wait(200);
      await clickMenu('Remover da lista');
      await wait(300);
      await ok(`!${item('tirar-da-lista.xlsx')} && !!${item('apagar-me.xlsx')} && !JSON.parse(localStorage.getItem('sheet-recent')).some((p) => p.endsWith('tirar-da-lista.xlsx'))`, 'remover da lista falhou');
      if (!fs.existsSync(fKeep)) fail('remover da lista apagou o arquivo');

      // 5) excluir: confirmação e o arquivo sai do lugar (Lixeira)
      await run(`${item('apagar-me.xlsx')}.querySelector('[data-menu]').click(); true`);
      await wait(200);
      await clickMenu('Excluir');
      await wait(300);
      await ok(`/Lixeira/.test(document.querySelector('.dialog')?.textContent || '')`, 'sem diálogo de confirmação com menção à Lixeira');
      await run(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Excluir').click(); true`);
      for (let i = 0; i < 30 && fs.existsSync(fDel); i++) await wait(200);
      if (fs.existsSync(fDel)) fail('excluir não moveu o arquivo para fora da pasta');
      await wait(300);
      await ok(`!${item('apagar-me.xlsx')}`, 'o item excluído continua na lista');
      await shot('s3-apos-excluir');
      fs.rmSync(tmp, { recursive: true, force: true });

      // 6) LaTeX lista também a pasta Projetos LaTeX
      const proj = path.join(process.env.SMOKE_LATEX_DIR, 'Smoke Lista');
      fs.mkdirSync(proj, { recursive: true });
      fs.writeFileSync(path.join(proj, 'main.tex'), '\\documentclass{article}\\begin{document}x\\end{document}');
      await run(`document.getElementById('back').click(); true`);
      await wait(200);
      await run(`document.querySelector('#modes [data-tool="latex"]').click(); true`);
      await wait(800);
      await ok(`[...document.querySelectorAll('#pjGrid .pj[data-path]')].some((e) => e.dataset.path.endsWith('Smoke Lista'))`, 'LaTeX não listou a pasta Projetos LaTeX');
      fs.rmSync(proj, { recursive: true, force: true });

      // 7) entrada nos modos: LaTeX (novo projeto de exemplo) e volta para a tela inicial (ferramentas)
      await run(`document.getElementById('pjNew').click(); true`);
      await wait(200);
      await run(`[...document.querySelectorAll('.menu .mi')].find((b) => b.textContent.includes('exemplo')).click(); true`);
      await reloaded();
      await wait(800);
      await ok(`document.body.classList.contains('latex') && !!document.querySelector('.dialog')`, 'não abriu o modo LaTeX com o diálogo de novo projeto');
      await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); document.querySelector('#backstage [data-act="goStart"]').click(); true`);
      await reloaded();
      await wait(400);
      await ok(`!document.getElementById('tools').hidden && document.getElementById('projects').hidden`, 'voltar do modo não caiu na tela de ferramentas');
      await run(`document.querySelector('#modes [data-tool="word"]').click(); true`);
      await wait(500);
      await run(`document.getElementById('pjNew').click(); true`);
      await reloaded();
      await wait(800);
      await ok(`!!window.__editor && !document.body.classList.contains('latex')`, 'não abriu o modo Documentos');
      console.log('SMOKE INICIO OK');
      process.exit(0);
    } catch (e) { fail(e.stack || e); }
  });
};
