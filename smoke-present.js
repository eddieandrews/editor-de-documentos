// Teste do modo Apresentação: abre do modo Documentos, avança com PageDown (como um passador) e sai com Esc.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  setTimeout(() => { console.error("FALHOU: timeout"); app.exit(1); }, 400000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (w, js, ms = 15000) => { for (let t = 0; t < ms; t += 150) { try { if (await w.webContents.executeJavaScript(js)) return true; } catch { /* carregando */ } await wait(150); } return false; };
  const key = (w, k) => { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); };
  const shot = async (w, name) => { if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), (await w.webContents.capturePage()).toPNG()); };

  win.webContents.once('did-finish-load', async () => {
    try {
      await until(win, '!!window.__editor');
      const paras = Array.from({ length: +(process.env.SMOKE_PARAS || 28) }, (_, i) => `<p>Parágrafo ${i + 1}: texto de exemplo para a apresentação, com conteúdo suficiente para ocupar a página.</p>`).join('');
      await win.webContents.executeJavaScript(`window.__editor.commands.setContent('<h1>Título da apresentação</h1>${paras}')`);
      if (process.env.SMOKE_IMAGES) {
        // documento pesado: várias imagens grandes (como slides colados no documento)
        await win.webContents.executeJavaScript(`(() => {
          const imgs = [];
          for (let k = 0; k < ${+process.env.SMOKE_IMAGES}; k++) {
            const c = document.createElement('canvas'); c.width = 1600; c.height = 900;
            const x = c.getContext('2d'); const d = x.createImageData(1600, 900);
            for (let i = 0; i < d.data.length; i += 4) { d.data[i] = (i * 7 + k * 50) % 255; d.data[i + 1] = Math.random() * 255; d.data[i + 2] = (i >> 9) % 255; d.data[i + 3] = 255; }
            x.putImageData(d, 0, 0);
            imgs.push('<h2>Slide ' + (k + 1) + '</h2><p><img src="' + c.toDataURL('image/png') + '" width="600"></p>');
          }
          window.__editor.commands.insertContent(imgs.join(''));
        })()`);
      }
      await wait(800);
      const tc = Date.now(); await win.webContents.executeJavaScript(`document.querySelector('[data-act="presentStart"]').click()`);
      let pw = null;
      for (let t = 0; t < 100 && !pw; t++) { pw = BrowserWindow.getAllWindows().find((w) => w !== win); await wait(150); }
      console.log('janela abriu em (s):', (Date.now() - tc) / 1000); check(pw, 'janela de apresentação não abriu');
      if (pw) {
        const t0 = Date.now(); check(await until(pw, '!!window.__present', 120000), 'apresentação não carregou o PDF'); console.log('tempo até mostrar (s):', (Date.now() - t0) / 1000);
        const st = await pw.webContents.executeJavaScript('({ page: __present.page, part: __present.part, parts: __present.parts, pages: __present.pages, w: innerWidth, h: innerHeight })');
        console.log('estado inicial', JSON.stringify(st));
        check(st.pages >= 1 && st.page === 1, 'páginas');
        if (st.w > st.h) check(st.parts >= 2, `página em pé numa tela larga deveria ter 2+ partes: ${st.parts}`);
        await wait(700);
        await shot(pw, 'present-1');
        key(pw, 'PageDown');
        await wait(700);
        const s2 = await pw.webContents.executeJavaScript('({ page: __present.page, part: __present.part })');
        check(st.parts > 1 ? s2.part === 1 && s2.page === 1 : s2.page === 2, `PageDown: ${JSON.stringify(s2)}`);
        await shot(pw, 'present-2');
        key(pw, 'PageUp');
        await wait(500);
        const s3 = await pw.webContents.executeJavaScript('({ page: __present.page, part: __present.part })');
        check(s3.page === 1 && s3.part === 0, `PageUp: ${JSON.stringify(s3)}`);
        key(pw, 'Escape');
        for (let t = 0; t < 40 && !pw.isDestroyed(); t++) await wait(150);
        check(pw.isDestroyed(), 'Esc não fechou a apresentação');
      }
      // de novo, sem editar: usa o PDF guardado (deve ser instantâneo)
      {
        const t1 = Date.now();
        await win.webContents.executeJavaScript(`document.querySelector('[data-act="presentStart"]').click()`);
        let pw3 = null;
        for (let t = 0; t < 60 && !pw3; t++) { pw3 = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed()); await wait(100); }
        check(pw3 && await until(pw3, '!!window.__present', 60000), 'segunda apresentação não abriu');
        console.log('segunda vez, pronta em (s):', (Date.now() - t1) / 1000);
        if (pw3) { key(pw3, 'Escape'); for (let t = 0; t < 40 && !pw3.isDestroyed(); t++) await wait(150); }
      }
      // botão "Apresentar" da barra de título abre o menu
      await win.webContents.executeJavaScript(`document.querySelector('.tb-present-dd').click()`);
      check(await until(win, `[...document.querySelectorAll('.menu button')].some(b => /PDF do computador/.test(b.textContent))`), 'menu Apresentar não abriu');
      await win.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      // PDF do computador (o mesmo caminho do "Abrir com" e de arrastar o arquivo)
      const pdf = path.join(require('os').tmpdir(), 'apresentar-teste.pdf');
      fs.writeFileSync(pdf, await win.webContents.printToPDF({}));
      const r = await win.webContents.executeJavaScript(`window.api.presentOpen({ source: 'path', data: ${JSON.stringify(pdf)} })`);
      check(r && r.ok, `abrir PDF do disco: ${JSON.stringify(r)}`);
      let pw2 = null;
      for (let t = 0; t < 60 && !pw2; t++) { pw2 = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed()); await wait(150); }
      check(pw2 && await until(pw2, '!!window.__present && __present.pages >= 1'), 'PDF do disco não apareceu');
      const rec = await win.webContents.executeJavaScript('window.api.presentRecent()');
      check(rec.some((x) => x.path === pdf), 'PDF não entrou nos recentes');
      if (pw2) { key(pw2, 'Escape'); for (let t = 0; t < 40 && !pw2.isDestroyed(); t++) await wait(150); }
    } catch (e) { errors.push(String(e && e.stack || e)); }
    if (errors.length) { console.error(`FALHOU: ${errors.join(' | ')}`); app.exit(1); return; }
    console.log('SMOKE APRESENTACAO OK');
    app.exit(0);
  });
};
