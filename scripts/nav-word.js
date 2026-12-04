// Auditoria de navegação do modo Documentos (SMOKE_MODE=nav-word): entra e sai de TODO comando de todas as seções,
// menus (e os itens que abrem diálogos), galerias, "Mais", cabeçalho, gaveta Arquivo, paleta Ctrl+K, painéis laterais e diálogos.
// Uso: node scripts/smoke-run.js nav-word     (NAV_REPORT=<arquivo.md> escolhe onde gravar o relatório)
const { createNavAudit } = require('./nav-audit-core');

// botões que saem do modo ou criam outras janelas: só se confere que existem
const SKIP_ACT = /^(goStart|goSheet|goSlides|goPdf|goBoard|goLatex|closeDoc|presentStart|presentHere|presentPdf|feedback|readAloud|exportDoc|save|image|paste|pastePlain|cut|copy)$/;
const SKIP_ITEM = /apresent|pdf|novo documento|abrir|imprimir|salvar/i;
const q = JSON.stringify;

module.exports = (win) => {
  const a = createNavAudit(win, { mode: 'word', outsidePref: '#scroller', settle: 110,
    reset: (aa) => aa.run(`(() => { const nav = document.getElementById('navpane'); if (nav && !nav.hidden) document.querySelector('[data-act="closeNav"]').click(); const cl = document.getElementById('claudePane'); if (cl && !cl.hidden) document.querySelector('#claudePane [data-cl="close"]').click(); const lb = document.getElementById('libpanel'); if (lb && !lb.hidden) lb.querySelector('.lb-close').click(); const bs = document.getElementById('backstage'); if (bs && !bs.hidden) document.querySelector('[data-act="closeBackstage"]').click(); if (window.__app.hfEdit) document.querySelector('[data-act="closeHF"]')?.click(); return true; })()`),
    typingPrepare: (aa) => aa.run(`(() => { const e = window.__app.editor; e.commands.setContent('<h1>Título de teste</h1><p>Texto de teste para a auditoria de navegação.</p><p>Segundo parágrafo.</p>'); e.commands.focus('end'); return true; })()`), ignoreConsole: [/Autofill/i] });
  const { run, wait } = a;
  const seenDialogs = new Set();

  const goTab = (tab) => async () => { await a.click(`#tabs [data-tab="${tab}"]`); await wait(120); };
  const clickSel = (sel) => (aa) => aa.click(sel);
  const dialogTitle = () => run(`document.querySelector('.overlay .dlg-title span')?.textContent || ''`);

  // ---------- descoberta dos comandos de cada seção ----------
  async function discover() {
    return run(`(() => {
      let n = 0; const out = [];
      for (const t of document.querySelectorAll('#tabs [data-tab]')) {
        const tab = t.dataset.tab; if (tab === 'file') continue;
        for (const e of document.querySelectorAll('.panel[data-panel="' + tab + '"] [data-act], .panel[data-panel="' + tab + '"] [data-menu]')) {
          e.dataset.nid = 'n' + (++n);
          out.push({ tab, nid: 'n' + n, act: e.dataset.act || '', menu: e.dataset.menu || '', title: e.title || e.textContent.trim(), split: !!e.closest('.split') });
        }
      }
      return out;
    })()`);
  }
  const visible = (nid) => run(`(() => { const e = document.querySelector('[data-nid=${q(nid)}]'); return !!e && e.getClientRects().length > 0; })()`);
  const label = (c) => String(c.title).replace(/\s*\(.*?\)\s*$/, '').replace(/\.\s.*$/, '').slice(0, 48) || c.act || c.menu;

  // itens de um menu aberto (rótulos), para testar os que abrem diálogos
  async function menuItems(openFn) {
    await openFn(a);
    await wait(120);
    const items = await run(`[...document.querySelectorAll('.menu button.mi:not(:disabled)')].map((b, i) => ({ i, text: b.textContent.replace(/\\s+/g, ' ').trim().slice(0, 40) }))`);
    await a.ensureClean();
    return items;
  }
  const clickMenuItem = (i) => async (aa) => {
    const p = await aa.run(`(() => { const b = document.querySelectorAll('.menu button.mi:not(:disabled)')[${i}]; if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (p) await aa.mouseAt(p.x, p.y);
  };

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      await run(`localStorage.clear(); document.fonts.ready.then(() => true)`);
      await wait(1500);
      await run(`(() => { const e = window.__app.editor; e.commands.setContent('<h1>Título de teste</h1><p>Texto de teste para a auditoria de navegação.</p><p>Segundo parágrafo.</p>'); e.commands.focus('end'); return true; })()`);
      await wait(300);

      // ============ 1) menu lateral: cada seção abre o seu painel; setas movem o foco ============
      const tabs = await run(`[...document.querySelectorAll('#tabs [data-tab]')].filter((t) => !t.hidden && t.dataset.tab !== 'file').map((t) => ({ tab: t.dataset.tab, name: t.dataset.full || t.title || t.textContent.trim() }))`);
      for (const t of tabs) {
        const issues = [];
        await a.ensureClean();
        await a.click(`#tabs [data-tab="${t.tab}"]`);
        await wait(150);
        const st = await run(`(() => { const p = document.querySelector('.panel[data-panel="${t.tab}"]'); const r = document.getElementById('ribbon').getBoundingClientRect(); return { active: !!p && p.classList.contains('active') && p.getBoundingClientRect().width > 0, cur: document.querySelector('#tabs [data-tab="${t.tab}"]').getAttribute('aria-current'), sel: document.getElementById('ribbon').getBoundingClientRect().height > 0 }; })()`);
        if (!st.active) issues.push('o painel da seção não ficou visível');
        if (st.cur !== 'page') issues.push('o item do menu lateral não ficou marcado (aria-current)');
        const snap = await a.snapshot();
        if (!snap.focusInEditor) issues.push(`foco saiu do editor ao trocar de seção (${snap.focus})`);
        a.record({ id: `rail:${t.tab}`, group: 'Menu lateral', label: `Seção ${t.name}`, open: st.active, exits: {}, focus: snap.focusInEditor, issues });
      }
      await a.click('#tabs [data-tab="text"]');
      {
        const issues = [];
        await run(`document.querySelector('#tabs [data-tab="text"]').focus(); true`);
        await a.key('Down'); await a.key('Down');
        const f = await run(`document.activeElement.dataset?.tab || document.activeElement.className`);
        if (f !== 'page') issues.push(`seta para baixo não moveu o foco no menu lateral (${f})`);
        await a.key('Home');
        const h = await run(`document.activeElement.className + '|' + (document.activeElement.dataset.tab || '')`);
        a.record({ id: 'rail:setas', group: 'Menu lateral', label: 'Setas/Home no menu lateral', open: true, issues, notes: [`foco: ${f}; Home: ${h}`] });
        await a.ensureClean();
      }

      // ============ 2) comandos de cada seção ============
      const cmds = await discover();
      const overflow = [];
      for (const c of cmds) {
        if (c.tab === 'table' || c.tab === 'picture' || c.tab === 'hf') continue; // abas de contexto: tratadas à parte
        await a.click(`#tabs [data-tab="${c.tab}"]`); await wait(60);
        if (!(await visible(c.nid))) { overflow.push(c); continue; }
        const inv = `[data-nid="${c.nid}"]`;
        const group = (tabs.find((t) => t.tab === c.tab) || {}).name || c.tab;
        const base = { group, invoker: inv, setup: goTab(c.tab), open: clickSel(inv) };
        if (c.menu) {
          await a.probe({ ...base, id: `menu:${c.tab}:${c.menu}`, label: `${label(c)} (menu)`, exits: ['esc', 'outside', 'toggle'], arrows: true });
          if (/^(font|size|language)$/.test(c.menu)) continue; // listas enormes / troca de dicionário (rede) // listas enormes: só abre e fecha
          const items = await menuItems(async () => { await goTab(c.tab)(); await a.click(inv); });
          let tested = 0;
          for (const it of items) {
            if (SKIP_ITEM.test(it.text) || tested >= 14) continue;
            const open = async (aa) => { await aa.click(inv); await wait(110); await clickMenuItem(it.i)(aa); };
            const d = await a.detect({ ...base, open });
            await wait(50);
            const sn = d.snap;
            const dlg = d.layers.some((l) => /overlay|dialog/.test(l.sel));
            if (dlg) {
              const t = await (async () => { await a.ensureClean(); return ''; })();
              void t;
              const key = d.layers.map((l) => l.text).join('|');
              const full = !seenDialogs.has(key); seenDialogs.add(key);
              await a.probe({ ...base, id: `item:${c.tab}:${c.menu}:${it.i}`, label: `${label(c)} > ${it.text} (diálogo)`, open, exits: full ? ['esc', 'x', 'cancel'] : ['esc'], outside: 'stay', trap: full });
            } else {
              const issues = [];
              if (d.layers.some((l) => /menu/.test(l.sel))) issues.push('o menu continuou aberto depois de escolher o item');
              if (d.errors.length) issues.push(`erro de console: ${d.errors[0]}`);
              if (!sn.focusInEditor && !sn.focusIsBody && !/^(input|textarea|select|div.(htxt|ftxt))/.test(sn.focus)) issues.push(`foco foi para ${sn.focus}`);
              if (sn.focusIsBody && !d.base.focusIsBody) issues.push('foco perdido (body)');
              a.record({ id: `item:${c.tab}:${c.menu}:${it.i}`, group, label: `${label(c)} > ${it.text}`, open: true, issues, errors: d.errors, notes: ['item de ação'] });
            }
            tested++;
          }
        } else if (c.act) {
          if (SKIP_ACT.test(c.act)) { a.record({ id: `act:${c.act}`, group, label: `${label(c)} (não executado: sai do modo/janela externa)`, open: true, issues: [] }); continue; }
          if (c.act === 'navOpen' || c.act === 'find') continue; // painel de navegação: bloco próprio
          if (c.act === 'claudeNew' || c.act === 'claudeOpen' || /^claude/.test(c.act)) continue; // painel do Claude: bloco próprio
          const d = await a.detect({ ...base, id: `act:${c.act}`, open: base.open });
          if (d.layers.length && !d.layers.every((l) => /menu/.test(l.sel))) {
            const dlg = d.layers.some((l) => /overlay|dialog/.test(l.sel));
            const key = d.layers.map((l) => l.text).join('|');
            const full = !seenDialogs.has(key); seenDialogs.add(key);
            await a.probe({ ...base, id: `act:${c.act}`, label: `${label(c)} (${dlg ? 'diálogo' : 'camada'})`, exits: full ? ['esc', 'x', 'cancel'] : ['esc'], outside: 'stay', trap: dlg && full });
          } else await a.action({ ...base, id: `act:${c.act}`, label: label(c) });
        }
      }

      // ============ 3) cabeçalho ============
      for (const [act, lab] of [['undo', 'Desfazer'], ['redo', 'Refazer']]) await a.action({ id: `head:${act}`, group: 'Cabeçalho', label: lab, open: clickSel(`#titlebar [data-act="${act}"]`) });
      await a.probe({ id: 'head:presentMenu', group: 'Cabeçalho', label: 'Apresentar > opções (menu)', invoker: '[data-act="presentMenu"]', open: clickSel('[data-act="presentMenu"]'), exits: ['esc', 'outside', 'toggle'], arrows: true });
      await a.probe({ id: 'head:cmdOpen', group: 'Cabeçalho', label: 'Buscar comandos (campo)', invoker: '#cmdOpen', open: clickSel('#cmdOpen'), exits: ['esc', 'outside', 'toggle'], trap: false });
      await a.action({ id: 'head:autosave', group: 'Cabeçalho', label: 'Salvar sozinho (alternar)', open: clickSel('#autosave'), noTyping: true });
      await a.action({ id: 'head:autosave2', group: 'Cabeçalho', label: 'Salvar sozinho (voltar)', open: clickSel('#autosave'), noTyping: true });
      // renomear o documento: Enter confirma e devolve o foco ao texto; Esc cancela
      {
        const issues = [];
        await a.ensureClean();
        await run(`document.getElementById('doctitle').focus(); true`); await wait(100);
        await a.type('X'); await a.key('Escape'); await wait(150);
        const s1 = await a.snapshot();
        const nm = await run(`document.getElementById('doctitle').textContent`);
        if (!s1.focusInEditor) issues.push(`Esc no nome do documento não devolveu o foco ao editor (${s1.focus})`);
        if (/X$/.test(nm)) issues.push('Esc no nome do documento não cancelou a edição');
        a.record({ id: 'head:doctitle', group: 'Cabeçalho', label: 'Nome do documento (Esc)', open: true, focus: s1.focusInEditor, issues });
      }

      // ============ 4) Arquivo (gaveta) ============
      const bsOpen = () => run(`!document.getElementById('backstage').hidden`);
      await a.probe({ id: 'file:drawer', group: 'Arquivo', label: 'Gaveta Arquivo', invoker: '#tabs [data-tab="file"]', isOpen: `!document.getElementById('backstage').hidden`, layer: '#backstage', open: clickSel('#tabs [data-tab="file"]'),
        exits: ['esc', 'x', { name: 'outside', fn: async (aa) => { const w = await aa.run(`document.querySelector('.bs-drawer').getBoundingClientRect().right`); await aa.mouseAt(w + 60, 400); } }], x: '[data-act="closeBackstage"]', outside: 'close', trap: true,
 });
      const panes = await run(`[...document.querySelectorAll('.bs-nav [data-bs]')].map((b) => ({ bs: b.dataset.bs, text: b.textContent.trim() }))`);
      for (const p of panes) {
        const issues = [];
        await a.ensureClean();
        await a.click('#tabs [data-tab="file"]'); await wait(200);
        await a.click(`.bs-nav [data-bs="${p.bs}"]`); await wait(250);
        const ok = await run(`document.getElementById('bsContent').children.length > 0 && document.querySelector('.bs-nav [data-bs="${p.bs}"]').classList.contains('active')`);
        if (!ok) issues.push('a tela não mostrou conteúdo/marcação');
        await a.key('Escape'); await wait(200);
        const closed = !(await bsOpen());
        if (!closed) issues.push('Esc não fechou o Arquivo na tela ' + p.text);
        const s = await a.snapshot();
        if (!s.focusInEditor) issues.push(`foco não voltou ao editor (${s.focus})`);
        // voltar pelo botão da gaveta
        await a.click('#tabs [data-tab="file"]'); await wait(200);
        await a.click(`.bs-nav [data-bs="${p.bs}"]`); await wait(200);
        await a.click('.bs-back'); await wait(200);
        if (await bsOpen()) issues.push('o botão Voltar/X não fechou o Arquivo na tela ' + p.text);
        await a.ensureClean();
        a.record({ id: `file:${p.bs}`, group: 'Arquivo', label: `Arquivo > ${p.text}`, open: ok, exits: { esc: closed, x: !issues.some((i) => /Voltar/.test(i)) }, focus: s.focusInEditor, issues });
      }
      // itens de ação da gaveta: Paleta de cores (diálogo)
      await a.probe({ id: 'file:cores', group: 'Arquivo', label: 'Rail > Cores (paleta)', invoker: '.rail-pal', open: clickSel('.rail-pal'), exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true });

      // ============ 5) paleta de comandos Ctrl+K ============
      await a.probe({ id: 'pal:ctrlk', group: 'Paleta', label: 'Ctrl+K', open: async (aa) => aa.key('k', ['ctrl']), toggle: async (aa) => aa.key('k', ['ctrl']),
        exits: ['esc', 'outside', 'toggle'], isOpen: `!!document.querySelector('.cmdk:not([hidden])')`, layer: '.cmdk', trap: false });
      await a.probe({ id: 'pal:setas', group: 'Paleta', label: 'Ctrl+K: setas e Tab', open: async (aa) => { await aa.key('k', ['ctrl']); await wait(150); await aa.key('Down'); await aa.key('Down'); await aa.key('Tab'); await aa.key('Up'); }, exits: ['esc'], isOpen: `!!document.querySelector('.cmdk:not([hidden])')` });
      // palette -> comando -> diálogo -> Esc (foco volta ao editor)
      await a.probe({ id: 'pal:cmd-dialogo', group: 'Aninhados', label: 'Ctrl+K > Janela de Parágrafo (diálogo) > Esc/X/Cancelar', open: async (aa) => { await aa.key('k', ['ctrl']); await wait(150); await aa.type('janela de paragrafo'); await wait(150); await aa.key('Enter'); await wait(500); }, exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true });
      await a.probe({ id: 'pal:cmd-menu', group: 'Aninhados', label: 'Ctrl+K > Estilo do parágrafo (menu) > Esc/fora', open: async (aa) => { await aa.key('k', ['ctrl']); await wait(150); await aa.type('estilo do paragrafo'); await wait(150); await aa.key('Enter'); await wait(500); }, exits: ['esc', 'outside'] });
      // paleta: pesquisar texto no documento
      {
        const issues = [];
        await a.ensureClean();
        await a.key('k', ['ctrl']); await wait(150);
        await a.type('Texto'); await wait(150);
        const n = await run(`document.querySelectorAll('.cmdk-it').length`);
        if (!n) issues.push('a paleta não listou resultados');
        await a.key('Escape'); await wait(150);
        const s = await a.snapshot();
        if (!s.focusInEditor) issues.push(`depois de Esc na paleta o foco não voltou ao editor (${s.focus})`);
        a.record({ id: 'pal:busca', group: 'Paleta', label: 'Ctrl+K: digitar e Esc', open: n > 0, focus: s.focusInEditor, issues });
      }

      // ============ 6) painéis laterais ============
      await a.probe({ id: 'panel:nav', group: 'Painéis', label: 'Painel de navegação (Navegação)', invoker: '[data-act="navOpen"]', isOpen: `!document.getElementById('navpane').hidden`,
        setup: goTab('refs'), open: clickSel('[data-act="navOpen"]'), toggle: clickSel('[data-act="navOpen"]'),
        exits: [{ name: 'esc', fn: async (aa) => { await aa.run(`document.getElementById('npSearch').focus(); true`); await aa.key('Escape'); await aa.key('Escape'); } }, 'x', 'toggle'], x: '[data-act="closeNav"]' });
      await a.probe({ id: 'panel:find', group: 'Painéis', label: 'Localizar (Ctrl+L)', isOpen: `!document.getElementById('navpane').hidden`,
        open: async (aa) => aa.key('l', ['ctrl']), exits: ['x', { name: 'esc', fn: async (aa) => { await aa.key('Escape'); await aa.key('Escape'); } }], x: '[data-act="closeNav"]' });
      await a.probe({ id: 'panel:claude', group: 'Painéis', label: 'Painel do Claude', invoker: '[data-act="claudeToggle"]', setup: goTab('text'),
        isOpen: `(() => { const p = document.getElementById('claudePane'); return !!p && !p.hidden && p.getClientRects().length > 0; })()`,
        open: clickSel('[data-act="claudeToggle"]'), toggle: clickSel('[data-act="claudeToggle"]'),
        exits: ['toggle', { name: 'esc', fn: async (aa) => { await aa.run(`document.querySelector('#claudePane textarea').focus(); true`); await aa.key('Escape'); } }, 'x'], x: '#claudePane [data-cl="close"]' });
      await a.probe({ id: 'panel:library', group: 'Painéis', label: 'Painel da Biblioteca', invoker: '.rail-lib', setup: goTab('text'),
        isOpen: `(() => { const p = document.getElementById('libpanel'); return !!p && !p.hidden && p.getClientRects().length > 0; })()`,
        open: clickSel('.rail-lib'),
        exits: ['toggle', 'esc', 'x'], x: '.lb-close' });

      // ============ 7) barra de status ============
      await a.probe({ id: 'status:words', group: 'Barra de status', label: 'Contagem de palavras (clique)', invoker: '#sbWords', open: clickSel('#sbWords'), exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true });
      await a.probe({ id: 'status:page', group: 'Barra de status', label: 'Número da página (Ir para)', invoker: '#sbPage', open: clickSel('#sbPage'), exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true });
      await a.probe({ id: 'status:zoom', group: 'Barra de status', label: 'Zoom (clique no %)', invoker: '#zoomPct', open: clickSel('#zoomPct'), exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true });
      for (const act of ['zoomOut', 'zoomIn', 'printLayout', 'webLayout', 'printLayout']) await a.action({ id: `status:${act}`, group: 'Barra de status', label: act, open: clickSel(`#statusbar [data-act="${act}"]`) });

      // ============ 8) aninhados ============
      {
        const issues = [];
        await a.ensureClean();
        await a.click('#tabs [data-tab="refs"]'); await wait(80); await a.click('[data-act="navOpen"]'); await wait(150);
        await a.click('#sbWords'); await wait(250);
        const d1 = await a.snapshot();
        if (!d1.layers.length) issues.push('o diálogo não abriu com o painel aberto');
        await a.key('Escape'); await wait(200);
        const d2 = await a.snapshot();
        const navStill = await run(`!document.getElementById('navpane').hidden`);
        if (d2.layers.length) issues.push('Esc não fechou o diálogo');
        if (!navStill) issues.push('Esc fechou o painel lateral junto com o diálogo');
        await run(`document.getElementById('navpane').hidden || document.querySelector('[data-act="closeNav"]').click(); true`);
        a.record({ id: 'nest:painel-dialogo', group: 'Aninhados', label: 'Painel de navegação aberto + diálogo (Esc fecha só o diálogo)', open: d1.layers.length > 0, focus: d2.focusInEditor || !d2.focusIsBody, issues });
      }
      await a.nested({ id: 'nest:arquivo-cores', group: 'Aninhados', label: 'Arquivo > Paleta de cores (diálogo por cima): 1º Esc fecha só o diálogo, 2º fecha a gaveta', trap: true,
        bottom: async (aa) => { await aa.click('#tabs [data-tab="file"]'); await wait(250); },
        top: async (aa) => { await aa.run(`([...document.querySelectorAll('.bs-nav button')].find((b) => /Paleta de cores/.test(b.textContent))).click(); true`); await wait(300); } });

      // ============ 9) janela estreita: botão "Mais" (comandos que não cabem) ============
      win.setSize(980, 800); await wait(900);
      for (const t of tabs) {
        const group = t.name;
        await a.click(`#tabs [data-tab="${t.tab}"]`); await wait(250);
        const more = await run(`(() => { const m = document.querySelector('.more-btn'); return !!m && !m.hidden && m.getClientRects().length > 0; })()`);
        if (!more) continue;
        const items = await run(`[...document.querySelectorAll('.more-pop [data-act], .more-pop [data-menu]')].map((e, i) => { e.dataset.mid = 'm' + i; return { mid: 'm' + i, act: e.dataset.act || '', menu: e.dataset.menu || '', title: (e.title || e.textContent || '').trim().slice(0, 40) }; })`);
        const base = { group: group + ' (Mais)', setup: goTab(t.tab), invoker: '.more-btn' };
        await a.probe({ ...base, id: `more:${t.tab}`, label: `Mais — ${group}`, open: clickSel('.more-btn'), exits: ['esc', 'outside', 'toggle'], arrows: false,
          isOpen: `!!document.querySelector('.more-pop:not([hidden])')` });
        for (const it of items) {
          const name = (it.title || it.act || it.menu).replace(/\s*\(.*$/, '');
          if (SKIP_ACT.test(it.act) || /^claude|^(navOpen|find)$/.test(it.act)) continue;
          const open = async (aa) => { await aa.click('.more-btn'); await wait(150); await aa.click(`.more-pop [data-mid="${it.mid}"]`); await wait(60); };
          // os data-mid precisam existir de novo depois de cada relayout
          const open2 = async (aa) => { await aa.run(`[...document.querySelectorAll('.more-pop [data-act], .more-pop [data-menu]')].forEach((e, i) => { e.dataset.mid = 'm' + i; }); true`); await aa.click('.more-btn'); await wait(150); await aa.run(`[...document.querySelectorAll('.more-pop [data-act], .more-pop [data-menu]')].forEach((e, i) => { e.dataset.mid = 'm' + i; }); true`); await aa.click(`.more-pop [data-mid="${it.mid}"]`); await wait(60); };
          void open;
          if (it.menu) {
            await a.probe({ ...base, id: `more:${t.tab}:${it.menu}`, label: `Mais > ${name} (menu): Esc/fora fecham o menu e a lista`, exits: ['esc', 'outside'], noFocusCheck: false,
              open: async (aa) => { await aa.click('.more-btn'); await wait(150); await aa.run(`[...document.querySelectorAll('.more-pop [data-act], .more-pop [data-menu]')].forEach((e, i) => { e.dataset.mid = 'm' + i; }); true`); await aa.click(`.more-pop [data-mid="${it.mid}"]`); await wait(60); } });
          } else {
            const d = await a.detect({ ...base, id: `more:${t.tab}:${it.act}`, open: open2 });
            if (d.layers.some((l) => /overlay|dialog/.test(l.sel))) await a.probe({ ...base, id: `more:${t.tab}:${it.act}`, label: `Mais > ${name} (diálogo)`, open: open2, exits: ['esc', 'x', 'cancel'], outside: 'stay' });
            else {
              const issues = [];
              if (d.errors.length) issues.push(`erro de console: ${d.errors[0]}`);
              if (d.layers.some((l) => /more-pop/.test(l.sel))) issues.push('a lista "Mais" continuou aberta depois de executar o comando');
              a.record({ id: `more:${t.tab}:${it.act}`, group: group + ' (Mais)', label: `Mais > ${name}`, open: true, issues, notes: ['ação direta'] });
            }
          }
        }
      }
      win.setSize(1500, 950); await wait(500);

      await a.finish();
    } catch (e) { console.error('FALHOU', e); try { a.write(); } catch { /* ok */ } process.exit(1); }
  });
};
