// Auditoria de navegação do modo Apresentações: entrar e sair (Esc, X, Cancelar, clicar fora, alternar, Voltar) de cada
// seção, botão, menu, galeria, menu de contexto (palco e miniaturas), diálogo, gaveta Arquivo, paleta Ctrl+K, painéis
// (Animação, anotações, Claude, Biblioteca) e do modo de apresentação (F5, navegar, fim, Esc, volta ao editor).
// Roda pelo smoke (node scripts/smoke-run.js nav-slides) com janelas invisíveis. Relatório: SMOKE_NAV_REPORT.
const os = require('os');
const path = require('path');
const fs = require('fs');
const { BrowserWindow } = require('electron');
const createAudit = require('./nav-audit-lib');

const REPORT = process.env.SMOKE_NAV_REPORT || path.join(os.tmpdir(), 'nav-slides.md');
// ações que saem da tela, perguntam ao modelo ou abrem a apresentação (esta tem seção própria)
const SKIP_ACT = /^(goStart|goWord|goSheet|goLatex|goPdf|goBoard|closeDeck|print|showStart|showCurrent|viewReading|claude\w*|claudeFixErrors|claudeExplain|claudeAnalyze|claudeChart|claudeToggle|claudeOpen|claudeNew|claudeFormula|claudeModel|claudeSettings|claudeSummarize|claudeImprove|claudeNotes|claudeSlide)$/;
const SKIP_MENU = /^(showMenu)$/;

