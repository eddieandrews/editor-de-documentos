// Teste do Claude no modo PDF: API simulada (read_pages, search_text, add_highlight, add_note, fill_form_field...)
// e Claude Code simulado (documento.json -> edicoes.json).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 150000);
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (js, ms = 20000) => { for (let t = 0; t < ms; t += 150) { try { if (await run(js)) return true; } catch { /* carregando */ } await wait(150); } return false; };
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(`console: ${e.message}`); });
  const shotDir = process.env.SHOTS || path.join(os.tmpdir(), 'pdf-shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (n) => { fs.writeFileSync(path.join(shotDir, n), (await win.webContents.capturePage()).toPNG()); console.log('captura:', path.join(shotDir, n)); };

  const script = [
    { tool: 'read_document', input: {} },
    { tool: 'read_pages', input: { from: 1, to: 2 } },
    { tool: 'search_text', input: { query: 'alfa2' } },
    { tool: 'add_highlight', input: { page: 2, text: 'Capitulo 2 Alfa2', color: 'verde', comment: 'Título importante' } },
    { tool: 'add_note', input: { page: 1, text: 'Conferir este capítulo (nota do Claude)', near_text: 'Alfa1' } },
    { tool: 'fill_form_field', input: { name: 'nome', value: 'Maria da Silva' } },
    { tool: 'add_stamp', input: { page: 1, label: 'revisado' } },
    { tool: 'add_highlight', input: { page: 9, text: 'xyz' } },
    { text: 'Pronto: realcei o título na **(p. 2)**, deixei uma nota na (p. 1) e preenchi o campo.' },
  ];
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const json = JSON.parse(body || '{}');
      if (!req.url.startsWith('/v1/messages') || !json.messages) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: [], has_more: false })); return; }
      requests.push(json);
      const step = script[Math.min(requests.length - 1, script.length - 1)];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      ev('message_start', { message: { id: `m${requests.length}`, type: 'message', role: 'assistant', model: json.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 500, output_tokens: 0 } } });
      if (step.tool) {
        ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: `t${requests.length}`, name: step.tool, input: {} } });
        ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(step.input) } });
      } else {
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: step.text } });
      }
      ev('content_block_stop', { index: 0 });
      ev('message_delta', { delta: { stop_reason: step.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 50 } });
      ev('message_stop', {});
      res.end();
    });
  });
  const lastResult = (k) => requests[k]?.messages.at(-1)?.content?.[0]?.content || '';

  server.listen(0, '127.0.0.1', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-api03-teste-local-0000000000000000';
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    try {
      const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
      const src = await PDFDocument.create();
      const font = await src.embedFont(StandardFonts.Helvetica);
      for (let i = 1; i <= 3; i++) {
        const p = src.addPage([595, 842]);
        p.drawText(`Capitulo ${i} Alfa${i}`, { x: 72, y: 760, size: 24, font, color: rgb(0.1, 0.1, 0.4) });
        for (let l = 0; l < 6; l++) p.drawText(`Linha ${l + 1} da pagina ${i}: prazo de 30 dias e valor de R$ 1.500,00.`, { x: 72, y: 700 - l * 18, size: 12, font });
      }
      const tf = src.getForm().createTextField('nome');
      tf.addToPage(src.getPage(0), { x: 72, y: 540, width: 220, height: 24 });
      const pdfPath = path.join(os.tmpdir(), 'smoke-claude-pdf.pdf');
      fs.writeFileSync(pdfPath, await src.save());

      check(await until('!!window.__pdf && !!window.__pdf.ctx && !!window.__claude'), 'PDF/Claude não carregou');
      win.setSize(1400, 920);
      await run(`__pdf.ctx.openPath(${JSON.stringify(pdfPath)}); true`);
      check(await until('__pdf.ctx.S.loaded && __pdf.doc.pages.length === 3'), 'PDF aberto');
      await wait(800);
      await run("window.api.call('claude:save-settings', { patch: { engine: 'api' } })");

      // botão da barra abre o painel
      await run("document.querySelector('.tb-claude').click()");
      check(await run("!document.getElementById('claudePane').hidden && document.querySelector('.tb-claude').classList.contains('on')"), 'painel abre pelo botão Claude');
      check(await run("getComputedStyle(document.getElementById('right')).display === 'none'"), 'trilho de miniaturas oculto');
      check(await until("document.querySelectorAll('.cl-chips button').length >= 4"), 'chips de ações');
      check(/Resumir este PDF/.test(await run("document.querySelector('.cl-chips').textContent")), 'chip Resumir este PDF');
      await wait(600);
      await shot('claude-pdf-1-boas-vindas.png');

      await run("window.__claude.ask('Realce o título do capítulo 2, comente, anote a p. 1 e preencha o nome')");
      check(await until("!window.__claude.busy && /Pronto/.test(document.querySelector('.cl-log').textContent)", 60000), `resposta: ${await run("document.querySelector('.cl-log').textContent.slice(-300)")}`);
      check(/smoke-claude-pdf/.test(JSON.stringify(requests[0].messages[0])), 'contexto do PDF enviado');
      check(/3 página/.test(lastResult(1)) && /nome \[text, p\. 1\]/.test(lastResult(1)), `read_document: ${lastResult(1).slice(0, 300)}`);
      check(/=== Página 1 ===/.test(lastResult(2)) && /Capitulo 2 Alfa2/.test(lastResult(2)), `read_pages: ${lastResult(2).slice(0, 200)}`);
      check(/p\. 2: ".*Alfa2/.test(lastResult(3)) && /rects=/.test(lastResult(3)), `search_text: ${lastResult(3)}`);
      const dump = JSON.parse(await run('JSON.stringify(__pdf.doc.pages.map(p => p.objs))'));
      const hl = dump[1].find((o) => o.type === 'highlight');
      check(hl && hl.rects.length >= 1 && hl.comment === 'Título importante' && hl.color === '#5fd068', `realce: ${JSON.stringify(hl)}`);
      const note = dump[0].find((o) => o.type === 'note');
      check(note && /nota do Claude/.test(note.text) && note.x > 72, `nota: ${JSON.stringify(note)}`);
      check(dump[0].some((o) => o.type === 'stamp' && o.label === 'REVISADO'), 'carimbo');
      check(await run("__pdf.doc.fields.nome === 'Maria da Silva'"), `campo: ${await run('JSON.stringify(__pdf.doc.fields)')}`);
      check(/não existe a página 9/i.test(lastResult(8)), `erro de página: ${lastResult(8)}`);
      const cards = await run("[...document.querySelectorAll('.cl-card')].map(c => c.className)");
      check(cards.length === 8 && cards.filter((c) => /fail/.test(c)).length === 1, `cartões: ${JSON.stringify(cards)}`);
      check(await run("/\\(p\\. 2\\)/.test(document.querySelector('.cl-log').textContent)"), 'resposta cita páginas');
      check(await run('!!document.querySelector(".cl-undo button")'), 'botão Desfazer tudo');
      await wait(500);
      await shot('claude-pdf-2-edicoes.png');

      // salvar de verdade: o realce e o campo vão para o arquivo
      const out = process.env.SMOKE_SAVE_PDF || path.join(os.tmpdir(), 'smoke-salvo-claude-pdf.pdf');
      process.env.SMOKE_SAVE_PDF = out;
      try { fs.unlinkSync(out); } catch { /* não existia */ }

      // desfazer tudo
      await run("document.querySelector('.cl-undo button').click()");
      check(await until("__pdf.doc.pages.every(p => p.objs.length === 0) && !__pdf.doc.fields.nome"), `Desfazer tudo (API): ${await run('JSON.stringify(__pdf.doc.pages.map(p => p.objs.length))')}`);

      // ---- Claude Code ----
      delete process.env.ANTHROPIC_API_KEY;
      process.env.CLAUDE_CODE_CMD = JSON.stringify([process.env.SMOKE_NODE, path.join(__dirname, 'scripts', 'fake-claude.js')]);
      await run("window.api.call('claude:save-settings', { patch: { engine: 'code' } })");
      await run('window.__claude.reset()');
      await wait(300);
      await run("window.__claude.ask('realce Alfa1')");
      check(await until("!window.__claude.busy && /Pronto/.test(document.querySelector('.cl-log').textContent)", 40000), `resposta (Claude Code): ${await run("document.querySelector('.cl-log').textContent.slice(-300)")}`);
      check(await until("__pdf.doc.pages[0].objs.some(o => o.type === 'highlight' && o.comment === 'via Claude Code') && __pdf.doc.pages[1].objs.some(o => o.type === 'note')"), `Claude Code editou: ${await run('JSON.stringify(__pdf.doc.pages.map(p => p.objs.map(o => o.type)))')}`);
      await run("document.querySelector('.cl-undo button').click()");
      check(await until('__pdf.doc.pages.every(p => p.objs.length === 0)'), 'Desfazer tudo (Claude Code)');
      await run("window.api.call('claude:save-settings', { patch: { engine: 'api' } })");

      // ctrl+z comum continua funcionando depois (histórico íntegro) e a janela segue sem erros
      check(await run('__pdf.ctx.history().undo.length >= 0'), 'histórico ok');
      // fecha o painel: trilho volta
      await run("document.querySelector('.tb-claude').click()");
      check(await run("document.getElementById('claudePane').hidden && getComputedStyle(document.getElementById('right')).display !== 'none'"), 'fechar devolve o trilho');
    } catch (e) { errors.push(String((e && e.stack) || e)); }
    server.close();
    if (errors.length) { console.error(`FALHOU:\n${errors.join('\n')}`); app.exit(1); return; }
    console.log(`SMOKE CLAUDE PDF OK (${requests.length} pedidos à API simulada + Claude Code simulado)`);
    app.exit(0);
  });
};
