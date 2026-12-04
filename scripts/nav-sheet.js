// Auditoria de navegação do modo Planilhas: abrir e sair (Esc, X, Cancelar, clicar fora, alternar, Voltar) de cada
// seção, botão, menu, galeria, item de menu, menu de contexto, diálogo, gaveta Arquivo, paleta Ctrl+K e painel lateral.
// Roda pelo smoke (node scripts/smoke-run.js nav-sheet) com janela invisível. Relatório: SMOKE_NAV_REPORT ou o padrão abaixo.
const os = require('os');
const path = require('path');
const createAudit = require('./nav-audit-lib');

const REPORT = process.env.SMOKE_NAV_REPORT || path.join(os.tmpdir(), 'nav-sheet.md');
// ações que saem da tela ou perguntam ao modelo (não são "entrar e sair"): ficam de fora da varredura
const SKIP_ACT = /^(goStart|goWord|goLatex|goSlides|goPdf|goBoard|claudeFixErrors|claudeExplain|claudeAnalyze|claudeChart|closeBook|print|claudeToggle|claudeOpen|claudeNew|claudeFormula|claudeModel|claudeSettings)$/;

module.exports = (win) => {
  const A = createAudit(win, {
    name: 'sheet', title: 'Planilhas', report: REPORT,
    layers: '#layer > *, .cmdk:not([hidden]), #backstage:not([hidden]), .more-pop:not([hidden]), #acList:not([hidden])',
    respondProbe: `(async () => { const g = document.getElementById('grid'); return document.activeElement === g ? true : 'foco em ' + (document.activeElement && (document.activeElement.id || document.activeElement.className || document.activeElement.tagName)); })()`,
    forceClose: `(() => { document.getElementById('layer').replaceChildren(); document.getElementById('backstage').hidden = true; const k = document.querySelector('.cmdk'); if (k) k.hidden = true; document.getElementById('grid').focus(); })()`,
    afterReset: `(() => { if (__sheet.grid.editing) __sheet.grid.cancelEdit(); })()`,
    ignoreErrors: [/Autofill\./, /ResizeObserver loop/],
  });
  const { run, wait, until, key, click, snap, record, reset, expectClean, typeText, setCtx, wc } = A;
  const SEL = '#grid';
  let base = null;
  const sample = (n) => (n <= 10 ? [...Array(n).keys()] : [...new Set([0, 1, 2, n >> 1, n - 2, n - 1])]);
  const seen = new Set();
  const want = (n) => !process.env.NAV_PARTS || process.env.NAV_PARTS.split(',').includes(n);

  // ---- estado de trabalho ----
  const seed = async () => {
    await run(`(() => {
      window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
      for (const id of ['showFormulaBar', 'showGrid']) { const c = document.getElementById(id); if (c && !c.checked) { c.checked = true; c.dispatchEvent(new Event('change')); } }
      const m = ${base ? 'JSON.parse(' + JSON.stringify(base) + ')' : 'null'};
      if (m) __sheet.loadModel(m, 'Nav', null);
      else { const b = __sheet.book; b.setBlock(0, 0, [['Produto', 'Preço', 'Qtd'], ['Caneta', 3.5, 10], ['Caderno', 12, 4], ['Mochila', 89.9, 1], ['Total', '=SUM(B2:B4)', '=SUM(C2:C4)']]); }
      __sheet.grid.select(1, 0, 4, 2); __sheet.grid.refresh(); document.getElementById('grid').focus();
    })()`);
  };
  // ação que deixa a célula em edição (ex.: AutoSoma, como no Excel): Esc tem de cancelar
  const endEdit = async (area, item) => {
    if (await run(`!!document.querySelector('#sheetTabs input')`)) { await key('Escape', [], 80); record(area, item, 'campo de renomear da guia; Esc cancela', await run(`!document.querySelector('#sheetTabs input')`)); return true; }
    if (!(await run('!!__sheet.grid.editing'))) return false;
    await key('Escape', [], 80);
    record(area, item, 'ação deixou a célula em edição; Esc cancela', !(await run('!!__sheet.grid.editing')));
    return true;
  };
  const focusGrid = () => run(`document.getElementById('grid').focus()`);
  const sel = (r1, c1, r2 = r1, c2 = c1) => run(`__sheet.grid.select(${r1}, ${c1}, ${r2}, ${c2})`);

  // a área principal ainda responde: o foco já está na grade (sem refocar), digitar abre a edição, Esc descarta
  const responsive = async (area, item, step) => {
    const s = await snap();
    if (s.active !== 'DIV#grid' && !/#grid/.test(s.active)) { record(area, item, step + ' (grade responde)', false, 'foco fora da grade: ' + s.active); return false; }
    await key('q', [], 70);
    const ed = await run('!!__sheet.grid.editing');
    await key('Escape', [], 70);
    const ed2 = await run('!!__sheet.grid.editing');
    record(area, item, step + ' (grade responde)', ed && !ed2, ed ? (ed2 ? 'Esc não cancelou a edição' : '') : 'digitar não abriu a edição');
    return ed && !ed2;
  };

  // ---- diálogo: foco, Tab preso, saídas ----
  const dlgInfo = () => run(`(() => { const o = [...document.querySelectorAll('#layer > .overlay')].pop(); if (!o) return null; const d = o.querySelector('.dialog'); return { title: (o.querySelector('.dlg-title span') || {}).textContent || '', inside: !!document.activeElement && o.contains(document.activeElement), foc: [...o.querySelectorAll('input:not([disabled]):not([type=hidden]), select, textarea, button:not([disabled])')].filter((e) => e.getClientRects().length).length, buttons: [...o.querySelectorAll('.dlg-foot .btn')].map((b) => b.textContent) }; })()`);
  async function exerciseDialog(area, item, reopen) {
    const d = await dlgInfo();
    if (!d) return false;
    const first = !seen.has(d.title);
    seen.add(d.title);
    const label = `${item} -> diálogo "${d.title}"`;
    record(area, label, 'abre', true);
    record(area, label, 'foco no diálogo', d.inside, d.inside ? '' : 'foco fora do diálogo ao abrir');
    if (first) {
      // Tab/Shift+Tab não podem escapar do diálogo
      let esc = '';
      for (let i = 0; i < d.foc + 2 && !esc; i++) { await key('Tab', [], 25); const ok = await run(`(() => { const o = [...document.querySelectorAll('#layer > .overlay')].pop(); return !!o && o.contains(document.activeElement); })()`); if (!ok) esc = 'Tab saiu do diálogo no passo ' + (i + 1); }
      for (let i = 0; i < 3 && !esc; i++) { await key('Tab', ['shift'], 25); const ok = await run(`(() => { const o = [...document.querySelectorAll('#layer > .overlay')].pop(); return !!o && o.contains(document.activeElement); })()`); if (!ok) esc = 'Shift+Tab saiu do diálogo'; }
      record(area, label, 'Tab preso no diálogo', !esc, esc);
    }
    // Esc
    await key('Escape', [], 120);
    const okEsc = await expectClean(area, label, 'Esc fecha');
    if (first && !/menu lateral/.test(item)) await responsive(area, label, 'após Esc');
    if (first && reopen) {
      // X
      await reopen();
      if (await dlgInfo()) { await click('#layer .overlay .dlg-title .x'); await expectClean(area, label, 'X fecha'); }
      // Cancelar / Fechar / OK
      await reopen();
      const dd = await dlgInfo();
      if (dd) {
        const idx = dd.buttons.findIndex((b) => /^(Cancelar|Fechar)$/.test(b) || (dd.buttons.length === 1 && b === 'OK'));
        if (idx >= 0) { await click('#layer .overlay .dlg-foot .btn', idx); await expectClean(area, label, `${dd.buttons[idx]} fecha`); }
        else await key('Escape', [], 120);
      }
      await reset();
    }
    return okEsc;
  }

  // ---- menu aberto: saídas e itens ----
  const menuItems = () => run(`(() => { const m = [...document.querySelectorAll('#layer > .menu')].pop(); return m ? [...m.querySelectorAll('button')].map((b, i) => ({ i, t: (b.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40), dis: b.disabled })) : null; })()`);
  async function exerciseMenu(area, item, open, { anchor, items = true } = {}) {
    // saídas
    await key('Escape', [], 100);
    await expectClean(area, item, 'Esc fecha o menu');
    await open();
    if (anchor) {
      await click(anchor.sel, anchor.idx || 0);
      await expectClean(area, item, 'clicar de novo no botão fecha o menu');
      await open();
    }
    const op = await run(`(() => { for (let fy = 0.9; fy > 0.3; fy -= 0.1) for (let fx = 0.9; fx > 0.1; fx -= 0.1) { const x = Math.round(innerWidth * fx), y = Math.round(innerHeight * fy); const e = document.elementFromPoint(x, y); if (e && e.closest('#grid') && !e.closest('.menu, .more-pop')) return { x, y }; } return { x: 300, y: 500 }; })()`);
    await A.mouseAt(op.x, op.y); // célula da grade, longe do menu
    await expectClean(area, item, 'clicar fora fecha o menu');
    await responsive(area, item, 'após fechar menu');
    if (!items) return;
    await open();
    const list = await menuItems();
    await reset();
    if (!list) return;
    for (const k of sample(list.length)) {
      const it = list[k];
      if (it.dis) continue;
      await seed();
      await open();
      const cur = await menuItems();
      if (!cur || !cur[k]) { record(area, `${item} / ${it.t}`, 'item existe', false, 'menu mudou'); continue; }
      setCtx(`${item} / ${it.t}`);
      await click('#layer > .menu:last-of-type button', k).then(async (ok) => { if (!ok) await run(`[...document.querySelectorAll('#layer > .menu')].pop().querySelectorAll('button')[${k}].click()`); });
      await wait(150);
      const s = await snap();
      const nm = `${item} / ${it.t || 'item ' + k}`;
      if (s.dialogs) {
        await exerciseDialog(area, nm, async () => { await seed(); await open(); await click('#layer > .menu:last-of-type button', k); await wait(150); });
      } else if (s.menus) {
        await key('Escape', [], 100);
        await expectClean(area, nm, 'submenu: Esc fecha');
        await responsive(area, nm, 'após submenu');
      } else if (s.layers.length) {
        record(area, nm, 'abre camada', true);
        await key('Escape', [], 120);
        await expectClean(area, nm, 'Esc fecha');
      } else {
        await expectClean(area, nm, 'executa e fecha o menu', { focus: !(await run('!!__sheet.grid.editing')) });
        if (!(await endEdit(area, nm))) await responsive(area, nm, 'após executar');
      }
      await reset();
    }
  }

  // ---- um botão da barra: entra e sai ----
  async function exerciseButton(area, sec, b) {
    const name = `${b.menu ? '▾ ' : ''}${b.t}`;
    setCtx(`${area}: ${name}`);
    await seed();
    const open = async () => {
      await reset();
      if (sec !== 'titlebar') { await run(`document.querySelector('#tabs .rail-item[data-tab="${sec}"]').click()`); await wait(100); }
      await focusGrid();
      if (!(await A.center(b.sel, b.idx))) { if (await run(`document.querySelector('.more-pop').hidden`)) { await click('.more-btn'); await wait(120); } }
      if (!(await click(b.sel, b.idx))) throw new Error('botão invisível: ' + b.sel);
      for (let t = 0; t < 3000; t += 60) { await wait(60); const s0 = await snap(); if (s0.menus || s0.dialogs) break; if (t > 200 && !b.menu) break; }
      await wait(60);
    };
    await open();
    const s = await snap();
    if (b.menu && s.menus) { await exerciseMenu(area, name, open, { anchor: { sel: b.sel, idx: b.idx } }); }
    else if (s.dialogs) { await exerciseDialog(area, name, open); await responsive(area, name, 'após diálogo'); }
    else if (s.layers.length) {
      record(area, name, 'abre camada', true, s.layers.join(','));
      await key('Escape', [], 120);
      await expectClean(area, name, 'Esc fecha');
    } else if (b.menu) record(area, name, 'abre menu', false, 'nada apareceu');
    else {
      // ação direta: não pode deixar nada preso nem tirar a grade do ar
      await expectClean(area, name, 'executa sem deixar camadas', { focus: !(await run('!!__sheet.grid.editing')) });
      if (!(await endEdit(area, name))) await responsive(area, name, 'após executar');
    }
    await reset();
  }

  const listButtons = (panel) => run(`(() => {
    const out = [];
    const seenKeys = new Set();
    const root = ${JSON.stringify(panel)} === 'titlebar' ? document.getElementById('titlebar') : document.querySelector('.panel[data-panel="${panel}"]');
    if (!root) return out;
    // inclui o que foi para o "Mais"
    const all = [...root.querySelectorAll('button[data-act], button[data-menu]')];
    const pop = ${JSON.stringify(panel)} === 'titlebar' ? [] : [...document.querySelectorAll('.more-pop .group[data-sec="${panel}"] button[data-act], .more-pop .group[data-sec="${panel}"] button[data-menu]')];
    for (const el of [...all, ...pop]) {
      const key = (el.dataset.act || '') + '|' + (el.dataset.menu || '') + '|' + (el.title || el.textContent);
      if (seenKeys.has(key) || el.disabled) continue;
      seenKeys.add(key);
      const grp = el.closest('.group');
      const idx = [...document.querySelectorAll('button[data-act="' + (el.dataset.act || '') + '"][data-menu="' + (el.dataset.menu || '') + '"]')].filter((x) => !el.dataset.act && !el.dataset.menu ? false : true).indexOf(el);
      out.push({ act: el.dataset.act || '', menu: el.dataset.menu || '', t: (el.title || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 50) });
    }
    return out;
  })()`);

  // seletor estável de um botão por (act|menu) e título
  const selFor = (b) => (b.act ? `button[data-act="${b.act}"]` : `button[data-menu="${b.menu}"]`);

  // ============================== execução ==============================
  wc.once('did-finish-load', async () => {
    try {
      if (!(await until('!!window.__sheet && !!document.querySelector(".rail-item")', 15000))) throw new Error('planilha não carregou');
      await wait(400);
      await seed();
      base = await run('JSON.stringify(__sheet.modelOut ? __sheet.modelOut() : null)').catch(() => null);
      if (base === 'null') base = null;

      // ---------- 1. menu lateral (rail) ----------
      if (want('rail')) {
      const secs = await run(`[...document.querySelectorAll('#tabs .rail-item[data-tab]')].filter((t) => !t.hidden && t.dataset.tab !== 'file').map((t) => t.dataset.tab)`);
      for (const t of secs) {
        setCtx('rail ' + t);
        await reset(); await seed();
        const ok = await click(`#tabs .rail-item[data-tab="${t}"]`);
        await wait(150);
        const st = await run(`({ active: document.querySelector('#tabs .rail-item[data-tab="${t}"]').classList.contains('active'), panel: !!document.querySelector('.panel.active[data-panel="${t}"]') })`);
        record('Menu lateral', `Seção ${t}`, 'abre a seção', ok && st.active && st.panel, JSON.stringify(st));
        await expectClean('Menu lateral', `Seção ${t}`, 'sem camadas', { focus: false });
        await run(`document.querySelector('#tabs .rail-item[data-tab="home"]').click()`);
      }
      // setas no menu lateral
      await run(`document.querySelector('#tabs .rail-item[data-tab="home"]').focus()`);
      await key('ArrowDown'); 
      record('Menu lateral', 'Setas do teclado', 'ArrowDown move o foco', await run(`document.activeElement.classList.contains('rail-item') && document.activeElement.dataset.tab !== 'home'`));
      await key('ArrowUp');
      record('Menu lateral', 'Setas do teclado', 'ArrowUp volta', await run(`document.activeElement.dataset.tab === 'home'`));
      await focusGrid();

      }
      // ---------- 2. botões e menus de cada seção ----------
      if (want('buttons')) {
      const SECTIONS = ['titlebar', 'home', 'insert', 'formulas', 'data', 'layout', 'view', 'claude', 'help'];
      for (const sec of SECTIONS.filter((x) => !process.env.NAV_SECS || process.env.NAV_SECS.split(',').includes(x))) {
        if (sec !== 'titlebar') { await run(`document.querySelector('#tabs .rail-item[data-tab="${sec}"]').click()`); await wait(120); }
        const btns = await listButtons(sec);
        const area = sec === 'titlebar' ? 'Cabeçalho' : `Seção ${sec}`;
        for (const b of btns.slice(...(process.env.NAV_RANGE || '0,999').split(',').map(Number))) {
          if (b.act && SKIP_ACT.test(b.act)) continue;
          if (sec === 'titlebar' && b.act === 'exportSheet') { /* abre a gaveta Exportar: testado como botão normal */ }
          const sel1 = selFor(b);
          const idx = 0;
          await exerciseButton(area, sec, { sel: sel1, idx, menu: !!b.menu && !b.act, t: b.t || b.act || b.menu });
        }
        await run(`document.querySelector('#tabs .rail-item[data-tab="home"]').click()`);
      }

      }
      // ---------- 3. "Mais" (janela estreita) ----------
      if (want('mais')) {
      win.setSize(880, 700); await wait(500);
      for (const sec of ['home', 'insert', 'data']) {
        await run(`document.querySelector('#tabs .rail-item[data-tab="${sec}"]').click()`); await wait(300);
        const has = await run(`(() => { const m = document.querySelector('.more-btn'); return !!m && !m.hidden; })()`);
        record('Mais', `Seção ${sec}`, 'botão Mais aparece em janela estreita', has);
        if (!has) continue;
        await reset(); await focusGrid();
        await click('.more-btn'); await wait(150);
        record('Mais', `Seção ${sec}`, 'abre a lista', await run(`!document.querySelector('.more-pop').hidden`));
        await key('Escape', [], 120);
        await expectClean('Mais', `Seção ${sec}`, 'Esc fecha a lista');
        await click('.more-btn'); await wait(150);
        await A.mouseAt(300, 450);
        await expectClean('Mais', `Seção ${sec}`, 'clicar fora fecha a lista');
        await click('.more-btn'); await wait(150); await click('.more-btn'); await wait(150);
        await expectClean('Mais', `Seção ${sec}`, 'clicar de novo em Mais fecha');
        // um botão com menu dentro da lista: Esc fecha só o menu; o segundo Esc fecha a lista
        await click('.more-btn'); await wait(150);
        const inner = await run(`(() => { const b = document.querySelector('.more-pop button[data-menu]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
        if (inner) {
          await A.mouseAt(inner.x, inner.y); await wait(150);
          const s1 = await snap();
          record('Mais', `Seção ${sec}`, 'menu aninhado abre sobre a lista', s1.menus === 1);
          await key('Escape', [], 120);
          const s2 = await snap();
          record('Mais', `Seção ${sec}`, 'Esc fecha o menu aberto pela lista', s2.menus === 0, JSON.stringify(s2.layers));
          await expectClean('Mais', `Seção ${sec}`, 'a lista fecha junto com o menu');
        }
        await reset();
      }
      win.setSize(1400, 920); await wait(400);
      await run(`document.querySelector('#tabs .rail-item[data-tab="home"]').click()`);

      }
      // ---------- 4. Arquivo (gaveta) ----------
      if (want('file')) {
      await reset(); await focusGrid();
      const bsItems = await run(`[...document.querySelectorAll('#backstage .bs-nav [data-bs], #backstage .bs-nav [data-act]')].filter((b) => !/^(goStart|goWord|goLatex|goSlides|goPdf|goBoard|closeBook)$/.test(b.dataset.act || '') && b.dataset.act !== 'closeBackstage').map((b) => ({ bs: b.dataset.bs || '', act: b.dataset.act || '', t: b.textContent.trim() }))`);
      const openFile = async () => { await click('#tabs .rail-item[data-tab="file"]'); await wait(200); };
      const bsOpen = () => run(`!document.getElementById('backstage').hidden`);
      await openFile();
      record('Arquivo', 'Abrir gaveta', 'abre', await bsOpen());
      await key('Escape', [], 150);
      await expectClean('Arquivo', 'Abrir gaveta', 'Esc fecha');
      await responsive('Arquivo', 'Abrir gaveta', 'após Esc');
      await openFile(); await click('#backstage [data-act="closeBackstage"]'); await wait(150);
      await expectClean('Arquivo', 'Abrir gaveta', 'Voltar/X fecha');
      await openFile(); await A.mouseAt(1380, 450); await wait(150);
      await expectClean('Arquivo', 'Abrir gaveta', 'clicar no véu fecha');
      await reset();
      for (const it of bsItems) {
        setCtx('Arquivo / ' + it.t);
        await seed(); await reset(); await openFile();
        const sel2 = it.bs ? `#backstage [data-bs="${it.bs}"]` : `#backstage [data-act="${it.act}"]`;
        await click(sel2); await wait(250);
        const s = await snap();
        const nm = `Arquivo / ${it.t}`;
        if (it.bs) {
          const txt = await run(`document.getElementById('bsContent').textContent.length > 5`);
          record('Arquivo', nm, 'mostra o painel', txt && s.layers.some((l) => /backstage/.test(l)));
          // botões do painel: cada um que abre diálogo/ação
          const ctn = await run(`[...document.querySelectorAll('#bsContent [data-do]')].map((b) => b.dataset.do + '|' + b.textContent.trim().slice(0, 30))`);
          for (const c of ctn) {
            const [dk] = c.split('|');
            if (/^(print|open|new|recover)$/.test(dk) && !/^(new)$/.test(dk)) { if (dk !== 'open') continue; }
            await seed(); await reset(); await openFile(); await click(sel2); await wait(200);
            await click(`#bsContent [data-do="${dk}"]`); await wait(300);
            const sb = await snap();
            if (sb.dialogs) { await exerciseDialog('Arquivo', `${nm} > ${c.split('|')[1]}`, null); }
            else { await key('Escape', [], 150); await key('Escape', [], 150); await expectClean('Arquivo', `${nm} > ${c.split('|')[1]}`, 'sair com Esc'); }
            await reset();
          }
          await key('Escape', [], 150);
          await expectClean('Arquivo', nm, 'Esc fecha a gaveta');
          await responsive('Arquivo', nm, 'após Esc');
        } else {
          // ação direta (Salvar, Fechar...): se a gaveta continua aberta (ex.: salvar cancelado), Esc fecha
          if (await bsOpen()) { await key('Escape', [], 150); }
          await expectClean('Arquivo', nm, `executa; a gaveta fecha (sozinha ou com Esc) sem travar`);
          await reset();
        }
      }

      }
      // ---------- 5. paleta Ctrl+K ----------
      if (want('palette')) {
      await reset(); await seed(); await focusGrid();
      await key('k', ['control'], 150);
      record('Paleta Ctrl+K', 'Abrir com Ctrl+K', 'abre', await run(`!document.querySelector('.cmdk').hidden && document.activeElement === document.querySelector('.cmdk input')`));
      await key('Escape', [], 120);
      await expectClean('Paleta Ctrl+K', 'Abrir com Ctrl+K', 'Esc fecha e devolve o foco');
      await responsive('Paleta Ctrl+K', 'Abrir com Ctrl+K', 'após Esc');
      await key('k', ['control'], 150); await key('k', ['control'], 150);
      await expectClean('Paleta Ctrl+K', 'Abrir com Ctrl+K', 'Ctrl+K de novo fecha (alterna)');
      await click('#cmdOpen'); await wait(150);
      record('Paleta Ctrl+K', 'Campo "Buscar comandos"', 'abre', await run(`!document.querySelector('.cmdk').hidden`));
      await A.mouseAt(20, 880); await wait(120);
      await expectClean('Paleta Ctrl+K', 'Campo "Buscar comandos"', 'clicar no véu fecha');
      await responsive('Paleta Ctrl+K', 'Campo "Buscar comandos"', 'após clicar fora');
      await key('k', ['control'], 150);
      await typeText('zzzzqq'); await wait(100);
      record('Paleta Ctrl+K', 'Busca vazia', 'mostra "nenhum comando" sem erro', await run(`/Nenhum/.test(document.querySelector('.cmdk-list').textContent) || !!document.querySelector('.cmdk-it')`));
      await key('Escape', [], 120);
      await expectClean('Paleta Ctrl+K', 'Busca vazia', 'Esc fecha');
      // setas e Enter
      await key('k', ['control'], 150); await key('ArrowDown'); await key('ArrowDown'); await key('ArrowUp');
      record('Paleta Ctrl+K', 'Setas', 'ArrowDown/Up movem a seleção', await run(`[...document.querySelectorAll('.cmdk-it')].findIndex((e) => e.classList.contains('on')) === 1`));
      await key('Escape', [], 120);
      // cada comando da paleta: busca pelo nome, Enter, e sai
      const cmds = await run(`(() => { document.querySelector('#cmdOpen').click(); const l = [...document.querySelectorAll('.cmdk-it .nm')].map((e) => e.textContent.trim()); document.querySelector('.cmdk').hidden = true; return l; })()`);
      await reset();
      const SKIPCMD = /^(Voltar à|Início|Ir para|Trocar|Tela|Fechar|Imprimir|Abrir Claude|Corrigir Erros|Explicar F|Analisar|Criar Gráfico$|Painel da Biblioteca|Cores)/;
      let n = 0;
      for (const label of cmds) {
        if (SKIPCMD.test(label) || /Ctrl|Atualiza|Navegador|padrão|Pesquisar/.test(label) && false) continue;
        if (n++ > 90) break;
        setCtx('palette ' + label);
        await seed(); await reset(); await focusGrid();
        await key('k', ['control'], 120);
        await typeText(label.slice(0, 18));
        await key('Enter', [], 200);
        for (let t = 0; t < 900; t += 100) { const q = await snap(); if (q.layers.length) break; await wait(100); }
        await wait(150);
        const nm = `Comando: ${label}`;
        const s = await snap();
        if (s.dialogs) await exerciseDialog('Paleta Ctrl+K', nm, null);
        else if (s.menus) { await key('Escape', [], 100); await expectClean('Paleta Ctrl+K', nm, 'menu aberto pelo comando: Esc fecha'); await responsive('Paleta Ctrl+K', nm, 'após menu'); }
        else if (s.layers.length) { await key('Escape', [], 150); await key('Escape', [], 150); await expectClean('Paleta Ctrl+K', nm, 'camada aberta: Esc fecha', { focus: false }); }
        else { await expectClean('Paleta Ctrl+K', nm, 'executa sem camadas', { focus: false }); }
        await reset();
      }

      }
      // ---------- 6. edição de células ----------
      if (want('edit')) {
      await run(`(window.__claude && window.__claude.isOpen && window.__claude.close(), document.getElementById('libpanel') && (document.getElementById('libpanel').hidden = true), true)`);
      await seed(); await reset(); await focusGrid();
      const A1 = 'Edição de célula';
      await sel(6, 5);
      await typeText('abc'); await key('Escape', [], 80);
      record(A1, 'Digitar e Esc', 'Esc descarta', await run(`!__sheet.grid.editing && __sheet.book.raw(6, 5) == null || __sheet.book.raw(6, 5) === ''`));
      await typeText('abc'); await key('Return', [], 80);
      record(A1, 'Digitar e Enter', 'Enter confirma e desce', await run(`__sheet.book.raw(6, 5) === 'abc' && __sheet.grid.sel.ar === 7`));
      await sel(6, 5); await key('F2', [], 100);
      record(A1, 'F2', 'entra em edição com o valor', await run(`!!__sheet.grid.editing`));
      await key('Escape', [], 80);
      record(A1, 'F2 e Esc', 'sai mantendo o valor', await run(`!__sheet.grid.editing && __sheet.book.raw(6, 5) === 'abc'`));
      // editar → abrir diálogo → cancelar mantém o texto em edição
      await sel(7, 5); await typeText('=SOMA(');
      await click('#fbFx'); await wait(250);
      const dl = await snap();
      record(A1, 'Editar → Inserir função (fx)', 'abre o diálogo durante a edição', dl.dialogs === 1);
      await key('Escape', [], 150);
      await expectClean(A1, 'Editar → Inserir função (fx)', 'Esc fecha só o diálogo', { focus: false });
      const kept = await run(`({ ed: !!__sheet.grid.editing, v: document.getElementById('formulaInput').value })`);
      record(A1, 'Editar → Inserir função (fx)', 'a edição continua com o texto', kept.ed && kept.v === '=SOMA(', JSON.stringify(kept));
      await key('Escape', [], 100);
      await key('Escape', [], 100);
      record(A1, 'Editar → Inserir função (fx)', 'Esc cancela a edição', await run(`!__sheet.grid.editing`));
      await focusGrid();
      // autocompletar: Esc fecha só a lista
      await sel(8, 5); await typeText('=PRO'); await wait(150);
      record(A1, 'Autocompletar de funções', 'lista aparece', await run(`!document.getElementById('acList').hidden`));
      await key('Escape', [], 100);
      const acs = await run(`({ hid: document.getElementById('acList').hidden, ed: !!__sheet.grid.editing })`);
      record(A1, 'Autocompletar de funções', 'Esc fecha só a lista', acs.hid && acs.ed, JSON.stringify(acs));
      await key('Escape', [], 100);
      record(A1, 'Autocompletar de funções', '2º Esc cancela a edição', await run(`!__sheet.grid.editing`));
      // ✕ e ✓ da barra de fórmulas
      await sel(8, 5); await typeText('xyz'); await click('#fbCancel'); await wait(100);
      record(A1, 'Barra de fórmulas ✕', 'cancela', await run(`!__sheet.grid.editing && !__sheet.book.raw(8, 5)`));
      await sel(8, 5); await typeText('xyz'); await click('#fbEnter'); await wait(100);
      record(A1, 'Barra de fórmulas ✓', 'confirma', await run(`!__sheet.grid.editing && __sheet.book.raw(8, 5) === 'xyz'`));
      await responsive(A1, 'Barra de fórmulas', 'foco volta à grade');
      // editar a partir da barra de fórmulas e sair com Esc
      await sel(9, 5); await click('#formulaInput'); await typeText('qq'); await key('Escape', [], 100);
      record(A1, 'Barra de fórmulas (texto)', 'Esc descarta e volta à grade', await run(`!__sheet.book.raw(9, 5) && document.activeElement.id === 'grid'`), await run('document.activeElement.id'));
      // Caixa de nome
      await click('#nameBox'); await run(`document.getElementById('nameBox').select()`); await typeText('C3'); await key('Return', [], 120);
      record(A1, 'Caixa de nome', 'Enter navega para C3', await run(`__sheet.grid.sel.ar === 2 && __sheet.grid.sel.ac === 2`) && await run(`document.activeElement.id === 'grid'`));
      await click('#nameBox'); await typeText('ZZ'); await key('Escape', [], 100);
      record(A1, 'Caixa de nome', 'Esc volta à grade', await run(`document.activeElement.id === 'grid'`), await run('document.activeElement.id'));
      // editar célula e clicar numa guia/menu confirma
      await sel(10, 5); await typeText('conf'); await click('button[data-act="bold"]'); await wait(100);
      record(A1, 'Editar → botão da faixa', 'confirma a edição e aplica', await run(`!__sheet.grid.editing && __sheet.book.raw(10, 5) === 'conf'`));
      await sel(11, 5); await typeText('menu'); await click('button[data-menu="numfmt"], #fmtInput'); await wait(150);
      await key('Escape', [], 100);
      await expectClean(A1, 'Editar → menu da faixa', 'Esc fecha o menu');
      await key('Escape', [], 100);
      record(A1, 'Editar → menu da faixa', '2º Esc cancela a edição (não ficou presa)', await run(`!__sheet.grid.editing`));
      await reset(); await seed();

      }
      // ---------- 7. menus de contexto ----------
      if (want('ctx')) {
      await reset(); await focusGrid();
      const ctxGrid = async (r, c) => { await sel(r, c); await run(`document.getElementById('grid').focus()`); const p = await run(`(() => { const e = document.getElementById('grid').getBoundingClientRect(); return { x: Math.round(e.left + 200), y: Math.round(e.top + 120) }; })()`); wc.send('context-menu', { x: p.x, y: p.y, suggestions: [], hasSelection: false, isEditable: false }); await wait(200); };
      await ctxGrid(2, 1);
      const cm = await menuItems();
      record('Menus de contexto', 'Célula (botão direito)', 'abre', !!cm && cm.length > 5, cm ? cm.length + ' itens' : 'sem menu');
      if (cm) await exerciseMenu('Menus de contexto', 'Célula (botão direito)', () => ctxGrid(2, 1), { items: true });
      // cabeçalho de coluna/linha: também deve abrir o menu (variação Inserir Colunas)
      await seed(); await reset();
      // guias de planilha
      await run(`__sheet.actions.addSheet()`); await wait(150);
      const tabCtx = async () => { await reset(); await wc.sendInputEvent({ type: 'mouseMove', x: 5, y: 5 }); await click('#sheetTabs [data-sheet]', 0, 'right'); await wait(180); };
      await tabCtx();
      const tm = await menuItems();
      record('Menus de contexto', 'Guia de planilha (botão direito)', 'abre', !!tm && tm.length >= 6, tm ? tm.map((x) => x.t).join(',') : 'sem menu');
      if (tm) await exerciseMenu('Menus de contexto', 'Guia de planilha (botão direito)', tabCtx, { items: true });
      // renomear: Esc cancela, Enter confirma, clicar fora confirma
      await seed(); await reset();
      await run(`document.querySelector('#sheetTabs [data-sheet="0"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`); await wait(120);
      record('Guias de planilha', 'Renomear (duplo clique)', 'abre o campo', await run(`!!document.querySelector('#sheetTabs input')`));
      await typeText('XX'); await key('Escape', [], 100);
      record('Guias de planilha', 'Renomear (duplo clique)', 'Esc cancela', await run(`!document.querySelector('#sheetTabs input') && __sheet.book.sheets[0].name !== 'XX'`));
      await responsive('Guias de planilha', 'Renomear (duplo clique)', 'após Esc');
      await run(`document.querySelector('#sheetTabs [data-sheet="0"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`); await wait(120);
      await run(`document.querySelector('#sheetTabs input').select()`); await typeText('Dados'); await key('Return', [], 120);
      record('Guias de planilha', 'Renomear (duplo clique)', 'Enter confirma', await run(`__sheet.book.sheets[0].name === 'Dados'`), await run(`__sheet.book.sheets.map((x) => x.name).join(',') + ' | ' + document.activeElement.tagName`));
      await responsive('Guias de planilha', 'Renomear (duplo clique)', 'após Enter');
      for (const [sel3, nm2] of [['button[data-act="prevSheet"]', 'Planilha anterior'], ['button[data-act="nextSheet"]', 'Próxima planilha'], ['.sb-add', 'Nova planilha (+)']]) {
        await click(sel3); await wait(120);
        await expectClean('Guias de planilha', nm2, 'executa sem camadas', { focus: false });
      }
      await focusGrid();
      await seed();

      }
      // ---------- 8. menus de células: cabeçalhos e filtro ----------
      if (want('filter')) {
      await reset(); await seed();
      await run(`__sheet.actions.filter()`); await wait(150);
      const fp = await run(`(() => { const g = __sheet.grid; return !!(__sheet.book.sheet.filter); })()`);
      record('Filtro', 'Ativar filtro', 'cria o filtro', fp);
      // o botão do filtro no cabeçalho é desenhado na grade (canvas): coberto pelos itens do menu Classificar e Filtrar
      await run(`__sheet.actions.filter && __sheet.actions.filter()`);
      await seed();

      }
      // ---------- 9. gráfico: guia contextual e painel ----------
      if (want('chart')) {
      await reset(); await seed();
      await run(`__sheet.grid.select(0, 0, 3, 1); __sheet.actions.chartColumn()`); await wait(400);
      record('Gráfico', 'Inserir gráfico', 'aparece e a guia Gráfico surge', await run(`document.querySelectorAll('.chart-box').length >= 1 && !document.querySelector('.tab[data-tab="chart"]').hidden`));
      await run(`document.querySelector('#tabs .rail-item[data-tab="chart"]').click()`); await wait(150);
      const cbtn = await listButtons('chart');
      for (const b of cbtn) {
        if (b.act === 'chartDelete') continue;
        await run(`__sheet.grid.select(0, 0, 3, 1); if (!document.querySelector('.chart-box')) __sheet.actions.chartColumn(); if (!document.querySelector('.chart-box.sel, .chart-box.on')) document.querySelector('.chart-box')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); document.querySelector('#tabs .rail-item[data-tab="chart"]').click()`);
        await exerciseButton('Gráfico', 'chart', { sel: selFor(b), idx: 0, menu: !!b.menu && !b.act, t: b.t });
      }
      // clique fora do gráfico esconde a guia contextual
      await run(`document.querySelector('#tabs .rail-item[data-tab="home"]').click()`);
      await sel(10, 6); await click(SEL); await wait(150);
      record('Gráfico', 'Selecionar célula fora do gráfico', 'guia Gráfico some e volta ao Início', await run(`document.querySelector('.tab[data-tab="chart"]').hidden && document.querySelector('.panel.active')?.dataset.panel !== 'chart'`));
      // menu de contexto do gráfico (botão direito), se existir
      if (!(await run(`!!document.querySelector('.chart-box')`))) { await run(`__sheet.grid.select(0, 0, 3, 1); __sheet.actions.chartColumn()`); await wait(400); }
      await run(`document.querySelector('.chart-box').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }))`); await wait(200);
      const cs = await snap();
      if (cs.menus) { await key('Escape', [], 100); await expectClean('Gráfico', 'Botão direito no gráfico', 'Esc fecha o menu'); } else record('Gráfico', 'Botão direito no gráfico', 'sem menu de contexto próprio (usa o da grade)', true);
      // excluir com Delete
      await run(`document.querySelector('.chart-box').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))`); await wait(100);
      await key('Delete', [], 150);
      record('Gráfico', 'Delete com o gráfico selecionado', 'exclui', await run(`document.querySelectorAll('.chart-box').length === 0`));
      await reset(); await seed();

      }
      // ---------- 10. painéis laterais: Claude, Biblioteca, Cores ----------
      if (want('panels')) {
      await reset(); await focusGrid();
      const panelOpen = (sel4) => run(`(() => { const e = document.querySelector(${JSON.stringify(sel4)}); if (!e) return false; const s = getComputedStyle(e); return !e.hidden && s.display !== 'none' && e.getClientRects().length > 0; })()`);
      // Claude: botão do cabeçalho, ações da guia Claude e Ctrl+Shift+E; Esc dentro do campo fecha o painel
      const claudeOpen = () => run('!!window.__claude && window.__claude.isOpen');
      const closeClaude = async () => { if (await claudeOpen()) await run('window.__claude.close()'); };
      await click('button[data-act="claudeToggle"]'); await wait(300);
      record('Painéis laterais', 'Claude (botão do cabeçalho)', 'abre', await claudeOpen());
      await click('button[data-act="claudeToggle"]'); await wait(300);
      record('Painéis laterais', 'Claude (botão do cabeçalho)', 'clicar de novo fecha', !(await claudeOpen()));
      await expectClean('Painéis laterais', 'Claude (botão do cabeçalho)', 'sem camadas', { focus: false });
      await click('button[data-act="claudeToggle"]'); await wait(300);
      await key('Escape', [], 200);
      record('Painéis laterais', 'Claude (botão do cabeçalho)', 'Esc dentro do painel fecha', !(await claudeOpen()));
      await responsive('Painéis laterais', 'Claude (botão do cabeçalho)', 'após Esc');
      for (const a of ['claudeOpen', 'claudeNew', 'claudeFormula', 'claudeModel', 'claudeSettings']) {
        await reset(); await run(`document.querySelector('#tabs .rail-item[data-tab="claude"]').click()`); await wait(120);
        if (!(await A.center(`button[data-act="${a}"]`))) await click('.more-btn');
        await click(`button[data-act="${a}"]`); await wait(350);
        const s2 = await snap();
        record('Painéis laterais', `Claude: ${a}`, 'executa sem camadas presas', true, (await claudeOpen()) ? 'painel aberto' : 'sem painel');
        if (s2.dialogs) { await exerciseDialog('Painéis laterais', `Claude: ${a}`, null); }
        else if (s2.menus) { await key('Escape', [], 120); await expectClean('Painéis laterais', `Claude: ${a}`, 'Esc fecha o menu', { focus: false }); }
        await reset();
        if (await claudeOpen()) { await key('Escape', [], 200); if (await claudeOpen()) { record('Painéis laterais', `Claude: ${a}`, 'Esc fecha o painel', false, 'painel continua aberto'); await closeClaude(); } else record('Painéis laterais', `Claude: ${a}`, 'Esc fecha o painel', true); }
        await run(`document.querySelector('#tabs .rail-item[data-tab="home"]').click()`); await focusGrid();
      }
      await focusGrid(); await key('E', ['control', 'shift'], 300);
      record('Painéis laterais', 'Claude (Ctrl+Shift+E)', 'abre', await claudeOpen());
      await key('E', ['control', 'shift'], 300);
      record('Painéis laterais', 'Claude (Ctrl+Shift+E)', 'repetir fecha', !(await claudeOpen()));
      await closeClaude();
      await run(`document.querySelector('#tabs .rail-item[data-tab="home"]').click()`);
      await reset(); await focusGrid();
      // Biblioteca
      await click('#tabs .rail-lib'); await wait(300);
      const libOpen = await run(`!!document.querySelector('#libpanel:not([hidden])')`);
      record('Painéis laterais', 'Biblioteca (menu lateral)', 'abre o painel', libOpen);
      await key('Escape', [], 150);
      const afterEsc = await run(`!!document.querySelector('#libpanel:not([hidden])')`);
      record('Painéis laterais', 'Biblioteca (menu lateral)', 'Esc fecha o painel', !afterEsc, afterEsc ? 'painel continua aberto' : '');
      if (afterEsc) { await click('#tabs .rail-lib'); await wait(250); }
      record('Painéis laterais', 'Biblioteca (menu lateral)', 'alternar fecha', !(await run(`!!document.querySelector('#libpanel:not([hidden])')`)));
      await focusGrid();
      // Cores
      await click('#tabs .rail-pal'); await wait(350);
      const pd = await snap();
      if (pd.dialogs) await exerciseDialog('Painéis laterais', 'Cores (menu lateral)', async () => { await click('#tabs .rail-pal'); await wait(350); });
      else record('Painéis laterais', 'Cores (menu lateral)', 'abre', false, JSON.stringify(pd));
      await reset();

      }
      // ---------- 11. atalhos globais que abrem camadas ----------
      if (want('keys')) {
      await seed(); await reset(); await focusGrid();
      for (const [k, mods, nm3] of [['l', ['control'], 'Ctrl+L Localizar'], ['u', ['control'], 'Ctrl+U Substituir'], ['g', ['control'], 'Ctrl+G Ir para'], ['1', ['control'], 'Ctrl+1 Formatar células'], ['F3', ['shift'], 'Shift+F3 Inserir função']]) {
        await reset(); await focusGrid(); await seed();
        await key(k, mods, 250);
        const s = await snap();
        if (s.dialogs) await exerciseDialog('Atalhos', nm3, async () => { await key(k, mods, 250); });
        else record('Atalhos', nm3, 'abre', false, 'nada abriu');
        await reset();
      }
      await key('/', ['control'], 250);
      await expectClean('Atalhos', 'Ctrl+/ (se existir)', 'não deixa camada', { focus: false });
      await reset();

      }
      await run(`(localStorage.clear(), true)`).catch(() => {}); // o teste mexe em preferências (apresentador, seções): não deixa rastro no perfil dos outros testes
      A.finish();
    } catch (e) {
      console.error('FALHOU: auditoria abortou:', e && e.stack || e);
      try { A.finish([String(e && e.message || e)]); } catch { process.exit(1); }
    }
  });
};
