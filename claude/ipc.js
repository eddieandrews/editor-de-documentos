// Integração com o Claude (API da Anthropic): chave guardada com criptografia do Windows,
// escolha de modelo/esforço, conversa com streaming e o laço de ferramentas de edição.
// As ferramentas rodam na janela: o processo principal pede, a janela executa e devolve o resultado.
const { app, safeStorage, shell } = require('electron');
const { execFile, spawn } = require('child_process');
const net = require('net');
const fs = require('fs');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk').default;
const { TOOLS, PROMPTS } = require('./tools');
const codeEngine = require('./code');

// preço por milhão de tokens (entrada, saída) e leitura de cache relativa à entrada
const MODELS = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', blurb: 'Equilíbrio ideal entre qualidade e custo. Recomendado.', price: [4, 20], cacheRead: 0.1, fallback: true },
  { id: 'claude-fable-5-2', name: 'Claude Fable 5.2', blurb: 'O mais capaz: revisões longas e raciocínio difícil.', price: [8, 40], cacheRead: 0.025, fallback: true },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', blurb: 'Rápido e econômico para o dia a dia.', price: [2, 10], cacheRead: 0.1, fallback: true },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', blurb: 'O mais rápido e barato, para tarefas simples.', price: [0.1, 0.5], cacheRead: 0.1, fallback: false },
];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const DEFAULTS = { engine: 'api', model: 'claude-opus-5-5', effort: 'medium', showThinking: true, fallbacks: true, approve: false, maxTokens: 32000, instructions: { word: '', latex: '', sheet: '', slides: '', pdf: '' }, spent: 0 };
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

