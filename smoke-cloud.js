// Teste da nuvem com uma pasta "do Drive" simulada: salvar no Drive, PDF automático,
// recarregar quando o arquivo muda "na nuvem" e conflito com alterações não salvas.
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (win) => {
  const mode = process.env.SMOKE_MODE.replace('cloud-', '');
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 150000);
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (js, ms = 15000) => { for (let t = 0; t < ms; t += 200) { try { if (await run(js)) return true; } catch { /* carregando */ } await wait(200); } return false; };
  const untilFs = async (fn, ms = 15000) => { for (let t = 0; t < ms; t += 200) { if (fn()) return true; await wait(200); } return false; };
  const shot = async (name) => { if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const drive = path.resolve(process.env.SMOKE_CLOUD_DIR);
  const appDir = path.join(drive, 'Editor de Documentos');

  win.webContents.once('did-finish-load', async () => {
    try {
      check(await until('!!document.querySelector(".tb-cloud")'), 'botão Drive não apareceu');
      if (mode === 'word') {
        const file = path.join(appDir, 'Relatório nuvem.docx');
        process.env.SMOKE_SAVE = file;
        fs.mkdirSync(appDir, { recursive: true });
        await run("window.__editor.commands.setContent('<h1>Relatório</h1><p>Versão local.</p>')");
        await run("document.querySelector('[data-act=\"save\"]').click()");
        check(await untilFs(() => fs.existsSync(file)), 'docx não foi salvo no Drive');
        check(await until('/No Drive/.test(document.querySelector(".tb-cloud").textContent)'), 'indicador "No Drive"');
        check(await untilFs(() => fs.existsSync(file.replace('.docx', '.pdf')), 15000), 'PDF automático não foi criado');
        await shot('cloud-word');
        // alguém editou "na nuvem": o app recarrega sozinho
        const { exportDocx } = require('./docx/export');
        await wait(1500);
        fs.writeFileSync(file, await exportDocx({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Versão que veio da nuvem.' }] }] }, undefined, 'x'));
        check(await until('/Versão que veio da nuvem/.test(window.__editor.getText())', 15000), 'não recarregou a versão da nuvem');
        // com alteração local não salva: pergunta
        await run("window.__editor.commands.insertContentAt(0, 'Minha edição. ')");
        await wait(500);
        fs.writeFileSync(file, await exportDocx({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Outra versão da nuvem.' }] }] }, undefined, 'x'));
        check(await until('/mudou na nuvem/.test(document.querySelector(".dialog")?.textContent || "")', 15000), 'conflito: diálogo não apareceu');
        await shot('cloud-word-conflict');
        await run("[...document.querySelectorAll('.dialog .btn')].find(b => /da nuvem/.test(b.textContent)).click()");
        check(await until('/Outra versão da nuvem/.test(window.__editor.getText())'), 'conflito: "usar a da nuvem" não carregou');
      }
      if (mode === 'sheet') {
        const file = path.join(appDir, 'Planilha nuvem.xlsx');
        process.env.SMOKE_SAVE_SHEET = file;
        fs.mkdirSync(appDir, { recursive: true });
        await until('!!window.__sheet');
        await run('__sheet.book.input(0, 0, "Total"); __sheet.book.input(0, 1, "=SOMA(2;3)"); __sheet.save(true)');
        check(await untilFs(() => fs.existsSync(file)), 'xlsx não foi salvo no Drive');
        check(await untilFs(() => fs.existsSync(file.replace('.xlsx', '.pdf')), 15000), 'PDF automático da planilha');
      }
      if (mode === 'latex') {
        await until('!!window.__latexOpen');
        const root = await run("window.api.call('latex:create', { template: 'blank', name: 'Projeto Nuvem' }).then(r => r.value)");
        const dest = await run(`window.api.call('cloud:copy-project', { root: ${JSON.stringify(root)} }).then(r => r.value)`);
        check(dest && dest.startsWith(drive), `cópia para o Drive: ${dest}`);
        await run(`window.__latexOpen(${JSON.stringify(dest)})`);
        check(await until('window.__latex.editor.file === "main.tex"'), 'projeto do Drive não abriu');
        check(await until('/No Drive/.test(document.querySelector(".tb-cloud").textContent)', 8000), 'indicador "No Drive" (LaTeX)');
        await wait(1500);
        const mainTex = path.join(dest, 'main.tex');
        fs.writeFileSync(mainTex, fs.readFileSync(mainTex, 'utf8').replace('\\begin{document}', '\\begin{document}\nTexto vindo da nuvem.'));
        check(await until("window.__latex.editor.text().includes('Texto vindo da nuvem.')", 15000), 'LaTeX não recarregou o arquivo da nuvem');
        await run("document.querySelector('#backstage [data-act=\"closeBackstage\"]').click()");
        check(await untilFs(() => fs.existsSync(path.join(dest, 'main.pdf')), 60000), 'PDF na pasta do projeto');
        await shot('cloud-latex');
      }
    } catch (e) { errors.push(String(e && e.stack || e)); }
    if (errors.length) { console.error(`FALHOU:\n${errors.join('\n')}`); app.exit(1); return; }
    console.log(`SMOKE NUVEM ${mode.toUpperCase()} OK`);
    app.exit(0);
  });
};
