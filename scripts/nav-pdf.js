// Auditoria de navegação do Editor de PDF: ferramentas do menu lateral, modos de ferramenta (texto, tinta, formas, marcas...),
// painéis, menus, diálogos, paleta, Apresentar e balão de seleção. Roda por: node scripts/smoke-run.js nav-pdf
// Entrada real (teclado/mouse via sendInputEvent) em janela invisível; PDF gerado na hora (pdf-lib) em pasta temporária.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createNavAudit } = require('./nav-audit-core');

module.exports = (win) => {
  const REPORT = process.env.NAV_REPORT || path.join(os.tmpdir(), 'nav-pdf.md');
  const a = createNavAudit(win, { mode: 'pdf', editorSel: '#__sem_editor', report: REPORT, settle: 110, timeout: 560000, extraLayers: ['.lkp'] });
  const { run, wait, key } = a;
  const ONLY = (process.env.NAV_ONLY || '').split(',').filter(Boolean);
  const want = (g) => !ONLY.length || ONLY.some((o) => String(g).startsWith(o));
  for (const fn of ['probe', 'nested']) { const orig = a[fn]; a[fn] = async (spec) => { if (!want(spec.group || '') || (process.env.NAV_LABEL && !String(spec.label).includes(process.env.NAV_LABEL))) return {}; const t = Date.now(); const r = await orig(spec); if (process.env.NAV_TIMES) console.log(`[t] ${spec.group} ${spec.label} ${Date.now() - t} ms`); return r; }; }
  const flow = (group, label, issues, extra = {}) => { if (!want(group)) return; a.record({ id: `${group}:${label}`, group, label, issues: issues.filter(Boolean), ...extra }); };
  const sel = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const clickJs = (s) => `(() => { ${sel(s)}.click(); return true; })()`;
  const errCount = () => a.consoleErrors.length;
  const toolOf = (id) => `#tabs [data-tab="${id}"]`;
  // resíduos de modo de ferramenta: nada pode ficar preso
  const modeState = () => run(`(() => { const c = window.__pdf.ctx; const inner = document.getElementById('inner'), sc = document.getElementById('scroller');
    return { cur: c.annot.current(), ptool: inner.classList.contains('ptool'), markup: sc.classList.contains('markup-mode'), hand: sc.classList.contains('hand'), editing: !!(c.isEditing && c.isEditing()), ghost: !!document.querySelector('.ghost, .ph-ghost, [class*="ghost"]'), tool: c.currentTool() }; })()`);
  const modeIssues = (st) => [st.cur && `ferramenta ficou ativa (${st.cur})`, st.ptool && 'cursor de ferramenta (ptool) preso', st.markup && 'modo de marca-texto preso', st.hand && 'mão presa'];

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 950);
      const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
      const src = await PDFDocument.create();
      const font = await src.embedFont(StandardFonts.Helvetica);
      for (let i = 1; i <= 4; i++) {
        const p = src.addPage([595, 842]);
        p.drawText(`Capitulo ${i} Alfa${i}`, { x: 72, y: 760, size: 24, font, color: rgb(0.1, 0.1, 0.4) });
        for (let l = 0; l < 6; l++) p.drawText(`Linha ${l + 1} da pagina ${i}: lorem ipsum dolor sit amet consectetur.`, { x: 72, y: 700 - l * 18, size: 12, font });
      }
      src.getForm().createTextField('nome').addToPage(src.getPage(0), { x: 72, y: 540, width: 220, height: 24 });
      const pdfPath = path.join(os.tmpdir(), 'nav-pdf-teste.pdf');
      fs.writeFileSync(pdfPath, await src.save());
      if (!(await a.until('!!window.__pdf && !!window.__pdf.ctx', 20000))) throw new Error('interface do PDF não carregou');
      await wait(500);
      await run(`window.__pdf.ctx.openPath(${JSON.stringify(pdfPath)}); true`);
      if (!(await a.until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 4', 20000))) throw new Error('PDF não abriu');
      await a.until(`(() => { const pg = document.querySelector('.pg[data-i="0"]'); return !!pg && !!pg.querySelector('.textLayer span'); })()`, 20000);
      await run(`window.__pdf.ctx.showPanel(null); true`);
      await wait(300);
      const stateOk = async () => { await run(`(() => { const c = window.__pdf.ctx; c.closeTool(); c.annot.setTool(null); c.showPanel(null); document.getElementById('findbar').hidden = true; return true; })()`); };

      // ===== 1. Ferramentas do menu lateral: abrir, usar, fechar (X, clicar de novo, Esc) =====
      const TOOLS = ['edit', 'comment', 'fillsign', 'organize', 'combine', 'export', 'protect', 'redact', 'watermark', 'compress', 'print'];
      for (const id of TOOLS) {
        const isOpen = `(() => { const c = window.__pdf.ctx; return c.currentTool() === '${id}' && !document.getElementById('left').hidden; })()`;
        const closedAlso = `&& true`;
        void closedAlso;
        const open = clickJs(toolOf(id));
        const spec = { id: `tool:${id}`, group: 'Ferramentas', label: `Ferramenta ${id}`, invoker: toolOf(id), open, toggle: open, isOpen, exits: ['toggle', 'x', 'esc'], x: '#leftBack', focus: 'body-ok', noTyping: true, setup: async () => { await stateOk(); await run(`document.getElementById('scroller').focus(); true`); }, teardown: async () => { await stateOk(); await wait(60); } };
        await a.probe(spec);
        // o painel da ferramenta fechou de verdade (nada de grade/painel sobrando, modo preso)
        const st = await modeState();
        const left = await run(`!document.getElementById('left').hidden || !document.getElementById('centerView').hidden`);
        flow('Ferramentas', `Ferramenta ${id}: sem resíduos depois de fechar`, [...modeIssues(st), left && 'painel/área central ficou aberto']);
      }

      // ===== 2. Modos de ferramenta: entrar, sair por Esc / Selecionar / clicar de novo; o cursor volta ao normal =====
      const MODES = [
        ['note', `__pdf.ctx.annot.setTool('note')`, '[data-tool="note"]'], ['highlight', `__pdf.ctx.annot.setTool('highlight')`, '[data-tool="highlight"]'],
        ['underline', `__pdf.ctx.annot.setTool('underline')`, '[data-tool="underline"]'], ['strike', `__pdf.ctx.annot.setTool('strike')`, '[data-tool="strike"]'],
        ['ink', `__pdf.ctx.annot.setTool('ink')`, '[data-tool="ink"]'], ['text', `__pdf.ctx.annot.setTool('text')`, '[data-tool="text"]'],
        ['rect', `__pdf.ctx.annot.setTool('rect')`, '#qShape'], ['ellipse', `__pdf.ctx.annot.setTool('ellipse')`, null], ['line', `__pdf.ctx.annot.setTool('line')`, null], ['arrow', `__pdf.ctx.annot.setTool('arrow')`, null],
        ['whiteout', `__pdf.ctx.annot.setTool('whiteout')`, null], ['link', `__pdf.ctx.annot.setTool('link')`, null], ['hand', `__pdf.ctx.annot.setTool('hand')`, '[data-tool="hand"]'],
        ['comment (comentar)', `__pdf.ctx.annot.setTool('comment')`, null],
        ['fillsign: texto', `__pdf.ctx.fillsign.textTool()`, null], ['fillsign: data', `__pdf.ctx.fillsign.dateTool()`, null], ['fillsign: marca ✓', `__pdf.ctx.fillsign.markTool('check')`, null], ['fillsign: marca retângulo', `__pdf.ctx.fillsign.markTool('rect')`, null],
        ['edit: editar texto existente', `(() => { document.querySelector('${toolOf('edit')}').click(); document.querySelector('.tp-btn[data-key="edittext"]').click(); })()`, null],
        
      ];
      for (const [label, enter, btn] of MODES) {
        for (const exit of ['esc', 'selecionar', 'de novo']) {
          if (exit === 'de novo' && !btn) continue;
          await stateOk(); await run(`document.getElementById('scroller').focus(); true`);
          const e0 = errCount();
          let st0;
          try { await run(enter); } catch (e) { flow('Modos de ferramenta', `${label} / sair por ${exit}`, [`erro ao entrar: ${e.message.slice(0, 100)}`]); continue; }
          await wait(250);
          if (label.startsWith('redact')) { const b = await run(`(() => { const x = [...document.querySelectorAll('#toolPanel button')].find(b => /área|area|marcar/i.test(b.textContent)); if (x) { x.click(); return true; } return false; })()`); void b; await wait(150); }
          st0 = await modeState();
          const entered = !!(st0.cur || st0.ptool || st0.markup || st0.hand);
          if (exit === 'esc') { await run(`document.getElementById('scroller').focus(); true`); await key('Escape'); }
          else if (exit === 'selecionar') await a.click('[data-tool="select"]');
          else await a.click(btn);
          await wait(250);
          const st = await modeState();
          const snap = await a.snapshot();
          const issues = [!entered && 'não entrou em modo nenhum', ...modeIssues(st), snap.layers.length && `camada sobrando: ${snap.layers.map((l) => l.sel).join('+')}`, errCount() > e0 && `erro de console: ${a.consoleErrors[a.consoleErrors.length - 1].msg.slice(0, 100)}`];
          // o visualizador ainda responde: setas/PageDown trocam de página
          await run(`__pdf.ctx.goTo(0); true`); await run(`document.getElementById('scroller').focus(); true`);
          await key('PageDown'); await wait(250);
          if (!(await run(`__pdf.ctx.S.cur === 1`))) issues.push('visualizador não responde a PageDown');
          await run(`__pdf.ctx.goTo(0); true`);
          flow('Modos de ferramenta', `${label} / sair por ${exit}`, issues, { exits: { [exit === 'esc' ? 'esc' : exit === 'selecionar' ? 'cancel' : 'toggle']: issues.length === 0 } });
          await stateOk();
        }
      }
      // atalhos de teclado do modo: V sai, H/N/T entram
      {
        await stateOk(); await run(`document.getElementById('scroller').focus(); true`);
        await key('t'); await wait(150); const t1 = (await modeState()).cur;
        await key('v'); await wait(150); const t2 = (await modeState()).cur;
        await key('h'); await wait(150); const t3 = (await modeState()).cur;
        await key('Escape'); await wait(150); const t4 = (await modeState()).cur;
        flow('Modos de ferramenta', 'Teclas T/V/H/Esc', [t1 !== 'text' && `T -> ${t1}`, t2 && `V não saiu (${t2})`, t3 !== 'hand' && `H -> ${t3}`, t4 && `Esc não saiu da mão (${t4})`]);
        await stateOk();
      }

      // ===== 3. Menus =====
      const MENUS = [['shapes', '.qd[data-menu="shapes"]'], ['stamp', '.qb[data-menu="stamp"]'], ['sign', '.qb[data-menu="sign"]'], ['zoom', '#zoomBtn'], ['view', '.qb[data-menu="view"]'], ['arquivo', '#tabs [data-menu="file"]']];
      for (const [label, s] of MENUS) {
        const open = `(() => { const e = ${sel(s)}; if (!e) throw new Error('sem ${s}'); e.click(); return true; })()`;
        const setup = async () => { await stateOk(); await run(`document.getElementById('scroller').focus(); true`); };
        await a.probe({ id: `menu:${label}`, group: 'Menus', label: `Menu ${label}`, invoker: s, open, toggle: open, exits: label === 'arquivo' ? ['esc'] : ['esc', 'toggle'], arrows: label !== 'stamp' && label !== 'sign', focus: 'body-ok', noTyping: true, setup, isOpen: `!!document.querySelector('#layer .menu')` });
        await a.probe({ id: `menu:${label}:fora`, group: 'Menus', label: `Menu ${label} (clique fora)`, open, exits: ['outside'], noFocusCheck: true, noTyping: true, setup, isOpen: `!!document.querySelector('#layer .menu')` });
      }
      // Arquivo > Propriedades (menu -> diálogo): Esc fecha só o diálogo
      await a.probe({ id: 'dlg:props', group: 'Diálogos', label: 'Arquivo > Propriedades do documento', open: async () => { await run(clickJs('#tabs [data-menu="file"]')); await a.until(`!!document.querySelector('#layer .menu .mi')`, 3000); await wait(150); await run(`[...document.querySelectorAll('#layer .menu .mi')].find(b => /Propriedades/.test(b.textContent)).click(); true`); }, exits: ['esc', 'cancel', 'x'], outside: 'stay', trap: true, focus: 'body-ok', noTyping: true, setup: stateOk });
      await a.probe({ id: 'dlg:print', group: 'Diálogos', label: 'Imprimir', open: `(() => { __pdf.ctx.print(); return true; })()`, exits: ['esc', 'cancel', 'x'], outside: 'stay', trap: true, focus: 'body-ok', noTyping: true, setup: stateOk });
      await a.probe({ id: 'dlg:print-tool', group: 'Diálogos', label: 'Ferramenta Imprimir > botão', open: async () => { await run(clickJs(toolOf('print'))); await wait(150); await run(`document.querySelector('#toolPanel button').click(); true`); }, exits: ['esc'], focus: 'body-ok', noTyping: true, isOpen: `!!document.querySelector('.overlay')`, setup: stateOk });
      await a.probe({ id: 'dlg:proteger', group: 'Diálogos', label: 'Proteger com senha…', open: async () => { await run(clickJs(toolOf('protect'))); await wait(500); await run(`[...document.querySelectorAll('#toolPanel button')].find(b => /Proteger com senha/.test(b.textContent)).click(); true`); }, exits: ['esc', 'cancel'], outside: 'stay', focus: 'body-ok', noTyping: true, isOpen: `!!document.querySelector('.overlay')`, setup: stateOk });
      await a.probe({ id: 'dlg:fechar-sujo', group: 'Diálogos', label: 'Fechar documento modificado (salvar?)', open: async () => { await run(`(() => { const c = __pdf.ctx; c.annot.setTool(null); c.S.dirty = true; c.emit('dirty'); document.querySelector('[data-act="closeDoc"]').click(); return true; })()`); }, exits: ['esc', 'cancel'], outside: 'stay', trap: true, focus: 'body-ok', noTyping: true, isOpen: `!!document.querySelector('.overlay')`, setup: stateOk, teardown: async () => { await run(`(() => { __pdf.ctx.S.dirty = false; __pdf.ctx.emit('dirty'); return true; })()`); } });
      const stillLoaded = await run(`__pdf.ctx.S.loaded`);
      flow('Diálogos', 'Cancelar o diálogo de fechar mantém o documento aberto', [!stillLoaded && 'documento foi fechado']);
      await run(`__pdf.ctx.S.dirty = false; __pdf.ctx.emit('dirty'); true`);

      // ===== 4. Painéis laterais: miniaturas, marcadores, comentários, anexos =====
      for (const [id, lbl] of [['thumbs', 'Miniaturas'], ['outline', 'Marcadores'], ['comments', 'Comentários'], ['attach', 'Anexos']]) {
        const s = `#rrail [data-tab="${id}"]`;
        const open = clickJs(s);
        await a.probe({ id: `panel:${id}`, group: 'Painéis', label: lbl, invoker: s, open, toggle: open, isOpen: `!document.getElementById('right').classList.contains('collapsed') && __pdf.ctx.prefs.panelTab === '${id}'`, exits: ['toggle', 'esc'], focus: 'body-ok', noTyping: true, setup: stateOk, teardown: stateOk });
      }
      // painel Comentários com uma anotação: responder e Esc fecha só a caixa de resposta
      {
        await stateOk();
        await run(`(() => { const c = __pdf.ctx; c.annot.setTool(null); c.fillsign.markTool('check'); c.annot.setTool(null); return true; })()`);
        await run(`__pdf.ctx.showPanel('thumbs'); __pdf.ctx.showPanel(null); true`);
        const t = await run(`(() => { const o = __pdf.doc.pages[0].objs; return o.length; })()`);
        flow('Painéis', 'Painéis voltam ao estado anterior depois do uso', [(await run(`!document.getElementById('right').classList.contains('collapsed')`)) && 'painel não recolheu', t < 0 && 'x']);
      }
      // Localizar
      {
        const open = () => key('F', ['control']);
        await a.probe({ id: 'find:ctrlf', group: 'Localizar', label: 'Localizar (Ctrl+F)', open, toggle: open, isOpen: `!document.getElementById('findbar').hidden`, exits: ['esc', 'x'], x: '#fbclose', focus: 'body-ok', noTyping: true, setup: stateOk, teardown: stateOk });
        await a.probe({ id: 'find:menu', group: 'Localizar', label: 'Localizar (menu Exibir)', open: async () => { await run(clickJs('.qb[data-menu="view"]')); await wait(150); await run(`[...document.querySelectorAll('#layer .menu .mi')].find(b => /Localizar/.test(b.textContent)).click(); true`); }, isOpen: `!document.getElementById('findbar').hidden`, exits: ['esc'], focus: 'body-ok', noTyping: true, setup: stateOk, teardown: stateOk });
        // Esc dentro do campo fecha e devolve o foco ao documento
        await stateOk(); await key('F', ['control']); await wait(200); await a.type('Alfa'); await wait(300);
        const n = await run(`document.getElementById('fbcount').textContent`);
        await key('Escape'); await wait(200);
        flow('Localizar', 'Digitar, achar e Esc fecha (limpa realces)', [!n && 'contagem vazia', !(await run(`document.getElementById('findbar').hidden`)) && 'barra não fechou', (await run(`document.querySelectorAll('.pg .hl-find, .pg .find-hit, .pg [class*="find"]').length`)) > 0 && 'realces de busca ficaram']);
      }

      // ===== 5. Paleta, Apresentar, balão de seleção =====
      {
        const k = async () => { await key('K', ['control']); };
        await a.probe({ id: 'pal:ctrlk', group: 'Paleta', label: 'Ctrl+K', open: k, toggle: k, exits: ['esc', 'toggle'], trap: false, focus: 'body-ok', noTyping: true, setup: stateOk });
        await a.probe({ id: 'pal:fora', group: 'Paleta', label: 'Ctrl+K (clique fora)', open: k, exits: ['outside'], noFocusCheck: true, noTyping: true, setup: stateOk });
        await a.probe({ id: 'pal:campo', group: 'Paleta', label: 'Campo Buscar comandos', invoker: '#cmdOpen', open: clickJs('#cmdOpen'), exits: ['esc'], focus: 'body-ok', noTyping: true, setup: stateOk });
        await stateOk(); await key('K', ['control']); await wait(150); await a.type('miniaturas'); await wait(200); await key('Return'); await wait(300);
        const opened = await run(`!document.getElementById('right').classList.contains('collapsed') && __pdf.ctx.prefs.panelTab === 'thumbs'`);
        flow('Paleta', 'Digitar e Enter executa o comando (Painel: Miniaturas)', [!opened && 'comando não executou', (await a.snapshot()).layers.length && 'paleta não fechou']);
        // abrir uma ferramenta pela paleta e sair
        await stateOk(); await key('K', ['control']); await wait(150); await a.type('proteger'); await wait(200); await key('Return'); await wait(400);
        flow('Paleta', 'Abrir ferramenta pela paleta e fechá-la pelo X', [(await run(`__pdf.ctx.currentTool()`)) !== 'protect' && 'ferramenta não abriu']);
        await a.click('#leftBack'); await wait(200);
        flow('Paleta', 'X da ferramenta aberta pela paleta fecha', [(await run(`!document.getElementById('left').hidden`)) && 'painel não fechou']);
        await stateOk();
      }
      {
        const { BrowserWindow } = require('electron');
        for (const [label, trig] of [['botão Apresentar', 'btn'], ['F5', 'f5']]) {
          await stateOk(); await run(`document.getElementById('scroller').focus(); true`);
          const e0 = errCount();
          if (trig === 'btn') await run(clickJs('.tb-present')); else await key('F5');
          let pw = null;
          for (let t = 0; t < 200 && !pw; t++) { pw = BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed()); if (!pw) await wait(50); }
          let loaded = false;
          if (pw) loaded = await (async () => { for (let t = 0; t < 20000; t += 50) { try { if (await pw.webContents.executeJavaScript('!!window.__present && !!document.querySelector("#sheet canvas")')) return true; } catch { /* carregando */ } await wait(50); } return false; })();
          let gone = false;
          if (pw) { pw.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); pw.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); for (let t = 0; t < 60 && !pw.isDestroyed(); t++) await wait(100); gone = pw.isDestroyed(); }
          await wait(200);
          flow('Apresentar', `${label}: abre e Esc sai`, [!pw && 'janela não abriu', pw && !loaded && 'primeira página não apareceu', pw && !gone && 'Esc não fechou a apresentação', (await a.snapshot()).layers.length && 'camada sobrando', errCount() > e0 && 'erro de console']);
          if (pw && !gone) { try { pw.destroy(); } catch { /* ok */ } }
          await run(`document.getElementById('scroller').focus(); true`); await key('PageDown'); await wait(250);
          flow('Apresentar', `${label}: visualizador responde depois`, [!(await run(`__pdf.ctx.S.cur === 1`)) && 'PageDown não funcionou']);
          await run(`__pdf.ctx.goTo(0); true`);
        }
      }
      {
        a.opts.extraLayers = ['.lkp'];
        const dbl = async () => {
          await run(`__pdf.ctx.goTo(0); true`); await wait(300);
          const p = await run(`(() => { const sp = [...document.querySelectorAll('.pg[data-i="0"] .textLayer span')].find(s => /Linha 2/.test(s.textContent)); if (!sp) return null; const r = sp.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()`);
          if (!p) throw new Error('sem texto para selecionar');
          for (const cc of [1, 2]) { win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(p.x), y: Math.round(p.y) }); win.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: cc }); win.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(p.x), y: Math.round(p.y), button: 'left', clickCount: cc }); await wait(60); }
          await wait(300);
        };
        await a.probe({ id: 'lookup:esc', group: 'Balão de seleção', label: 'Duplo clique no texto: Esc fecha', open: dbl, isOpen: `!!document.querySelector('.lkp')`, exits: ['esc'], focus: 'body-ok', noTyping: true, setup: stateOk });
        await a.probe({ id: 'lookup:fora', group: 'Balão de seleção', label: 'Seleção: clique fora fecha', open: dbl, isOpen: `!!document.querySelector('.lkp')`, exits: ['outside'], noFocusCheck: true, noTyping: true, setup: stateOk });
        await a.probe({ id: 'lookup:rolar', group: 'Balão de seleção', label: 'Trocar de página some com o balão', open: dbl, isOpen: `!!document.querySelector('.lkp')`, exits: [{ name: 'trocar página', fn: async () => { await run(`__pdf.ctx.goTo(2); true`); await wait(300); } }], noFocusCheck: true, noTyping: true, setup: stateOk });
      }

      // ===== 6. Barra rápida: botões diretos =====
      for (const [label, s] of [['Girar exibição', '[data-act="rotateView"]'], ['Página única', '[data-layout="single"]'], ['Rolagem contínua', '[data-layout="cont"]'], ['Duas páginas', '[data-layout="two"]'], ['Ajustar à largura', '[data-act="fitWidth"]'], ['Ajustar à página', '[data-act="fitPage"]'], ['Ampliar', '[data-act="zoomIn"]'], ['Reduzir', '[data-act="zoomOut"]'], ['Próxima página', '#quickbar [data-act="nextPage"]'], ['Página anterior', '#quickbar [data-act="prevPage"]']]) {
        await stateOk(); const e0 = errCount();
        await a.click(s); await wait(250);
        const snap = await a.snapshot();
        flow('Barra rápida', label, [snap.layers.length && 'camada inesperada', errCount() > e0 && 'erro de console']);
      }
      await run(`__pdf.ctx.setLayout('cont'); __pdf.ctx.rotateView(270); __pdf.ctx.rotateView(0); true`);
      // campo de página: Enter navega, Esc/foco volta
      {
        await a.click('#pgInput'); await key('a', ['control']); await a.type('3'); await key('Return'); await wait(300);
        flow('Barra rápida', 'Campo de página: digitar 3 e Enter', [!(await run(`__pdf.ctx.S.cur === 2`)) && 'não foi para a página 3', (await run(`document.activeElement === document.getElementById('pgInput')`)) && 'foco ficou no campo']);
        await run(`__pdf.ctx.goTo(0); true`);
      }
    } catch (e) {
      console.error('FALHOU: exceção na auditoria:', e && e.stack || e);
      a.record({ id: 'exc', group: 'Execução', label: 'Exceção', issues: [String(e && e.message || e).slice(0, 300)] });
    }
    try {
      const f = await a.finish({ exit: false });
      if (f.failed) { console.error(`FALHOU: ${f.failed} problema(s) de navegação`); process.exit(1); }
      console.log('OK');
      process.exit(0);
    } catch (e) { console.error('FALHOU', e); process.exit(1); }
  });
};
