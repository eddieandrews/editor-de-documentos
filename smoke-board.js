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
      // ---------- formatos de tela, texturas, pincéis, balde de tinta e molduras ----------
      {
      const pngSize = (f) => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
      const px = (wx, wy, n = 2) => js(`(() => { const B = window.__board.B, cv = document.getElementById('cv'), d = cv.width / B.W, s = B.toScreen(${wx}, ${wy}); const im = cv.getContext('2d').getImageData(Math.round(s[0] * d) - ${n}, Math.round(s[1] * d) - ${n}, ${2 * n}, ${2 * n}).data; let r = 0, g = 0, b = 0, k = 0; const l = []; for (let i = 0; i < im.length; i += 4) { r += im[i]; g += im[i + 1]; b += im[i + 2]; k++; l.push(im[i] * 0.3 + im[i + 1] * 0.6 + im[i + 2] * 0.1); } const m = l.reduce((a, c) => a + c, 0) / k; return { r: r / k, g: g / k, b: b / k, v: l.reduce((a, c) => a + (c - m) * (c - m), 0) / k }; })()`);
      const repaint = async () => { await B('B.invalidate(); true'); await wait(200); };
      await B(`B.setTool('select'); B.addFrame(); true`);
      const fmtPng = path.join(outDir, 'quadro.png');
      for (const [id, w, h] of [['stories', 1080, 1920], ['feed45', 1080, 1350], ['feed11', 1080, 1080], ['yt', 1280, 720], ['fb', 820, 312], ['in', 1584, 396], ['a4p', 794, 1123], ['a4l', 1123, 794]]) {
        await B(`B.setFormat('${id}'); true`);
        await B(`B.exportPng()`);
        const sz = fs.existsSync(fmtPng) ? pngSize(fmtPng) : [0, 0];
        check(sz[0] === w && sz[1] === h && (await B('B.frame().fmt.w')) === w, `formato ${id}: exporta PNG de ${w}×${h} (${sz.join('×')})`);
        try { fs.unlinkSync(fmtPng); } catch { /* já removido */ }
      }
      await B(`B.setFormat('custom', { w: 500, h: 300 }); B.items().push(window.__board.M.makeShape('rect', 4000, 4000, 300, 300, {})); B.commit('t'); true`);
      await B(`B.exportPng()`);
      check(JSON.stringify(pngSize(fmtPng)) === '[500,300]', 'formato personalizado 500×300: o conteúdo fora da tela é cortado da exportação');
      await B(`B.frame().items.length = 0; B.setFormat('free'); true`);
      check((await B('B.frame().fmt === undefined')), 'formato Livre remove a área de arte');
      await B(`B.setFormat('stories'); true`);
      await B(`B.setFormat('feed11'); true`);
      await B(`B.undo(); true`);
      check((await B('B.frame().fmt.id')) === 'stories', 'desfazer volta ao formato anterior');
      await B(`B.redo(); true`);
      check((await B('B.frame().fmt.id')) === 'feed11', 'refazer reaplica o formato');
      await B(`B.setFormat('feed11'); true`);
      await js(`document.querySelector('#quickbar [data-menu="format"]').click(); true`);
      check(await until(`[...document.querySelectorAll('.menu .mi')].some((m) => /Stories 9:16/.test(m.textContent))`, 4000), 'menu de formatos lista Stories 9:16');
      await js(`document.querySelectorAll('.menu').forEach((m) => m.remove()); true`);
      await shot('board-formato');

      // texturas de fundo
      await B(`B.setBg('white'); true`); await repaint();
      const base = await px(540, 540, 30);
      check(base.v < 0.01, 'fundo branco é liso');
      for (const t of ['paper', 'watercolor', 'canvas', 'kraft']) {
        await B(`B.setBg('${t}'); true`); await repaint();
        const q = await px(540, 540, 30);
        check(q.v > 0.2, `textura ${t} tem variação de pixels (variância ${q.v.toFixed(2)})`);
        if (t === 'kraft') check(q.r > q.g && q.g > q.b && q.r > 150 && q.r < 235, `textura kraft é marrom (${Math.round(q.r)},${Math.round(q.g)},${Math.round(q.b)})`);
        await shot(`board-textura-${t}`);
      }
      await B(`B.setBg('white'); true`); await repaint();

      // pincéis
      await key('g'); check((await B('B.tool')) === 'gouache', 'tecla G ativa o guache');
      await key('o'); check((await B('B.tool')) === 'oil', 'tecla O ativa o óleo');
      await key('k'); check((await B('B.tool')) === 'pencil', 'tecla K ativa o lápis');
      await key('b'); check((await B('B.tool')) === 'fill', 'tecla B ativa o balde de tinta');
      await B(`B.pen.gouache.color = '#1e88e5'; B.pen.gouache.sw = 40; B.pen.oil.color = '#d81b60'; B.pen.oil.sw = 48; B.pen.pen.color = '#000000'; B.pen.pen.sw = 12; B.setTool('gouache'); true`);
      check(await js(`!!document.querySelector('#propbar input[type=range]') && document.querySelectorAll('#propbar .sw').length >= 17`), 'barra do pincel mostra paleta, cor personalizada e opacidade');
      const n0 = await count('stroke');
      let [a0x, a0y] = await at(150, 200), [a1x, a1y] = await at(750, 200);
      await drag(a0x, a0y, a1x, a1y, 16);
      await B(`B.setTool('oil')`);
      [a0x, a0y] = await at(150, 400); [a1x, a1y] = await at(750, 400);
      await drag(a0x, a0y, a1x, a1y, 16);
      await B(`B.setTool('pen')`);
      [a0x, a0y] = await at(150, 600); [a1x, a1y] = await at(750, 600);
      await drag(a0x, a0y, a1x, a1y, 16);
      await B(`B.pen.pen.alpha = 0.5; B.setTool('pen')`);
      [a0x, a0y] = await at(150, 800); [a1x, a1y] = await at(750, 800);
      await drag(a0x, a0y, a1x, a1y, 16);
      await B(`B.setTool('pencil')`);
      [a0x, a0y] = await at(150, 950); [a1x, a1y] = await at(750, 950);
      await drag(a0x, a0y, a1x, a1y, 16);
      await B(`B.setTool('select'); true`); await repaint();
      const ks = await B(`B.items().filter((i) => i.t === 'stroke').map((i) => i.kind + (i.alpha != null ? ':' + i.alpha : ''))`);
      check((await count('stroke')) === n0 + 5 && ['gouache', 'oil', 'pen', 'pen:0.5', 'pencil'].every((k) => ks.includes(k)), `cinco traços de pincel criados (${ks.join(',')})`);
      const g1 = await px(450, 200, 3);
      check(g1.b > g1.r + 60 && g1.b > 150, `guache é opaco e azul (${Math.round(g1.r)},${Math.round(g1.g)},${Math.round(g1.b)})`);
      const profile = async (wy, span) => { const l = []; for (let k = -4; k <= 4; k++) { const q = await px(450 + k * 3, wy + (k * span) / 4, 1); l.push(q.r * 0.3 + q.g * 0.6 + q.b * 0.1); } const m = l.reduce((a, c) => a + c, 0) / l.length; return l.reduce((a, c) => a + (c - m) * (c - m), 0) / l.length; };
      const oilV = await profile(400, 18), penV = await profile(600, 3);
      check(oilV > 4 && oilV > penV * 3, `óleo tem cerdas e relevo (variação ${oilV.toFixed(1)} contra ${penV.toFixed(1)} da caneta)`);
      const o1 = await px(450, 400, 3);
      check(o1.r > o1.g + 40, `óleo usa a cor da paleta (${Math.round(o1.r)},${Math.round(o1.g)},${Math.round(o1.b)})`);
      const al = await px(450, 800, 2);
      check(al.r > 90 && al.r < 200 && Math.abs(al.r - al.b) < 12, `opacidade 50% mistura com o fundo (${Math.round(al.r)})`);
      const pc = await px(450, 950, 2);
      check(pc.r < 235, `lápis deixa marca (${Math.round(pc.r)})`);
      await shot('board-pinceis');
      check((await B('B.recent.includes("#1e88e5")')), 'cor usada vai para as cores recentes');
      await B(`B.undo(); B.undo(); true`);
      check((await count('stroke')) === n0 + 3, 'desfazer remove traços de pincel');
      await B(`B.redo(); B.redo(); true`);
      check((await count('stroke')) === n0 + 5, 'refazer traz os traços de volta');

      // balde de tinta
      await B(`B.frame().items.length = 0; B.items().push(window.__board.M.makeShape('rect', 300, 600, 300, 200, { sw: 6 })); B.commit('forma'); B.fill.color = '#43a047'; B.fill.tol = 25; B.setTool('fill'); true`);
      await repaint();
      const inside = await px(420, 700, 3);
      check(inside.r > 240 && inside.g > 240 && inside.b > 240, 'área fechada começa sem tinta');
      await click(...(await at(450, 700)));
      check((await B(`B.items().filter((i) => i.paint).length`)) === 1, 'clique no balde cria um preenchimento');
      await repaint();
      const fi = await px(420, 700, 3), fo = await px(420, 500, 3), fb = await px(300, 700, 1);
      check(fi.g > fi.r + 40 && fi.g > fi.b + 40, `tinta preenche dentro da forma (${Math.round(fi.r)},${Math.round(fi.g)},${Math.round(fi.b)})`);
      check(fo.r > 240 && fo.g > 240 && fo.b > 240, 'a tinta não vaza para fora do contorno');
      check(fb.r < 110, `o contorno continua por cima da tinta (${Math.round(fb.r)})`);
      await shot('board-balde');
      await B(`B.undo(); true`); await repaint();
      check((await B(`B.items().filter((i) => i.paint).length`)) === 0 && (await px(420, 700, 3)).r > 240, 'desfazer remove o preenchimento');
      await B(`B.redo(); true`); await repaint();
      check((await B(`B.items().filter((i) => i.paint).length`)) === 1 && (await px(420, 700, 3)).g > 150, 'refazer devolve o preenchimento');
      await B(`B.fill.tol = 0; B.fill.color = '#8e24aa'; true`);
      await B(`B.fillAt(450, 700); true`); await repaint();
      check((await B(`B.items().filter((i) => i.paint).length`)) === 2 && (await px(420, 700, 3)).b > 100, 'novo preenchimento sobre a mesma área troca a cor');
      await B(`B.setFormat('free'); B.setTool('fill'); true`);
      const np = await B(`B.items().length`);
      await B(`B.fillAt(1500, 1500); true`);
      check((await B(`B.items().length`)) === np, 'na tela livre, área aberta não é preenchida');
      await B(`B.fillAt(450, 700); true`);
      check((await B(`B.items().length`)) === np + 1, 'na tela livre, área fechada é preenchida');
      await B(`B.setTool('select'); B.setFormat('feed11'); true`);

      // molduras
      await B(`B.setBg('white'); true`); await repaint();
      const m0 = await px(15, 540, 2);
      check(m0.r > 240 && m0.b > 240, 'tela sem moldura');
      for (const [mk, test] of [['wood', (q) => q.r > q.b + 25 && q.r < 200], ['gold', (q) => q.r > q.b + 50], ['simple', (q) => q.r < 80], ['polaroid', (q) => q.r > 235]]) {
        check(await B(`B.setMold('${mk}')`), `moldura ${mk} aplicada à tela`);
        await repaint();
        const q = await px(mk === 'polaroid' ? 540 : 15, mk === 'polaroid' ? 1050 : 540, 2);
        check(test(q), `moldura ${mk} aparece na tela (${Math.round(q.r)},${Math.round(q.g)},${Math.round(q.b)})`);
      }
      await B(`B.setMold('round'); true`); await repaint();
      check((await px(3, 3, 1)).b < 235, 'moldura arredondada recorta os cantos');
      await B(`B.setMold('none'); true`); await repaint();
      check((await px(15, 540, 2)).r > 240, 'sem moldura volta ao normal');
      await B(`B.frame().items.length = 0; const n = window.__board.M.makeNote(700, 100, '#ffffff'); B.items().push(n); B.select([n.id]); B.setItemMold('gold'); true`);
      await repaint();
      await B(`B.clearSel(); true`); await repaint();
      await shot('board-moldura-item');
      const im = await px(694, 200, 1);
      check(im.r > im.b + 50, `moldura dourada em torno do item selecionado (${Math.round(im.r)},${Math.round(im.g)},${Math.round(im.b)})`);
      await B(`B.select([B.items()[0].id]); B.setItemMold('none'); B.clearSel(); true`); await repaint();
      check((await px(694, 200, 1)).b > 200, 'remover moldura do item');
      await B(`B.select([B.items()[0].id]); B.setItemMold('polaroid'); B.clearSel(); true`);
      check(await B(`B.items()[0].mold === 'polaroid'`), 'moldura polaroid no item');
      await B(`B.select([B.items()[0].id]); B.setItemMold('shadow'); B.clearSel(); true`); await repaint();
      await shot('board-moldura-sombra');

      // salvar e reabrir: formato, textura, moldura, pincéis e preenchimento
      await B(`B.frame().items.length = 0; B.setFormat('stories'); B.setMold('gold'); B.setBg('kraft'); true`);
      await B(`B.setTool('select'); true`);
      const M0 = `window.__board.M`;
      await B(`B.items().push(${M0}.makeStroke('oil', '#d81b60', 30, [[100, 200, 0.5], [500, 260, 0.5], [900, 200, 0.5]], { alpha: 0.8, seed: 5 }), ${M0}.makeStroke('gouache', '#1e88e5', 20, [[100, 500, 0.5], [900, 560, 0.5]], { seed: 9 }), ${M0}.makeShape('rect', 200, 800, 400, 300, { sw: 6 })); B.commit('tests'); B.fill.color = '#fb8c00'; B.fillAt(400, 950); true`);
      const fid = await B('B.frame().id');
      const sv2 = await js(`window.__board.B.save(false)`);
      check(sv2 && fs.existsSync(out), 'salvou o quadro com formato, pincéis e preenchimento');
      await js(`window.__board.B.openPath(${JSON.stringify(out)})`);
      await until(`!!window.__board.B.doc.frames.find((f) => f.id === ${JSON.stringify(fid)})`, 8000);
      const fr = await js(`(() => { const B = window.__board.B; const f = B.doc.frames.find((x) => x.id === ${JSON.stringify(fid)}); return { fmt: f.fmt, mold: f.mold, bg: f.bg, kinds: f.items.map((i) => i.kind || i.t), alpha: (f.items.find((i) => i.kind === 'oil') || {}).alpha, paint: f.items.filter((i) => i.paint).length, asset: f.items.filter((i) => i.paint).every((i) => String(B.doc.assets[i.asset] || '').startsWith('data:image/png')) }; })()`);
      check(fr.fmt && fr.fmt.id === 'stories' && fr.fmt.w === 1080 && fr.fmt.h === 1920 && fr.mold === 'gold' && fr.bg === 'kraft', `formato, moldura e textura persistem no .quadro (${JSON.stringify(fr.fmt)}, ${fr.mold}, ${fr.bg})`);
      check(fr.kinds.includes('oil') && fr.kinds.includes('gouache') && fr.alpha === 0.8 && fr.paint === 1 && fr.asset, 'traços de pincel, opacidade e preenchimento persistem no .quadro');
      await B(`B.gotoFrame(B.doc.frames.findIndex((f) => f.id === ${JSON.stringify(fid)})); B.fit(); true`);
      await repaint();
      await shot('board-formato-reaberto');
      await B(`B.setFormat('free'); B.setBg('white'); true`);
      }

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
    await js("document.querySelector('#tabs [data-lib-toggle]').click(); true"); check(await until("!!document.querySelector('#libpanel:not([hidden]) .lbp-card, #libpanel:not([hidden]) .lbp-empty')", 6000), 'painel da Biblioteca abre neste modo');
    await js("document.querySelector('#tabs [data-lib-toggle]').click(); true");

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
      if (consoleErr.length) console.error('console:', consoleErr.slice(0, 3).join(' | '));
      try { await shot('board-erro'); } catch { /* sem captura */ }
      app.exit(1);
    }
  });
};
