// Teste do Claude com uma API simulada (servidor local que responde como a API da Anthropic em streaming).
// Exercita o laço de ferramentas de verdade: o SDK, o processo principal, o painel e as edições no documento.
const http = require('http');

module.exports = (win) => {
  console.log('smoke-claude iniciado', process.pid);
  const latex = process.env.SMOKE_MODE === 'claude-latex';
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  const { app } = require('electron');
  const fail = (m) => { console.error('FALHOU:', m); app.exit(1); };
  setTimeout(() => fail('timeout'), 90000);
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (js, ms = 15000) => { for (let t = 0; t < ms; t += 150) { if (await run(js)) return true; await wait(150); } return false; };
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(`console: ${e.message}`); });

  // roteiro: cada pedido recebe a próxima resposta
  const script = latex
    ? [
      { tool: 'read_file', input: { path: 'main.tex' } },
      { tool: 'edit_file', input: { path: 'main.tex', old_string: '\\begin{document}', new_string: '\\begin{document}\nOlá do Claude.' } },
      { tool: 'write_file', input: { path: 'capitulos/novo.tex', content: '\\section{Novo}\nTexto.' } },
      { text: 'Pronto: editei o main.tex e criei capitulos/novo.tex.' },
    ]
    : [
      { tool: 'read_document', input: {} },
      { tool: 'find_replace', input: { find: 'gato', replace: 'cachorro' } },
      { tool: 'insert_blocks', input: { after: 1, html: '<h2>Seção nova</h2><p>Parágrafo do <strong>Claude</strong>.</p>' } },
      { text: 'Pronto: troquei **2 ocorrências** e inseri uma seção.' },
    ];
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (!req.url.startsWith('/v1/messages')) { res.writeHead(404); res.end('{}'); return; }
      const json = JSON.parse(body);
      requests.push({ body: json, beta: req.headers['anthropic-beta'] || '' });
      const step = script[Math.min(requests.length - 1, script.length - 1)];
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      ev('message_start', { message: { id: `msg_${requests.length}`, type: 'message', role: 'assistant', model: json.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });
      ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } });
      ev('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: 'Vou fazer a mudança pedida.' } });
      ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'sig' } });
      ev('content_block_stop', { index: 0 });
      if (step.tool) {
        ev('content_block_start', { index: 1, content_block: { type: 'tool_use', id: `toolu_${requests.length}`, name: step.tool, input: {} } });
        const s = JSON.stringify(step.input);
        for (let i = 0; i < s.length; i += 7) ev('content_block_delta', { index: 1, delta: { type: 'input_json_delta', partial_json: s.slice(i, i + 7) } });
        ev('content_block_stop', { index: 1 });
      } else {
        ev('content_block_start', { index: 1, content_block: { type: 'text', text: '' } });
        for (const w of step.text.split(' ')) ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: `${w} ` } });
        ev('content_block_stop', { index: 1 });
      }
      ev('message_delta', { delta: { stop_reason: step.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 200 } });
      ev('message_stop', {});
      res.end();
    });
  });

  server.listen(0, '127.0.0.1', async () => {
    if (process.env.SMOKE_CLAUDE_CODE) {
      delete process.env.ANTHROPIC_API_KEY;
      process.env.CLAUDE_CODE_CMD = JSON.stringify([process.env.SMOKE_NODE, require('path').join(__dirname, 'scripts', 'fake-claude.js')]);
      try {
        await until('document.readyState === "complete" && !!window.__claude', 20000) || fail('janela não carregou');
        await run("window.api.call('claude:save-settings', { patch: { engine: 'code' } })");
        if (latex) {
          await until('!!window.__latexOpen');
          const root = await run("window.api.call('latex:create', { template: 'blank', name: 'Teste Claude Code' }).then(r => r.value)");
          await run('window.__latexOpen(' + JSON.stringify(root) + ')');
          await until('window.__latex.editor.file === "main.tex"') || fail('main.tex não abriu');
          await run("document.querySelector('#backstage [data-act=\"closeBackstage\"]').click()");
        } else {
          await run("window.__editor.commands.setContent('<p>O gato subiu.</p><p><strong>O gato</strong> desceu.</p>')");
        }
        await run("document.querySelector('.tb-claude').click()");
        check(await until("/Claude Code/.test(document.querySelector('.cl-model-name').textContent)"), 'motor Claude Code não aparece no topo');
        await run("window.__claude.ask('troque')");
        check(await until("!window.__claude.busy && /Pronto/.test(document.querySelector('.cl-log').textContent)", 30000), 'resposta do Claude Code: ' + await run("document.querySelector('.cl-log').textContent.slice(-400)"));
        check(await run("/o contexto/.test(document.querySelector('.cl-log').textContent)"), 'contexto não enviado');
        const cards = await run("[...document.querySelectorAll('.cl-card')].map(c => c.className + ' :: ' + c.textContent)");
        check(cards.length === 2 && cards.every((c) => /done/.test(c)) && /Editando/.test(cards[1]), 'cartões: ' + JSON.stringify(cards));
        if (latex) check(await until("window.__latex.editor.text().includes('Olá do Claude Code.')"), 'edição do Claude Code não apareceu no editor');
        else {
          const t = await run('window.__editor.getText()');
          check((t.match(/cachorro/g) || []).length === 2 && await run("!!document.querySelector('.ProseMirror strong')"), 'documento não voltou editado: ' + t);
        }
        check(await run("!!document.querySelector('.cl-undo button')"), 'sem botão desfazer');
        if (process.env.SHOTS) require('fs').writeFileSync(require('path').join(process.env.SHOTS, 'claude-code-' + (latex ? 'latex' : 'word') + '.png'), (await win.webContents.capturePage()).toPNG());
        // segunda pergunta retoma a sessão
        await run("window.__claude.ask('de novo')");
        check(await until("!window.__claude.busy && /sessão retomada/.test(document.querySelector('.cl-log').textContent)", 30000), 'sessão não retomada');
        // desfazer a primeira resposta
        await run("document.querySelector('.cl-undo button').click()");
        if (latex) check(await until("!window.__latex.editor.text().includes('Olá do Claude Code.')"), 'desfazer no LaTeX');
        else check(await until("/gato/.test(window.__editor.getText())"), 'desfazer no Documentos');
      } catch (e) { errors.push(String(e && e.stack || e)); }
      await run("window.api.call('claude:save-settings', { patch: { engine: 'api' } })");
      server.close();
      if (errors.length) { console.error('FALHOU: ' + errors.join(' | ')); app.exit(1); return; }
      console.log('SMOKE CLAUDE CODE ' + (latex ? 'LATEX' : 'WORD') + ' OK');
      app.exit(0); return;
    }
    if (process.env.SMOKE_CLAUDE_SETUP) {
      delete process.env.ANTHROPIC_API_KEY;
      await until('document.readyState === "complete" && !!window.__claude', 20000);
      await run("document.querySelector('.tb-claude').click()");
      process.env.CLAUDE_CODE_CMD = JSON.stringify([process.env.SMOKE_NODE, require('path').join(__dirname, 'scripts', 'fake-claude.js')]);
      const ok = await until("!!document.querySelector('.cl-use-code') && !!document.querySelector('.cl-key')");
      if (process.env.SHOTS) require('fs').writeFileSync(require('path').join(process.env.SHOTS, 'claude-login.png'), (await win.webContents.capturePage()).toPNG());
      const html = await run("document.querySelector('.cl-setup').innerHTML");
      const links = /href="https:\/\/claude\.ai\/login"/.test(html) && /href="https:\/\/console\.anthropic\.com\/settings\/keys"/.test(html) && !/platform\.claude\.com/.test(html);
      await run("document.querySelector('.cl-use-code').click()");
      const key = await until("/Claude Code/.test(document.querySelector('.cl-model-name').textContent)");
      const cc = await run("window.api.call('claude:cc-status').then(r => r.value)");
      const logged = cc && cc.loggedIn && cc.email === 'teste@exemplo.com';
      await run("window.api.call('claude:save-settings', { patch: { engine: 'api' } })");
      if (!links || !logged) { console.error('FALHOU: links=' + links + ' logged=' + JSON.stringify(cc)); server.close(); app.exit(1); return; }
      console.log(ok && key ? 'SMOKE CLAUDE LOGIN OK' : 'FALHOU: tela de login');
      server.close(); app.exit(ok && key ? 0 : 1); return;
    }
    process.env.ANTHROPIC_API_KEY = 'sk-ant-api03-teste-local-0000000000000000';
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    try {
      await until('document.readyState === "complete" && !!window.__claude', 20000) || fail('janela não carregou');
      if (latex) {
        await until('!!window.__latexOpen');
        const root = await run(`window.api.call('latex:create', { template: 'blank', name: 'Teste Claude' }).then(r => r.value)`);
        check(root, 'projeto não criado');
        await run(`window.__latexOpen(${JSON.stringify(root)})`);
        await until('window.__latex.editor.file === "main.tex"') || fail('main.tex não abriu');
        await run(`document.querySelector('#backstage [data-act="closeBackstage"]').click()`);
      } else {
        await run(`window.__editor.commands.setContent('<p>O gato subiu.</p><p>O gato desceu.</p>')`);
      }
      const st = await run(`window.api.call('claude:status', { recheck: true }).then(r => r.value)`);
      check(st.canLogin === true && st.keySource === 'env' && st.profile && typeof st.profile.signedIn === 'boolean', 'status do login: ' + JSON.stringify({ canLogin: st.canLogin, keySource: st.keySource, profile: st.profile }));
      // painel abre pela barra de título
      await run(`document.querySelector('.tb-claude').click()`);
      check(await run(`!document.getElementById('claudePane').hidden`), 'painel não abriu');
      check(await until(`/Opus 5.5/.test(document.querySelector('.cl-model-name').textContent)`), 'modelo padrão não aparece');
      await run(`window.__evs = []; window.api.onClaude(e => window.__evs.push(e.type)); window.__claude.ask('faça a mudança')`);
      check(await until(`!window.__claude.busy && /Pronto/.test(document.querySelector('.cl-log').textContent)`, 30000), 'resposta final não chegou: ' + await run(`window.__claude.busy + ' | ' + window.__evs.join(',')`));
      const cards = await run(`[...document.querySelectorAll('.cl-card')].map(c => c.className + ' :: ' + c.textContent)`);
      check(cards.length === 3 && cards.every((c) => /done/.test(c)), `cartões de ferramenta: ${JSON.stringify(cards)}`);
      check(await run(`!!document.querySelector('.cl-think')`), 'raciocínio não mostrado');
      check(await run(`[...document.querySelectorAll('.cl-text')].some(t => /Pronto/.test(t.textContent) && (t.querySelector('b') || /editei/.test(t.textContent)))`), 'markdown da resposta: ' + await run(`[...document.querySelectorAll('.cl-text')].map(t => t.innerHTML).join(' || ')`));
      if (latex) {
        check(await run(`window.__latex.editor.text().includes('Olá do Claude.')`), 'edit_file não aplicou no editor');
        check(await run(`window.__latex.tree.some(f => f.path === 'capitulos/novo.tex')`), 'write_file não criou o arquivo');
      } else {
        const text = await run('window.__editor.getText()');
        check((text.match(/cachorro/g) || []).length === 2 && !/gato/.test(text), `find_replace: ${text}`);
        check(await run(`!!document.querySelector('.ProseMirror h2')`), 'insert_blocks não inseriu o título');
      }
      // tool_result voltou para a API com o conteúdo lido
      const second = requests[1]?.body.messages.at(-1);
      check(second?.role === 'user' && second.content[0].type === 'tool_result' && /gato|documentclass/.test(second.content[0].content), 'tool_result de leitura');
      const first = requests[0].body;
      check(first.tools.every((t) => t.eager_input_streaming === true), 'eager_input_streaming');
      check(first.thinking?.type === 'adaptive' && first.output_config?.effort === 'medium', 'thinking/effort');
      check(first.fallbacks === 'default' && /server-side-fallback-2026-07-01/.test(requests[0].beta), 'fallbacks');
      check(first.cache_control?.type === 'ephemeral', 'cache');
      check(/contexto_do_editor/.test(JSON.stringify(first.messages[0])), 'contexto do editor');
      check(await run(`/US\\$/.test(document.querySelector('.cl-cost').textContent)`), 'custo');
      if (process.env.SHOTS) require('fs').writeFileSync(require('path').join(process.env.SHOTS, `claude-${latex ? 'latex' : 'word'}.png`), (await win.webContents.capturePage()).toPNG());
      // desfazer tudo
      await run(`document.querySelector('.cl-undo button').click()`);
      if (latex) {
        check(await until(`!window.__latex.editor.text().includes('Olá do Claude.') && !window.__latex.tree.some(f => f.path === 'capitulos/novo.tex')`), 'desfazer no LaTeX');
      } else {
        check(await until(`/gato/.test(window.__editor.getText()) && !document.querySelector('.ProseMirror h2')`), 'desfazer no Documentos');
      }
      // configurações abrem e fecham
      await run(`window.__claude.settings()`);
      check(await until(`!!document.querySelector('.cl-settings input[name=clModel]')`), 'configurações não abriram');
      check(await run(`document.querySelectorAll('.cl-settings input[name=clModel]').length === 4`), 'lista de modelos');
      await run(`document.querySelector('.dialog .x').click()`);
      // nova conversa
      await run(`window.__claude.reset()`);
      check(await until(`!!document.querySelector('.cl-welcome')`), 'nova conversa');
    } catch (e) {
      errors.push(String(e && e.stack || e));
    }
    server.close();
    if (errors.length) { console.error('FALHOU:\n' + errors.join('\n')); app.exit(1); return; }
    console.log(`SMOKE CLAUDE ${latex ? 'LATEX' : 'WORD'} OK (${requests.length} pedidos à API simulada)`);
    app.exit(0);
  });
};
