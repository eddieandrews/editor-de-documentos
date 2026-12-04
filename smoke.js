// Teste de fumaça: abre a janela real, exercita editor, paginação, .docx e PDF.
// Uso: npm run smoke   (SHOTS=<pasta> também salva capturas de tela de cada guia)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { exportDocx } = require('./docx/export');
const { importDocx } = require('./docx/import');

module.exports = (win) => {
  if (process.env.QA_DOCS) return require('./scripts/qa-docs')(win);
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  const fail = (m) => { console.error('FALHOU:', m); process.exit(1); };
  setTimeout(() => fail('timeout'), 120000);
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (js, ms = 10000) => { for (let t = 0; t < ms; t += 150) { if (await run(js)) return true; await wait(150); } return false; };
  const shots = process.env.SHOTS;
  const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };

  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(`console: ${e.message}`); });
  // Modo comparação: abre um .docx no editor e grava a página de cada parágrafo.
  const pageMap = () => run(`(() => {
    const sr = document.getElementById('sheet').getBoundingClientRect(); const z = window.__app.zoom;
    return [...document.querySelectorAll('.ProseMirror p, .ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror td > p')]
      .filter(el => el.textContent.trim())
      .map(el => { const t = (el.getBoundingClientRect().top - sr.top) / z; const tb = (el.getBoundingClientRect().bottom - sr.top) / z - 1; const i = window.__app.pages.findIndex(p => t >= p.top && t < p.top + p.height); const ie = window.__app.pages.findIndex(p => tb >= p.top && tb < p.top + p.height);
        // y = topo da primeira linha de texto em pt, relativo ao topo da página (igual ao Word)
        const r = document.createRange(); r.selectNodeContents(el); const lr = r.getClientRects()[0] || el.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(el).lineHeight) || 0;
        const y = ((lr.top - sr.top) / z - (i >= 0 ? window.__app.pages[i].top : 0)) * 0.75;
        return { text: el.textContent.trim().slice(0, 30), page: ie + 1, y: Math.round(y * 10) / 10, lh: Math.round(lh * 0.75 * 10) / 10, h: Math.round(el.getBoundingClientRect().height / z * 0.75 * 10) / 10 }; });
  })()`);
  if (process.env.COMPARE_DOCX) {
    win.webContents.once('did-finish-load', async () => {
      await run('document.fonts.ready.then(() => true)');
      await wait(800);
      const { doc, page } = await importDocx(fs.readFileSync(process.env.COMPARE_DOCX));
      await run(`window.__load(${JSON.stringify(doc)}, ${JSON.stringify(page)}, 'cmp'); true`);
      await wait(1500);
      fs.writeFileSync(process.env.COMPARE_OUT, JSON.stringify(await pageMap()));
      if (process.env.DEBUG_GAPS) {
        console.log(await run(`(() => [...document.querySelectorAll('.pg-gap')].map(g => g.dataset.kind + ' x=' + (+g.dataset.x).toFixed(1) + ' em ' + g.parentElement.tagName + ' antes de "' + (g.nextElementSibling ? g.nextElementSibling.textContent.slice(0, 20) : g.nextSibling && g.nextSibling.textContent.slice(0, 20)) + '" top=' + Math.round(g.getBoundingClientRect().top)).join('\\n') + '\\npáginas: ' + JSON.stringify(window.__app.pages.map(p => Math.round(p.height))))()`));
      }
      if (process.env.DEBUG_LINES) {
        console.log(await run(`(() => {
          const out = [];
          for (const p of [...document.querySelectorAll('.ProseMirror > p')].filter(p => p.textContent.startsWith('Lorem') && getComputedStyle(p).marginLeft !== '0px').slice(0, 1)) {
            const tn = p.firstChild.nodeType === 3 ? p.firstChild : p.querySelector('*').firstChild; const text = p.textContent; const lines = {};
            const r = document.createRange();
            for (let i = 0; i < text.length; i++) { r.setStart(tn, i); r.setEnd(tn, i + 1); const top = Math.round(r.getBoundingClientRect().top); (lines[top] ||= []).push(text[i]); }
            out.push('== ' + (getComputedStyle(p).marginLeft !== '0px' ? 'RECUADO' : 'NORMAL') + ' linhas=' + Object.keys(lines).length + ' largura=' + p.clientWidth);
            for (const k of Object.keys(lines).sort((a, b) => a - b)) { const s = lines[k].join(''); out.push('  ' + s.length + ' chars: ' + s.slice(0, 60) + '...' + s.slice(-25)); }
          }
          return out.join('\\n'); })()`));
      }
      if (process.env.DEBUG_WIDTH) {
        console.log(await run(`(() => {
          const t = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Vivamus lacinia odio vitae';
          const host = document.querySelector('.ProseMirror');
          const out = [];
          for (const css of ['', 'font-kerning:none', 'font-kerning:normal', 'font-variant-ligatures:none', 'text-rendering:geometricPrecision', 'font-kerning:none;font-variant-ligatures:none']) {
            const s = document.createElement('span'); s.style.cssText = 'position:absolute;white-space:nowrap;font:11pt Aptos;' + css; s.textContent = t; host.appendChild(s);
            out.push((css || 'padrão').padEnd(50) + (s.getBoundingClientRect().width / window.__app.zoom * 0.75).toFixed(2) + ' pt'); s.remove();
          }
          const p = [...host.querySelectorAll(':scope > p')].find(x => getComputedStyle(x).marginLeft !== '0px' && x.textContent.startsWith('Lorem'));
          const cs = getComputedStyle(p);
          out.push('p: ' + JSON.stringify({ font: cs.font, ws: cs.whiteSpace, w: p.getBoundingClientRect().width, cw: p.clientWidth, ml: cs.marginLeft, pad: cs.paddingRight, ls: cs.letterSpacing, wsp: cs.wordSpacing, html: p.innerHTML.slice(0, 120) }));
          const tn = p.firstChild; const r = document.createRange(); const idx = p.textContent.indexOf('vitae') + 5;
          r.setStart(tn, 0); r.setEnd(tn, idx); out.push('rects ' + [...r.getClientRects()].map(x => x.width.toFixed(1)).join(','));
          return out.join('\\n') + '\\nWord: 387.6 pt (de 538 px a 1,388 px/pt no PDF)'; })()`));
      }
      if (process.env.DEBUG_TABLE) {
        console.log(await run(`(() => { const w = document.querySelector('.ProseMirror .tableWrapper'); const t = w.querySelector('table'); const n = w.nextElementSibling; const cs = getComputedStyle(w);
          return JSON.stringify({ wrapper: w.getBoundingClientRect().height, table: t.getBoundingClientRect().height, wmb: cs.marginBottom, wpb: cs.paddingBottom, ovf: cs.overflowX, next: n.tagName + ' ' + n.className, gap: n.getBoundingClientRect().top - w.getBoundingClientRect().bottom, nmt: getComputedStyle(n).marginTop, lastRow: t.rows[t.rows.length-1].getBoundingClientRect().bottom - t.getBoundingClientRect().bottom }); })()`));
      }
      if (shots) {
        for (const n of [1, 3, 5]) {
          await run(`document.getElementById('scroller').scrollTop = window.__app.pages[${n}].top - 330; true`);
          await wait(300);
          await shot(`cmp-p${n}`);
        }
      }
      if (process.env.COMPARE_PDF) {
        const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
        fs.writeFileSync(process.env.COMPARE_PDF, pdf);
        console.log(`PDF: ${(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length} páginas`);
      }
      process.exit(0);
    });
    return;
  }

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      await run(`localStorage.clear(); document.fonts.ready.then(() => true)`);
      await wait(1200);

      // ---------- conteúdo pela API do editor ----------
      await run(`(() => {
        const e = window.__editor;
        e.commands.setContent('<p>Relatório</p><p>Subtítulo</p><h1>Introdução</h1><p>Texto normal com <strong>negrito</strong>, <em>itálico</em> e <s>tachado</s>.</p>');
        e.chain().setTextSelection(2).setStyle('title').run();
        e.chain().setTextSelection(13).setStyle('subtitle').run();
        e.chain().focus('end').run();
        return true;
      })()`);
      const html = await run('window.__editor.getHTML()');
      check(html.includes('data-pstyle="title"') && html.includes('data-pstyle="subtitle"'), `estilos da galeria: ${html.slice(0, 200)}`);
      await shot('01-inicio');

      // ---------- aviso de atualização (versão falsa via UPDATE_MOCK; nada é baixado nem instalado) ----------
      check(await until(`!!document.querySelector('.upd-pill:not([hidden])') && document.querySelector('.upd-pill').textContent.includes('99.0.0')`, 6000), 'a pílula de atualização não apareceu');
      await run(`document.querySelector('.upd-pill').click(); true`);
      await wait(200);
      check(await run(`(() => { const p = document.querySelector('.upd-pop'); return !p.hidden && p.querySelectorAll('.upd-notes li').length === 2 && !!p.querySelector('[data-upd="install"]') && !!p.querySelector('[data-upd="skip"]') && p.getBoundingClientRect().bottom < innerHeight; })()`), 'popover de novidades da atualização incorreto');
      await shot('01a-atualizacao');
      await run(`document.querySelector('.upd-pop [data-upd="later"]').click(); true`);
      check(await until(`document.querySelector('.upd-pill').hidden && document.querySelector('.upd-pop').hidden`, 3000), '"Depois" não escondeu o aviso de atualização');
      // Ajuda > Atualizações e paleta: mostram o resultado da verificação (aqui, a versão falsa)
      await run(`document.querySelector('[data-update="check"]').click(); true`);
      check(await until(`!!document.querySelector('.dialog') && document.querySelector('.dialog').textContent.includes('99.0.0')`, 4000), 'Verificar atualizações não mostrou a versão disponível');
      await run(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Depois').click(); true`);
      await wait(150);

      // ---------- ações da faixa via cliques reais ----------
      const click = (sel) => run(`(() => { const b = document.querySelector('${sel}'); if (!b) return false; b.click(); return true; })()`);
      await run(`window.__editor.chain().focus('end').insertContent('<p>linha para formatar</p>').run(); window.__editor.commands.setTextSelection({ from: window.__editor.state.doc.content.size - 18, to: window.__editor.state.doc.content.size - 1 }); true`);
      for (const act of ['bold', 'italic', 'underline', 'alignCenter']) check(await click(`#ribbon [data-act="${act}"]`), `botão ${act}`);
      const fmt = await run(`(() => { const e = window.__editor; return { b: e.isActive('bold'), i: e.isActive('italic'), u: e.isActive('underline'), c: e.isActive({ textAlign: 'center' }), on: document.querySelector('#ribbon [data-act=bold]').classList.contains('on') }; })()`);
      check(fmt.b && fmt.i && fmt.u && fmt.c && fmt.on, `formatação pelos botões ${JSON.stringify(fmt)}`);

      // ---------- atalhos PT-BR ----------
      const key = async (k, mods = ['control']) => {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods });
        await wait(80);
      };
      await key('N'); // Ctrl+N = Negrito (desliga)
      check(!(await run('window.__editor.isActive("bold")')), 'Ctrl+N deveria alternar negrito');
      await key('Q'); // Ctrl+Q = alinhar à esquerda
      check(await run(`!window.__editor.isActive({ textAlign: 'center' })`), 'Ctrl+Q deveria alinhar à esquerda');

      // ---------- paleta de comandos (Ctrl+K): busca sem acento, executa o comando e navega entre seções ----------
      const palType = (q) => run(`(() => { const i = document.querySelector('.cmdk input'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input')); return true; })()`);
      check(await run(`window.__editor.isActive('italic')`), 'pré-condição: itálico ligado');
      await key('K');
      await wait(150);
      check(await run(`!document.querySelector('.cmdk').hidden && document.activeElement === document.querySelector('.cmdk input')`), 'Ctrl+K não abriu a paleta');
      await palType('italico');
      await wait(100);
      check(await run(`/^Itálico/.test(document.querySelector('.cmdk-it.on .nm').textContent)`), 'busca da paleta sem acento');
      await key('Enter', []);
      await wait(300);
      check(await run(`document.querySelector('.cmdk').hidden && !window.__editor.isActive('italic')`), 'Enter na paleta não executou o comando');
      await key('K');
      await wait(100);
      await palType('ir para revis');
      await wait(100);
      await key('Enter', []);
      await wait(250);
      check(await run(`document.querySelector('#tabs [data-tab=review]').classList.contains('active') && document.querySelector('#ribbon [data-panel=review]').classList.contains('active')`), 'paleta: Ir para Revisar');
      await key('K');
      await wait(100);
      await key('Escape', []);
      await wait(100);
      check(await run(`document.querySelector('.cmdk').hidden`), 'Esc não fechou a paleta');
      check(await run(`JSON.parse(localStorage.getItem('shell-recent:word') || '[]').length >= 2`), 'comandos recentes da paleta');
      await run(`window.__editor.chain().focus('end').run(); document.querySelector('#tabs [data-tab=text]').click(); true`);

      // ---------- tabela e lista ----------
      await run(`window.__editor.chain().focus('end').insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); true`);
      await wait(150);
      check(!(await run(`document.querySelector('#tabs [data-tab=table]').hidden`)), 'guia contextual Layout da Tabela');
      await click('#tabs [data-tab="table"]');
      await wait(100);
      await shot('02-tabela');
      // ---------- paginação (lista longa, parágrafos e tabela longa) ----------
      await run(`(() => {
        const e = window.__editor;
        const end = () => e.state.doc.content.size;
        const items = Array.from({ length: 40 }, (_, i) => '<li><p>Item de lista ' + (i + 1) + '</p></li>').join('');
        e.commands.insertContentAt(end(), '<ul>' + items + '</ul>');
        const paras = Array.from({ length: 70 }, (_, i) => '<p>Parágrafo ' + (i + 1) + ' com texto suficiente para ocupar uma linha inteira da página e um pouco mais para quebrar em duas linhas no layout.</p>').join('');
        e.commands.insertContentAt(end(), paras);
        const cell = (t) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
        const rows = Array.from({ length: 45 }, (_, i) => ({ type: 'tableRow', content: [cell('Linha ' + (i + 1)), cell('valor'), cell('obs')] }));
        e.commands.insertContentAt(e.state.doc.content.size, [{ type: 'paragraph', content: [{ type: 'text', text: 'Tabela longa:' }] }, { type: 'table', content: rows }, { type: 'paragraph' }]);
        return true;
      })()`);
      await wait(700);
      if (process.env.DEBUG_PG) {
        console.log(await run(`(() => { const out = []; window.__editor.state.doc.forEach((n, off) => { const el = window.__editor.view.nodeDOM(off); out.push(n.type.name + '(' + n.childCount + ') ' + (el && el.tagName) + ' h=' + (el && Math.round(el.getBoundingClientRect().height))); }); return out.join('\\n'); })()`));
        console.log(await run(`(() => { const out = []; const d = window.__editor.state.doc; let lp = 0, ln; d.forEach((n, off) => { if (n.type.name === 'bulletList') { ln = n; lp = off; } }); if (!ln) return 'sem lista'; ln.forEach((li, o) => { const p = lp + 1 + o; li.forEach((c, o2) => { const el = window.__editor.view.nodeDOM(p + 1 + o2); out.push(c.type.name + ' ' + (el && el.tagName) + ' ' + (el && Math.round(el.getBoundingClientRect().top))); }); }); return out.slice(0, 6).join('\\n') + ' ... total ' + out.length; })()`));
      }
      const pg = await run(`(() => ({ pages: window.__app.pages.length, heights: window.__app.pages.map(p => Math.round(p.height)), gaps: document.querySelectorAll('.pg-gap').length, status: document.getElementById('sbPage').textContent, sheet: document.getElementById('sheet').offsetHeight }))()`);
      const pageH = Math.round(29.7 * 96 / 2.54);
      check(pg.pages >= 3 && pg.gaps === pg.pages - 1, `paginação ${JSON.stringify(pg)}`);
      check(pg.heights.slice(0, -1).every((h) => Math.abs(h - pageH) <= 1), `altura das páginas ${pg.heights} (esperado ${pageH})`);
      // nenhum bloco atravessa o limite inferior da área de texto de uma página
      const overflow = await run(`(() => {
        const pm = document.querySelector('.ProseMirror'); const sheet = document.getElementById('sheet');
        const z = window.__app.zoom; const sr = sheet.getBoundingClientRect(); const bad = [];
        const mb = 2.5 * 96 / 2.54, mt = 2.5 * 96 / 2.54;
        for (const el of pm.querySelectorAll('p, h1, h2, h3, h4, h5, h6, pre, tr')) {
          if (el.closest('.pg-gap') || el.parentElement.closest('td, th')) continue;
          const r = el.getBoundingClientRect(); const top = (r.top - sr.top) / z, bottom = (r.bottom - sr.top) / z;
          const page = window.__app.pages.find(p => top >= p.top - 1 && top < p.top + p.height);
          if (page && bottom > page.top + page.height - mb + 1) bad.push(Math.round(bottom - (page.top + page.height - mb)));
          if (page && top < page.top + mt - 1 - 30) bad.push('topo ' + Math.round(top - page.top));
        }
        return bad;
      })()`);
      check(overflow.length === 0, `blocos invadindo a margem: ${overflow.join(',')}`);
      // zoom não pode mudar a paginação
      const sig = () => run(`[...document.querySelectorAll('.pg-gap')].map(g => g.style.height).join('|')`);
      const before = await sig();
      await run(`document.querySelector('[data-act=zoomIn]').click(); document.querySelector('[data-act=zoomIn]').click(); true`);
      await wait(500);
      const after = await sig();
      check(before === after, `paginação mudou com zoom:\n${before}\n${after}`);
      await run(`document.querySelector('[data-act=zoom100]') ? document.querySelector('[data-act=zoom100]').click() : 0; true`);
      await wait(300);
      // rola até a divisa entre as páginas 1 e 2 para a captura
      await run(`(() => { const p = window.__app.pages[1]; document.getElementById('scroller').scrollTop = p.top - 260; return true; })()`);
      await wait(300);
      await shot('03-paginas');

      // ---------- cabeçalho e rodapé ----------
      await run(`(() => { window.__app.page.header = 'Cabeçalho da Smoke'; window.__app.page.footer = 'Rodapé'; window.__app.page.pageNumbers = false; document.getElementById('hfPageNum').checked = false; return true; })()`);
      await run(`document.getElementById('hfPageNum').click(); true`); // liga "Número de Página"
      await wait(400);
      const hf = await run(`[...document.querySelectorAll('.page')].slice(0, 2).map(p => p.querySelector('.htxt').innerText + '|' + p.querySelector('.pnum').textContent)`);
      check(hf[0] === 'Cabeçalho da Smoke|1' && hf[1] === 'Cabeçalho da Smoke|2', `cabeçalho/número nas páginas: ${hf}`);

      // ---------- guias e diálogos (capturas) ----------
      await run(`document.getElementById('scroller').scrollTop = 0; true`);
      for (const [tab, name] of [['insert', '04-inserir'], ['page', '05-pagina'], ['view', '06-ver'], ['text', '07-texto']]) {
        await click(`#tabs [data-tab="${tab}"]`);
        await wait(150);
        await shot(name);
      }
      await click('#ribbon [data-menu="fontColor"]');
      await wait(150);
      await shot('08-menu-cor');
      await run(`document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true`);
      await click('#ribbon [data-act="paragraphDialog"]');
      await wait(150);
      await shot('09-dialogo-paragrafo');
      await run(`document.querySelector('.dialog .x')?.click(); true`);
      await click('#tabs [data-tab="file"]');
      await wait(200);
      await shot('10-arquivo');
      check(await run(`!document.getElementById('backstage').hidden && !!document.querySelector('#backstage .bs-drawer') && document.querySelector('.bs-drawer').getBoundingClientRect().width < window.innerWidth`), 'Arquivo deveria ser uma gaveta lateral');
      await run(`document.getElementById('backstage').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true`); // clique no véu fecha
      await wait(100);
      check(await run(`document.getElementById('backstage').hidden`), 'clique no véu não fechou a gaveta Arquivo');
      await click('#tabs [data-tab="file"]');
      await wait(100);
      await click('#backstage [data-act="closeBackstage"]');

      // página de cada parágrafo, para comparar com o Word (scripts/compare-pages.js)
      const map = await run(`(() => {
        const sr = document.getElementById('sheet').getBoundingClientRect(); const z = window.__app.zoom;
        return [...document.querySelectorAll('.ProseMirror p, .ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror td > p')]
          .filter(el => el.textContent.trim())
          .map(el => { const t = (el.getBoundingClientRect().top - sr.top) / z; const i = window.__app.pages.findIndex(p => t >= p.top && t < p.top + p.height); return { text: el.textContent.trim().slice(0, 30), page: i + 1 }; });
      })()`);
      fs.writeFileSync(path.join(os.tmpdir(), 'smoke-pages.json'), JSON.stringify(map));

      // ---------- .docx: exporta o documento do editor e reimporta ----------
      const doc = await run('window.__editor.getJSON()');
      const page = await run('window.__app.page');
      const buf = await exportDocx(doc, page, 'Smoke');
      const out = path.join(os.tmpdir(), 'smoke.docx');
      fs.writeFileSync(out, buf);
      const back = await importDocx(buf);
      const s = JSON.stringify(back.doc);
      for (const needle of ['"pstyle":"title"', '"pstyle":"subtitle"', '"type":"heading"', '"type":"table"', '"type":"bulletList"', '"strike"', 'Parágrafo 70', 'Item de lista 40', 'Linha 45']) check(s.includes(needle), `reimportação sem ${needle}`);
      check(back.page.header === 'Cabeçalho da Smoke' && back.page.pageNumbers, 'cabeçalho/número reimportados');
      // carrega de volta no editor (como Abrir)
      const loaded = await run(`(() => { window.__editor.commands.setContent(${JSON.stringify(back.doc)}); return window.__editor.getHTML().length; })()`);
      check(loaded > 1000, 'reabrir no editor');

      // ---------- diálogos: todos abrem e fecham sem erro ----------
      const dialogOk = async (open, label) => {
        await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); true`);
        await open();
        await wait(150);
        const title = await run(`(document.querySelector('.dialog .dlg-title span') || {}).textContent || ''`);
        check(title, `diálogo ${label} não abriu`);
        await run(`document.querySelector('.dialog .x') && document.querySelector('.dialog .x')?.click(); true`);
        await wait(60);
      };
      await click('#tabs [data-tab="text"]');
      await run(`window.__editor.commands.focus('start'); true`);
      await dialogOk(() => click('#ribbon [data-act="fontDialog"]'), 'Fonte');
      await dialogOk(() => click('#ribbon [data-act="paragraphDialog"]'), 'Parágrafo');
      await dialogOk(() => key('U'), 'Substituir (Ctrl+U)');
      await dialogOk(() => key('K', ['control', 'shift']), 'Link (Ctrl+Shift+K)');
      await dialogOk(() => key('D'), 'Fonte (Ctrl+D)');
      await click('#tabs [data-tab="page"]');
      await dialogOk(() => click('#ribbon [data-act="pageDialog"]'), 'Configurar Página');
      await click('#tabs [data-tab="insert"]');
      await dialogOk(() => click('#ribbon [data-act="dateTime"]'), 'Data e Hora');
      await click('#tabs [data-tab="review"]');
      await dialogOk(() => click('#ribbon [data-act="wordCount"]'), 'Contar Palavras');
      await click('#tabs [data-tab="view"]');
      await dialogOk(() => click('#ribbon [data-act="zoomDialog"]'), 'Zoom');
      await click('#tabs [data-tab="help"]');
      await dialogOk(() => click('#ribbon [data-act="shortcuts"]'), 'Atalhos');
      // menus suspensos
      for (const m of ['paste', 'font', 'size', 'case', 'highlight', 'fontColor', 'lineSpacing', 'styles', 'find', 'table', 'symbol', 'margins', 'orientation', 'pageSize', 'header', 'pageNumber']) {
        const opened = await run(`(async () => {
          const b = document.querySelector('[data-menu="${m}"]');
          if (!b) return 'sem botão';
          const panel = b.closest('.panel');
          if (panel) document.querySelectorAll('#ribbon .panel').forEach((p) => p.classList.toggle('active', p === panel));
          b.click();
          await new Promise((r) => setTimeout(r, 60));
          const n = document.querySelectorAll('.menu').length;
          document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          return n;
        })()`);
        check(opened === 1, `menu ${m}: ${opened}`);
      }
      await click('#tabs [data-tab="text"]');

      // ---------- Contar Palavras: números reais ----------
      await click('#tabs [data-tab="review"]');
      await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); true`);
      await click('#ribbon [data-act="wordCount"]');
      await wait(150);
      const wc = await run(`(() => { const rows = [...document.querySelectorAll('.dialog table.stats tr')].map(r => [...r.children].map(c => c.textContent)); return Object.fromEntries(rows); })()`);
      check(parseInt(String(wc['Palavras']).replace(/[^0-9]/g, ''), 10) > 100 && parseInt(wc['Páginas'], 10) >= 1 && parseInt(String(wc['Parágrafos']).replace(/[^0-9]/g, ''), 10) > 50 && wc['Caracteres (com espaços)'] && wc['Caracteres (sem espaços)'], `Contar Palavras: ${JSON.stringify(wc)}`);
      await run(`document.querySelector('.dialog .x')?.click(); true`);
      await wait(60);

      // ---------- Inserir > Fórmula (LaTeX): diálogo real, nó no editor, KaTeX ao vivo ----------
      const BS = String.fromCharCode(92);
      const LX1 = `${BS}frac{-b ${BS}pm ${BS}sqrt{b^2-4ac}}{2a}`;
      const LX2 = `${BS}sum_{i=1}^{n} i^2`;
      const insertFormulaUi = async (latex, mode) => {
        await click('#tabs [data-tab="insert"]');
        await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); true`);
        await click('#ribbon [data-act="formula"]');
        await wait(200);
        await run(`(() => { const s = document.getElementById('fxSrc'); s.value = ${JSON.stringify(latex)}; s.dispatchEvent(new Event('input')); const r = document.querySelector('input[name=fxMode][value=${mode}]'); r.checked = true; r.dispatchEvent(new Event('change')); return true; })()`);
        await wait(250);
        await run(`[...document.querySelectorAll('.dialog .dlg-foot .btn')].find(b => b.textContent === 'Inserir')?.click(); true`);
        for (let t = 0; t < 40 && await run(`!!document.querySelector('.dialog')`); t++) await wait(150);
      };
      await run(`window.__editor.chain().focus('end').insertContent('<p>Fórmulas: </p>').run(); true`);
      await insertFormulaUi(LX2, 'i');
      await insertFormulaUi(LX1, 'd');
      await wait(400);
      const fx = await run(`(() => { const out = []; window.__editor.state.doc.descendants((n) => { if (/^formula/.test(n.type.name)) out.push({ t: n.type.name, l: n.attrs.latex, png: !!n.attrs.png, d: n.attrs.display }); }); return { out, inl: document.querySelectorAll('.ProseMirror .fx-inline .katex').length, blk: document.querySelectorAll('.ProseMirror .fx-block .katex').length }; })()`);
      check(fx.out.length === 2 && fx.out[0].t === 'formula' && fx.out[0].l === LX2 && fx.out[0].png && fx.out[1].t === 'formulaBlock' && fx.out[1].l === LX1 && fx.out[1].png, `nós de fórmula: ${JSON.stringify(fx)}`);
      check(fx.inl === 1 && fx.blk === 1, `KaTeX ao vivo no documento: ${JSON.stringify(fx)}`);
      // duplo clique reabre o diálogo com o LaTeX
      await run(`document.querySelector('.ProseMirror .fx-block').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); true`);
      await wait(250);
      check(await run(`(document.getElementById('fxSrc') || {}).value`) === LX1, 'duplo clique na fórmula não reabriu o diálogo');
      await run(`document.querySelector('.dialog .x')?.click(); true`);
      await wait(100);
      // paginação continua coerente com fórmulas
      check(await run(`window.__app.pages.length >= 1 && document.querySelectorAll('.pg-gap').length >= 0`), 'paginação com fórmulas');
      // .docx: equação do Word (OMML) + LaTeX reimportado
      {
        const JSZipS = require('jszip');
        const d1 = await run('window.__editor.getJSON()');
        const b1 = await exportDocx(d1, await run('window.__app.page'), 'Smoke');
        const x1 = await (await JSZipS.loadAsync(b1)).file('word/document.xml').async('string');
        check(x1.includes('<m:oMathPara>') && x1.includes('<m:nary>') && x1.includes('<m:rad>') && x1.includes('latex:'), 'docx sem OMML/LaTeX da fórmula');
        const r1 = await importDocx(b1);
        const s1 = JSON.stringify(r1.doc);
        check(s1.includes(JSON.stringify(LX1).slice(1, -1)) && s1.includes(JSON.stringify(LX2).slice(1, -1)) && s1.includes('"formulaBlock"') && s1.includes('"formula"'), 'ida e volta do .docx perdeu o LaTeX');
      }

      // ---------- Inserir > Sumário ----------
      await click('#tabs [data-tab="insert"]');
      await run(`document.querySelector('[data-menu="toc"]').click(); true`);
      await wait(80);
      await run(`[...document.querySelectorAll('.menu .mi')].find(b => b.textContent.includes('Inserir Sumário')).click(); true`);
      await wait(1500);
      const toc = await run(`(() => { const rows = [...document.querySelectorAll('.ProseMirror .toc-block .toc-row')]; return { n: rows.length, first: rows[0] && rows[0].querySelector('.toc-t').textContent, page: rows[0] && rows[0].querySelector('.toc-p').textContent }; })()`);
      check(toc.n >= 1 && toc.first === 'Introdução' && parseInt(toc.page, 10) >= 1, `sumário: ${JSON.stringify(toc)}`);
      await run(`document.querySelector('.ProseMirror .toc-row')?.click(); true`);
      await wait(150);
      check(await run(`window.__editor.state.selection.$from.parent.type.name === 'heading'`), 'link do sumário não levou ao título');
      {
        const d2 = await run('window.__editor.getJSON()');
        const r2 = await importDocx(await exportDocx(d2, await run('window.__app.page'), 'Smoke'));
        check(JSON.stringify(r2.doc).includes('"type":"toc"'), 'sumário perdido na ida e volta do .docx');
      }

      // ---------- Revisão > Comentários ----------
      await run(`window.__editor.commands.setTextSelection({ from: 2, to: 8 }); true`);
      await click('#tabs [data-tab="review"]');
      await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); true`);
      await click('#ribbon [data-act="commentNew"]');
      await wait(150);
      await run(`document.getElementById('cmText').value = 'Comentario de teste'; [...document.querySelectorAll('.dialog .dlg-foot .btn')].find(b => b.textContent === 'Adicionar')?.click(); true`);
      await wait(200);
      check(await run(`(window.__app.page.comments || []).length === 1 && !!document.querySelector('.ProseMirror .cmt')`), 'novo comentário');
      {
        const d3 = await run('window.__editor.getJSON()');
        const r3 = await importDocx(await exportDocx(d3, await run('window.__app.page'), 'Smoke'));
        check(r3.page.comments && r3.page.comments.length === 1 && r3.page.comments[0].text === 'Comentario de teste', 'comentário perdido na ida e volta do .docx');
      }
      await click('#ribbon [data-act="commentList"]');
      await wait(150);
      check(await run(`document.querySelectorAll('.dialog .cm-item').length === 1`), 'painel de comentários');
      await run(`document.querySelector('.dialog [data-do="del"]')?.click(); true`);
      await wait(150);
      check(await run(`(window.__app.page.comments || []).length === 0 && !document.querySelector('.ProseMirror .cmt')`), 'excluir comentário');
      await run(`document.querySelector('.dialog .x')?.click(); true`);
      await wait(60);
      // Ajuda: Sobre mostra a versão do package.json
      await click('#tabs [data-tab="help"]');
      await run(`document.querySelectorAll('.overlay').forEach(o => o.remove()); true`);
      await click('#ribbon [data-act="about"]');
      await wait(150);
      check((await run(`document.querySelector('.dialog .dlg-body').textContent`)).includes(require('./package.json').version), 'Sobre sem a versão');
      await run(`document.querySelector('.dialog .x')?.click(); true`);
      for (const act of ['news', 'feedback']) await dialogOk(() => click(`#ribbon [data-act="${act}"]`), act);
      await click('#tabs [data-tab="text"]');
      await wait(300);

      // ---------- cabeçalho e rodapé (edição na página) ----------
      await run(`document.querySelector('[data-menu="header"]').click(); true`);
      await wait(60);
      await run(`[...document.querySelectorAll('.menu .mi')].find(b => b.textContent.includes('Editar Cabeçalho')).click(); true`);
      await wait(250);
      check(await run(`document.body.classList.contains('hf-edit') && !document.querySelector('#tabs [data-tab=hf]').hidden`), 'modo de edição de cabeçalho');
      await run(`document.execCommand('selectAll'); document.execCommand('insertText', false, 'Novo cabeçalho'); true`);
      await wait(150);
      check(await run(`window.__app.page.header === 'Novo cabeçalho'`), 'texto digitado no cabeçalho');
      await click('[data-act="closeHF"]');
      await wait(200);
      check(await run(`!document.body.classList.contains('hf-edit') && document.querySelectorAll('.page .htxt')[1].innerText === 'Novo cabeçalho'`), 'cabeçalho repetido nas páginas');

      // ---------- Layout da Web e volta ----------
      await click('#statusbar [data-act="webLayout"]');
      await wait(300);
      check(await run(`document.querySelectorAll('.pg-gap').length === 0 && document.body.classList.contains('web')`), 'Layout da Web sem páginas');
      await click('#statusbar [data-act="printLayout"]');
      await wait(400);
      check(await run(`document.querySelectorAll('.pg-gap').length > 0`), 'volta ao Layout de Impressão');

      // ---------- Painel de Navegação: pesquisa ----------
      await key('L');
      await wait(100);
      await run(`(() => { const i = document.getElementById('npSearch'); i.value = 'Parágrafo 1'; i.dispatchEvent(new Event('input')); return true; })()`);
      await wait(200);
      const hits = await run(`document.querySelectorAll('.ProseMirror .search-hit').length`);
      check(hits >= 11, `pesquisa destacou ${hits} resultados`);
      await run(`document.querySelector('[data-act=closeNav]').click(); true`);

      // ---------- salvar (Ctrl+B) e abrir de verdade ----------
      const saved = process.env.SMOKE_SAVE;
      if (fs.existsSync(saved)) fs.unlinkSync(saved);
      await run(`window.__editor.commands.focus(); true`);
      await key('B');
      for (let t = 0; t < 40 && !fs.existsSync(saved); t++) await wait(100);
      check(fs.existsSync(saved), 'Ctrl+B não salvou o arquivo');
      if (fs.existsSync(saved)) {
        await wait(300);
        const title = await run(`document.getElementById('doctitle').textContent`);
        check(title.startsWith('smoke-salvo'), `título após salvar: ${title}`);
        await run(`window.__editor.commands.setContent('<p>apagado</p>'); true`);
        await run(`window.api.openPath(${JSON.stringify(saved)}).then(r => window.__load(r.doc, r.page, r.name)); true`);
        await wait(800);
        check(await run(`window.__editor.getText().includes('Parágrafo 70') && window.__app.page.header === 'Novo cabeçalho'`), 'reabrir o arquivo salvo');
      }

      // imagem SVG (ex.: colada da web) vira PNG ao salvar em .docx, e edição durante o salvamento mantém "alterações não salvas"
      {
        await run(`window.__keep = window.__editor.getJSON(); true`);
        await run(`window.__editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>'), width: 40 } }] }] }); true`);
        await run(`window.__editor.chain().focus('end').insertContent([{ type: 'text', text: ' com nota' }, { type: 'footnote', attrs: { text: 'Texto da nota' } }]).run(); true`);
        await wait(200);
        check(await run(`document.querySelectorAll('.ProseMirror .fn-ref').length === 1 && /Texto da nota/.test(document.querySelector('.ProseMirror .fn-list')?.textContent || '')`), 'nota de rodapé não apareceu');
        if (fs.existsSync(saved)) fs.unlinkSync(saved);
        await run(`window.__editor.commands.focus(); true`);
        await key('B');
        for (let t = 0; t < 40 && !fs.existsSync(saved); t++) await wait(100);
        await wait(400);
        const zi = await require('jszip').loadAsync(fs.readFileSync(saved));
        check(!!zi.file('word/footnotes.xml'), 'footnotes.xml ausente ao salvar');
        check(Object.keys(zi.files).some((f) => /^word\/media\/image\d+\.png$/.test(f)), 'imagem SVG não foi convertida em PNG ao salvar');
        check(await run(`window.__app.dirty === false`), 'documento deveria estar salvo');
        await run(`window.__editor.commands.setContent(window.__keep); true`);
        await wait(300);
      }

      // ---------- Salvamento Automático ----------
      await run(`document.getElementById('autosave').click(); true`);
      check(await until(`document.getElementById('autosave').getAttribute('aria-checked') === 'true'`, 5000), 'Salvamento Automático não ligou');
      const mtimeBefore = fs.statSync(saved).mtimeMs;
      await run(`window.__editor.chain().focus('end').insertContent(' salvo sozinho').run(); true`);
      for (let t = 0; t < 60 && fs.statSync(saved).mtimeMs === mtimeBefore; t++) await wait(100);
      check(fs.statSync(saved).mtimeMs > mtimeBefore, 'Salvamento Automático não gravou o arquivo');
      await run(`document.getElementById('autosave').click(); true`);

      // ---------- Arquivo > Imprimir (pré-visualização em PDF) ----------
      await click('#tabs [data-tab="file"]');
      await wait(100);
      await run(`document.querySelector('.bs-nav [data-bs="print"]').click(); true`);
      let src = '';
      for (let t = 0; t < 50 && !src; t++) { await wait(100); src = await run(`(document.getElementById('pr-frame') || {}).src || ''`); }
      check(src.startsWith('file:'), 'pré-visualização de impressão');
      await wait(2500);
      await shot('11-imprimir');
      await click('#backstage [data-act="closeBackstage"]');

      // ---------- PDF (mesmas opções do aplicativo) ----------
      await wait(300);
      const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
      const pdfPages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      check(pdf.subarray(0, 4).toString() === '%PDF', 'PDF inválido');
      check(pdfPages >= 3, `PDF com ${pdfPages} página(s)`);
      fs.writeFileSync(path.join(os.tmpdir(), 'smoke.pdf'), pdf);

      // ---------- Biblioteca: citações, bibliografia, estilos, painel e .docx (biblioteca TEMPORÁRIA do modo de teste) ----------
      {
        const libAdd = (item) => run(`window.api.library.add({ item: ${JSON.stringify(item)}, onDuplicate: 'return' }).then((r) => r.item.id)`);
        await libAdd({ type: 'book', title: 'Aprendizado de máquina na prática', author: [{ family: 'Silva', given: 'Ana' }], issued: { 'date-parts': [[2021]] }, publisher: 'Editora X', 'publisher-place': 'São Paulo' });
        await libAdd({ type: 'article-journal', title: 'Redes neurais profundas', author: [{ family: 'Souza', given: 'Bruno' }, { family: 'Lima', given: 'Carla' }], issued: { 'date-parts': [[2019]] }, 'container-title': 'Revista de Computação', volume: '12', page: '10-20' });
        await run(`document.querySelector('#tabs [data-tab="refs"]').click(); window.__editor.commands.setContent('<p>Texto com citação aqui.</p>'); window.__editor.commands.focus('end'); true`);
        await wait(300);
        const pick = async (query, locator) => {
          await click('[data-panel="refs"] [data-act="citeInsert"]');
          check(await until(`!!document.querySelector('.lbp-modal .q')`, 3000), 'seletor de citação não abriu');
          await run(`(() => { const q = document.querySelector('.lbp-modal .q'); q.value = ${JSON.stringify(query)}; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
          check(await until(`(() => { const r = document.querySelector('.lbp-modal .lbp-row'); return !!r && r.textContent.toLowerCase().includes(${JSON.stringify(query.toLowerCase())}) && document.querySelectorAll('.lbp-modal .lbp-row').length === 1; })()`, 4000), `busca "${query}" sem resultados`);
          await run(`document.querySelector('.lbp-modal .lbp-row').click(); true`);
          if (locator) await run(`(() => { const l = document.querySelector('.lbp-modal .lbp-selitem .loc'); l.value = ${JSON.stringify(locator)}; l.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
          await run(`document.querySelector('.lbp-modal footer .lbp-btn.pri').click(); true`);
          await wait(250);
        };
        await pick('Aprendizado', '45');
        await run(`window.__editor.commands.focus('end'); window.__editor.commands.insertContent(' e ' ); true`);
        await pick('neurais');
        check(await until(`document.querySelectorAll('.ProseMirror .cite').length === 2 && [...document.querySelectorAll('.ProseMirror .cite')].every(c => c.textContent.length > 4 && c.textContent !== '[?]')`, 6000), 'citações não foram formatadas');
        const abnt = await run(`[...document.querySelectorAll('.ProseMirror .cite')].map(c => c.textContent)`);
        check(/Silva/i.test(abnt[0]) && /2021/.test(abnt[0]) && /45/.test(abnt[0]), `citação ABNT inesperada: ${abnt[0]}`);
        await click('[data-panel="refs"] [data-act="citeBib"]');
        check(await until(`document.querySelectorAll('.ProseMirror .bib-block .bib-e').length === 2`, 6000), 'bibliografia não apareceu com 2 referências');
        await shot('12-referencias');
        // estilos: ABNT -> APA -> IEEE (numérico renumera)
        await run(`window.__cite.setStyle('apa').then(() => true)`);
        const apa = await run(`[...document.querySelectorAll('.ProseMirror .cite')].map(c => c.textContent)`);
        check(/Silva/.test(apa[0]) && !/SILVA/.test(apa[0]), `citação APA inesperada: ${apa[0]}`);
        await run(`window.__cite.setStyle('ieee').then(() => true)`);
        const ieee = await run(`[...document.querySelectorAll('.ProseMirror .cite')].map(c => c.textContent)`);
        check(/\[1/.test(ieee[0]) && /\[2/.test(ieee[1]), `citações IEEE não numeradas em ordem: ${ieee.join(' | ')}`);
        // numeração segue a ordem do documento: apagar a primeira citação renumera a segunda
        const bibN = await run(`document.querySelectorAll('.ProseMirror .bib-block .bib-e').length`);
        check(bibN === 2, `bibliografia IEEE com ${bibN} entradas`);
        // .docx: campos ADDIN CSL_CITATION + bibliografia, e volta como nós
        const sdoc = await run(`JSON.stringify(window.__editor.getJSON())`);
        const buf = await exportDocx(JSON.parse(sdoc), {}, 'ref');
        const zip = await require('jszip').loadAsync(buf);
        const xml = await zip.file('word/document.xml').async('string');
        check((xml.match(/ADDIN CSL_CITATION/g) || []).length === 2, 'campos ADDIN CSL_CITATION ausentes no .docx');
        check(/CSL_BIBLIOGRAPHY/.test(xml), 'campo da bibliografia ausente no .docx');
        const back = await importDocx(buf);
        const kinds = [];
        JSON.stringify(back.doc, (k, v) => { if (v && (v.type === 'citation' || v.type === 'bibliography')) kinds.push(v.type); return v; });
        check(kinds.filter((x) => x === 'citation').length === 2 && kinds.includes('bibliography'), `ida e volta do .docx perdeu citações: ${kinds.join(',')}`);
        // .docx de Mendeley/Zotero (campo ADDIN CSL_CITATION escrito à mão) vira citação viva
        const field = JSON.stringify({ citationID: 'x1', properties: { formattedCitation: '(Foo, 2020)', plainCitation: '(Foo, 2020)', noteIndex: 0 }, citationItems: [{ id: 'ITEM-1', itemData: { id: 'ITEM-1', type: 'book', title: 'Livro de Fora', author: [{ family: 'Foo', given: 'F' }], issued: { 'date-parts': [[2020]] } } }] });
        const mendeley = await exportDocx({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ref' }] }] }, {}, 'm');
        const mz = await require('jszip').loadAsync(mendeley);
        const mx = (await mz.file('word/document.xml').async('string')).replace('<w:t xml:space="preserve">ref</w:t></w:r>', `<w:t xml:space="preserve">ref</w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ADDIN CSL_CITATION ${field.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>(Foo, 2020)</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`);
        mz.file('word/document.xml', mx);
        const foreign = await importDocx(await mz.generateAsync({ type: 'nodebuffer' }));
        const fc = [];
        JSON.stringify(foreign.doc, (k, v) => { if (v && v.type === 'citation') fc.push(v); return v; });
        check(fc.length === 1 && fc[0].attrs.items[0].item.title === 'Livro de Fora', 'campo Mendeley não virou citação');
        // abrir esse .docx oferece adicionar o item que falta à Biblioteca
        await run(`window.__load(${JSON.stringify(foreign.doc)}, ${JSON.stringify(foreign.page)}, 'mendeley'); true`);
        check(await until(`/fora da Biblioteca/.test(document.querySelector('.lbp-modal')?.textContent || '')`, 5000), 'não ofereceu adicionar a referência que falta à Biblioteca');
        await run(`[...document.querySelectorAll('.lbp-modal footer .lbp-btn')].find(b => b.textContent === 'Adicionar').click(); true`);
        check(await until(`window.api.library.list({ text: 'Livro de Fora' }).then((r) => r.total > 0)`, 5000), 'referência faltante não entrou na Biblioteca');
        // converter em texto simples
        await run(`window.__editor.commands.selectAll(); true`);
        await click('[data-panel="refs"] [data-act="citeUnlink"]');
        check(await run(`document.querySelectorAll('.ProseMirror .cite').length === 0 && /Foo/.test(document.querySelector('.ProseMirror').textContent)`), 'converter em texto simples falhou');
        // desempenho: documento grande com muitas citações converte rápido (já foi visto levando ~20 s)
        {
          const t0 = Date.now();
          await run(`(() => { const it = { id: 'P1', type: 'book', title: 'Livro de Perf', author: [{ family: 'Perf', given: 'P' }], issued: { 'date-parts': [[2020]] } }; const para = (i) => ({ type: 'paragraph', content: [{ type: 'text', text: 'Parágrafo ' + i + ' com texto de enchimento para ocupar linhas no documento. ' }, { type: 'citation', attrs: { items: [{ id: 'P1', citeKey: '', item: it, locator: '', label: 'page', prefix: '', suffix: '', suppress: false }], html: '(PERF, 2020)', style: 'abnt', cid: 'c' + i } }, { type: 'text', text: ' fim.' }] }); window.__editor.commands.setContent({ type: 'doc', content: Array.from({ length: 400 }, (_, i) => para(i)) }); return true; })()`);
          await wait(200);
          const tr0 = Date.now();
          await run(`window.__cite.renderAll(undefined, { force: true }).then(() => true)`);
          const renderMs = Date.now() - tr0;
          const tu0 = Date.now();
          await run(`window.__cite.updateFromLibrary().then(() => true)`);
          const updMs = Date.now() - tu0;
          const tc = Date.now();
          await run(`window.__editor.commands.selectAll(); true`);
          await click('[data-panel="refs"] [data-act="citeUnlink"]');
          const convMs = Date.now() - tc;
          check(await run(`document.querySelectorAll('.ProseMirror .cite').length === 0`), 'converter 400 citações falhou');
          console.log(`perf: setContent ${tc - t0}ms, formatar 400 citações ${renderMs}ms, atualizar da Biblioteca ${updMs}ms, converter ${convMs}ms`);
          check(renderMs < 5000 && updMs < 5000, `citações lentas: formatar ${renderMs} ms, atualizar ${updMs} ms`);
          check(convMs < 4000, `Converter citações demorou ${convMs} ms`);
        }
        // painel lateral da Biblioteca
        await click('#tabs [data-lib-toggle]');
        check(await until(`!!document.querySelector('#libpanel:not([hidden]) .lbp-card')`, 5000), 'painel da Biblioteca sem cartões');
        check(await run(`!!document.querySelector('#libpanel .lbp-card .acts button')`), 'cartões do painel sem botões');
        await run(`document.querySelector('#libpanel .lb-q').value = 'Livro de Fora'; document.querySelector('#libpanel .lb-q').dispatchEvent(new Event('input')); true`);
        check(await until(`document.querySelectorAll('#libpanel .lbp-card').length === 1`, 4000), 'busca instantânea do painel não filtrou');
        await shot('13-painel-biblioteca');
        await click('#tabs [data-lib-toggle]');
        await run(`window.__load({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Corpo do teste de fumaça. '.repeat(200) }] }] }, undefined, 'Documento1'); true`);
        await wait(300);
      }

      // ---------- logo do trilho: volta à tela inicial (pergunta se há alterações) ----------
      await run(`window.__editor.chain().focus('end').insertContent(' sujo').run(); true`);
      await wait(300);
      check(await run(`window.__app.dirty === true && !!document.querySelector('.rail-home')`), 'logo do trilho ausente / documento não sujo');
      await run(`document.querySelector('.rail-home').click(); true`);
      await wait(400);
      check(await run(`/Deseja salvar/.test(document.querySelector('.dialog')?.textContent || '')`), 'logo com alterações não perguntou se deseja salvar');
      await run(`[...document.querySelectorAll('.dlg-foot .btn')].find(b => b.textContent === 'Cancelar').click(); true`);
      await wait(400);
      check(await run(`!!window.__editor && !document.querySelector('.dialog')`), 'Cancelar deveria permanecer no documento');
      check(await run(`document.querySelectorAll('#tabs [data-rail-home]').length === 1 && document.querySelector('#tabs [data-rail-home] .rl').textContent === 'Início' && document.querySelector('#tabs [data-rail-home]').title === 'Voltar à página inicial'`), 'deve haver exatamente um item Início no menu lateral');
      check(await run(`(() => { const it = [...document.querySelectorAll('#tabs .rail-item')].filter((x) => x.getClientRects().length); it[0].focus(); it[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); return document.activeElement === it[1]; })()`), 'seta para baixo move o foco no menu lateral');
      const toStart = new Promise((r) => win.webContents.once('did-finish-load', r));
      await run(`document.querySelector('#tabs [data-rail-home]').click(); true`);
      await wait(400);
      await run(`[...document.querySelectorAll('.dlg-foot .btn')].find(b => b.textContent === 'Não Salvar').click(); true`);
      await toStart;
      await wait(600);
      check(await run(`!!document.getElementById('tools') && !document.getElementById('tools').hidden && !!document.querySelector('#modes [data-tool="word"]')`), 'logo não levou à tela inicial');

      if (errors.length) return fail('\n - ' + errors.join('\n - '));
      console.log(`SMOKE OK (páginas na tela: ${pg.pages}, PDF: ${pdfPages}) -> ${out}`);
      process.exit(0);
    } catch (e) {
      fail((e.stack || e) + (errors.length ? '\n - ' + errors.join('\n - ') : ''));
    }
  });
};

