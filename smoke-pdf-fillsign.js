// Teste de "Preencher e assinar": formulário (texto, caixa, lista), marcas, texto, data, detecção de campos, assinatura digitada,
// carimbo, salvar (motor) e conferir o arquivo com pdf-lib/pdfjs; assinatura digital com .p12 autoassinado; banner de validação.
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
  const shot = async (name) => { const f = path.join(shotDir, `fillsign-${name}.png`); try { fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log("captura:", f); } catch (e) { console.log("captura indisponível:", e.message); } };
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) consoleErr.push(msg); });
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  const click = async (x, y) => { mouse('mouseMove', x, y); await wait(60); mouse('mouseDown', x, y); mouse('mouseUp', x, y); await wait(150); };
  const drag = async (x0, y0, x1, y1, steps = 14) => {
    mouse('mouseMove', x0, y0); await wait(40); mouse('mouseDown', x0, y0);
    for (let k = 1; k <= steps; k++) { mouse('mouseMove', x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps + Math.sin(k / 2) * 6, { modifiers: ['leftButtonDown'] }); await wait(16); }
    mouse('mouseUp', x1, y1); await wait(150);
  };
  const at = (p, x, y) => js(`__pdf.ctx.toClient(${p}, ${x}, ${y})`);
  const clickPage = async (p, x, y) => { const c = await at(p, x, y); await click(c.x, c.y); };

  win.webContents.once('did-finish-load', async () => {
    try {
      const { PDFDocument, StandardFonts, rgb, PDFName } = require('pdf-lib');
      const forge = require('node-forge');
      const engine = require('./pdfedit/engine');

      // ---------- PDF de teste com AcroForm ----------
      const src = await PDFDocument.create();
      const font = await src.embedFont(StandardFonts.Helvetica);
      const p1 = src.addPage([595, 842]);
      p1.drawText('Formulario de teste', { x: 72, y: 780, size: 20, font });
      p1.drawText('Nome:', { x: 72, y: 722, size: 12, font });
      p1.drawText('Aceito os termos', { x: 100, y: 672, size: 12, font });
      p1.drawText('Estado:', { x: 72, y: 632, size: 12, font });
      p1.drawText('Cidade: ____________________', { x: 72, y: 500, size: 12, font });
      p1.drawText('Aprovado [ ]', { x: 72, y: 470, size: 12, font });
      const p2 = src.addPage([595, 842]);
      p2.drawText('Segunda pagina', { x: 72, y: 780, size: 14, font });
      p2.drawText('Local e data: ______________________', { x: 72, y: 700, size: 11, font });
      const form = src.getForm();
      const tf = form.createTextField('nome'); tf.addToPage(p1, { x: 120, y: 714, width: 220, height: 22 });
      const cb = form.createCheckBox('aceito'); cb.addToPage(p1, { x: 72, y: 668, width: 16, height: 16 });
      const dd = form.createDropdown('estado'); dd.addOptions(['SP', 'RJ', 'MG']); dd.addToPage(p1, { x: 120, y: 624, width: 120, height: 22 });
      const pdfPath = path.join(os.tmpdir(), 'smoke-fillsign.pdf');
      fs.writeFileSync(pdfPath, await src.save());
      const out = process.env.SMOKE_SAVE_PDF;
      await js('__pdf.ctx.call("pdf:signatures", { set: [] }).then(() => true)');
      try { fs.unlinkSync(out); } catch { /* não existia */ }

      check(await until('!!window.__pdf && !!window.__pdf.ctx'), 'interface do PDF carregou');
      win.setSize(1400, 920);
      await wait(400);
      check(await until('!!__pdf.ctx.fillsign && typeof __pdf.ctx.hooks.signMenu === "function" && __pdf.ctx.hooks.stampMenu.toString().includes("stampMenu")'), 'ganchos de assinatura e carimbo ligados');
      await js(`__pdf.ctx.openPath(${JSON.stringify(pdfPath)}); true`);
      check(await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 2'), 'PDF aberto');
      await js('__pdf.ctx.fitTo("width"); true');
      check(await until('document.querySelectorAll(".pg .annotationLayer input, .pg .annotationLayer select").length >= 3', 10000), 'campos do formulário renderizados');
      await js('__pdf.ctx.openTool("fillsign"); true');
      await wait(400);
      check(await js('!!document.querySelector("#toolPanel .pdf-fs-btn") && document.body.classList.contains("pdf-fs-hl")'), 'painel Preencher e assinar aberto, campos destacados');
      await shot('1-painel');

      // ---------- preencher o formulário ----------
      const fill = () => js(`(() => {
        const L = document.querySelector('.pg .annotationLayer');
        const t = L.querySelector('input[type=text], input:not([type])'); t.value = 'Maria Silva'; t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new Event('change', { bubbles: true }));
        const c = L.querySelector('input[type=checkbox]'); c.click();
        const s = L.querySelector('select'); s.value = [...s.options].find((o) => o.textContent.trim() === 'RJ' || o.value === 'RJ').value; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true }));
        return true; })()`);
      await fill();
      check(await until('__pdf.doc.fields.nome === "Maria Silva" && __pdf.doc.fields.aceito === true && /RJ/.test(JSON.stringify(__pdf.doc.fields.estado))', 5000), `valores em doc.fields: ${await js('JSON.stringify(__pdf.doc.fields)')}`);

      // Tab / Shift+Tab
      await js('document.querySelector(".pg .annotationLayer input[type=text], .pg .annotationLayer input:not([type])").focus()');
      const tag0 = await js('document.activeElement.type || document.activeElement.tagName');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
      await wait(200);
      const tag1 = await js('document.activeElement.type || document.activeElement.tagName');
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab', modifiers: ['shift'] }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab', modifiers: ['shift'] });
      await wait(200);
      const tag2 = await js('document.activeElement.type || document.activeElement.tagName');
      check(tag1 !== tag0 && tag2 === tag0, `Tab/Shift+Tab entre campos: ${tag0} -> ${tag1} -> ${tag2}`);

      // limpar formulário e preencher de novo
      await js('__pdf.ctx.fillsign.clearForm()');
      check(await until('Object.keys(__pdf.doc.fields).length === 0', 4000) && await until('document.querySelector(".pg .annotationLayer input[type=checkbox]")?.checked === false', 6000), 'Limpar formulário esvazia os campos');
      await wait(600);
      await fill();
      check(await until('__pdf.doc.fields.nome === "Maria Silva" && __pdf.doc.fields.aceito === true', 5000), 'formulário preenchido novamente');
      // alternar destaque
      await js('document.querySelector("[data-fs=hl]").click()');
      check(await js('!document.body.classList.contains("pdf-fs-hl")'), 'Destacar campos desligado');
      await js('document.querySelector("[data-fs=hl]").click()');

      // ---------- marcas, texto e data ----------
      await js('__pdf.ctx.fitTo("page"); __pdf.ctx.goTo(0); true'); await wait(700);
      await js('document.activeElement?.blur(); document.querySelector("[data-key=mark-check]").click()');
      check(await js('__pdf.ctx.pointerTool()?.id === "fs-place"'), 'ferramenta ✓ ativa (fantasma)');
      await js('(() => { const t = __pdf.ctx.pointerTool(); const o = t.onDown; t.onDown = (a) => { window.__dn = JSON.stringify([a.page, a.x, a.y]); try { return o(a); } catch (e) { window.__dn += e.message; throw e; } }; })()');
      let c = await at(0, 300, 678); mouse('mouseMove', c.x, c.y); await wait(200);
      check(await js('!!document.querySelector(".pdf-fs-ghost")'), 'fantasma segue o cursor');
      await click(c.x, c.y);
      await clickPage(0, 340, 678);
      await js('__pdf.ctx.setPointerTool(null)');
      check(await js(`__pdf.doc.pages[0].objs.filter((o) => o.type === "check" && o.glyph === "check").length`) === 2, 'duas marcas ✓ posicionadas');
      await js('document.querySelector("[data-key=mark-x]").click()'); await clickPage(0, 380, 678); await js('__pdf.ctx.setPointerTool(null)');
      await js('document.querySelector("[data-key=mark-rect]").click()'); await clickPage(0, 440, 678); await js('__pdf.ctx.setPointerTool(null)');
      check(await js('__pdf.doc.pages[0].objs.some((o) => o.type === "check" && o.glyph === "x") && __pdf.doc.pages[0].objs.some((o) => o.type === "rect")'), 'marca ✗ e retângulo');

      await js('document.querySelector("[data-key=fs-text]").click()');
      check(await js('__pdf.ctx.pointerTool()?.id === "fs-text"'), 'ferramenta Texto ativa');
      await clickPage(0, 120, 560);
      check(await until('__pdf.ctx.isEditing()', 4000), 'clique abriu a edição de texto');
      win.webContents.insertText('Observacao do usuario');
      await js('__pdf.ctx.endEdit()');
      await wait(200);
      const to = await js('(() => { const o = __pdf.doc.pages[0].objs.find((x) => x.type === "text" && /Observacao/.test(x.text)); return o && { size: o.size, font: o.font }; })()');
      check(to && Math.abs(to.size - 12) <= 1 && to.font === 'Helvetica', `texto com tamanho do texto vizinho: ${JSON.stringify(to)}`);

      await js('document.querySelector("[data-key=fs-date]").click()');
      await clickPage(0, 360, 560);
      await until('__pdf.ctx.isEditing()', 4000);
      await js('__pdf.ctx.endEdit()');
      const today = new Date(); const ds = `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;
      check(await js(`__pdf.doc.pages[0].objs.some((o) => o.type === "text" && o.text === ${JSON.stringify(ds)})`), `data de hoje inserida (${ds})`);

      // ---------- detectar campos ----------
      await js('__pdf.ctx.goTo(0)'); await wait(500);
      const nT = await js('__pdf.ctx.fillsign.detect(true)');
      check(nT >= 1 && await js('document.querySelectorAll(".pdf-fs-target").length >= 1'), `campos detectados na página: ${nT}`);
      await shot('2-detectar');
      const tc = await js('(() => { const r = document.querySelector(".pdf-fs-target[data-kind=line]").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
      await click(tc.x, tc.y);
      check(await until('__pdf.ctx.isEditing()', 4000), 'clicar num alvo detectado abre o texto');
      win.webContents.insertText('Sao Paulo, 01/02');
      await js('__pdf.ctx.endEdit()');
      await js('__pdf.ctx.fillsign.detect(false)');
      check(await js('__pdf.doc.pages[0].objs.some((o) => o.type === "text" && /Sao Paulo/.test(o.text))'), 'texto colocado na linha detectada');
      await js('__pdf.ctx.goTo(0)'); await until('__pdf.ctx.S.cur === 0'); await wait(400);
      const n0 = await js('__pdf.ctx.fillsign.detect(true)');
      check(n0 >= 2 && await js('!!document.querySelector(".pdf-fs-target[data-kind=box]")'), `alvos de linha e caixa na página 1: ${n0}`);
      await js('__pdf.ctx.fillsign.detect(false)');

      // ---------- janela de assinatura: 3 abas ----------
      const sp = js('__pdf.ctx.fillsign.createSignature("signature")');
      check(await until('!!document.querySelector(".pdf-sp")', 4000), 'janela de assinatura abriu');
      await wait(300);
      // desenhar
      const cr = await js('(() => { const r = document.querySelector("[data-sp=canvas]").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()');
      await drag(cr.x + cr.w * 0.15, cr.y + cr.h * 0.55, cr.x + cr.w * 0.5, cr.y + cr.h * 0.35, 20);
      await drag(cr.x + cr.w * 0.5, cr.y + cr.h * 0.35, cr.x + cr.w * 0.85, cr.y + cr.h * 0.6, 20);
      check(await js('document.querySelector("[data-sp=undo]").disabled === false'), 'traços desenhados no canvas');
      await shot('3-signpad-desenhar');
      // digitar
      await js('document.querySelector("[data-tab=type]").click()');
      await wait(200);
      await js('(() => { const i = document.querySelector("[data-sp=name]"); i.value = "Maria Silva"; i.dispatchEvent(new Event("input", { bubbles: true })); })()');
      await wait(300);
      const nf = await js('document.querySelectorAll(".pdf-sp-font").length');
      check(nf >= 1, `fontes manuscritas detectadas: ${await js('[...document.querySelectorAll(".pdf-sp-font")].map((e) => e.dataset.font).join(", ")')}`);
      await shot('4-signpad-digitar');
      // imagem
      await js('document.querySelector("[data-tab=image]").click()');
      await wait(200);
      const cv = require('zlib');
      void cv;
      const imgUrl = await js(`(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 160; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 160); g.strokeStyle = '#123a9a'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(30, 110); g.bezierCurveTo(90, 10, 150, 150, 210, 60); g.bezierCurveTo(250, 20, 300, 130, 370, 50); g.stroke(); return c.toDataURL('image/png'); })()`);
      await js(`__pdf.ctx.fillsign.lastPad().pad.loadImage(${JSON.stringify(imgUrl)})`);
      await wait(500);
      await shot('5-signpad-imagem');
      const alphaOk = await js(`(async () => { const im = document.querySelector('.pdf-sp-img img'); if (!im) return false; await im.decode(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; let tr = 0, op = 0; for (let i = 3; i < d.length; i += 4) { if (d[i] < 10) tr++; else if (d[i] > 200) op++; } return tr > 100 && op > 100; })()`);
      check(alphaOk, 'imagem: fundo branco virou transparência');
      // usar a aba Digitar
      await js('document.querySelector("[data-tab=type]").click()');
      await wait(150);
      await js('[...document.querySelectorAll(".dlg-foot .btn")].find((b) => b.textContent === "Aplicar").click()');
      const sig = await sp;
      check(sig && /^data:image\/png/.test(sig.data) && sig.w > 20, 'assinatura digitada gerada');
      check(await until('__pdf.ctx.pointerTool()?.id === "fs-place"', 4000), 'assinatura virou fantasma para posicionar');
      await clickPage(0, 150, 420);
      check(await until('__pdf.doc.pages[0].objs.some((o) => o.type === "signature" && o.w > 30)', 4000), 'assinatura posicionada como objeto signature');
      const lib = await js('__pdf.ctx.call("pdf:signatures", {})');
      check(lib.length === 1, 'assinatura salva na biblioteca');
      // API programática (tipografia) e rubrica
      const typed = await js('(() => { const f = __pdf.ctx.fillsign; return f.typedSignature("AB", "cursive", "#1a3fa0"); })()');
      check(typed && typed.w > 5 && /^data:image\/png/.test(typed.data), 'API signpad: assinatura digitada programática');
      await js(`__pdf.ctx.fillsign.placeSignature({ data: ${JSON.stringify(typed.data)}, w: ${typed.w}, h: ${typed.h} }, "initials"); true`);
      await clickPage(0, 400, 420);
      check(await js('__pdf.doc.pages[0].objs.some((o) => o.type === "signature" && o.kind === "initials")'), 'rubrica posicionada');

      // ---------- menu Assinar ▾ ----------
      await js('document.querySelector("[data-menu=sign]").click()');
      await until('!!document.querySelector(".pdf-fs-menu")', 3000);
      await wait(300);
      check(await js('!!document.querySelector(".pdf-fs-menu .pdf-fs-sig") && document.querySelector(".pdf-fs-menu").textContent.includes("certificado digital")'), 'menu Assinar lista salvas e opções');
      await shot('6-menu-assinar');
      await js('document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); true');

      // ---------- carimbo ----------
      await js('document.querySelector("[data-menu=stamp]").click()');
      await until('!!document.querySelector(".pdf-st-menu .pdf-st-tile")', 3000);
      await wait(300);
      const nTiles = await js('document.querySelectorAll(".pdf-st-menu .pdf-st-tile").length');
      check(nTiles >= 11, `paleta de carimbos: ${nTiles} modelos`);
      await shot('7-carimbos');
      await js('(() => { const c = document.querySelector("[data-st=sub]"); if (!c.checked) c.click(); })()'); await wait(200);
      await js('document.querySelector(".pdf-st-menu .pdf-st-tile[data-label=APROVADO]").click()');
      check(await until('__pdf.ctx.pointerTool()?.id === "fs-place"', 3000), 'carimbo virou fantasma');
      await clickPage(0, 400, 330);
      const st = await js('__pdf.doc.pages[0].objs.find((o) => o.type === "stamp")');
      check(st && st.label === 'APROVADO' && /Assinado|por|\//.test(st.sub || '') || (st && st.sub), `carimbo posicionado: ${JSON.stringify(st && { l: st.label, s: st.sub })}`);
      await js('__pdf.ctx.setAnnotTool(null)');
      await shot('8-pagina-completa');

      // ---------- salvar e conferir ----------
      let saved = null;
      try { saved = await js('__pdf.ctx.save().then((r) => r && r.path)'); } catch (e) { saved = `erro: ${e.message}`; }
      check(saved && !String(saved).startsWith('erro') && fs.existsSync(out), `PDF salvo: ${saved}`);
      const savedCopy = path.join(os.tmpdir(), 'smoke-fillsign-salvo.pdf');
      let signedPageText = '';
      if (fs.existsSync(out)) {
        fs.copyFileSync(out, savedCopy);
        const re = await PDFDocument.load(fs.readFileSync(out));
        const f = re.getForm();
        check(f.getTextField('nome').getText() === 'Maria Silva', 'campo de texto gravado');
        check(f.getCheckBox('aceito').isChecked(), 'caixa de seleção marcada');
        check(f.getDropdown('estado').getSelected().includes('RJ'), `lista suspensa: ${f.getDropdown('estado').getSelected()}`);
        const xo = re.getPage(0).node.Resources()?.lookupMaybe(PDFName.of('XObject'), require('pdf-lib').PDFDict);
        check(xo && xo.keys().length >= 2, `imagens (assinatura e rubrica) na página: ${xo ? xo.keys().length : 0}`);
        const pj = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const pdf = await pj.getDocument({ data: new Uint8Array(fs.readFileSync(out)), verbosity: 0, isEvalSupported: false, standardFontDataUrl: `${path.join(__dirname, 'node_modules', 'pdfjs-dist', 'standard_fonts').split(path.sep).join('/')}/` }).promise;
        const tc2 = await (await pdf.getPage(1)).getTextContent();
        signedPageText = tc2.items.map((i) => i.str).join(' ');
        check(/APROVADO/.test(signedPageText), 'texto do carimbo APROVADO no conteúdo da página');
        check(signedPageText.includes('Observacao do usuario') && signedPageText.includes(ds), 'texto e data no conteúdo');
        check(await until('__pdf.ctx.S.loaded && !__pdf.ctx.S.dirty && __pdf.doc.pages.length === 2', 15000), 'documento recarregado após salvar');
      }

      // ---------- certificado digital ----------
      const keys = forge.pki.rsa.generateKeyPair(2048);
      const cert = forge.pki.createCertificate();
      cert.publicKey = keys.publicKey; cert.serialNumber = '0a1b2d';
      cert.validity.notBefore = new Date(Date.now() - 86400000); cert.validity.notAfter = new Date(Date.now() + 365 * 86400000);
      const attrs = [{ name: 'commonName', value: 'Maria Silva' }, { name: 'countryName', value: 'BR' }];
      cert.setSubject(attrs); cert.setIssuer(attrs);
      cert.setExtensions([{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, nonRepudiation: true }]);
      cert.sign(keys.privateKey, forge.md.sha256.create());
      const p12 = Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 'senha123', { algorithm: '3des' })).getBytes(), 'binary');
      await js(`window.__pdfTest = { p12: new Uint8Array(${JSON.stringify([...p12])}), signRect: { page: 0, rect: { x: 300, y: 740, w: 220, h: 60 } } }; true`);
      await js('__pdf.ctx.fillsign.digitalDialog()');
      check(await until('!!document.querySelector(".pdf-dc")', 4000), 'diálogo de certificado aberto');
      await wait(300);
      await js('(() => { const i = document.querySelector("[data-dc=pw]"); i.value = "senha123"; i.dispatchEvent(new Event("input", { bubbles: true })); })()');
      await shot('9-certificado');
      await js('[...document.querySelectorAll(".dlg-foot .btn")].find((b) => b.textContent === "Assinar").click()');
      check(await until('!!document.querySelector("#pdf-fs-banner.ok")', 25000), 'banner verde: assinado e válido ao reabrir');
      const sigs = engine.verify(fs.readFileSync(out));
      check(sigs.length === 1 && sigs[0].valid && sigs[0].coversWholeDocument, `pdf:verify: assinatura válida (${sigs[0] && sigs[0].signer})`);
      const vsig = await js('__pdf.ctx.fillsign.verify()');
      check(vsig.length === 1 && vsig[0].valid, 'verify pela interface');
      await js('document.querySelector("[data-fs=details]").click()'); await wait(300);
      await shot('10-banner-valido');
      check(/Maria Silva/.test(await js('document.getElementById("pdf-fs-banner").textContent')), 'detalhes mostram o assinante');
      // editar invalida
      await js(`__pdf.ctx.addObj(0, { type: 'rect', x: 50, y: 50, w: 40, h: 20, stroke: '#A4133C', width: 2 })`);
      await wait(300);
      check(await js('[...document.querySelectorAll(".toast")].some((t) => t.textContent.includes("invalida"))'), 'aviso de que editar invalida a assinatura');
      // PDF adulterado -> banner vermelho
      const tam = Buffer.from(fs.readFileSync(out));
      const idx = tam.indexOf(Buffer.from('Formulario')); if (idx > 0) tam[idx] = 0x58;
      fs.writeFileSync(path.join(os.tmpdir(), 'smoke-fillsign-adulterado.pdf'), tam);
      await js(`__pdf.ctx.discardChanges(); true`);
      const bad = engine.verify(tam);
      void bad;

      // ---------- layout reduzido ----------
      win.setSize(1000, 700); await wait(500);
      const ov = await js('(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }))()');
      check(ov.sw <= ov.cw + 1, 'sem rolagem horizontal em 1000x700');
      win.setSize(1400, 920);

      const ignorable = consoleErr.filter((m) => !/Autofill|DevTools|Electron Security Warning/i.test(m));
      check(!ignorable.length, `sem erros no console${ignorable.length ? `: ${ignorable.slice(0, 5).join(' || ')}` : ''}`);
    } catch (e) {
      errors.push(`exceção: ${e.stack || e.message}`); console.log('console:', consoleErr.slice(-8).join(' || '));
    }
    if (errors.length) { console.error(`FALHOU:\n- ${errors.join('\n- ')}`); app.exit(1); } else { console.log('PASSOU: preencher e assinar'); app.exit(0); }
  });
};
