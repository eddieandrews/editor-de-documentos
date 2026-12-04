// Backend "claude" do celular: só chave de API (SDK da Anthropic direto da WebView, com o cabeçalho
// anthropic-dangerous-direct-browser-access: true e streaming real pelo fetch original do WebView).
// Login com conta/assinatura (ant, Claude Code) não existe no celular: mostra "No celular use a chave de API".
// Mesma conversa/ferramentas do desktop (claude/tools.js); as ferramentas de edição rodam na janela (claude:tool-result).
import Anthropic from '@anthropic-ai/sdk';
import fs from 'fs';
import { TOOLS, PROMPTS } from '../../../claude/tools.js';
import { host, webFetch } from './common.js';

const KEYS_URL = 'https://console.anthropic.com/settings/keys';
const NO_LOGIN = 'No celular use a chave de API: crie uma em console.anthropic.com/settings/keys e cole em Claude > Configurações.';
const MODELS = [
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', blurb: 'Rápido e econômico para o dia a dia. Recomendado no celular.', price: [2, 10], cacheRead: 0.1, fallback: true },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', blurb: 'Equilíbrio ideal entre qualidade e custo para tarefas difíceis.', price: [4, 20], cacheRead: 0.1, fallback: true },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', blurb: 'O mais rápido e barato, para tarefas simples.', price: [0.1, 0.5], cacheRead: 0.1, fallback: false },
];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const DEFAULTS = { engine: 'api', model: 'claude-sonnet-5-5', effort: 'medium', showThinking: true, fallbacks: true, approve: false, maxTokens: 32000, instructions: { word: '', latex: '', sheet: '', slides: '', pdf: '' }, spent: 0 };
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const STORE = '/userData/claude.json';
const KEY_PREF = 'claude-api-key';

