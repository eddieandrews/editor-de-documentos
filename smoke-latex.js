// Teste de fumaça do modo LaTeX no aplicativo real.
// Uso: npm run smoke:latex   (SHOTS=<pasta> salva capturas de tela)
const fs = require('fs');
const path = require('path');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  const fail = (m) => { console.error('FALHOU:', m); require('electron').app.exit(1); throw new Error('encerrado'); };
  setTimeout(() => fail(`timeout\n - ${errors.join('\n - ')}`), 480000);
  const run = (js) => win.webContents.executeJavaScript(js).catch((e) => { throw new Error(`${e.message}\n   em: ${js.replace(/\s+/g, ' ').slice(0, 160)}`); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (js, ms = 30000) => { for (let t = 0; t < ms; t += 150) { if (await run(js)) return true; await wait(150); } return false; };
  const shots = process.env.SHOTS;
  const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  win.webContents.on('console-message', (e) => { if (e.level === 'error') { errors.push(`console: ${e.message}`); console.error(`[console] ${e.message} (${e.sourceId}:${e.lineNumber})`); } });

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      win.webContents.setBackgroundThrottling(false); // janela em segundo plano não pode travar o pdf.js (usa requestAnimationFrame)
      win.showInactive();
      await run(`window.addEventListener('error', (e) => console.error('PILHA ' + (e.error && e.error.stack))); window.addEventListener('unhandledrejection', (e) => console.error('PILHA ' + (e.reason && e.reason.stack))); const ce = console.error; console.error = (...a) => ce(...a.map((x) => (x && x.stack ? 'PILHA ' + x.stack : x))); true`);
      await wait(800);
      check(await run(`!document.getElementById('backstage').hidden`), 'sem projeto, a tela Arquivo deve aparecer');
      check(await run(`document.body.classList.contains('shell') && !!document.querySelector('#tabs .rail-item') && document.querySelectorAll('#backstage .bs-tile [data-icon="latexApp"], #backstage .bs-tile svg').length > 0`), 'shell/logos na tela Arquivo');
      check(await run(`!/TeX/.test(document.getElementById('bsContent').innerText.replace(/LaTeX/g, ''))`), 'tela Arquivo ainda mostra texto "TeX"');
      await shot('l1-arquivo');

      // ---------- cria e abre o projeto de exemplo ----------
      const root = await run(`window.api.call('latex:create', { template: 'example', name: 'Teste Smoke' }).then(r => r.value)`);
      check(root && fs.existsSync(path.join(root, 'main.tex')), 'projeto não criado');
      await run(`window.__latexOpen(${JSON.stringify(root)}).then(() => document.getElementById('backstage').hidden = true)`);
      const compiled = await until(`document.body.classList.contains('has-pdf') && !window.__latex.compiling && document.querySelectorAll('#pdfPages canvas').length > 0`, 90000);
      check(compiled, 'PDF não apareceu após compilar: ' + await run(`JSON.stringify({ c: window.__latex.compiling, root: window.__latex.root, probs: window.__latex.problems.slice(0, 3), log: ((window.__latex.lastCompile || {}).log || '').slice(-400), classes: document.body.className, canv: document.querySelectorAll('#pdfPages canvas').length, pages: window.__latex.pdf.pageCount })`));
      await wait(500);
      const st = await run(`(() => { const S = window.__latex; return {
        errors: S.problems.filter(p => p.type === 'error').map(p => p.message), main: S.settings.main, file: S.file,
        tree: [...document.querySelectorAll('#tree .ti')].map(b => b.dataset.path), outline: document.querySelectorAll('#outline .ti').length,
        pages: S.pdf.pageCount, status: document.getElementById('sbCompile').textContent }; })()`);
      check(st.errors.length === 0, `erros no exemplo: ${st.errors.join(' | ')}`);
      check(st.main === 'main.tex' && st.file === 'main.tex', `documento principal/arquivo aberto: ${st.main}/${st.file}`);
      check(st.tree.includes('main.tex') && st.tree.includes('referencias.bib'), `árvore: ${st.tree}`);
      check(st.outline === 3, `estrutura com ${st.outline} seções (esperado 3)`);
      check(st.pages >= 1 && /Compilado/.test(st.status), `páginas ${st.pages}, status "${st.status}"`);
      await shot('l2-projeto');

      // ---------- painel lateral recolhível (botão + Ctrl+B + memória) e divisória código/PDF ----------
      const sideW = () => run(`document.getElementById('sidebar').getBoundingClientRect().width`);
      check(await sideW() > 100, 'painel lateral deveria começar visível');
      await run(`document.querySelector('[data-act="toggleSidebar"]').click(); true`);
      check(await run(`document.body.classList.contains('no-side') && localStorage.getItem('latex-sidebar') === '0'`) && await sideW() === 0, 'botão não recolheu o painel lateral / não lembrou o estado');
      await run(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true })); true`);
      check(await run(`!document.body.classList.contains('no-side') && localStorage.getItem('latex-sidebar') === '1'`) && await sideW() > 100, 'Ctrl+B não reabriu o painel lateral: ' + await run(`JSON.stringify({ c: document.body.className, ls: localStorage.getItem('latex-sidebar'), ov: document.querySelectorAll('.overlay').length, w: document.getElementById('sidebar').getBoundingClientRect().width })`));
      check(await run(`!!document.querySelector('.resizer[data-resize="pdf"]')`), 'divisória código/PDF ausente');
      const w0 = await run(`document.getElementById('pdfPane').getBoundingClientRect().width`);
      await run(`(() => { const r = document.querySelector('.resizer[data-resize="pdf"]').getBoundingClientRect(); const x = r.left + 3, y = r.top + 100; document.querySelector('.resizer[data-resize="pdf"]').dispatchEvent(new MouseEvent('mousedown', { clientX: x, clientY: y, bubbles: true })); document.dispatchEvent(new MouseEvent('mousemove', { clientX: x + 150, clientY: y, bubbles: true })); document.dispatchEvent(new MouseEvent('mouseup', { clientX: x + 150, bubbles: true })); return true; })()`);
      check(await run(`document.getElementById('pdfPane').getBoundingClientRect().width`) < w0 - 50, 'arrastar a divisória não redimensionou o PDF');

      // ---------- citação resolvida pelo BibTeX (no .aux) ----------
      const aux = fs.readFileSync(path.join(root, '.saida-latex', 'main.aux'), 'latin1');
      check(/\\bibcite\{lamport1994\}/.test(aux), 'bibliografia não resolvida');

      // ---------- erro: aparece com linha, no editor e nos logs ----------
      await run(`(() => { const v = window.__latex.editor.view; const l = v.state.doc.line(20); v.dispatch({ changes: { from: l.to, insert: ' \\\\comandoQueNaoExiste' } }); return true; })()`);
      const gotErr = await until(`window.__latex.problems.some(p => p.type === 'error' && p.line === 20)`, 60000);
      check(gotErr, `erro da linha 20 não detectado: ${JSON.stringify(await run('window.__latex.problems.slice(0,3)'))}`);
      await wait(400);
      if (process.env.DEBUG_COMPILE) { await wait(6000); console.log(await run(`JSON.stringify(window.__latex.compileLog) + ' | texto tem erro: ' + window.__latex.editor.text().includes('comandoQue')`)); }
      check(await run(`!document.getElementById('badgeErr').hidden && document.querySelectorAll('.cm-lintRange-error, .cm-lint-marker-error').length > 0`), 'erro não marcado no editor/insígnia');
      await run(`document.querySelector('#titlebar .logs-btn').click(); true`);
      await wait(200);
      check(await run(`document.querySelectorAll('#logView .log-card.error').length >= 1`), 'cartão de erro nos logs');
      await shot('l3-logs');
      await run(`document.querySelector('#logView .log-card.error').click(); true`);
      await wait(200);
      check(await run(`window.__latex.editor.view.state.doc.lineAt(window.__latex.editor.view.state.selection.main.head).number === 20`), 'clicar no erro não levou à linha 20');
      await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf(' \\\\comandoQueNaoExiste'); v.dispatch({ changes: { from: i, to: i + 21 } }); return true; })()`);
      check(await until(`!window.__latex.compiling && window.__latex.problems.every(p => p.type !== 'error') && document.body.classList.contains('has-pdf')`, 60000), 'não voltou a compilar sem erros');
      await run(`document.querySelector('#titlebar .logs-btn').classList.contains('on') && document.querySelector('#titlebar .logs-btn').click(); true`);

      // ---------- autocompletar ----------
      // digita "\secti" no fim da linha 18 e pede as sugestões
      const typeAt18 = (txt, back = 0) => run(`(() => { const e = window.__latex.editor; const v = e.view; const l = v.state.doc.line(18); v.dispatch({ changes: { from: l.to, insert: ${JSON.stringify(txt)} }, selection: { anchor: l.to + ${JSON.stringify(txt)}.length - ${back} }, userEvent: 'input.type' }); v.focus(); e.complete(); return true; })()`);
      const undoAt18 = (txt) => run(`(() => { const e = window.__latex.editor; e.closeComplete(); const v = e.view; const l = v.state.doc.line(18); if (l.text.endsWith(${JSON.stringify(txt)})) v.dispatch({ changes: { from: l.to - ${JSON.stringify(txt)}.length, to: l.to } }); return true; })()`);
      await typeAt18('\\secti');
      const ac = await until(`[...document.querySelectorAll('.cm-tooltip-autocomplete li')].some(li => li.textContent.includes('\\\\section'))`, 4000);
      check(ac, 'autocompletar não sugeriu \\section');
      await shot('l4-autocompletar');
      await undoAt18('\\secti');
      // \ref{ sugere os rótulos do projeto
      await typeAt18('\\ref{}', 1);
      const refs = await until(`[...document.querySelectorAll('.cm-tooltip-autocomplete li')].some(li => li.textContent.includes('sec:intro'))`, 4000);
      if (!refs) console.log('DEBUG ref:', await run(`JSON.stringify({ labels: window.__latex.symbols.labels, tip: [...document.querySelectorAll('.cm-tooltip-autocomplete li')].map(li => li.textContent).slice(0, 5), line: window.__latex.editor.view.state.doc.lineAt(window.__latex.editor.view.state.selection.main.head).text })`));
      check(refs, 'autocompletar de \\ref não sugeriu sec:intro');
      await undoAt18('\\ref{}');
      check(await run(`window.__latex.editor.view.state.doc.line(18).text.endsWith('direita.')`), 'linha 18 não voltou ao original');
      await until(`!window.__latex.compiling`, 30000);

      // ---------- SyncTeX: código -> PDF -> código ----------
      const line = await run(`window.__latex.editor.text().split('\\n').findIndex(l => l.includes('é referenciada como')) + 1`);
      await run(`(() => { window.__latex.editor.gotoLine(${line}); return true; })()`);
      await run(`window.__latexActions().syncToPdf(); true`);
      const mark = await until(`!!document.querySelector('.sync-mark')`, 8000);
      check(mark, 'SyncTeX código->PDF não marcou o PDF');
      await shot('l5-synctex');
      if (mark) {
        await run(`window.__latex.editor.gotoLine(1); true`);
        await run(`(() => { const m = document.querySelector('.sync-mark').getBoundingClientRect(); const el = document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: m.left + m.width / 2, clientY: m.top + m.height / 2 })); return true; })()`);
        const back = await until(`Math.abs(window.__latex.editor.view.state.doc.lineAt(window.__latex.editor.view.state.selection.main.head).number - ${line}) <= 1`, 8000);
        check(back, `SyncTeX PDF->código não voltou à linha ${line}`);
      }

      // ---------- botões da faixa ----------
      await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('Conclusão}'); v.dispatch({ selection: { anchor: i, head: i + 9 } }); return true; })()`);
      await run(`document.querySelector('#ribbon [data-act="bold"]').click(); true`);
      check(await run(`window.__latex.editor.text().includes('\\\\textbf{Conclusão}')`), 'botão Negrito não gerou \\textbf');
      await run(`window.__latex.editor.view.dispatch({ changes: { from: 0, to: 0 } }); true; true`);
      for (const [tab, name] of [['insert', 'l6-inserir'], ['compile', 'l7-compilar'], ['github', 'l8-github'], ['view', 'l9-exibir']]) {
        await run(`document.querySelector('#tabs [data-tab="${tab}"]').click(); true`);
        await wait(250);
        await shot(name);
      }
      await run(`document.querySelector('#tabs [data-tab="home"]').click(); true`);
      if (shots) { // paleta Tradicional (só capturas)
        await run(`window.__pal = document.documentElement.dataset.palette; localStorage.setItem('app-palette', 'tradicional'); document.documentElement.dataset.palette = 'tradicional'; true`);
        await wait(300); await shot('l6b-tradicional');
        await run(`localStorage.setItem('app-palette', window.__pal || 'cereja'); document.documentElement.dataset.palette = window.__pal || 'cereja'; true`);
      }

      // paleta de comandos (Ctrl+K e Ctrl+Shift+P) acha comandos de todas as seções
      for (const [shift, label] of [[false, 'Ctrl+K'], [true, 'Ctrl+Shift+P']]) {
        await run(`window.__latex.editor.view.focus(); window.dispatchEvent(new KeyboardEvent('keydown', { key: ${shift ? "'P'" : "'k'"}, ctrlKey: true, shiftKey: ${shift}, bubbles: true, cancelable: true })); true`);
        check(await until(`!!document.querySelector('.cmdk:not([hidden])')`, 3000), `${label} não abriu a paleta`);
        if (!shift) {
          await run(`(() => { const i = document.querySelector('.cmdk input'); i.value = 'links no pdf'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
          await wait(250);
          check(await run(`/Links no PDF/i.test(document.querySelector('.cmdk').innerText)`), 'paleta não achou "Links no PDF"');
          await shot('l11-paleta');
        }
        await run(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); true`);
        await wait(150);
      }
      check(await run(`!!document.querySelector('#titlebar [data-act="compile"]') && !!document.querySelector('#titlebar #badgeErr')`), 'compilar/insígnia no cabeçalho');

      // diálogos
      const dlg = async (act, label) => {
        await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); window.__latexActions()['${act}'](); true`);
        const ok = await until(`!!document.querySelector('.dialog')`, 5000);
        check(ok, `diálogo ${label}`);
        return ok;
      };
      if (await dlg('symbols', 'Símbolos')) {
        await run(`document.querySelector('.symbols [data-s="alpha"]').click(); true`);
        check(await run(`window.__latex.editor.text().includes('\\\\alpha')`), 'símbolo não inserido');
        await shot('l10-simbolos');
        // \alpha fora de $...$ é erro de LaTeX: desfaz para não afetar o resto do teste
        await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('\\\\alpha '); v.dispatch({ changes: { from: i, to: i + 7 } }); return true; })()`);
      }
      if (await dlg('wordCount', 'Contar Palavras')) {
        check(await until(`/Total/.test(document.querySelector('.dialog').textContent)`, 5000), 'contagem de palavras vazia');
      }
      if (await dlg('figure', 'Figura')) await shot('l11-figura');
      if (await dlg('citeBib', 'Citação')) check(await run(`document.querySelector('.dialog').textContent.includes('lamport1994')`), 'citação não lista o .bib');
      if (await dlg('ref', 'Referência')) check(await run(`document.querySelector('.dialog').textContent.includes('eq:einstein')`), 'referência não lista rótulos');
      await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); true`);

      // ---------- busca no projeto ----------
      await run(`window.__latexActions().projectSearch(); true`);
      await run(`(() => { const i = document.getElementById('ps-q'); i.value = 'Lamport'; i.dispatchEvent(new Event('input')); return true; })()`);
      check(await until(`document.querySelectorAll('.sr-hit').length >= 2`, 5000), 'busca no projeto');
      await run(`document.querySelector('#searchView [data-close]').click(); true`);

      // ---------- novo arquivo + \input ----------
      await run(`window.api.call('latex:create-file', { root: ${JSON.stringify(root)}, file: 'capitulos/extra.tex', text: '\\\\section{Extra}\\nTexto extra.\\n' })`);
      await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('\\\\bibliographystyle'); v.dispatch({ changes: { from: i, insert: '\\\\input{capitulos/extra}\\n' } }); return true; })()`);
      await run(`window.__latexActions().refreshTree(); true`);
      check(await until(`!window.__latex.compiling && window.__latex.lastCompile && window.__latex.problems.every(p => p.type !== 'error') && [...document.querySelectorAll('#tree .ti')].some(b => b.dataset.path === 'capitulos')`, 60000), 'arquivo incluído não compilou/apareceu');

      // ---------- histórico (git local) ----------
      await run(`window.__latexActions().history(); true`);
      if (await until(`!!document.getElementById('hv-init')`, 8000)) {
        await run(`document.getElementById('hv-init').click(); true`);
        check(await until(`document.querySelectorAll('.hv-commit').length >= 1`, 20000), 'histórico não ativou');
        await run(`document.querySelector('.hv-commit').click(); true`);
        await wait(300);
        await shot('l12-historico');
      } else check(false, 'tela de histórico');
      await run(`document.querySelector('#historyView [data-close]') && document.querySelector('#historyView [data-close]').click(); true`);

      // ---------- tema escuro e layout ----------
      await run(`(() => { const s = document.getElementById('edTheme'); s.value = 'dark'; s.dispatchEvent(new Event('change')); return true; })()`);
      await wait(300);
      await shot('l13-escuro');
      await run(`(() => { const s = document.getElementById('edTheme'); s.value = 'light'; s.dispatchEvent(new Event('change')); return true; })()`);
      await run(`window.__latexActions().layoutPdf(); true`);
      check(await run(`getComputedStyle(document.getElementById('editorPane')).display === 'none'`), 'layout Somente PDF');
      await run(`window.__latexActions().layoutSplit(); true`);

      // ---------- compiladores ----------
      await run(`(() => { const s = document.getElementById('engine'); s.value = 'xelatex'; s.dispatchEvent(new Event('change')); return true; })()`);
      await wait(500);
      check(await until(`!window.__latex.compiling && window.__latex.settings.engine === 'xelatex' && window.__latex.problems.every(p => p.type !== 'error')`, 90000), 'XeLaTeX');

      // ---------- GitHub real (somente leitura): contas, lista de repositórios e importação ----------
      if (process.env.SMOKE_GITHUB) {
        await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); window.__latexActions().ghLogin(); true`);
        check(await until(`document.querySelectorAll('.gh-acc').length >= 1`, 15000), 'Contas do GitHub não listou as contas');
        console.log('contas no app:', await run(`[...document.querySelectorAll('.gh-acc b')].map(b => b.textContent).join(', ')`));
        await shot('l14-contas');
        // "Entrar em uma conta": mostra o código de uso único dentro do app (cancela sem concluir)
        await run(`[...document.querySelectorAll('.dialog .btn')].find(b => b.textContent.includes('Entrar em uma conta')).click(); true`);
        const code = await until(`/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test((document.getElementById('gl-code') || {}).textContent || '')`, 20000);
        check(code, 'tela de login não mostrou o código');
        await shot('l14b-login');
        await run(`[...document.querySelectorAll('.dialog .btn')].find(b => b.textContent === 'Cancelar').click(); true`);
        await wait(1500);
        check(await run(`!document.querySelector('.dialog')`), 'cancelar o login deixou um aviso aberto');
        await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); window.__latexActions().ghImport(); true`);
        check(await until(`document.querySelectorAll('#gi-list .gh-item').length >= 1`, 30000), 'Importar do GitHub não listou repositórios');
        console.log('repositórios no app:', await run(`document.querySelectorAll('#gi-list .gh-item').length`));
        await shot('l15-importar');
        // importa (clona) um repositório privado: valida as credenciais da conta certa
        const priv = await run(`(() => { const b = [...document.querySelectorAll('#gi-list .gh-item')].find(x => x.textContent.includes('🔒')); if (!b) return null; b.click(); return b.dataset.url; })()`);
        if (priv) {
          await run(`[...document.querySelectorAll('.dialog .btn')].find(b => b.textContent === 'Importar').click(); true`);
          const cloned = await until(`window.__latex.root && window.__latex.root.includes(${JSON.stringify(priv.split('/').pop())}) && !window.__latex.compiling`, 120000);
          if (!cloned) console.log('DEBUG importar:', await run(`JSON.stringify({ dialog: [...document.querySelectorAll('.dialog')].map(d => d.textContent.slice(0, 300)), msg: document.getElementById('sbMsg').textContent, root: window.__latex.root })`));
          check(cloned, `importar repositório privado ${priv}`);
          if (cloned) {
            const st = await run(`window.api.call('git:status', { root: window.__latex.root }).then(r => r.value)`);
            check(st.repo && st.github && st.account, `status após importar: ${JSON.stringify(st)}`);
            console.log(`importado: ${st.github} (conta ${st.account})`);
            const pulled = await run(`window.api.call('git:pull', { root: window.__latex.root }).then(r => r.ok ? 'ok' : r.error)`);
            check(pulled === 'ok', `puxar do GitHub: ${pulled}`);
            const imported = await run('window.__latex.root');
            await run(`window.__latexOpen(${JSON.stringify(root)}).then(() => true)`);
            await until(`window.__latex.root === ${JSON.stringify(root)} && !window.__latex.compiling && document.querySelectorAll('#pdfPages canvas').length > 0`, 90000);
            try { fs.rmSync(imported, { recursive: true, force: true }); } catch { /* em uso */ }
          }
        }
        await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); true`);
      }

      // ---------- PDF -> código pelo botão (meio da área visível do PDF) ----------
      await run(`window.__latex.editor.gotoLine(1); window.__latexActions().syncToCode(); true`);
      check(await until(`window.__latex.editor.view.state.doc.lineAt(window.__latex.editor.view.state.selection.main.head).number > 1`, 8000), 'botão PDF → Código não moveu o cursor');

      // ---------- Apresentar documento longo: imediato, sem recompilar ----------
      {
        const { BrowserWindow } = require('electron');
        const rootL = await run(`window.api.call('latex:create', { template: 'blank', name: 'Longo' }).then(r => r.value)`);
        fs.writeFileSync(path.join(rootL, 'main.tex'), '\\documentclass{article}\n\\begin{document}\n\\count255=0\n\\loop\n\\section{Parte \\the\\count255}\nTexto de exemplo da pagina \\the\\count255.\n\\clearpage\n\\advance\\count255 by 1\n\\ifnum\\count255<160\n\\repeat\n\\end{document}\n');
        await run(`window.__latexOpen(${JSON.stringify(rootL)}).then(() => true)`);
        check(await until(`document.body.classList.contains('has-pdf') && !window.__latex.compiling && window.__latex.pdf.pageCount >= 150`, 120000), `documento longo não compilou (páginas ${await run('window.__latex.pdf.pageCount')})`);
        const nComp = await run(`window.__latex.compileLog.length`);
        await run(`document.body.classList.add('pdf-stale'); true`); // PDF desatualizado: mesmo assim apresenta na hora
        for (const [label, act, expectPage] of [['F5', 'presentStart', 1], ['Shift+F5', 'presentHere', 1]]) {
          const t0 = Date.now();
          await run(`window.__latexActions().${act}(); true`);
          let pwl = null;
          for (let t = 0; t < 100 && !pwl; t++) { pwl = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed()); if (!pwl) await wait(20); }
          check(pwl, `${label}: janela não abriu`);
          if (!pwl) continue;
          const ok = await (async () => { for (let t = 0; t < 30000; t += 25) { try { if (await pwl.webContents.executeJavaScript('!!window.__present && !!document.querySelector("#sheet canvas")')) return true; } catch { /* carregando */ } await wait(25); } return false; })();
          const secs = (Date.now() - t0) / 1000;
          console.log(`Apresentar ${label} (160 páginas): primeira página em ${secs} s`);
          check(ok, `${label}: primeira página não apareceu`);
          check(secs < 1.5, `${label}: demorou ${secs} s (esperado < 1,5 s)`);
          if (ok) check((await pwl.webContents.executeJavaScript('__present.pages')) >= 150, `${label}: páginas`);
          check(await run(`window.__latex.compileLog.length`) === nComp && !(await run('window.__latex.compiling')), `${label}: recompilou com o PDF desatualizado`);
          pwl.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); pwl.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
          for (let t = 0; t < 40 && !pwl.isDestroyed(); t++) await wait(150);
        }
        await run(`document.body.classList.remove('pdf-stale'); true`);
        try { fs.rmSync(rootL, { recursive: true, force: true }); } catch { /* em uso */ }
      }

      // ---------- abas: clique abre em aba de pré-visualização (reaproveitada); editar ou duplo clique fixa ----------
      await run(`window.__latexOpen(${JSON.stringify(root)}).then(() => true)`);
      await until(`window.__latex.root === ${JSON.stringify(root)} && !window.__latex.compiling`, 60000);
      await run(`window.__latexActions().refreshTree(); true`);
      await until(`!!document.querySelector('#tree .ti[data-path="referencias.bib"]') && !!document.querySelector('#tree .ti[data-path="capitulos/extra.tex"]')`, 8000);
      const tabsNow = () => run(`window.__latex.tabs.map(t => t.file + (t.preview ? '~' : ''))`);
      const clickTree = async (p) => { await run(`document.querySelector('#tree .ti[data-path="${p}"]').click(); true`); await until(`window.__latex.file === '${p}'`, 5000); await wait(150); };
      await clickTree('referencias.bib');
      let tabs = await tabsNow();
      check(tabs.includes('referencias.bib~'), `clique deveria abrir aba de pré-visualização: ${tabs}`);
      check(await run(`!!document.querySelector('#fileTabs .ftab.preview.active')`) && await run(`getComputedStyle(document.querySelector('#fileTabs .ftab.preview .nm')).fontStyle === 'italic'`), 'aba de pré-visualização sem itálico');
      const n1 = tabs.length;
      await clickTree('capitulos/extra.tex');
      tabs = await tabsNow();
      check(tabs.includes('capitulos/extra.tex~') && !tabs.some((t) => t.startsWith('referencias.bib')) && tabs.length === n1, `a pré-visualização deveria ser substituída: ${tabs}`);
      await run(`(() => { const v = window.__latex.editor.view; v.dispatch({ changes: { from: v.state.doc.length, insert: '\\n% editado' } }); return true; })()`);
      tabs = await tabsNow();
      check(tabs.includes('capitulos/extra.tex') && !tabs.includes('capitulos/extra.tex~'), `editar deveria fixar a aba: ${tabs}`);
      await clickTree('referencias.bib');
      tabs = await tabsNow();
      check(tabs.includes('capitulos/extra.tex') && tabs.includes('referencias.bib~'), `nova pré-visualização ao lado da aba fixa: ${tabs}`);
      await run(`document.querySelector('#tree .ti[data-path="referencias.bib"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true`);
      await until(`window.__latex.tabs.some(t => t.file === 'referencias.bib' && !t.preview)`, 4000);
      check((await tabsNow()).includes('referencias.bib'), 'duplo clique deveria fixar a aba');
      await clickTree('capitulos/extra.tex');
      await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('\\n% editado'); if (i >= 0) v.dispatch({ changes: { from: i, to: i + 10 } }); return true; })()`);
      await clickTree('main.tex');

      // ---------- modo Visual: títulos e fórmulas renderizados (KaTeX); prévia flutuante no modo Código ----------
      await run(`(() => { const v = window.__latex.editor.view; const i = v.state.doc.toString().indexOf('\\\\begin{document}') + 16; v.dispatch({ changes: { from: i, insert: '\\n$a^2+b^2=c^2$ e \\\\[ \\\\int_0^1 x\\\\,dx \\\\] e $\\\\eqref{zz}$\\n' }, selection: { anchor: 0 } }); return true; })()`);
      await run(`document.querySelector('#viewMode [data-mode="visual"]').click(); true`);
      await run(`(() => { window.__latex.editor.view.scrollDOM.scrollTop = 0; return true; })()`);
      check(await until(`document.querySelectorAll('.cm-content .cm-math-widget .katex').length >= 2`, 6000), 'modo Visual não renderizou fórmulas com KaTeX: ' + await run(`JSON.stringify({ vis: window.__latex.editor.visual, w: document.querySelectorAll('.cm-math-widget').length, cls: document.querySelector('.cm-editor').className, sel: window.__latex.editor.view.state.selection.main.head, doc: window.__latex.editor.text().slice(-120) })`));
      check(await run(`document.querySelectorAll('.cm-content .cm-vis-sec').length >= 1 && !!document.querySelector('.cm-editor.cm-visual')`), 'modo Visual não estilizou os títulos');
      check(await run(`document.querySelectorAll('.cm-content .cm-math-err').length >= 1`), 'fórmula inválida deveria mostrar o erro em vermelho no modo Visual');
      await shot('l15-visual');
      // cursor dentro da fórmula revela o código e mostra a prévia
      const inside = await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('$a^2'); v.dispatch({ selection: { anchor: i + 3 }, scrollIntoView: true }); return i; })()`);
      await wait(250);
      check(inside > 0 && await run(`document.querySelector('.cm-content .cm-math-src') !== null`), 'a fórmula sob o cursor deveria mostrar o código');
      check(await run(`(() => { const p = document.querySelector('.cm-math-preview'); return !!p && !p.hidden && !!p.querySelector('.katex'); })()`), 'prévia flutuante da fórmula não apareceu');
      await run(`document.querySelector('#viewMode [data-mode="code"]').click(); true`);
      await wait(250);
      check(await run(`document.querySelectorAll('.cm-math-widget').length === 0 && !document.querySelector('.cm-editor.cm-visual')`), 'modo Código não deveria renderizar widgets');
      check(await run(`(() => { const p = document.querySelector('.cm-math-preview'); return !!p && !p.hidden && !!p.querySelector('.katex'); })()`), 'prévia da fórmula some no modo Código');
      // digitar atualiza a prévia; erro vira mensagem vermelha
      await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('$a^2') + 1; v.dispatch({ changes: { from: i, insert: '\\\\zzz ' }, selection: { anchor: i + 3 } }); return true; })()`);
      await wait(250);
      check(await run(`!!document.querySelector('.cm-math-preview:not([hidden]) .cm-math-err')`), 'prévia com erro deveria mostrar mensagem vermelha');
      await shot('l16-previa-formula');
      await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('\\\\begin{document}') + 16; const j = t.indexOf('{zz}$') + 6; v.dispatch({ changes: { from: i, to: j } }); return true; })()`);
      await until(`!window.__latex.compiling`, 60000);

      // ---------- links clicáveis no PDF (hyperref injetado sem alterar o .tex) ----------
      const rootK = await run(`window.api.call('latex:create', { template: 'blank', name: 'Links' }).then(r => r.value)`);
      const mainK = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\tableofcontents\n\\section{Primeira}\\label{s:a}\nVeja a Seção~\\ref{s:b}. \\url{https://example.com}\n\\newpage\n\\section{Segunda}\\label{s:b}\nTexto.\n\\end{document}\n';
      fs.writeFileSync(path.join(rootK, 'main.tex'), mainK);
      await run(`window.__latexOpen(${JSON.stringify(rootK)}).then(() => true)`);
      check(await run(`window.__latex.settings.links === 'hidelinks'`), 'projeto novo deveria vir com links clicáveis ligados');
      check(await until(`window.__latex.root === ${JSON.stringify(rootK)} && !window.__latex.compiling && document.body.classList.contains('has-pdf') && window.__latex.problems.every(p => p.type !== 'error') && window.__latex.pdf.pageCount === 2`, 90000), 'projeto de links não compilou');
      check(fs.readFileSync(path.join(rootK, 'main.tex'), 'utf8') === mainK, 'o .tex do usuário não pode ser alterado');
      check(/section\.1/.test(fs.readFileSync(path.join(rootK, '.saida-latex', 'main.toc'), 'latin1')), 'hyperref não foi carregado (sumário sem âncoras)');
      check(await until(`document.querySelectorAll('#pdfPages .pdflink[data-dest]').length >= 2 && document.querySelectorAll('#pdfPages .pdflink[data-url]').length >= 1`, 20000), 'links do PDF não aparecem no visualizador: ' + await run(`JSON.stringify({ eng: window.__latex.settings.engine, c: window.__latex.compiling, canv: document.querySelectorAll('#pdfPages canvas').length, pages: window.__latex.pdf.pageCount, hid: document.getElementById('pdfView').hidden, ch: document.getElementById('pdfView').clientHeight, shown: window.__latex.shownPdf, probs: window.__latex.problems.slice(0, 3) })`));
      await shot('l17-links');
      // clique num link interno pula para a página/posição do destino
      await wait(2500); await until(`!window.__latex.compiling`, 60000);
      check(await until(`document.querySelectorAll('#pdfPages .pdflink[data-dest]').length >= 2`, 20000), 'links sumiram depois de recompilar');
      await run(`document.getElementById('pdfView').scrollTop = 0; true`);
      const jumped = await run(`(async () => { let links = []; for (let t = 0; t < 100 && links.length < 2; t++) { links = [...document.querySelectorAll('#pdfPages .pdflink[data-dest]')]; if (links.length < 2) await new Promise(r => setTimeout(r, 150)); } const sc = document.getElementById('pdfView'); const before = sc.scrollTop; const a = links.find(l => /section\\.2/.test(l.dataset.dest)) || links[links.length - 1]; if (!a) return 'SEM LINKS ' + JSON.stringify({ c: window.__latex.compiling, hid: document.getElementById('pdfView').hidden, lv: document.getElementById('logView').hidden, pg: [...document.querySelectorAll('#pdfPages .pdfpage')].map(p => [p.offsetHeight, ...[...p.children].map(c => c.className || c.tagName)]), probs: window.__latex.problems.map(p => p.type + ':' + p.message).slice(0, 4), n: window.__latex.pdf.pageCount, root: window.__latex.root }); a.click(); await new Promise(r => setTimeout(r, 400)); return sc.scrollTop - before; })()`);
      check(typeof jumped === 'number' && jumped > 100, `clicar no link do sumário não levou à Seção 2 (rolou ${jumped}px)`);
      // desligar remove os links
      await run(`(() => { const s = document.getElementById('pdfLinks'); s.value = 'off'; s.dispatchEvent(new Event('change')); return true; })()`);
      await wait(500);
      check(await until(`!window.__latex.compiling && window.__latex.settings.links === 'off' && document.body.classList.contains('has-pdf')`, 90000), 'recompilação sem links');
      await wait(800);
      check(await until(`document.querySelectorAll('#pdfPages canvas').length > 0 && document.querySelectorAll('#pdfPages .pdflink').length === 0`, 20000), 'com links desligados o PDF não deveria ter links');

      // ---------- excluir projeto: diálogo e canal latex:delete-project ----------
      await run(`window.__latexActions().deleteProject(); true`);
      check(await until(`/não pode ser desfeita/.test(document.querySelector('.dialog')?.textContent || '')`, 3000), 'diálogo de excluir projeto sem o aviso');
      await run(`[...document.querySelectorAll('.dialog .btn')].find(b => b.textContent === 'Cancelar').click(); true`);
      check(fs.existsSync(rootK), 'cancelar não pode excluir o projeto');
      const rootD = await run(`window.api.call('latex:create', { template: 'blank', name: 'Apagar' }).then(r => r.value)`);
      await run(`window.api.call('latex:open', { root: ${JSON.stringify(rootD)} }).then(() => true)`);
      check(await run(`window.api.call('latex:recent').then(r => r.value.some(x => x.root === ${JSON.stringify(rootD)}))`), 'projeto novo deveria estar nos recentes');
      const del = await run(`window.api.call('latex:delete-project', { path: ${JSON.stringify(rootD)} })`);
      check(del.ok && !fs.existsSync(rootD), `latex:delete-project não removeu a pasta: ${JSON.stringify(del)}`);
      check(await run(`window.api.call('latex:recent').then(r => !r.value.some(x => x.root === ${JSON.stringify(rootD)}))`), 'projeto excluído continua nos recentes');
      const bad = await run(`window.api.call('latex:delete-project', { path: ${JSON.stringify(path.dirname(rootD))} })`);
      check(!bad.ok, 'não pode excluir a pasta que guarda todos os projetos');
      // volta ao projeto de exemplo para os próximos testes
      await run(`window.__latexOpen(${JSON.stringify(root)}).then(() => true)`);
      await until(`window.__latex.root === ${JSON.stringify(root)} && !window.__latex.compiling`, 60000);
      try { fs.rmSync(rootK, { recursive: true, force: true }); } catch { /* em uso */ }

      // ---------- Parar ----------
      await run(`window.__latexActions().compile(); true`);
      await until(`window.__latex.compiling`, 5000);
      await run(`window.__latexActions().stop(); true`);
      check(await until(`!window.__latex.compiling`, 20000), 'botão Parar não encerrou a compilação');

      // ---------- trocar de projeto não vaza texto/desfazer do anterior ----------
      const root2 = await run(`window.api.call('latex:create', { template: 'blank', name: 'Segundo' }).then(r => r.value)`);
      await run(`window.__latexOpen(${JSON.stringify(root2)}).then(() => true)`);
      await until(`window.__latex.root === ${JSON.stringify(root2)} && !window.__latex.compiling`, 60000);
      const leak = await run(`(() => { const e = window.__latex.editor; for (let i = 0; i < 50; i++) window.__latexActions().undo(); return e.text().includes('Lamport') || e.text().includes('Seu Nome'); })()`);
      check(!leak, 'desfazer trouxe texto do projeto anterior');
      check(await run(`!window.__latex.editor.text().includes('Seu Nome') && window.__latex.editor.text().includes('Segundo')`), 'segundo projeto não abriu o próprio main.tex');

      // ---------- Fechar Projeto limpa a tela ----------
      await run(`document.querySelector('#backstage [data-act="closeProject"]').click(); true`);
      check(await until(`!window.__latex.root && document.querySelectorAll('#tree .ti').length === 0 && window.__latex.editor.text() === '' && !document.getElementById('backstage').hidden`, 8000), 'Fechar Projeto não limpou a interface');

      // ---------- Ir para Linha (diálogo próprio) e Delete no item da árvore com foco ----------
      await run(`window.__latexOpen(${JSON.stringify(root)}).then(() => true)`);
      await until(`window.__latex.root === ${JSON.stringify(root)} && !window.__latex.compiling`, 60000);
      await run(`window.__latexActions().gotoLine(); true`);
      check(await until(`!!document.querySelector('.dialog #td')`, 3000), 'Ir para Linha não abriu o diálogo');
      await run(`(() => { document.querySelector('.dialog #td').value = '5'; [...document.querySelectorAll('.dialog .btn')].find(b => b.textContent === 'OK').click(); return true; })()`);
      check(await run(`window.__latex.editor.view.state.doc.lineAt(window.__latex.editor.view.state.selection.main.head).number === 5`), 'Ir para Linha não levou à linha 5');
      await run(`window.api.call('latex:create-dir', { root: ${JSON.stringify(root)}, dir: 'pastaqa' }).then(() => window.__latexActions().refreshTree())`);
      await until(`!!document.querySelector('#tree .ti[data-path="pastaqa"]')`, 5000);
      await run(`(() => { const b = document.querySelector('#tree .ti[data-path="pastaqa"]'); b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })); return true; })()`);
      check(await run(`/pastaqa/.test(document.querySelector('.dialog')?.textContent || '')`), 'Delete na pasta com foco deveria perguntar sobre a pasta, não sobre o arquivo aberto');
      await run(`[...document.querySelectorAll('.dialog .btn')].find(b => b.textContent === 'Cancelar').click(); true`);

      // ---------- "Mais" a 1000px: sem rolagem horizontal ----------
      win.setSize(1000, 800); await wait(500);
      check(await run(`!!document.querySelector('.more-btn') && !document.querySelector('.more-btn').hidden && document.documentElement.scrollWidth <= innerWidth`), 'Mais deveria aparecer a 1000px sem rolagem horizontal');
      await run(`document.querySelector('.more-btn').click(); true`);
      check(await run(`document.querySelectorAll('.more-pop > *').length > 0 && !document.querySelector('.more-pop').hidden`), 'Mais não abriu o menu de comandos');
      await run(`document.querySelector('.more-btn').click(); true`);
      win.setSize(1500, 950); await wait(300);

      // ---------- Biblioteca: \cite{chave}, autocompletar e .bib sincronizado (biblioteca TEMPORÁRIA do modo de teste) ----------
      {
        const libItem = await run(`window.api.library.add({ item: { type: 'article-journal', title: 'Teoria dos grafos aplicada', author: [{ family: 'Pereira', given: 'Marcos' }], issued: { 'date-parts': [[2018]] }, 'container-title': 'Revista de Matematica' }, onDuplicate: 'return' }).then((r) => r.item)`);
        check(libItem && libItem.citeKey, 'item de teste sem citeKey');
        const key = libItem.citeKey;
        await run(`(() => { const v = window.__latex.editor.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); return true; })()`);
        await run(`window.__latexActions().cite(); true`);
        check(await until(`!!document.querySelector('.lbp-modal .q')`, 4000), 'seletor de citação do LaTeX não abriu');
        await run(`(() => { const q = document.querySelector('.lbp-modal .q'); q.value = 'grafos'; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        check(await until(`document.querySelectorAll('.lbp-modal .lbp-row').length === 1 && /grafos/i.test(document.querySelector('.lbp-modal .lbp-row').textContent)`, 5000), 'busca da Biblioteca sem resultado');
        await run(`document.querySelector('.lbp-modal .lbp-row').click(); document.querySelector('.lbp-modal footer .lbp-btn.pri').click(); true`);
        check(await until(`window.__latex.editor.text().includes(${JSON.stringify('\\cite{' + key + '}')})`, 4000), 'não inseriu \\cite{' + key + '}');
        // autocompletar chaves da Biblioteca dentro de \cite{
        await run(`(() => { const e = window.__latex.editor; const v = e.view; const ins = '\\n\\\\cite{' + ${JSON.stringify(key.slice(0, 4))}; v.dispatch({ changes: { from: v.state.doc.length, insert: ins }, selection: { anchor: v.state.doc.length + ins.length }, userEvent: 'input.type' }); v.focus(); e.complete(); return true; })()`);
        check(await until(`[...document.querySelectorAll('.cm-tooltip-autocomplete li')].some((li) => li.textContent.includes(${JSON.stringify(key)}))`, 5000), 'autocompletar não ofereceu a chave da Biblioteca');
        await run(`window.__latex.editor.closeComplete(); true`);
        // .bib do projeto sincronizado com as referências citadas
        await run(`(() => { const f = document.getElementById('bibFile'); f.value = 'biblioteca.bib'; f.dispatchEvent(new Event('change')); return true; })()`);
        await wait(300);
        await run(`(() => { const c = document.getElementById('bibSync'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()`);
        const bibPath = path.join(root, 'biblioteca.bib');
        let bibOk = false;
        for (let t = 0; t < 8000 && !bibOk; t += 200) { bibOk = fs.existsSync(bibPath) && fs.readFileSync(bibPath, 'utf8').includes(key); if (!bibOk) await wait(200); }
        check(bibOk, 'biblioteca.bib não foi sincronizado com a referência citada: ' + await run(`JSON.stringify({ msg: document.getElementById('sbMsg').textContent, s: window.__latex.settings.bib })`));
        // painel lateral
        await run(`document.querySelector('#tabs [data-lib-toggle]').click(); true`);
        check(await until(`!!document.querySelector('#libpanel:not([hidden]) .lbp-card')`, 5000), 'painel da Biblioteca não abriu no LaTeX');
        await shot('l9-painel-biblioteca');
        await run(`document.querySelector('#tabs [data-lib-toggle]').click(); true`);
        // cartões de modelo do Arquivo: compactos (sem miniatura gigante)
        await run(`document.querySelector('#tabs [data-tab="file"]').click(); true`);
        await wait(500);
        await run(`document.querySelector('#backstage [data-bs="new"]')?.click(); true`);
        await wait(300);
        const cardH = await run(`Math.max(0, ...[...document.querySelectorAll('#backstage .bs-tile.bs-card')].map((c) => c.getBoundingClientRect().height))`);
        check(cardH > 20 && cardH < 90, 'cartões de modelo não ficaram compactos: ' + cardH);
        await shot('l10-cartoes');
        await run(`document.querySelector('#backstage [data-act="closeBackstage"]').click(); true`);
      }

      // ---------- Inserir tabela: grade editável, opções e código completo ----------
      await run(`document.querySelector('#tabs [data-tab="insert"]').click(); true`);
      await wait(200);
      await run(`document.querySelector('.group[data-sec="insert"] [data-menu="table"]').click(); true`);
      await wait(200);
      await run(`[...document.querySelectorAll('.menu .mi, .menu button, .menu [role="menuitem"]')].find((b) => /Inserir Tabela\.\.\./.test(b.textContent)).click(); true`);
      check(await until(`!!document.querySelector('.dialog #tb-grid')`, 3000), 'diálogo Inserir Tabela não abriu');
      await run(`(() => { const set = (sel, v, ev = 'change') => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event(ev, { bubbles: true })); }; set('#tb-r', '2'); set('#tb-c', '2'); set('#tb-border', 'booktabs');
        set('input[data-r="0"][data-c="0"]', 'Nome'); set('input[data-r="0"][data-c="1"]', 'Valor'); set('input[data-r="1"][data-c="0"]', 'A_b & 50%'); set('input[data-r="1"][data-c="1"]', '3'); set('#tb-al1', 'r'); set('#tb-cap', 'Resumo'); set('#tb-lab', 'tab:resumo'); return true; })()`);
      check(await run(`document.querySelector('input[data-r="1"][data-c="0"]').value === 'A_b & 50%'`), 'redesenhar a grade não preservou o conteúdo');
      await run(`[...document.querySelectorAll('.dialog .btn')].find((b) => b.textContent === 'OK').click(); true`);
      await wait(300);
      const tex = await run(`window.__latex.editor.text()`);
      for (const part of ["\\begin{table}[htbp]","\\caption{Resumo}","\\label{tab:resumo}","\\begin{tabular}{lr}","\\toprule","\\textbf{Nome} & \\textbf{Valor} \\\\","\\midrule","A\\_b \\& 50\\% & 3 \\\\","\\bottomrule","\\end{tabular}","\\end{table}"]) check(tex.includes(part), `tabela inserida sem: ${part}`);
      await shot('l11-tabela');

      // ---------- painel do GitHub (gh e remoto simulados: sem rede nem contas reais) ----------
      {
        const { execFileSync } = require('child_process');
        const bare = path.join(require('os').tmpdir(), 'smoke-gh-remoto-' + process.pid + '.git');
        fs.rmSync(bare, { recursive: true, force: true });
        execFileSync('git', ['init', '--bare', '-b', 'main', bare]);
        await run(`document.querySelector('[data-act="ghPush"]').click(); true`);
        check(await until(`!!document.querySelector('.dialog #gh-who')`, 15000), 'painel do GitHub não mostra "Conectado como": ' + await run(`document.querySelector('.dialog') && document.querySelector('.dialog').innerText.slice(0, 300)`));
        check(await run(`/Conectado como mockuser/.test(document.querySelector('#gh-who').textContent)`), 'conta conectada não aparece');
        check(await run(`document.querySelector('.dialog').getAttribute('role') === 'dialog' && !!document.querySelector('.dialog #gh-q[aria-label]')`), 'rótulos ARIA do painel');
        check(await until(`document.querySelectorAll('#gh-repos .gh-item').length === 3`, 10000), 'lista de repositórios simulada não carregou');
        await run(`(() => { const q = document.querySelector('#gh-q'); q.value = 'tese'; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        check(await run(`document.querySelectorAll('#gh-repos .gh-item').length === 1`), 'filtro da lista de repositórios');
        // foco preso: Tab no último controle volta ao primeiro, dentro do diálogo
        await run(`(() => { const f = [...document.querySelectorAll('.dialog button, .dialog input')].filter(x => !x.disabled && x.getClientRects().length); f.at(-1).focus(); f.at(-1).dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); return true; })()`);
        check(await run(`!!document.activeElement.closest('.dialog')`), 'foco escapou do painel do GitHub');
        await run(`document.querySelector('.dialog').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
        check(await until(`!document.querySelector('.dialog #gh-who')`, 3000), 'Esc não fechou o painel do GitHub');
        // vincula a um remoto local e usa os botões
        await run(`window.api.call('git:link', { root: window.__latex.root, url: ${JSON.stringify(bare)} }).then(() => window.api.call('git:push', { root: window.__latex.root, message: 'inicio' }))`);
        await run(`document.querySelector('[data-act="ghPush"]').click(); true`);
        check(await until(`!!document.querySelector('.dialog #gh-commit')`, 15000), 'painel vinculado sem campo da mensagem');
        check(await run(`/^Atualização feita no Editor/.test(document.querySelector('#gh-commit').value)`), 'mensagem não vem preenchida');
        await run(`window.__latex.editor.view.dispatch({ changes: { from: 0, insert: '% alteracao do smoke ' } }); true`);
        await run(`document.querySelector('.dialog [data-do="send"]').click(); true`);
        check(await until(`!!document.querySelector('.dialog .gh-msg.ok')`, 30000), 'Enviar alterações não terminou: ' + await run(`document.querySelector('.dialog #gh-msg').textContent`));
        check(execFileSync('git', ['--git-dir', bare, 'log', '--oneline', 'main']).toString().includes('Atualização feita no Editor'), 'commit não chegou ao remoto');
        await run(`document.querySelector('.dialog [data-do="receive"]').click(); true`);
        check(await until(`/Pronto/.test(document.querySelector('.dialog #gh-msg').textContent) && !document.querySelector('.dialog #gh-msg').className.includes('err')`, 30000), 'Receber atualizações falhou: ' + await run(`document.querySelector('.dialog #gh-msg').textContent`));
        await run(`document.querySelector('.dialog .x').click(); true`);
        try { fs.rmSync(bare, { recursive: true, force: true }); } catch { /* ainda em uso */ }
      }

      // ---------- logo no topo do menu volta à tela inicial ----------
      check(await run(`!!document.querySelector('#tabs .rail-home')`), 'logo do modo não virou botão no topo do menu');
      check(await run(`document.querySelectorAll('#tabs [data-rail-home]').length === 1 && document.querySelector('#tabs [data-rail-home] .rl').textContent === 'Início' && document.querySelector('#tabs [data-rail-home]').title === 'Voltar à página inicial'`), 'deve haver exatamente um item Início no menu lateral');
      await run(`document.querySelector('#tabs [data-rail-home]').click(); true`);
      let atStart = false;
      for (let t = 0; t < 10000 && !atStart; t += 100) { atStart = /start\.html/.test(win.webContents.getURL()); if (!atStart) await wait(100); }
      check(atStart, 'clicar no logo não voltou à tela inicial: ' + win.webContents.getURL());

      for (const r of [root, root2]) try { fs.rmSync(r, { recursive: true, force: true }); } catch { /* ainda em uso pelo app; fica na pasta temporária */ }
      if (errors.length) fail('\n - ' + errors.join('\n - '));
      console.log('SMOKE LATEX OK');
      process.exit(0);
    } catch (e) {
      fail(e.stack || e);
    }
  });
};
