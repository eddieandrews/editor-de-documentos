// Teste da aba Fundo e da posição da marca d'água (prévia e arquivo salvo).
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) { errors.push(m); console.log('FALHOU -', m); } else console.log('OK -', m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 180000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code, ms = 20000) => { for (let t = 0; t < ms; t += 150) { try { if (await js(code)) return true; } catch { /* carregando */ } await wait(150); } return false; };
  const shotDir = process.env.SHOTS || path.join(os.tmpdir(), 'pdf-shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => { const f = path.join(shotDir, `fundo-${name}.png`); try { fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log("captura:", f); } catch (e) { console.log("captura indisponível:", e.message); } };
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) consoleErr.push(msg); });
  const btn = (t) => js(`(() => { const b = [...document.querySelectorAll('button:not(.rail-item)')].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.offsetParent); if (!b) return false; b.click(); return true; })()`);

  win.webContents.once('did-finish-load', async () => {
    try {
      const { PDFDocument, StandardFonts } = require('pdf-lib');
      const src = await PDFDocument.create();
      const font = await src.embedFont(StandardFonts.Helvetica);
      for (let k = 1; k <= 2; k++) { const p = src.addPage([595, 842]); p.drawText(`Pagina ${k} com texto de exemplo`, { x: 72, y: 760, size: 18, font }); }
      const pdfPath = path.join(os.tmpdir(), 'smoke-fundo-teste.pdf');
      fs.writeFileSync(pdfPath, await src.save());
      check(await until('!!window.__pdf && !!window.__pdf.ctx'), 'interface carregou');
      win.setSize(1400, 920);
      await js(`__pdf.ctx.openPath(${JSON.stringify(pdfPath)}); true`);
      check(await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 2'), 'PDF aberto');
      await wait(800);
      await js('__pdf.ctx.openTool("watermark"); true');
      await wait(300);
      // marca d'água no canto superior direito
      await js(`(() => { const c = [...document.querySelectorAll('label')].find((l) => /Ativar marca/.test(l.textContent)).querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'top-right')); s.value = 'top-right'; s.dispatchEvent(new Event('change')); return true; })()`);
      await wait(300);
      const wmPos = await js(`(() => { const b = document.querySelector('.pdf-watermark-layer > div'); const pg = b.closest('.pg') || b.parentElement.parentElement; const r = b.getBoundingClientRect(), q = pg.getBoundingClientRect(); return { rx: (r.right - q.left) / q.width, ty: (r.top - q.top) / q.height }; })()`);
      check(wmPos.rx > 0.85 && wmPos.ty < 0.25, `prévia da marca d'água no canto superior direito (${JSON.stringify(wmPos)})`);
      // fundo
      check(await btn('Fundo'), 'aba Fundo');
      await wait(200);
      await js(`(() => { const c = [...document.querySelectorAll('label')].find((l) => /Colorir o fundo/.test(l.textContent)).querySelector('input'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()`);
      await wait(400);
      await shot('1-previa');
      check(await btn('Aplicar ao documento'), 'aplicar');
      check(await js('!!(__pdf.doc.decor && __pdf.doc.decor.background && __pdf.doc.decor.watermark.position === "top-right")'), 'decor com fundo e posição');
      const out = process.env.SMOKE_SAVE_PDF;
      try { fs.unlinkSync(out); } catch { /* não existia */ }
      await js('__pdf.ctx.save({}); true');
      for (let t = 0; t < 100 && !fs.existsSync(out); t++) await wait(150);
      await wait(500);
      const PJ = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const pdf = await PJ.getDocument({ data: new Uint8Array(fs.readFileSync(out)), verbosity: 0 }).promise;
      const tc = await (await pdf.getPage(1)).getTextContent();
      const wm = tc.items.find((i) => i.str === 'CONFIDENCIAL');
      const cx = wm && wm.transform[4] + (wm.width / 2) * Math.SQRT1_2; const cy = wm && wm.transform[5] + (wm.width / 2) * Math.SQRT1_2;
      check(wm && cx > 330 && cy > 560, `centro da marca d'água salva no alto à direita (${Math.round(cx)}, ${Math.round(cy)})`);
      check(tc.items.some((i) => /Pagina 1/.test(i.str)), 'texto original preservado');
      const ops = await (await pdf.getPage(2)).getOperatorList();
      check(ops.fnArray.indexOf(PJ.OPS.setFillRGBColor) >= 0 && ops.fnArray.indexOf(PJ.OPS.setFillRGBColor) < ops.fnArray.indexOf(PJ.OPS.showText), 'fundo colorido antes do texto no arquivo salvo');
      await wait(800);
      await shot('2-salvo');
      check(!consoleErr.length, `sem erros no console ${consoleErr.join(' | ')}`);
    } catch (e) { check(false, `exceção: ${e.stack || e}`); }
    console.log(errors.length ? `FALHOU: ${errors.length}` : 'PASSOU: fundo e posição');
    app.exit(errors.length ? 1 : 0);
  });
};
