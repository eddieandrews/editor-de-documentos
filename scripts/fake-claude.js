// Claude Code de mentira para os testes: imita a saída "stream-json" do modo -p e faz uma edição de verdade.
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro', email: 'teste@exemplo.com' }));
  process.exit(0);
}
let prompt = '';
process.stdin.on('data', (b) => (prompt += b));
process.stdin.on('end', () => {
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
  const sid = 'sess-teste-1';
  out({ type: 'system', subtype: 'init', session_id: sid, model: 'claude-opus-5-5', cwd: process.cwd() });
  if (fs.existsSync('planilha.json')) {
    // planilha: corrige a divisão por zero de A3
    const data = JSON.parse(fs.readFileSync('planilha.json', 'utf8'));
    const first = Object.keys(data.planilhas)[0];
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: path.resolve('planilha.json') } }] } });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
    data.planilhas[first].A3 = '=SE(A2=0;0;A1/A2)';
    fs.writeFileSync('planilha.json', JSON.stringify(data));
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: path.resolve('planilha.json') } }] } });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'ok' }] } });
    out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } });
    out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `Pronto: corrigi A3 (${data.erros.length} erro encontrado).` } } });
    out({ type: 'result', subtype: 'success', is_error: false, result: 'Pronto', session_id: sid, total_cost_usd: 0, usage: {} });
    return;
  }
  if (fs.existsSync('documento.json')) {
    // PDF: realça "Alfa1" na página 1 e comenta
    const d = JSON.parse(fs.readFileSync('documento.json', 'utf8'));
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: path.resolve('documento.json') } }] } });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
    fs.writeFileSync('edicoes.json', JSON.stringify({ edicoes: [{ acao: 'add_highlight', page: 1, text: 'Alfa1', comment: 'via Claude Code' }, { acao: 'add_note', page: 2, text: 'Nota do Claude Code' }] }));
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: path.resolve('edicoes.json') } }] } });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'ok' }] } });
    out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } });
    out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `Pronto: ${d.paginas_total} páginas lidas, 2 edições (p. 1).` } } });
    out({ type: 'result', subtype: 'success', is_error: false, result: 'Pronto', session_id: sid, total_cost_usd: 0, usage: {} });
    return;
  }
  const isWord = fs.existsSync('documento.html');
  const file = isWord ? 'documento.html' : 'main.tex';
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: path.resolve(file) } }] } });
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
  const text = fs.readFileSync(file, 'utf8');
  const next = isWord ? text.replace(/gato/g, 'cachorro') : text.replace('\\begin{document}', '\\begin{document}\nOlá do Claude Code.');
  fs.writeFileSync(file, next);
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: path.resolve(file), old_string: 'x', new_string: 'y' } }] } });
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'ok' }] } });
  const ok = /--resume/.test(args.join(' ')) ? ' (sessão retomada)' : '';
  out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } });
  for (const w of `Pronto: editei ${file}${ok}. Recebi ${prompt.includes('contexto_do_editor') ? 'o contexto' : 'sem contexto'}.`.split(' ')) {
    out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `${w} ` } } });
  }
  out({ type: 'result', subtype: 'success', is_error: false, result: 'Pronto', session_id: sid, total_cost_usd: 0.01, usage: {} });
});
