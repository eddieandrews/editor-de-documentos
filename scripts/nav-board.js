// Auditoria de navegação do Quadro branco (SMOKE_MODE=nav-board): entrar e sair de cada comando com entrada REAL (mouse/teclado).
// Usa o motor scripts/nav-audit-core.js. Relatório: NAV_REPORT (padrão: temp/nav-board.md).
const { createNavAudit } = require('./nav-audit-core');

module.exports = (win) => {
  if (process.env.NAV_DBG) return require('./nav-dbg')(win);
  const a = createNavAudit(win, { mode: 'board', editorSel: '#__sem_editor', extraLayers: ['.lbp-panel', '#present:not([hidden])'], report: process.env.NAV_REPORT });
  const { run, wait, key, until } = a;
  const B = (expr) => { const k = expr.lastIndexOf(';'); const body = k < 0 ? `return (${expr});` : `${expr.slice(0, k + 1)} return (${expr.slice(k + 1)});`; return run(`(() => { const B = window.__board.B; ${body} })()`).catch((e) => { throw new Error('B(' + expr.slice(0, 80) + '): ' + e.message); }); };
  const rec = (group, label, issues, notes = []) => a.record({ id: `${group}:${label}`, group, label, issues: issues.filter(Boolean), notes });
  const cv = () => run(`(() => { const r = document.getElementById('cv').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const world = async (wx, wy) => { const c = await cv(); const s = await B(`B.toScreen(${wx}, ${wy})`); return [c.x + s[0], c.y + s[1]]; };
  const cursor = () => run(`document.getElementById('cv').style.cursor || getComputedStyle(document.getElementById('cv')).cursor`);
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  const drag = async (x0, y0, x1, y1, n = 8) => {
    mouse('mouseMove', x0, y0); await wait(30); mouse('mouseDown', x0, y0); await wait(20);
    for (let k = 1; k <= n; k++) { mouse('mouseMove', x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, { modifiers: ['leftButtonDown'] }); await wait(14); }
    mouse('mouseUp', x1, y1); await wait(120);
  };
  const clickAt = async (x, y, extra) => { mouse('mouseMove', x, y); await wait(30); mouse('mouseDown', x, y, extra); mouse('mouseUp', x, y, extra); await wait(120); };
  // clica no item de menu (ou botão) cujo texto contém `text`, dentro de `root`
  const clickText = async (root, text, tag = 'button') => {
    const p = await run(`(() => { const r = document.querySelector(${JSON.stringify(root)}); if (!r) return null; const e = [...r.querySelectorAll(${JSON.stringify(tag)})].find((b) => b.textContent.replace(/\\s+/g, ' ').includes(${JSON.stringify(text)}) && !b.disabled); if (!e) return null; const q = e.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; })()`);
    if (!p) return false;
    await a.mouseAt(p.x, p.y); await wait(150); return true;
  };
  const rightClick = async (x, y) => {
    mouse('mouseMove', x, y); await wait(30);
    mouse('mouseDown', x, y, { button: 'right' }); mouse('mouseUp', x, y, { button: 'right' }); await wait(200);
    if (!(await run(`document.querySelectorAll('.menu').length`))) { win.webContents.sendInputEvent({ type: 'contextMenu', x: Math.round(x), y: Math.round(y) }); await wait(200); }
  };
  const selectOne = async () => { await B(`B.setTool('select'); B.clearSel(); true`); await run(`(() => { const B = window.__board.B, n = window.__board.M.makeNote(-100, 100, '#ffe066'); B.items().push(n); B.select([n.id]); B.emit('change'); return true; })()`); };
  const resetView = () => run(`(() => { const B = window.__board.B, v = B.view(); v.x = -B.W / 2; v.y = -B.H / 2; v.z = 1; B.invalidate(); return true; })()`);
  const rail = (m) => `#tabs [data-menu="${m}"]`;
  const layers = async () => (await a.snapshot()).layers.length;

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      await until(`!!window.__board && !!window.__board.B`, 15000);
      await wait(600);
      win.focus(); win.webContents.focus();
      await B(`B.setTool('select'); true`);

      // ============ menus do menu lateral ============
      for (const [m, label] of [['file', 'Arquivo'], ['edit', 'Editar'], ['insert', 'Inserir'], ['arrange', 'Organizar'], ['view', 'Exibir'], ['modes', 'Modos']]) {
        await a.probe({ id: `rail:${m}`, group: 'Menu lateral', label, invoker: rail(m), open: async (x) => x.click(rail(m)), exits: ['esc', 'outside', 'toggle'], toggle: async (x) => x.click(rail(m)), arrows: true, noFocusCheck: true, setup: m === 'arrange' ? selectOne : undefined });
      }
      // menus da barra rápida
      for (const [m, label] of [['shapes', 'Mais formas'], ['bg', 'Fundo do quadro'], ['format', 'Formato da tela'], ['mold', 'Molduras'], ['zoom', 'Zoom']]) {
        await a.probe({ id: `qb:${m}`, group: 'Barra rápida', label, invoker: `#quickbar [data-menu="${m}"]`, open: async (x) => x.click(`#quickbar [data-menu="${m}"]`), exits: ['esc', 'outside', 'toggle'], toggle: async (x) => x.click(`#quickbar [data-menu="${m}"]`), arrows: true, noFocusCheck: true, setup: m === 'arrange' ? selectOne : undefined });
      }
      // foco volta ao botão que abriu o menu quando se sai com Esc
      for (const sel of [rail('file'), rail('view'), '#quickbar [data-menu="zoom"]']) {
        const iss = [];
        await a.click(sel); await wait(150);
        await key('Escape'); await wait(100);
        const ok = await run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return document.activeElement === e || e.contains(document.activeElement); })()`);
        if (!ok) iss.push('foco não voltou ao botão do menu após Esc');
        if (await run(`document.querySelectorAll('.menu').length`)) iss.push('menu não fechou');
        rec('Menu lateral', `Foco após Esc (${sel.replace(/^#w+ /, '')})`, iss);
      }
      // trocar de menu com outro aberto: o primeiro fecha e só o segundo fica
      {
        const iss = [];
        await a.click(rail('edit')); await wait(150);
        await a.click(rail('view')); await wait(150);
        const n = await run(`document.querySelectorAll('.menu').length`);
        if (n !== 1) iss.push(`ao abrir Exibir com Editar aberto sobraram ${n} menus`);
        await key('Escape'); await wait(100);
        if (await run(`document.querySelectorAll('.menu').length`)) iss.push('Esc não fechou o menu Exibir');
        rec('Menu lateral', 'Trocar de menu aberto', iss);
      }
      // escolher um item fecha o menu (e o comando acontece)
      {
        const iss = [];
        await B(`B.frame().bg`);
        await a.click(rail('view')); await wait(150);
        const ok = await clickText('.menu', 'Quadriculado');
        if (!ok) iss.push('item "Quadriculado" não encontrado');
        if (await run(`document.querySelectorAll('.menu').length`)) iss.push('menu ficou aberto após escolher item');
        const bg = await B(`B.frame().bg`);
        if (!/grid|quad|dots|lines/i.test(String(bg)) && bg === 'white') iss.push(`fundo não mudou (${bg})`);
        await B(`B.setBg('white'); true`);
        rec('Menu lateral', 'Escolher item de menu fecha o menu', iss);
      }
      // setas + Enter num menu
      {
        const iss = [];
        await a.click(rail('view')); await wait(150);
        await key('Down'); await key('Down');
        const f = await run(`(document.activeElement && document.activeElement.className) || ''`);
        const kb = await run(`!!document.querySelector('.menu .mi.kb, .menu [aria-selected=true]')`);
        if (!/mi/.test(String(f)) && !kb) iss.push(`setas não focam item do menu (foco: ${f})`);
        await key('Escape'); await wait(100);
        rec('Menu lateral', 'Setas no menu', iss);
      }

      // painel de quadros pelo rail "Quadros"
      {
        const iss = [];
        const vis = () => run(`document.getElementById('frames').getBoundingClientRect().width > 0 && !document.body.classList.contains('no-frames')`);
        const v0 = await vis();
        await a.click('#tabs [data-act="togglePanel"]'); await wait(200);
        const v1 = await vis();
        await a.click('#tabs [data-act="togglePanel"]'); await wait(200);
        const v2 = await vis();
        if (v0 === v1) iss.push('alternar o painel de quadros não mudou nada');
        if (v0 !== v2) iss.push('alternar duas vezes não voltou ao estado inicial');
        rec('Quadros', 'Painel de quadros (alternar)', iss);
      }
      {
        const iss = [];
        const n0 = await B(`B.doc.frames.length`);
        await a.click('#framesHead [data-act="addFrame"]'); await wait(200);
        const n1 = await B(`B.doc.frames.length`);
        if (n1 !== n0 + 1) iss.push('"Novo quadro" não criou quadro');
        // trocar por miniatura
        const thumbs = await run(`document.querySelectorAll('#frameList > *').length`);
        if (thumbs !== n1) iss.push(`miniaturas (${thumbs}) != quadros (${n1})`);
        await a.click('#frameList > *:first-child'); await wait(150);
        if ((await B(`B.fi`)) !== 0) iss.push('clicar na miniatura 1 não foi para o quadro 1');
        await a.click('[data-act="nextFrame"].qb'); await wait(120);
        if ((await B(`B.fi`)) !== 1) iss.push('botão próximo não avançou');
        await key('PageUp'); await wait(100);
        if ((await B(`B.fi`)) !== 0) iss.push('PageUp não voltou');
        await key('PageDown'); await wait(100);
        if ((await B(`B.fi`)) !== 1) iss.push('PageDown não avançou');
        // menu de contexto das miniaturas?
        await B(`B.deleteFrame(); true`); await wait(150);
        if ((await B(`B.doc.frames.length`)) !== n0) iss.push('excluir quadro não funcionou');
        rec('Quadros', 'Novo/trocar/excluir quadro', iss);
      }

      // ============ ferramentas: entrar -> desenhar -> sair ============
      await B(`B.items().length`); await run(`(() => { const B = window.__board.B; B.frame().items.length = 0; B.invalidate(); return true; })()`); await resetView();
      const TOOLS = [
        ['lasso', 'Laço', 'crosshair', 'drag'], ['hand', 'Mão', 'grab', 'drag'],
        ['pen', 'Caneta', 'crosshair', 'drag'], ['marker', 'Marcador', 'crosshair', 'drag'], ['hl', 'Marca-texto', 'crosshair', 'drag'],
        ['gouache', 'Guache', 'crosshair', 'drag'], ['oil', 'Óleo', 'crosshair', 'drag'], ['pencil', 'Lápis', 'crosshair', 'drag'], ['fill', 'Preencher com tinta', 'crosshair', 'click'],
        ['eraser', 'Borracha', 'none', 'drag'], ['laser', 'Laser', 'none', 'drag'],
        ['note', 'Nota adesiva', 'copy', 'click'], ['text', 'Caixa de texto', 'text', 'click'],
        ['shape', 'Formas', 'crosshair', 'drag'], ['connector', 'Conector', 'crosshair', 'drag'],
      ];
      const BAD_CURSORS = /crosshair|none|text|copy|grab/;
      for (const [tool, label, cur, how] of TOOLS) {
        for (const exitVia of ['Esc', 'tecla V', 'botão Selecionar', 'mesmo botão']) {
          const iss = [];
          await B(`B.setTool('select'); B.clearSel(); true`);
          await wait(60);
          const n0 = await B(`B.items().length`);
          await a.click(`#quickbar [data-tool="${tool}"]`);
          if ((await B(`B.tool`)) !== tool) iss.push(`clicar no botão não ativou a ferramenta (${await B('B.tool')})`);
          if (!(await run(`document.querySelector('#quickbar [data-tool="${tool}"]').classList.contains('on')`))) iss.push('botão não ficou destacado');
          const c = await cursor();
          if (!String(c).includes(cur)) iss.push(`cursor ${c} (esperado ${cur})`);
          // propbar da ferramenta
          const [x0, y0] = await world(-260, -120);
          if (how === 'drag') await drag(x0, y0, x0 + 160, y0 + 70);
          else await clickAt(x0, y0);
          if (tool === 'note' || tool === 'text') {
            if (!(await B(`B.isEditing()`))) iss.push('clicar não entrou em edição de texto');
            win.webContents.insertText('Texto de teste');
            await wait(80);
            await key('Escape'); await wait(120);
            if (await B(`B.isEditing()`)) iss.push('Esc não terminou a edição');
            if (await run(`!!document.querySelector('#textLayer textarea')`)) iss.push('textarea ficou na tela');
            const txt = await B(`B.items().filter((i) => i.t === '${tool}').map((i) => i.text).join('|')`);
            if (!String(txt).includes('Texto de teste')) iss.push(`Esc perdeu o texto (${txt})`);
            const tl = await B(`B.tool`);
            if (tl !== tool && tl !== 'select') iss.push(`ferramenta mudou para ${tl}`);
            if (tl === 'select') { await a.click(`#quickbar [data-tool="${tool}"]`); await wait(50); } // Esc já saiu da ferramenta
          } else if (['pen', 'marker', 'hl', 'gouache', 'oil', 'pencil', 'shape', 'connector'].includes(tool)) {
            const n1 = await B(`B.items().length`);
            if (n1 <= n0) iss.push(`nada foi desenhado (${n0} -> ${n1})`);
          }
          if ((await B(`B.tool`)) === 'select') { await a.click(`#quickbar [data-tool="${tool}"]`); await wait(50); } // a ferramenta já voltou sozinha ao Selecionar depois de criar o objeto
          // sair
          if (exitVia === 'Esc') await key('Escape');
          else if (exitVia === 'tecla V') await key('v');
          else if (exitVia === 'botão Selecionar') await a.click('#quickbar [data-tool="select"]');
          else { await a.click(`#quickbar [data-tool="${tool}"]`); }
          await wait(100);
          const t1 = await B(`B.tool`);
          if (t1 !== 'select') iss.push(`${exitVia}: continua na ferramenta ${t1}`);
          if (await run(`document.querySelector('#quickbar [data-tool="${tool}"]').classList.contains('on')`)) iss.push(`${exitVia}: botão continua destacado`);
          const c2 = await cursor();
          if (BAD_CURSORS.test(String(c2))) iss.push(`${exitVia}: cursor preso (${c2})`);
          if (await layers()) iss.push(`${exitVia}: camada sobrou`);
          if (await B(`B.isEditing()`)) iss.push(`${exitVia}: edição presa`);
          // continua responsivo: V/P trocam de ferramenta e Esc volta
          await key('p'); const tp = await B(`B.tool`); await key('Escape'); const tq = await B(`B.tool`);
          if (tp !== 'pen' || tq !== 'select') iss.push(`${exitVia}: teclado sem resposta depois (${tp}/${tq})`);
          await B(`B.undo(); B.undo(); true`);
          rec('Ferramentas', `${label} — sair por ${exitVia}`, iss);
        }
      }
      // select tool + atalhos
      {
        const iss = [];
        for (const [k, t] of [['q', 'lasso'], ['h', 'hand'], ['p', 'pen'], ['m', 'marker'], ['r', 'hl'], ['e', 'eraser'], ['l', 'laser'], ['n', 'note'], ['t', 'text'], ['s', 'shape'], ['c', 'connector']]) {
          await key(k); const got = await B(`B.tool`);
          if (got !== t) iss.push(`tecla ${k}: ${got} (esperado ${t})`);
          if (t === 'note' || t === 'text') { /* sem clicar: nada em edição */ }
          await key('Escape');
          if ((await B(`B.tool`)) !== 'select') iss.push(`Esc não saiu de ${t}`);
        }
        rec('Ferramentas', 'Atalhos de teclado (entrar/sair)', iss);
      }
      // Espaço = mão temporária
      {
        const iss = [];
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Space' }); await wait(80);
        const c = await cursor();
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Space' }); await wait(80);
        const c2 = await cursor();
        if (!/grab/.test(String(c))) iss.push(`Espaço não mostra a mão (${c})`);
        if (/grab/.test(String(c2))) iss.push(`cursor da mão ficou preso após soltar Espaço (${c2})`);
        rec('Ferramentas', 'Espaço = mão temporária', iss);
      }
      // Esc no meio de um traço
      {
        const iss = [];
        await a.click('#quickbar [data-tool="pen"]');
        const [x0, y0] = await world(-100, 100);
        mouse('mouseMove', x0, y0); await wait(30); mouse('mouseDown', x0, y0);
        for (let k = 1; k < 6; k++) { mouse('mouseMove', x0 + k * 10, y0 + k * 5, { modifiers: ['leftButtonDown'] }); await wait(14); }
        await key('Escape'); await wait(80);
        mouse('mouseUp', x0 + 60, y0 + 30); await wait(120);
        if ((await B(`B.tool`)) !== 'select') iss.push('Esc durante o traço não saiu da caneta');
        if (await B(`B.live && B.live.length`)) iss.push('traço fantasma ficou na tela (B.live)');
        // clicar com a caneta ainda ativa não pode deixar o app preso
        await key('Escape');
        await B(`B.undo(); true`);
        rec('Ferramentas', 'Esc no meio de um traço', iss);
      }
      // Eraser/laser: sair com o cursor sobre o palco
      // ============ edição de texto ============
      await resetView();
      for (const [kind, label] of [['note', 'Nota adesiva'], ['text', 'Caixa de texto']]) {
        const iss = [];
        await B(`B.setTool('select'); true`);
        await a.click(`#quickbar [data-tool="${kind}"]`);
        const [x0, y0] = await world(120, -100);
        await clickAt(x0, y0);
        if (!(await B(`B.isEditing()`))) iss.push(`clicar não entrou em edição (ferramenta ${await B('B.tool')}, itens ${await B('B.items().length')})`);
        win.webContents.insertText('Linha 1'); await wait(60);
        // clicar fora termina a edição e mantém o texto
        const [fx, fy] = await world(-420, 250);
        await B(`B.setTool('select'); true`);
        await clickAt(fx, fy);
        if (await B(`B.isEditing()`)) iss.push('clicar fora não terminou a edição');
        let txt = await B(`B.items().filter((i) => i.t === '${kind}').map((i) => i.text).join('|')`);
        if (!String(txt).includes('Linha 1')) iss.push(`clicar fora perdeu o texto (${txt})`);
        // duplo clique reabre; Esc termina e preserva; Ctrl+Enter termina
        await clickAt(x0 + 20, y0 + 20, { clickCount: 2 });
        mouse('mouseDown', x0 + 20, y0 + 20, { clickCount: 2 }); mouse('mouseUp', x0 + 20, y0 + 20, { clickCount: 2 }); await wait(150);
        if (!(await B(`B.isEditing()`))) iss.push('duplo clique não reabriu a edição');
        await key('End', ['control']); win.webContents.insertText(' mais'); await wait(60);
        await key('Escape'); await wait(100);
        txt = await B(`B.items().filter((i) => i.t === '${kind}').map((i) => i.text).join('|')`);
        if (await B(`B.isEditing()`)) iss.push('Esc não terminou a edição (reabertura)');
        if (!String(txt).includes('Linha 1 mais')) iss.push(`Esc perdeu o texto da reedição (${txt})`);
        // Esc, depois Esc de novo: seleção limpa e nada trava
        await key('Escape');
        if (await layers()) iss.push('camada sobrou');
        // F2-like: editar texto pelo menu de contexto
        await B(`B.undo(); B.undo(); B.undo(); true`);
        rec('Edição de texto', label, iss);
      }
      // texto vazio é descartado ao sair
      {
        const iss = [];
        await a.click('#quickbar [data-tool="text"]');
        const [x0, y0] = await world(-300, 150);
        await clickAt(x0, y0);
        await key('Escape'); await wait(100);
        const n = await B(`B.items().filter((i) => i.t === 'text').length`);
        if (n) iss.push('caixa de texto vazia ficou no quadro');
        await key('Escape');
        rec('Edição de texto', 'Caixa de texto vazia é descartada', iss);
      }

      // ============ menu de contexto ============
      await resetView();
      {
        const iss = [];
        await B(`B.setTool('select'); true`);
        const [x0, y0] = await world(-50, -50);
        for (const [exit, doExit] of [['esc', () => key('Escape')], ['fora', async () => { const p = await a.outsidePoint(); await a.mouseAt(p.x, p.y); }], ['escolher item', async () => { await clickText('.menu', 'Colar'); }]]) {
          await rightClick(x0, y0);
          if (!(await run(`document.querySelectorAll('.menu').length`))) { iss.push(`menu de contexto não abriu (em ${Math.round(x0)},${Math.round(y0)}; cv ${JSON.stringify(await cv())}; tool ${await B('B.tool')}; layers ${await layers()})`); break; }
          await key('Down'); await wait(40);
          await doExit(); await wait(200);
          if (await run(`document.querySelectorAll('.menu').length`)) iss.push(`menu de contexto não fechou (${exit})`);
          if ((await B(`B.tool`)) !== 'select') iss.push(`${exit}: ferramenta mudou`);
        }
        rec('Menu de contexto', 'Botão direito no quadro', iss);
      }
      {
        // com um item selecionado e menu aberto: Esc fecha o menu e preserva a seleção
        const iss = [];
        await selectOne();
        const [x0, y0] = await world(0, 0);
        await rightClick(x0, y0);
        const hadSel = await B(`B.sel.size`);
        await key('Escape'); await wait(100);
        const stillSel = await B(`B.sel.size`);
        if (await run(`document.querySelectorAll('.menu').length`)) iss.push('menu não fechou');
        if (hadSel && !stillSel) iss.push('Esc fechou o menu e também limpou a seleção (deveria fechar só o menu)');
        await B(`B.setTool('select'); B.clearSel(); B.undo(); true`);
        rec('Menu de contexto', 'Esc fecha só o menu (seleção preservada)', iss);
      }

      // ============ diálogos ============
      await a.probe({ id: 'dlg:rename', group: 'Diálogos', label: 'Renomear quadro (menu Arquivo)', invoker: rail('file'), open: async (x) => { await x.click(rail('file')); await wait(150); await clickText('.menu', 'Renomear'); }, exits: ['esc', 'x', 'cancel', 'outside'], outside: 'stay', trap: true, focus: 'body-ok' });
      await a.probe({ id: 'dlg:rename2', group: 'Diálogos', label: 'Renomear (duplo clique no título)', open: `document.getElementById('doctitle').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`, exits: ['esc', 'x', 'cancel'], focus: 'body-ok' });
      await a.probe({ id: 'dlg:palette', group: 'Diálogos', label: 'Paleta de cores do aplicativo (Cores)', open: async (x) => x.click('.rail-pal'), invoker: '.rail-pal', exits: ['esc', 'x', 'cancel', 'outside'], outside: 'any', trap: true, focus: 'body-ok' });
      await a.probe({ id: 'dlg:formula', group: 'Diálogos', label: 'Inserir fórmula (menu Inserir)', open: async (x) => { await x.click(rail('insert')); await wait(150); await clickText('.menu', 'Fórmula'); }, exits: ['esc', 'x', 'cancel', 'outside'], outside: 'stay', trap: true, focus: 'body-ok' });
      await a.probe({ id: 'dlg:cmdk', group: 'Diálogos', label: 'Paleta de comandos (Ctrl+K)', open: async (x) => { await x.key('k', ['control']); }, toggle: async (x) => { await x.key('k', ['control']); }, exits: ['esc', 'toggle', 'outside'], noFocusCheck: true });
      await a.probe({ id: 'dlg:cmdk-btn', group: 'Diálogos', label: 'Paleta de comandos (botão do cabeçalho)', open: async (x) => x.click('#cmdOpen'), invoker: '#cmdOpen', exits: ['esc', 'outside'], noFocusCheck: true });
      // confirmação de descartar (com alterações): Novo quadro -> Cancelar
      for (const exit of ['esc', 'x', 'cancel']) {
        const iss = [];
        await B(`B.setDirty(true); true`);
        await a.click(rail('file')); await wait(150);
        await clickText('.menu', 'Novo quadro branco'); await wait(200);
        if (!(await run(`!!document.querySelector('.overlay .dialog')`))) { iss.push('confirmação de descarte não apareceu'); }
        else {
          if (exit === 'esc') await key('Escape'); else await a.click(exit === 'x' ? '.overlay .x' : '.overlay .btn:last-child');
          await wait(200);
          if (await layers()) iss.push(`${exit}: confirmação ficou`);
          if (!(await B(`B.dirty`))) iss.push(`${exit}: cancelar descartou o quadro`);
        }
        await B(`B.setDirty(false); true`);
        rec('Diálogos', `Confirmar descarte — sair por ${exit}`, iss);
      }
      // exportar (diálogos nativos são simulados): o app não pode travar nem deixar camada
      for (const [id, label, menuText] of [['png', 'Exportar PNG', 'Exportar quadro atual como PNG'], ['pdf', 'Exportar PDF', 'Exportar todos os quadros como PDF']]) {
        const iss = [];
        await a.click(rail('file')); await wait(150);
        await clickText('.menu', menuText);
        await wait(1200);
        if (await run(`document.querySelectorAll('.menu').length`)) iss.push('menu ficou aberto');
        const dl = await run(`!!document.querySelector('.overlay .dialog')`);
        if (dl) { await key('Escape'); await wait(150); }
        if (await layers()) iss.push('camada sobrou depois de exportar/cancelar');
        await key('v'); await wait(60);
        rec('Diálogos', `${label} (cancelar o seletor nativo)`, iss, dl ? ['abriu alerta: ' + 'ok'] : []);
      }
      // abrir arquivo (seletor nativo cancelado)
      {
        const iss = [];
        await a.click(rail('file')); await wait(150);
        await clickText('.menu', 'Abrir...'); await wait(500);
        if (await layers()) { await key('Escape'); await wait(100); iss.push('camada sobrou após cancelar Abrir'); }
        rec('Diálogos', 'Abrir... (cancelar o seletor nativo)', iss);
      }

      // ============ Biblioteca (painel) ============
      await a.probe({ id: 'lib:panel', group: 'Painel Biblioteca', label: 'Painel de referências', invoker: '.rail-lib', open: async (x) => x.click('.rail-lib'), toggle: async (x) => x.click('.rail-lib'), isOpen: `!!document.querySelector('.lbp-panel') && !document.querySelector('.lbp-panel').hidden`, layer: '.lbp-panel', exits: ['esc', 'toggle', 'x'], focus: 'body-ok' });

      // ============ Apresentar ============
      for (const [how, label] of [['esc', 'Esc'], ['sair', 'botão Sair'], ['f5', 'F5 de novo?']].slice(0, 2)) {
        const iss = [];
        await B(`B.setTool('select'); true`);
        await a.click('[data-act="present"]'); await wait(500);
        const on = await run(`!document.getElementById('present').hidden`);
        if (!on) iss.push('Apresentar não abriu');
        else {
          if (!(await run(`window.__board.presenter.active`))) iss.push('presenter.active falso');
          if (!(await B(`B.doc.frames.length > 0`))) iss.push('sem quadros');
          await key('Right'); await key('Left'); await key('PageDown'); await key('PageUp'); await wait(100);
          // Esc dentro de modos de caneta volta ao ponteiro ou sai?
          if (how === 'esc') await key('Escape'); else await a.click('#pbar [data-p="exit"]');
          await wait(500);
          if (!(await run(`document.getElementById('present').hidden`))) iss.push(`${label}: modo apresentação não fechou`);
          if (await run(`window.__board.presenter.active`)) iss.push(`${label}: presenter.active continua`);
          if (await run(`document.body.style.overflow === 'hidden'`)) iss.push('rolagem travada');
          await key('p'); const t = await B(`B.tool`); await key('Escape');
          if (t !== 'pen') iss.push(`${label}: teclado do quadro sem resposta após sair (${t})`);
        }
        rec('Apresentação', `Entrar/sair — ${label}`, iss);
      }
      {
        // dentro da apresentação: ferramentas entram e saem; navegação entre quadros
        const iss = [];
        await B(`B.addFrame(); B.gotoFrame(0); true`); await wait(150);
        await a.click('[data-act="present"]'); await wait(500);
        const n0 = await run(`document.getElementById('pnum').textContent`);
        await key('Right'); await wait(120);
        const n1 = await run(`document.getElementById('pnum').textContent`);
        await key('Left'); await wait(120);
        const n2 = await run(`document.getElementById('pnum').textContent`);
        if (n0 === n1) iss.push(`seta direita não avançou (${n0})`);
        if (n0 !== n2) iss.push(`seta esquerda não voltou (${n2})`);
        for (const t of ['pen', 'hl', 'laser', 'eraser']) {
          await a.click(`#pbar [data-p="${t}"]`); await wait(80);
          const on = await run(`document.querySelector('#pbar [data-p="${t}"]').classList.contains('on')`);
          if (!on) iss.push(`ferramenta ${t} não ficou ativa na apresentação`);
          await a.click(`#pbar [data-p="pointer"]`); await wait(80);
        }
        await key('Escape'); await wait(400);
        if (!(await run(`document.getElementById('present').hidden`))) iss.push('Esc não saiu da apresentação');
        await B(`B.deleteFrame(); true`);
        rec('Apresentação', 'Navegar e ferramentas', iss);
      }
      {
        const iss = [];
        await key('F5'); await wait(500);
        if (await run(`document.getElementById('present').hidden`)) iss.push('F5 não abriu');
        await key('Escape'); await wait(400);
        if (!(await run(`document.getElementById('present').hidden`))) iss.push('Esc não fechou');
        rec('Apresentação', 'F5 abre / Esc fecha', iss);
      }

      // ============ lixo final ============
      {
        const iss = [];
        if (await layers()) iss.push('camadas sobraram no final');
        rec('Geral', 'Nenhuma camada residual ao final', iss);
      }
      await a.finish();
    } catch (e) { console.error('FALHOU', e); process.exit(1); }
  });
};