let quickImpl = null; // preenchido por register(): uso pontual (ex.: tradução na Biblioteca) sem conversa
module.exports = function register(ipcMain, getWin) {
  const dir = app.getPath('userData');
  const store = path.join(dir, 'claude.json');
  const keyFile = path.join(dir, 'claude-key.bin');
  const load = () => {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(store, 'utf8')); } catch { /* primeira vez */ }
    return { ...DEFAULTS, ...d, instructions: { ...DEFAULTS.instructions, ...(d.instructions || {}) } };
  };
  const save = (d) => fs.writeFileSync(store, JSON.stringify(d, null, 2));

  // ---------- chave da API ----------
  const savedKey = () => {
    try {
      if (!fs.existsSync(keyFile) || !safeStorage.isEncryptionAvailable()) return null;
      return safeStorage.decryptString(fs.readFileSync(keyFile)) || null;
    } catch { return null; }
  };
  // ---------- login com a conta da Anthropic (ferramenta oficial "ant", sem chave) ----------
  // O login fica no perfil padrão do Windows (%APPDATA%\Anthropic); o SDK o lê sozinho quando não há chave.
  const antName = process.platform === 'win32' ? 'ant.exe' : 'ant'; // no Linux só existe se o binário oficial foi incluído em bin/
  const antPath0 = app.isPackaged ? path.join(process.resourcesPath, 'bin', antName) : path.join(__dirname, '..', 'bin', antName);
  const antPath = process.env.SMOKE_CLAUDE_SETUP ? path.join(dir, 'sem-ant.exe') : antPath0; // teste: sem login da conta na máquina
  const antEnv = () => { const e = { ...process.env }; delete e.ANTHROPIC_API_KEY; delete e.ANTHROPIC_AUTH_TOKEN; return e; };
  const ant = (args) => new Promise((resolve) => {
    if (!fs.existsSync(antPath)) { resolve({ code: -1, out: '' }); return; }
    execFile(antPath, args, { env: antEnv(), windowsHide: true, timeout: 20000 }, (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, out: `${stdout}${stderr}` }));
  });
  let profile = { signedIn: false, account: '' };
  async function readProfile() {
    const r = await ant(['auth', 'status']);
    const block = (r.out.split(/\r?\n\s*\r?\n/).find((b) => /^Credentials\s*$/m.test(b)) || '');
    const signedIn = /\(active\)\s*\*\s*Profile \(user_oauth\)/.test(block);
    const email = (block.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [])[0] || '';
    profile = { signedIn, account: email };
    return profile;
  }
  let login = null; // processo de login em andamento

  const keySource = () => (savedKey() ? 'saved' : process.env.ANTHROPIC_API_KEY ? 'env' : profile.signedIn ? 'profile' : null);
  const apiKey = () => savedKey() || process.env.ANTHROPIC_API_KEY || null;
  const mask = (k) => (k ? `${k.slice(0, 10)}…${k.slice(-4)}` : '');
  let client = null;
  let clientKey = null;
  const getClient = () => {
    const key = apiKey();
    const id = key || (profile.signedIn ? 'profile' : null);
    if (!id) throw new Error('Entre com sua conta da Anthropic (ou configure uma chave) em Claude > Configurações.');
    if (!client || clientKey !== id) { client = key ? new Anthropic({ apiKey: key, maxRetries: 2 }) : new Anthropic({ maxRetries: 2 }); clientKey = id; }
    return client;
  };

  const handle = (ch, fn) => ipcMain.handle(ch, async (_e, arg) => {
    try { return { ok: true, value: await fn(arg || {}) }; } catch (e) { return { ok: false, error: friendly(e) }; }
  });
  const send = (conv, type, data = {}) => {
    const w = getWin();
    if (w && !w.isDestroyed()) w.webContents.send('claude-event', { conv, type, ...data });
  };

  let profileChecked = false;
  const status = async ({ recheck } = {}) => {
    if (recheck || !profileChecked) { await readProfile(); profileChecked = true; }
    const d = load();
    return { ...d, keySource: keySource(), keyMask: mask(apiKey()), profile, canLogin: fs.existsSync(antPath), loggingIn: !!login, canEncrypt: safeStorage.isEncryptionAvailable(), models: MODELS, efforts: EFFORTS };
  };
  quickImpl = {
    available: async () => { if (!profileChecked) { await readProfile(); profileChecked = true; } return !!keySource(); },
    ask: async ({ system, prompt, maxTokens = 1024 }) => {
      const r = await getClient().messages.create({ model: 'claude-haiku-5-5', max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] });
      return r.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    },
  };
  const freePort = () => new Promise((resolve, reject) => { const srv = net.createServer().listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); }); srv.on('error', reject); });
  // abre o navegador na página de login da Anthropic; o navegador volta para o app sozinho (localhost)
  handle('claude:login', async () => {
    if (login) throw new Error('Já existe um login em andamento. Termine no navegador ou cancele.');
    if (!fs.existsSync(antPath)) throw new Error('A ferramenta de login não foi encontrada nesta instalação.');
    const port = await freePort();
    return new Promise((resolve, reject) => {
      const p = spawn(antPath, ['auth', 'login', '--no-browser', '--callback-port', String(port), '--timeout', '10m'], { env: antEnv(), windowsHide: true });
      login = p;
      let out = '';
      let opened = false;
      const onData = (b) => {
        out += b.toString();
        const m = out.match(/https:\/\/platform\.claude\.com\/oauth\/authorize\?\S+/);
        if (m && !opened) { opened = true; shell.openExternal(m[0]); }
      };
      p.stdout.on('data', onData);
      p.stderr.on('data', onData);
      p.on('error', (e) => { login = null; reject(e); });
      p.on('close', async (code) => {
        const cancelled = p.cancelled;
        login = null;
        client = null;
        if (cancelled) { reject(new Error('Login cancelado.')); return; }
        if (code !== 0) {
          reject(new Error(/timed out/i.test(out) ? 'O tempo para entrar acabou. Tente de novo.' : `Não foi possível entrar: ${out.trim().split(/\r?\n/).pop() || `código ${code}`}`));
          return;
        }
        resolve(await status({ recheck: true }));
      });
    });
  });
  handle('claude:login-cancel', () => { if (login) { login.cancelled = true; login.kill(); } return true; });
  handle('claude:logout', async () => { await ant(['auth', 'logout']); client = null; return status({ recheck: true }); });
  handle('claude:status', status);
  // ---------- motor Claude Code (assinatura do claude.ai, pelo programa oficial instalado) ----------
  const cc = codeEngine();
  handle('claude:cc-status', () => cc.status());
  handle('claude:cc-login', () => cc.openLogin());
  handle('claude:cc-install', () => cc.install());
  handle('claude:cc-site', () => cc.openSite());
  handle('claude:cc-logout', async () => { await cc.logout(); return cc.status(); });
  handle('claude:cc-restore', ({ turn }) => cc.restore(turn));
  handle('claude:set-key', async ({ key }) => {
    key = String(key || '').trim();
    if (!/^sk-ant-[\w-]{20,}$/.test(key)) throw new Error('Essa não parece uma chave da API da Anthropic (começa com "sk-ant-").');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('A criptografia do Windows não está disponível; defina a variável de ambiente ANTHROPIC_API_KEY.');
    // confere a chave antes de guardar
    const test = new Anthropic({ apiKey: key, maxRetries: 1 });
    await test.models.list({ limit: 1 });
    fs.writeFileSync(keyFile, safeStorage.encryptString(key));
    client = null;
    return status({ recheck: true });
  });
  handle('claude:clear-key', () => { fs.rmSync(keyFile, { force: true }); client = null; return status({ recheck: true }); });
  handle('claude:save-settings', ({ patch }) => {
    const d = load();
    const next = { ...d, ...patch, instructions: { ...d.instructions, ...(patch.instructions || {}) } };
    if (!EFFORTS.includes(next.effort)) next.effort = 'medium';
    next.maxTokens = Math.max(1024, Math.min(128000, Number(next.maxTokens) || DEFAULTS.maxTokens));
    save(next);
    return status();
  });
  // modelos disponíveis para a conta (lista ao vivo da API), unidos à lista conhecida
  handle('claude:models', async () => {
    const live = [];
    for await (const m of getClient().models.list({ limit: 100 })) live.push({ id: m.id, name: m.display_name || m.id });
    const known = new Set(MODELS.map((m) => m.id));
    return [...MODELS.map((m) => ({ ...m, available: live.some((l) => l.id === m.id) })), ...live.filter((l) => !known.has(l.id) && /^claude-/.test(l.id)).map((l) => ({ ...l, blurb: 'Outro modelo disponível na sua conta.', price: null, available: true }))];
  });
  handle('claude:test', async () => {
    const r = await getClient().messages.create({ model: load().model, max_tokens: 64, messages: [{ role: 'user', content: 'Responda apenas: OK' }] });
    return { model: r.model, text: r.content.filter((b) => b.type === 'text').map((b) => b.text).join('') };
  });

  // ---------- conversa ----------
  const convs = new Map(); // id -> { messages, controller, waits }
  const pendingTools = new Map(); // tool_use_id -> resolve
  ipcMain.handle('claude:tool-result', (_e, { id, result }) => { const r = pendingTools.get(id); if (r) { pendingTools.delete(id); r(result); } return true; });
  handle('claude:reset', ({ conv }) => { stop(conv); convs.delete(conv); return true; });
  handle('claude:stop', ({ conv }) => { stop(conv); return true; });
  function stop(conv) {
    const c = convs.get(conv);
    if (!c) return;
    c.controller?.abort();
    for (const id of c.waits) { const r = pendingTools.get(id); if (r) { pendingTools.delete(id); r({ error: 'Interrompido pelo usuário.' }); } }
  }

  handle('claude:send', async ({ conv, mode, text, context, images, payload }) => {
    if (!PROMPTS[mode]) throw new Error('modo inválido');
    const c = convs.get(conv) || { messages: [], waits: new Set() };
    convs.set(conv, c);
    if (c.busy) throw new Error('O Claude ainda está respondendo.');
    const s = load();
    if (s.engine === 'code') {
      c.busy = true;
      c.controller = new AbortController();
      try {
        const r = await cc.ask({ conv, mode, text: String(text || ''), context, payload, settings: s, session: c.session, signal: c.controller.signal, send: (type, data) => send(conv, type, data), instructions: s.instructions[mode]?.trim() });
        if (r.sessionId) c.session = r.sessionId;
        return { ...r, engine: 'code', usage: { cost: 0, subscription: true } };
      } catch (e) {
        if (e.ccLogin) throw new Error(`CCLOGIN:${e.message}`);
        throw e;
      } finally {
        c.busy = false;
        send(conv, 'done');
      }
    }
    const content = [];
    for (const img of images || []) content.push({ type: 'image', source: { type: 'base64', media_type: img.type, data: img.data } });
    if (context) content.push({ type: 'text', text: `<contexto_do_editor>\n${context}\n</contexto_do_editor>` });
    content.push({ type: 'text', text: String(text || '') });
    const start = c.messages.length;
    c.messages.push({ role: 'user', content });
    c.busy = true;
    c.controller = new AbortController();
    try {
      return await runLoop(conv, mode, c);
    } catch (e) {
      // pedido que falhou não fica no histórico (o usuário pode reenviar)
      c.messages.length = start;
      if (c.controller.signal.aborted) return { stopped: true };
      throw e;
    } finally {
      c.busy = false;
      send(conv, 'done'); // a janela espera este sinal: eventos e resposta do invoke podem chegar fora de ordem
    }
  });

  async function runLoop(conv, mode, c) {
    const s = load();
    const model = MODELS.find((m) => m.id === s.model) || { id: s.model, price: null, fallback: false };
    const system = PROMPTS[mode] + (s.instructions[mode]?.trim() ? `\n\nPreferências do usuário:\n${s.instructions[mode].trim()}` : '');
    const tools = TOOLS[mode].map((t) => ({ ...t, eager_input_streaming: true }));
    const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    let jsonRetries = 0;
    for (let turn = 0; turn < 40; turn++) {
      const params = {
        model: model.id,
        max_tokens: s.maxTokens,
        system,
        tools,
        messages: c.messages,
        thinking: { type: 'adaptive', display: s.showThinking ? 'summarized' : 'omitted' },
        output_config: { effort: s.effort },
        cache_control: { type: 'ephemeral' },
      };
      if (s.fallbacks && model.fallback) { params.betas = [FALLBACK_BETA]; params.fallbacks = 'default'; }
      let msg;
      try {
        const stream = getClient().beta.messages.stream(params, { signal: c.controller.signal });
        for await (const ev of stream) {
          if (ev.type === 'content_block_start') {
            const b = ev.content_block;
            if (b.type === 'thinking') send(conv, 'thinking-start');
            else if (b.type === 'text') send(conv, 'text-start');
            else if (b.type === 'tool_use') send(conv, 'tool-start', { id: b.id, name: b.name });
            else if (b.type === 'fallback') send(conv, 'fallback', { from: b.from?.model, to: b.to?.model });
          } else if (ev.type === 'content_block_delta') {
            if (ev.delta.type === 'text_delta') send(conv, 'text', { text: ev.delta.text });
            else if (ev.delta.type === 'thinking_delta') send(conv, 'thinking', { text: ev.delta.thinking });
          } else if (ev.type === 'message_start') {
            send(conv, 'model', { model: ev.message.model });
          }
        }
        msg = await stream.finalMessage();
        jsonRetries = 0;
      } catch (e) {
        if (e instanceof Anthropic.APIError || c.controller.signal.aborted || jsonRetries++ >= 2) throw e;
        send(conv, 'notice', { text: 'A resposta veio incompleta; tentando de novo…' });
        continue; // entrada de ferramenta ilegível: refaz o turno
      }
      addUsage(total, msg.usage, MODELS.find((m) => m.id === msg.model) || model);
      send(conv, 'usage', { usage: total });
      c.messages.push({ role: 'assistant', content: msg.content });

      if (msg.stop_reason === 'refusal') {
        send(conv, 'refusal', { category: msg.stop_details?.category || null, explanation: msg.stop_details?.explanation || null });
        c.messages.pop(); // turno recusado não volta para o histórico
        break;
      }
      if (msg.stop_reason === 'pause_turn') continue;
      const uses = msg.content.filter((b) => b.type === 'tool_use');
      if (msg.stop_reason === 'max_tokens') {
        if (uses.length) { c.messages.pop(); throw new Error('A resposta passou do limite de tokens de saída no meio de uma edição. Aumente o limite em Configurações ou peça uma mudança menor.'); }
        send(conv, 'notice', { text: 'A resposta foi cortada no limite de tokens de saída (ajuste em Configurações).' });
        break;
      }
      if (!uses.length) break;
      const results = [];
      for (const u of uses) {
        const problem = validate(TOOLS[mode].find((t) => t.name === u.name), u.input);
        let out;
        if (problem) out = { error: problem, raw: true };
        else {
          c.waits.add(u.id);
          out = await new Promise((resolve) => { pendingTools.set(u.id, resolve); send(conv, 'tool', { id: u.id, name: u.name, input: u.input }); });
          c.waits.delete(u.id);
        }
        if (c.controller.signal.aborted) { c.messages.pop(); return { stopped: true, usage: total }; }
        results.push({
          type: 'tool_result',
          tool_use_id: u.id,
          is_error: !!out.error,
          content: out.error ? (out.raw ? JSON.stringify({ INVALID_INPUT: out.error }) : out.error) : String(out.content ?? 'ok'),
        });
      }
      c.messages.push({ role: 'user', content: results });
    }
    addSpent(total.cost);
    return { usage: total };
  }

  function addUsage(total, u, model) {
    if (!u) return;
    const inp = u.input_tokens || 0;
    const out = u.output_tokens || 0;
    const cr = u.cache_read_input_tokens || 0;
    const cw = u.cache_creation_input_tokens || 0;
    total.input += inp; total.output += out; total.cacheRead += cr; total.cacheWrite += cw;
    if (model.price) {
      const [pi, po] = model.price;
      total.cost += (inp * pi + cw * pi * 1.25 + cr * pi * (model.cacheRead || 0.1) + out * po) / 1e6;
    }
  }
  function addSpent(cost) {
    if (!cost) return;
    const d = load();
    d.spent = (d.spent || 0) + cost;
    save(d);
  }

  // entrada de ferramenta chega em streaming e não é validada pelo servidor: confere aqui
  function validate(tool, input) {
    if (!tool) return 'ferramenta desconhecida';
    if (!input || typeof input !== 'object' || Array.isArray(input)) return 'a entrada precisa ser um objeto JSON';
    const { properties, required } = tool.input_schema;
    for (const k of required) if (input[k] === undefined) return `falta o campo "${k}"`;
    for (const [k, v] of Object.entries(input)) {
      const p = properties[k];
      if (!p) return `campo desconhecido "${k}"`;
      if (p.type === 'string' && typeof v !== 'string') return `"${k}" precisa ser texto`;
      if (p.type === 'integer' && !Number.isInteger(v)) return `"${k}" precisa ser um número inteiro`;
      if (p.type === 'boolean' && typeof v !== 'boolean') return `"${k}" precisa ser verdadeiro ou falso`;
      if (p.type === 'array' && (!Array.isArray(v) || (p.items?.type === 'array' && !v.every((row) => Array.isArray(row) && row.every((x) => typeof x === 'string' || typeof x === 'number'))))) return `"${k}" precisa ser uma lista de linhas de textos`;
    }
    return null;
  }

  function friendly(e) {
    if (e instanceof Anthropic.AuthenticationError) return 'A Anthropic recusou o acesso. Se você entrou com a conta, entre de novo; se usa chave, confira a chave em Claude > Configurações.';
    if (e instanceof Anthropic.PermissionDeniedError) return 'Sua chave não tem permissão para usar este modelo. Escolha outro modelo em Configurações.';
    if (e instanceof Anthropic.NotFoundError) return 'Modelo não encontrado para a sua conta. Escolha outro modelo em Configurações.';
    if (e instanceof Anthropic.RateLimitError) return 'Limite de uso da API atingido. Espere um pouco e tente de novo.';
    if (e instanceof Anthropic.BadRequestError) {
      const m = e.error?.error?.message || e.message;
      if (/credit balance/i.test(m)) return 'Sem créditos de API na conta da Anthropic. Compre créditos em console.anthropic.com (Plans & Billing) ou, se o seu plano Max/Ultra/Team inclui créditos de API, resgate em claude.ai > Configurações > Cobrança.';
      return `Pedido recusado pela API: ${m}`;
    }
    if (e instanceof Anthropic.APIConnectionError) return 'Sem conexão com a API da Anthropic. Verifique a internet.';
    if (e instanceof Anthropic.InternalServerError) return 'A API da Anthropic está com problemas no momento. Tente de novo em instantes.';
    if (e instanceof Anthropic.APIError) return `Erro da API (${e.status ?? 'sem código'}): ${e.message}`;
    return e?.message || String(e);
  }
};
module.exports.quick = { available: async () => !!quickImpl && quickImpl.available(), ask: (a) => quickImpl.ask(a) };
