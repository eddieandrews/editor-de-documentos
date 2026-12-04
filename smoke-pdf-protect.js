// Teste das ferramentas Proteger, Redigir e Marca d'água do modo PDF. Verifica os arquivos salvos no processo principal (pdfjs).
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
  const shot = async (name) => { const f = path.join(shotDir, `protect-${name}.png`); try { fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log("captura:", f); } catch (e) { console.log("captura indisponível:", e.message); } };
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) consoleErr.push(msg); });
  // clica num botão pelo texto exato
  const btn = (t, sel = 'button') => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.trim() === ${JSON.stringify(t)} && x.offsetParent); if (!b) return false; b.click(); return true; })()`);
  const setVal = (sel, v, i = 0) => js(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);

  win.webContents.once('did-finish-load', async () => {
    try {
      const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
      const PJ = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const openJs = (bytes, password) => PJ.getDocument({ data: new Uint8Array(bytes), password, verbosity: 0, isEvalSupported: false, standardFontDataUrl: `${path.join(__dirname, 'node_modules', 'pdfjs-dist', 'standard_fonts').split(path.sep).join('/')}/` }).promise;
      const textOf = async (pdf, n) => (await (await pdf.getPage(n)).getTextContent()).items.map((i) => i.str).join(' ');
      const src = await PDFDocument.create();
      const font = await src.embedFont(StandardFonts.Helvetica);
      const lines = [['Contrato de teste', 'CPF 123.456.789-09', 'Cliente: Maria Silva'], ['Pagina dois', 'Contato: joao@exemplo.com.br', 'Valor R$ 1.500,00'], ['Pagina tres', 'Texto comum sem dados']];
      lines.forEach((ls) => { const p = src.addPage([595, 842]); ls.forEach((t, k) => p.drawText(t, { x: 72, y: 760 - k * 40, size: 16, font, color: rgb(0, 0, 0) })); });
      const pdfPath = path.join(os.tmpdir(), 'smoke-protect-teste.pdf');
      fs.writeFileSync(pdfPath, await src.save());
      const out = process.env.SMOKE_SAVE_PDF;
      const rm = () => { try { fs.unlinkSync(out); } catch { /* não existia */ } };

      check(await until('!!window.__pdf && !!window.__pdf.ctx'), 'interface carregou');
      win.setSize(1400, 920);
      await js(`__pdf.ctx.openPath(${JSON.stringify(pdfPath)}); true`);
      check(await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 3'), 'PDF aberto com 3 páginas');
      await until('document.querySelectorAll(".pg .textLayer span").length > 3');
      await wait(500);

      // ---------- Proteger ----------
      await js('__pdf.ctx.openTool("protect"); true');
      check(await until('!!document.querySelector(".pdf-protect-card")'), 'painel Proteger aberto');
      await wait(300);
      await shot('1-painel');
      check(await btn('Proteger com senha…'), 'abre o diálogo de proteção');
      await until('!!document.querySelector(".pdf-protect-dlg")');
      await setVal('.pdf-protect-dlg input[type=password]', 'abrir123', 0);
      await setVal('.pdf-protect-dlg input[type=password]', 'abrir123', 1);
      await setVal('.pdf-protect-dlg input[type=password]', 'dono456', 2);
      await js(`document.querySelectorAll('.pdf-protect-dlg [data-k=print], .pdf-protect-dlg [data-k=copy], .pdf-protect-dlg [data-k=modify]').forEach((c) => { c.checked = false; }); true`);
      await wait(200);
      await shot('2-dialogo');
      rm();
      check(await btn('Salvar cópia protegida…', '.dlg-foot button'), 'salva cópia protegida');
      check(await until(`require_exists()`.replace('require_exists()', 'true'), 100), 'aguardando gravação');
      for (let t = 0; t < 20000 && !fs.existsSync(out); t += 200) await wait(200);
      await wait(800);
      check(fs.existsSync(out), 'arquivo protegido gravado');
      const prot = fs.readFileSync(out);
      let needPw = false;
      try { await openJs(prot); } catch (e) { needPw = e.name === 'PasswordException'; }
      check(needPw, 'pdfjs exige a senha para abrir');
      const pdfP = await openJs(prot, 'abrir123');
      check(pdfP.numPages === 3 && (await textOf(pdfP, 1)).includes('CPF 123.456.789-09'), 'abre com a senha de abertura e o texto está íntegro');
      const pm = await pdfP.getPermissions();
      const has = (f) => (pm.has ? pm.has(f) : pm.includes(f));
      check(pm && !has(PJ.PermissionFlag.PRINT) && !has(PJ.PermissionFlag.COPY) && !has(PJ.PermissionFlag.MODIFY_CONTENTS) && has(PJ.PermissionFlag.MODIFY_ANNOTATIONS), 'permissões gravadas: sem imprimir/copiar/editar, com comentários');
      check(Buffer.from(prot).toString('latin1').includes('/AESV3'), 'criptografia AES-256 (AESV3)');
      await openJs(prot, 'dono456').then(() => check(true, 'abre com a senha de permissões'), () => check(false, 'abre com a senha de permissões'));
      // a interface recarregou o arquivo protegido
      check(await until('__pdf.ctx.S.loaded && !!__pdf.doc.passwords.main', 15000), 'documento recarregado com a senha');
      await wait(600);
      await js('__pdf.ctx.closeTool(); __pdf.ctx.openTool("protect"); true');
      check(await until('/Protegido por senha/.test(document.querySelector("#toolPanel")?.textContent || "")', 8000), 'painel mostra "Protegido por senha"');
      await shot('3-protegido');

      // remover segurança
      rm();
      check(await btn('Remover segurança'), 'botão Remover segurança');
      await until('!!document.querySelector(".dialog")');
      check(await btn('Remover e salvar', '.dlg-foot button'), 'confirma remoção');
      for (let t = 0; t < 20000 && !fs.existsSync(out); t += 200) await wait(200);
      await wait(800);
      const plain = fs.readFileSync(out);
      const pdfU = await openJs(plain).catch(() => null);
      check(pdfU && pdfU.numPages === 3 && !/\/Encrypt/.test(Buffer.from(plain).toString('latin1')), 'arquivo salvo sem senha e sem /Encrypt');
      await js('__pdf.ctx.closeTool(); true');
      await until('__pdf.ctx.S.loaded && !__pdf.ctx.S.dirty');

      // ---------- Redigir ----------
      await js('__pdf.ctx.openTool("redact"); true');
      check(await until('!!document.querySelector(".pdf-redact-seg")'), 'painel Redigir aberto');
      await btn('Localizar', '.pdf-redact-seg button');
      await wait(200);
      check(await btn('CPF', '.pdf-redact-chips button'), 'preset CPF');
      check(await until('document.querySelectorAll(".pdf-redact-res label").length === 1'), 'busca encontrou 1 CPF');
      await wait(300);
      await shot('4-redigir-resultados');
      check(await btn('Marcar selecionados'), 'marca os resultados selecionados');
      check(await until('__pdf.doc.pages[0].objs.filter((o) => o.type === "redact").length >= 1'), 'objeto redact criado na página 1');
      // área
      await btn('Marcar área', '.pdf-redact-seg button');
      await js('__pdf.ctx.goTo(0); true');
      await wait(300);
      await js('__pdf.ctx.addObj(0, { type: "redact", x: 60, y: 150, w: 260, h: 30, color: "#000000" }, { commit: true, select: false }); true');
      await js('document.querySelector(".pdf-redact-seg") && (document.querySelectorAll(".pdf-redact-seg button")[0].click())');
      await js(`document.querySelector('#toolPanel input[placeholder^="Texto sobre"]').value = 'REDIGIDO'; true`);
      await wait(900);
      await shot('5-redigir-marcas');
      check(await js('__pdf.doc.pages[0].objs.filter((o) => o.type === "redact").length') === 2, '2 marcas na página 1 (busca + área)');
      rm();
      check(await btn('Aplicar redação…'), 'aplicar redação');
      await until('!!document.querySelector(".dialog")');
      await shot('6-redigir-confirmar');
      check(await btn('Aplicar e salvar', '.dlg-foot button'), 'confirma aviso de permanência');
      for (let t = 0; t < 30000 && !fs.existsSync(out); t += 200) await wait(200);
      await wait(1000);
      const red = fs.readFileSync(out);
      const pdfR = await openJs(red);
      const t1 = await textOf(pdfR, 1); const t2 = await textOf(pdfR, 2); const t3 = await textOf(pdfR, 3);
      check(!/123\.456|CPF|Contrato|Maria/.test(t1), `página 1 sem o texto redigido: "${t1.slice(0, 60)}"`);
      check(t2.includes('joao@exemplo.com.br') && t3.includes('Texto comum'), 'páginas 2 e 3 mantêm o texto');
      const rawR = Buffer.from(red).toString('latin1');
      check(!rawR.includes('123.456.789-09') && !rawR.includes('123.456'), 'bytes do arquivo não contêm o CPF');
      await until('__pdf.ctx.S.loaded && !__pdf.ctx.S.dirty', 15000);
      await wait(600);
      await js('__pdf.ctx.closeTool(); __pdf.ctx.goTo(0); true');
      await wait(900);
      await shot('7-redigido');

      // ---------- Marca d'água e rodapé ----------
      await js('__pdf.ctx.openTool("watermark"); true');
      check(await until('!!document.querySelector(".pdf-watermark-tabs")'), 'painel Marca d\'água aberto');
      await js(`(() => { const c = document.querySelector('#toolPanel input[type=checkbox]'); c.checked = true; c.dispatchEvent(new Event('change')); return true; })()`);
      await wait(300);
      check(await until('document.querySelectorAll(".pdf-watermark-layer").length >= 1'), 'pré-visualização desenhada nas páginas');
      await shot('8-marca');
      await btn('Cabeçalho e rodapé', '.pdf-watermark-tabs button');
      await wait(200);
      await js(`(() => { const i = document.querySelectorAll('.pdf-watermark-hf input')[4]; i.value = 'Página <<page>> de <<total>>'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await wait(300);
      check(await js('[...document.querySelectorAll(".pdf-watermark-layer")].some((l) => /Página \\d de 3/.test(l.textContent))'), 'pré-visualização do rodapé com tokens resolvidos');
      await shot('9-rodape');
      await btn('Numeração', '.pdf-watermark-tabs button');
      await wait(200);
      await shot('10-numeracao');
      await btn('Cabeçalho e rodapé', '.pdf-watermark-tabs button');
      check(await btn('Aplicar ao documento'), 'aplicar');
      check(await js('!!__pdf.doc.decor && __pdf.doc.decor.footer.center === "Página <<page>> de <<total>>" && !!__pdf.doc.decor.watermark'), 'doc.decor definido');
      await js('__pdf.ctx.undo(); true');
      check(await js('!__pdf.doc.decor'), 'desfazer remove o decor');
      await js('__pdf.ctx.redo(); true');
      check(await js('!!__pdf.doc.decor'), 'refazer restaura o decor');
      await wait(300);
      rm();
      await js('__pdf.ctx.save({ saveAs: true }).then(() => 1); true');
      for (let t = 0; t < 20000 && !fs.existsSync(out); t += 200) await wait(200);
      await wait(1000);
      const wmk = await openJs(fs.readFileSync(out));
      for (let n = 1; n <= 3; n++) { const t = await textOf(wmk, n); check(t.includes(`Página ${n} de 3`) && t.includes('CONFIDENCIAL'), `p.${n}: rodapé e marca d'água no arquivo salvo`); }
      check((await textOf(wmk, 2)).includes('joao@exemplo.com.br'), 'texto original da página 2 preservado');
      await js('__pdf.ctx.closeTool(); true');
      await wait(500);
      await shot('11-final');

      const ignorable = consoleErr.filter((m) => !/Autofill|DevTools|Electron Security Warning/i.test(m));
      check(!ignorable.length, `sem erros no console${ignorable.length ? `: ${ignorable.slice(0, 5).join(' || ')}` : ''}`);
    } catch (e) { errors.push(`exceção: ${e.stack || e.message}`); }
    if (errors.length) { console.error(`FALHOU:\n- ${errors.join('\n- ')}`); app.exit(1); } else { console.log('PASSOU: ferramentas proteger/redigir/marca d\'água'); app.exit(0); }
  });
};
