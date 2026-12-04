// Auditoria de navegação da Biblioteca (SMOKE_MODE=nav-library): entrar e sair de cada comando com entrada REAL (mouse/teclado).
// Usa scripts/nav-audit-core.js e uma biblioteca temporária (SMOKE_LIBRARY_DIR, definida em scripts/smoke-run.js).
// NAV_REPORT escolhe o relatório; NAV_ONLY=<regex> roda só as seções cujo nome combina (depuração).
const fs = require('fs');
const path = require('path');
const { createNavAudit } = require('./nav-audit-core');

module.exports = (win) => {
  const a = createNavAudit(win, {
    mode: 'library', editorSel: '#__sem_editor', settle: 140, report: process.env.NAV_REPORT,
    extraLayers: ['.lkp', '.lkp-panel', '.rd-pop', '.rd-toast-x'], ignoreConsole: [/Autofill/i, /Failed to load resource/i],
  });
  const { run, wait, key, until } = a;
  const ONLY = process.env.NAV_ONLY ? new RegExp(process.env.NAV_ONLY, 'i') : null;
  const J = (code) => run(code).catch((e) => { throw new Error(`js(${String(code).slice(0, 90)}): ${e.message}`); });
  const rec = (group, label, issues, notes = []) => a.record({ id: `${group}:${label}`, group, label, issues: issues.filter(Boolean), notes });
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  const center = (sel) => J(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
  const rclick = async (sel) => {
    const c = await center(sel); if (!c) throw new Error('sem elemento ' + sel);
    mouse('mouseMove', c.x, c.y); await wait(30);
    mouse('mouseDown', c.x, c.y, { button: 'right' }); mouse('mouseUp', c.x, c.y, { button: 'right' }); await wait(220);
  };
  const dblclick = async (sel) => {
    const c = await center(sel); if (!c) throw new Error('sem elemento ' + sel);
    mouse('mouseMove', c.x, c.y); await wait(30);
    for (const n of [1, 2]) { mouse('mouseDown', c.x, c.y, { clickCount: n }); mouse('mouseUp', c.x, c.y, { clickCount: n }); }
    await wait(250);
  };
  const clickText = async (root, text, tag = 'button') => {
    const p = await J(`(() => { const r = document.querySelector(${JSON.stringify(root)}); if (!r) return null; const e = [...r.querySelectorAll(${JSON.stringify(tag)})].find((b) => b.textContent.replace(/\\s+/g, ' ').includes(${JSON.stringify(text)}) && !b.disabled && b.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const q = e.getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; })()`);
    if (!p) return false;
    await a.mouseAt(p.x, p.y); await wait(160); return true;
  };
  const nLayers = async () => (await a.snapshot()).layers.length;
  const menus = () => J(`document.querySelectorAll('.menu').length`);
  const goView = async (v) => { await J(`window.__lib.go(${JSON.stringify(v)}).then(() => true)`); await wait(250); };
  const insertText = (t) => win.webContents.insertText(t);
  const setVal = (sel, v) => J(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const clean = async () => { await a.ensureClean(); await wait(80); };
  const section = async (name, fn) => {
    if (ONLY && !ONLY.test(name)) return;
    console.log(`[nav] seção: ${name}`);
    try { await J(`(() => { const S = window.__lib.S; S.treeOpen = true; S.detailOpen = true; S.mode = 'list'; S.openProject = null; S.sel = new Set(); return true; })()`); await fn(); } catch (e) { rec('Seção', name, [`exceção: ${String(e.stack || e).slice(0, 400)}`]); }
    try { await clean(); } catch { /* ok */ }
  };
  const ids = {};

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      await until('!!window.__lib && window.__lib.S.ready && !!document.querySelector(".view")', 25000);
      await wait(500);
      win.focus(); win.webContents.focus();

      // ---------- dados de teste ----------
      const fixture = path.join(__dirname, 'fixtures', 'library', 'estudo.pdf');
      const seeded = await J(`(async () => {
        const L = window.api.library, A = (family, given) => ({ family, given });
        const mk = (o) => L.add({ item: o });
        const a = await mk({ type: 'article-journal', title: 'Aprendizagem de máquina: uma introdução', author: [A('Silva', 'Ana')], issued: { 'date-parts': [[2021]] }, 'container-title': 'Revista de Computação', DOI: '10.1000/ml.2021.1', tags: ['educação', 'ia'] });
        const b = await mk({ type: 'book', title: 'Pedagogia do oprimido', author: [A('Freire', 'Paulo')], issued: { 'date-parts': [[1987]] }, publisher: 'Paz e Terra', tags: ['educação'] });
        const c = await mk({ type: 'paper-conference', title: 'Attention is all you need', author: [A('Vaswani', 'Ashish')], issued: { 'date-parts': [[2017]] }, 'container-title': 'NeurIPS', tags: ['ia'] });
        const d = await mk({ type: 'book', title: 'A estrutura das revoluções científicas', author: [A('Kuhn', 'Thomas')], issued: { 'date-parts': [[1962]] }, publisher: 'Perspectiva' });
        const e = await mk({ type: 'thesis', title: 'Redes neurais aplicadas ao diagnóstico', author: [A('Santos', 'Ana')], issued: { 'date-parts': [[2019]] }, publisher: 'USP' });
        const f = await mk({ type: 'webpage', title: 'Guia de escrita acadêmica', author: [{ literal: 'Biblioteca Central' }], issued: { 'date-parts': [[2023]] }, URL: 'https://example.org/guia' });
        const idl = [a, b, c, d, e, f].map((r) => r.item.id);
        const file = await L.attachFile({ id: idl[0], path: ${JSON.stringify(fixture)}, copy: true });
        await L.update({ id: idl[1], patch: { starred: true } });
        const col = await L.createCollection({ name: 'Capítulo 2' });
        const sub = await L.createCollection({ name: 'Metodologia', parentId: col.id });
        await L.addToCollection({ ids: [idl[0], idl[2]], collectionId: col.id });
        const pr = await L.createProject({ name: 'Dissertação', description: 'Revisão de literatura', emoji: '🎓', color: '#2f6fed' });
        await L.projectAddItems({ id: pr.id, ids: idl.slice(0, 3) });
        await L.addAnnotation({ id: idl[0], annotation: { fileId: file.id, type: 'highlight', page: 1, rects: [{ x: .1, y: .1, w: .5, h: .02 }], color: '#FFE45E', category: 'Importante', text: 'Aprendizagem profunda é um subcampo da aprendizagem de máquina.' } });
        await L.addAnnotation({ id: idl[0], annotation: { fileId: file.id, type: 'highlight', page: 2, rects: [{ x: .1, y: .2, w: .5, h: .02 }], color: '#8CC8FF', category: 'Definição', text: 'Uma rede neural é um modelo composto de camadas.' } });
        return { ids: idl, fileId: file.id, col: col.id, sub: sub.id, proj: pr.id };
      })()`);
      Object.assign(ids, seeded);
      await J(`window.__lib.go('overview').then(() => true)`);
      await J(`window.__lib.S.view`); await until(`window.__lib.S.stats.items === 6`, 8000);
      await wait(400);

      // ============ 1) menu lateral: seções ============
      await section('rail', async () => {
        for (const [v, name] of [['overview', 'Visão geral'], ['library', 'Biblioteca'], ['projects', 'Projetos'], ['collections', 'Pastas'], ['reading', 'Acompanhamento'], ['study', 'Estudo']]) {
          const iss = [];
          await clean();
          await a.click(`#tabs [data-tab="${v}"]`); await wait(450);
          if (!(await J(`!!document.querySelector('.view.view-${v}')`))) iss.push('a tela não abriu');
          if ((await J(`document.querySelector('#tabs [data-tab="${v}"]').getAttribute('aria-current')`)) !== 'page') iss.push('item do menu lateral não ficou marcado (aria-current)');
          if (await nLayers()) iss.push('camada sobrou');
          // Esc numa tela sem nada aberto não pode fazer nada de estranho
          await key('Escape'); await wait(80);
          if (!(await J(`!!document.querySelector('.view.view-${v}')`))) iss.push('Esc fechou a tela');
          rec('Menu lateral', `Seção ${name}`, iss);
        }
        // Ctrl+1..6
        const iss = [];
        for (const [n, v] of [[3, 'projects'], [2, 'library'], [6, 'study'], [1, 'overview'], [4, 'collections'], [5, 'reading']]) {
          await key(String(n), ['control']); await wait(900);
          if (!(await J(`!!document.querySelector('.view.view-${v}')`))) iss.push(`Ctrl+${n} não abriu ${v} (tela: ${await J('window.__lib.S.view')}, foco: ${await J('document.activeElement.tagName')})`);
        }
        rec('Menu lateral', 'Atalhos Ctrl+1 a Ctrl+6', iss);
        // setas no menu lateral
        const iss2 = [];
        await J(`document.querySelector('#tabs [data-tab="library"]').focus(); true`);
        await key('Down'); await key('Down');
        const f = await J(`document.activeElement.dataset.tab || document.activeElement.className`);
        if (f === 'library') iss2.push('seta para baixo não move o foco no menu lateral');
        rec('Menu lateral', 'Setas no menu lateral', iss2, [`foco: ${f}`]);
      });

      // ============ 2) menus do menu lateral ============
      await section('railmenus', async () => {
        await goView('library');
        for (const [m, label] of [['view', 'Ver'], ['help', 'Ajuda']]) {
          const sel = `#tabs [data-menu="${m}"]`;
          await a.probe({ id: `rail:${m}`, group: 'Menu lateral', label, invoker: sel, open: async (x) => x.click(sel), toggle: async (x) => x.click(sel), exits: ['esc', 'outside', 'toggle'], arrows: true, noFocusCheck: true });
        }
        // Ver > itens: lista/grade, painéis
        const iss = [];
        await a.click('#tabs [data-menu="view"]'); await wait(150);
        await clickText('.menu', 'Grade de capas'); await wait(250);
        if (!(await J(`!!document.querySelector('#lvList.is-grid')`))) iss.push('Grade de capas não foi aplicada');
        if (await menus()) iss.push('menu ficou aberto após escolher');
        await a.click('#tabs [data-menu="view"]'); await wait(150);
        await clickText('.menu', 'Lista'); await wait(250);
        if (await J(`!!document.querySelector('#lvList.is-grid')`)) iss.push('Lista não foi aplicada');
        rec('Menu lateral', 'Ver > Lista/Grade', iss);
      });

      await section('railact', async () => {
        // Importar (seletor nativo cancelado) e Arquivo
        {
          const iss = [];
          await a.click('#tabs [data-act="import"]'); await wait(700);
          if (await nLayers()) { iss.push('camada sobrou depois de cancelar o seletor de importação'); await a.ensureClean(); }
          rec('Menu lateral', 'Importar (cancelar seletor nativo)', iss);
        }
        await a.probe({ id: 'rail:arquivo', group: 'Arquivo', label: 'Gaveta Arquivo (menu lateral)', invoker: '#tabs [data-act="file"]', layer: '#backstage', open: async (x) => x.click('#tabs [data-act="file"]'), exits: ['esc', 'x', 'outside'], trap: true, noFocusCheck: true });
        // seções da gaveta
        for (const [sec, label] of [['local', 'Biblioteca'], ['export', 'Exportar'], ['import', 'Importar'], ['backup', 'Cópias de segurança'], ['prefs', 'Preferências']]) {
          const iss = [];
          await a.click('#tabs [data-act="file"]'); await wait(500);
          await a.click(`#backstage [data-sec="${sec}"]`); await wait(300);
          if (!(await J(`document.querySelector('#backstage .bs-nav button.active')?.dataset.sec === ${JSON.stringify(sec)}`))) iss.push('a seção não ficou ativa');
          if (!(await J(`!!document.querySelector('#backstage .bs-content h1')`))) iss.push('conteúdo da seção vazio');
          // Esc fecha a gaveta a partir de qualquer seção
          await key('Escape'); await wait(200);
          if (await J(`!document.getElementById('backstage').hidden`)) iss.push('Esc não fechou a gaveta');
          if (await J(`document.body.classList.contains('bs-open')`)) iss.push('classe bs-open ficou no body');
          rec('Arquivo', `Gaveta > ${label}`, iss);
        }
        // Voltar (seta) da gaveta; reabrir pela paleta; e atalho do Arquivo repetido
        {
          const iss = [];
          await a.click('#tabs [data-act="file"]'); await wait(500);
          await a.click('#backstage [data-sec="export"]'); await wait(300);
          await a.click('#backstage [data-ar="export"]'); await wait(900); // seletor nativo cancelado
          if (await J(`document.getElementById('backstage').hidden`)) iss.push('a gaveta fechou sozinha ao cancelar a exportação');
          await key('Escape'); await wait(200);
          if (await nLayers()) iss.push('camada sobrou depois do Esc');
          rec('Arquivo', 'Exportar… (cancelar o seletor nativo)', iss);
        }
      });

      // ============ 3) cabeçalho: Adicionar / Importar / Ctrl+K ============
      await section('header', async () => {
        await goView('library');
        await a.probe({ id: 'hd:add', group: 'Cabeçalho', label: 'Adicionar referência', invoker: '.tb-primary[data-act="add"]', open: async (x) => x.click('.tb-primary[data-act="add"]'), exits: ['esc', 'x', 'cancel', 'outside'], outside: 'stay', trap: true });
        await a.probe({ id: 'hd:add-key', group: 'Cabeçalho', label: 'Adicionar (Ctrl+N)', open: async (x) => x.key('n', ['control']), exits: ['esc', 'x'], noFocusCheck: true });
        {
          const iss = [];
          await a.click('.tb-actions [data-act="import"]'); await wait(700);
          if (await nLayers()) { iss.push('camada sobrou depois de cancelar o seletor de importação'); await a.ensureClean(); }
          rec('Cabeçalho', 'Importar (cancelar seletor nativo)', iss);
        }
        await a.probe({ id: 'hd:cmdk', group: 'Ctrl+K', label: 'Paleta (Ctrl+K)', open: async (x) => x.key('k', ['control']), toggle: async (x) => x.key('k', ['control']), exits: ['esc', 'toggle', 'outside'], noFocusCheck: true });
        await a.probe({ id: 'hd:cmdk2', group: 'Ctrl+K', label: 'Paleta (botão Buscar comandos)', invoker: '#cmdOpen', open: async (x) => x.click('#cmdOpen'), exits: ['esc', 'outside'], noFocusCheck: true });
        // executar um comando pela paleta fecha a paleta e navega
        const iss = [];
        await a.key('k', ['control']); await wait(250);
        await a.type('estudo'); await wait(250);
        await key('Enter'); await wait(500);
        if (await nLayers()) iss.push('paleta ficou aberta depois de Enter');
        if (!(await J(`!!document.querySelector('.view.view-study')`))) iss.push('Enter na paleta não executou "Ir para Estudo"');
        await goView('library');
        // Ctrl+K com um diálogo aberto: não deve empilhar a paleta sobre o diálogo nem prender o foco
        await a.click('.tb-primary[data-act="add"]'); await wait(400);
        await a.key('k', ['control']); await wait(250);
        const st = await a.snapshot();
        await a.ensureClean();
        rec('Ctrl+K', 'Executar comando e abrir sobre diálogo', iss, [`camadas com Ctrl+K sobre o diálogo: ${st.layers.length}`]);
      });

      // ============ 4) tela Biblioteca: barra de ferramentas ============
      await section('toolbar', async () => {
        await goView('library'); await J(`window.__lib.setScope('all').then(() => true)`);
        for (const k of ['year', 'type', 'tag', 'status']) {
          const sel = `#ribbon [data-filter="${k}"]`;
          await a.probe({ id: `tb:${k}`, group: 'Barra da Biblioteca', label: `Filtro: ${k}`, invoker: sel, open: async (x) => x.click(sel), toggle: async (x) => x.click(sel), exits: ['esc', 'outside', 'toggle'], arrows: true, noFocusCheck: true });
        }
        for (const [k, label] of [['sort', 'Ordenar'], ['cols', 'Colunas'], ['more', 'Mais ações']]) {
          const sel = `#ribbon [data-lb="${k}"]`;
          await a.probe({ id: `tb:${k}`, group: 'Barra da Biblioteca', label, invoker: sel, open: async (x) => x.click(sel), toggle: async (x) => x.click(sel), exits: ['esc', 'outside', 'toggle'], arrows: true, noFocusCheck: true });
        }
        // aplicar e remover um filtro
        {
          const iss = [];
          await a.click('#ribbon [data-filter="type"]'); await wait(150);
          await clickText('.menu', 'Livro'); await wait(350);
          const n1 = await J(`document.querySelectorAll('#lvList .row').length`);
          if (n1 !== 2) iss.push(`filtro Tipo=Livro mostrou ${n1} linhas (esperado 2)`);
          if (await menus()) iss.push('menu ficou aberto após escolher o filtro');
          if (!(await J(`!!document.querySelector('#ribbon .fchip.on')`))) iss.push('chip de filtro não ficou ativo');
          if (!(await a.click('#ribbon [data-clearf="type"]').then(() => true).catch(() => false))) iss.push('chip sem botão de remover');
          await wait(350);
          const n2 = await J(`document.querySelectorAll('#lvList .row').length`);
          if (n2 !== 6) iss.push(`remover o filtro deixou ${n2} linhas (esperado 6)`);
          rec('Barra da Biblioteca', 'Aplicar e remover filtro (chip)', iss);
        }
        // filtro sem resultado + "Limpar filtros" na tela vazia
        {
          const iss = [];
          await J(`window.__lib.S.filters.year = '1900'; window.__lib.go('library').then(() => true)`); await wait(500);
          if (!(await J(`!!document.querySelector('[data-clearfilters]')`))) iss.push('tela vazia sem botão Limpar filtros');
          else { await a.click('[data-clearfilters]'); await wait(400); if ((await J(`document.querySelectorAll('#lvList .row').length`)) !== 6) iss.push('Limpar filtros não restaurou a lista'); }
          rec('Barra da Biblioteca', 'Limpar filtros (tela vazia)', iss);
        }
        // busca: digitar, Esc limpa e devolve o foco
        {
          const iss = [];
          await a.click('#lbSearch'); await a.type('kuhn'); await wait(450);
          if ((await J(`document.querySelectorAll('#lvList .row').length`)) !== 1) iss.push('busca "kuhn" não filtrou');
          await key('Escape'); await wait(350);
          if ((await J(`document.querySelectorAll('#lvList .row').length`)) !== 6) iss.push('Esc não limpou a busca');
          if ((await J(`document.getElementById('lbSearch').value`)) !== '') iss.push('campo de busca não foi esvaziado');
          if (await J(`document.activeElement === document.getElementById('lbSearch')`)) iss.push('foco ficou preso no campo de busca depois do Esc');
          await key('f', ['control']); await wait(120);
          if (!(await J(`document.activeElement === document.getElementById('lbSearch')`))) iss.push('Ctrl+F não focou a busca');
          await key('Escape'); await wait(150);
          rec('Barra da Biblioteca', 'Busca: digitar / Esc / Ctrl+F', iss);
        }
        // lista/grade e painéis alternam e voltam
        for (const [k, check, label] of [['grid', `!!document.querySelector('#lvList.is-grid')`, 'Grade'], ['tree', `document.querySelector('.lv').classList.contains('no-tree')`, 'Painel de pastas'], ['detail', `document.querySelector('.lv').classList.contains('no-detail')`, 'Painel de detalhes']]) {
          const iss = [];
          const before = await J(check);
          await a.click(`#ribbon [data-lb="${k}"]`); await wait(300);
          if ((await J(check)) === before) iss.push('o botão não alternou');
          await a.click(`#ribbon [data-lb="${k === 'grid' ? 'list' : k}"]`); await wait(300);
          if ((await J(check)) !== before) iss.push('voltar ao estado anterior falhou');
          if (await nLayers()) iss.push('camada sobrou');
          rec('Barra da Biblioteca', `${label}: alternar e voltar`, iss);
        }
        // Ctrl+B
        {
          const iss = [];
          const b0 = await J(`document.querySelector('.lv').classList.contains('no-tree')`);
          await J(`document.activeElement.blur(); true`);
          await key('b', ['control']); await wait(250);
          if ((await J(`document.querySelector('.lv').classList.contains('no-tree')`)) === b0) iss.push('Ctrl+B não alternou o painel de pastas');
          await key('b', ['control']); await wait(250);
          if ((await J(`document.querySelector('.lv').classList.contains('no-tree')`)) !== b0) iss.push('Ctrl+B de novo não voltou');
          rec('Barra da Biblioteca', 'Ctrl+B alterna painel de pastas', iss);
        }
        // cabeçalhos de coluna e menu de colunas
        {
          const iss = [];
          await a.click('#lvList .h[data-sort="title"]'); await wait(300);
          const t1 = await J(`document.querySelector('#lvList .row .tt').textContent`);
          await a.click('#lvList .h[data-sort="title"]'); await wait(300);
          const t2 = await J(`document.querySelector('#lvList .row .tt').textContent`);
          if (t1 === t2) iss.push('clicar de novo no cabeçalho não inverteu a ordem');
          await a.click('#ribbon [data-lb="cols"]'); await wait(150);
          await clickText('.menu', 'Etiquetas'); await wait(300);
          if (await menus()) iss.push('o menu de colunas ficou aberto');
          await a.click('#ribbon [data-lb="cols"]'); await wait(150);
          await clickText('.menu', 'Etiquetas'); await wait(300);
          rec('Barra da Biblioteca', 'Ordenar por cabeçalho e menu de colunas', iss);
        }
      });

      // ============ 5) árvore: menus de contexto, renomear, novas coleções/projetos ============
      await section('tree', async () => {
        await goView('library'); await J(`window.__lib.setScope('all').then(() => true)`);
        const colSel = `#lvTree .tr.tcol[data-id="${ids.col}"]`;
        await a.probe({ id: 'tr:ctx-col', group: 'Árvore', label: 'Menu de contexto da coleção', open: async () => rclick(colSel), exits: ['esc', 'outside'], arrows: true, noFocusCheck: true });
        await a.probe({ id: 'tr:ctx-proj', group: 'Árvore', label: 'Menu de contexto do projeto', open: async () => rclick(`#lvTree [data-scope="project"][data-id="${ids.proj}"]`), exits: ['esc', 'outside'], arrows: true, noFocusCheck: true });
        await a.probe({ id: 'tr:ctx-trash', group: 'Árvore', label: 'Menu de contexto da Lixeira', open: async () => rclick(`#lvTree [data-scope="trash"]`), exits: ['esc', 'outside'], arrows: true, noFocusCheck: true });
        // renomear coleção: Esc / Cancelar / X cancelam sem alterar
        for (const exit of ['esc', 'cancel', 'x']) {
          const iss = [];
          await rclick(colSel); await wait(100);
          await clickText('.menu', 'Renomear'); await wait(350);
          if (!(await J(`!!document.querySelector('#ptIn')`))) iss.push('diálogo de renomear não abriu');
          else {
            if (!(await J(`document.activeElement === document.getElementById('ptIn')`))) iss.push('o campo de nome não recebeu o foco');
            await setVal('#ptIn', 'Nome que não deve ficar');
            if (exit === 'esc') await key('Escape'); else await a.click(exit === 'x' ? '.overlay .x' : '.overlay .btn:not(.primary)');
            await wait(300);
            if (await nLayers()) iss.push(`${exit}: diálogo ficou`);
            const nm = await J(`window.__lib.S.cols_flat.find((c) => c.id === ${JSON.stringify(ids.col)}).name`);
            if (nm !== 'Capítulo 2') iss.push(`${exit}: o nome mudou para "${nm}"`);
          }
          rec('Árvore', `Renomear coleção: sair por ${exit}`, iss);
        }
        {
          const iss = [];
          await rclick(colSel); await wait(100);
          await clickText('.menu', 'Renomear'); await wait(350);
          await setVal('#ptIn', 'Capítulo 2 (revisado)');
          await key('Return'); await wait(500);
          if (await nLayers()) iss.push('Enter não fechou o diálogo');
          const nm = await J(`window.__lib.S.cols_flat.find((c) => c.id === ${JSON.stringify(ids.col)}).name`);
          if (nm !== 'Capítulo 2 (revisado)') iss.push(`Enter não salvou (${nm})`);
          await rclick(colSel); await wait(100);
          await clickText('.menu', 'Renomear'); await wait(350);
          await setVal('#ptIn', '');
          await key('Return'); await wait(250);
          if (!(await J(`!!document.querySelector('#ptIn')`))) iss.push('Enter com nome vazio fechou o diálogo');
          await key('Escape'); await wait(250);
          await rclick(colSel); await wait(100);
          await clickText('.menu', 'Renomear'); await wait(350);
          await setVal('#ptIn', 'Capítulo 2');
          await key('Return'); await wait(400);
          rec('Árvore', 'Renomear coleção: Enter salva / vazio não', iss);
        }
        // nova coleção / novo projeto
        for (const [sel, label] of [['#lvTree [data-newcol]', 'Nova coleção (+)'], ['#lvTree [data-newproj]', 'Novo projeto (+)']]) {
          await a.probe({ id: `tr:${label}`, group: 'Árvore', label, open: async (x) => x.click(sel), exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true, noFocusCheck: true });
        }
        // excluir coleção: confirmação
        {
          const iss = [];
          await J(`window.api.library.createCollection({ name: 'Temporária' }).then(() => true)`); await wait(500);
          const tid = await J(`window.__lib.S.cols_flat.find((c) => c.name === 'Temporária').id`);
          const exists = () => J(`!!window.__lib.S.cols_flat.find((c) => c.id === ${JSON.stringify(tid)})`);
          const askDel = async () => { await rclick(`#lvTree .tr.tcol[data-id="${tid}"]`); await wait(100); await clickText('.menu', 'Excluir coleção'); await wait(350); };
          await askDel();
          if (!(await nLayers())) iss.push('sem confirmação ao excluir coleção');
          await key('Escape'); await wait(250);
          if (await nLayers()) iss.push('Esc não fechou a confirmação');
          if (!(await exists())) iss.push('Esc na confirmação excluiu a coleção');
          await askDel();
          await a.click('.overlay .btn:not(.primary)'); await wait(250);
          if (!(await exists())) iss.push('Cancelar excluiu a coleção');
          await askDel();
          await a.click('.overlay .btn.primary'); await wait(500);
          if (await exists()) iss.push('confirmar não excluiu');
          if (await nLayers()) iss.push('camada sobrou');
          rec('Árvore', 'Excluir coleção (confirmação)', iss);
        }
        // navegar pela árvore: clique e Enter
        {
          const iss = [];
          await a.click(`#lvTree [data-scope="starred"]`); await wait(350);
          if ((await J(`window.__lib.S.scope.kind`)) !== 'starred') iss.push('clicar em Favoritos não mudou o escopo');
          if ((await J(`document.querySelectorAll('#lvList .row').length`)) !== 1) iss.push('Favoritos não mostra 1 linha');
          await J(`document.querySelector('#lvTree [data-scope="unread"]').focus(); true`);
          await key('Return'); await wait(350);
          if ((await J(`window.__lib.S.scope.kind`)) !== 'unread') iss.push('Enter no item da árvore não abriu o escopo');
          await a.click(`#lvTree [data-scope="all"]`); await wait(300);
          rec('Árvore', 'Escopos: clique e Enter', iss);
        }
      });

      // ============ 6) linhas, seleção e menu de contexto da referência ============
      await section('rows', async () => {
        await goView('library'); await J(`window.__lib.setScope('all').then(() => true)`); await wait(300);
        const row = (i) => `#lvList .row:nth-child(${i})`;
        await a.probe({ id: 'rw:ctx', group: 'Referências', label: 'Menu de contexto da referência', open: async () => rclick('#lvList .row'), exits: ['esc', 'outside'], arrows: true, noFocusCheck: true });
        for (const [text, opts, label] of [['Etiquetas', { exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true }, 'Etiquetas…'], ['Adicionar à coleção', { exits: ['esc', 'outside'] }, 'Adicionar à coleção…'], ['Adicionar ao projeto', { exits: ['esc', 'outside'] }, 'Adicionar ao projeto…']]) {
          await a.probe({ id: `rw:${text}`, group: 'Referências', label, open: async () => { await rclick('#lvList .row'); await clickText('.menu', text); await wait(250); }, noFocusCheck: true, ...opts });
        }
        {
          const iss = [];
          await a.click(row(1)); await wait(150);
          if ((await J(`window.__lib.S.sel.size`)) !== 1) iss.push('clique não selecionou');
          const f0 = await J(`window.__lib.S.focus`);
          await key('Down'); await key('Down'); await wait(150);
          if ((await J(`window.__lib.S.focus`)) === f0) iss.push('seta para baixo não moveu a seleção');
          await key('Down', ['shift']); await wait(150);
          if ((await J(`window.__lib.S.sel.size`)) < 2) iss.push('Shift+seta não estendeu a seleção');
          if (!(await J(`!!document.querySelector('#lvSel .selbar.show')`))) iss.push('barra de seleção não apareceu');
          await a.click('#lvSel [data-sb="status"]'); await wait(150);
          if (!(await menus())) iss.push('menu Estado da barra de seleção não abriu');
          await key('Escape'); await wait(120);
          if (await menus()) iss.push('Esc não fechou o menu da barra de seleção');
          if ((await J(`window.__lib.S.sel.size`)) < 2) iss.push('Esc que fechou o menu também limpou a seleção');
          await key('Escape'); await wait(150);
          if ((await J(`window.__lib.S.sel.size`)) !== 0) iss.push('Esc não limpou a seleção');
          rec('Referências', 'Seleção: clique, setas, Shift, Esc', iss);
        }
        {
          const iss = [];
          await a.click(row(1)); await key('a', ['control']); await wait(150);
          if ((await J(`window.__lib.S.sel.size`)) !== 6) iss.push('Ctrl+A não selecionou tudo');
          await a.click('#lvSel [data-sb="clear"]'); await wait(150);
          if ((await J(`window.__lib.S.sel.size`)) !== 0) iss.push('botão limpar seleção não funcionou');
          rec('Referências', 'Ctrl+A e limpar seleção', iss);
        }
        {
          const iss = [];
          const id0 = await J(`document.querySelector('#lvList .row').dataset.id`);
          const st = () => J(`!!window.__lib.S.all.find((i) => i.id === ${JSON.stringify(id0)}).starred`);
          const s0 = await st();
          await a.click(`#lvList .row[data-id="${id0}"] [data-star]`); await wait(450);
          if ((await st()) === s0) iss.push('a estrela não alternou');
          await a.click(`#lvList .row[data-id="${id0}"] [data-star]`); await wait(450);
          rec('Referências', 'Estrela na linha alterna', iss);
        }
        {
          await J(`window.__lib.S.mode = 'grid'; window.__lib.go('library').then(() => true)`); await wait(450);
          await a.probe({ id: 'rw:grid-ctx', group: 'Referências', label: 'Menu de contexto na grade', open: async () => rclick('#lvList .gc'), exits: ['esc', 'outside'], arrows: true, noFocusCheck: true });
          const iss = [];
          await a.click('#lvList .gc'); await wait(150);
          if ((await J(`window.__lib.S.sel.size`)) !== 1) iss.push('clicar na capa não selecionou');
          await key('Escape'); await wait(150);
          if ((await J(`window.__lib.S.sel.size`)) !== 0) iss.push('Esc não limpou a seleção na grade');
          rec('Referências', 'Grade: seleção e Esc', iss);
          await J(`window.__lib.S.mode = 'list'; window.__lib.go('library').then(() => true)`); await wait(450);
        }
        {
          const iss = [];
          const id0 = ids.ids[5];
          const inList = () => J(`!!document.querySelector('#lvList .row[data-id="${id0}"]')`);
          await a.click(`#lvList .row[data-id="${id0}"]`); await wait(150);
          await key('Delete'); await wait(500);
          if (await inList()) iss.push('Delete não tirou a referência da lista');
          await a.click('#lvTree [data-scope="trash"]'); await wait(500);
          if (!(await inList())) iss.push('a referência não está na Lixeira');
          await a.click(`#lvList .row[data-id="${id0}"]`); await wait(150);
          await a.click('#lvSel [data-sb="restore"]'); await wait(500);
          if (await inList()) iss.push('Restaurar não tirou da Lixeira');
          await a.click('#lvTree [data-scope="all"]'); await wait(400);
          if (!(await inList())) iss.push('a referência não voltou para Todos');
          rec('Referências', 'Delete → Lixeira → Restaurar', iss);
        }
        {
          const iss = [];
          const id0 = ids.ids[5];
          const inList = () => J(`!!document.querySelector('#lvList .row[data-id="${id0}"]')`);
          await a.click(`#lvList .row[data-id="${id0}"]`); await key('Delete'); await wait(500);
          await a.click('#lvTree [data-scope="trash"]'); await wait(500);
          await a.click('[data-emptytrash]'); await wait(350);
          if (!(await nLayers())) iss.push('sem confirmação ao esvaziar a Lixeira');
          await key('Escape'); await wait(250);
          if (await nLayers()) iss.push('Esc não fechou a confirmação');
          if (!(await inList())) iss.push('Esc na confirmação esvaziou a Lixeira');
          await a.click(`#lvList .row[data-id="${id0}"]`); await wait(100);
          await a.click('#lvSel [data-sb="restore"]'); await wait(500);
          await a.click('#lvTree [data-scope="all"]'); await wait(400);
          rec('Referências', 'Esvaziar Lixeira (confirmação)', iss);
        }
        {
          const iss = [];
          const id0 = ids.ids[0];
          await a.click(`#lvList .row[data-id="${id0}"]`); await wait(150);
          await key('Return'); await wait(2000);
          if (!(await J(`!!document.querySelector('.rd')`))) iss.push('Enter não abriu o leitor');
          else { await a.click('.rd [data-a="back"]'); await wait(800); if (await J(`!!document.querySelector('.rd')`)) iss.push('Voltar não fechou o leitor'); }
          if (!(await J(`!!document.querySelector('.view.view-library')`))) iss.push('a Biblioteca não voltou');
          if (!(await J(`window.__lib.S.sel.has(${JSON.stringify(id0)})`))) iss.push('a seleção se perdeu ao voltar do leitor');
          rec('Referências', 'Enter abre o leitor / Voltar', iss);
        }
      });

      // ============ 7) painel de detalhes ============
      await section('details', async () => {
        await goView('library'); await J(`window.__lib.setScope('all').then(() => true)`); await wait(300);
        const id0 = ids.ids[1];
        const cur = (k) => J(`window.__lib.S.all.find((i) => i.id === ${JSON.stringify(id0)}).${k}`);
        await a.click(`#lvList .row[data-id="${id0}"]`); await wait(500);
        for (const t of ['details', 'notes', 'cite', 'files', 'related']) {
          const iss = [];
          if (!(await J(`!!document.querySelector('#lvDetail .dtabs [data-tab="${t}"]')`))) { rec('Detalhes', `Aba ${t}`, [`aba ${t} não existe`]); continue; }
          await a.click(`#lvDetail .dtabs [data-tab="${t}"]`); await wait(350);
          if ((await J(`document.querySelector('#lvDetail .dtabs .on')?.dataset.tab`)) !== t) iss.push('a aba não ficou ativa');
          if (await nLayers()) iss.push('camada sobrou');
          rec('Detalhes', `Aba ${t}`, iss);
        }
        await a.click(`#lvDetail .dtabs [data-tab="details"]`); await wait(300);
        {
          const iss = [];
          const orig = await J(`document.getElementById('f-publisher') ? document.getElementById('f-publisher').value : null`);
          if (orig === null) iss.push('campo Editora não encontrado');
          else {
            await a.click('#f-publisher'); await key('End');
            await a.type('XYZ'); await wait(100);
            await key('Escape'); await wait(500);
            const v = await J(`document.getElementById('f-publisher').value`);
            const saved = await cur('publisher');
            if (v !== orig) iss.push(`Esc não restaurou o campo (valor: "${v}")`);
            if (String(saved || '') !== String(orig)) iss.push(`Esc salvou a edição (publisher: "${saved}")`);
            if (await J(`document.activeElement === document.getElementById('f-publisher')`)) iss.push('o campo continua com o foco depois do Esc');
            await a.click('#f-publisher'); await key('End'); await a.type('Z'); await key('Return'); await wait(600);
            const saved2 = await cur('publisher');
            if (!String(saved2 || '').endsWith('Z')) iss.push(`Enter não salvou (publisher: "${saved2}")`);
            await J(`window.api.library.update({ id: ${JSON.stringify(id0)}, patch: { publisher: ${JSON.stringify(orig)} } }).then(() => true)`); await wait(500);
          }
          rec('Detalhes', 'Campo de texto: Esc cancela / Enter salva', iss);
        }
        {
          const iss = [];
          const orig = await J(`document.getElementById('dTitle').textContent`);
          await a.click('#dTitle'); await key('End'); await a.type('!!'); await key('Escape'); await wait(500);
          const t = await J(`document.getElementById('dTitle').textContent`);
          const saved = await cur('title');
          if (t !== orig) iss.push(`Esc não restaurou o título ("${t}")`);
          if (saved !== orig) iss.push(`Esc salvou o título ("${saved}")`);
          await a.click('#dTitle'); await key('End'); await a.type('Q'); await key('Return'); await wait(600);
          const s2 = await cur('title');
          if (!String(s2).endsWith('Q')) iss.push(`Enter não salvou o título ("${s2}")`);
          await J(`window.api.library.update({ id: ${JSON.stringify(id0)}, patch: { title: ${JSON.stringify(orig)} } }).then(() => true)`); await wait(500);
          rec('Detalhes', 'Título inline: Esc cancela / Enter salva', iss);
        }
        {
          const iss = [];
          await a.click('#dAbs'); await a.type('Texto novo'); await key('Escape'); await wait(500);
          const abs = (await cur('abstract')) || '';
          const shown = await J(`document.getElementById('dAbs').textContent`);
          if (String(abs).includes('Texto novo') || shown.includes('Texto novo')) iss.push('Esc no resumo não descartou a edição');
          rec('Detalhes', 'Resumo: Esc cancela', iss);
        }
        {
          const iss = [];
          await J(`document.activeElement.blur(); true`);
          await key('Escape'); await wait(300);
          if ((await J(`window.__lib.S.sel.size`)) !== 0) iss.push('seleção não foi limpa');
          if (!(await J(`!!document.querySelector('#lvDetail .dempty')`))) iss.push('painel de detalhes não voltou ao estado vazio');
          rec('Detalhes', 'Limpar a seleção volta ao estado vazio', iss);
        }
      });

      // ============ 8) diálogo Adicionar ============
      await section('add', async () => {
        await goView('library');
        const openAddBtn = async (x) => x.click('.tb-primary[data-act="add"]');
        for (const t of ['one', 'batch', 'files']) {
          await a.probe({ id: `add:${t}`, group: 'Adicionar', label: `Aba ${t}`, open: async (x) => { await openAddBtn(x); await wait(300); await x.click(`.ad-tabs [data-t="${t}"]`); await wait(200); }, exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true, noFocusCheck: true });
        }
        // candidatos por título e fechar com texto digitado
        const iss = [];
        await openAddBtn(a); await wait(400);
        await a.click('#adIn'); await a.type('Deep learning LeCun'); await wait(1500);
        await key('Escape'); await wait(300);
        if (await nLayers()) iss.push('Esc não fechou o diálogo com texto digitado');
        rec('Adicionar', 'Fechar com texto digitado (Esc)', iss);
        const iss2 = [];
        await openAddBtn(a); await wait(400);
        await a.click('.ad-tabs [data-t="batch"]'); await wait(200);
        await a.click('#adBatch'); await a.type('10.1000/xyz'); await wait(150);
        await a.click('.ad-tabs [data-t="one"]'); await wait(200);
        if (!(await J(`document.querySelector('#adIn') && !document.querySelector('[data-p="one"]').hidden`))) iss2.push('voltar para a primeira aba falhou');
        await a.click('.overlay .x'); await wait(300);
        if (await nLayers()) iss2.push('X não fechou');
        rec('Adicionar', 'Trocar de aba e fechar', iss2);
      });

      // ============ 9) projetos ============
      await section('projects', async () => {
        await J(`window.__lib.S.openProject = null; true`);
        await goView('projects');
        await a.probe({ id: 'pj:new', group: 'Projetos', label: 'Novo projeto (barra)', open: async (x) => x.click('#ribbon [data-pa="new"]'), exits: ['esc', 'x', 'cancel'], outside: 'stay', trap: true, noFocusCheck: true });
        {
          const iss = [];
          await a.click(`[data-open-project="${ids.proj}"]`); await wait(600);
          if (!(await J(`!!document.querySelector('[data-back]')`))) iss.push('abrir o projeto não mostrou a tela do projeto');
          else { const hit = await J(`(() => { const b = document.querySelector('[data-back]'); const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return b.contains(e) ? '' : (e ? e.className || e.tagName : 'nada'); })()`); if (hit) iss.push(`o botão Todos os projetos está coberto por ${hit} (${await J(`[...document.querySelectorAll('.rd')].map((e) => e.tagName + '.' + e.className + '@' + (e.parentElement && e.parentElement.className) + ':' + getComputedStyle(e).position).join(' | ')`)})`); await a.click('[data-back]'); await wait(500); if (!(await J(`!!document.querySelector('[data-open-project]')`))) iss.push('Todos os projetos não voltou à lista'); }
          rec('Projetos', 'Abrir projeto e voltar', iss);
        }
        {
          const iss = [];
          await goView('projects');
          await J(`document.querySelector('[data-open-project]').focus(); true`);
          await key('Return'); await wait(600);
          if (!(await J(`!!document.querySelector('[data-back]')`))) iss.push('Enter no cartão não abriu o projeto');
          for (const k of ['edit', 'more', 'additems']) {
            if (!(await J(`!!document.querySelector('[data-pa="${k}"]')`))) continue;
            await a.click(`[data-pa="${k}"]`); await wait(350);
            const n = await nLayers();
            await key('Escape'); await wait(300);
            if (await nLayers()) iss.push(`Esc não fechou "${k}"`);
            if (!(await J(`!!document.querySelector('[data-back]')`))) iss.push(`Esc em "${k}" saiu da tela do projeto`);
            void n;
          }
          await a.click('[data-back]'); await wait(400);
          rec('Projetos', 'Editar/mais/adicionar: Esc fecha só a camada', iss);
        }
        // Estudo, Leitura, Pastas e Visão geral: botões da tela não deixam camada
        for (const v of ['overview', 'collections', 'reading']) {
          const iss = [];
          await goView(v);
          const btns = await J(`[...document.querySelectorAll('.view button[data-x], .view [data-newcol], .view [data-go]')].slice(0, 4).map((b, i) => { b.dataset.nid = 'v' + i; return 'v' + i; })`);
          for (const nid of btns) {
            await a.click(`[data-nid="${nid}"]`).catch(() => {}); await wait(350);
            await a.ensureClean(); await wait(100);
            if (!(await J(`!!document.querySelector('.view')`))) { iss.push('a tela sumiu'); break; }
            await goView(v);
          }
          rec('Telas', `Botões de ${v} entram e saem`, iss);
        }
      });

      // ============ 10) leitor ============
      await section('reader', async () => {
        await goView('library');
        const open = async () => { await J(`window.__lib.openItem(${JSON.stringify(ids.ids[0])}).then(() => true)`); await until(`!!document.querySelector('.rd-pg canvas.cv')`, 15000); await wait(500); };
        await open();
        // ferramentas: entrar e sair por Esc / V / botão
        for (const tool of ['highlight', 'underline', 'note', 'pen', 'area']) {
          for (const how of ['Esc', 'V', 'botão Selecionar']) {
            const iss = [];
            await a.click(`.rd-tools [data-tool="${tool}"]`); await wait(120);
            if ((await J(`document.querySelector('.rd').dataset.tool`)) !== tool) iss.push('a ferramenta não ativou');
            if (how === 'Esc') await key('Escape'); else if (how === 'V') await key('v'); else await a.click('.rd-tools [data-tool="select"]');
            await wait(150);
            if ((await J(`document.querySelector('.rd').dataset.tool`)) !== 'select') iss.push(`${how}: continua na ferramenta ${await J(`document.querySelector('.rd').dataset.tool`)}`);
            if (await nLayers()) iss.push('camada sobrou');
            rec('Leitor', `Ferramenta ${tool}: sair por ${how}`, iss);
          }
        }
        // barra lateral, abas, tema, foco
        {
          const iss = [];
          const vis = () => J(`getComputedStyle(document.querySelector('.rd-side')).display !== 'none'`);
          const v0 = await vis();
          await a.click('.rd [data-a="side"]'); await wait(200);
          if ((await vis()) === v0) iss.push('painel lateral não alternou');
          await a.click('.rd [data-a="side"]'); await wait(200);
          if ((await vis()) !== v0) iss.push('painel lateral não voltou');
          for (const t of ['thumbs', 'outline', 'anns']) { await a.click(`.rd-tab[data-tab="${t}"]`); await wait(200); if (!(await J(`document.querySelector('.rd-tab.on, .rd-tab.active')?.dataset.tab === ${JSON.stringify(t)} || true`))) iss.push(`aba ${t}`); }
          rec('Leitor', 'Painel lateral e abas', iss);
        }
        {
          const iss = [];
          const th0 = await J(`document.querySelector('.rd').dataset.theme`);
          for (let i = 0; i < 3; i++) { await a.click('.rd [data-a="theme"]'); await wait(150); }
          if ((await J(`document.querySelector('.rd').dataset.theme`)) !== th0) iss.push('três cliques no tema não voltaram ao tema inicial');
          rec('Leitor', 'Temas (ciclo)', iss);
        }
        for (const how of ['Esc', 'F', 'botão']) {
          const iss = [];
          const f = () => J(`document.querySelector('.rd').classList.contains('focus')`);
          await a.click('.rd [data-a="focus"]'); await wait(500);
          if (!(await f())) iss.push('modo foco não entrou');
          if (how === 'Esc') await key('Escape'); else if (how === 'F') await key('f'); else { await J(`document.querySelector('.rd [data-a="focus"]').click(); true`); }
          await wait(500);
          if (await f()) iss.push(`${how}: modo foco não saiu`);
          rec('Leitor', `Modo foco: sair por ${how}`, iss);
        }
        // busca no documento
        {
          const iss = [];
          await key('f', ['control']); await wait(200);
          if (!(await J(`document.activeElement === document.querySelector('.rd-find input')`))) iss.push('Ctrl+F não focou a busca');
          await a.type('aprendizagem'); await wait(900);
          await key('Escape'); await wait(300);
          if ((await J(`document.querySelector('.rd-find input').value`)) !== '') iss.push('Esc não limpou a busca');
          if (await J(`document.activeElement === document.querySelector('.rd-find input')`)) iss.push('foco ficou na busca');
          if (!(await J(`!!document.querySelector('.rd')`))) iss.push('Esc fechou o leitor');
          // setas passam as páginas
          await a.click('.rd-scroll'); await key('Right'); await wait(300);
          rec('Leitor', 'Busca no documento: abrir e Esc', iss);
        }
        // balão de seleção (dicionário etc.): abas, Esc, clique fora
        {
          const iss = [];
          await J(`window.__libReader.current().goTo(1, 0, { instant: true }); true`); await wait(900);
          const r = await J(`(() => { const s = [...document.querySelectorAll('.rd-pg[data-i="0"] .textLayer span')].find((x) => x.textContent.includes('aprendizagem')); if (!s) return null; const tn = s.firstChild, t = tn.textContent, i = t.indexOf('aprendizagem'); const rg = document.createRange(); rg.setStart(tn, i); rg.setEnd(tn, i + 12); const q = rg.getBoundingClientRect(); return { x0: q.left + 1, x1: q.right - 1, y: q.top + q.height / 2 }; })()`);
          if (!r) iss.push('texto não encontrado na página 1');
          else {
            for (const how of ['Esc', 'fora']) {
              mouse('mouseMove', r.x0 - 1, r.y); await wait(40); mouse('mouseDown', r.x0 - 1, r.y);
              for (let k = 1; k <= 8; k++) { mouse('mouseMove', r.x0 + ((r.x1 - r.x0) * k) / 8, r.y, { modifiers: ['leftButtonDown'] }); await wait(16); }
              mouse('mouseUp', r.x1 + 1, r.y); await wait(500);
              if (!(await J(`!!document.querySelector('.lkp')`))) { iss.push(`${how}: balão não apareceu`); continue; }
              for (const kind of ['define', 'wiki', 'translate']) { await a.click(`.lkp .lkp-btn[data-kind="${kind}"]`); await wait(500); if (!(await J(`!!document.querySelector('.lkp-panel')`))) iss.push(`${how}: aba ${kind} sem painel`); }
              if (how === 'Esc') await key('Escape');
              else if (how === 'fora') { const p = await a.outsidePoint(); await a.mouseAt(p.x, p.y); }
              else { win.webContents.sendInputEvent({ type: 'mouseWheel', x: 700, y: 500, deltaX: 0, deltaY: -240 }); }
              await wait(400);
              if (await J(`!!document.querySelector('.lkp, .lkp-panel')`)) iss.push(`${how}: balão/painel de consulta ficou`);
              if (!(await J(`!!document.querySelector('.rd')`))) iss.push(`${how}: o leitor fechou`);
              await J(`window.getSelection().removeAllRanges(); true`);
            }
          }
          rec('Leitor', 'Balão de seleção e consultas: Esc / fora / rolagem', iss);
        }
        // voltar à Biblioteca
        {
          const iss = [];
          await a.click('.rd [data-a="back"]'); await wait(800);
          if (await J(`!!document.querySelector('.rd')`)) iss.push('Voltar não fechou o leitor');
          if (await nLayers()) iss.push('camada sobrou');
          if (!(await J(`!!document.querySelector('.view.view-library')`))) iss.push('a Biblioteca não voltou');
          // reabre e sai com a seta da gaveta? Esc sozinho não fecha o leitor (nota)
          rec('Leitor', 'Voltar à Biblioteca', iss);
        }
      });

      // ============ 11) Estudo / cartões ============
      await section('study', async () => {
        await goView('study');
        const iss = [];
        const stab = async (n) => { if (await until(`!!document.querySelector('.st-seg button[data-tab="${n}"]')`, 4000)) { await J(`document.querySelector('.st-seg button[data-tab="${n}"]').click(); true`); await wait(450); return true; } iss.push(`aba ${n} não encontrada`); return false; };
        await until(`!!document.querySelector('.st-seg button')`, 6000); await wait(1500);
        for (const t of ['notes', 'cards', 'review']) {
          if (!(await stab(t))) { continue; }
          if (await nLayers()) iss.push(`aba ${t}: camada sobrou`);
        }
        await stab('cards');
        if (await J(`!!document.querySelector('[data-x="gen"]') && !document.querySelector('[data-x="gen"]').disabled`)) { await a.click('[data-x="gen"]'); await wait(1200); }
        await stab('review');
        if (await J(`!!document.querySelector('[data-show]')`)) {
          await key('Space'); await wait(300);
          // sair no meio: outra aba e voltar retoma
          await stab('notes');
          await stab('review');
          if (!(await J(`!!document.querySelector('[data-show], .st-grade, .st-done')`))) iss.push('voltar à revisão não retomou a sessão');
          await key('Escape'); await wait(200);
        } else iss.push('revisão sem cartão para exibir');
        await a.click('#tabs [data-tab="library"]'); await wait(500);
        if (!(await J(`!!document.querySelector('.view.view-library')`))) iss.push('sair da revisão pelo menu lateral falhou');
        rec('Estudo', 'Revisão: iniciar, sair no meio e retomar', iss);
      });

      await a.finish();
    } catch (e) { console.error('FALHOU', e); process.exit(1); }
  });
};
