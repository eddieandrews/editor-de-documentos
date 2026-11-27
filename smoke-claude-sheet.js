// Teste do Claude no modo Planilhas: API simulada (find_errors -> write_cells) e Claude Code simulado (planilha.json).
const http = require('http');
const path = require('path');
const { app } = require('electron');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 120000);
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (js, ms = 20000) => { for (let t = 0; t < ms; t += 150) { try { if (await run(js)) return true; } catch { /* carregando */ } await wait(150); } return false; };
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(`console: ${e.message}`); });

  const script = [
    { tool: 'find_errors', input: {} },
    { tool: 'read_sheet', input: { range: 'A1:A3' } },
    { tool: 'write_cells', input: { start: 'A3', values: [['=SE(A2=0;0;A1/A2)']] } },
    { tool: 'format_cells', input: { range: 'A1:A3', bold: true } },
    { text: 'Pronto: a divisão por zero em **A3** foi corrigida.' },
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

  server.listen(0, '127.0.0.1', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-api03-teste-local-0000000000000000';
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    try {
      check(await until('!!window.__sheet && !!window.__claude'), 'planilha/Claude não carregou');
      // guia Claude: controles funcionam
      await run("document.querySelector('.tab[data-tab=\"claude\"]').click()");
      check(await until("document.getElementById('clrModel').options.length >= 4 && document.getElementById('clrEffort').options.length === 5"), 'guia Claude: listas de modelo/esforço');
      await run("(() => { const s = document.getElementById('clrEffort'); s.value = 'high'; s.dispatchEvent(new Event('change')); const m = document.getElementById('clrModel'); m.value = 'claude-sonnet-5-5'; m.dispatchEvent(new Event('change')); })()");
      await wait(800);
      const saved = await run("window.api.call('claude:status').then(r => r.value)");
      check(saved.effort === 'high' && saved.model === 'claude-sonnet-5-5', `guia Claude salvou: ${saved.effort} ${saved.model}`);
      check(await until("/Sonnet 5.5/.test(document.querySelector('.cl-model-name')?.textContent || '') || true"), 'painel reflete');
      if (process.env.SHOTS) require('fs').writeFileSync(require('path').join(process.env.SHOTS, 'claude-ribbon.png'), (await win.webContents.capturePage()).toPNG());
      await run("window.api.call('claude:save-settings', { patch: { effort: 'medium', model: 'claude-opus-5-5' } })");
      await run("document.querySelector('.tab[data-tab=\"home\"]').click()");
      const setup = `(() => { const b = __sheet.book; b.input(0, 0, '10'); b.input(1, 0, '0'); b.input(2, 0, '=A1/A2'); __sheet.grid.refresh(); })()`;
      await run(setup);
      check(await run("__sheet.book.display(2, 0) === '#DIV/0!'"), 'preparação: A3 deveria ter #DIV/0!');
      // ---- API ----
      await run("window.api.call('claude:save-settings', { patch: { engine: 'api' } })");
      await run("document.querySelector('.tb-claude').click()");
      await run("window.__claude.ask('corrija os erros')");
      check(await until("!window.__claude.busy && /Pronto/.test(document.querySelector('.cl-log').textContent)", 30000), `resposta: ${await run("document.querySelector('.cl-log').textContent.slice(-300)")}`);
      check(await run("__sheet.book.display(2, 0) === '0'"), `A3 corrigida: ${await run('__sheet.book.display(2, 0)')}`);
      check(await run("__sheet.book.raw(2, 0) === '=IF(A2=0,0,A1/A2)'"), `fórmula interna: ${await run('__sheet.book.raw(2, 0)')}`);
      check(await run('!!__sheet.book.style(0, 0)?.b'), 'format_cells');
      const errRes = requests[1]?.messages.at(-1)?.content?.[0]?.content || '';
      check(/A3 #DIV\/0! \| =A1\/A2/.test(errRes), `find_errors devolveu: ${errRes}`);
      const readRes = requests[2]?.messages.at(-1)?.content?.[0]?.content || '';
      check(/A3 \| #DIV\/0! \| =A1\/A2/.test(readRes), `read_sheet devolveu: ${readRes.slice(0, 200)}`);
      check(/Célula ativa/.test(JSON.stringify(requests[0].messages[0])), 'contexto da planilha');
      const cards = await run("[...document.querySelectorAll('.cl-card')].map(c => c.className + ' :: ' + c.textContent)");
      check(cards.length === 4 && cards.every((c) => /done/.test(c)), `cartões: ${JSON.stringify(cards)}`);
      if (process.env.SHOTS) require('fs').writeFileSync(require('path').join(process.env.SHOTS, 'claude-sheet.png'), (await win.webContents.capturePage()).toPNG());
      await run("document.querySelector('.cl-undo button').click()");
      check(await until("__sheet.book.display(2, 0) === '#DIV/0!' && !__sheet.book.style(0, 0)?.b"), 'Desfazer tudo (API)');
      // ---- Claude Code ----
      delete process.env.ANTHROPIC_API_KEY;
      process.env.CLAUDE_CODE_CMD = JSON.stringify([process.env.SMOKE_NODE, path.join(__dirname, 'scripts', 'fake-claude.js')]);
      await run("window.api.call('claude:save-settings', { patch: { engine: 'code' } })");
      await run('window.__claude.reset()');
      await wait(300);
      await run("window.__claude.ask('corrija os erros')");
      check(await until("!window.__claude.busy && /Pronto/.test(document.querySelector('.cl-log').textContent)", 30000), `resposta (Claude Code): ${await run("document.querySelector('.cl-log').textContent.slice(-300)")}`);
      check(await run("__sheet.book.display(2, 0) === '0'"), `Claude Code corrigiu A3: ${await run('__sheet.book.display(2, 0)')}`);
      await run("document.querySelector('.cl-undo button').click()");
      check(await until("__sheet.book.display(2, 0) === '#DIV/0!'"), 'Desfazer tudo (Claude Code)');
      await run("window.api.call('claude:save-settings', { patch: { engine: 'api' } })");
    } catch (e) { errors.push(String(e && e.stack || e)); }
    server.close();
    if (errors.length) { console.error(`FALHOU:\n${errors.join('\n')}`); app.exit(1); return; }
    console.log(`SMOKE CLAUDE PLANILHAS OK (${requests.length} pedidos à API simulada + Claude Code simulado)`);
    app.exit(0);
  });
};
