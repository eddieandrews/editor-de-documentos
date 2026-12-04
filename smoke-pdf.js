// Teste do modo PDF: gera um PDF (pdf-lib), abre pelo caminho de abertura e exercita renderização, zoom, navegação,
// miniaturas, busca, objetos de texto (mover/redimensionar), realce a partir de seleção, caneta, nota, desfazer/refazer,
// editar texto existente, excluir, formulário, redação, salvar (motor) e reabrir.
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
  const until = async (code, ms = 20000) => { for (let t = 0; t < ms; t += 150) { try { if (await js(code)) return true; } catch { /* carregando */ } await wait(150); } return false; };
  const shotDir = process.env.SHOTS || path.join(os.tmpdir(), 'pdf-shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => { const f = path.join(shotDir, `${name}.png`); try { fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log("captura:", f); } catch (e) { console.log("captura indisponível:", e.message); } };
  const ready0 = (ms = 20000) => until(`(() => { const pg = document.querySelector('.pg[data-i="0"]'); if (!pg || !pg.querySelector('.textLayer span')) return false; const r = pg.getBoundingClientRect(); const c = document.getElementById('scroller').getBoundingClientRect(); return r.bottom > c.top + 100 && r.top < c.bottom - 100; })()`, ms);
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) { consoleErr.push(msg); if (process.env.SMOKE_DEBUG) console.log('console:', msg); } });
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  const click = async (x, y) => { mouse('mouseMove', x, y); await wait(40); mouse('mouseDown', x, y); mouse('mouseUp', x, y); await wait(120); };
  const drag = async (x0, y0, x1, y1, steps = 8, stepMs = 16) => {
    mouse('mouseMove', x0, y0); await wait(40); mouse('mouseDown', x0, y0);
    for (let k = 1; k <= steps; k++) { mouse('mouseMove', x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps, { modifiers: ['leftButtonDown'] }); await wait(stepMs); }
    mouse('mouseUp', x1, y1); await wait(150);
  };

  win.webContents.once('did-finish-load', async () => {
    try {
      const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
      // ---------- PDF de teste ----------
      const src = await PDFDocument.create();
      const font = await src.embedFont(StandardFonts.Helvetica);
      for (let i = 1; i <= 5; i++) {
        const p = src.addPage([595, 842]);
        p.drawText(`Capitulo ${i} Alfa${i}`, { x: 72, y: 760, size: 24, font, color: rgb(0.1, 0.1, 0.4) });
        for (let l = 0; l < 6; l++) p.drawText(`Linha ${l + 1} da pagina ${i}: lorem ipsum dolor sit amet consectetur.`, { x: 72, y: 700 - l * 18, size: 12, font });
      }
      const form = src.getForm();
      const tf = form.createTextField('nome');
      tf.addToPage(src.getPage(0), { x: 72, y: 540, width: 220, height: 24 });
      const pdfPath = path.join(os.tmpdir(), 'smoke-teste.pdf');
      fs.writeFileSync(pdfPath, await src.save());
      const out = process.env.SMOKE_SAVE_PDF;
      try { fs.unlinkSync(out); } catch { /* não existia */ }

      check(await until('!!window.__pdf && !!window.__pdf.ctx'), 'interface do PDF carregou');
      win.setSize(1400, 920);
      await wait(500);
      check(await js('!document.getElementById("empty").hidden'), 'estado vazio visível');
      await shot('pdf-1-vazio');

      // ---------- abrir ----------
      await js(`__pdf.ctx.openPath(${JSON.stringify(pdfPath)}); true`);
      check(await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 5'), 'PDF aberto com 5 páginas');
      check(await until(`(() => { const c = document.querySelector('.pg .cv'); if (!c) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] < 200) return true; return false; })()`), 'página renderizada no canvas (pixels escuros do texto)');
      check(await until('document.querySelectorAll(".pg .textLayer span").length > 3'), 'camada de texto criada');
      const mounted = await js('__pdf.ctx.mountedPages().length');
      check(mounted >= 1 && mounted <= 5, `virtualização: ${mounted} páginas montadas`);
      check(await js('document.getElementById("doctitle").textContent.includes("smoke-teste")'), 'título mostra o nome do arquivo');
      await wait(600);
      await shot('pdf-2-aberto');

      // ---------- zoom e navegação ----------
      await js('__pdf.ctx.setZoom(1.5)');
      check(Math.abs(await js('__pdf.ctx.view.zoom') - 1.5) < 0.001 && (await js('document.getElementById("zoomPct").textContent')) === '150%', 'zoom 150%');
      await js('__pdf.ctx.fitTo("width")');
      check(await js('__pdf.ctx.view.fit') === 'width', 'ajustar à largura');
      await js('__pdf.ctx.goTo(3)');
      check(await until('__pdf.ctx.S.cur === 3'), 'ir para a página 4');
      check((await js('document.getElementById("sbPage").textContent')).includes('4 de 5'), 'barra de status: página 4 de 5');
      await js('__pdf.ctx.goTo(0)');
      await until('__pdf.ctx.S.cur === 0');

      // ---------- miniaturas ----------
      await js('__pdf.ctx.showPanel("thumbs")');
      check(await until('document.querySelectorAll(".pp-thumbs .thumb").length === 5'), '5 miniaturas');
      check(await until('document.querySelectorAll(".pp-thumbs .thumb canvas").length >= 2', 15000), 'miniaturas renderizadas');

      // ---------- busca ----------
      const found = await js('__pdf.ctx.find("alfa3").then((r) => r.count)');
      check(found === 1, `busca "alfa3" (sem diferenciar maiúsculas): ${found}`);
      check(await until('__pdf.ctx.S.cur === 2'), 'busca levou à página 3');
      check(await js('document.querySelectorAll(".pg .hl").length >= 1'), 'realce da busca desenhado');
      const many = await js('__pdf.ctx.find("lorem").then((r) => r.count)');
      check(many === 30, `busca "lorem": ${many} ocorrências`);
      await js('__pdf.ctx.closeFind(); __pdf.ctx.goTo(0)');
      await until('__pdf.ctx.S.cur === 0');
      await wait(300);

      // ---------- texto: adicionar, mover, redimensionar ----------
      await js(`__pdf.ctx.fitTo('width'); __pdf.ctx.goTo(0); true`);
      await wait(500);
      const base = await js('__pdf.doc.pages[0].objs.length');
      await js('__pdf.ctx.setAnnotTool("text")');
      let c = await js('__pdf.ctx.toClient(0, 300, 120)');
      await click(c.x, c.y);
      check(await until('__pdf.ctx.isEditing()'), 'clique com a ferramenta Texto abriu a edição');
      win.webContents.insertText('Olá, mundo!');
      await wait(150);
      await shot('pdf-7-formatacao-texto');
      await js('__pdf.ctx.endEdit()');
      await wait(200);
      const tobj = await js('(() => { const o = __pdf.doc.pages[0].objs.find((x) => x.type === "text"); return o ? { id: o.id, x: o.x, y: o.y, w: o.w, text: o.text } : null; })()');
      check(tobj && tobj.text === 'Olá, mundo!', `objeto de texto criado: ${JSON.stringify(tobj)}`);
      check(await js('document.querySelectorAll(".pg .ob-text").length === 1 && !!document.querySelector(".fmtbar")'), `texto no overlay e barra de formatação criada: ${await js('JSON.stringify([document.querySelectorAll(".pg .ob-text").length, !!document.querySelector(".fmtbar"), __pdf.ctx.mountedPages()])')}`);
      // mover com o mouse
      await js(`__pdf.ctx.select(0, ['${tobj.id}'])`);
      const r = await js(`(() => { const b = document.querySelector('.ob-text[data-id="${tobj.id}"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      await drag(r.x, r.y, r.x + 90, r.y + 60);
      const moved = await js(`(() => { const o = __pdf.ctx.getObj(0, '${tobj.id}'); return { x: o.x, y: o.y }; })()`);
      check(moved.x > tobj.x + 30 && moved.y > tobj.y + 20, `arrastar o texto: ${JSON.stringify({ de: [tobj.x, tobj.y], para: moved })}`);
      // redimensionar pela alça sudeste
      const hd = await js(`(() => { const b = document.querySelector('.selui .hd[data-h="se"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      await drag(hd.x, hd.y, hd.x + 80, hd.y + 10);
      const w2 = await js(`__pdf.ctx.getObj(0, '${tobj.id}').w`);
      check(w2 > tobj.w + 30, `redimensionar pela alça: largura ${tobj.w} -> ${w2}`);

      // ---------- realce de uma seleção de texto ----------
      await js('__pdf.ctx.goTo(0); true'); check(await ready0(), 'página 1 com camada de texto pronta');
      check(await js('__pdf.selectText(0, "Capitulo")'), 'seleção programática do texto');
      check(await js('__pdf.ctx.markSelection("highlight")'), 'marcar seleção como realce');
      const hl = await js('__pdf.doc.pages[0].objs.find((o) => o.type === "highlight")');
      check(hl && hl.rects.length >= 1 && hl.rects[0].w > 20 && /Capitulo/.test(hl.text || ''), `realce criado: ${JSON.stringify(hl && hl.rects[0])}`);
      await wait(200);

      // ---------- caneta e nota ----------
      await js('__pdf.ctx.setAnnotTool("ink")');
      let a = await js('__pdf.ctx.toClient(0, 100, 400)');
      let b = await js('__pdf.ctx.toClient(0, 260, 440)');
      // sob carga o renderer funde eventos de ponteiro: passos mais lentos e até 3 tentativas
      const inkOk = 'window.__pdf.doc.pages[0].objs.some((o) => o.type === "ink" && o.strokes[0].length >= 3)';
      for (let k = 0; k < 3 && !(await js(inkOk)); k++) { await drag(a.x, a.y + k * 6, b.x, b.y + k * 6, 14, 30 + k * 30); await until(inkOk, 1500); }
      check(await js(inkOk), 'traço com a caneta (ink)');
      await js('__pdf.ctx.setAnnotTool(null)');
      await js('__pdf.ctx.setAnnotTool("note")');
      a = await js('__pdf.ctx.toClient(0, 450, 150)');
      await click(a.x, a.y);
      check(await until('__pdf.doc.pages[0].objs.some((o) => o.type === "note")'), 'nota adesiva criada');
      await until('!!document.querySelector(".notepop")', 3000);
      await js('(() => { const t = document.querySelector(".notepop textarea"); if (t) { t.value = "Revisar este trecho"; t.dispatchEvent(new Event("input")); } document.querySelector(".np-ok")?.click(); })()');
      check(await js('__pdf.doc.pages[0].objs.find((o) => o.type === "note").text === "Revisar este trecho"'), 'texto da nota gravado');
      await wait(200);

      // ---------- desfazer / refazer ----------
      await js(`__pdf.ctx.addObj(0, { type: 'rect', x: 400, y: 300, w: 80, h: 50, stroke: '#A4133C', width: 2 })`);
      const n0 = await js('__pdf.doc.pages[0].objs.length');
      await js('__pdf.ctx.undo()');
      const n1 = await js('__pdf.doc.pages[0].objs.length');
      await js('__pdf.ctx.redo()');
      const n2 = await js('__pdf.doc.pages[0].objs.length');
      check(n1 === n0 - 1 && n2 === n0, `desfazer/refazer: ${n0} -> ${n1} -> ${n2}`);
      check(await js('__pdf.ctx.history().undo.length >= 5'), 'histórico com vários passos');

      // ---------- painel de comentários ----------
      await js('__pdf.ctx.showPanel("comments")');
      check(await until('document.querySelectorAll(".pc-card").length >= 3'), 'painel de comentários lista as anotações');
      await shot('pdf-3-editado');

      // ---------- fórmula LaTeX (carimba como imagem; duplo clique reabre) ----------
      await js('__pdf.ctx.insertFormula(0); true');
      check(await until('!!document.querySelector("#fxSrc")'), 'diálogo de fórmula abriu');
      await js(`(() => { const t = document.querySelector('#fxSrc'); t.value = 'e^{i\\\\pi}+1=0'; t.dispatchEvent(new Event('input')); })()`);
      check(await until('!!document.querySelector("#fxOut .katex")', 8000), 'prévia ao vivo da fórmula');
      await js(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Inserir').click()`);
      check(await until('__pdf.doc.pages[0].objs.some((o) => o.formula)', 8000), 'fórmula inserida como imagem na página');
      const fo = await js('(() => { const o = __pdf.doc.pages[0].objs.find((x) => x.formula); return { t: o.type, l: o.formula.latex, png: /^data:image[/]png/.test(o.data), w: o.w, id: o.id }; })()');
      check(fo.t === 'image' && fo.l === 'e^{i\\pi}+1=0' && fo.png && fo.w > 10, `objeto de fórmula: ${JSON.stringify(fo)}`);
      await js(`(() => { const el = document.querySelector('.ob[data-id="${fo.id}"]'); el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); })()`);
      check(await until('!!document.querySelector("#fxSrc") && document.querySelector("#fxSrc").value.includes("pi")'), 'duplo clique reabre o editor com o LaTeX');
      await js(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Cancelar').click()`);
      await js(`__pdf.ctx.removeObj(0, ${JSON.stringify(fo.id)}); true`);
      await wait(200);

      // ---------- editar texto existente ----------
      await js('__pdf.ctx.goTo(0); true'); check(await ready0(), 'página 1 pronta para editar');
      await js('__pdf.ctx.openTool("edit")');
      await wait(200);
      check(await js('!!document.querySelector("#toolPanel .tp-btn")'), 'painel Editar PDF aberto');
      await js('document.querySelector("#toolPanel [data-key=edittext]").click()');
      check(await js('__pdf.ctx.pointerTool()?.id === "edittext"'), 'ferramenta Editar texto ativa');
      const it = await js('__pdf.ctx.pageText(0).then((a) => a.find((i) => /Linha 2/.test(i.str)))');
      const pc = await js(`__pdf.ctx.toClient(0, ${it.x + 20}, ${it.y + it.h / 2})`);
      let hovered = false;
      for (let k = 0; k < 4 && !hovered; k++) { mouse('mouseMove', pc.x + (k % 2), pc.y); hovered = await until('!!document.querySelector(".hoverbox")', 4000); }
      check(hovered, 'caixa de destaque ao passar o mouse sobre o texto' + (hovered ? '' : ' ' + await js(`JSON.stringify({ pc: ${JSON.stringify(pc)}, it: ${JSON.stringify(it)}, mounted: __pdf.ctx.mountedPages(), top: (() => { const e = document.elementFromPoint(${pc.x}, ${pc.y}); return e && (e.className || e.tagName); })(), ptool: __pdf.ctx.pointerTool()?.id, pg: (() => { const r = document.querySelector('.pg').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })(), sel: !!document.querySelector('.pg[data-i="0"] .selui'), ed: __pdf.ctx.isEditing() })`)));
      check(await js('document.querySelectorAll(".hoverbox").length') === 1, 'uma única caixa de destaque');
      await click(pc.x, pc.y); await until('__pdf.ctx.isEditing()', 15000); // amostrar cores renderiza a página: lento sob carga
      check(await js('__pdf.ctx.isEditing()'), 'clique no texto existente abriu a edição' + (await js('__pdf.ctx.isEditing()') ? '' : ' ' + await js(`JSON.stringify({ ptool: __pdf.ctx.pointerTool()?.id, toast: document.getElementById('toasts').innerText, texts: __pdf.doc.pages[0].objs.filter((o) => o.type === 'text').map((o) => [!!o.cover, o.text.slice(0, 20)]), active: document.activeElement && document.activeElement.className, sel: __pdf.ctx.S.sel })`)));
      const ex = await js('(() => { const o = __pdf.doc.pages[0].objs.filter((x) => x.type === "text").pop(); return { cover: o.cover, text: o.text, size: o.size, color: o.color }; })()');
      check(ex.cover && ex.cover.w > 100 && /Linha 2 da pagina 1/.test(ex.text) && Math.abs(ex.size - 12) < 1, `texto existente virou objeto com cobertura: ${JSON.stringify(ex).slice(0, 160)}`);
      win.webContents.insertText(' (editado)');
      await js('__pdf.ctx.endEdit()');
      await js('__pdf.ctx.closeTool()');
      await wait(300);
      check(await js('__pdf.doc.pages[0].objs.some((o) => o.type === "text" && o.cover && /editado/.test(o.text))'), 'texto editado mantido no modelo');
      await shot('pdf-4-edicao-texto');

      // ---------- excluir ----------
      const nn = await js('__pdf.doc.pages[0].objs.length');
      await js(`__pdf.ctx.select(0, ['${tobj.id}']); __pdf.ctx.deleteSelection()`);
      check(await js('__pdf.doc.pages[0].objs.length') === nn - 1, 'excluir objeto selecionado');
      await js('__pdf.ctx.undo()');

      // ---------- formulário ----------
      await js('__pdf.ctx.setPointerTool(null); true');
      check(await until('!!document.querySelector(".pg .annotationLayer input, .pg .annotationLayer textarea")', 8000), 'campo de formulário (AnnotationLayer)');
      await js(`(() => { const i = document.querySelector('.pg .annotationLayer input, .pg .annotationLayer textarea'); i.value = 'Maria'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      check(await until('__pdf.doc.fields.nome === "Maria"', 4000), `valor do formulário vai para doc.fields: ${await js('(async () => { const p = __pdf.ctx.pdfDoc("main"); const fo = await p.getFieldObjects(); const sm = p.annotationStorage.serializable.map; return JSON.stringify({ fo: Object.fromEntries(Object.entries(fo || {}).map(([k, v]) => [k, v.map((x) => x.id)])), st: sm ? [...sm.entries()] : null, f: __pdf.doc.fields }); })()')}`);

      // ---------- redação (rasterização) ----------
      await js(`__pdf.ctx.addObj(1, { type: 'redact', x: 60, y: 60, w: 300, h: 40, color: '#000000' }, { commit: false, select: false }); true`);
      const rast = await js('__pdf.ctx.rasterizeForRedaction().then((p) => ({ r1: (p[1].raster || "").slice(0, 22), r0: p[0].raster, objs1: p[1].objs.length }))');
      check(rast.r1 === 'data:image/png;base64,' && !rast.r0 && rast.objs1 === 0, `rasterização das páginas com redação: ${JSON.stringify(rast)}`);
      await js(`__pdf.ctx.removeObj(1, __pdf.doc.pages[1].objs.find((o) => o.type === 'redact').id, { commit: false })`);

      // ---------- salvar com o motor ----------
      const before = await js('__pdf.doc.pages[0].objs.filter((o) => ["highlight", "ink", "note"].includes(o.type)).length');
      let saved = null;
      try { saved = await js('__pdf.ctx.save().then((r) => r && r.path)'); } catch (e) { saved = `erro: ${e.message}`; }
      if (!out || (typeof saved === 'string' && /Nenhum manipulador|No handler|canal/i.test(saved))) console.log('PULADO: motor de PDF indisponível', saved);
      else {
        check(saved && !String(saved).startsWith('erro') && fs.existsSync(out) && fs.statSync(out).size > 1000, `PDF salvo pelo motor: ${saved} (${fs.existsSync(out) ? fs.statSync(out).size : 0} bytes)`);
        if (fs.existsSync(out)) {
          const re = await PDFDocument.load(fs.readFileSync(out));
          check(re.getPageCount() === 5, `PDF salvo tem ${re.getPageCount()} páginas`);
          const annots = re.getPage(0).node.Annots()?.size() || 0;
          check(annots >= 3, `anotações gravadas na página 1: ${annots}`);
          check(await until('__pdf.ctx.S.loaded && !__pdf.ctx.S.dirty && __pdf.doc.pages.length === 5', 15000), 'documento recarregado limpo após salvar');
          check(await until(`__pdf.doc.pages[0].objs.filter((o) => ["highlight", "ink", "note"].includes(o.type) && o.ref).length >= ${before}`, 15000), 'anotações do arquivo salvo reimportadas como objetos editáveis');
          await wait(800);
          check(await js('__pdf.ctx.history().undo.length === 0'), 'histórico limpo após salvar');
          await shot('pdf-5-reaberto');
          await js('__pdf.ctx.openTool("comment"); __pdf.ctx.setAnnotTool("highlight"); true');
          await wait(300);
          const rid = await js('__pdf.doc.pages[0].objs.find((o) => o.type === "rect").id');
          await js(`__pdf.ctx.setAnnotTool(null); __pdf.ctx.select(0, ['${rid}'])`);
          await wait(300);
          await shot('pdf-8-comentar-selecao');
          await js('__pdf.ctx.closeTool()');
        }
      }

      // ---------- shell: menu lateral, ferramentas e paleta Ctrl+K ----------
      if (process.env.SMOKE_PALETTE) { await js(`localStorage.setItem('app-palette', ${JSON.stringify(process.env.SMOKE_PALETTE)}); location.reload(); true`); await wait(1500); await until('!!window.__pdf && !!window.__pdf.ctx'); await js(`__pdf.ctx.openPath(${JSON.stringify(pdfPath)}); true`); await until('__pdf.ctx.S.loaded'); await wait(800); }
      check(await js('document.querySelectorAll("#tabs .rail-main [data-tab]").length >= 11'), 'menu lateral lista as ferramentas do PDF');
      check(await js('document.getElementById("left").hidden'), 'painel de ferramenta fechado até escolher uma');
      await js('document.querySelector("#tabs [data-tab=organize]").click(); true');
      check(await until('!document.getElementById("left").hidden && document.querySelector("#tabs [data-tab=organize]").classList.contains("active")'), 'clicar na seção abre a ferramenta e a destaca');
      await shot('pdf-tool-organize');
      await js('document.querySelector("#tabs [data-tab=organize]").click(); true');
      check(await until('document.getElementById("left").hidden'), 'clicar de novo na seção fecha o painel');
      await js('document.querySelector("#tabs [data-tab=edit]").click(); true');
      await wait(300);
      await shot('pdf-tool-edit');
      await js('__pdf.ctx.closeTool(); true');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'K', modifiers: ['control'] });
      check(await until('!!document.querySelector(".cmdk") && !document.querySelector(".cmdk").hidden'), 'Ctrl+K abre a paleta de comandos');
      await js('(() => { const i = document.querySelector(".cmdk input"); i.value = "marca"; i.dispatchEvent(new Event("input")); return true; })()');
      check(await js('[...document.querySelectorAll(".cmdk-it .nm")].some((n) => /Marca d/.test(n.textContent))'), 'paleta encontra a ferramenta pelo nome');
      await wait(300); await shot('pdf-paleta');
      await js('(() => { const i = document.querySelector(".cmdk input"); i.value = ""; i.dispatchEvent(new Event("input")); return true; })()');
      check(await js('(() => { const t = [...document.querySelectorAll(".cmdk-it .nm")].map((n) => n.textContent); return ["Selecionar", "Ajustar à largura", "Salvar", "Apresentar", "Imprimir", "Rolagem contínua", "Organizar páginas"].every((k) => t.some((x) => x.includes(k))); })()'), 'paleta lista comandos da barra, do cabeçalho e do menu Arquivo');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      check(await until('document.querySelector(".cmdk").hidden'), 'Esc fecha a paleta');

      // ---------- layout reduzido ----------
      win.setSize(1000, 700);
      await wait(600);
      const ov = await js('(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, q: document.getElementById("quickbar").scrollWidth, qc: document.getElementById("quickbar").clientWidth }))()');
      check(ov.sw <= ov.cw + 1, `sem rolagem horizontal da janela em 1000x700: ${JSON.stringify(ov)}`);
      await shot('pdf-6-1000x700');
      win.setSize(1400, 920);

      // ---------- logo do modo no topo do menu lateral volta ao início (pergunta antes se houver alterações) ----------
    await js("document.querySelector('#tabs [data-lib-toggle]').click(); true"); check(await until("!!document.querySelector('#libpanel:not([hidden]) .lbp-card, #libpanel:not([hidden]) .lbp-empty')", 6000), 'painel da Biblioteca abre neste modo');
    await js("document.querySelector('#tabs [data-lib-toggle]').click(); true");

      check(await js('!!document.querySelector("#tabs .rail-top .rail-home .app-icon")'), 'logo do modo é um botão no topo do menu lateral');
      await js(`__pdf.ctx.addObj(0, { type: 'rect', x: 300, y: 500, w: 50, h: 30, stroke: '#A4133C', width: 2 }); true`);
      check(await js('__pdf.ctx.S.dirty'), 'documento marcado como alterado');
      await js('document.querySelector("#tabs .rail-home").click(); true');
      check(await until('!!document.querySelector(".dlg-foot")', 4000) && /salvar as altera/i.test(await js('document.body.innerText')), 'logo com alterações pergunta se deseja salvar');
      await js(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Cancelar').click(); true`);
      await wait(400);
      check(/pdf\.html/.test(win.webContents.getURL()), 'Cancelar mantém o PDF aberto');
      await js('__pdf.ctx.undo(); true');
      await js('__pdf.ctx.S.dirty = false; true');
      check(await js('document.querySelectorAll("#tabs [data-rail-home]").length === 1 && document.querySelectorAll("#tabs [data-act=home]").length === 0 && document.querySelector("#tabs [data-rail-home] .rl").textContent === "Início"'), "um único item Início no menu lateral");
      await js('document.querySelector("#tabs [data-rail-home]").click(); true');
      let toStart = false; for (let k = 0; k < 40 && !toStart; k++) { await wait(250); toStart = /start\.html/.test(win.webContents.getURL()); }
      check(toStart, 'logo sem alterações volta à tela inicial');

      const ignorable = consoleErr.filter((m) => !/Autofill|DevTools|Electron Security Warning/i.test(m));
      check(!ignorable.length, `sem erros no console${ignorable.length ? `: ${ignorable.slice(0, 5).join(' || ')}` : ''}`);
    } catch (e) {
      errors.push(`exceção: ${e.stack || e.message}`);
    }
    if (errors.length) { console.error(`FALHOU:\n- ${errors.join('\n- ')}`); app.exit(1); } else { console.log('PASSOU: modo PDF'); app.exit(0); }
  });
};
