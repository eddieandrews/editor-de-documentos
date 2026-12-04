// Auditoria de navegação do modo LaTeX ("dá para entrar e sair de todo comando?"), em projeto temporário.
// Roda por: node scripts/smoke-run.js nav-latex   (janela invisível; teclas e cliques reais via sendInputEvent).
// Relatório: NAV_REPORT (padrão: pasta temporária do sistema) + seção "Fluxos e observações" acrescentada ao fim.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createNavAudit } = require('./nav-audit-core');

const SKIP_ACTS = new Set([
  'openPdf', 'downloadPdf', 'upload', 'ghOpen', 'ghPull', 'ghPush', 'ghImport', 'ghLogin', 'ghCreate', 'presentPdf', 'presentStart', 'presentHere',
  'claudeFix', 'claudeExplain', 'claudeReview', 'claudeTranslate', 'claudeGenerate', 'compile', 'clean', 'stop', 'goStart', 'goWord', 'goSheet', 'goSlides', 'goPdf', 'goBoard',
  'closeProject', 'deleteProject', 'copyProject', 'openExternalFile', 'bibSyncNow', 'syncToCode',
]);

module.exports = (win) => {
  const REPORT = process.env.NAV_REPORT || path.join(os.tmpdir(), 'nav-latex.md');
  const a = createNavAudit(win, {
    mode: 'latex', editorSel: '.cm-content', report: REPORT, settle: 110, timeout: 570000,
    extraLayers: ['.lkp', '.lbp-modal'],
  });
  const { run, wait, key } = a;
  // NAV_ONLY=Menus,Diálogos roda só esses grupos (depuração); sem a variável roda tudo
  const ONLY = (process.env.NAV_ONLY || '').split(',').filter(Boolean);
  const want = (g) => !ONLY.length || ONLY.some((o) => String(g).startsWith(o));
  for (const fn of ['probe', 'nested']) { const orig = a[fn]; a[fn] = async (spec) => { if (!want(spec.group || '') || (process.env.NAV_LABEL && !String(spec.label).includes(process.env.NAV_LABEL))) return {}; const t = Date.now(); const r = await orig(spec); if (process.env.NAV_TIMES) console.log(`[t] ${spec.group} ${spec.label} ${Date.now() - t} ms`); return r; }; }
  const notes = ['Diálogos do GitHub que chamam o gh/rede (Contas, Criar repositório, Importar) não são abertos na auditoria: dependem da conta real do usuário.'];
  const flows = [];
  const act = (n) => `window.__latexActions().${n}()`;
  const sel = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const clickJs = (s) => `(() => { ${sel(s)}.click(); return true; })()`;
  const section = (name) => run(`(() => { const t = ${sel(`#tabs [data-tab="${name}"]`)}; if (t) t.click(); return true; })()`);
  const flow = (group, label, issues, extra = {}) => { if (!want(group)) return; a.record({ id: `${group}:${label}`, group, label, issues: issues.filter(Boolean), ...extra }); };
  const edText = () => run(`window.__latex.editor.view.state.doc.toString()`);
  const focusEditor = () => run(`(() => { window.__latex.editor.view.focus(); return true; })()`);
  const errCount = () => a.consoleErrors.length;
  const quiet = async () => { await a.ensureClean(); await run(`(() => { const S = window.__latex; document.getElementById('logView').hidden || window.__latexActions().logs(); document.getElementById('searchView').hidden = true; document.getElementById('historyView').hidden = true; document.querySelectorAll('.lbp-panel').forEach(p => p.hidden = true); return true; })()`); };
  // ponto central de um elemento em coordenadas da janela
  const center = (s, i = 0) => run(`(() => { const e = document.querySelectorAll(${JSON.stringify(s)})[${i}]; if (!e) return null; e.scrollIntoView?.({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const layersNow = async () => (await a.snapshot()).layers.length;
  const ctxMenuAt = (s, i = 0) => run(`(() => { const e = document.querySelectorAll(${JSON.stringify(s)})[${i}]; const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 8 })); return true; })()`);
  const menuItem = (txt) => run(`(() => { const b = [...document.querySelectorAll('.menu .mi')].find(x => x.textContent.includes(${JSON.stringify(txt)})); if (!b) return false; b.click(); return true; })()`);

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      await wait(900);
      // ---------- projeto temporário ----------
      const root = await run(`window.api.call('latex:create', { template: 'example', name: 'Nav Smoke' }).then(r => r.value)`);
      await run(`window.__latexOpen(${JSON.stringify(root)}).then(() => document.getElementById('backstage').hidden = true)`);
      const ok = await a.until(`document.body.classList.contains('has-pdf') && !window.__latex.compiling && document.querySelectorAll('#pdfPages canvas').length > 0`, 120000);
      if (!ok) throw new Error('projeto de exemplo não compilou');
      await run(`window.__latex.editor.view.focus(); true`);
      await run(`window.api.call('latex:create-file', { root: ${JSON.stringify(root)}, file: 'capitulos/extra.tex', text: 'Extra\\n' }).then(() => { window.__latex.expanded.add('capitulos'); return window.__latexActions().refreshTree(); }).then(() => true)`);
      await a.until(`!!document.querySelector('#tree .ti[data-path="capitulos/extra.tex"]')`, 8000);
      await wait(300);
      // sem compilar sozinho durante a auditoria (edições de teste não devem disparar o MiKTeX)
      await run(`window.__latex.settings.autoCompile = false; document.getElementById('autoCompile2').checked = false; true`);

      // =====================================================================================
      // 1. Menu lateral (seções) e barra de ferramentas
      // =====================================================================================
      for (const sec of ['home', 'insert', 'compile', 'review', 'github', 'view', 'help', 'claude']) {
        await a.ensureClean();
        const e0 = errCount();
        await a.click(`#tabs [data-tab="${sec}"]`);
        await wait(150);
        const st = await run(`(() => ({ on: ${sel(`#tabs [data-tab="${sec}"]`)}.classList.contains('active'), panel: !!${sel(`#ribbon .panel.active[data-panel="${sec}"]`)}, nb: document.querySelectorAll('#ribbon .panel.active .group').length + document.querySelectorAll('.more-pop .group').length }))()`);
        await a.click(`#tabs [data-tab="${sec}"]`); // clicar de novo na seção ativa não pode quebrar nem fechar a barra
        await wait(100);
        const st2 = await run(`(() => ({ on: ${sel(`#tabs [data-tab="${sec}"]`)}.classList.contains('active'), panel: !!${sel(`#ribbon .panel.active[data-panel="${sec}"]`)} }))()`);
        flow('Menu lateral', `Seção ${sec}`, [
          !st.on && 'item do menu não ficou ativo', !st.panel && 'painel da seção não apareceu', !st.nb && 'seção sem grupos',
          !(st2.on && st2.panel) && 'clicar de novo na seção ativa a desativou',
          errCount() > e0 && 'erro de console',
        ]);
      }
      // teclado no menu lateral: foco no item, Seta para baixo, Home/End
      {
        await run(`${sel('#tabs [data-tab="home"]')}.focus(); true`);
        await key('Down'); await key('Down');
        const f1 = await run(`document.activeElement.className + '|' + (document.activeElement.dataset.tab || '')`);
        await key('End');
        const f2 = await run(`document.activeElement.className`);
        await key('Home');
        const f3 = await run(`document.activeElement.className`);
        flow('Menu lateral', 'Setas/Home/End movem o foco', [!/rail-item/.test(f1) && `Seta: ${f1}`, !/rail-item/.test(f2) && `End: ${f2}`, !/rail-(item|home)/.test(f3) && `Home: ${f3}`]);
        await section('home'); await focusEditor();
      }

      // =====================================================================================
      // 2. Menus suspensos
      // =====================================================================================
      const MENUS = [
        ['home', 'fontSize', '[data-menu="fontSize"]'], ['home', 'sections', '[data-menu="sections"]'], ['home', 'color (seta)', '[data-panel="home"] .dd[data-menu="color"], .group[data-sec="home"] .dd[data-menu="color"]'],
        ['insert', 'equation', '.group[data-sec="insert"] [data-menu="equation"]'], ['insert', 'table', '.group[data-sec="insert"] [data-menu="table"]'],
        ['view', 'pdfZoom (barra do PDF)', '#pdfBar [data-menu="pdfZoom"]'], ['view', 'pdfZoom (barra de status)', '#zoomPct'],
        ['geral', 'compileOpts (seta Recompilar)', '#titlebar [data-menu="compileOpts"]'], ['geral', 'compilador (barra de status)', '#sbEngine'],
      ];
      for (const [sec, label, s] of MENUS) {
        const open = `(() => { const e = ${sel(s)}; if (!e) throw new Error('sem ${s}'); e.click(); return true; })()`;
        const setup = async () => { if (sec !== 'geral') await section(sec); await focusEditor(); };
        await a.probe({ id: `menu:${label}`, group: 'Menus', label, invoker: s, open, toggle: open, exits: ['esc', 'toggle'], arrows: true, setup });
        // clicar fora move o foco para o ponto clicado (comportamento normal): só confere que fecha
        await a.probe({ id: `menu:${label}:fora`, group: 'Menus', label: `${label} (clique fora)`, invoker: s, open, exits: ['outside'], noFocusCheck: true, noTyping: true, setup });
      }
      // Apresentar ▾ (menu assíncrono) e "Mais"
      await a.probe({ id: 'menu:presentMenu', group: 'Menus', label: 'Apresentar ▾', invoker: '.tb-present-dd', open: clickJs('.tb-present-dd'), exits: ['esc'], arrows: true, setup: () => focusEditor() });
      await a.probe({ id: 'menu:presentMenu2', group: 'Menus', label: 'Apresentar ▾ (reabrir)', invoker: '.tb-present-dd', open: clickJs('.tb-present-dd'), exits: ['toggle'], toggle: clickJs('.tb-present-dd'), setup: () => focusEditor() });
      // "Mais comandos": estreita a janela para forçar o estouro da barra e volta
      {
        win.setSize(980, 900); await wait(500);
        await a.probe({ id: 'menu:presentfora', group: 'Menus', label: 'Apresentar ▾ (clique fora)', open: clickJs('.tb-present-dd'), exits: ['outside'], noFocusCheck: true, noTyping: true, setup: () => focusEditor() });
        const showing = await run(`!document.querySelector('.more-btn').hidden`);
        if (!showing) notes.push('Nenhuma seção estourou a barra a 980 px; "Mais" não testado.');
        else {
          const openMore = clickJs('.more-btn');
          await a.probe({ id: 'menu:mais', group: 'Menus', label: 'Mais (estouro da barra)', invoker: '.more-btn', open: openMore, isOpen: `!document.querySelector('.more-pop').hidden`, exits: ['esc', 'toggle'], toggle: openMore, setup: () => focusEditor() });
        }
        win.setSize(1500, 950); await wait(500);
      }

      // =====================================================================================
      // 3. Diálogos (Esc, X, Cancelar, clicar fora não fecha, Tab preso)
      // =====================================================================================
      await section('home');
      const DLG = [
        ['Ir para a Linha', act('gotoLine')], ['Símbolos', act('symbols')], ['Figura', act('figure')], ['Referência Cruzada', act('ref')], ['Citação do .bib', act('citeBib')],
        ['Rótulo', act('label')], ['Link', act('href')], ['Incluir Arquivo', act('inputFile')], ['Novo Arquivo', act('newFile')],
        ['Nova Pasta', act('newFolder')], ['Contar Palavras', act('wordCount')], ['Atalhos de Teclado', act('shortcuts')], ['Sobre', act('about')],
        ['Vincular repositório (Git)', act('ghLink')], ['Fazer uma Cópia', act('copyProject')],
        
      ];
      for (const [label, open] of DLG) {
        const first = DLG.findIndex((d) => d[0] === label) < 2; // Tab preso e botão X conferidos nos primeiros; nos demais, Esc/Cancelar/fora
        await a.probe({ id: `dlg:${label}`, group: 'Diálogos', label, open, exits: first ? ['esc', 'x', 'cancel', 'outside'] : ['esc', 'cancel'], outside: 'stay', trap: first, setup: () => focusEditor() });
      }
      // Inserir Tabela... (menu -> diálogo): nested e fechamento
      await a.probe({ id: 'dlg:tabela', group: 'Diálogos', label: 'Inserir Tabela... (do menu)', open: async () => { await run(clickJs('.group[data-sec="insert"] [data-menu="table"]')); await wait(100); await menuItem('Inserir Tabela...'); }, exits: ['esc'], outside: 'stay', setup: async () => { await section('insert'); await focusEditor(); } });

      // =====================================================================================
      // 4. Paleta de comandos (Ctrl+K, Ctrl+Shift+P)
      // =====================================================================================
      {
        const k = (ctrlShift) => async () => { await key(ctrlShift ? 'P' : 'K', ctrlShift ? ['control', 'shift'] : ['control']); };
        await a.probe({ id: 'pal:ctrlk', group: 'Paleta', label: 'Ctrl+K', open: k(false), toggle: k(false), exits: ['esc', 'outside', 'toggle'], setup: () => focusEditor() });
        await a.probe({ id: 'pal:ctrlshiftp', group: 'Paleta', label: 'Ctrl+Shift+P', open: k(true), exits: ['esc'], setup: () => focusEditor() });
        await a.probe({ id: 'pal:campo', group: 'Paleta', label: 'Campo "Buscar comandos" do cabeçalho', invoker: '#cmdOpen', open: clickJs('#cmdOpen'), exits: ['esc', 'outside'], setup: () => focusEditor() });
        // setas + Enter executam o comando; o foco volta ao editor
        await a.ensureClean(); await focusEditor();
        await key('K', ['control']); await wait(150);
        await a.type('ir para revisar'); await wait(200);
        const items = await run(`[...document.querySelectorAll('.cmdk-it .nm')].map(x => x.textContent).slice(0, 6)`);
        await key('Down'); await key('Up'); await key('Return'); await wait(300);
        const s1 = await a.snapshot();
        const active = await run(`${sel('#tabs [data-tab="review"]')}.classList.contains('active')`);
        flow('Paleta', 'Digitar, setas e Enter executam o comando', [
          !items.length && 'busca sem resultados', s1.layers.length && `paleta não fechou: ${JSON.stringify(s1.layers.map((l) => l.sel))}`,
          !active && `comando "Ir para Revisar" não executou (resultados: ${items.join(' / ')})`,
        ]);
        await section('home');
        // com a paleta aberta, Esc não pode fechar também o que está atrás (Arquivo)
        await a.ensureClean();
        await run(clickJs('#tabs [data-tab="file"]')); await wait(200);
        await key('K', ['control']); await wait(150);
        await key('Escape'); await wait(150);
        const s2 = await run(`({ pal: !!document.querySelector('.cmdk:not([hidden])'), bs: !document.getElementById('backstage').hidden })`);
        flow('Paleta', 'Esc com a paleta sobre a gaveta Arquivo fecha só a paleta', [s2.pal && 'paleta continuou aberta', !s2.bs && 'a gaveta Arquivo também fechou']);
        await a.ensureClean();
      }

      // =====================================================================================
      // 5. Gaveta Arquivo e telas internas
      // =====================================================================================
      const openFile = clickJs('#tabs [data-tab="file"]');
      await a.probe({ id: 'bs:rail', group: 'Arquivo', label: 'Arquivo (menu lateral)', invoker: '#tabs [data-tab="file"]', open: openFile, isOpen: `!document.getElementById('backstage').hidden`, exits: ['esc', 'x'], layer: '#backstage', trap: false, setup: () => focusEditor() });
      await a.probe({ id: 'bs:rail:fora', group: 'Arquivo', label: 'Arquivo (clique no véu)', open: openFile, isOpen: `!document.getElementById('backstage').hidden`, exits: ['outside'], layer: '#backstage', noFocusCheck: true, noTyping: true, setup: () => focusEditor() });
      for (const [pane, h1] of [['home', null], ['new', 'Novo Projeto'], ['open', 'Abrir'], ['info', 'Informações'], ['download', 'Baixar'], ['github', 'GitHub']]) {
        const open = async () => { await run(openFile); await wait(120); await run(clickJs(`#backstage [data-bs="${pane}"]`)); await wait(250); };
        await a.probe({ id: `bs:${pane}`, group: 'Arquivo', label: `Tela "${pane}"`, open, isOpen: `!document.getElementById('backstage').hidden && !!document.querySelector('#backstage [data-bs="${pane}"].active') && document.getElementById('bsContent').children.length > 0${h1 ? `` : ''}`, exits: ['esc', 'x'], layer: '#backstage', setup: () => focusEditor() });
      }
      // navegação interna: trocar de tela mantém a gaveta e Esc ainda fecha tudo
      {
        await a.ensureClean(); await run(openFile); await wait(150);
        const seq = [];
        for (const p of ['new', 'open', 'info', 'download', 'github', 'home']) { await a.click(`#backstage [data-bs="${p}"]`); await wait(250); seq.push(await run(`document.querySelector('#backstage [data-bs="${p}"]').classList.contains('active') && document.querySelectorAll('#backstage [data-bs].active').length === 1`)); }
        await key('Escape'); await wait(200);
        flow('Arquivo', 'Trocar de tela pelo menu e sair com Esc', [seq.includes(false) && `telas: ${seq}`, (await run(`!document.getElementById('backstage').hidden`)) && 'Esc não fechou a gaveta']);
      }
      // aninhados: tile "Novo projeto em branco" -> diálogo; Esc fecha só o diálogo
      const bsPane = (p) => async () => { await run(openFile); await wait(150); await run(clickJs('#backstage [data-bs="' + p + '"]')); await a.until(`document.getElementById('bsContent').children.length > 0`, 4000); await wait(300); };
      const clickDo = (d) => async () => { await a.until(`!!document.querySelector('#backstage [data-do="${d}"]')`, 6000); await run(`document.querySelector('#backstage [data-do="${d}"]').click(); true`); await wait(500); };
      {
        await a.ensureClean(); await bsPane('new')(); await clickDo('blank')();
        const both = await run(`!!document.querySelector('.overlay') && !document.getElementById('backstage').hidden`);
        await key('Escape'); await wait(250);
        const s1 = await run(`({ dlg: !!document.querySelector('.overlay'), bs: !document.getElementById('backstage').hidden })`);
        await key('Escape'); await wait(250);
        const s2 = await run(`({ dlg: !!document.querySelector('.overlay'), bs: !document.getElementById('backstage').hidden })`);
        flow('Arquivo', 'Gaveta > Novo projeto (diálogo): Esc fecha de cima para baixo', [!both && 'não abriu diálogo sobre a gaveta', (s1.dlg || !s1.bs) && `1º Esc deveria fechar só o diálogo: ${JSON.stringify(s1)}`, (s2.dlg || s2.bs) && `2º Esc não limpou: ${JSON.stringify(s2)}`]);
      }
      await a.nested({ id: 'bs:excluir-aninhado', group: 'Arquivo', label: 'Gaveta > Informações > Excluir projeto (diálogo)', bottom: bsPane('info'), top: clickDo('delete-project') });
      await a.nested({ id: 'bs:copia-aninhado', group: 'Arquivo', label: 'Gaveta > Fazer uma Cópia (diálogo)', bottom: bsPane('home'), top: async () => { await run(clickJs('#backstage [data-act="copyProject"]')); await wait(400); } });

      // =====================================================================================
      // 6. Árvore de arquivos: menu de contexto, renomear, excluir, teclado
      // =====================================================================================
      await a.ensureClean(); await section('home');
      const treeItem = '#tree .ti[data-path="referencias.bib"]';
      await a.probe({ id: 'tree:ctx-arquivo', group: 'Árvore de arquivos', label: 'Menu de contexto de um arquivo', open: () => ctxMenuAt(treeItem), exits: ['esc'], arrows: true, setup: () => focusEditor() });
      await a.probe({ id: 'tree:ctx-arquivo:fora', group: 'Árvore de arquivos', label: 'Menu de contexto (clique fora)', open: () => ctxMenuAt(treeItem), exits: ['outside'], noFocusCheck: true, noTyping: true, setup: () => focusEditor() });
      await a.probe({ id: 'tree:ctx-vazio', group: 'Árvore de arquivos', label: 'Menu de contexto na área vazia', open: () => run(`(() => { const t = document.getElementById('tree'); const r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.bottom - 6 })); return true; })()`), exits: ['esc'], setup: () => focusEditor() });
      for (const [label, item] of [['Renomear...', 'Renomear...'], ['Excluir', 'Excluir'], ['Novo Arquivo...', 'Novo Arquivo...'], ['Nova Pasta...', 'Nova Pasta...']]) {
        await a.probe({ id: `tree:${label}`, group: 'Árvore de arquivos', label: `Contexto > ${label} (diálogo)`, open: async () => { await ctxMenuAt(treeItem); await wait(100); await menuItem(item); }, exits: ['esc', 'cancel', 'x'], outside: 'stay', trap: true, setup: () => focusEditor() });
      }
      for (const [k, label] of [['F2', 'F2 renomeia (diálogo)'], ['Delete', 'Delete exclui (diálogo)']]) {
        await a.probe({ id: `tree:${k}`, group: 'Árvore de arquivos', label, open: async () => { await run(`${sel(treeItem)}.focus(); true`); await key(k); }, exits: ['esc', 'cancel'], outside: 'stay', noFocusCheck: true, setup: () => focusEditor() }); // o foco volta ao item da árvore (quem abriu)
      }
      // clicar numa pasta recolhe/expande; Esc no menu de contexto não renomeia nada
      {
        const dir = await run(`(document.querySelector('#tree .ti[data-type="dir"]') || {}).dataset?.path || null`);
        if (dir) {
          const before = await run(`document.querySelectorAll('#tree .ti').length`);
          await a.click(`#tree .ti[data-path="${dir}"]`); await wait(150);
          const mid = await run(`document.querySelectorAll('#tree .ti').length`);
          await a.click(`#tree .ti[data-path="${dir}"]`); await wait(150);
          const after = await run(`document.querySelectorAll('#tree .ti').length`);
          flow('Árvore de arquivos', `Pasta ${dir}: recolher e expandir`, [mid === before && 'clicar na pasta não mudou a árvore', after !== before && `não voltou ao estado inicial (${before}/${mid}/${after})`]);
        }
        const names0 = await run(`[...document.querySelectorAll('#tree .ti')].map(e => e.dataset.path).join(',')`);
        await ctxMenuAt(treeItem); await wait(100); await key('Escape'); await wait(100);
        flow('Árvore de arquivos', 'Esc no menu de contexto não altera arquivos', [names0 !== (await run(`[...document.querySelectorAll('#tree .ti')].map(e => e.dataset.path).join(',')`)) && 'árvore mudou']);
      }

      // =====================================================================================
      // 7. Painéis sobre o editor: logs, busca no projeto, histórico, localizar/substituir
      // =====================================================================================
      await a.ensureClean();
      const logsOpen = `!document.getElementById('logView').hidden`;
      const logsReset = async () => { await run(`(() => { if (!document.getElementById('logView').hidden) window.__latexActions().logs(); return true; })()`); };
      await a.probe({ id: 'pane:logs-titlebar', group: 'Painéis', label: 'Logs (botão do cabeçalho)', invoker: '#titlebar .logs-btn', open: clickJs('#titlebar .logs-btn'), toggle: clickJs('#titlebar .logs-btn'), isOpen: logsOpen, exits: ['esc', 'toggle', 'x'], x: '#logView [data-act="logs"]', setup: async () => { await logsReset(); await focusEditor(); }, teardown: logsReset });
      await a.probe({ id: 'pane:logs-status', group: 'Painéis', label: 'Logs (barra de status)', invoker: '#sbCompile', open: clickJs('#sbCompile'), isOpen: logsOpen, exits: ['esc'], setup: async () => { await logsReset(); await focusEditor(); }, teardown: logsReset });
      await a.probe({ id: 'pane:logs-ribbon', group: 'Painéis', label: 'Logs e Saída (seção Revisar)', open: clickJs('.group[data-sec="review"] [data-act="logs"]'), toggle: clickJs('.group[data-sec="review"] [data-act="logs"]'), isOpen: logsOpen, exits: ['toggle'], setup: async () => { await logsReset(); await focusEditor(); }, teardown: logsReset });
      const psOpen = `!document.getElementById('searchView').hidden`;
      const hide = (id) => async () => { await run(`document.getElementById('${id}').hidden = true; document.querySelector('#cm .cm-content')?.focus(); true`); };
      await a.probe({ id: 'pane:busca', group: 'Painéis', label: 'Localizar no projeto (Ctrl+Shift+F)', open: () => key('F', ['control', 'shift']), isOpen: psOpen, exits: ['esc', 'x'], x: '#searchView [data-close]', setup: async () => { await hide('searchView')(); await focusEditor(); }, teardown: hide('searchView') });
      await a.probe({ id: 'pane:busca-botao', group: 'Painéis', label: 'No Projeto (botão)', open: clickJs('.group[data-sec="home"] [data-act="projectSearch"]'), isOpen: psOpen, exits: ['esc', 'x'], x: '#searchView [data-close]', setup: async () => { await section('home'); await hide('searchView')(); await focusEditor(); }, teardown: hide('searchView') });
      await a.probe({ id: 'pane:historico', group: 'Painéis', label: 'Histórico do Projeto', open: async () => { await section('github'); await run(clickJs('.group[data-sec="github"] [data-act="history"]')); }, isOpen: `!document.getElementById('historyView').hidden`, exits: ['esc', 'x'], x: '#historyView [data-close]', setup: async () => { await hide('historyView')(); await focusEditor(); }, teardown: hide('historyView') });
      // ativar o histórico (git init no projeto temporário) -> "Salvar versão agora" (diálogo sobre o painel)
      {
        await a.ensureClean(); await section('github'); await run(clickJs('.group[data-sec="github"] [data-act="history"]'));
        const init = await a.until(`!!document.getElementById('hv-init')`, 4000);
        if (init) { await run(clickJs('#hv-init')); await a.until(`!!document.getElementById('hv-save')`, 8000); }
        await wait(300);
        await a.probe({ id: 'pane:salvar-versao', group: 'Painéis', label: 'Histórico > Salvar versão agora (diálogo)', open: clickJs('#hv-save'), exits: ['esc', 'cancel', 'x'], outside: 'stay', trap: true, setup: async () => { if (await run(`document.getElementById('historyView').hidden`)) { await run(clickJs('.group[data-sec="github"] [data-act="history"]')); await a.until(`!!document.getElementById('hv-save')`, 8000); } } });
        const stillThere = await run(`!document.getElementById('historyView').hidden`);
        flow('Painéis', 'Fechar diálogo do histórico mantém o painel', [!stillThere && 'o painel de histórico fechou junto com o diálogo']);
        await hide('historyView')(); await a.ensureClean();
      }
      // Localizar / substituir no arquivo (painel do CodeMirror)
      {
        const findOpen = `!!document.querySelector('.cm-search')`;
        const findClose = async () => { await run(`document.querySelector('.cm-search [name=close]')?.click(); true`); };
        await a.probe({ id: 'pane:localizar', group: 'Painéis', label: 'Localizar/substituir (Ctrl+F)', open: () => key('F', ['control']), isOpen: findOpen, exits: ['esc', 'x'], x: '.cm-search [name=close]', setup: async () => { await findClose(); await focusEditor(); }, teardown: findClose });
        await a.probe({ id: 'pane:localizar-botao', group: 'Painéis', label: 'Localizar (botão da seção Escrever)', open: async () => { await section('home'); await run(clickJs('.group[data-sec="home"] [data-act="find"]')); }, isOpen: findOpen, exits: ['esc'], setup: async () => { await findClose(); await focusEditor(); }, teardown: findClose });
        // Esc no campo "substituir" também fecha; e Esc fora do painel (no editor) não deixa nada preso
        await focusEditor(); await key('F', ['control']); await wait(200);
        await run(`document.querySelector('.cm-search input[name=replace]')?.focus(); true`);
        await key('Escape'); await wait(200);
        flow('Painéis', 'Esc dentro do campo Substituir fecha o painel e devolve o foco ao editor', [(await run(findOpen)) && 'painel continuou aberto', !(await run(`!!document.activeElement.closest('.cm-content')`)) && 'foco não voltou ao editor']);
        await findClose();
      }

      // =====================================================================================
      // 8. Abas, Código | Visual, prévia da fórmula
      // =====================================================================================
      await a.ensureClean(); await quiet(); await section('home');
      {
        const tabs = () => run(`window.__latex.tabs.map(t => t.file + (t.preview ? '~' : ''))`);
        const clickTree = async (p) => { await a.click(`#tree .ti[data-path="${p}"]`); await a.until(`window.__latex.file === '${p}'`, 5000); await wait(200); };
        // começa de uma aba só: a principal, fixada
        await run(`window.__latex.tabs.slice().forEach(t => document.querySelector('#fileTabs .ftab[data-file="' + t.file + '"] [data-close-tab]')?.click()); true`);
        await wait(400);
        await clickTree('referencias.bib');
        let t1 = await tabs();
        flow('Abas', 'Clique simples: aba de pré-visualização (itálico)', [!t1.includes('referencias.bib~') && `abas: ${t1}`]);
        await clickTree('capitulos/extra.tex');
        t1 = await tabs();
        flow('Abas', 'Nova pré-visualização substitui a anterior', [t1.includes('referencias.bib~') && `a antiga ficou: ${t1}`, !t1.includes('capitulos/extra.tex~') && `abas: ${t1}`]);
        await run(`document.querySelector('#fileTabs .ftab.active').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true`); await wait(150);
        t1 = await tabs();
        flow('Abas', 'Duplo clique na aba a fixa', [t1.includes('capitulos/extra.tex~') && `não fixou: ${t1}`]);
        await clickTree('referencias.bib');
        t1 = await tabs();
        flow('Abas', 'Aba fixa e pré-visualização lado a lado', [!(t1.includes('capitulos/extra.tex') && t1.includes('referencias.bib~')) && `abas: ${t1}`]);
        // fechar aba pelo X (real) — a ativa e a inativa
        const n0 = (await tabs()).length;
        await a.click(`#fileTabs .ftab[data-file="capitulos/extra.tex"] [data-close-tab]`); await wait(250);
        const t2 = await tabs();
        flow('Abas', 'Fechar aba inativa pelo X', [t2.length !== n0 - 1 && `abas ${n0} -> ${t2.length}`, !(await run(`window.__latex.file === 'referencias.bib'`)) && 'a aba ativa mudou ao fechar outra']);
        // fechar até a última aba: o editor continua com um arquivo (a principal)
        for (let i = 0; i < 6; i++) { const n = (await tabs()).length; if (!n) break; await a.click(`#fileTabs .ftab.active [data-close-tab]`); await wait(250); }
        const left = await tabs();
        const fileNow = await run(`window.__latex.file`);
        flow('Abas', 'Fechar a última aba abre o documento principal (pré-visualização)', [!left.length && 'ficou sem nenhuma aba', !fileNow && 'nenhum arquivo aberto', !(await run(`!!document.querySelector('#cm .cm-content')`)) && 'editor sumiu']);
        await focusEditor();
        await key('Z'); await wait(80);
        flow('Abas', 'Editor aceita digitar depois de fechar abas', [!(await edText()).includes('z') && 'texto não entrou']);
        await key('Backspace');
        // F2 / Ctrl+W? (sem atalho de fechar aba no LaTeX): só registra
      }
      // Código | Visual
      {
        await a.ensureClean(); await run(`(() => { const v = window.__latex.editor.view; v.dispatch({ selection: { anchor: 0 } }); v.focus(); return true; })()`);
        const e0 = errCount();
        await a.click(`#viewMode [data-mode="visual"]`); await wait(300);
        const vis = await run(`!!document.querySelector('.cm-editor.cm-visual') && document.querySelector('#viewMode [data-mode="visual"]').classList.contains('on')`);
        await key('Down'); await wait(60);
        await a.click(`#viewMode [data-mode="code"]`); await wait(300);
        const code = await run(`!document.querySelector('.cm-editor.cm-visual') && document.querySelector('#viewMode [data-mode="code"]').classList.contains('on')`);
        // pelo menu/paleta
        await key('K', ['control']); await wait(120); await a.type('modo visual'); await wait(150); await key('Return'); await wait(350);
        const viaPal = await run(`!!document.querySelector('.cm-editor.cm-visual')`);
        await a.click(`#viewMode [data-mode="code"]`); await wait(250);
        flow('Código | Visual', 'Alternar nos dois sentidos, pela paleta e voltar', [!vis && 'modo Visual não ativou', !code && 'voltar a Código falhou', !viaPal && 'paleta não ativou o modo Visual', errCount() > e0 && 'erro de console', await run(`!!document.querySelector('.cm-editor.cm-visual')`) && 'ficou preso no Visual']);
        await focusEditor();
      }
      // prévia da fórmula: aparece com o cursor dentro de $...$ e some ao sair
      {
        await a.ensureClean();
        await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('\\\\begin{document}') + 16; v.dispatch({ changes: { from: i, insert: '\\n$x^2+y^2$ e texto solto aqui\\n' }, selection: { anchor: i + 4 } }); v.focus(); return true; })()`);
        await wait(300);
        const shown = await run(`(() => { const p = document.querySelector('.cm-math-preview'); return !!p && !p.hidden && !!p.querySelector('.katex'); })()`);
        await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('texto solto') + 3; v.dispatch({ selection: { anchor: i } }); return true; })()`);
        await wait(300);
        const gone = await run(`(() => { const p = document.querySelector('.cm-math-preview'); return !p || p.hidden; })()`);
        await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('$x^2'); v.dispatch({ selection: { anchor: i + 3 } }); return true; })()`);
        await wait(250);
        await a.click('#cmdOpen'); await wait(150); // abrir a paleta com a prévia visível...
        const palOver = await run(`!!document.querySelector('.cmdk:not([hidden])')`);
        await key('Escape'); await wait(150);
        const goneAfterBlur = await run(`(() => { const p = document.querySelector('.cm-math-preview'); return !!p && !p.hidden; })()`);
        // sai do arquivo: a prévia não pode ficar flutuando sobre outra tela
        await run(clickJs('#tabs [data-tab="file"]')); await wait(250);
        const overBs = await run(`(() => { const p = document.querySelector('.cm-math-preview'); if (!p || p.hidden) return false; const r = p.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === p || p.contains(e)); })()`);
        await key('Escape'); await wait(200);
        flow('Prévia da fórmula', 'Aparece dentro da fórmula, some ao sair, não vaza sobre a gaveta', [!shown && 'prévia não apareceu com o cursor na fórmula', !gone && 'prévia continuou depois de sair da fórmula', !palOver && 'paleta não abriu', overBs && 'prévia ficou visível por cima da gaveta Arquivo']);
        void goneAfterBlur;
        await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const i = t.indexOf('\\n$x^2+y^2$ e texto solto aqui\\n'); if (i >= 0) v.dispatch({ changes: { from: i, to: i + 31 } }); v.focus(); return true; })()`);
      }

      // =====================================================================================
      // 9. Popover de seleção (dicionário/Wikipédia/tradução)
      // =====================================================================================
      {
        const wordPos = await run(`(() => { const v = window.__latex.editor.view; const t = v.state.doc.toString(); const b = t.indexOf('\\\\begin{document}'); const m = /[A-Za-zÀ-ú]{7,}/.exec(t.slice(b + 20)); return b + 20 + m.index + 3; })()`);
        const dbl = async () => {
          const p = await run(`(() => { const v = window.__latex.editor.view; v.dispatch({ selection: { anchor: ${wordPos} }, scrollIntoView: true }); const c = v.coordsAtPos(${wordPos}); return c ? { x: c.left + 2, y: (c.top + c.bottom) / 2 } : null; })()`);
          await wait(120);
          const p2 = await run(`(() => { const c = window.__latex.editor.view.coordsAtPos(${wordPos}); return { x: c.left + 2, y: (c.top + c.bottom) / 2 }; })()`);
          void p;
          const wc = win.webContents;
          for (const cc of [1, 2]) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(p2.x), y: Math.round(p2.y) }); wc.sendInputEvent({ type: 'mouseDown', x: Math.round(p2.x), y: Math.round(p2.y), button: 'left', clickCount: cc }); wc.sendInputEvent({ type: 'mouseUp', x: Math.round(p2.x), y: Math.round(p2.y), button: 'left', clickCount: cc }); await wait(60); }
          await wait(250);
        };
        const lkpOpen = `!!document.querySelector('.lkp')`;
        await a.probe({ id: 'lookup:esc', group: 'Popover de seleção', label: 'Seleção dupla clique: Esc fecha', open: dbl, isOpen: lkpOpen, exits: ['esc'], setup: () => focusEditor() });
        await a.probe({ id: 'lookup:fora', group: 'Popover de seleção', label: 'Seleção: clique fora fecha', open: dbl, isOpen: lkpOpen, exits: ['outside'], noFocusCheck: true, noTyping: true, setup: () => focusEditor() });
        await a.probe({ id: 'lookup:clique', group: 'Popover de seleção', label: 'Clicar de novo no texto fecha', open: dbl, isOpen: lkpOpen, exits: [{ name: 'clique no editor', fn: async () => { const p = await run(`(() => { const v = window.__latex.editor.view; const c = v.coordsAtPos(v.state.doc.length - 1) || { left: 400, top: 300, bottom: 310 }; return { x: c.left + 1, y: (c.top + c.bottom) / 2 }; })()`); await a.mouseAt(p.x, p.y); } }], noFocusCheck: true, noTyping: true, setup: () => focusEditor() });
        // painel do dicionário aberto: Esc fecha tudo (sem pedir rede: só abre o painel de "carregando"/erro)
        await focusEditor(); await dbl();
        const hasBtn = await run(`(() => { const b = [...document.querySelectorAll('.lkp .lkp-btn')].find(x => /Dicionário/.test(x.textContent)); if (!b) return false; b.click(); return true; })()`);
        await wait(250);
        const panelOpen = await run(`!!document.querySelector('.lkp .lkp-panel')`);
        await key('Escape'); await wait(250);
        const closed = await run(`!document.querySelector('.lkp')`);
        flow('Popover de seleção', 'Painel do dicionário aberto: Esc fecha o balão inteiro', [!hasBtn && 'botão Dicionário ausente', hasBtn && !panelOpen && 'painel não abriu', !closed && 'Esc não fechou o balão com o painel aberto']);
        await a.ensureClean();
      }

      // =====================================================================================
      // 10. Painéis laterais: Biblioteca e Claude
      // =====================================================================================
      {
        a.opts.extraLayers = ['.lkp', '.lbp-panel:not([hidden])', '.lbp-ov', '.lbp-modal'];
        const libOpen = `(() => { const p = document.querySelector('.lbp-panel'); return !!p && !p.hidden; })()`;
        const libClose = async () => { await run(`document.querySelector('.lbp-panel:not([hidden]) .lb-close')?.click(); true`); };
        await a.probe({ id: 'lib:rail', group: 'Biblioteca', label: 'Painel da Biblioteca (menu lateral)', invoker: '#tabs [data-lib-toggle]', open: clickJs('#tabs [data-lib-toggle]'), toggle: clickJs('#tabs [data-lib-toggle]'), isOpen: libOpen, exits: ['esc', 'x', 'toggle'], x: '.lbp-panel .lb-close', setup: async () => { await libClose(); await focusEditor(); }, teardown: libClose });
        await a.probe({ id: 'lib:botao', group: 'Biblioteca', label: 'Painel da Biblioteca (seção Inserir)', open: async () => { await section('insert'); await run(clickJs('.group[data-sec="insert"] [data-act="libPanel"]')); }, isOpen: libOpen, exits: ['esc'], setup: async () => { await libClose(); await focusEditor(); }, teardown: libClose });
        a.opts.extraLayers = ['.lkp'];
        // Claude
        const clOpen = `!!window.__claude && !window.__claude.el.hidden`;
        const clClose = async () => { await run(`window.__claude && !window.__claude.el.hidden && window.__claude.close(); true`); };
        a.opts.extraLayers = ['.lkp', '.cl-panel:not([hidden])'];
        await a.probe({ id: 'claude:toggle', group: 'Claude', label: 'Painel do Claude (botão)', invoker: '.tb-claude', open: clickJs('.tb-claude'), toggle: clickJs('.tb-claude'), isOpen: clOpen, exits: ['esc', 'toggle'], noFocusCheck: false, setup: async () => { await clClose(); await focusEditor(); }, teardown: clClose });
        await a.probe({ id: 'claude:atalho', group: 'Claude', label: 'Painel do Claude (Ctrl+Shift+E)', open: () => key('E', ['control', 'shift']), toggle: () => key('E', ['control', 'shift']), isOpen: clOpen, exits: ['toggle', 'esc'], setup: async () => { await clClose(); await focusEditor(); }, teardown: clClose });
        a.opts.extraLayers = ['.lkp'];
        await clClose();
      }

      // =====================================================================================
      // 11. Apresentar: entrar e sair
      // =====================================================================================
      {
        const { BrowserWindow } = require('electron');
        await a.ensureClean(); await focusEditor();
        for (const [label, trigger, closer] of [['botão Apresentar', clickJs('.tb-present'), 'esc'], ['F5', null, 'esc']]) {
          const e0 = errCount();
          if (trigger) await run(trigger); else await key('F5');
          let pw = null;
          for (let t = 0; t < 200 && !pw; t++) { pw = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed()); if (!pw) await wait(50); }
          let loaded = false;
          if (pw) loaded = await (async () => { for (let t = 0; t < 20000; t += 50) { try { if (await pw.webContents.executeJavaScript('!!window.__present && !!document.querySelector("#sheet canvas")')) return true; } catch { /* carregando */ } await wait(50); } return false; })();
          let gone = false;
          if (pw) {
            if (closer === 'esc') { pw.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); pw.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); }
            for (let t = 0; t < 60 && !pw.isDestroyed(); t++) await wait(100);
            gone = pw.isDestroyed();
          }
          await wait(200);
          const snap = await a.snapshot();
          flow('Apresentar', `${label}: abre, Esc sai`, [!pw && 'janela da apresentação não abriu', pw && !loaded && 'primeira página não apareceu', pw && !gone && 'Esc não fechou a apresentação', snap.layers.length && 'camada restou na janela principal', errCount() > e0 && 'erro de console']);
          if (pw && !gone) { try { pw.destroy(); } catch { /* ok */ } }
          await focusEditor();
          await key('Z'); await wait(80);
          const typed = (await edText()).includes('z');
          flow('Apresentar', `${label}: editor responde depois`, [!typed && 'editor não aceitou digitar']);
          await key('Backspace');
        }
      }

      // =====================================================================================
      // 12. Varredura: cada botão/controle de cada seção (clica, observa, sai)
      // =====================================================================================
      {
        await a.ensureClean();
        const secs = !want('Seção') ? [] : ['home', 'insert', 'compile', 'review', 'github', 'view', 'help'];
        const seen = new Set(['dlgProbed']);
        // desliga painéis que podem ficar abertos
        for (const sec of secs) {
          await section(sec); await wait(120);
          const btns = await run(`[...document.querySelectorAll('#ribbon .group[data-sec="${sec}"] button[data-act], #ribbon .group[data-sec="${sec}"] button[data-menu]')].map(b => ({ act: b.dataset.act || null, menu: b.dataset.menu || null, label: (b.title || b.textContent).replace(/\\s+/g, ' ').trim().slice(0, 40), idx: [...document.querySelectorAll('#ribbon .group[data-sec="${sec}"] button')].indexOf(b) }))`);
          for (const b of btns) {
            const id = b.act ? `act:${b.act}` : `menu:${b.menu}`;
            const key2 = `${sec}|${id}|${b.label}`;
            if (seen.has(key2)) continue;
            seen.add(key2);
            if (b.act && SKIP_ACTS.has(b.act)) { continue; }
            await a.ensureClean(); await quiet(); await section(sec); await focusEditor();
            const e0 = errCount();
            const before = await a.snapshot();
            const clk = `(() => { const b = [...document.querySelectorAll('#ribbon .group[data-sec="${sec}"] button')][${b.idx}]; b.click(); return true; })()`;
            await run(clk); await wait(220);
            const after = await a.snapshot();
            const opened = after.layers.length > before.layers.length || (after.layers.length && after.layers.map((l) => l.sel).join() !== before.layers.map((l) => l.sel).join());
            const panelOpen = await run(`!document.getElementById('logView').hidden || !document.getElementById('searchView').hidden || !document.getElementById('historyView').hidden || !!document.querySelector('.cm-search') || (window.__claude && !window.__claude.el.hidden) || (document.querySelector('.lbp-panel') && !document.querySelector('.lbp-panel').hidden)`);
            const issues = [];
            if (opened) {
              await key('Escape'); await wait(200);
              const s2 = await a.snapshot();
              if (s2.layers.length > before.layers.length) { issues.push(`Esc não fechou (${s2.layers.map((l) => l.sel).join(' + ')})`); await a.ensureClean(); }
              else if (!s2.focusInEditor && !s2.focusIsBody) { /* foco em outro controle: aceitável */ }
              if (s2.focusIsBody && !before.focusIsBody) issues.push('foco perdido depois de Esc');
            } else if (panelOpen) {
              await key('Escape'); await wait(200);
              const still = await run(`!document.getElementById('logView').hidden || !document.getElementById('searchView').hidden || !document.getElementById('historyView').hidden || !!document.querySelector('.cm-search') || (window.__claude && !window.__claude.el.hidden)`);
              if (still) issues.push('painel aberto não fecha com Esc');
            } else {
              // ação direta ou alternância: nada ficou aberto; editor continua respondendo
              if (after.layers.length > before.layers.length) issues.push('camada inesperada');
            }
            if (errCount() > e0) issues.push('erro de console: ' + a.consoleErrors[a.consoleErrors.length - 1].msg.slice(0, 120));
            await a.ensureClean(); await quiet();
            const fine = await a.snapshot();
            if (fine.layers.length) issues.push('restou: ' + fine.layers.map((l) => l.sel).join(' + '));
            // o editor ainda aceita digitação
            await run(`window.__latexActions().layoutSplit(); true`);
            await focusEditor();
            await run(`(() => { const v = window.__latex.editor.view; v.dispatch({ selection: { anchor: v.state.doc.length } }); return true; })()`);
            const n0 = (await edText()).length;
            await key('Q'); await wait(60);
            const n1 = (await edText()).length;
            if (n1 !== n0 + 1) issues.push('editor não aceitou digitar depois do comando');
            else await key('Backspace');
            // desfaz modificações de teste (bold etc.)
            flow(`Seção ${sec}`, `${b.label || id} [${id}]`, issues, { exits: { esc: opened || panelOpen ? issues.every((i) => !/Esc|fecha/.test(i)) : null }, open: opened || panelOpen ? true : null });
            // recupera o texto original caso o comando tenha inserido algo
            await run(`(() => { const v = window.__latex.editor.view; return true; })()`);
          }
        }
        // controles de formulário da faixa: caixas de seleção e listas
        for (const [label, setup] of [
          ['Arquivos e Estrutura (caixa)', `(() => { const c = document.getElementById('showSidebar'); c.checked = !c.checked; c.dispatchEvent(new Event('change')); return true; })()`],
          ['Autocompletar (caixa)', `(() => { const c = document.getElementById('optComplete'); c.checked = !c.checked; c.dispatchEvent(new Event('change')); return true; })()`],
          ['Fechar parênteses (caixa)', `(() => { const c = document.getElementById('optBrackets'); c.checked = !c.checked; c.dispatchEvent(new Event('change')); return true; })()`],
          ['Tema do editor (lista)', `(() => { const s = document.getElementById('edTheme'); s.value = s.value === 'dark' ? 'light' : 'dark'; s.dispatchEvent(new Event('change')); return true; })()`],
          ['Fonte do editor (lista)', `(() => { const s = document.getElementById('edFont'); s.value = s.value === '16' ? '14' : '16'; s.dispatchEvent(new Event('change')); return true; })()`],
          ['Layout só PDF / só código / dividido', `(() => { const A = window.__latexActions(); A.layoutPdf(); return true; })()`],
        ]) {
          await a.ensureClean(); await section('view'); await focusEditor();
          const e0 = errCount();
          await run(setup); await wait(200);
          await run(setup); await wait(200); // volta ao estado anterior (alternância)
          await run(`(() => { const A = window.__latexActions(); A.layoutSplit(); return true; })()`);
          await wait(150);
          await focusEditor();
          const n0 = (await edText()).length; await key('Q'); await wait(60); const n1 = (await edText()).length; if (n1 === n0 + 1) await key('Backspace');
          flow('Controles de formulário', label, [errCount() > e0 && 'erro de console', n1 !== n0 + 1 && 'editor não responde depois', (await a.snapshot()).layers.length && 'camada sobrando']);
        }
        await a.ensureClean();
      }

      // =====================================================================================
      // 13. Rodapé: botões da barra de status
      // =====================================================================================
      for (const [label, s, isOpen, exits] of [
        ['Linha, Coluna (Ir para a linha)', '#sbPos', null, ['esc', 'cancel']],
        ['Documento principal', '#sbMain', null, ['esc']],
        ['GitHub (barra de status)', '#sbGit', null, ['esc']],
      ]) {
        const e0 = errCount();
        await a.ensureClean(); await quiet(); await focusEditor();
        const before = await a.snapshot();
        await run(clickJs(s)); await wait(250);
        const after = await a.snapshot();
        const opened = after.layers.length > before.layers.length;
        const issues = [];
        if (opened) { await key('Escape'); await wait(200); if ((await a.snapshot()).layers.length > before.layers.length) { issues.push('Esc não fechou'); await a.ensureClean(); } }
        if (errCount() > e0) issues.push('erro de console');
        flow('Barra de status', label, issues);
        await section('home');
      }
      // Citação (Biblioteca): janela própria da Biblioteca (fora do #layer); roda por último e com limite de tempo
      if (want('Biblioteca')) {
        await a.ensureClean(); await focusEditor();
        const e0 = errCount();
        await run(`(() => { window.__latexActions().cite(); return true; })()`);
        const open = await a.until(`!!document.querySelector('.lbp-modal')`, 8000);
        await key('Escape'); await wait(300);
        const closed = await a.until(`!document.querySelector('.lbp-modal')`, 3000);
        flow('Biblioteca', 'Citação (Biblioteca): abre e Esc fecha', [!open && 'janela não abriu', open && !closed && 'Esc não fechou', open && closed && !(await run(`!!document.activeElement.closest('.cm-content')`)) && 'foco não voltou ao editor', errCount() > e0 && 'erro de console']);
      }
      void exitsUnused;
    } catch (e) {
      console.error('FALHOU: exceção na auditoria:', e && e.stack || e);
      a.record({ id: 'exc', group: 'Execução', label: 'Exceção', issues: [String(e && e.message || e).slice(0, 300)] });
    }
    try {
      const f = await a.finish({ exit: false });
      let md = fs.readFileSync(f.md, 'utf8');
      md += '\n## Observações\n\n' + (notes.length ? notes.map((n) => `- ${n}`).join('\n') : '- (nenhuma)') + '\n';
      fs.writeFileSync(f.md, md);
      if (f.failed) { console.error(`FALHOU: ${f.failed} problema(s) de navegação`); process.exit(1); }
      console.log('OK');
      process.exit(0);
    } catch (e) { console.error('FALHOU', e); process.exit(1); }
  });
};
const exitsUnused = null;
