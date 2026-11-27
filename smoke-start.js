// Teste de fumaça da tela inicial: escolher LaTeX troca a interface inteira, e "Trocar" volta.
const fs = require('fs');
const path = require('path');

module.exports = (win) => {
  const fail = (m) => { console.error('FALHOU:', m); process.exit(1); };
  setTimeout(() => fail('timeout'), 60000);
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (name) => { if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      await wait(600);
      if (!(await run(`!!document.querySelector('[data-go="latex-blank"]')`))) fail('tela inicial sem as opções');
      if (await run(`!!document.querySelector('.app-present, [data-go="present-file"], [data-go="present-pdf"]')`)) fail('o card/modo Apresentar deveria ter sido removido');
      if (!(await run(`!!document.querySelector('.mode.board-mode [data-go="board-new"]') && !!document.querySelector('.st-nav [data-go="board-open"]')`))) fail('tela inicial sem o Quadro branco');
      await shot('s1-inicio');
      await run(`document.querySelector('.mode [data-go="latex-example"]').click(); true`);
      await new Promise((r) => win.webContents.once('did-finish-load', r));
      await wait(800);
      if (!(await run(`document.body.classList.contains('latex') && !!document.querySelector('.dialog')`))) fail('não abriu o modo LaTeX com o diálogo de novo projeto');
      await shot('s2-latex');
      await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); document.querySelector('#backstage [data-act="goStart"]').click(); true`);
      await new Promise((r) => win.webContents.once('did-finish-load', r));
      await wait(400);
      await run(`document.querySelector('[data-go="word-new"]').click(); true`);
      await new Promise((r) => win.webContents.once('did-finish-load', r));
      await wait(800);
      if (!(await run(`!!window.__editor && !document.body.classList.contains('latex')`))) fail('não abriu o modo Documentos');
      console.log('SMOKE INICIO OK');
      process.exit(0);
    } catch (e) { fail(e.stack || e); }
  });
};
