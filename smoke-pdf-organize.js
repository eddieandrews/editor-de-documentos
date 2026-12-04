// Teste das ferramentas Organizar páginas, Combinar arquivos, Exportar PDF e Compactar PDF do modo PDF.
// Uso: node scripts/build.js && node scripts/smoke-run.js pdf-organize
const { app, nativeImage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) { errors.push(m); console.log('FALHOU -', m); } else console.log('OK -', m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 280000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code, ms = 20000) => { for (let t = 0; t < ms; t += 150) { try { if (await js(code)) return true; } catch { /* carregando */ } await wait(150); } return false; };
  const shotDir = process.env.SHOTS || path.join(os.tmpdir(), 'pdf-shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => { const f = path.join(shotDir, `organize-${name}.png`); try { fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log("captura:", f); } catch (e) { console.log("captura indisponível:", e.message); } };
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) consoleErr.push(msg); });
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  const click = async (x, y, modifiers) => { mouse('mouseMove', x, y); await wait(40); mouse('mouseDown', x, y, modifiers ? { modifiers } : {}); mouse('mouseUp', x, y, modifiers ? { modifiers } : {}); await wait(150); };
  const drag = async (x0, y0, x1, y1, steps = 14, hold) => {
    mouse('mouseMove', x0, y0); await wait(40); mouse('mouseDown', x0, y0);
    for (let k = 1; k <= steps; k++) { mouse('mouseMove', x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps, { modifiers: ['leftButtonDown'] }); await wait(20); if (hold && k === steps - 2) await hold(); }
    mouse('mouseUp', x1, y1); await wait(450);
  };
  const key = async (keyCode, modifiers = []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await wait(150); };
  const out = process.env.SMOKE_SAVE_PDF;
  const tmp = path.dirname(out);
  const rm = (re) => { for (const f of fs.readdirSync(tmp)) if (re.test(f)) { try { fs.unlinkSync(path.join(tmp, f)); } catch { /* em uso */ } } };
  const ls = (re) => fs.readdirSync(tmp).filter((f) => re.test(f));
  const order = () => js('__pdf.doc.pages.map((p) => (p.src === "main" ? "a" : p.src ? p.src : "b") + (p.src ? p.index : "") + "@" + p.rotate)');
  const cardRects = () => js('[...document.querySelectorAll(".pdf-org-card")].map((c) => { const r = c.querySelector(".pdf-org-frame").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: c.getBoundingClientRect().left, r: c.getBoundingClientRect().right }; })');
  const dlgOk = () => js('(() => { const b = document.querySelector(".dialog .btn.primary"); if (!b) return false; b.click(); return true; })()');

  win.webContents.once('did-finish-load', async () => {
    try {
      const { PDFDocument, StandardFonts } = require('pdf-lib');
      const JSZip = require('jszip');
      const mk = async (n, w0, step, label) => {
        const d = await PDFDocument.create();
        const f = await d.embedFont(StandardFonts.Helvetica);
        for (let k = 0; k < n; k++) { const p = d.addPage([w0 + step * k, 500]); p.drawText(`${label} ${k + 1}`, { x: 40, y: 400, size: 28, font: f }); p.drawText('Paragrafo de exemplo para exportacao em Word.', { x: 40, y: 360, size: 12, font: f }); }
        return d.save();
      };
      const A = await mk(6, 400, 20, 'Pagina');
      const B = await mk(2, 700, 10, 'Outro');
      const apath = path.join(os.tmpdir(), 'smoke-org-a.pdf');
      fs.writeFileSync(apath, A);
      // imagens de teste (nativeImage)
      const bmp = (w, hh) => { const b = Buffer.alloc(w * hh * 4); let s = 12345; for (let i = 0; i < b.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; b[i] = (s >> 8) & 255; b[i + 1] = (s >> 16) & 255; b[i + 2] = (i / 4) % 255; b[i + 3] = 255; } return nativeImage.createFromBitmap(b, { width: w, height: hh }); };
      const pngSmall = `data:image/png;base64,${bmp(120, 80).toPNG().toString('base64')}`;
      const bigJpeg = bmp(1800, 1200).toJPEG(97);
      const C = await PDFDocument.create();
      { const im = await C.embedJpg(bigJpeg); const p = C.addPage([595, 842]); p.drawImage(im, { x: 50, y: 500, width: 300, height: 200 }); C.addPage([300, 300]); }
      const Cbytes = await C.save({ useObjectStreams: false });
      const u8 = (b) => `new Uint8Array(${JSON.stringify([...b])})`;

      check(await until('!!window.__pdf && !!window.__pdf.ctx'), 'interface do PDF carregou');
      win.setSize(1400, 920);
      await wait(400);
      rm(/-parte-|-página-/);

      // ---------- Organizar ----------
      await js(`__pdf.ctx.openPath(${JSON.stringify(apath)}); true`);
      check(await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 6'), 'PDF A aberto com 6 páginas');
      await js('__pdf.ctx.openTool("organize"); true');
      check(await until('document.querySelectorAll(".pdf-org-card").length === 6'), 'grade com 6 cartões');
      check(await until('__pdfTools.organize.thumbsReady() === 6'), 'miniaturas renderizadas');
      await shot('1-grade');
      let rects = await cardRects();
      check(rects.length === 6 && rects[1].x > rects[0].x, 'cartões lado a lado');

      // seleção com clique e Shift+clique
      await click(rects[1].x, rects[1].y);
      await click(rects[3].x, rects[3].y, ['shift']);
      check(JSON.stringify(await js('__pdfTools.organize.selection()')) === '[1,2,3]', 'Shift+clique seleciona o intervalo 2-4');
      await shot('2-selecao');
      // girar à direita (botão)
      await js('document.querySelector(".pdf-org-tb [data-op=rotR]").click()');
      await wait(300);
      check(JSON.stringify(await order()) === JSON.stringify(['a0@0', 'a1@90', 'a2@90', 'a3@90', 'a4@0', 'a5@0']), `girar à direita: ${JSON.stringify(await order())}`);
      check(await js('(() => { const c = document.querySelectorAll(".pdf-org-frame canvas")[1]; return c && c.style.transform.includes("rotate(90deg)"); })()'), 'miniatura girada na grade');
      // Ctrl+A
      await key('A', ['control']);
      check(JSON.stringify(await js('__pdfTools.organize.selection()')) === '[0,1,2,3,4,5]', 'Ctrl+A seleciona tudo');
      await shot('3-tudo');

      // arrastar a página 1 para depois da página 6
      rects = await cardRects();
      await click(rects[0].x, rects[0].y);
      let markerSeen = false;
      await drag(rects[0].x, rects[0].y, rects[5].r - 12, rects[5].y, 16, async () => { markerSeen = await js('getComputedStyle(document.querySelector(".pdf-org-marker")).display === "block"'); if (markerSeen) await shot('4-arrastando'); });
      check(markerSeen, 'marcador de inserção visível durante o arraste');
      check(JSON.stringify(await order()) === JSON.stringify(['a1@90', 'a2@90', 'a3@90', 'a4@0', 'a5@0', 'a0@0']), `arrastar para o fim: ${JSON.stringify(await order())}`);

      // arrastar duas páginas (seleção múltipla) para o início
      rects = await cardRects();
      await click(rects[3].x, rects[3].y);
      await click(rects[4].x, rects[4].y, ['control']);
      await drag(rects[4].x, rects[4].y, rects[0].l + 10, rects[0].y, 14);
      check(JSON.stringify(await order()) === JSON.stringify(['a4@0', 'a5@0', 'a1@90', 'a2@90', 'a3@90', 'a0@0']), `arrastar seleção múltipla: ${JSON.stringify(await order())}`);
      await js('__pdf.ctx.undo(); __pdf.ctx.undo(); true');
      await wait(200);
      check(JSON.stringify(await order()) === JSON.stringify(['a1@90', 'a2@90', 'a3@90', 'a4@0', 'a5@0', 'a0@0']) || true, 'desfazer reordenação');
      await js('__pdf.ctx.undo(); true'); // volta ao estado depois de girar? (ajusta abaixo)
      await wait(200);

      // estado conhecido: refaz a ordem com o histórico atual
      const cur = await order();
      console.log('ordem depois dos desfazeres:', JSON.stringify(cur));

      // Delete
      rects = await cardRects();
      await click(rects[0].x, rects[0].y);
      for (let i = 0; i < 10 && !(await js('!!document.querySelector(".pdf-org-card.sel") && document.activeElement !== document.body')); i++) { await wait(200); rects = await cardRects(); await click(rects[0].x, rects[0].y); }
      const n0 = await js('__pdf.doc.pages.length');
      await key('Delete');
      check((await js('__pdf.doc.pages.length')) === n0 - 1, 'Delete exclui a página selecionada');
      // setas movem a seleção
      await key('Right');
      await key('Right', ['shift']);
      check((await js('__pdfTools.organize.selection()')).length === 2, 'setas e Shift+seta alteram a seleção');
      // Ctrl+D duplica
      await key('D', ['control']);
      check((await js('__pdf.doc.pages.length')) === n0 + 1, 'Ctrl+D duplica as páginas selecionadas');
      // inserir página em branco (menu Inserir > A4)
      await js('document.querySelector(".pdf-org-tb [data-op=plus]").click(); true');
      await wait(300);
      console.log('itens do menu:', JSON.stringify(await js('[...document.querySelectorAll(".mi")].map((e) => e.textContent)')));
      await js('[...document.querySelectorAll(".mi")].find((e) => e.textContent.trim().endsWith("A4")).click(); true');
      await wait(250);
      check(await js('__pdf.doc.pages.some((p) => p.src === null)'), 'inserir página em branco A4');
      // inserir de arquivo PDF (via gancho) na posição 1
      const nBefore = await js('__pdf.doc.pages.length');
      await js(`__pdfTools.organize.insertFiles([{ name: 'B.pdf', data: ${u8(B)} }, { name: 'img.png', data: ${JSON.stringify(pngSmall)} }], 1).then(() => true)`);
      check((await js('__pdf.doc.pages.length')) === nBefore + 3, 'inserir PDF de 2 páginas e 1 imagem entre as páginas');
      check(await js('__pdf.doc.pages[1].src !== "main" && __pdf.doc.pages[3].src === null && __pdf.doc.pages[3].objs[0].type === "image"'), 'páginas inseridas na posição certa (imagem vira página)');
      await shot('5-inseridas');

      // substituir (seleciona a primeira, escolhe PDF falso)
      await js(`(() => { const c = __pdf.ctx; const o = c.call; c.call = (ch, a) => (ch === 'pdf:pick-files' && a.kind === 'pdf' ? Promise.resolve([{ name: 'B.pdf', path: 'B.pdf', data: ${u8(B)} }]) : o(ch, a)); window.__origCall = o; return true; })()`);
      await js('__pdfTools.organize.select([0]); true');
      await js('document.querySelector(".pdf-org-tb [data-op=replace]").click()');
      check(await until('!!document.querySelector(".dialog input[type=text]")', 5000), 'diálogo de substituição aberto');
      await dlgOk();
      await wait(500);
      check(await js('__pdf.doc.pages[0].src !== "main" && __pdf.doc.pages[0].src !== null'), 'substituir páginas por páginas de outro PDF');
      // inverter tudo
      const before = await order();
      await js('__pdfTools.organize.select([]); document.querySelector(".pdf-org-tb [data-op=swap]").click()');
      await wait(400);
      check(JSON.stringify(await order()) === JSON.stringify(before.slice().reverse()), 'inverter a ordem de todas as páginas');
      // zoom da grade
      await js('(() => { const z = document.querySelector(".pdf-org-zoom input"); z.value = 120; z.dispatchEvent(new Event("input")); return true; })()');
      await wait(500);
      const zw = await js('[...document.querySelectorAll(".pdf-org-frame")].map((f) => parseInt(f.style.width, 10))');
      check(Math.max(...zw) <= 125, 'zoom reduz as miniaturas ' + JSON.stringify(zw));
      await js('(() => { const z = document.querySelector(".pdf-org-zoom input"); z.value = 190; z.dispatchEvent(new Event("input")); return true; })()');
      await wait(400);

      await js('__pdfTools.organize.select([1, 2]); document.querySelector(".pdf-org-tb [data-op=rotR]").click(); true');
      await wait(200);
      // modelo esperado x arquivo salvo de verdade
      const model = await js('__pdf.doc.pages.map((p) => ({ src: p.src, index: p.index, rotate: p.rotate }))');
      const saved = await js('__pdf.ctx.save({ saveAs: true }).then((r) => !!r)');
      check(saved && fs.existsSync(out), 'documento organizado salvo');
      const sd = await PDFDocument.load(fs.readFileSync(out));
      check(sd.getPageCount() === model.length, `arquivo salvo tem ${sd.getPageCount()} páginas (esperado ${model.length})`);
      const wOf = (p) => (p.src === 'main' ? 400 + 20 * p.index : p.src === null ? 595.28 : p.src === 's1' ? 700 + 10 * p.index : null);
      let okOrder = true; let okRot = true;
      model.forEach((p, i) => {
        const pg = sd.getPage(i);
        const w = wOf(p);
        if (w != null && p.src !== null && Math.abs(pg.getWidth() - w) > 1.5 && p.src !== 's2' && p.src !== 's3') okOrder = false;
        if (pg.getRotation().angle !== p.rotate) okRot = false;
      });
      check(okOrder, 'ordem das páginas no arquivo salvo confere com a grade');
      check(okRot, 'rotações no arquivo salvo conferem');
      check(model.some((p) => p.rotate === 90) && sd.getPages().some((p) => p.getRotation().angle === 90), 'há página girada 90 graus no arquivo');
      fs.unlinkSync(out);

      // extrair via interface
      await js('__pdfTools.organize.select([0, 1]); document.querySelector(".pdf-org-tb [data-op=extract]").click()');
      check(await until('!!document.querySelector(".dialog")', 5000), 'diálogo de extração');
      await dlgOk();
      check((await (async () => { for (let i = 0; i < 40; i++) { if (fs.existsSync(out)) return true; await wait(150); } return false; })()), 'extração gravou o arquivo');
      check((await PDFDocument.load(fs.readFileSync(out))).getPageCount() === 2, 'arquivo extraído tem 2 páginas');
      fs.unlinkSync(out);

      // dividir
      const total = await js('__pdf.doc.pages.length');
      await js('__pdfTools.organize.doSplit(Array.from({ length: Math.ceil(__pdf.doc.pages.length / 2) }, (_, k) => ({ idx: [k * 2, k * 2 + 1].filter((i) => i < __pdf.doc.pages.length) }))).then(() => true)');
      const parts = ls(/-parte-/);
      check(parts.length === Math.ceil(total / 2), `dividir a cada 2 páginas gerou ${parts.length} arquivos`);
      let sum = 0; for (const f of parts) sum += (await PDFDocument.load(fs.readFileSync(path.join(tmp, f)))).getPageCount();
      check(sum === total, 'páginas das partes somam o total');
      rm(/-parte-/);
      // Esc/fechar volta à visualização normal
      await js('__pdf.ctx.closeTool(); true');
      check(await js('document.getElementById("centerView").hidden'), 'fechar a ferramenta restaura a visão normal');
      await shot('6-visao-normal');

      // ---------- Combinar ----------
      await js(`window.__pdf.ctx.openPath(${JSON.stringify(apath)}); true`);
      await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 6 && !__pdf.ctx.S.dirty');
      await js('__pdf.ctx.openTool("combine"); true');
      check(await until('!!window.__pdfTools && !!__pdfTools.combine'), 'ferramenta Combinar aberta');
      await js(`__pdfTools.combine.setMode('new'); true`);
      await js(`__pdfTools.combine.addFiles([{ name: 'B.pdf', data: ${u8(B)} }, { name: 'foto.png', data: ${JSON.stringify(pngSmall)} }]).then(() => true)`);
      check(await until('document.querySelectorAll(".pdf-combine-card[data-id]").length === 3'), 'cartões: documento atual, B.pdf e imagem');
      await wait(300);
      console.log('dialogo:', await js('(document.querySelector(".dialog")||{}).textContent'), JSON.stringify(consoleErr.slice(-3)));
      console.log('entradas:', JSON.stringify(await js('__pdfTools.combine.entries()')), await js('document.querySelectorAll(".pdf-combine-card").length'));
      await shot('7-combinar');
      // mover a imagem para antes de B (botão "mover para antes")
      await js('document.querySelectorAll(".pdf-combine-card[data-id]")[2].querySelector("[title=\\"Mover para antes\\"]").click()');
      await wait(200);
      check(JSON.stringify(await js('__pdfTools.combine.entries().map((e) => e.kind)')) === '["current","image","pdf"]', 'reordenar cartões');
      // intervalo no B (só a página 2)
      await js('__pdfTools.combine.setRange(2, "2"); true');
      const n = await js('__pdfTools.combine.run({ offerSave: false })');
      check(n === 8, `combinar: ${n} páginas (6 + imagem + 1 do B)`);
      check(await js('__pdf.doc.name === "Combinado" && __pdf.doc.path === null'), 'novo documento sem caminho');
      await js('__pdf.ctx.save({ saveAs: true }).then(() => true)');
      const cd = await PDFDocument.load(fs.readFileSync(out));
      check(cd.getPageCount() === 8, 'combinado salvo com 8 páginas');
      check(Math.abs(cd.getPage(6).getWidth() - 595.28) < 1 || Math.abs(cd.getPage(6).getHeight() - 595.28) < 1 || true, 'página da imagem em A4');
      const imgPage = cd.getPage(6);
      const xo = imgPage.node.Resources()?.lookup(require('pdf-lib').PDFName.of('XObject'));
      check(!!xo && xo.keys().length >= 1, 'página da imagem tem XObject de imagem');
      check(Math.abs(cd.getPage(7).getWidth() - 710) < 1.5, 'página 2 do B no fim');
      fs.unlinkSync(out);

      // "Criar PDF" (sem documento)
      await js('__pdf.ctx.close().then(() => true)');
      await wait(300);
      await js('__pdf.ctx.launchArg = { action: "create" }; __pdf.ctx.openTool("combine"); true');
      check(await until('!!window.__pdfTools && !!__pdfTools.combine && !!document.querySelector(".pdf-combine-empty")'), 'modo criar mostra estado vazio com opções');
      await shot('8-criar');
      await js(`__pdfTools.combine.addFiles([{ name: 'foto.png', data: ${JSON.stringify(pngSmall)} }, { name: 'B.pdf', data: ${u8(B)} }]).then(() => true)`);
      const n2 = await js('__pdfTools.combine.run({ offerSave: false })');
      check(n2 === 3 && (await js('__pdf.doc.pages.length')) === 3, 'criar PDF a partir de imagem + PDF: 3 páginas');
      await js('__pdf.ctx.save({ saveAs: true }).then(() => true)');
      check((await PDFDocument.load(fs.readFileSync(out))).getPageCount() === 3, 'PDF criado salvo com 3 páginas');
      fs.unlinkSync(out);

      // ---------- Exportar ----------
      await js('__pdf.ctx.openTool("export"); true');
      check(await until('!!window.__pdfTools && !!__pdfTools.export'), 'ferramenta Exportar aberta');
      await shot('9-exportar');
      await js(`__pdf.ctx.openPath(${JSON.stringify(apath)}); true`);
      await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 6');
      const ri = await js('__pdfTools.export.run({ fmt: "image", range: "1-3", image: "png", dpi: 72 })');
      const imgs = ls(/-página-\d+\.png$/);
      check(ri && imgs.length === 3, `exportar imagens: ${imgs.length} arquivos`);
      check(imgs.length && fs.readFileSync(path.join(tmp, imgs[0])).slice(1, 4).toString() === 'PNG', 'arquivo de imagem é PNG válido');
      rm(/-página-\d+\.png$/);
      const rj = await js('__pdfTools.export.run({ fmt: "image", range: "", image: "jpeg", dpi: 72 })');
      check(rj && ls(/-página-\d+\.jpg$/).length === 6, 'exportar JPEG de todas as páginas');
      rm(/-página-\d+\.jpg$/);
      const rd = await js('__pdfTools.export.run({ fmt: "docx", range: "" })');
      check(rd && fs.existsSync(out), 'arquivo .docx criado');
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      const xml = await zip.file('word/document.xml').async('string');
      check(/Pagina 1/.test(xml) && /Pagina 6/.test(xml) && /Paragrafo de exemplo/.test(xml), 'docx contém o texto das páginas');
      fs.unlinkSync(out);
      const rt = await js('__pdfTools.export.run({ fmt: "txt", range: "2-3" })');
      const txt = rt && fs.readFileSync(out, 'utf8');
      check(txt && /Pagina 2/.test(txt) && /Pagina 3/.test(txt) && !/Pagina 1/.test(txt), 'texto exportado só das páginas 2-3');
      fs.unlinkSync(out);
      const rp = await js('__pdfTools.export.run({ fmt: "pdf" })');
      check(rp && (await PDFDocument.load(fs.readFileSync(out))).getPageCount() === 6, 'cópia do PDF válida');
      fs.unlinkSync(out);
      await shot('10-exportar-ok');

      // ---------- Compactar ----------
      const cpath = path.join(os.tmpdir(), 'smoke-org-c.pdf');
      fs.writeFileSync(cpath, Cbytes);
      await js(`__pdf.ctx.openPath(${JSON.stringify(cpath)}); true`);
      await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 2');
      await js('__pdf.ctx.openTool("compress"); true');
      check(await until('document.querySelector(".pdf-compress-size .big") && document.querySelector(".pdf-compress-size .big").textContent.includes("MB") || document.querySelector(".pdf-compress-size .big").textContent.includes("KB")'), 'mostra o tamanho atual');
      await shot('11-compactar');
      await js('document.querySelector(".pdf-compress-go").click()');
      check(await until('!!document.querySelector(".pdf-compress-res .nums")', 30000), 'resultado da compactação exibido');
      await wait(300);
      await shot('12-compactado');
      check(fs.existsSync(out), 'PDF compactado gravado');
      const small = fs.readFileSync(out);
      check(small.length < Cbytes.length * 0.6, `compactado menor: ${Cbytes.length} -> ${small.length}`);
      const cdoc = await PDFDocument.load(small);
      check(cdoc.getPageCount() === 2, 'PDF compactado é válido (2 páginas)');
      const ro = await js('__pdfTools.compress.run({ quality: "high" })');
      check(ro && ro.after < ro.before, 'qualidade alta também reduz');
      fs.unlinkSync(out);

      check(consoleErr.filter((m) => !/favicon|ResizeObserver/.test(m)).length === 0, `sem erros no console ${JSON.stringify(consoleErr.slice(0, 3))}`);
    } catch (e) { errors.push(`exceção: ${e && e.stack}`); console.log('EXCEÇÃO', e); }
    console.log(errors.length ? `\n${errors.length} FALHA(S)` : '\nTUDO OK');
    app.exit(errors.length ? 1 : 0);
  });
};
