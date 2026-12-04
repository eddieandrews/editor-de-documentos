// Teste do modo Apresentações: cria slides, texto, formas, tabela, imagem, animação e transição;
// arrasta um objeto; desfaz/refaz; salva e reabre o .pptx; gera o PDF; abre um .pptx real; apresenta.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); else console.log('ok -', m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 300000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code, w = win) => w.webContents.executeJavaScript(code);
  const until = async (code, ms = 15000, w = win) => { for (let t = 0; t < ms; t += 150) { try { if (await js(code, w)) return true; } catch { /* carregando */ } await wait(150); } return false; };
  const key = (w, k, mods = []) => { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); };
  const shot = async (name, w = win) => { if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), (await w.webContents.capturePage()).toPNG()); };
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) consoleErr.push(msg); });

  win.webContents.once('did-finish-load', async () => {
    try {
      check(await until('!!window.__slides'), 'editor carregou');
      await js("document.getElementById('usePresenter').checked = false"); // com 2 monitores o modo do apresentador abriria uma 2ª janela e o teste contaria quadros dobrados
      await wait(400);
      let st = await js('({ n: __slides.deck.slides.length, layout: __slides.deck.slides[0].layout, thumbs: document.querySelectorAll("#thumbs .th").length, els: document.querySelectorAll("#canvas .el").length })');
      check(st.n === 1 && st.layout === 'title' && st.thumbs === 1 && st.els === 2, `apresentação nova: ${JSON.stringify(st)}`);

      // digitar no título (clique no espaço reservado entra em edição)
      const r = await js(`(() => { const n = document.querySelector('#canvas .el'); const b = n.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
      win.webContents.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 });
      await wait(200);
      check(await js('!!__slides.stage.editing'), 'clique no título entrou em edição');
      win.webContents.insertText('Minha Apresentação');
      await wait(200);
      key(win, 'Escape');
      await wait(200);
      st = await js('({ html: __slides.deck.slides[0].elements[0].html, editing: !!__slides.stage.editing, dirty: __slides.S.dirty })');
      check(/Minha Apresenta/.test(st.html) && !st.editing && st.dirty, `texto do título: ${JSON.stringify(st)}`);

      // slide de conteúdo com tópicos, forma, tabela, caixa de texto e imagem
      await js(`(() => {
        const A = __slides;
        A.addSlide('content');
        A.act(() => { const s = A.deck.slides[1]; s.elements[0].html = '<p>Objetivos</p>'; s.elements[1].html = '<ul><li>Primeiro ponto</li><li class="lv1">Detalhe</li><li><span style="font-weight:700;color:#c00000">Segundo</span> ponto</li></ul>'; s.notes = 'Falar dos objetivos.'; });
        A.insertShape('rightArrow');
        A.insertTable(3, 3);
        const c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#156082'; x.fillRect(0, 0, 320, 200); x.fillStyle = '#fff'; x.font = '40px Segoe UI'; x.fillText('Imagem', 80, 115);
        return A.addImage(c.toDataURL('image/png'));
      })()`);
      await wait(300);
      st = await js('({ n: __slides.deck.slides.length, cur: __slides.cur, types: __slides.deck.slides[1].elements.map((e) => e.type) })');
      check(st.n === 2 && st.cur === 1 && st.types.join() === 'text,text,shape,table,image', `slide 2: ${JSON.stringify(st)}`);
      await shot('slides-editor');

      // arrastar a forma com o mouse
      // a imagem (por cima de tudo) sai da frente da forma
      await js('__slides.act(() => { const im = __slides.deck.slides[1].elements[4]; im.x = 20; im.y = 330; im.w = 160; im.h = 100; })');
      const shapeId = await js('__slides.deck.slides[1].elements[2].id');
      const before = await js(`(() => { const e = __slides.deck.slides[1].elements[2]; return { x: e.x, y: e.y }; })()`);
      const p = await js(`(() => { const b = document.querySelector('#canvas .el[data-id="${shapeId}"]').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height * 0.8) }; })()`);
      win.webContents.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      for (let k = 1; k <= 6; k++) { win.webContents.sendInputEvent({ type: 'mouseMove', x: p.x + k * 15, y: p.y + k * 5, button: 'left', modifiers: ['leftButtonDown'] }); await wait(20); }
      win.webContents.sendInputEvent({ type: 'mouseUp', x: p.x + 90, y: p.y + 30, button: 'left', clickCount: 1 });
      await wait(250);
      const after = await js(`(() => { const e = __slides.deck.slides[1].elements[2]; return { x: e.x, y: e.y, sel: [...__slides.sel] }; })()`);
      check(after.x > before.x + 40 && after.sel.includes(shapeId), `arrastar a forma: ${JSON.stringify({ before, after })}`);
      check(await js('!document.querySelector(\'.tab[data-tab="shapeFormat"]\').hidden'), 'guia contextual Formato da Forma');
      await js('__slides.undo()');
      const undone = await js('__slides.deck.slides[1].elements[2].x');
      check(Math.abs(undone - before.x) < 0.5, `desfazer o arrasto: ${undone} vs ${before.x}`);
      await js('__slides.redo()');
      check(Math.abs((await js('__slides.deck.slides[1].elements[2].x')) - after.x) < 0.5, 'refazer o arrasto');

      // animação (galeria) na forma e transição no slide; negrito na caixa de corpo
      await js(`(() => { const A = __slides; A.sel.clear(); A.sel.add('${shapeId}'); A.stage.drawOverlay(); document.querySelector('#animGallery [data-anim="flyIn"]').click(); document.querySelector('#transGallery [data-trans="push"]').click(); })()`);
      await wait(1200);
      await js(`(() => { const A = __slides; const b = A.deck.slides[1].elements[1]; A.sel.clear(); A.sel.add(b.id); A.actions.bold(); })()`);
      st = await js(`(() => { const s = __slides.deck.slides[1]; return { anim: s.elements[2].anims, tr: s.transition, bold: s.elements[1].bold, star: !!document.querySelector('#thumbs .th[data-i="1"] .star') }; })()`);
      check(st.anim?.[0]?.type === 'flyIn' && st.tr?.type === 'push' && st.bold === true && st.star, `efeitos e negrito: ${JSON.stringify(st)}`);

      // tema
      await js(`document.querySelector('#themeGallery [data-theme="laranja"]').click()`);
      await wait(200);
      st = await js('({ theme: __slides.deck.theme, title: __slides.deck.slides[1].elements[0].color })');
      check(st.theme === 'laranja' && st.title === '#c43e1c', `tema Laranja: ${JSON.stringify(st)}`);
      await shot('slides-tema');

      // fórmula LaTeX: abre o diálogo, digita, insere; duplo clique reabre com o LaTeX
      const LX = 'x^2 + \\frac{a}{b}';
      const setSrc = (v) => js(`(() => { const t = document.querySelector('#fxSrc'); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new Event('input')); })()`);
      await js('__slides.goTo(1); __slides.insertFormula(); true');
      check(await until('!!document.querySelector("#fxSrc")'), 'diálogo de fórmula abriu');
      await setSrc(LX);
      check(await until('!!document.querySelector("#fxOut .katex") && !document.querySelector("#fxErr").textContent', 5000), 'prévia ao vivo da fórmula');
      await setSrc('\\frac{');
      check(await until('!!document.querySelector("#fxErr").textContent', 5000), 'erro de LaTeX exibido sem quebrar');
      await setSrc(LX);
      await wait(200);
      await js('[...document.querySelectorAll(".dlg-foot .btn")].find((b) => b.textContent === "Inserir").click()');
      check(await until('__slides.deck.slides[1].elements.some((e) => e.formula)', 8000), 'fórmula inserida como imagem');
      st = await js('(() => { const e = __slides.deck.slides[1].elements.find((x) => x.formula); return { t: e.type, l: e.formula.latex, png: __slides.deck.media[e.image].slice(0, 22), w: e.w, h: e.h, id: e.id }; })()');
      check(st.t === 'image' && st.l === LX && /image\/png/.test(st.png) && st.w > 10, `elemento de fórmula: ${JSON.stringify(st)}`);
      await js(`(() => { __slides.sel.clear(); __slides.sel.add('${st.id}'); document.querySelector('#canvas .el[data-id="${st.id}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 5, clientY: 5 })); })()`);
      check(await until('!!document.querySelector("#fxSrc") && document.querySelector("#fxSrc").value.includes("frac")'), 'duplo clique reabre o editor com o LaTeX');
      await js('[...document.querySelectorAll(".dlg-foot .btn")].find((b) => b.textContent === "Cancelar").click()');
      await wait(200);

      // salvar e reabrir
      const out = process.env.SMOKE_SAVE_SLIDES;
      try { fs.unlinkSync(out); } catch { /* não existia */ }
      check(await js('__slides.save(false)'), 'salvar');
      check(fs.existsSync(out) && fs.statSync(out).size > 5000, `arquivo .pptx gravado (${fs.existsSync(out) ? fs.statSync(out).size : 0} bytes)`);
      await js(`__slides.openFile(${JSON.stringify(out)})`);
      await wait(500);
      st = await js(`(() => { const d = __slides.deck; const s = d.slides[1]; return { n: d.slides.length, theme: d.theme, t0: d.slides[0].elements.map((e) => e.html).join('|'), body: s.elements.find((e) => /Primeiro/.test(e.html || ''))?.html || '', tr: s.transition, anim: s.elements.find((e) => e.anims)?.anims?.[0], notes: s.notes, types: s.elements.map((e) => e.type) }; })()`);
      check(st.n === 2 && st.theme === 'laranja', `reaberto: ${st.n} slides, tema ${st.theme}`);
      check(/Minha Apresenta/.test(st.t0), `título reaberto: ${st.t0.slice(0, 120)}`);
      check(/<li/.test(st.body) && /Detalhe/.test(st.body) && /lv1/.test(st.body), `tópicos reabertos: ${st.body.slice(0, 200)}`);
      check(st.tr?.type === 'push' && st.anim?.type === 'flyIn', `transição/animação reabertas: ${JSON.stringify({ tr: st.tr, anim: st.anim })}`);
      check(st.notes === 'Falar dos objetivos.', `anotações reabertas: ${st.notes}`);
      check(st.types.includes('image') && st.types.includes('table') && st.types.includes('shape'), `elementos reabertos: ${st.types}`);

      st = await js('(() => { const e = __slides.deck.slides[1].elements.find((x) => x.formula); return e ? { l: e.formula.latex, t: e.type } : null; })()');
      check(st && st.t === 'image' && st.l === LX, `fórmula reaberta do .pptx com LaTeX: ${JSON.stringify(st)}`);

      // PDF: um slide por página
      await js('__slides.buildPrint()');
      await wait(300);
      const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
      const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      check(pages === 2, `PDF com ${pages} página(s)`);
      if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, 'slides.pdf'), pdf);

      // apresentação de slides: abre, avança (animação, depois slide 2...), sai com Esc
      await js('__slides.goTo(0)');
      await js('__slides.startShow(0)');
      let sw = null;
      for (let t = 0; t < 60 && !sw; t++) { sw = BrowserWindow.getAllWindows().find((w) => w !== win && /show\.html/.test(w.webContents.getURL())); await wait(150); }
      check(!!sw, 'janela da apresentação abriu');
      if (sw) {
        check(await until('!!window.__show && !!window.__show.deck', 15000, sw), 'apresentação carregou o deck');
        await wait(500);
        await shot('slides-show-1', sw);
        key(sw, 'Right'); await wait(1200);
        let s = await js('({ ...__show.st })', sw);
        check(s.i === 1 && s.step === 0, `→ foi para o slide 2: ${JSON.stringify(s)}`);
        key(sw, 'Right'); await wait(900);
        s = await js('({ ...__show.st, shown: !document.querySelector(".frame .el.anim-wait") })', sw);
        check(s.i === 1 && s.step === 1, `→ tocou a animação: ${JSON.stringify(s)}`);
        await shot('slides-show-2', sw);
        key(sw, 'Right'); await wait(300);
        s = await js('({ ...__show.st })', sw);
        check(s.ended, 'fim da apresentação');
        key(sw, 'Escape');
        for (let t = 0; t < 40 && !sw.isDestroyed(); t++) await wait(150);
        check(sw.isDestroyed(), 'Esc fechou a apresentação');
      }


      // ---------- animações avançadas: multisseleção, por parágrafo, só o parágrafo do cursor, vários efeitos, painel, .pptx ----------
      const tmp = os.tmpdir();
      const animShot = async (name, w = win) => { await wait(900); await w.webContents.capturePage(); await wait(200); fs.writeFileSync(path.join(tmp, `slides-anim-${name}.png`), (await w.webContents.capturePage()).toPNG()); };
      const sigOf = (i) => js(`(() => { const s = __slides.deck.slides[${i}]; const out = []; s.elements.forEach((e, ei) => (e.anims || []).forEach((a) => out.push({ o: a.order, ei, t: a.type, tr: a.trigger, p: a.para ? a.para.join('-') : null, s: a.seq, d: a.dur }))); return out.sort((x, y) => x.o - y.o).map((x) => [x.ei, x.t, x.tr, x.p, x.s, x.d].join(':')).join('|'); })()`);
      const selectIds = (ids) => js(`(() => { const A = __slides; A.sel.clear(); ${JSON.stringify(ids)}.forEach((i) => A.sel.add(i)); A.stage.drawOverlay(); A.actions.goAnimations(); })()`);
      const gal = (type) => js(`document.querySelector('#animGallery [data-anim="${type}"]').click()`);
      await js('__slides.goTo(1)');
      await wait(300);
      const ids1 = await js('__slides.deck.slides[1].elements.map((e) => e.id)'); // título, corpo, forma, tabela, imagem
      // cores depois de reabrir o .pptx: cabeçalho da tabela com a cor do tema (não branco da borda) e nenhuma cor inválida
      st = await js(`(() => { const s = __slides.deck.slides[1]; return { head: s.elements[3].table?.color, colors: s.elements.map((e) => e.color || '').join() }; })()`);
      check(st.head && !/^#?f{6}$/i.test(st.head) && !/NaN/.test(st.colors), `cores reabertas do .pptx: ${JSON.stringify(st)}`);
      check(await js('document.querySelector(\'.tab[data-tab="animations"]\') !== null') && /Animações/.test(await js('document.querySelector(\'.tab[data-tab="animations"]\').title')), 'guia Animações existe');
      // A) multisseleção: tabela + imagem recebem o mesmo efeito, na ordem da seleção
      await selectIds([ids1[3], ids1[4]]);
      await gal('fade');
      await wait(900);
      st = await js(`(() => { const s = __slides.deck.slides[1]; return { tab: s.elements[3].anims?.map((a) => a.type + a.order), img: s.elements[4].anims?.map((a) => a.type + a.order), shape: s.elements[2].anims?.length, anim: s.elements[3].anim }; })()`);
      check(st.tab?.length === 1 && st.img?.length === 1 && st.tab[0].startsWith('fade') && st.img[0].startsWith('fade') && st.shape === 1 && st.anim === undefined, `multisseleção: ${JSON.stringify(st)}`);
      check((await sigOf(1)).split('|').length === 3 && /^2:flyIn/.test(await sigOf(1)), `ordem: forma, tabela, imagem: ${await sigOf(1)}`);
      // B) corpo com 3 tópicos: Sequência "Por parágrafo" = 3 efeitos, um por tópico
      await selectIds([ids1[1]]);
      await js(`(() => { const s = document.getElementById('animSeq'); s.value = 'para'; })()`);
      await gal('wipe');
      await wait(300);
      st = await js(`(() => { const a = __slides.deck.slides[1].elements[1].anims || []; return { n: a.length, paras: a.map((x) => x.para.join('-')).join('|'), trig: a.map((x) => x.trigger).join(), grp: new Set(a.map((x) => x.grp)).size, seq: a[0]?.seq }; })()`);
      check(st.n === 3 && st.paras === '0|1|2' && st.trig === 'click,click,click' && st.grp === 1 && st.seq === 'para', `por parágrafo: ${JSON.stringify(st)}`);
      // Sequência "Por nível de tópico": o sub-tópico "Detalhe" vai junto com o pai
      await js(`(() => { const s = document.getElementById('animSeq'); s.value = 'level'; s.dispatchEvent(new Event('change')); })()`);
      await wait(300);
      st = await js(`(() => { const a = __slides.deck.slides[1].elements[1].anims || []; return { n: a.length, paras: a.map((x) => x.para.join('-')).join('|') }; })()`);
      check(st.n === 2 && st.paras === '0-1|2', `por nível de tópico: ${JSON.stringify(st)}`);
      await js(`(() => { const s = document.getElementById('animSeq'); s.value = 'para'; s.dispatchEvent(new Event('change')); })()`);
      await wait(300);
      check((await sigOf(1)).split('|').length === 6, `slide 2 com 6 efeitos: ${await sigOf(1)}`);
      // visualização no editor: cada tópico começa escondido
      const pv = js('__slides.anim.preview()');
      await wait(250);
      st = await js(`({ waitLi: document.querySelectorAll('#canvas .txi li.anim-wait').length, waitEl: document.querySelectorAll('#canvas .el.anim-wait').length })`);
      check(st.waitLi + st.waitEl >= 3, `visualização: itens ainda escondidos no começo: ${JSON.stringify(st)}`);
      await pv;
      await wait(900);
      // C) apresentação: 6 passos (forma, tabela, imagem, 3 tópicos)
      await js('__slides.startShow(1)');
      let sw2 = null;
      for (let t = 0; t < 60 && !sw2; t++) { sw2 = BrowserWindow.getAllWindows().find((w) => w !== win && /show\.html/.test(w.webContents.getURL())); await wait(150); }
      check(!!sw2, 'apresentação (slide 2) abriu');
      if (sw2) {
        check(await until('!!window.__show && !!window.__show.deck', 15000, sw2), 'apresentação 2 carregou');
        await wait(500);
        const cnt = () => js('({ step: __show.st.step, li: document.querySelectorAll(".frame .txi li.anim-wait").length, el: document.querySelectorAll(".frame .el.anim-wait").length, total: __show.clickSteps() })', sw2);
        let c = await cnt();
        check(c.total === 6 && c.li === 3 && c.el === 3, `começa com os 3 tópicos escondidos e 6 passos: ${JSON.stringify(c)}`);
        for (let k = 0; k < 6; k++) {
          key(sw2, 'Right'); await wait(750);
          c = await cnt();
          check(c.step === k + 1 && c.el === [2, 1, 0, 0, 0, 0][k] && c.li === [3, 3, 3, 2, 1, 0][k], `passo ${k + 1}: ${JSON.stringify(c)}`);
        }
        check(await js('getComputedStyle(document.body).backgroundColor', sw2) === 'rgb(0, 0, 0)', 'apresentação com fundo preto (sem herdar o tema claro)');
        const op = await js('[...document.querySelectorAll(".frame .txi li")].map((l) => getComputedStyle(l).opacity).join()', sw2);
        check(op === '1,1,1', `os 3 tópicos ficaram visíveis: ${op}`);
        await animShot('show-bullets', sw2);
        key(sw2, 'Escape');
        for (let t = 0; t < 40 && !sw2.isDestroyed(); t++) await wait(150);
      }
      // D) cursor num tópico: só aquele parágrafo; vários efeitos no mesmo elemento
      await js('__slides.goTo(0)');
      await wait(300);
      await js(`__slides.act(() => { __slides.deck.slides[0].elements.push({ id: 'etbxalfa', type: 'text', x: 120, y: 300, w: 600, h: 160, rot: 0, html: '<ul><li>Alfa</li><li>Beta</li><li>Gama</li></ul>', fontSize: 24, align: 'left', valign: 'top' }); })`);
      const ids0 = await js('__slides.deck.slides[0].elements.map((e) => e.id)');
      await js(`document.getElementById('animSeq').value = 'object'`);
      await js(`(() => { __slides.sel.clear(); __slides.sel.add('${ids0[1]}'); const ok = __slides.stage.startEdit('${ids0[1]}', 'start'); const li = document.querySelectorAll('#canvas .txi li')[1]; if (!li) { const e = __slides.deck.slides[0].elements; throw new Error('sem li: ' + ok + ' cur=' + __slides.cur + ' els=' + JSON.stringify(e.map((x) => [x.id, x.type, x.placeholder, (x.html || '').slice(0, 30)])) + ' dom=' + [...document.querySelectorAll('#canvas .el')].map((n) => n.dataset.id).join()); } getSelection().collapse(li.firstChild, 2); })()`);
      st = await js('__slides.stage.caretParas()');
      check(JSON.stringify(st) === '[1]', `cursor no 2º tópico: ${JSON.stringify(st)}`);
      await gal('fade');
      await wait(300);
      st = await js(`__slides.deck.slides[0].elements[1].anims.map((a) => (a.para || []).join('-') + a.type).join('|')`);
      check(st === '1fade', `só o parágrafo do cursor: ${st}`);
      // seleção de dois tópicos (Alfa..Beta): um efeito com os dois
      await js(`(() => { __slides.stage.startEdit('${ids0[1]}', 'start'); const lis = document.querySelectorAll('#canvas .txi li'); const r = document.createRange(); r.setStart(lis[0].firstChild, 1); r.setEnd(lis[1].firstChild, 2); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()`);
      st = await js('__slides.stage.caretParas()');
      check(JSON.stringify(st) === '[0,1]', `seleção em dois tópicos: ${JSON.stringify(st)}`);
      await js(`__slides.stage.stopEdit()`);
      // acrescentar efeitos (ênfase e saída) ao mesmo elemento, sem trocar o que existe
      await selectIds([ids0[1]]);
      await js(`document.getElementById('animSeq').value = 'object'`);
      await js(`__slides.anim.applyEffect('pulse', { add: true })`);
      await js(`document.getElementById('animSeq').value = 'object'`);
      await js(`__slides.anim.applyEffect('flyOut', { add: true })`);
      await wait(300);
      st = await js(`__slides.deck.slides[0].elements[1].anims.map((a) => a.type + ':' + (a.para ? a.para.join('-') : 'obj')).join('|')`);
      check(st === 'fade:1|pulse:obj|flyOut:obj', `vários efeitos no mesmo elemento: ${st}`);
      // E) Painel de Animação: lista, selecionar, reordenar (arrastar e ▲▼)
      await js('__slides.actions.animPane()');
      await js('__slides.goTo(1)');
      await selectIds([ids1[1]]);
      await wait(300);
      const items0 = await js(`[...document.querySelectorAll('#animList .ap-item')].map((i) => i.dataset.aid)`);
      const badges = await js(`document.querySelectorAll('#overlay .anim-badge').length`);
      check(items0.length === 6 && badges === 6, `painel com 6 efeitos e 6 números no palco: ${items0.length}/${badges}`);
      await animShot('pane-badges');
      const order0 = await sigOf(1);
      st = await js(`(() => { const it = document.querySelectorAll('#animList .ap-item'); it[5].click(); const A = __slides; return { sel: [...A.sel], selAid: A.anim.selAid, detail: !document.getElementById('animDetail').hidden }; })()`);
      check(st.sel.length === 1 && st.sel[0] === ids1[1] && st.selAid === items0[5] && st.detail, `clicar no item seleciona o objeto e o efeito: ${JSON.stringify(st)}`);
      await animShot('pane-selected');
      await js(`(() => { const dt = new DataTransfer(); const it = document.querySelectorAll('#animList .ap-item'); const r = it[0].getBoundingClientRect(); it[5].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); it[0].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientY: r.top + 1 })); it[0].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientY: r.top + 1 })); })()`);
      await wait(300);
      const items1 = await js(`[...document.querySelectorAll('#animList .ap-item')].map((i) => i.dataset.aid)`);
      check(items1[0] === items0[5] && items1.length === 6 && items1[1] === items0[0], `arrastar para o topo reordena: ${items1[0] === items0[5]}`);
      await js(`document.querySelector('#animList .ap-item[data-aid="${items0[5]}"] button[data-ap="down"]').click()`);
      await wait(300);
      const items2 = await js(`[...document.querySelectorAll('#animList .ap-item')].map((i) => i.dataset.aid)`);
      check(items2[1] === items0[5] && items2[0] === items0[0], '▼ desce o efeito');
      await js(`__slides.anim.moveTo('${items0[5]}', 5)`);
      check((await sigOf(1)) === order0, 'ordem restaurada');
      // propriedades do efeito selecionado no painel
      await js(`(() => { const d = document.getElementById('apDur'); d.value = '1.2'; d.dispatchEvent(new Event('change')); })()`);
      await wait(200);
      check(await js(`__slides.deck.slides[1].elements[1].anims.some((a) => a.dur === 1200)`), 'duração do efeito alterada pelo painel');
      await js(`(() => { const d = document.getElementById('apTrigger'); d.value = 'with'; d.dispatchEvent(new Event('change')); })()`);
      await wait(200);
      check(await js(`__slides.deck.slides[1].elements[1].anims.some((a) => a.trigger === 'with')`), 'início do efeito alterado pelo painel');
      await js('__slides.undo()'); await js('__slides.undo()');
      // Transições: dica aponta para Animações
      await js(`document.querySelector('.tab[data-tab="transitions"]').click()`);
      await wait(200);
      check(/guia Animações/.test(await js(`document.querySelector('[data-panel="transitions"]').textContent`)), 'guia Transições aponta para Animações');
      await animShot('transitions-hint');
      await js(`document.querySelector('.tab[data-tab="animations"]').click()`);
      await wait(300);
      await animShot('tab');
      // F) salva e reabre: efeitos preservados
      const before0 = await sigOf(0); const before1 = await sigOf(1);
      const out2 = path.join(tmp, 'slides-anim-test.pptx');
      try { fs.unlinkSync(out2); } catch { /* não existia */ }
      check(await js('__slides.save(false)'), 'salvar (animações)');
      fs.copyFileSync(out, out2);
      await js(`__slides.openFile(${JSON.stringify(out2)})`);
      await wait(700);
      const after0 = await sigOf(0); const after1 = await sigOf(1);
      check(before0 === after0 && before1 === after1 && before1.split('|').length === 6, `animações preservadas no .pptx:\n  ${before0} | ${after0}\n  ${before1} | ${after1}`);
      const JSZip = require('jszip');
      const zz = await JSZip.loadAsync(fs.readFileSync(out2));
      const sx = await zz.file('ppt/slides/slide2.xml').async('string');
      check(/<p:bldP [^>]*build="p"/.test(sx) && (sx.match(/<p:pRg [^>]*>/g) || []).length >= 3, `XML: construção por parágrafo (bldP build=p + pRg): ${(sx.match(/<p:pRg [^>]*>/g) || []).join('')}`);

      // arquivo real do PowerPoint (só leitura: salvar iria para o arquivo de teste)
      const real = path.join(os.homedir(), 'Downloads', 'formation_planetary.pptx');
      if (fs.existsSync(real)) {
        const t0 = Date.now();
        await js(`__slides.S.dirty = false; __slides.openFile(${JSON.stringify(real)})`);
        await until('__slides.deck.slides.length > 5', 30000);
        await wait(800);
        st = await js('({ n: __slides.deck.slides.length, thumbs: document.querySelectorAll("#thumbs .th").length, els: document.querySelectorAll("#canvas .el").length, ov: !!__slides.deck.themeOverride })');
        check(st.n === st.thumbs && st.n > 30 && st.els > 0, `formation_planetary.pptx: ${JSON.stringify(st)} em ${(Date.now() - t0) / 1000}s`);
        const ov = await js(`(() => { const s = document.getElementById('stage'); const r = s.getBoundingClientRect(); const out = []; for (const el of document.querySelectorAll('#stage *')) { const b = el.getBoundingClientRect(); if (b.right > r.right + 1 || b.bottom > r.bottom + 1) out.push((el.id || el.className || el.tagName) + ' ' + Math.round(b.right - r.right) + ',' + Math.round(b.bottom - r.bottom)); } return { sw: s.scrollWidth, cw: s.clientWidth, sh: s.scrollHeight, ch: s.clientHeight, out: out.slice(0, 8) }; })()`);
        check(ov.sw <= ov.cw && ov.sh <= ov.ch, `palco sem barras de rolagem no ajuste: ${JSON.stringify(ov)}`);
        await shot('slides-real');
        for (let k = 0; k < 6; k++) { await js(`__slides.goTo(${k * 5})`); await wait(150); }
        await shot('slides-real-25');
      }

      // menu de fontes abre (lista do sistema) e Esc fecha qualquer menu; gaveta Arquivo em cartão claro; logo volta à tela inicial
      await js("document.querySelector('.tab[data-tab=\"home\"]').click()");
      await wait(250);
      await js("document.querySelector('[data-menu=\"font\"]').click()");
      check(await until('document.querySelectorAll(".menu button").length > 20', 4000), 'menu de fontes abriu');
      key(win, 'Escape'); await wait(200);
      check(await js('document.querySelectorAll(".menu").length') === 0, 'Esc fecha o menu aberto');
      await js("document.querySelector('.tab[data-tab=\"file\"]').click()");
      await wait(700);
      st = await js('(() => { const c = getComputedStyle(document.querySelector(".bs-nav")).backgroundColor.match(/[0-9]+/g).map(Number); return c[0] + c[1] + c[2]; })()');
      check(st > 600, 'gaveta Arquivo com fundo claro: ' + st);
      await js('__slides.actions.closeBackstage()');
      await wait(300);
      await js('__slides.act(() => { __slides.deck.slides[0].notes = "x"; })');
      check(await js('__slides.S.dirty'), 'documento sujo antes do logo');
    await js("document.querySelector('#tabs [data-lib-toggle]').click(); true"); check(await until("!!document.querySelector('#libpanel:not([hidden]) .lbp-card, #libpanel:not([hidden]) .lbp-empty')", 6000), 'painel da Biblioteca abre neste modo');
    await js("document.querySelector('#tabs [data-lib-toggle]').click(); true");

      await js('document.querySelector(".rail-home").click()');
      check(await until('[...document.querySelectorAll(".dialog button")].some((b) => b.textContent === "Cancelar")', 4000), 'logo do menu lateral pergunta se salva (documento sujo)');
      await js('[...document.querySelectorAll(".dialog button")].find((b) => b.textContent === "Cancelar").click()');
      await wait(400);
      check(await js('!!window.__slides && location.pathname.endsWith("slides.html")'), 'Cancelar permanece no modo Apresentações');
      const goneStart = new Promise((r) => win.webContents.once('did-navigate', (_e, url) => r(url)));
      check(await js('document.querySelectorAll("#tabs [data-rail-home]").length === 1 && document.querySelector("#tabs [data-rail-home] .rl").textContent === "Início"'), "um único item Início no menu lateral");
      await js('document.querySelector("#tabs [data-rail-home]").click()');
      await until('[...document.querySelectorAll(".dialog button")].some((b) => b.textContent === "Não Salvar")', 4000);
      await js('[...document.querySelectorAll(".dialog button")].find((b) => b.textContent === "Não Salvar").click()');
      const url = await Promise.race([goneStart, wait(8000).then(() => '')]);
      check(/start.html/.test(url), 'logo leva à tela inicial: ' + url);
      const ignorable = consoleErr.filter((m) => !/Autofill|DevTools|Electron Security Warning/i.test(m));
      check(!ignorable.length, `sem erros no console${ignorable.length ? `: ${ignorable.slice(0, 5).join(' || ')}` : ''}`);
    } catch (e) {
      errors.push(`exceção: ${e.stack || e.message} | console: ${consoleErr.slice(-3).join(' || ')}`);
    }
    if (errors.length) { console.error(`FALHOU:\n- ${errors.join('\n- ')}`); app.exit(1); }
    else { console.log('PASSOU: modo Apresentações'); app.exit(0); }
  });
};
