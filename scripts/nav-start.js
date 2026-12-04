// Auditoria de navegação da tela inicial (SMOKE_MODE=nav-start): cartões de ferramentas, tela de projetos (Voltar, Esc,
// "voltar" do histórico), menu Novo, menu/diálogos de cada item recente, botões do topo e aviso de atualização.
// Uso: node scripts/smoke-run.js nav-start     (NAV_REPORT=<arquivo.md> escolhe onde gravar o relatório)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createNavAudit } = require('./nav-audit-core');

module.exports = (win) => {
  const a = createNavAudit(win, { mode: 'start', editorSel: '#__sem-editor__', focusEditor: false, focusAfterOutside: false, outsidePref: '.st-main', settle: 120, ignoreConsole: [/Autofill/i] });
  const { run, wait } = a;
  const q = JSON.stringify;
  const clickSel = (sel) => (aa) => aa.click(sel);
  const projectsOpen = `!document.getElementById('projects').hidden && document.getElementById('tools').hidden`;

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-start-'));
      const f1 = path.join(tmp, 'um.xlsx'); const f2 = path.join(tmp, 'dois.xlsx');
      fs.writeFileSync(f1, 'x'); fs.writeFileSync(f2, 'y');
      await run(`localStorage.setItem('sheet-recent', ${q(JSON.stringify([f1, f2]))}); true`);
      await wait(900);

      const tools = await run(`[...document.querySelectorAll('#modes [data-tool]')].map((b) => ({ id: b.dataset.tool, name: b.textContent.trim().slice(0, 30) }))`);
      // ---------- cartões: entrar e sair (Voltar, Esc, histórico) ----------
      for (const t of tools) {
        const inv = `#modes [data-tool="${t.id}"]`;
        await a.probe({ id: `tool:${t.id}`, group: 'Ferramentas', label: `Cartão ${t.name}`, invoker: inv, isOpen: projectsOpen, open: clickSel(inv),
          exits: [{ name: 'x', fn: clickSel('#back') }, 'esc', { name: 'back', fn: async (aa) => { await aa.run('history.back(); true'); } }], noTyping: true });
        // por teclado: Enter no cartão focado abre e Esc volta
        const issues = [];
        await a.ensureClean();
        await run(`location.hash = ''; true`); await wait(150);
        await run(`document.querySelector(${q(inv)}).focus(); true`);
        await a.key('Enter'); await wait(500);
        const open = await run(projectsOpen);
        if (!open) issues.push('Enter no cartão não abriu a tela de projetos');
        const f = await a.snapshot();
        if (open && /^body/.test(f.focus)) issues.push('o foco ficou no vazio ao abrir a tela de projetos (' + f.focus + ')');
        await a.key('Escape'); await wait(300);
        if (open && !(await run(`document.getElementById('projects').hidden`))) issues.push('Esc não voltou às ferramentas');
        const g = await a.snapshot();
        if (open && /^body/.test(g.focus)) issues.push('o foco ficou no vazio ao voltar');
        a.record({ id: `toolkb:${t.id}`, group: 'Ferramentas', label: `Cartão ${t.name} pelo teclado (Enter / Esc)`, open, exits: { esc: open && !issues.some((i) => /Esc/.test(i)) }, focus: !/^body/.test(g.focus), issues });
      }

      // ---------- botões do topo ----------
      await a.probe({ id: 'top:palette', group: 'Topo', label: 'Paleta de cores', invoker: '[data-go="palette"]', open: clickSel('[data-go="palette"]'), exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true, noTyping: true });
      await a.probe({ id: 'top:defaultapp', group: 'Topo', label: 'Aplicativo padrão', invoker: '[data-default-app]', open: clickSel('[data-default-app]'), exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true, noTyping: true });
      // aviso de atualização: "Depois" fecha
      {
        const issues = [];
        await a.ensureClean();
        const vis = await run(`(() => { const b = document.querySelector('.upd-banner:not([hidden])'); return !!b; })()`);
        if (vis) {
          await a.click('.upd-banner [data-upd="later"]'); await wait(200);
          if (!(await run(`document.querySelector('.upd-banner').hidden`))) issues.push('"Depois" não escondeu o aviso');
        }
        a.record({ id: 'top:update', group: 'Topo', label: 'Aviso de atualização > Depois', open: vis, issues, notes: vis ? [] : ['aviso não apareceu (sem rede/mock)'] });
      }

      // ---------- tela de projetos (planilhas: tem itens recentes) ----------
      const goTool = (id, sel) => async () => { await run(`location.hash = ${q(id)}; true`); await a.until(`!!document.querySelector(${q(sel || '#pjNew')})`, 4000); await wait(200); };
      const goSheets = async () => { await run(`location.hash = 'sheet'; true`); await a.until(`document.querySelectorAll('#pjGrid .pj[data-path]').length >= 2`, 5000); await wait(150); };
      const sheetsOpen = { setup: goSheets, reset: goSheets };
      await a.probe({ id: 'pj:new', group: 'Projetos', label: 'Novo (menu, em LaTeX)', invoker: '#pjNew', setup: goTool('latex'), reset: goTool('latex'), open: clickSel('#pjNew'), exits: ['esc', 'outside', 'toggle'], arrows: true, noTyping: true, noFocusCheck: false });
      // menu do cartão: clique direito e botão ⋯
      const itemSel = '#pjGrid .pj[data-path]';
      await a.probe({ id: 'pj:ctx', group: 'Projetos', label: 'Item recente: menu de contexto (clique direito)', invoker: itemSel, ...sheetsOpen,
        open: async (aa) => { const p = await aa.run(`(() => { const r = document.querySelector(${q(itemSel)}).getBoundingClientRect(); return { x: r.left + 30, y: r.top + 20 }; })()`); await aa.mouseAt(p.x, p.y, { button: 'right' }); },
        exits: ['esc', 'outside'], arrows: true, noTyping: true });
      const menuBtn = await run(`!!document.querySelector('#pjGrid .pj .mn')`);
      if (menuBtn) await a.probe({ id: 'pj:mn', group: 'Projetos', label: 'Item recente: botão de menu', invoker: '#pjGrid .pj .mn', ...sheetsOpen, open: clickSel('#pjGrid .pj .mn'), exits: ['esc', 'outside', 'toggle'], arrows: true, noTyping: true });
      // Excluir… (diálogo) a partir do menu de contexto
      await a.probe({ id: 'pj:delete', group: 'Projetos', label: 'Item > Excluir… (diálogo)', ...sheetsOpen,
        open: async (aa) => {
          const p = await aa.run(`(() => { const r = document.querySelector(${q(itemSel)}).getBoundingClientRect(); return { x: r.left + 30, y: r.top + 20 }; })()`);
          await aa.mouseAt(p.x, p.y, { button: 'right' }); await wait(150);
          const b = await aa.run(`(() => { const e = [...document.querySelectorAll('.menu .mi')].find((x) => /Excluir/.test(x.textContent)); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + 20, y: r.top + 10 }; })()`);
          if (b) await aa.mouseAt(b.x, b.y);
        }, exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true, noTyping: true, noFocusCheck: true });
      // pesquisa: Esc limpa; Esc vazio volta
      {
        const issues = [];
        await a.ensureClean(sheetsOpen);
        await goSheets();
        await run(`document.getElementById('pjSearch').focus(); true`);
        await a.type('um'); await wait(150);
        const n1 = await run(`document.querySelectorAll('#pjGrid .pj[data-path]').length`);
        await a.key('Escape'); await wait(200);
        const v = await run(`document.getElementById('pjSearch').value`);
        const still = await run(projectsOpen);
        if (v !== '') issues.push('Esc não limpou a pesquisa');
        if (!still) issues.push('o primeiro Esc já saiu da tela (deveria só limpar a pesquisa)');
        await a.key('Escape'); await wait(300);
        if (await run(projectsOpen)) issues.push('o segundo Esc não voltou às ferramentas');
        a.record({ id: 'pj:search', group: 'Projetos', label: 'Pesquisar > Esc (limpa) > Esc (volta)', open: n1 >= 1, issues });
      }
      // Tab percorre os controles e chega aos cartões (nenhum "buraco")
      {
        const issues = [];
        await goSheets();
        await run(`document.getElementById('pjSearch').focus(); true`);
        const seen = new Set();
        for (let i = 0; i < 10; i++) { await a.key('Tab'); seen.add(await run(`document.activeElement.id || document.activeElement.className.split(' ')[0] || document.activeElement.tagName`)); }
        if (![...seen].some((x) => x === 'pj')) issues.push(`Tab não alcança os cartões de itens (passou por: ${[...seen].join(', ')})`);
        a.record({ id: 'pj:tab', group: 'Projetos', label: 'Tab até os itens recentes', open: true, issues });
        await run(`location.hash = ''; true`);
      }

      await a.finish();
    } catch (e) { console.error('FALHOU', e); try { a.write(); } catch { /* ok */ } process.exit(1); }
  });
};
