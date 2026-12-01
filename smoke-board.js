// Teste do modo Quadro branco: desenhar (caneta, marcador, marca-texto), nota, caixa de texto, formas e conector,
// colar imagem e texto (área de transferência real), selecionar/mover/redimensionar, borracha, desfazer/refazer,
// quadros novos, salvar e reabrir .quadro, exportar PNG e PDF, inserir PDF e apresentar com desenho por cima.
const { app, clipboard, nativeImage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) { errors.push(m); console.log('FALHOU -', m); } else console.log('OK -', m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 200000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code, ms = 15000) => { for (let t = 0; t < ms; t += 120) { try { if (await js(code)) return true; } catch { /* carregando */ } await wait(120); } return false; };
  const shotDir = process.env.SHOTS || path.join(os.tmpdir(), 'board-shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => { const f = path.join(shotDir, `${name}.png`); fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log('captura:', f); };
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) consoleErr.push(msg); });
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  const click = async (x, y, extra = {}) => { mouse('mouseMove', x, y); await wait(30); mouse('mouseDown', x, y, extra); await wait(20); mouse('mouseUp', x, y, extra); await wait(100); };
  const dragPath = async (pts, extra = {}) => {
    mouse('mouseMove', pts[0][0], pts[0][1]); await wait(30);
    mouse('mouseDown', pts[0][0], pts[0][1], extra); await wait(20);
    for (let k = 1; k < pts.length; k++) { mouse('mouseMove', pts[k][0], pts[k][1], { modifiers: ['leftButtonDown', ...(extra.modifiers || [])] }); await wait(12); }
    const l = pts[pts.length - 1];
    mouse('mouseUp', l[0], l[1], extra); await wait(120);
  };
  const drag = (x0, y0, x1, y1, steps = 10, extra = {}) => dragPath(Array.from({ length: steps + 1 }, (_, k) => [x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps]), extra);
  const key = async (keyCode, modifiers = []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); await wait(15); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await wait(60); };
  const B = (expr) => { const i = expr.lastIndexOf(';'); const body = i < 0 ? `return (${expr});` : `${expr.slice(0, i + 1)} return (${expr.slice(i + 1)});`; return js(`(() => { const B = window.__board.B; ${body} })()`); };
  // posição de um ponto do mundo na janela
  const at = async (wx, wy) => JSON.parse(await js(`(() => { const B = window.__board.B, r = document.getElementById('cv').getBoundingClientRect(), s = B.toScreen(${wx}, ${wy}); return JSON.stringify([r.left + s[0], r.top + s[1]]); })()`));
  const items = () => B('B.items().map(i => ({ id: i.id, t: i.t, kind: i.kind, shape: i.shape, x: i.x, y: i.y, w: i.w, h: i.h, r: i.r, text: i.text, n: i.pts ? i.pts.length : 0, lock: !!i.lock }))').then((s) => s);
  const count = (t) => B(`B.items().filter(i => ${t ? `i.t === '${t}'` : 'true'}).length`);
  const pngDataUrl = (col) => js(`(() => { const c = document.createElement('canvas'); c.width = 260; c.height = 160; const g = c.getContext('2d'); g.fillStyle = '${col}'; g.fillRect(0, 0, 260, 160); g.fillStyle = '#fff'; g.fillRect(20, 20, 100, 60); g.fillStyle = '#222'; g.font = '28px sans-serif'; g.fillText('IMG', 140, 100); return c.toDataURL('image/png'); })()`);

  win.webContents.once('did-finish-load', async () => {
    try {
      const out = process.env.SMOKE_SAVE_BOARD;
      const outDir = process.env.SMOKE_BOARD_OUT;
      try { fs.unlinkSync(out); } catch { /* não existia */ }
      try { fs.rmSync(outDir, { recursive: true, force: true }); } catch { /* sem pasta */ }

      check(await until('!!window.__board && !!window.__board.B'), 'interface do quadro carregou');
      win.setSize(1500, 950);
      await wait(500);
      win.focus(); win.webContents.focus();
      check(await js(`document.body.classList.contains('boardmode') && !!document.querySelector('[data-tool="pen"]')`), 'barra de ferramentas presente');
      check(await js(`getComputedStyle(document.body).getPropertyValue('--accent').trim().length > 0`), 'cor do modo definida');
      await shot('board-1-vazio');

      // ---------- caneta ----------
      const [c0x, c0y] = await at(-300, -200);
      await click(...(await js(`(() => { const r = document.querySelector('[data-tool="pen"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`)));
      check((await B('B.tool')) === 'pen', 'clicar na caneta seleciona a ferramenta');
      const wave = Array.from({ length: 40 }, (_, k) => [c0x + k * 8, c0y + 40 * Math.sin(k / 4)]);
      await dragPath(wave);
      let it = await items();
      check(it.length === 1 && it[0].t === 'stroke' && it[0].kind === 'pen' && it[0].n >= 5, `traço de caneta criado (${it[0]?.n} pontos)`);
      await B(`B.setTool('marker')`);
      await B(`B.pen.marker.color = '#1e88e5'; true`);
      const [m0x, m0y] = await at(-300, -100);
      await drag(m0x, m0y, m0x + 280, m0y + 30, 14);
      await B(`B.setTool('hl')`);
      const [h0x, h0y] = await at(-300, -20);
      await drag(h0x, h0y, h0x + 260, h0y, 12);
      it = await items();
      check(it.some((i) => i.kind === 'marker') && it.some((i) => i.kind === 'hl'), 'marcador e marca-texto criados');
      await shot('board-2-tracos');

      // ---------- nota adesiva ----------
      await B(`B.noteColor = '#ffc9d6'; B.setTool('note')`);
      const [n0x, n0y] = await at(150, -180);
      await click(n0x, n0y);
      check(await until(`!!document.querySelector('#textLayer textarea')`), 'nota entra em edição');
      win.webContents.insertText('Ideia importante\ncom duas linhas');
      await wait(100);
      await click(...(await at(-500, 250))); // clicar fora termina a edição
      it = await items();
      const note = it.find((i) => i.t === 'note');
      check(note && /Ideia importante/.test(note.text), 'nota guardou o texto digitado');
      check((await B('B.tool')) === 'select', 'volta para a seleção depois da nota');

      // ---------- caixa de texto ----------
      await B(`B.setTool('text')`);
      const [t0x, t0y] = await at(-300, 120);
      await drag(t0x, t0y, t0x + 300, t0y + 60, 6);
      check(await until(`!!document.querySelector('#textLayer textarea')`), 'caixa de texto entra em edição');
      win.webContents.insertText('Título do quadro');
      await wait(80);
      await key('Escape');
      it = await items();
      check(it.some((i) => i.t === 'text' && i.text === 'Título do quadro'), 'caixa de texto criada');

      // ---------- formas e conector ----------
      await B(`B.shape.kind = 'rect'; B.shape.fill = '#bfe3ff'; B.setTool('shape')`);
      const [r0x, r0y] = await at(-300, 220);
      await drag(r0x, r0y, r0x + 180, r0y + 110, 8);
      await B(`B.shape.kind = 'ellipse'; B.shape.fill = '#c8f0c0'; B.setTool('shape')`);
      const [e0x, e0y] = await at(30, 220);
      await drag(e0x, e0y, e0x + 170, e0y + 110, 8);
      await B(`B.shape.kind = 'arrow'; B.setTool('shape')`);
      const [a0x, a0y] = await at(250, 190);
      await drag(a0x, a0y, a0x + 150, a0y + 90, 8);
      it = await items();
      check(it.filter((i) => i.t === 'shape').length === 3 && it.some((i) => i.shape === 'ellipse') && it.some((i) => i.shape === 'arrow'), 'retângulo, elipse e seta criados');
      // conector do retângulo à elipse
      await B(`B.setTool('connector')`);
      const rect = it.find((i) => i.shape === 'rect'), ell = it.find((i) => i.shape === 'ellipse');
      const [k0x, k0y] = await at(rect.x + rect.w / 2, rect.y + rect.h / 2);
      const [k1x, k1y] = await at(ell.x + ell.w / 2, ell.y + ell.h / 2);
      await drag(k0x, k0y, k1x, k1y, 8);
      check((await count('conn')) === 1, 'conector criado entre duas formas');
      const connBefore = await B(`JSON.stringify(window.__board.M.connPath(B.frame(), B.items().find(i => i.t === 'conn')).b)`);
      // mover a elipse: o conector acompanha
      await B(`B.setTool('select')`);
      await shot('board-3-formas');

      // ---------- colar imagem e texto ----------
      const png = await pngDataUrl('#e07a5f');
      await js(`(async () => { const u8 = Uint8Array.from(atob(${JSON.stringify(png.split(',')[1])}), (c) => c.charCodeAt(0)); await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([u8], { type: 'image/png' }) })]); return true; })()`);
      win.focus(); win.webContents.focus();
      await B(`B.clearSel(); document.activeElement && document.activeElement.blur && document.activeElement.blur(); true`);
      win.webContents.paste();
      check(await until(`window.__board.B.items().some(i => i.t === 'image')`), 'imagem colada da área de transferência');
      clipboard.writeText('Texto colado pelo teste');
      win.webContents.paste();
      await wait(300);
      it = await items();
      check(it.some((i) => i.t === 'note' && i.text === 'Texto colado pelo teste'), 'texto colado vira nota');
      check((await B('Object.keys(B.doc.assets).length')) === 1, 'imagem guardada como arquivo do quadro');
      // arrastar e soltar imagem (evento de soltar sintético)
      await js(`(async () => { const B = window.__board.B; const dt = new DataTransfer(); const u8 = Uint8Array.from(atob(${JSON.stringify((await pngDataUrl('#3d405b')).split(',')[1])}), (c) => c.charCodeAt(0)); const b = new Blob([u8], { type: 'image/png' }); dt.items.add(new File([b], 'solta.png', { type: 'image/png' })); const st = document.getElementById('stage'); const r = st.getBoundingClientRect(); st.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.left + 300, clientY: r.top + 200 })); })()`);
      check(await until(`window.__board.B.items().filter(i => i.t === 'image').length === 2`), 'imagem solta (arrastar e soltar) inserida');
      await shot('board-4-colado');

      // ---------- selecionar, mover, redimensionar ----------
      await B(`B.clearSel(); B.setTool('select'); B.fit(); true`);
      await wait(150);
      it = await items();
      const ellipse = it.find((i) => i.shape === 'ellipse');
      const [s0x, s0y] = await at(ellipse.x + ellipse.w / 2 + 40, ellipse.y + ellipse.h / 2 + 10);
      await click(s0x, s0y);
      check((await B('B.sel.size')) === 1, 'clique seleciona um item');
      await drag(s0x, s0y, s0x + 60, s0y + 40, 8);
      const moved = (await items()).find((i) => i.id === ellipse.id);
      check(Math.abs(moved.x - ellipse.x) > 5 && Math.abs(moved.y - ellipse.y) > 3, 'arrastar move o item');
      const connAfter = await B(`JSON.stringify(window.__board.M.connPath(B.frame(), B.items().find(i => i.t === 'conn')).b)`);
      check(connBefore !== connAfter, 'o conector acompanha o item movido');
      // redimensionar pela alça inferior direita
      const [hx, hy] = await at(moved.x + moved.w, moved.y + moved.h);
      await drag(hx, hy, hx + 50, hy + 30, 6);
      const resized = (await items()).find((i) => i.id === ellipse.id);
      check(resized.w > moved.w + 20 && resized.h > moved.h + 10, 'alça redimensiona o item');
      // girar pela alça de rotação
      const [rhx, rhy] = await at(resized.x + resized.w / 2, resized.y - 30 / (await B('B.view().z')));
      const [cxs, cys] = await at(resized.x + resized.w / 2, resized.y + resized.h / 2);
      await dragPath([[rhx, rhy], [rhx + 40, rhy + 20], [cxs + 100, cys], [cxs + 120, cys + 30]]);
      const rotated = (await items()).find((i) => i.id === ellipse.id);
      check(Math.abs(rotated.r) > 0.2, `alça de rotação gira o item (${rotated.r.toFixed(2)} rad)`);
      await shot('board-5-selecao');
      // laço e seleção por retângulo
      await B(`B.setTool('select'); B.clearSel(); true`);
      const [q0x, q0y] = await at(-420, -260), [q1x, q1y] = await at(-120, 20);
      await drag(q0x, q0y, q1x, q1y, 8);
      check((await B('B.sel.size')) >= 2, `retângulo de seleção pegou os traços (${await B('B.sel.size')})`);
      await B(`B.setTool('lasso')`);
      await dragPath([[q0x, q0y], [q1x, q0y], [q1x, q1y], [q0x, q1y], [q0x, q0y + 4]]);
      check((await B('B.sel.size')) >= 2, 'laço seleciona itens');
      await B(`B.setTool('select')`);

      // ---------- desfazer, refazer, agrupar, travar, ordem ----------
      const before = (await items()).length;
      await B(`B.selectAll(); B.group(); true`);
      check(await B(`new Set(B.items().map(i => i.g).filter(Boolean)).size === 1`), 'agrupar junta os itens em um grupo');
      await B(`B.undo(); true`);
      check(await B(`B.items().every(i => !i.g)`), 'desfazer desagrupa');
      await B(`B.redo(); true`);
      check(await B(`B.items().some(i => i.g)`), 'refazer reagrupa');
      await B(`B.ungroup(); B.clearSel(); true`);
      await B(`B.select([B.items()[0].id]); B.order('front'); true`);
      check(await B(`B.items()[B.items().length - 1].t === 'stroke'`), 'trazer para frente muda a ordem');
      await B(`B.setLock(true); true`);
      check(await B(`B.items().some(i => i.lock) && B.sel.size === 0`), 'travar tira o item da seleção');
      await B(`B.unlockAll(); B.clearSel(); true`);
      // excluir + desfazer (pelo teclado)
      await B(`B.select([B.items()[B.items().length - 1].id]); true`);
      const n1 = (await items()).length;
      await key('Delete');
      check((await items()).length === n1 - 1, 'tecla Delete exclui');
      await key('Z', ['control']);
      check((await items()).length === n1, 'Ctrl+Z desfaz a exclusão');
      await key('Y', ['control']);
      check((await items()).length === n1 - 1, 'Ctrl+Y refaz');
      await key('Z', ['control']);
      // duplicar e copiar/colar entre quadros
      await B(`B.select([B.items()[0].id]); true`);
      await B(`B.dupSel(); true`);
      check((await items()).length === n1 + 1, 'duplicar cria cópia');
      await B(`B.copySel(); B.addFrame(); true`);
      check((await B('B.doc.frames.length')) === 2, 'novo quadro criado');
      await B(`B.pasteClip(); true`);
      check((await count()) === 1, 'colar no outro quadro funciona');

      // ---------- borracha ----------
      await B(`B.gotoFrame(1); B.items().length = 0; B.commit('limpar'); B.setTool('pen'); true`);
      const [p0x, p0y] = await at(-200, 0);
      await drag(p0x, p0y, p0x + 300, p0y, 20);
      await drag(p0x, p0y + 60, p0x + 300, p0y + 60, 20);
      check((await count('stroke')) === 2, 'dois traços para a borracha');
      await B(`B.eraser.mode = 'stroke'; B.setTool('eraser')`);
      await drag(p0x + 150, p0y - 20, p0x + 150, p0y + 10, 4);
      check((await count('stroke')) === 1, 'borracha por traço apaga o traço inteiro');
      await B(`B.eraser.mode = 'area'; B.eraser.r = 16; true`);
      await drag(p0x + 150, p0y + 40, p0x + 150, p0y + 80, 6);
      check((await count('stroke')) === 2, 'borracha por área divide o traço em dois');
      await B(`B.setTool('select')`);

      // ---------- fundos ----------
      for (const bg of ['dots', 'grid', 'lines', 'dark', 'white']) {
        await B(`B.setBg('${bg}'); true`);
        await wait(120);
        if (bg === 'dark' || bg === 'grid') await shot(`board-6-fundo-${bg}`);
      }
      check((await B('B.frame().bg')) === 'white', 'fundos alternam sem erro');

      // ---------- quadros ----------
      await B(`B.gotoFrame(0); true`);
      await B(`B.dupFrame(); true`);
      check((await B('B.doc.frames.length')) === 3 && (await B('B.fi')) === 1, 'duplicar quadro');
      const ids = JSON.parse(await B('JSON.stringify(B.doc.frames.map(f => f.id))'));
      await B(`B.moveFrame(1, 2); true`);
      const ids2 = JSON.parse(await B('JSON.stringify(B.doc.frames.map(f => f.id))'));
      check(ids2[2] === ids[1] && ids2[1] === ids[2], 'reordenar quadros');
      await B(`B.deleteFrame(2); true`);
      check((await B('B.doc.frames.length')) === 2, 'excluir quadro');
      check(await js(`document.querySelectorAll('#frameList .fr').length === 2`), 'painel mostra uma miniatura por quadro');
      await B(`B.gotoFrame(0); B.fit(); true`);
      await wait(400);
      await shot('board-7-painel');

      // ---------- PDF como fundo ----------
      const { PDFDocument, StandardFonts } = require('pdf-lib');
      const src = await PDFDocument.create();
      const font = await src.embedFont(StandardFonts.Helvetica);
      for (let i = 1; i <= 2; i++) { const p = src.addPage([595, 842]); p.drawText(`Pagina ${i} do PDF`, { x: 72, y: 760, size: 28, font }); }
      const pdfBytes = Array.from(await src.save());
      const framesBefore = await B('B.doc.frames.length');
      const nPages = await js(`window.__board.B.importPdfBytes(new Uint8Array(${JSON.stringify(pdfBytes)}), 'teste')`);
      check(nPages === 2 && (await B('B.doc.frames.length')) === framesBefore + 2, 'páginas do PDF inseridas como quadros');
      check(await B(`B.items().length === 1 && B.items()[0].t === 'image' && B.items()[0].lock === true`), 'página do PDF é imagem travada');
      await wait(300);
      await shot('board-8-pdf');
      await B(`B.deleteFrame(B.fi); B.deleteFrame(B.fi); B.gotoFrame(0); true`);

      // ---------- fórmula LaTeX ----------
      const LX = 'E = mc^2 + \\frac{a}{b}';
      const setSrc = (v) => js(`(() => { const t = document.querySelector('#fxSrc'); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new Event('input')); })()`);
      await js(`window.__board.act.insertFormula(); true`);
      check(await until(`!!document.querySelector('#fxSrc')`), 'diálogo de fórmula abriu');
      await setSrc('\\frac{');
      await wait(200);
      check(await js(`!!document.querySelector('#fxErr').textContent`), 'erro de LaTeX exibido sem quebrar');
      await setSrc(LX);
      await wait(250);
      check(await js(`!!document.querySelector('#fxOut .katex')`), 'prévia ao vivo da fórmula');
      await js(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Inserir').click()`);
      check(await until(`window.__board.B.items().some(i => i.latex)`, 8000), 'fórmula inserida no quadro');
      let fx = await js(`(() => { const i = window.__board.B.items().find((x) => x.latex); return { t: i.t, l: i.latex.latex, ok: /^data:image[/]png/.test(window.__board.B.doc.assets[i.asset]), w: i.w, id: i.id }; })()`);
      check(fx.t === 'image' && fx.l === LX && fx.ok && fx.w > 10, `item de fórmula: ${JSON.stringify(fx)}`);
      await js(`(() => { const B = window.__board.B; B.select([${JSON.stringify(fx.id)}]); const it = B.items().find((x) => x.id === ${JSON.stringify(fx.id)}); const r = document.getElementById('cv').getBoundingClientRect(), s = B.toScreen(it.x + it.w / 2, it.y + it.h / 2); document.getElementById('cv').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: r.left + s[0], clientY: r.top + s[1] })); })()`);
      check(await until(`!!document.querySelector('#fxSrc') && document.querySelector('#fxSrc').value.includes('mc^2')`), 'duplo clique reabre o editor com o LaTeX');
      await js(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Cancelar').click()`);
      await wait(200);

      // ---------- salvar e reabrir ----------
      const snapshotCount = (await items()).length;
      const sv = await js(`window.__board.B.save(false)`);
      check(sv && sv.path === out && fs.existsSync(out), 'salvou o arquivo .quadro');
      const buf = fs.readFileSync(out);
      check(buf[0] === 0x50 && buf[1] === 0x4b, '.quadro é um zip');
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(buf);
      const names = Object.keys(zip.files);
      check(names.includes('quadro.json') && names.some((n) => /^assets\//.test(n)), 'zip tem quadro.json e imagens');
      check((await B('B.dirty')) === false, 'documento limpo depois de salvar');
      await B(`B.items().length = 0; B.commit('x'); true`);
      await js(`window.__board.B.dirty = false; window.api.setDirty(false); true`);
      await js(`window.__board.B.openPath(${JSON.stringify(out)})`);
      check(await until(`window.__board.B.items().length === ${snapshotCount}`), 'reabriu o quadro com os mesmos itens');
      check((await B('Object.keys(B.doc.assets).length')) >= 1 && (await count('image')) >= 1, 'imagens voltaram do arquivo');
      check(await B(`B.items().some((i) => i.latex && i.latex.latex === ${JSON.stringify(LX)})`), 'fórmula voltou do arquivo com o LaTeX');
      const rec = await js(`window.api.call('board:recent', {})`);
      check(rec.ok && rec.value.some((r) => r.path === out), 'quadro entrou nos recentes');
      await wait(400);
      await shot('board-9-reaberto');

      // ---------- exportar ----------
      const pngOut = await js(`window.__board.B.exportPng()`);
      check(pngOut && fs.existsSync(pngOut.path) && fs.readFileSync(pngOut.path).slice(0, 4).toString('hex') === '89504e47', 'exportou PNG');
      const pdf = await js(`window.__board.B.exportPdf()`);
      check(pdf && fs.existsSync(pdf.path), 'exportou PDF');
      const reread = await PDFDocument.load(fs.readFileSync(pdf.path));
      check(reread.getPageCount() === (await B('B.doc.frames.length')), `PDF tem uma página por quadro (${reread.getPageCount()})`);

      // ---------- apresentar com desenho por cima ----------
      await B(`B.gotoFrame(0); true`);
      if ((await B('B.doc.frames.length')) < 2) await B(`B.addFrame(); B.gotoFrame(0); true`);
      await js(`window.__board.presenter.start({ fullscreen: false })`);
      check(await until(`window.__board.presenter.active && !document.getElementById('present').hidden`), 'apresentação aberta');
      await wait(300);
      await js(`window.__board.presenter.setMode('pen'); true`);
      const pr = JSON.parse(await js(`JSON.stringify(document.getElementById('pcv').getBoundingClientRect())`));
      await dragPath(Array.from({ length: 20 }, (_, k) => [pr.left + 300 + k * 15, pr.top + 300 + 30 * Math.sin(k / 3)]));
      check((await js(`window.__board.presenter.inkCount()`)) === 1, 'desenho por cima durante a apresentação (temporário)');
      await shot('board-10-apresentando');
      await js(`window.__board.presenter.setMode('laser'); true`);
      await dragPath([[pr.left + 400, pr.top + 500], [pr.left + 480, pr.top + 520], [pr.left + 560, pr.top + 500]]);
      check((await js(`window.__board.presenter.state.trails.length`)) > 0, 'laser deixa rastro temporário');
      await js(`window.__board.presenter.setMode('pointer'); true`);
      const fi0 = await js(`window.__board.presenter.state.fi`);
      await click(pr.left + 700, pr.top + 400);
      check((await js(`window.__board.presenter.state.fi`)) === fi0 + 1, 'clique avança para o próximo quadro');
      await key('Left');
      check((await js(`window.__board.presenter.state.fi`)) === fi0, 'seta esquerda volta');
      check((await js(`window.__board.presenter.inkCount()`)) === 0, 'traços temporários somem ao trocar de quadro');
      // manter no quadro
      const nBefore = await count('stroke');
      await js(`window.__board.presenter.setKeep(true); window.__board.presenter.setMode('hl'); true`);
      await drag(pr.left + 300, pr.top + 600, pr.left + 600, pr.top + 600, 10);
      check((await count('stroke')) === nBefore + 1, '"Manter no quadro" grava o traço no quadro');
      await key('Escape');
      check(await until(`!window.__board.presenter.active && document.getElementById('present').hidden`), 'Esc sai da apresentação');
      await B(`B.undo(); true`);
      check((await count('stroke')) === nBefore, 'traço mantido pode ser desfeito');

      // ---------- zoom e navegação ----------
      const z0 = await B('B.view().z');
      await B(`B.zoomAt(500, 300, B.view().z * 2); true`);
      check((await B('B.view().z')) > z0 * 1.9, 'zoom amplia');
      // ---------- shell: menu lateral, cabeçalho e paleta Ctrl+K ----------
      if (process.env.SMOKE_PALETTE) { await js(`localStorage.setItem('app-palette', ${JSON.stringify(process.env.SMOKE_PALETTE)}); location.reload(); true`); await wait(1500); await until('!!window.__board && !!window.__board.B'); await wait(500); }
      check(await js(`['file', 'edit', 'insert', 'arrange', 'view'].every((m) => !!document.querySelector('#tabs [data-menu="' + m + '"]'))`), 'menu lateral tem Arquivo, Editar, Inserir, Organizar e Exibir');
      check(await js(`!!document.querySelector('#titlebar .cmd-field') && !!document.getElementById('saveState')`), 'cabeçalho com busca de comandos e estado de salvamento');
      await js(`document.querySelector('#tabs [data-menu="insert"]').click(); true`);
      check(await until(`!!document.querySelector('.menu') && [...document.querySelectorAll('.menu .mi')].some((m) => /Imagem/.test(m.textContent))`), 'menu do menu lateral abre ao lado do item');
      await shot('board-menu-inserir');
      await js(`document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.querySelectorAll('.menu').forEach((m) => m.remove()); true`);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'K', modifiers: ['control'] });
      check(await until(`!!document.querySelector('.cmdk') && !document.querySelector('.cmdk').hidden`), 'Ctrl+K abre a paleta de comandos');
      await js(`(() => { const i = document.querySelector('.cmdk input'); i.value = 'agrup'; i.dispatchEvent(new Event('input')); return true; })()`);
      check(await js(`[...document.querySelectorAll('.cmdk-it .nm')].some((n) => /Agrupar/.test(n.textContent))`), 'paleta encontra comandos de organizar');
      await wait(300);
      await shot('board-paleta');
      await js(`(() => { const i = document.querySelector('.cmdk input'); i.value = ''; i.dispatchEvent(new Event('input')); return true; })()`);
      check(await js(`(() => { const t = [...document.querySelectorAll('.cmdk-it .nm')].map((n) => n.textContent); return ['Caneta', 'Borracha', 'Nota adesiva', 'Novo quadro', 'Exportar quadro atual como PNG', 'Salvar', 'Apresentar'].every((k) => t.some((x) => x.includes(k))); })()`), 'paleta lista ferramentas de desenho, quadros e exportação');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      check(await until(`document.querySelector('.cmdk').hidden`), 'Esc fecha a paleta');
      await B(`B.fit(); true`);
      await shot('board-11-final');

      // logo do modo no topo do menu lateral volta ao início (pergunta antes se houver alterações)
      check(await js(`!!document.querySelector('#tabs .rail-top .rail-home .app-icon')`), 'logo do modo é um botão no topo do menu lateral');
      await B(`B.setDirty(true); document.querySelector('#tabs .rail-home').click(); true`);
      check(await until(`!!document.querySelector('.dlg-foot')`, 4000) && /salvar as altera/i.test(await js('document.body.innerText')), 'logo com alterações pergunta se deseja salvar');
      await js(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Cancelar').click(); true`);
      await wait(400);
      check(/board\.html/.test(win.webContents.getURL()), 'Cancelar mantém o quadro aberto');
      check(await js(`document.querySelectorAll('#tabs [data-rail-home]').length === 1 && document.querySelectorAll('#tabs [data-act=home]').length === 0 && document.querySelector('#tabs [data-rail-home] .rl').textContent === 'Início'`), 'um único item Início no menu lateral');
      await B(`B.setDirty(false); document.querySelector('#tabs [data-rail-home]').click(); true`);
      let toStart = false; for (let k = 0; k < 40 && !toStart; k++) { await wait(250); toStart = /start\.html/.test(win.webContents.getURL()); }
      check(toStart, 'logo sem alterações volta à tela inicial');

      check(consoleErr.length === 0, `sem erros no console${consoleErr.length ? ': ' + consoleErr.slice(0, 3).join(' | ') : ''}`);
      if (errors.length) { console.error(`FALHOU: ${errors.length} verificação(ões)`); app.exit(1); return; }
      console.log('SMOKE BOARD OK');
      app.exit(0);
    } catch (e) {
      console.error('FALHOU:', e.stack || e);
      try { await shot('board-erro'); } catch { /* sem captura */ }
      app.exit(1);
    }
  });
};
