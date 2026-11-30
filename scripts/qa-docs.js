// Exploração (QA) do modo Documentos: clica em tudo e coleta erros. Uso: QA_DOCS=1 SHOTS=<pasta> node scripts/smoke-run.js word
const fs = require('fs');
const os = require('os');
const path = require('path');
module.exports = (win) => {
  const errors = []; const notes = [];
  const note = (m) => { notes.push(m); console.log('NOTA:', m); };
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning') errors.push(`console[${e.level}]: ${e.message}`); });
  win.webContents.on('render-process-gone', (_e, d) => errors.push('render gone ' + d.reason));
  process.on('uncaughtException', (e) => errors.push('main: ' + e.stack));
  setTimeout(() => { console.error('timeout', errors); process.exit(1); }, 280000);
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shots = process.env.SHOTS;
  const shot = async (n) => { if (shots) fs.writeFileSync(path.join(shots, `docs-${n}.png`), (await win.webContents.capturePage()).toPNG()); };
  const key = async (k, mods = ['control']) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); await wait(80); };
  const cleanup = () => run(`document.querySelectorAll('.overlay, .menu').forEach(o => o.remove()); document.querySelector('.cmdk') && !document.querySelector('.cmdk').hidden && document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})); true`);
  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      await run(`localStorage.clear(); document.fonts.ready.then(() => true)`);
      await wait(1200);
      await run(`window.__editor.commands.setContent('<h1>Titulo</h1><p>Texto de exemplo para teste com varias palavras.</p><p>Segundo paragrafo.</p>'); window.__editor.commands.focus('end'); true`);
      // ---- cada seção do trilho ----
      const tabs = await run(`[...document.querySelectorAll('#tabs [data-tab]')].map(t => t.dataset.tab)`);
      for (const t of tabs) {
        await run(`{ const b = document.querySelector('#tabs [data-tab="${t}"]'); if (b && !b.hidden) b.click(); } true`);
        await wait(250);
        await shot('tab-' + t);
        await cleanup();
        await run(`document.querySelector('#tabs [data-tab="text"]').click(); true`);
        await run(`document.getElementById('backstage') && (document.getElementById('backstage').hidden = true); true`);
      }
      // ---- cada botão data-act / data-menu, painel a painel ----
      const SKIP = /^(goStart|goSheet|goSlides|goPdf|goBoard|goLatex|closeDoc|presentStart|presentMenu|presentPdf|presentHere|readAloud|exportDoc|save|claude.*|closeBackstage|navOpen)$/;
      const panels = await run(`[...document.querySelectorAll('#ribbon .panel')].map(p => p.dataset.panel)`);
      for (const p of panels) {
        const items = await run(`(() => { const pn = document.querySelector('#ribbon [data-panel="${p}"]'); return [...pn.querySelectorAll('button[data-act], button[data-menu]')].map(b => b.dataset.act ? 'act:' + b.dataset.act : 'menu:' + b.dataset.menu); })()`);
        for (const it of items) {
          const [kind, name] = it.split(':');
          if (kind === 'act' && SKIP.test(name)) continue;
          await run(`window.__editor.commands.setContent('<h1>Titulo</h1><p>Texto de exemplo para teste.</p><p>Outro.</p>'); window.__editor.commands.setTextSelection({from:3,to:9}); true`);
          await run(`document.querySelector('#tabs [data-tab="${p}"]')?.click(); true`);
          await wait(60);
          const r = await run(`(async () => { const b = document.querySelector('#ribbon [data-panel="${p}"] button[data-${kind === 'act' ? 'act' : 'menu'}="${name}"]'); if (!b) return 'nobtn'; if (b.disabled) return 'disabled'; b.click(); await new Promise(r => setTimeout(r, 120)); return { menu: document.querySelectorAll('.menu').length, dlg: document.querySelectorAll('.dialog').length, ov: document.querySelectorAll('.overlay').length }; })()`);
          if (typeof r === 'object' && (r.menu || r.dlg)) { const sn = `${p}-${name}`; if (process.env.SHOT_ALL) await shot(sn); }
          await cleanup();
          await run(`document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true`);
          await wait(40);
        }
      }
      note('botões percorridos: ' + panels.join(','));
      // ---- paleta Ctrl+K: executa todos os comandos listados (exceto navegação) ----
      await key('K'); await wait(200);
      const cmds = await run(`[...document.querySelectorAll('.cmdk-it .nm')].map(n => n.textContent)`);
      note('comandos na paleta: ' + cmds.length);
      await shot('cmdk');
      await cleanup();
      // ---- Arquivo: cada item ----
      await run(`document.querySelector('#tabs [data-tab="file"]').click(); true`); await wait(300);
      for (const bs of ['home', 'new', 'open', 'info', 'saveas', 'print', 'export']) {
        await run(`document.querySelector('.bs-nav [data-bs="${bs}"]')?.click(); true`); await wait(bs === 'print' ? 2500 : 400);
        await shot('arquivo-' + bs);
        const txt = await run(`document.getElementById('bsContent').innerText.length`);
        if (!txt && bs !== 'print') note('Arquivo/' + bs + ' vazio');
      }
      await run(`document.querySelector('#backstage [data-act="closeBackstage"]').click(); true`); await wait(200);
      // ---- imagem, tabela, localizar, desfazer, zoom ----
      const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9QzwAEjDAGNzYAAEIuA/0yNWoZAAAAAElFTkSuQmCC';
      await run(`window.__editor.chain().focus('end').setImage({src:'${png}'}).run(); true`); await wait(300);
      note('aba imagem visível: ' + await run(`!document.querySelector('#tabs [data-tab=picture]').hidden`));
      await shot('imagem');
      await run(`window.__editor.chain().focus('end').insertTable({rows:3,cols:3,withHeaderRow:true}).run(); true`); await wait(300);
      for (const a of ['rowAbove','rowBelow','colLeft','colRight','mergeCells','splitCell']) { await run(`document.querySelector('[data-act="${a}"]')?.click(); true`); await wait(80); }
      await shot('tabela');
      await run(`window.__editor.commands.undo(); window.__editor.commands.redo(); true`);
      for (const z of ['zoomIn','zoomIn','zoomOut','zoom100','onePage','pageWidth']) { await run(`document.querySelector('[data-act="${z}"]')?.click(); true`); await wait(150); }
      await run(`document.querySelector('[data-act="printLayout"]')?.click(); true`);
      // ---- Mais (overflow) em 1000px ----
      await cleanup();
      await run(`document.querySelector('[data-act="closeNav"]')?.click(); document.querySelector('#tabs [data-tab="text"]').click(); window.__editor.commands.focus('end'); true`);
      win.setSize(1000, 800); await wait(700);
      await shot('narrow-text');
      await run(`document.querySelector('.more-btn').click(); true`); await wait(300);
      await shot('narrow-mais');
      const items = await run(`document.querySelectorAll('.more-pop button, .sh-pop button, [class*=more] .pop button').length`);
      note('itens no Mais: ' + items + ' pop hidden=' + await run("JSON.stringify({h: document.querySelector('.more-pop').hidden, n: document.querySelector('.more-pop').children.length, d: getComputedStyle(document.querySelector('.more-pop')).display, o: getComputedStyle(document.querySelector('.more-pop')).opacity, top: (document.elementFromPoint(600,160)||{}).className})"));
      await cleanup();
      for (const t of ['insert', 'review', 'view']) { await run(`document.querySelector('#tabs [data-tab="${t}"]').click(); true`); await wait(300); await shot('narrow-' + t); }
      win.setSize(1500, 950); await wait(400);
      if (errors.length) { console.log('ERROS:\n - ' + errors.join('\n - ')); }
      console.log('QA FIM');
      process.exit(0);
    } catch (e) { console.error(e.stack || e, errors); process.exit(1); }
  });
};