export default function create({ emit }) {
  let key = null, keyLoaded = false;
  const load = () => {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(STORE, 'utf8')); } catch { /* primeira vez */ }
    const s = { ...DEFAULTS, ...d, instructions: { ...DEFAULTS.instructions, ...(d.instructions || {}) } };
    s.engine = 'api';
    if (!MODELS.some((m) => m.id === s.model)) s.model = DEFAULTS.model;
    return s;
  };
  const save = (d) => fs.writeFileSync(STORE, JSON.stringify(d, null, 2));
  const loadKey = async () => { if (!keyLoaded) { keyLoaded = true; try { key = (await host().prefGet(KEY_PREF)) || null; } catch { key = null; } } return key; };
  const mask = (k) => (k ? `${k.slice(0, 10)}…${k.slice(-4)}` : '');
  let client = null, clientKey = null;
  const getClient = async () => {
    const k = await loadKey();
    if (!k) throw new Error('Cole sua chave da API (console.anthropic.com/settings/keys) em Claude > Configurações.');
    if (!client || clientKey !== k) {
      client = new Anthropic({ apiKey: k, maxRetries: 2, dangerouslyAllowBrowser: true, defaultHeaders: { 'anthropic-dangerous-direct-browser-access': 'true' }, fetch: (u, o) => webFetch(u, o) });
      clientKey = k;
    }
    return client;
  };
  const send = (conv, type, data = {}) => emit({ conv, type, ...data });

  const status = async () => {
    const k = await loadKey();
    return { ...load(), keySource: k ? 'saved' : null, keyMask: mask(k), profile: { signedIn: false, account: '' }, canLogin: false, loggingIn: false, canEncrypt: true, models: MODELS, efforts: EFFORTS, mobile: true, keysUrl: KEYS_URL };
  };

  const convs = new Map();
  const pendingTools = new Map();
  function stop(conv) {
    const c = convs.get(conv);
    if (!c) return;
    c.controller && c.controller.abort();
    for (const id of c.waits) { const r = pendingTools.get(id); if (r) { pendingTools.delete(id); r({ error: 'Interrompido pelo usuário.' }); } }
  }

  function friendly(e) {
    if (e instanceof Anthropic.AuthenticationError) return 'A Anthropic recusou a chave. Confira a chave em Claude > Configurações.';
    if (e instanceof Anthropic.PermissionDeniedError) return 'Sua chave não tem permissão para usar este modelo. Escolha outro modelo em Configurações.';
    if (e instanceof Anthropic.NotFoundError) return 'Modelo não encontrado para a sua conta. Escolha outro modelo em Configurações.';
    if (e instanceof Anthropic.RateLimitError) return 'Limite de uso da API atingido. Espere um pouco e tente de novo.';
    if (e instanceof Anthropic.BadRequestError) {
      const m = (e.error && e.error.error && e.error.error.message) || e.message;
      if (/credit balance/i.test(m)) return 'Sem créditos de API na conta da Anthropic. Compre créditos em console.anthropic.com (Plans & Billing).';
      return `Pedido recusado pela API: ${m}`;
    }
    if (e instanceof Anthropic.APIConnectionError) return 'Sem conexão com a API da Anthropic. Verifique a internet.';
    if (e instanceof Anthropic.InternalServerError) return 'A API da Anthropic está com problemas no momento. Tente de novo em instantes.';
    if (e instanceof Anthropic.APIError) return `Erro da API (${e.status == null ? 'sem código' : e.status}): ${e.message}`;
    return (e && e.message) || String(e);
  }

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
      if (p.type === 'array' && (!Array.isArray(v) || (p.items && p.items.type === 'array' && !v.every((row) => Array.isArray(row) && row.every((x) => typeof x === 'string' || typeof x === 'number'))))) return `"${k}" precisa ser uma lista de linhas de textos`;
    }
    return null;
  }

  function addUsage(total, u, model) {
    if (!u) return;
    const inp = u.input_tokens || 0, out = u.output_tokens || 0, cr = u.cache_read_input_tokens || 0, cw = u.cache_creation_input_tokens || 0;
    total.input += inp; total.output += out; total.cacheRead += cr; total.cacheWrite += cw;
    if (model.price) { const [pi, po] = model.price; total.cost += (inp * pi + cw * pi * 1.25 + cr * pi * (model.cacheRead || 0.1) + out * po) / 1e6; }
  }

  async function runLoop(conv, mode, c) {
    const s = load();
    const model = MODELS.find((m) => m.id === s.model) || { id: s.model, price: null, fallback: false };
    const ins = (s.instructions[mode] || '').trim();
    const system = PROMPTS[mode] + (ins ? `\n\nPreferências do usuário:\n${ins}` : '');
    const tools = TOOLS[mode].map((t) => ({ ...t, eager_input_streaming: true }));
    const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    let jsonRetries = 0;
    const cl = await getClient();
    for (let turn = 0; turn < 40; turn++) {
      const params = { model: model.id, max_tokens: s.maxTokens, system, tools, messages: c.messages, thinking: { type: 'adaptive', display: s.showThinking ? 'summarized' : 'omitted' }, output_config: { effort: s.effort }, cache_control: { type: 'ephemeral' } };
      if (s.fallbacks && model.fallback) { params.betas = [FALLBACK_BETA]; params.fallbacks = 'default'; }
      let msg;
      try {
        const stream = cl.beta.messages.stream(params, { signal: c.controller.signal });
        for await (const ev of stream) {
          if (ev.type === 'content_block_start') {
            const b = ev.content_block;
            if (b.type === 'thinking') send(conv, 'thinking-start');
            else if (b.type === 'text') send(conv, 'text-start');
            else if (b.type === 'tool_use') send(conv, 'tool-start', { id: b.id, name: b.name });
            else if (b.type === 'fallback') send(conv, 'fallback', { from: b.from && b.from.model, to: b.to && b.to.model });
          } else if (ev.type === 'content_block_delta') {
            if (ev.delta.type === 'text_delta') send(conv, 'text', { text: ev.delta.text });
            else if (ev.delta.type === 'thinking_delta') send(conv, 'thinking', { text: ev.delta.thinking });
          } else if (ev.type === 'message_start') send(conv, 'model', { model: ev.message.model });
        }
        msg = await stream.finalMessage();
        jsonRetries = 0;
      } catch (e) {
        if (e instanceof Anthropic.APIError || c.controller.signal.aborted || jsonRetries++ >= 2) throw e;
        send(conv, 'notice', { text: 'A resposta veio incompleta; tentando de novo…' });
        continue;
      }
      addUsage(total, msg.usage, MODELS.find((m) => m.id === msg.model) || model);
      send(conv, 'usage', { usage: total });
      c.messages.push({ role: 'assistant', content: msg.content });
      if (msg.stop_reason === 'refusal') { send(conv, 'refusal', { category: (msg.stop_details && msg.stop_details.category) || null, explanation: (msg.stop_details && msg.stop_details.explanation) || null }); c.messages.pop(); break; }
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
        results.push({ type: 'tool_result', tool_use_id: u.id, is_error: !!out.error, content: out.error ? (out.raw ? JSON.stringify({ INVALID_INPUT: out.error }) : out.error) : String(out.content == null ? 'ok' : out.content) });
      }
      c.messages.push({ role: 'user', content: results });
    }
    if (total.cost) { const d = load(); d.spent = (d.spent || 0) + total.cost; save(d); }
    return { usage: total };
  }

  const H = {
    'claude:status': () => status(),
    'claude:login': async () => { try { await host().openExternal(KEYS_URL); } catch { /* sem navegador */ } throw new Error(NO_LOGIN); },
    'claude:login-cancel': () => true,
    'claude:logout': () => status(),
    'claude:cc-status': () => ({ installed: false, loggedIn: false, available: false, mobile: true, message: NO_LOGIN }),
    'claude:cc-login': () => { throw new Error(NO_LOGIN); },
    'claude:cc-install': () => { throw new Error(NO_LOGIN); },
    'claude:cc-site': async () => { try { await host().openExternal(KEYS_URL); } catch { /* ignora */ } return true; },
    'claude:cc-logout': () => ({ installed: false, loggedIn: false, available: false, mobile: true }),
    'claude:cc-restore': () => { throw new Error('Indisponível no celular.'); },
    'claude:hover': () => true,
    async 'claude:set-key'({ key: k }) {
      k = String(k || '').trim();
      if (!/^sk-ant-[\w-]{20,}$/.test(k)) throw new Error('Essa não parece uma chave da API da Anthropic (começa com "sk-ant-").');
      const test = new Anthropic({ apiKey: k, maxRetries: 1, dangerouslyAllowBrowser: true, defaultHeaders: { 'anthropic-dangerous-direct-browser-access': 'true' }, fetch: (u, o) => webFetch(u, o) });
      await test.models.list({ limit: 1 });
      await host().prefSet(KEY_PREF, k);
      key = k; keyLoaded = true; client = null;
      return status();
    },
    async 'claude:clear-key'() { await host().prefSet(KEY_PREF, null); key = null; keyLoaded = true; client = null; return status(); },
    'claude:save-settings'({ patch }) {
      const d = load();
      const next = { ...d, ...patch, instructions: { ...d.instructions, ...(patch.instructions || {}) }, engine: 'api' };
      if (!EFFORTS.includes(next.effort)) next.effort = 'medium';
      if (!MODELS.some((m) => m.id === next.model)) next.model = DEFAULTS.model;
      next.maxTokens = Math.max(1024, Math.min(128000, Number(next.maxTokens) || DEFAULTS.maxTokens));
      save(next);
      return status();
    },
    async 'claude:models'() {
      const live = [];
      try { for await (const m of (await getClient()).models.list({ limit: 100 })) live.push(m.id); } catch { /* sem chave/rede: mostra a lista conhecida */ }
      return MODELS.map((m) => ({ ...m, available: live.length ? live.includes(m.id) : true }));
    },
    async 'claude:test'() {
      const r = await (await getClient()).messages.create({ model: load().model, max_tokens: 64, messages: [{ role: 'user', content: 'Responda apenas: OK' }] });
      return { model: r.model, text: r.content.filter((b) => b.type === 'text').map((b) => b.text).join('') };
    },
    'claude:tool-result'({ id, result }) { const r = pendingTools.get(id); if (r) { pendingTools.delete(id); r(result); } return true; },
    'claude:reset'({ conv }) { stop(conv); convs.delete(conv); return true; },
    'claude:stop'({ conv }) { stop(conv); return true; },
    async 'claude:send'({ conv, mode, text, context, images }) {
      if (!PROMPTS[mode]) throw new Error('modo inválido');
      const c = convs.get(conv) || { messages: [], waits: new Set() };
      convs.set(conv, c);
      if (c.busy) throw new Error('O Claude ainda está respondendo.');
      const content = [];
      for (const img of images || []) content.push({ type: 'image', source: { type: 'base64', media_type: img.type, data: img.data } });
      if (context) content.push({ type: 'text', text: `<contexto_do_editor>\n${context}\n</contexto_do_editor>` });
      content.push({ type: 'text', text: String(text || '') });
      const start = c.messages.length;
      c.messages.push({ role: 'user', content });
      c.busy = true;
      c.controller = new AbortController();
      try { return await runLoop(conv, mode, c); } catch (e) {
        c.messages.length = start;
        if (c.controller.signal.aborted) return { stopped: true };
        throw e;
      } finally { c.busy = false; send(conv, 'done'); }
    },
  };
  return {
    async invoke(ch, arg) {
      const h = H[ch];
      if (!h) throw new Error(`Canal desconhecido: ${ch}`);
      try { return await h(arg || {}); } catch (e) { throw new Error(friendly(e)); }
    },
  };
}