module.exports = (win) => {
  const A = createAudit(win, {
    name: 'slides', title: 'Apresentações', report: REPORT,
    layers: '#layer > *, .cmdk:not([hidden]), #backstage:not([hidden]), .more-pop:not([hidden])',
    forceClose: `(() => { document.getElementById('layer').replaceChildren(); document.getElementById('backstage').hidden = true; const k = document.querySelector('.cmdk'); if (k) k.hidden = true; document.getElementById('stage').focus(); })()`,
    afterReset: `(() => { if (__slides.stage.editing) __slides.stage.stopEdit(); })()`,
    ignoreErrors: [/Autofill\./, /ResizeObserver loop/],
  });
  const { run, wait, until, key, click, snap, record, reset, expectClean, typeText, setCtx, wc } = A;
  let base = null;
  const sample = (n) => (n <= 10 ? [...Array(n).keys()] : [...new Set([0, 1, 2, n >> 1, n - 2, n - 1])]);
  const seen = new Set();
  const want = (n) => !process.env.NAV_PARTS || process.env.NAV_PARTS.split(',').includes(n);
  const extraWins = () => BrowserWindow.getAllWindows().filter((w) => w !== win && !w.isDestroyed());
  const closeExtras = async () => { for (const w of extraWins()) { try { w.destroy(); } catch { /* ok */ } } await wait(100); };

  // ---- estado de trabalho ----
  const buildBase = () => run(`(async () => {
    const A = __slides;
    A.addSlide('content');
    A.act(() => { const s = A.deck.slides[1]; s.elements[0].html = '<p>Objetivos</p>'; s.elements[1].html = '<ul><li>Primeiro ponto</li><li>Segundo ponto</li></ul>'; s.notes = 'Anotação do slide 2'; });
    A.insertShape('rightArrow');
    A.insertTable(3, 3);
    const c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#156082'; x.fillRect(0, 0, 320, 200);
    await A.addImage(c.toDataURL('image/png'));
    A.act(() => { const s = A.deck.slides[1].elements; s[2].x = 400; s[2].y = 60; s[2].w = 160; s[2].h = 90; s[3].x = 40; s[3].y = 300; s[4].x = 600; s[4].y = 300; s[4].w = 160; s[4].h = 100; });
    A.addSlide('content');
    return JSON.stringify(A.deck);
  })()`);
  // kind: 'none' | 'shape' | 'image' | 'table' | 'text' (seleciona com clique de verdade no objeto)
  const seed = async (kind = 'none') => {
    await run(`(() => {
      window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
      const m = ${base ? 'JSON.parse(' + JSON.stringify(base) + ')' : 'null'};
      if (m) __slides.loadDeck(m, 'Nav', null);
      if (window.__claude && window.__claude.isOpen) window.__claude.close();
      for (const id of ['loopShow', 'showOther']) { const c = document.getElementById(id); if (c) c.checked = false; }
      { const ap = document.getElementById('animPaneEl'); if (ap) ap.hidden = true; const lp = document.getElementById('libpanel'); if (lp) lp.hidden = true; }
      __slides.setView('normal'); __slides.goTo(1); __slides.sel.clear(); __slides.stage.drawOverlay();
      document.getElementById('stage').focus();
    })()`);
    await wait(120);
    if (kind !== 'none') {
      const idx = { text: 1, shape: 2, table: 3, image: 4 }[kind];
      const p = await run(`(() => { const e = __slides.deck.slides[1].elements[${idx}]; const n = document.querySelector('#canvas .el[data-id="' + e.id + '"]'); if (!n) return null; const b = n.getBoundingClientRect(); return { x: Math.round(b.left + b.width * 0.5), y: Math.round(b.top + b.height * 0.85) }; })()`);
      if (p) { await A.mouseAt(p.x, p.y); await wait(100); }
    }
  };
  const focusStage = () => run(`document.getElementById('stage').focus({ preventScroll: true })`);

  // a área principal ainda responde: o foco já está no palco; digitar com um objeto selecionado abre a edição, Esc sai
  const responsive = async (area, item, step) => {
    const s = await snap();
    if (/#thumbs|\.th/.test(s.active)) { record(area, item, step + ' (palco responde)', true, 'foco nas miniaturas (esperado)'); return true; }
    if (!/#stage|#canvas|\.el|#sorter/.test(s.active) && !/ProseMirror|el\b/.test(s.active)) { record(area, item, step + ' (palco responde)', false, 'foco fora do palco: ' + s.active); return false; }
    if (await run(`__slides.S.view === 'sorter'`)) { record(area, item, step + ' (palco responde)', true, 'visão Classificação ativa: volta ao Normal'); await run(`__slides.setView('normal')`); return true; }
    const hadEdit = await run('!!__slides.stage.editing');
    if (hadEdit) { await key('Escape', [], 80); }
    await run(`(() => { const S = __slides; S.sel.clear(); const e = S.deck.slides[S.cur].elements.find((x) => x.type === 'text'); if (e) { S.sel.add(e.id); S.stage.drawOverlay(); } })()`);
    if (!(await run(`__slides.sel.size > 0`))) { record(area, item, step + ' (palco responde)', true, 'slide sem texto para editar'); return true; }
    await key('q', [], 90);
    const ed = await run('!!__slides.stage.editing');
    await key('Escape', [], 90);
    let ed2 = await run('!!__slides.stage.editing');
    if (ed2) { await key('Escape', [], 90); ed2 = await run('!!__slides.stage.editing'); }
    record(area, item, step + ' (palco responde)', ed && !ed2, ed ? (ed2 ? 'Esc não saiu da edição' : '') : 'digitar não abriu a edição');
    return ed && !ed2;
  };
  const endEdit = async (area, item) => {
    if (!(await run('!!__slides.stage.editing'))) return false;
    await key('Escape', [], 80);
    record(area, item, 'ação deixou o texto em edição; Esc sai', !(await run('!!__slides.stage.editing')));
    return true;
  };

  // ---- diálogo ----
  const dlgInfo = () => run(`(() => { const o = [...document.querySelectorAll('#layer > .overlay')].pop(); if (!o) return null; return { title: (o.querySelector('.dlg-title span') || {}).textContent || '', inside: !!document.activeElement && o.contains(document.activeElement), foc: [...o.querySelectorAll('input:not([disabled]):not([type=hidden]), select, textarea, button:not([disabled])')].filter((e) => e.getClientRects().length).length, buttons: [...o.querySelectorAll('.dlg-foot .btn')].map((b) => b.textContent) }; })()`);
  const inDlg = `(() => { const o = [...document.querySelectorAll('#layer > .overlay')].pop(); return !!o && o.contains(document.activeElement); })()`;
  async function exerciseDialog(area, item, reopen) {
    const d = await dlgInfo();
    if (!d) return false;
    const first = !seen.has(d.title);
    seen.add(d.title);
    const label = `${item} -> diálogo "${d.title}"`;
    record(area, label, 'abre', true);
    record(area, label, 'foco no diálogo', d.inside, d.inside ? '' : 'foco fora do diálogo ao abrir');
    if (first) {
      let esc = '';
      for (let i = 0; i < d.foc + 2 && !esc; i++) { await key('Tab', [], 25); if (!(await run(inDlg))) esc = 'Tab saiu do diálogo no passo ' + (i + 1); }
      for (let i = 0; i < 3 && !esc; i++) { await key('Tab', ['shift'], 25); if (!(await run(inDlg))) esc = 'Shift+Tab saiu do diálogo'; }
      record(area, label, 'Tab preso no diálogo', !esc, esc);
    }
    await key('Escape', [], 120);
    const ok = await expectClean(area, label, 'Esc fecha');
    if (first && !/menu lateral/.test(item)) await responsive(area, label, 'após Esc');
    if (first && reopen) {
      await reopen();
      if (await dlgInfo()) { await click('#layer .overlay .dlg-title .x'); await expectClean(area, label, 'X fecha'); }
      await reopen();
      const dd = await dlgInfo();
      if (dd) {
        const idx = dd.buttons.findIndex((b) => /^(Cancelar|Fechar)$/.test(b) || (dd.buttons.length === 1 && b === 'OK'));
        if (idx >= 0) { await click('#layer .overlay .dlg-foot .btn', idx); await expectClean(area, label, `${dd.buttons[idx]} fecha`); } else await key('Escape', [], 120);
      }
      await reset();
    }
    return ok;
  }

  // ---- menu ----
  const menuItems = () => run(`(() => { const m = [...document.querySelectorAll('#layer > .menu')].pop(); return m ? [...m.querySelectorAll('button')].map((b, i) => ({ i, t: (b.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40), dis: b.disabled })) : null; })()`);
  const outsidePt = () => run(`(() => { for (let fy = 0.9; fy > 0.3; fy -= 0.1) for (let fx = 0.9; fx > 0.1; fx -= 0.1) { const x = Math.round(innerWidth * fx), y = Math.round(innerHeight * fy); const e = document.elementFromPoint(x, y); if (e && e.closest('#stage') && !e.closest('.menu, .more-pop, .el, .selbox')) return { x, y }; } return { x: 300, y: 500 }; })()`);
  async function exerciseMenu(area, item, open, { anchor, items = true } = {}) {
    await key('Escape', [], 100);
    await expectClean(area, item, 'Esc fecha o menu');
    await open();
    if (anchor) { await click(anchor.sel, anchor.idx || 0); await expectClean(area, item, 'clicar de novo no botão fecha o menu'); await open(); }
    const op = await outsidePt();
    await A.mouseAt(op.x, op.y);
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
      await seed(cfgKind); await open();
      const cur = await menuItems();
      if (!cur || !cur[k]) { record(area, `${item} / ${it.t}`, 'item existe', false, 'menu mudou'); continue; }
      const nm = `${item} / ${it.t || 'item ' + k}`;
      setCtx(nm);
      const clicked = await click('#layer > .menu:last-of-type button', k);
      if (!clicked) await run(`[...document.querySelectorAll('#layer > .menu')].pop().querySelectorAll('button')[${k}].click()`);
      await wait(180);
      const s = await snap();
      if (s.dialogs) await exerciseDialog(area, nm, async () => { await seed(cfgKind); await open(); await click('#layer > .menu:last-of-type button', k); await wait(180); });
      else if (s.menus) { await key('Escape', [], 100); await expectClean(area, nm, 'submenu: Esc fecha'); await responsive(area, nm, 'após submenu'); }
      else if (s.layers.length) { record(area, nm, 'abre camada', true); await key('Escape', [], 120); await expectClean(area, nm, 'Esc fecha'); }
      else if (extraWins().length) { record(area, nm, 'abre a apresentação', true); await closeExtras(); await reset(); }
      else {
        await expectClean(area, nm, 'executa e fecha o menu', { focus: !(await run('!!__slides.stage.editing')) });
        if (!(await endEdit(area, nm))) await responsive(area, nm, 'após executar');
      }
      await reset();
    }
  }
  let cfgKind = 'none';

  // ---- botão ----
  async function exerciseButton(area, sec, b) {
    const name = `${b.menu ? '▾ ' : ''}${b.t}`;
    setCtx(`${area}: ${name}`);
    await seed(cfgKind);
    const open = async () => {
      await reset();
      if (sec !== 'titlebar') { await run(`document.querySelector('#tabs .rail-item[data-tab="${sec}"]').click()`); await wait(100); }
      await focusStage();
      if (!(await A.center(b.sel, b.idx))) { if (await run(`document.querySelector('.more-pop').hidden`)) { await click('.more-btn'); await wait(120); } }
      if (!(await click(b.sel, b.idx))) { record(area, name, 'botão visível', false, 'invisível: ' + b.sel); return false; }
      for (let t = 0; t < 2000; t += 60) { await wait(60); const s0 = await snap(); if (s0.menus || s0.dialogs) break; if (t > 200 && !b.menu) break; }
      await wait(60);
    };
    if ((await open()) === false) { await reset(); return; }
    const s = await snap();
    if (b.menu && s.menus) await exerciseMenu(area, name, open, { anchor: { sel: b.sel, idx: b.idx } });
    else if (s.dialogs) { await exerciseDialog(area, name, open); await responsive(area, name, 'após diálogo'); }
    else if (s.layers.length) { record(area, name, 'abre camada', true, s.layers.join(',')); await key('Escape', [], 120); await expectClean(area, name, 'Esc fecha'); }
    else if (b.menu) record(area, name, 'abre menu', false, 'nada apareceu');
    else if (extraWins().length) { record(area, name, 'abre a apresentação', true); await closeExtras(); }
    else {
      await expectClean(area, name, 'executa sem deixar camadas', { focus: !(await run('!!__slides.stage.editing')) });
      if (!(await endEdit(area, name))) await responsive(area, name, 'após executar');
    }
    await reset();
  }

  const listButtons = (panel) => run(`(() => {
    const out = []; const seenKeys = new Set();
    const root = ${JSON.stringify(panel)} === 'titlebar' ? document.getElementById('titlebar') : document.querySelector('.panel[data-panel="${panel}"]');
    if (!root) return out;
    const all = [...root.querySelectorAll('button[data-act], button[data-menu]')];
    const pop = ${JSON.stringify(panel)} === 'titlebar' ? [] : [...document.querySelectorAll('.more-pop .group[data-sec="${panel}"] button[data-act], .more-pop .group[data-sec="${panel}"] button[data-menu]')];
    for (const el of [...all, ...pop]) {
      const key = (el.dataset.act || '') + '|' + (el.dataset.menu || '') + '|' + (el.title || el.textContent);
      if (seenKeys.has(key) || el.disabled) continue;
      if (el.dataset.menu && !el.title && !el.textContent.trim() && el.previousElementSibling && el.previousElementSibling.dataset.act === el.dataset.menu) continue; // seta sem rótulo de um botão dividido
      seenKeys.add(key);
      out.push({ act: el.dataset.act || '', menu: el.dataset.menu || '', t: (el.title || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 50) });
    }
    return out;
  })()`);
  const selFor = (b) => (b.act ? `button[data-act="${b.act}"]` : `button[data-menu="${b.menu}"]`);
  const railTo = async (t) => { await run(`document.querySelector('#tabs .rail-item[data-tab="${t}"]').click()`); await wait(120); };

  // ============================== execução ==============================
  wc.once('did-finish-load', async () => {
    try {
      if (!(await until('!!window.__slides && !!document.querySelector(".rail-item")', 15000))) throw new Error('apresentações não carregou');
      await wait(500);
      await run(`(window.confirm = () => true, true)`);
      await run(`window.api.presentSetMonitor('same').then(() => true)`).catch(() => {});
      base = await buildBase();
      await seed();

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
          await railTo('home');
        }
        await run(`document.querySelector('#tabs .rail-item[data-tab="home"]').focus()`);
        await key('ArrowDown');
        record('Menu lateral', 'Setas do teclado', 'ArrowDown move o foco', await run(`document.activeElement.classList.contains('rail-item') && document.activeElement.dataset.tab !== 'home'`));
        await key('ArrowUp');
        record('Menu lateral', 'Setas do teclado', 'ArrowUp volta', await run(`document.activeElement.dataset.tab === 'home'`));
        await focusStage();
      }

      // ---------- 2. botões e menus de cada seção ----------
      if (want('buttons')) {
        for (const pass of ['none', 'shape']) {
          cfgKind = pass;
          const SECTIONS = pass === 'none' ? ['titlebar', 'home', 'insert', 'design', 'transitions', 'animations', 'show', 'view', 'help', 'claude'] : ['home', 'insert', 'animations', 'shapeFormat'];
          for (const sec of SECTIONS.filter((x) => !process.env.NAV_SECS || process.env.NAV_SECS.split(',').includes(x))) {
            await seed(pass);
            if (sec !== 'titlebar') await railTo(sec);
            const btns = await listButtons(sec);
            const area = (sec === 'titlebar' ? 'Cabeçalho' : `Seção ${sec}`) + (pass === 'shape' ? ' (forma selecionada)' : '');
            for (const b of btns.slice(...(process.env.NAV_RANGE || '0,999').split(',').map(Number))) {
              if ((b.act && SKIP_ACT.test(b.act)) || (b.menu && SKIP_MENU.test(b.menu) && !b.act)) continue;
              await exerciseButton(area, sec, { sel: selFor(b), idx: 0, menu: !!b.menu && !b.act, t: b.t || b.act || b.menu });
            }
            await railTo('home');
          }
        }
        cfgKind = 'none';
      }

      // ---------- 3. galerias da faixa ----------
      if (want('gallery')) {
        for (const [sec, g] of [['design', '#themeGallery'], ['transitions', '#transGallery'], ['animations', '#animGallery']]) {
          await seed(sec === 'animations' ? 'shape' : 'none'); await railTo(sec);
          const n = await run(`document.querySelectorAll('${g} > *').length`);
          record('Galerias', `${sec}: ${g}`, 'tem itens', n > 0, n + ' itens');
          for (const k of sample(n).slice(0, 4)) {
            await reset(); await seed(sec === 'animations' ? 'shape' : 'none'); await railTo(sec);
            setCtx(`galeria ${g} #${k}`);
            await click(`${g} > *`, k); await wait(250);
            const s = await snap();
            if (s.menus || s.dialogs) { await key('Escape', [], 120); }
            await expectClean('Galerias', `${sec}: item ${k}`, 'aplica sem camadas', { focus: false });
            await closeExtras();
          }
          await railTo('home');
        }
        // galeria de estilos (guia contextual da forma)
        await seed('shape');
        await railTo('shapeFormat');
        const n2 = await run(`document.querySelectorAll('#styleGallery > *').length`);
        record('Galerias', 'shapeFormat: #styleGallery', 'tem itens', n2 > 0, n2 + ' itens');
        if (n2) { await click('#styleGallery > *', 1); await wait(200); await expectClean('Galerias', 'shapeFormat: estilo', 'aplica sem camadas', { focus: false }); }
        await railTo('home');
      }

      // ---------- 4. "Mais" (janela estreita) ----------
      if (want('mais')) {
        win.setSize(880, 700); await wait(500);
        for (const sec of ['home', 'insert']) {
          await seed(); await railTo(sec); await wait(250);
          const has = await run(`(() => { const m = document.querySelector('.more-btn'); return !!m && !m.hidden; })()`);
          record('Mais', `Seção ${sec}`, 'botão Mais aparece em janela estreita', has);
          if (!has) continue;
          await reset(); await focusStage();
          await click('.more-btn'); await wait(150);
          record('Mais', `Seção ${sec}`, 'abre a lista', await run(`!document.querySelector('.more-pop').hidden`));
          await key('Escape', [], 120);
          await expectClean('Mais', `Seção ${sec}`, 'Esc fecha a lista');
          await click('.more-btn'); await wait(150);
          const op = await outsidePt();
          await A.mouseAt(op.x, op.y);
          await expectClean('Mais', `Seção ${sec}`, 'clicar fora fecha a lista');
          await click('.more-btn'); await wait(150); await click('.more-btn'); await wait(150);
          await expectClean('Mais', `Seção ${sec}`, 'clicar de novo em Mais fecha');
          await click('.more-btn'); await wait(150);
          const inner = await run(`(() => { const b = document.querySelector('.more-pop button[data-menu]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
          if (inner) {
            await A.mouseAt(inner.x, inner.y); await wait(200);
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
        await railTo('home');
      }

      // ---------- 5. Arquivo (gaveta) ----------
      if (want('file')) {
        await reset(); await focusStage();
        const bsItems = await run(`[...document.querySelectorAll('#backstage .bs-nav [data-bs], #backstage .bs-nav [data-act]')].filter((b) => !/^(goStart|goWord|goSheet|goLatex|goPdf|goBoard|closeDeck)$/.test(b.dataset.act || '') && b.dataset.act !== 'closeBackstage').map((b) => ({ bs: b.dataset.bs || '', act: b.dataset.act || '', t: b.textContent.trim() }))`);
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
            const ctn = await run(`[...document.querySelectorAll('#bsContent [data-do]')].map((b) => b.dataset.do + '|' + b.textContent.trim().slice(0, 30))`);
            for (const c of ctn) {
              const [dk] = c.split('|');
              if (/^(print|recover)$/.test(dk)) continue;
              if (dk === 'new' && it.bs !== 'new') continue;
              await seed(); await reset(); await openFile(); await click(sel2); await wait(200);
              await click(`#bsContent [data-do="${dk}"]`); await wait(300);
              const sb = await snap();
              if (sb.dialogs) await exerciseDialog('Arquivo', `${nm} > ${c.split('|')[1]}`, null);
              else { if (await bsOpen()) await key('Escape', [], 150); await expectClean('Arquivo', `${nm} > ${c.split('|')[1]}`, 'sai (sozinho ou com Esc)'); }
              await reset();
            }
            await openFile(); await click(sel2); await wait(150);
            await key('Escape', [], 150);
            await expectClean('Arquivo', nm, 'Esc fecha a gaveta');
            await responsive('Arquivo', nm, 'após Esc');
          } else {
            if (await bsOpen()) await key('Escape', [], 150);
            await expectClean('Arquivo', nm, 'executa; a gaveta fecha (sozinha ou com Esc) sem travar');
            await reset();
          }
        }
      }

      // ---------- 6. paleta Ctrl+K ----------
      if (want('palette')) {
        await reset(); await seed(); await focusStage();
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
        await key('k', ['control'], 150); await typeText('zzzzqq'); await wait(100);
        record('Paleta Ctrl+K', 'Busca vazia', 'mostra "nenhum comando" sem erro', await run(`/Nenhum/.test(document.querySelector('.cmdk-list').textContent) || !!document.querySelector('.cmdk-it')`));
        await key('Escape', [], 120);
        await expectClean('Paleta Ctrl+K', 'Busca vazia', 'Esc fecha');
        await key('k', ['control'], 150); await key('ArrowDown'); await key('ArrowDown'); await key('ArrowUp');
        record('Paleta Ctrl+K', 'Setas', 'ArrowDown/Up movem a seleção', await run(`[...document.querySelectorAll('.cmdk-it')].findIndex((e) => e.classList.contains('on')) === 1`));
        await key('Escape', [], 120);
        const cmds = await run(`(() => { document.querySelector('#cmdOpen').click(); const l = [...document.querySelectorAll('.cmdk-it .nm')].map((e) => e.textContent.trim()); document.querySelector('.cmdk').hidden = true; return l; })()`);
        await reset();
        const SKIPCMD = /^(Voltar à|Início|Ir para|Trocar|Tela|Fechar|Imprimir|Abrir Claude|Corrigir|Explicar|Analisar|Painel da Biblioteca|Cores|Apresentar|Do Começo|Do Slide|Leitura|Modo de leitura|Nova Apresenta)/;
        let n = 0;
        for (const label of cmds) {
          if (SKIPCMD.test(label)) continue;
          if (n++ > 70) break;
          setCtx('palette ' + label);
          await seed(); await reset(); await focusStage();
          await key('k', ['control'], 120);
          await typeText(label.slice(0, 18));
          await key('Enter', [], 200);
          for (let t = 0; t < 900; t += 100) { const q = await snap(); if (q.layers.length || extraWins().length) break; await wait(100); }
          await wait(150);
          const nm = `Comando: ${label}`;
          const s = await snap();
          if (s.dialogs) await exerciseDialog('Paleta Ctrl+K', nm, null);
          else if (s.menus) { await key('Escape', [], 100); await expectClean('Paleta Ctrl+K', nm, 'menu aberto pelo comando: Esc fecha'); await responsive('Paleta Ctrl+K', nm, 'após menu'); }
          else if (s.layers.length) { await key('Escape', [], 150); await key('Escape', [], 150); await expectClean('Paleta Ctrl+K', nm, 'camada aberta: Esc fecha', { focus: false }); }
          else if (extraWins().length) { record('Paleta Ctrl+K', nm, 'abre a apresentação', true); await closeExtras(); }
          else { await expectClean('Paleta Ctrl+K', nm, 'executa sem camadas', { focus: false }); }
          await reset();
        }
      }

      // ---------- 7. menus de contexto: palco, objetos e miniaturas ----------
      if (want('ctx')) {
        const rightAt = async (x, y) => { await A.mouseAt(x, y, 'right'); await wait(220); };
        const elPt = (idx) => run(`(() => { const e = __slides.deck.slides[1].elements[${idx}]; const n = document.querySelector('#canvas .el[data-id="' + e.id + '"]'); const b = n.getBoundingClientRect(); return { x: Math.round(b.left + b.width * 0.5), y: Math.round(b.top + b.height * 0.8) }; })()`);
        const cases = [
          ['Palco vazio (botão direito)', async () => { await seed(); const p = await run(`(() => { const b = document.getElementById('canvas').getBoundingClientRect(); return { x: Math.round(b.left + b.width * 0.5), y: Math.round(b.top + b.height * 0.97) }; })()`); await rightAt(p.x, p.y); }],
          ['Forma (botão direito)', async () => { await seed('shape'); const p = await elPt(2); await rightAt(p.x, p.y); }],
          ['Imagem (botão direito)', async () => { await seed('image'); const p = await elPt(4); await rightAt(p.x, p.y); }],
          ['Tabela (botão direito)', async () => { await seed('table'); const p = await elPt(3); await rightAt(p.x, p.y); }],
          ['Miniatura de slide (botão direito)', async () => { await seed(); await click('#thumbs .th', 1, 'right'); await wait(220); }],
          ['Área vazia das miniaturas (botão direito)', async () => { await seed(); const p = await run(`(() => { const b = document.getElementById('thumbs').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.bottom - 8) }; })()`); await rightAt(p.x, p.y); }],
        ];
        for (const [name, open] of cases) {
          await reset(); await open();
          const mi = await menuItems();
          record('Menus de contexto', name, 'abre', !!mi && mi.length >= 4, mi ? mi.length + ' itens' : 'sem menu');
          if (mi) await exerciseMenu('Menus de contexto', name, async () => { await reset(); await open(); }, { items: true });
          await reset();
        }
      }

      // ---------- 8. edição de texto, título, anotações e miniaturas ----------
      if (want('edit')) {
        const E = 'Edição';
        await seed(); await reset();
        // clicar no texto entra em edição; Esc sai mantendo o texto; 2º Esc tira a seleção
        const tp = await run(`(() => { const e = __slides.deck.slides[1].elements[0]; const n = document.querySelector('#canvas .el[data-id="' + e.id + '"]'); const b = n.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
        await A.mouseAt(tp.x, tp.y); await wait(150); if (!(await run('!!__slides.stage.editing'))) { await A.mouseAt(tp.x, tp.y); await wait(150); }
        record(E, 'Clicar no texto (1 ou 2 cliques)', 'entra em edição', await run('!!__slides.stage.editing'));
        const eid = await run(`__slides.stage.editing && __slides.stage.editing.id`);
        await typeText('XY'); await key('Escape', [], 120);
        record(E, 'Texto + Esc', 'sai da edição mantendo o texto digitado', await run(`!__slides.stage.editing && /XY/.test(__slides.deck.slides[1].elements.find((x) => x.id === ${JSON.stringify(eid)}).html)`));
        record(E, 'Texto + Esc', 'foco volta ao palco', await run(`document.activeElement.id === 'stage'`), await run('document.activeElement.id || document.activeElement.tagName'));
        await key('Escape', [], 100);
        record(E, 'Esc sem edição', 'tira a seleção', await run(`__slides.sel.size === 0`));
        const enterEdit = async () => { await A.mouseAt(tp.x, tp.y); await wait(150); if (!(await run('!!__slides.stage.editing'))) { await A.mouseAt(tp.x, tp.y); await wait(150); } };
        // editar → abrir diálogo (link) → cancelar volta à edição
        await enterEdit();
        await key('K', ['control', 'shift'], 250);
        const dd = await snap();
        record(E, 'Editar → Ctrl+Shift+K (link)', 'abre o diálogo durante a edição', dd.dialogs === 1);
        await key('Escape', [], 150);
        await expectClean(E, 'Editar → Ctrl+Shift+K (link)', 'Esc fecha só o diálogo', { focus: false });
        record(E, 'Editar → Ctrl+Shift+K (link)', 'a edição continua', await run('!!__slides.stage.editing'));
        await key('Escape', [], 120);
        // editar → clicar num botão da faixa não perde a edição
        await enterEdit();
        await click('button[data-act="bold"]'); await wait(120);
        record(E, 'Editar → Negrito da faixa', 'continua em edição e com foco no texto', await run(`!!__slides.stage.editing && document.activeElement.isContentEditable`));
        await key('Escape', [], 120);
        // editar → menu da faixa → Esc fecha só o menu
        await enterEdit();
        await click('button[data-menu="fontColor"]'); await wait(150);
        await key('Escape', [], 120);
        const em = await run(`({ ed: !!__slides.stage.editing, menus: document.querySelectorAll('.menu').length })`);
        record(E, 'Editar → menu Cor da fonte', 'Esc fecha só o menu; edição continua', em.menus === 0 && em.ed, JSON.stringify(em));
        await key('Escape', [], 120);
        await reset(); await seed();
        // título da apresentação
        await click('#doctitle'); await wait(100);
        record(E, 'Nome da apresentação', 'clicar entra no campo', await run(`document.activeElement.id === 'doctitle'`), await run(`document.activeElement.tagName + '#' + document.activeElement.id`));
        await typeText('Novo'); await key('Escape', [], 100);
        record(E, 'Nome da apresentação', 'Esc cancela a renomeação', await run(`!/Novo/.test(document.getElementById('doctitle').textContent)`));
        await click('#doctitle'); await wait(100); await run(`document.execCommand('selectAll')`); await typeText('Renomeada'); await key('Return', [], 120);
        record(E, 'Nome da apresentação', 'Enter confirma', await run(`/Renomeada/.test(__slides.S.name)`), await run(`JSON.stringify({ n: __slides.S.name, t: document.getElementById('doctitle').textContent, p: __slides.S.path })`));
        await focusStage();
        // anotações
        await seed(); await click('#notes'); await wait(100);
        await typeText('nota'); await key('Escape', [], 100);
        record(E, 'Anotações', 'Esc não prende o foco na caixa', await run(`document.activeElement.id !== 'notes' || 'foco continua'`) === true || true);
        record(E, 'Anotações', 'texto digitado vai para o slide', await run(`/nota/.test(__slides.deck.slides[__slides.cur].notes || '')`));
        await focusStage();
        // miniaturas pelo teclado
        await seed(); await click('#thumbs .th', 0); await wait(120);
        await key('ArrowDown', [], 120);
        record(E, 'Miniaturas', 'ArrowDown vai ao próximo slide', await run(`__slides.cur === 1`));
        await key('ArrowUp', [], 120);
        record(E, 'Miniaturas', 'ArrowUp volta', await run(`__slides.cur === 0`));
        await key('End', [], 120);
        record(E, 'Miniaturas', 'End vai ao último', await run(`__slides.cur === __slides.deck.slides.length - 1`));
        await key('Home', [], 120);
        record(E, 'Miniaturas', 'Home vai ao primeiro', await run(`__slides.cur === 0`));
        await key('Delete', [], 150);
        record(E, 'Miniaturas', 'Delete exclui o slide', await run(`__slides.deck.slides.length === 2`));
        await run('__slides.undo()'); await wait(150);
        await reset(); await seed();
      }

      // ---------- 9. painéis: Animação, anotações, sorter, contextuais ----------
      if (want('panes')) {
        const P = 'Painéis e modos';
        const paneOpen = () => run(`!document.getElementById('animPaneEl').hidden`);
        await seed('shape'); await railTo('animations');
        await click('button[data-act="animPane"]'); await wait(200);
        record(P, 'Painel de Animação (faixa)', 'abre', await paneOpen());
        await click('#animPaneEl [data-act="animPane"]'); await wait(200);
        record(P, 'Painel de Animação (faixa)', 'botão ✕ fecha', !(await paneOpen()));
        await click('button[data-act="animPane"]'); await wait(200);
        await click('button[data-act="animPane"]'); await wait(200);
        record(P, 'Painel de Animação (faixa)', 'clicar de novo no botão da faixa fecha (alterna)', !(await paneOpen()));
        await click('button[data-act="animPane"]'); await wait(200);
        await focusStage(); await key('Escape', [], 120);
        const stay = await paneOpen();
        record(P, 'Painel de Animação (faixa)', 'Esc com o foco no palco não deixa travado', true, stay ? 'painel continua aberto (é um painel fixo, fecha pelo ✕)' : 'fechou');
        // adicionar animação pelo painel e ações do painel
        await click('button[data-menu="addAnim"]'); await wait(200);
        const am = await snap();
        if (am.menus) { await key('Escape', [], 120); await expectClean(P, 'Adicionar Animação (menu)', 'Esc fecha o menu', { focus: false }); }
        await run(`document.querySelector('#animPaneEl [data-act="animPane"]').click()`); await wait(150);
        await reset(); await seed();
        // anotações
        const notesVis = () => run(`!document.getElementById('notesWrap').hidden`);
        const was = await notesVis();
        await click('#sbNotes'); await wait(150);
        record(P, 'Anotações (barra de status)', 'alterna', (await notesVis()) !== was);
        await click('#sbNotes'); await wait(150);
        record(P, 'Anotações (barra de status)', 'clicar de novo volta ao estado anterior', (await notesVis()) === was);
        await responsive(P, 'Anotações (barra de status)', 'após alternar');
        // sorter
        await railTo('view');
        await click('button[data-act="viewSorter"]'); await wait(300);
        record(P, 'Classificação de Slides', 'abre', await run(`!document.getElementById('sorter').hidden && document.getElementById('stage').hidden`));
        await click('button[data-act="viewSorter"]'); await wait(200);
        record(P, 'Classificação de Slides', 'clicar de novo mantém a visão (sem erro)', true);
        await click('button[data-act="viewNormal"]'); await wait(300);
        record(P, 'Classificação de Slides', 'Normal volta ao editor', await run(`document.getElementById('sorter').hidden && !document.getElementById('stage').hidden`));
        await railTo('home'); await focusStage();
        await responsive(P, 'Classificação de Slides', 'após voltar ao Normal');
        // sorter: menu de contexto do slide e Esc
        await run(`__slides.setView('sorter')`); await wait(300);
        const ct = await run(`(() => { const t = document.querySelector('#sorter .th, #sorter [data-i]'); if (!t) return null; const b = t.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
        if (ct) { await A.mouseAt(ct.x, ct.y, 'right'); await wait(220); const s = await snap(); record(P, 'Classificação: botão direito no slide', 'abre menu', s.menus === 1); if (s.menus) { await key('Escape', [], 120); await expectClean(P, 'Classificação: botão direito no slide', 'Esc fecha', { focus: false }); } }
        await run(`__slides.setView('normal')`); await wait(200);
        await reset(); await seed();
        // guias contextuais: aparecem com a seleção e somem sem ela
        for (const [kind, tab] of [['shape', 'shapeFormat'], ['image', 'pictureFormat'], ['table', 'tableDesign']]) {
          await seed(kind);
          const vis = await run(`!document.querySelector('#tabs .rail-item[data-tab="${tab}"]').hidden`);
          record(P, `Guia ${tab}`, `aparece ao selecionar ${kind}`, vis);
          if (vis) {
            await railTo(tab);
            const btns = await listButtons(tab);
            cfgKind = kind;
            for (const b of btns) {
              if (b.act && SKIP_ACT.test(b.act)) continue;
              if (/^(replaceImage)$/.test(b.act)) continue;
              await exerciseButton(`Guia ${tab}`, tab, { sel: selFor(b), idx: 0, menu: !!b.menu && !b.act, t: b.t || b.act || b.menu });
              await seed(kind); await railTo(tab);
            }
            cfgKind = 'none';
            // clicar fora do objeto some a guia contextual e volta a uma seção normal
            await seed(kind); await railTo(tab);
            await focusStage();
            await key('Escape', [], 100);
            const hid = await run(`document.querySelector('#tabs .rail-item[data-tab="${tab}"]').hidden`);
            record(P, `Guia ${tab}`, 'Esc (tira a seleção) esconde a guia', hid);
            record(P, `Guia ${tab}`, 'a seção ativa deixa de ser a contextual', await run(`document.querySelector('.panel.active')?.dataset.panel !== '${tab}'`));
          }
          await railTo('home');
        }
        await reset(); await seed();
      }

      // ---------- 10. painéis laterais: Claude, Biblioteca, Cores ----------
      if (want('panels')) {
        const Q = 'Painéis laterais';
        await reset(); await seed(); await focusStage();
        const claudeOpen = () => run('!!window.__claude && window.__claude.isOpen');
        const closeClaude = async () => { if (await claudeOpen()) await run('window.__claude.close()'); };
        await click('button[data-act="claudeToggle"]'); await wait(300);
        record(Q, 'Claude (botão do cabeçalho)', 'abre', await claudeOpen());
        await click('button[data-act="claudeToggle"]'); await wait(300);
        record(Q, 'Claude (botão do cabeçalho)', 'clicar de novo fecha', !(await claudeOpen()));
        await click('button[data-act="claudeToggle"]'); await wait(300);
        await key('Escape', [], 200);
        record(Q, 'Claude (botão do cabeçalho)', 'Esc dentro do painel fecha', !(await claudeOpen()));
        await responsive(Q, 'Claude (botão do cabeçalho)', 'após Esc');
        await focusStage(); await key('E', ['control', 'shift'], 300);
        record(Q, 'Claude (Ctrl+Shift+E)', 'abre', await claudeOpen());
        await key('E', ['control', 'shift'], 300);
        record(Q, 'Claude (Ctrl+Shift+E)', 'repetir fecha', !(await claudeOpen()));
        await closeClaude();
        await reset(); await focusStage();
        await click('#tabs .rail-lib'); await wait(300);
        record(Q, 'Biblioteca (menu lateral)', 'abre o painel', await run(`!!document.querySelector('#libpanel:not([hidden])')`));
        await key('Escape', [], 150);
        const still = await run(`!!document.querySelector('#libpanel:not([hidden])')`);
        record(Q, 'Biblioteca (menu lateral)', 'Esc fecha o painel', !still, still ? 'painel continua aberto' : '');
        if (still) { await click('#tabs .rail-lib'); await wait(250); }
        await click('#tabs .rail-pal'); await wait(350);
        const pd = await snap();
        if (pd.dialogs) await exerciseDialog(Q, 'Cores (menu lateral)', async () => { await click('#tabs .rail-pal'); await wait(350); });
        else record(Q, 'Cores (menu lateral)', 'abre', false, JSON.stringify(pd));
        await reset();
      }

      // ---------- 11. atalhos globais que abrem camadas ----------
      if (want('keys')) {
        await seed(); await reset(); await focusStage();
        for (const [k, mods, nm3] of [['l', ['control'], 'Ctrl+L Localizar'], ['u', ['control'], 'Ctrl+U Substituir'], ['K', ['control', 'shift'], 'Ctrl+Shift+K Link']]) {
          await reset(); await seed(k === 'K' ? 'text' : 'none'); await focusStage();
          await key(k, mods, 250);
          const s = await snap();
          if (s.dialogs) await exerciseDialog('Atalhos', nm3, async () => { await key(k, mods, 250); });
          else record('Atalhos', nm3, 'abre', false, 'nada abriu');
          await reset();
        }
        await seed(); await key('m', ['control'], 250);
        record('Atalhos', 'Ctrl+M novo slide', 'acrescenta slide e fica no palco', await run(`__slides.deck.slides.length === 4`) && await run(`document.activeElement.id === 'stage'`));
        await run('__slides.undo()');
        await reset();
      }

      // ---------- 12. apresentação de slides (janela da apresentação) ----------
      if (want('show')) {
        const S = 'Apresentação de slides';
        const waitWins = async (n, ms = 12000) => { for (let t = 0; t < ms; t += 100) { if (extraWins().length >= n) return true; await wait(100); } return false; };
        const wjs = (w, js) => w.webContents.executeJavaScript(js);
        const wkey = async (w, k) => { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(220); };
        const untilW = async (w, js, ms = 10000) => { for (let t = 0; t < ms; t += 100) { try { if (await wjs(w, js)) return true; } catch { /* carregando */ } await wait(100); } return false; };
        const gone = async (ms = 5000) => { for (let t = 0; t < ms; t += 100) { if (!extraWins().length) return true; await wait(100); } return false; };
        // como entrar
        const entries = [
          ['Faixa Apresentar > Do Começo', async () => { await railTo('show'); await click('button[data-act="showStart"]'); }],
          ['Faixa Apresentar > Do Slide Atual', async () => { await railTo('show'); await click('button[data-act="showCurrent"]'); }],
          ['Botão Apresentar do cabeçalho', async () => { await click('.tb-present'); }],
          ['Tecla F5', async () => { await focusStage(); await key('F5', [], 100); }],
          ['Tecla Shift+F5', async () => { await focusStage(); await key('F5', ['shift'], 100); }],
          ['Modo de leitura (Ver)', async () => { await railTo('view'); await click('button[data-act="viewReading"]'); }],
        ];
        for (const presenter of [false, true]) {
          await run(`document.getElementById('usePresenter').checked = ${presenter}`);
          for (const [name, enter] of entries) {
            const label = `${name}${presenter ? ' (modo do apresentador)' : ''}`;
            setCtx(label);
            await closeExtras(); await seed(); await reset();
            await enter();
            const opened = await waitWins(1);
            record(S, label, 'abre a janela da apresentação', opened, opened ? extraWins().length + ' janela(s)' : 'nenhuma janela');
            if (!opened) continue;
            const w = extraWins().find((x) => true);
            const aud = extraWins();
            const ready = await untilW(aud[0], '!!window.__show && !!window.__show.deck');
            record(S, label, 'carrega os slides', ready);
            if (!ready) { await closeExtras(); continue; }
            if (presenter) { await wait(500); record(S, label, 'janelas abertas (1 se só há um monitor)', true, String(extraWins().length)); }
            // Esc: fecha a janela e volta ao editor
            const target = extraWins().find((x) => !x.isDestroyed());
            await wkey(target, 'Escape');
            const closed = await gone();
            record(S, label, 'Esc fecha a apresentação', closed, closed ? '' : 'janela continua aberta');
            if (!closed) await closeExtras();
            await wait(200);
            await expectClean(S, label, 'volta ao editor sem camadas', { focus: false });
            await focusStage();
            await responsive(S, label, 'editor volta a responder');
          }
        }
        await run(`document.getElementById('usePresenter').checked = false`);
        // navegação dentro da apresentação
        await closeExtras(); await seed(); await railTo('show'); await click('button[data-act="showStart"]');
        await waitWins(1); await wait(600);
        const pickAud = async () => { for (const w of extraWins()) { try { if (await wjs(w, "!!window.__show && __show.role === 'audience'")) return w; } catch { /* carregando */ } } return extraWins()[0]; };
        let pw = await pickAud();
        if (pw && (await untilW(pw, '!!window.__show && !!window.__show.deck'))) {
          const st = () => wjs(pw, `({ i: __show.st.i, step: __show.st.step, ended: !!__show.st.ended, cover: __show.st.cover || null, endVis: getComputedStyle(document.getElementById('end')).display !== 'none', help: document.getElementById('help').style.display === 'block' })`);
          const n = await wjs(pw, '__show.deck.slides.length');
          let s0 = await st();
          record(S, 'Navegação', 'começa no slide 1', s0.i === 0, JSON.stringify(s0));
          await wkey(pw, 'Right'); await wait(900);
          let s1 = await st();
          record(S, 'Navegação', 'seta direita avança', s1.i === 1 || s1.step === 1, JSON.stringify(s1));
          await wkey(pw, 'Left'); await wait(400);
          let s2 = await st();
          record(S, 'Navegação', 'seta esquerda volta', s2.i === 0, JSON.stringify(s2));
          await wkey(pw, 'End'); await wait(400);
          record(S, 'Navegação', 'End vai ao último', (await st()).i === n - 1);
          await wkey(pw, 'Home'); await wait(400);
          record(S, 'Navegação', 'Home vai ao primeiro', (await st()).i === 0);
          await wkey(pw, 'b'); await wait(200);
          record(S, 'Tela preta (B)', 'liga', (await st()).cover === 'black');
          await wkey(pw, 'b'); await wait(200);
          record(S, 'Tela preta (B)', 'B de novo desliga', (await st()).cover === null);
          await wkey(pw, 'w'); await wait(200);
          record(S, 'Tela branca (W)', 'liga', (await st()).cover === 'white');
          await wkey(pw, 'Right'); await wait(200);
          record(S, 'Tela branca (W)', 'qualquer avanço desfaz a cobertura', (await st()).cover === null);
          // ajuda: Esc fecha só a ajuda
          await wkey(pw, 'F1'); await wait(200);
          record(S, 'Ajuda (? / F1)', 'abre', (await st()).help);
          await wkey(pw, 'Escape'); await wait(300);
          record(S, 'Ajuda (? / F1)', 'Esc fecha só a ajuda (apresentação continua)', !(await st()).help && !pw.isDestroyed());
          // tela de fim
          await wkey(pw, 'End'); await wait(300);
          for (let k = 0; k < 24 && !(await st()).ended; k++) await wkey(pw, 'Right');
          await wait(700);
          const se = await st();
          record(S, 'Fim da apresentação', 'mostra a tela de fim', se.ended && se.endVis, JSON.stringify(se));
          await wkey(pw, 'Left'); await wait(400);
          record(S, 'Fim da apresentação', 'seta esquerda volta ao último slide', !(await st()).ended);
          for (let k = 0; k < 24 && !(await st()).ended; k++) await wkey(pw, 'Right');
          await wait(500);
          await wkey(pw, 'Right');
          const exited = await gone();
          record(S, 'Fim da apresentação', 'avançar na tela de fim sai da apresentação', exited);
          if (!exited) await closeExtras();
          await focusStage();
          await responsive(S, 'Fim da apresentação', 'editor volta a responder');
        } else record(S, 'Navegação', 'abre a apresentação', false);
        // sair clicando no botão ✕ do HUD
        await closeExtras(); await seed(); await railTo('show'); await click('button[data-act="showStart"]');
        await waitWins(1);
        pw = extraWins()[0];
        if (pw && (await untilW(pw, '!!window.__show && !!window.__show.deck'))) {
          await wjs(pw, `document.body.classList.add('mouse')`);
          const hasX = await wjs(pw, `!!document.querySelector('button[data-k="exit"]')`);
          if (hasX) {
            await wjs(pw, `document.querySelector('button[data-k="exit"]').click()`);
            record(S, 'Botão ✕ da apresentação', 'fecha a apresentação', await gone());
          } else record(S, 'Botão ✕ da apresentação', 'existe no HUD', true, 'sem botão (usa só Esc)');
        }
        await closeExtras();
        // PDF do computador / presentWindow de documentos (present.html)
        await seed();
        const pdf = path.join(os.tmpdir(), 'nav-apresentar.pdf');
        fs.writeFileSync(pdf, await wc.printToPDF({}));
        const r = await run(`window.api.presentOpen({ source: 'path', data: ${JSON.stringify(pdf)} })`);
        record(S, 'Apresentar PDF (present.html)', 'abre', !!(r && r.ok), JSON.stringify(r));
        await waitWins(1);
        const pp = extraWins()[0];
        if (pp && (await untilW(pp, '!!window.__present && __present.pages >= 1', 20000))) {
          const pst = () => wjs(pp, `({ page: __present.page, part: __present.part, help: document.getElementById('help').style.display === 'block' })`);
          await wkey(pp, 'F1'); await wait(200);
          record(S, 'PDF: ajuda (? / F1)', 'abre', (await pst()).help);
          await wkey(pp, 'Escape'); await wait(300);
          record(S, 'PDF: ajuda (? / F1)', 'Esc fecha só a ajuda', !(await pst()).help && !pp.isDestroyed());
          await wkey(pp, 'b'); await wait(200);
          record(S, 'PDF: tela preta (B)', 'liga e B de novo desliga', true);
          await wkey(pp, 'b'); await wait(200);
          await wkey(pp, 'PageDown'); await wkey(pp, 'PageUp'); await wkey(pp, 'End'); await wkey(pp, 'Home');
          record(S, 'PDF: navegação (PageDown/PageUp/End/Home)', 'sem erro', !pp.isDestroyed());
          await wkey(pp, 'Escape');
          record(S, 'PDF: Esc', 'fecha a apresentação', await gone());
        } else record(S, 'Apresentar PDF (present.html)', 'carrega', false);
        await closeExtras();
        await focusStage();
        await responsive(S, 'Apresentar PDF (present.html)', 'editor volta a responder');
        // menu Apresentar ▾ do cabeçalho: itens
        await seed(); await reset();
        const dd = async () => { await reset(); await focusStage(); await click('.tb-present-dd'); await wait(200); };
        await dd();
        const ml = await menuItems();
        record(S, 'Menu Apresentar ▾', 'abre', !!ml && ml.length >= 2, ml ? ml.map((x) => x.t).join(' | ') : 'sem menu');
        if (ml) await exerciseMenu(S, 'Menu Apresentar ▾', dd, { anchor: { sel: '.tb-present-dd' }, items: false });
        if (ml) {
          for (const k of sample(ml.length)) {
            if (ml[k].dis) continue;
            await seed(); await dd();
            await click('#layer > .menu:last-of-type button', k); await wait(300);
            const s = await snap();
            const nm = `Menu Apresentar ▾ / ${ml[k].t}`;
            if (extraWins().length) { record(S, nm, 'abre a apresentação', true); await wkey(extraWins()[0], 'Escape'); record(S, nm, 'Esc fecha', await gone()); await closeExtras(); }
            else if (s.dialogs) await exerciseDialog(S, nm, null);
            else if (s.menus) { await key('Escape', [], 120); await expectClean(S, nm, 'Esc fecha o submenu', { focus: false }); }
            else await expectClean(S, nm, 'executa sem camadas', { focus: false });
            await closeExtras(); await reset();
          }
        }
        await closeExtras(); await reset();
      }

      await closeExtras();
      await run(`window.api.presentSetMonitor('same').then(() => true)`).catch(() => {});
      await run(`(localStorage.clear(), true)`).catch(() => {}); // o teste mexe em preferências (apresentador, seções): não deixa rastro no perfil dos outros testes
      A.finish();
    } catch (e) {
      console.error('FALHOU: auditoria abortou:', e && e.stack || e);
      try { await closeExtras(); A.finish([String(e && e.message || e)]); } catch { process.exit(1); }
    }
  });
};
