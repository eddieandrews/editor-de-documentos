// Teste do modo Biblioteca: adicionar por DOI (resolvedor com fixtures gravadas, sem rede), criar coleção e projeto pela interface,
// arrastar uma referência para a coleção, buscar sem acento, editar um campo, prévia de citação, exportar BibTeX, abrir o
// Arquivo e a paleta Ctrl+K, tela de projeto, 1000 px de largura e voltar ao início. Usa uma biblioteca temporária
// (SMOKE_LIBRARY_DIR, definida em scripts/smoke-run.js): a biblioteca real do usuário nunca é tocada.
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) { errors.push(m); console.log('FALHOU -', m); } else console.log('OK -', m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 240000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code, ms = 15000) => { for (let t = 0; t < ms; t += 120) { try { if (await js(code)) return true; } catch { /* carregando */ } await wait(120); } return false; };
  const shotDir = process.env.SHOTS || path.join(os.tmpdir(), 'library-shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => { await wait(250); const f = path.join(shotDir, `${name}.png`); fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log('captura:', f); };
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) consoleErr.push(msg); });
  const click = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`).catch(() => false);
  const key = async (keyCode, modifiers = []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); await wait(15); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await wait(80); };
  const size = async (w, h) => { win.setContentSize(w, h); await wait(450); };
  const pal = async (id) => { await js(`window.__lib.setPalette(${JSON.stringify(id)}); true`); await wait(200); };
  const lib = (expr) => js(`(async () => { const L = window.api.library; return ${expr}; })()`);

  // ---- resolvedor sem rede: fixtures gravadas de scripts/fixtures/library ----
  const FIX = path.join(__dirname, 'scripts', 'fixtures', 'library');
  const fx = (f) => fs.readFileSync(path.join(FIX, f));
  const routes = {
    'api.crossref.org/works/10.1038/nature14539': () => fx('crossref-nature14539.json'),
    'api.openalex.org/works/https://doi.org/10.1038/nature14539': () => fx('openalex-nature14539.json'),
    'api.crossref.org/works?rows': () => JSON.stringify({ message: { items: [{ type: 'journal-article', title: ['Deep learning'], DOI: '10.1038/nature14539', author: [{ given: 'Y', family: 'LeCun' }], issued: { 'date-parts': [[2015]] }, 'container-title': ['Nature'] }, { type: 'journal-article', title: ['Deep learning in neural networks: an overview'], DOI: '10.1016/j.neunet.2014.09.003', author: [{ given: 'J', family: 'Schmidhuber' }], issued: { 'date-parts': [[2015]] } }] } }),
    'api.openalex.org/works?per-page': () => JSON.stringify({ results: [] }),
  };
  require('./library').resolvers.setFetch(async (url) => {
    const k = Object.keys(routes).find((x) => url.includes(x));
    if (!k) return { ok: false, status: 404, url, arrayBuffer: async () => Buffer.from('{}') };
    const body = routes[k]();
    return { ok: true, status: 200, url, arrayBuffer: async () => Buffer.from(body) };
  });

  win.webContents.once('did-finish-load', async () => {
    try {
      check(await until('!!window.__lib && window.__lib.S.ready && !!document.querySelector(".view")', 20000), 'interface da Biblioteca carregou');
      await size(1366, 860);
      win.focus(); win.webContents.focus();
      check(await js(`document.body.classList.contains('librarymode') && !!document.querySelector('#tabs .rail-item[data-tab="library"]')`), 'menu lateral com as seções');
      check(await js(`['overview','library','projects','collections','reading','study'].every((id) => !!document.querySelector('#tabs [data-tab="' + id + '"]')) && !!document.querySelector('#tabs .rail-start')`), 'seções e item Início presentes');
      check(await js(`getComputedStyle(document.body).getPropertyValue('--accent').trim().length > 0 && getComputedStyle(document.body).getPropertyValue('--app-library') !== undefined`), 'cor do modo definida');
      check(await js(`document.querySelector('.ov-hero.empty-lib') !== null && /Vamos montar/.test(document.querySelector('.view').textContent)`), 'visão geral vazia mostra o convite inicial');
      await shot('lib-01-visao-geral-vazia');

      // ---- adicionar por DOI (resolvedor com fixture) ----
      await js(`window.__lib.openAdd({ text: '10.1038/nature14539' }); true`);
      check(await until(`(document.querySelector('.ad-card .ac-title') || {}).textContent === 'Deep learning'`, 15000), 'DOI detectado e prévia do cartão com o título');
      check(await js(`/Crossref/.test(document.querySelector('.ad-card .ac-top').textContent)`), 'chip de fonte Crossref na prévia');
      check(await js(`!!document.querySelector('.dchip.ok')`), 'chip de identificador detectado');
      await shot('lib-02-adicionar-doi');
      await click('.ad-card [data-ad="save"]');
      check(await until(`window.__lib.S.stats.items === 1`), 'referência adicionada pelo DOI');
      check(await lib(`(await L.list({})).items[0].title`) === 'Deep learning', 'título gravado no backend');

      // busca por título: candidatos
      await js(`window.__lib.openAdd({ text: 'Deep learning LeCun' }); true`);
      check(await until(`document.querySelectorAll('.cand').length >= 2`, 15000), 'busca por título lista candidatos');
      check(await js(`!!document.querySelector('.cand .src.warn')`), 'candidato já existente marcado');
      await shot('lib-03-adicionar-titulo');
      await key('Escape'); await wait(200);
      check(await js(`!document.querySelector('.overlay')`), 'diálogo fecha com Esc');

      // ---- mais referências (para a lista, os cartões e as capturas) ----
      const { PDFDocument, StandardFonts } = require('pdf-lib');
      const pdfPath = path.join(os.tmpdir(), 'smoke-library-leitura.pdf');
      { const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica); for (let i = 0; i < 6; i++) d.addPage().drawText(`Página ${i + 1} do documento de teste`, { x: 50, y: 700, font: f, size: 18 }); fs.writeFileSync(pdfPath, await d.save()); }
      const docxPath = path.join(os.tmpdir(), 'smoke-library-dissertacao.docx'); fs.writeFileSync(docxPath, 'x');
      await js(`(async () => {
        const L = window.api.library;
        const A = (family, given) => ({ family, given });
        const mk = (o) => L.add({ item: o });
        const a = await mk({ type: 'article-journal', title: 'Aprendizado profundo na educação', author: [A('Silva', 'João Paulo'), A('Souza', 'Maria')], issued: { 'date-parts': [[2021, 3]] }, 'container-title': 'Revista Brasileira de Educação', volume: '26', issue: '3', page: '100-120', DOI: '10.1234/rbe.2021.1', tags: ['educação', 'IA'], abstract: 'Estudo sobre o uso de redes neurais no ensino básico.' });
        const b = await mk({ type: 'book', title: 'Pedagogia do oprimido', author: [A('Freire', 'Paulo')], issued: { 'date-parts': [[1987]] }, publisher: 'Paz e Terra', ISBN: '9788577531165', tags: ['educação'] });
        const c = await mk({ type: 'paper-conference', title: 'Attention is all you need', author: [A('Vaswani', 'Ashish'), A('Shazeer', 'Noam'), A('Parmar', 'Niki')], issued: { 'date-parts': [[2017]] }, 'container-title': 'Advances in Neural Information Processing Systems', tags: ['IA'], ext: { citedBy: 120000, oaPdfUrl: 'https://arxiv.org/pdf/1706.03762', topics: ['Transformers', 'Aprendizado de máquina'] } });
        const d = await mk({ type: 'book', title: 'A estrutura das revoluções científicas', author: [A('Kuhn', 'Thomas')], issued: { 'date-parts': [[1962]] }, publisher: 'Perspectiva', tags: ['epistemologia'] });
        const e = await mk({ type: 'thesis', title: 'Redes neurais aplicadas ao diagnóstico por imagem', author: [A('Santos', 'Ana')], issued: { 'date-parts': [[2019]] }, publisher: 'Universidade de São Paulo', genre: 'Tese de doutorado' });
        const f = await mk({ type: 'webpage', title: 'Guia de escrita acadêmica', author: [{ literal: 'Biblioteca Central' }], issued: { 'date-parts': [[2023, 8, 2]] }, 'container-title': 'Portal da Biblioteca', URL: 'https://example.org/guia' });
        const ids = [a, b, c, d, e, f].map((r) => r.item.id);
        await L.attachFile({ id: ids[0], path: ${JSON.stringify(pdfPath)}, copy: true });
        await L.setProgress({ id: ids[0], page: 2, pages: 6, addMinutes: 25 });
        await L.update({ id: ids[1], patch: { starred: true } });
        await L.setProgress({ id: ids[2], page: 15, pages: 15 });
        await L.update({ id: ids[3], patch: { rating: 4, notes: '<p>Capítulo 2 é a base para a <b>introdução</b>.</p>' } });
        return ids;
      })()`);
      check(await until(`window.__lib.S.stats.items === 7`), 'sete referências na biblioteca');

      // ---- coleção e projeto criados pela interface ----
      await js(`window.__lib.go('library'); true`);
      check(await until(`document.querySelectorAll('#lvList .row').length === 7`), 'lista mostra as referências');
      await click('#lvTree [data-newcol]');
      check(await until(`!!document.querySelector('#ptIn')`), 'diálogo de nova coleção abre');
      await js(`document.querySelector('#ptIn').value = 'Capítulo 2'; true`);
      await click('.overlay .btn.primary');
      check(await until(`window.__lib.S.cols_flat.length === 1 && !!document.querySelector('#lvTree .tr.tcol')`), 'coleção criada e na árvore');
      await click('#lvTree [data-newproj]');
      check(await until(`!!document.querySelector('#pfName')`), 'diálogo de novo projeto abre');
      await js(`document.querySelector('#pfName').value = 'Dissertação de mestrado'; document.querySelector('#pfDesc').value = 'Revisão de literatura sobre IA na educação.'; document.querySelector('#pfEmoji [data-e="🎓"]').click(); document.querySelector('#pfDue').value = '${new Date(Date.now() + 12 * 864e5).toISOString().slice(0, 10)}'; true`);
      await click('.overlay .btn.primary');
      check(await until(`window.__lib.S.projects.length === 1`), 'projeto criado');
      check(await until(`window.__lib.S.scope.kind === 'project'`, 3000), 'projeto selecionado na árvore');
      await js(`window.__lib.setScope('all'); true`);
      check(await until(`document.querySelectorAll('#lvList .row').length === 7`), 'voltou para todas as referências');

      // ---- arrastar uma referência para a coleção ----
      const dragged = await js(`(() => {
        const row = document.querySelector('#lvList .row'); const target = document.querySelector('#lvTree .tr.tcol');
        const dt = new DataTransfer();
        row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
        return row.dataset.id;
      })()`);
      check(await until(`true`) && (await until(`window.__lib.S.cols_flat[0].count === 1`)), 'arrastar para a coleção adiciona a referência');
      check((await lib(`(await L.list({ collection: (await L.collections())[0].id })).total`)) === 1, 'backend confirma a referência na coleção');
      void dragged;
      // referências também no projeto (para o progresso)
      await lib(`(async () => { const p = (await L.projects())[0]; const all = (await L.list({})).items; await L.projectAddItems({ id: p.id, ids: all.slice(0, 4).map((i) => i.id) }); await L.linkDocument({ projectId: p.id, path: ${JSON.stringify(docxPath)}, kind: 'docx', title: 'Dissertação.docx' }); return true; })()`);
      await wait(500);

      // ---- busca sem acento ----
      await js(`(() => { const i = document.querySelector('#lbSearch'); i.focus(); i.value = 'educacao'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      check(await until(`document.querySelectorAll('#lvList .row').length === 2`), 'busca "educacao" acha títulos e etiqueta acentuados (2)');
      await shot('lib-04-busca');
      await js(`(() => { const i = document.querySelector('#lbSearch'); i.value = 'kuhn'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      check(await until(`document.querySelectorAll('#lvList .row').length === 1`), 'busca por autor encontra 1');
      await js(`(() => { const i = document.querySelector('#lbSearch'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      check(await until(`document.querySelectorAll('#lvList .row').length === 7`), 'limpar a busca volta a lista completa');

      // filtro por tipo
      await click('#ribbon [data-filter="type"]');
      check(await until(`!!document.querySelector('.menu .mi')`), 'menu de filtro por tipo abre');
      await click('.menu .mi:nth-child(1)');
      check(await until(`document.querySelectorAll('#lvList .row').length < 7 && !!document.querySelector('#ribbon .fchip.on')`), 'filtro por tipo reduz a lista e mostra o chip ativo');
      await click('#ribbon [data-clearf="type"]');
      check(await until(`document.querySelectorAll('#lvList .row').length === 7`), 'remover o chip restaura a lista');

      // ---- selecionar, editar campo, citar ----
      const firstId = await js(`document.querySelector('#lvList .row').dataset.id`);
      void firstId;
      await js(`(() => { const row = [...document.querySelectorAll('#lvList .row')].find((r) => /Deep learning/.test(r.textContent)); row.click(); return true; })()`);
      check(await until(`!!document.querySelector('#dTitle') && document.querySelector('#dTitle').textContent === 'Deep learning'`), 'painel de detalhes mostra a referência');
      await shot('lib-05-lista-detalhes');
      await js(`(() => { const f = document.querySelector('[data-f="container-title"]'); f.value = 'Nature (London)'; f.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      check(await until(`true`) && (await lib(`(await L.list({ text: 'deep learning' })).items.find((i) => i.title === 'Deep learning')['container-title']`)) === 'Nature (London)', 'editar um campo grava no backend');
      await click('.dtabs [data-tab="cite"]');
      check(await until(`/LeCun|LECUN/i.test((document.getElementById('cInline') || {}).textContent || '') && /LeCun|LECUN/i.test((document.getElementById('cBib') || {}).textContent || '')`), 'prévia da citação (no texto e referência) no estilo escolhido');
      await shot('lib-06-citar');
      await click('.dtabs [data-tab="files"]');
      await click('.dtabs [data-tab="notes"]');
      check(await js(`!!document.getElementById('dNotes')`), 'aba Notas com editor');
      await click('.dtabs [data-tab="related"]');
      check(await js(`!!document.querySelector('.related')`), 'aba Relacionados renderiza');
      await click('.dtabs [data-tab="details"]');

      // ---- exportar BibTeX ----
      const bib = await lib(`(await L.exportItems({ format: 'bibtex' })).text`);
      check(/@article/.test(bib) && /LeCun/.test(bib), 'exportar BibTeX traz as entradas');

      // ---- grade de capas ----
      await click('#ribbon [data-lb="grid"]');
      check(await until(`document.querySelectorAll('#lvList .gc').length === 7`), 'modo grade mostra capas');
      await shot('lib-07-grade');
      await click('#ribbon [data-lb="list"]');

      // ---- Visão geral com dados, projetos, leitura ----
      await js(`window.__lib.go('overview'); true`);
      check(await until(`document.querySelectorAll('.ov .pcard').length >= 1 && document.querySelectorAll('.ov .rcard').length >= 1`), 'visão geral lista projetos e "continuar lendo"');
      await shot('lib-08-visao-geral');
      await js(`(() => { const i = document.querySelector('#qaIn'); i.value = '10.1234/exemplo'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      check(await until(`/DOI detectado/.test(document.querySelector('#qaDet').textContent)`), 'caixa rápida detecta DOI ao digitar');
      await js(`document.querySelector('#qaIn').value = ''; true`);

      // ---- projetos ----
      await js(`window.__lib.go('projects'); true`);
      check(await until(`document.querySelectorAll('.pgrid .pcard[data-open-project]').length === 1`), 'tela Projetos lista o projeto');
      await shot('lib-09-projetos');
      await click('.pcard[data-open-project]');
      check(await until(`!!document.querySelector('.pd-hero') && document.querySelectorAll('.pd .ritem').length >= 4 && document.querySelectorAll('.pd .doc').length === 1`), 'projeto aberto: lista de leitura e documento vinculado');
      await shot('lib-10-projeto');

      // ---- leitor dentro da janela da Biblioteca ----
      await js(`(async () => { const it = (await window.api.library.list({ text: 'aprendizado' })).items[0]; await window.__lib.openItem(it.id); return true; })()`);
      check(await until(`!!document.querySelector('.rd') && document.querySelector('.rd').getBoundingClientRect().width > 600`, 20000), 'o leitor abre dentro da janela da Biblioteca');
      check(await until(`document.querySelectorAll('.rd canvas').length >= 1`, 20000), 'o leitor desenhou páginas do PDF');
      await shot('lib-10b-leitor');
      await js(`window.__lib.closeReader().then(() => true)`);
      check(await until(`!document.querySelector('.rd')`), 'o leitor fecha e volta à Biblioteca');

      // ---- Leitura, Pastas, Estudo ----
      for (const v of ['reading', 'collections', 'study']) { await js(`window.__lib.go(${JSON.stringify(v)}); true`); await wait(500); check(await js(`!!document.querySelector('.view .pg, .view #studyMount, .view > *')`), `tela ${v} renderiza`); }
      await js(`window.__lib.go('study'); true`); await wait(600);
      check(await js(`!!document.querySelector('.view .st')`), 'tela Estudo usa renderStudy do leitor');
      await shot('lib-11-estudo');
      await js(`window.__lib.go('reading'); true`); await wait(400); await shot('lib-11b-leitura');
      // Acompanhamento: estante, capas (miniatura da 1ª página), metas, projetos, status e tempo registrado
      check(await js(`/Acompanhamento/.test(document.querySelector('#tabs [data-tab="reading"]').textContent) && !!document.querySelector('.shelf-book')`), 'Acompanhamento: estante "Continuar lendo"');
      check(await until(`!!document.querySelector('.shelf-book .bcover.has-img')`, 15000), 'capa do PDF gerada a partir da 1ª página');
      check(await js(`!!document.querySelector('.goals-box') && !!document.querySelector('.pp[data-open-project]')`), 'metas e andamento do projeto presentes');
      await lib(`L.setSettings({ goals: { weeklyMinutes: 60, yearlyItems: 5 } })`); await wait(500);
      await lib(`(async () => { const it = (await L.list({})).items.find((i) => /Aprendizado/.test(i.title)); return L.setProgress({ id: it.id, page: 3, addMinutes: 12 }); })()`); await wait(600);
      check(await js(`/de 60 min/.test(document.querySelector('.goals-box').textContent) && /de 5 obras/.test(document.querySelector('.goals-box').textContent)`), 'metas semanal e anual exibidas');
      check((await lib(`(await L.stats()).readingLog`)) && Object.values(await lib(`(await L.stats()).readingLog`)).some((m) => m >= 12), 'tempo de leitura registrado por dia');
      await click('.rcard.wide [data-rstat="lido"]'); await wait(500);
      check(await lib(`(await L.stats()).finished.length`) >= 1, 'marcar como lido registra a data de conclusão');
      await shot('lib-11c-acompanhamento');

      // ---- Arquivo (gaveta) e paleta de comandos ----
      await js(`window.__lib.openArquivo('local'); true`);
      check(await until(`!document.getElementById('backstage').hidden && /Biblioteca/.test(document.querySelector('#backstage .bs-content h1').textContent) && document.getElementById('arPath').textContent.includes('biblioteca')`), 'Arquivo mostra a pasta da biblioteca temporária');
      await shot('lib-12-arquivo');
      await click('#backstage [data-sec="prefs"]');
      check(await js(`!!document.getElementById('prStyle')`), 'preferências de citação');
      await key('Escape');
      check(await until(`document.getElementById('backstage').hidden`), 'Esc fecha o Arquivo');
      await js(`window.__lib.go('library'); true`); await wait(400);
      await key('K', ['control']);
      check(await until(`!!document.querySelector('.cmdk:not([hidden])')`), 'Ctrl+K abre a paleta de comandos');
      await js(`(() => { const i = document.querySelector('.cmdk input'); i.value = 'aprendizado'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      check(await until(`[...document.querySelectorAll('.cmdk-it .nm')].some((n) => /Aprendizado profundo/.test(n.textContent))`), 'a paleta acha referências e comandos');
      await shot('lib-13-paleta');
      await key('Escape');

      // ---- teclado: Del manda para a Lixeira e desfaz ----
      await js(`(() => { const row = [...document.querySelectorAll('#lvList .row')].find((r) => /Guia de escrita/.test(r.textContent)); row.click(); document.querySelector('#lvList').focus(); return true; })()`);
      await key('Delete');
      check(await until(`window.__lib.S.stats.items === 6 && window.__lib.S.stats.trash === 1`), 'Del move para a Lixeira');
      await lib(`L.restore({ ids: (await L.list({ trash: true })).items.map((i) => i.id) })`);
      check(await until(`window.__lib.S.stats.items === 7`), 'restaurar da Lixeira');

      // ---- 1000 px e paleta Tradicional ----
      await js(`window.__lib.go('library'); true`);
      await size(1000, 720);
      check(await js(`document.documentElement.scrollWidth <= window.innerWidth + 1`), 'sem rolagem horizontal da página em 1000 px');
      await shot('lib-20-1000-biblioteca');
      check(await js(`document.querySelector('.lv .lv-tree').getClientRects().length === 0 && document.querySelector('.lv .lv-detail').getClientRects().length === 0`), 'em 1000 px os painéis laterais começam fechados');
      await click('#ribbon [data-lb="filters"]'); check(await until(`!!document.querySelector('.menu .mi')`), 'botão de filtros em janelas estreitas'); await key('Escape');
      await js(`(() => { document.querySelector('#lvList .row').click(); return true; })()`);
      await click('#ribbon [data-lb="detail"]'); await wait(300);
      check(await js(`document.documentElement.scrollWidth <= window.innerWidth + 1 && document.querySelector('.lv .lv-detail').getClientRects().length > 0`), 'detalhes abrem como camada em 1000 px');
      await shot('lib-20b-1000-detalhes');
      await click('#ribbon [data-lb="detail"]');
      await js(`window.__lib.go('overview'); true`); await wait(500);
      check(await js(`document.documentElement.scrollWidth <= window.innerWidth + 1`), 'visão geral cabe em 1000 px');
      await shot('lib-21-1000-visao-geral');
      await js(`window.__lib.go('projects'); true`); await wait(300);
      await js(`window.__lib.openAdd({ text: '10.1038/nature14539' }); true`); await until(`!!document.querySelector('.ad-card')`);
      await shot('lib-22-1000-adicionar');
      await key('Escape'); await wait(200);
      await pal('tradicional');
      await js(`window.__lib.go('overview'); true`); await wait(400); await shot('lib-23-1000-tradicional-visao-geral');
      await size(1366, 860);
      await js(`window.__lib.go('library'); true`); await wait(500);
      await js(`(() => { const row = document.querySelector('#lvList .row'); row.click(); return true; })()`); await wait(300);
      await shot('lib-24-tradicional-biblioteca');
      await js(`window.__lib.go('projects'); true`); await wait(400); await shot('lib-25-tradicional-projetos');
      await pal('cereja');

      // ---- Início: o logo e o item voltam à tela inicial ----
      await js(`window.__lib.go('overview'); true`);
      check(await js(`!!document.querySelector('#tabs .rail-home') && !!document.querySelector('#tabs .rail-start')`), 'logo e item Início no menu lateral');
      await click('#tabs .rail-start');
      check(await until(`location.pathname.endsWith('start.html')`, 15000), 'Início volta à tela inicial');
      check(await until(`!!document.querySelector('#modes [data-tool="library"]')`, 10000), 'cartão Biblioteca na tela inicial');
      await click('#modes [data-tool="library"]');
      check(await until(`!document.getElementById('projects').hidden && document.querySelectorAll('#pjGrid .pj[data-path]').length === 1`, 10000), 'tela de projetos da Biblioteca lista o projeto');
      await shot('lib-26-inicio-projetos');
      await click('#pjGrid .pj[data-path]');
      check(await until(`location.pathname.endsWith('library.html')`, 15000), 'abrir o projeto leva à Biblioteca');
      check(await until(`!!document.querySelector('.pd-hero')`, 15000), 'a Biblioteca abre direto no projeto escolhido');

      const bad = consoleErr.filter((m) => !/Autofill|DevTools|ResizeObserver/i.test(m));
      check(bad.length === 0, `sem erros no console (${bad.slice(0, 3).join(' | ')})`);
    } catch (e) {
      errors.push(`exceção: ${e && e.stack ? e.stack : e}`);
      console.log('FALHOU - exceção:', e);
    }
    console.log(errors.length ? `\n${errors.length} falha(s)` : '\ntudo certo');
    app.exit(errors.length ? 1 : 0);
  });
};
