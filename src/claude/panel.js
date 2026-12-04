// Painel do Claude: conversa com streaming, cartões de edição com aprovação/desfazer,
// escolha de modelo e esforço, configurações e ações rápidas. Usado pelos modos Documentos e LaTeX.
import { dialog, menu, esc, alertBox } from '../menu.js';
import { hydrateIcons } from '../icons.js';

const EFFORT_NAMES = { low: 'Baixo', medium: 'Médio', high: 'Alto', xhigh: 'Muito alto', max: 'Máximo' };
const EFFORT_HELP = {
  low: 'Respostas mais rápidas e baratas.',
  medium: 'Bom para a maioria das tarefas (padrão).',
  high: 'Pensa mais antes de responder.',
  xhigh: 'Para revisões longas e problemas difíceis.',
  max: 'O máximo de raciocínio; mais lento e caro.',
};
const money = (v) => `US$ ${(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: v && v < 0.1 ? 4 : 2, maximumFractionDigits: v && v < 0.1 ? 4 : 2 })}`;
const price = (m) => (m.price ? `US$ ${String(m.price[0]).replace('.', ',')} / ${String(m.price[1]).replace('.', ',')} por milhão de tokens` : '');

async function call(channel, arg) {
  const r = await window.api.call(channel, arg);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

// ---------- Markdown simples (texto já vem do modelo; tudo é escapado antes) ----------
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-ext="1">$1</a>');
}
export function markdown(src, codeActions) {
  const out = [];
  const lines = String(src).split('\n');
  let list = null;
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fence = l.match(/^\s*```(\w*)/);
    if (fence) {
      closeList();
      const body = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
      const code = body.join('\n');
      out.push(`<div class="cl-code"><div class="cl-code-bar"><span>${esc(fence[1] || 'código')}</span>${codeActions ? codeActions.map((a) => `<button data-code-act="${a.id}">${esc(a.label)}</button>`).join('') : ''}<button data-code-act="copy">Copiar</button></div><pre>${esc(code)}</pre></div>`);
      continue;
    }
    const h = l.match(/^(#{1,4})\s+(.*)/);
    const ul = l.match(/^\s*[-*•]\s+(.*)/);
    const ol = l.match(/^\s*\d+[.)]\s+(.*)/);
    if (h) { closeList(); out.push(`<p class="cl-h">${inline(h[2])}</p>`); }
    else if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline((ul || ol)[1])}</li>`);
    } else if (!l.trim()) closeList();
    else { closeList(); out.push(`<p>${inline(l)}</p>`); }
  }
  closeList();
  return out.join('');
}

/**
 * mode: 'word' | 'latex' | 'sheet' | 'slides' | 'pdf'
 * mount: elemento onde o painel é colocado
 * tools: { nome: { run(input) -> { content } | { error }, label(input), write } }
 * context(): texto curto com seleção/cursor/arquivo, enviado junto com cada pedido
 * checkpoint(): chamado antes da primeira edição de uma resposta; retorna uma função que desfaz tudo
 * quick: [{ label, prompt, selection }]   codeActions: [{ id, label, run(code) }]
 */
export function createClaudePanel({ mode, mount, tools, context, checkpoint, quick = [], codeActions = [], hasSelection = () => false, welcome, insertReply, code }) {
  const el = document.createElement('aside');
  el.id = 'claudePane';
  el.hidden = true;
  el.innerHTML = `
    <div class="cl-resize" title="Arraste para mudar a largura"></div>
    <div class="cl-head">
      <span class="cl-logo"><i data-icon="claude"></i></span><b>Claude</b>
      <button class="cl-model" title="Escolher modelo e esforço"><span class="cl-model-name"></span><i data-icon="chevron" class="chev"></i></button>
      <span class="grow"></span>
      <button class="cl-ib" data-cl="new" title="Nova conversa"><i data-icon="newDoc"></i></button>
      <button class="cl-ib" data-cl="settings" title="Configurações do Claude"><i data-icon="settings"></i></button>
      <button class="cl-ib" data-cl="close" title="Fechar painel"><i data-icon="close"></i></button>
    </div>
    <div class="cl-body"><div class="cl-log"></div></div>
    <div class="cl-foot">
      <div class="cl-chips"></div>
      <div class="cl-attach" hidden></div>
      <div class="cl-input">
        <textarea rows="1" placeholder="${mode === 'pdf' ? 'Pergunte sobre o PDF ou peça para realçar e anotar…' : 'Peça ao Claude para escrever, revisar ou editar…'}" spellcheck="true"></textarea>
        <button class="cl-send" title="Enviar (Enter)"><i data-icon="send"></i></button>
      </div>
      <div class="cl-meta"><span class="cl-cost"></span><span class="grow"></span><span class="cl-hint">Enter envia · Shift+Enter quebra linha</span></div>
    </div>`;
  mount.appendChild(el);
  hydrateIcons(el);
  const q = (s) => el.querySelector(s);
  const log = q('.cl-log');
  const body = q('.cl-body');
  const input = q('textarea');
  const sendBtn = q('.cl-send');

  let st = null; // status/configurações
  let conv = newId();
  let busy = false;
  let turn = null; // resposta em andamento
  let convCost = 0;
  let attachments = [];
  const cards = new Map();
  function newId() { return `${mode}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; }

  try { const w = parseInt(localStorage.getItem('claude-width'), 10); if (w) el.style.width = `${w}px`; } catch { /* sem armazenamento */ }

  // ---------- estado ----------
  async function refresh(recheck = false) {
    try { st = await call('claude:status', { recheck }); } catch (e) { st = null; alertBox('Claude', e.message); return; }
    const m = st.models.find((x) => x.id === st.model);
    q('.cl-model-name').textContent = `${st.engine === 'code' ? 'Claude Code · ' : ''}${m ? m.name.replace('Claude ', '') : st.model} · ${EFFORT_NAMES[st.effort]}`;
    renderCost();
    if (!ready()) renderSetup();
    else if (!log.children.length || log.querySelector('.cl-setup')) renderWelcome();
  }
  // pronto para conversar: com a API precisa de chave ou conta; com o Claude Code, do programa instalado
  const ready = () => (st?.engine === 'code' ? true : !!st?.keySource);
  function renderCost() {
    q('.cl-cost').textContent = !st ? '' : st.engine === 'code' ? 'Usando sua assinatura pelo Claude Code' : `Conversa: ${money(convCost)} · Total: ${money(st.spent)}`;
  }
  async function useCode() {
    const s = await call('claude:cc-status').catch(() => ({ found: false }));
    if (!s.found) { await call('claude:cc-install'); throw new Error('O Claude Code não está instalado. Abri a página de instalação; depois de instalar e entrar, tente de novo.'); }
    st = await call('claude:save-settings', { patch: { engine: 'code' } });
    await refresh();
    if (!s.loggedIn) note('O Claude Code está instalado, mas sem login. Use "Entrar no Claude Code" nas configurações.', 'cl-error');
  }
  function ccLabel(name, i = {}) {
    const f = (i.file_path || i.path || '').split(/[\\/]/).pop();
    if (name === 'Read') return `Lendo ${f || 'arquivo'}`;
    if (name === 'Edit' || name === 'MultiEdit') return `Editando ${f || 'arquivo'}`;
    if (name === 'Write') return `Gravando ${f || 'arquivo'}`;
    if (name === 'Glob' || name === 'Grep') return `Procurando ${i.pattern || ''}`.trim();
    return name;
  }

  // ---------- telas vazias ----------
  function renderSetup() {
    log.innerHTML = `<div class="cl-setup">
      <div class="cl-hero"><i data-icon="claude"></i></div>
      <h3>Conecte o Claude</h3>
      <p>O Claude ${mode === 'pdf' ? 'lê, resume e anota' : 'escreve, revisa e edita'} ${mode === 'latex' ? 'seus projetos LaTeX — e corrige erros de compilação' : mode === 'sheet' ? 'suas planilhas — e corrige erros de fórmula' : mode === 'slides' ? 'suas apresentações — cria slides, melhora textos e escreve as anotações' : mode === 'pdf' ? 'seus PDFs — encontra informações, realça trechos, comenta e preenche formulários' : 'seus documentos'} direto aqui no editor.</p>
      <div class="cl-opt-box"><b>Opção A — Entrar com conta Claude</b>
      <button class="btn primary cl-use-code">Entrar com conta Claude</button>
      <p class="cl-small">Usa a sua assinatura (Pro/Max) pelo Claude Code, o programa oficial da Anthropic. O login abre o site oficial <a href="https://claude.ai/login" data-ext="1">claude.ai/login</a> no seu navegador. Sem chave e sem créditos de API.</p>
      <div class="cl-wait" hidden role="status"><span class="cl-spin"></span> <span class="cl-wait-msg"></span> <button class="btn cl-recheck">Já entrei — verificar</button></div></div>
      <div class="cl-opt-box"><b>Opção B — Usar chave de API</b>
      <div class="cl-keybox">
        <label class="cl-small" for="clKeyIn">Cole a sua chave da API da Anthropic. Ela fica guardada criptografada neste computador e só é enviada para a Anthropic.</label>
        <input type="password" id="clKeyIn" class="cl-key" placeholder="sk-ant-..." spellcheck="false" autocomplete="off" aria-label="Chave da API da Anthropic">
        <button class="btn cl-key-save">Conectar com a chave</button>
        <p class="cl-small"><a href="https://console.anthropic.com/settings/keys" data-ext="1">Criar uma chave no Console da Anthropic</a> (uso cobrado em créditos de API)</p>
      </div></div>
      <div class="cl-err" hidden></div>
    </div>`;
    hydrateIcons(log);
    const q2 = (s) => log.querySelector(s);
    const err = (m) => { const er = q2('.cl-err'); er.hidden = !m; er.textContent = m || ''; };
    const keyIn = q2('.cl-key');
    const btn = q2('.cl-key-save');
    const go = async () => {
      btn.disabled = true; btn.textContent = 'Verificando…'; err('');
      try { st = await call('claude:set-key', { key: keyIn.value }); keyIn.value = ''; await refresh(); input.focus(); }
      catch (e) { err(e.message); btn.disabled = false; btn.textContent = 'Conectar com a chave'; }
    };
    btn.onclick = go;
    keyIn.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    const wait = (m) => { q2('.cl-wait').hidden = !m; q2('.cl-wait-msg').textContent = m || ''; };
    const connect = async () => {
      err(''); wait('');
      const s2 = await call('claude:cc-status').catch(() => ({ found: false }));
      if (!s2.found) {
        await call('claude:cc-site').catch(() => {});
        err('Para entrar com a conta Claude é preciso o Claude Code (gratuito). Abri o site da Anthropic; instale o Claude Code, entre com a sua conta e clique de novo aqui. Se preferir, use a Opção B (chave de API).');
        return;
      }
      if (!s2.loggedIn) {
        await call('claude:cc-login').catch((x) => err(x.message));
        wait('Termine o login na janela do terminal e no navegador (claude.ai/login).');
        return;
      }
      await useCode(); input.focus();
    };
    q2('.cl-use-code').onclick = () => connect().catch((e) => err(e.message));
    q2('.cl-recheck').onclick = () => connect().catch((e) => err(e.message));
  }
  async function doLogin() { st = await call('claude:login'); return st; }
  function renderWelcome() {
    const sugg = welcome || [];
    log.innerHTML = `<div class="cl-welcome">
      <div class="cl-hero"><i data-icon="claude"></i></div>
      <h3>Como posso ajudar?</h3>
      <p>Eu leio ${mode === 'pdf' ? '' : 'e edito '}${mode === 'latex' ? 'os arquivos do projeto' : mode === 'sheet' ? 'a planilha aberta: valores, fórmulas, formatação e gráficos' : mode === 'slides' ? 'a apresentação aberta: slides, textos, temas, transições e anotações' : mode === 'pdf' ? 'o PDF aberto: respondo perguntas citando as páginas, realço trechos, comento e preencho campos' : 'o documento aberto'}. Toda edição pode ser desfeita com um clique.</p>
      <div class="cl-sugg">${sugg.map((s, i) => `<button data-sugg="${i}"><b>${esc(s.title)}</b><span>${esc(s.text)}</span></button>`).join('')}</div>
    </div>`;
    hydrateIcons(log);
    log.querySelectorAll('[data-sugg]').forEach((b) => (b.onclick = () => ask(sugg[+b.dataset.sugg].prompt)));
  }

  // ---------- chips de ações rápidas ----------
  function renderChips() {
    const sel = hasSelection();
    const list = quick.filter((a) => !a.selection || sel);
    q('.cl-chips').innerHTML = list.map((a) => `<button data-quick="${quick.indexOf(a)}" title="${esc(a.prompt)}">${esc(a.label)}</button>`).join('');
  }
  q('.cl-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-quick]');
    if (b) ask(quick[+b.dataset.quick].prompt);
  });

  // ---------- envio ----------
  function autosize() { input.style.height = 'auto'; input.style.height = `${Math.min(180, input.scrollHeight)}px`; }
  input.addEventListener('input', autosize);
  input.addEventListener('keydown', (e) => {
    if (!((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e')) e.stopPropagation(); // Ctrl+Shift+E continua alternando o painel
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    if (e.key === 'Escape') { e.preventDefault(); if (busy) stopTurn(); else api.close(); }
  });
  input.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    for (const f of files) {
      if (f.size > 5 * 1024 * 1024) { alertBox('Claude', 'Imagem grande demais (máximo 5 MB).'); continue; }
      const r = new FileReader();
      r.onload = () => { attachments.push({ type: f.type, data: String(r.result).split(',')[1], url: r.result }); renderAttach(); };
      r.readAsDataURL(f);
    }
  });
  function renderAttach() {
    const box = q('.cl-attach');
    box.hidden = !attachments.length;
    box.innerHTML = attachments.map((a, i) => `<span class="cl-thumb"><img src="${a.url}" alt=""><button data-rm="${i}" title="Remover">×</button></span>`).join('');
    box.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { attachments.splice(+b.dataset.rm, 1); renderAttach(); }));
  }
  sendBtn.onclick = () => (busy ? stopTurn() : submit());
  function submit() {
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = '';
    autosize();
    ask(text);
  }

  function prefill(text) {
    api.open();
    input.value = text;
    autosize();
    input.focus();
    input.setSelectionRange(text.length, text.length);
  }

  async function ask(text) {
    if (/: $/.test(text)) { prefill(text); return; } // pedido aberto: o usuário completa
    api.open();
    if (!st) await refresh();
    if (!ready()) { renderSetup(); return; }
    if (busy) { flashMsg('Espere a resposta atual terminar (ou clique em Parar).'); return; }
    if (log.querySelector('.cl-welcome')) log.innerHTML = '';
    const ctx = (() => { try { return context(); } catch { return ''; } })();
    const imgs = attachments;
    attachments = [];
    renderAttach();
    const u = document.createElement('div');
    u.className = 'cl-msg user';
    u.innerHTML = `${imgs.map((a) => `<img src="${a.url}" alt="">`).join('')}<div>${esc(text).replace(/\n/g, '<br>')}</div>${ctx && /Seleção/.test(ctx) ? '<span class="cl-ctxtag">com a seleção</span>' : ''}`;
    log.appendChild(u);
    startTurn();
    busy = true;
    sendBtn.classList.add('stop');
    sendBtn.title = 'Parar (Esc)';
    sendBtn.innerHTML = '<i data-icon="stop"></i>';
    hydrateIcons(sendBtn);
    const done = new Promise((res) => { turn.done = res; });
    let r = null;
    const viaCode = st.engine === 'code';
    try {
      const payload = viaCode && code ? await code.before() : undefined;
      r = await call('claude:send', { conv, mode, text, context: ctx, images: imgs.map(({ type, data }) => ({ type, data })), payload });
      if (r?.stopped) note('Interrompido.');
    } catch (e) {
      const login = /^CCLOGIN:/.test(e.message);
      const msg = e.message.replace(/^CCLOGIN:/, '');
      const er = document.createElement('div');
      er.className = 'cl-error';
      er.innerHTML = `<b>Não deu certo.</b> ${esc(msg)}`;
      const btn = (label, fn) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = label; b.onclick = fn; er.appendChild(b); };
      if (login) { btn('Entrar no Claude Code', () => call('claude:cc-login').catch((x) => alertBox('Claude', x.message))); btn('Já entrei — tentar de novo', () => ask(text)); }
      else if (/Configurações|chave|créditos/i.test(msg)) btn('Abrir configurações', openSettings);
      turn.el.appendChild(er);
    } finally {
      await Promise.race([done, new Promise((res) => setTimeout(res, 3000))]);
      if (viaCode && r && code && (r.changed?.length || r.html)) {
        try { const a = await code.after(r); if (a?.restore) { turn.restore = a.restore; turn.edits = a.edits || r.changed.length || 1; } } catch (e) { note(e.message, 'cl-error'); }
      }
      endTurn();
      busy = false;
      sendBtn.classList.remove('stop');
      sendBtn.title = 'Enviar (Enter)';
      sendBtn.innerHTML = '<i data-icon="send"></i>';
      hydrateIcons(sendBtn);
      st = await call('claude:status').catch(() => st);
      renderCost();
    }
  }
  function stopTurn() { call('claude:stop', { conv }).catch(() => {}); }

  // ---------- resposta em andamento ----------
  function startTurn() {
    const t = document.createElement('div');
    t.className = 'cl-msg bot';
    t.innerHTML = '<div class="cl-typing"><span></span><span></span><span></span></div>';
    log.appendChild(t);
    turn = { el: t, seg: null, think: null, restore: null, edits: 0 };
    scroll();
  }
  function endTurn() {
    if (!turn) return;
    turn.el.querySelector('.cl-typing')?.remove();
    if (turn.think) finishThink();
    if (turn.seg) renderSeg(turn.seg);
    if (turn.edits && turn.restore) {
      const bar = document.createElement('div');
      bar.className = 'cl-undo';
      const restore = turn.restore;
      bar.innerHTML = `<span>${turn.edits} ${turn.edits === 1 ? 'edição feita' : 'edições feitas'}</span><button class="btn">Desfazer tudo</button>`;
      bar.querySelector('button').onclick = async (e) => {
        e.target.disabled = true;
        try { await restore(); bar.innerHTML = '<span>Alterações desfeitas.</span>'; } catch (er) { alertBox('Claude', er.message); e.target.disabled = false; }
      };
      turn.el.appendChild(bar);
    }
    if (!turn.el.textContent.trim() && !turn.el.querySelector('.cl-card,.cl-error')) turn.el.remove();
    turn = null;
    renderChips();
    scroll();
  }
  function note(text, cls = 'cl-note') {
    const n = document.createElement('div');
    n.className = cls;
    n.textContent = text;
    (turn ? turn.el : log).appendChild(n);
    scroll();
  }
  function flashMsg(text) { note(text); }
  const nearBottom = () => body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  function scroll(force) { if (force || nearBottom() || busy) body.scrollTop = body.scrollHeight; }

  function seg() {
    if (!turn.seg) {
      turn.el.querySelector('.cl-typing')?.remove();
      const d = document.createElement('div');
      d.className = 'cl-text';
      turn.el.appendChild(d);
      turn.seg = { el: d, raw: '' };
    }
    return turn.seg;
  }
  function renderSeg(s) {
    s.el.innerHTML = markdown(s.raw, codeActions.filter((a) => !a.when || a.when()));
    s.el.dataset.raw = s.raw;
    if (s.raw.length > 40) addInsertBar(s);
  }
  function addInsertBar(s) {
    if (s.el.querySelector('.cl-seg-acts')) return;
    const acts = document.createElement('div');
    acts.className = 'cl-seg-acts';
    acts.innerHTML = `${insertReply ? '<button data-seg="insert" title="Inserir este texto no cursor">Inserir no documento</button>' : ''}<button data-seg="copy" title="Copiar a resposta">Copiar</button>`;
    s.el.appendChild(acts);
  }
  let rafPending = false;
  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; if (turn?.seg) { turn.seg.el.innerHTML = markdown(turn.seg.raw); scroll(); } });
  }
  function finishThink() {
    const t = turn.think;
    t.el.classList.remove('live');
    t.el.querySelector('summary').textContent = t.raw.trim() ? 'Raciocínio' : 'Pensou';
    turn.think = null;
  }

  log.addEventListener('click', async (e) => {
    const a = e.target.closest('a[data-ext]');
    if (a) { e.preventDefault(); window.api.openExternal(a.href); return; }
    const c = e.target.closest('[data-code-act]');
    if (c) {
      const code = c.closest('.cl-code').querySelector('pre').textContent;
      if (c.dataset.codeAct === 'copy') { await navigator.clipboard.writeText(code); c.textContent = 'Copiado!'; setTimeout(() => (c.textContent = 'Copiar'), 1200); }
      else codeActions.find((x) => x.id === c.dataset.codeAct)?.run(code);
      return;
    }
    const sb = e.target.closest('[data-seg]');
    if (sb) {
      const raw = sb.closest('.cl-text').dataset.raw || '';
      if (sb.dataset.seg === 'insert') { insertReply(raw); sb.textContent = 'Inserido!'; setTimeout(() => (sb.textContent = 'Inserir no documento'), 1200); return; }
      await navigator.clipboard.writeText(raw);
      sb.textContent = 'Copiado!';
      setTimeout(() => (sb.textContent = 'Copiar'), 1200);
    }
  });

  // ---------- eventos do processo principal ----------
  window.api.onClaude(async (ev) => {
    if (ev.conv !== conv || !turn) return;
    switch (ev.type) {
      case 'done':
        turn.done?.();
        break;
      case 'thinking-start': {
        if (!st?.showThinking) break;
        turn.el.querySelector('.cl-typing')?.remove();
        const d = document.createElement('details');
        d.className = 'cl-think live';
        d.innerHTML = '<summary>Pensando…</summary><div></div>';
        turn.el.appendChild(d);
        turn.think = { el: d, raw: '' };
        turn.seg = null;
        scroll();
        break;
      }
      case 'thinking':
        if (turn.think) { turn.think.raw += ev.text; turn.think.el.lastElementChild.textContent = turn.think.raw; scroll(); }
        break;
      case 'text-start':
        if (turn.think) finishThink();
        if (turn.seg) renderSeg(turn.seg);
        turn.seg = null;
        break;
      case 'text':
        seg().raw += ev.text;
        scheduleRender();
        break;
      case 'tool-start': {
        if (turn.think) finishThink();
        if (turn.seg) { renderSeg(turn.seg); turn.seg = null; }
        turn.el.querySelector('.cl-typing')?.remove();
        const t = tools[ev.name];
        const card = document.createElement('div');
        card.className = `cl-card ${t?.write ? 'write' : 'read'} running`;
        card.innerHTML = `<span class="cl-ic"></span><div class="cl-card-main"><div class="cl-card-title">${esc(ev.cc ? 'Trabalhando…' : t?.write ? 'Preparando edição…' : 'Lendo…')}</div><div class="cl-card-sub"></div></div>`;
        turn.el.appendChild(card);
        cards.set(ev.id, card);
        scroll();
        break;
      }
      case 'tool':
        runTool(ev);
        break;
      case 'cc-tool': { // ferramenta usada pelo Claude Code (ele mesmo executa)
        let card = cards.get(ev.id);
        if (!card) { card = document.createElement('div'); turn.el.querySelector('.cl-typing')?.remove(); turn.el.appendChild(card); cards.set(ev.id, card); }
        const write = /^(Edit|MultiEdit|Write)$/.test(ev.name);
        card.className = `cl-card ${write ? 'write' : 'read'} running`;
        card.innerHTML = `<span class="cl-ic"></span><div class="cl-card-main"><div class="cl-card-title">${esc(ccLabel(ev.name, ev.input))}</div><div class="cl-card-sub"></div></div>`;
        scroll();
        break;
      }
      case 'cc-tool-done': {
        const card = cards.get(ev.id);
        if (!card) break;
        card.classList.remove('running');
        card.classList.add(ev.error ? 'fail' : 'done');
        if (ev.error) card.querySelector('.cl-card-sub').textContent = ev.error;
        break;
      }
      case 'fallback':
        note(`O modelo ${ev.from || ''} não atendeu a este pedido; o Claude continuou com ${ev.to || 'outro modelo'}.`);
        break;
      case 'model':
        if (st && st.engine !== 'code' && ev.model && ev.model !== st.model) note(`Respondendo com ${ev.model}.`);
        break;
      case 'refusal':
        note(`O Claude não pode ajudar com este pedido${ev.explanation ? `: ${ev.explanation}` : '.'}`, 'cl-error');
        break;
      case 'notice':
        note(ev.text);
        break;
      case 'usage':
        convCost = (convCost - (turn.cost || 0)) + ev.usage.cost;
        turn.cost = ev.usage.cost;
        renderCost();
        break;
      default:
    }
  });

  async function runTool(ev) {
    const t = tools[ev.name];
    let card = cards.get(ev.id);
    if (!card) { card = document.createElement('div'); card.className = 'cl-card running'; turn.el.appendChild(card); }
    const title = t?.label ? t.label(ev.input) : ev.name;
    card.innerHTML = `<span class="cl-ic"></span><div class="cl-card-main"><div class="cl-card-title">${esc(title)}</div><div class="cl-card-sub"></div></div>`;
    const sub = card.querySelector('.cl-card-sub');
    let result;
    try {
      if (!t) throw new Error('Ferramenta indisponível neste modo.');
      if (t.write && st?.approve) {
        const ok = await approve(card, t, ev.input);
        if (!ok) { result = { error: 'O usuário recusou esta edição. Pergunte o que ele prefere ou siga sem ela.' }; card.classList.add('denied'); sub.textContent = 'Recusada'; }
      }
      if (!result) {
        if (t.write && !turn.restore) turn.restore = await checkpoint();
        result = await t.run(ev.input);
        if (t.write && !result.error) turn.edits++;
      }
    } catch (e) {
      result = { error: e.message || String(e) };
    }
    card.classList.remove('running');
    if (result.error) { if (!card.classList.contains('denied')) { card.classList.add('fail'); sub.textContent = result.error; } }
    else { card.classList.add('done'); if (result.summary) sub.textContent = result.summary; }
    await window.api.claudeToolResult(ev.id, result.error ? { error: result.error } : { content: result.content });
    scroll();
  }
  function approve(card, t, inputData) {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.className = 'cl-approve';
      const preview = t.preview ? t.preview(inputData) : '';
      box.innerHTML = `${preview ? `<pre class="cl-preview">${esc(preview.slice(0, 4000))}</pre>` : ''}<div><button class="btn primary">Aplicar</button><button class="btn">Recusar</button></div>`;
      card.appendChild(box);
      scroll(true);
      const [yes, no] = box.querySelectorAll('button');
      yes.onclick = () => { box.remove(); resolve(true); };
      no.onclick = () => { box.remove(); resolve(false); };
    });
  }

  // ---------- modelo e configurações ----------
  q('.cl-model').addEventListener('click', async (e) => {
    if (!st) await refresh();
    if (!st) return;
    const items = st.models.map((m) => ({ label: m.name, sub: m.blurb, checked: m.id === st.model, run: () => setSetting({ model: m.id }) }));
    items.push('-', ...st.efforts.map((ef) => ({ label: `Esforço: ${EFFORT_NAMES[ef]}`, checked: ef === st.effort, run: () => setSetting({ effort: ef }) })));
    items.push('-', { label: 'Motor: API da Anthropic (créditos)', checked: st.engine !== 'code', run: () => setSetting({ engine: 'api' }) }, { label: 'Motor: Claude Code (sua assinatura)', checked: st.engine === 'code', run: () => useCode().catch((x) => alertBox('Claude', x.message)) });
    items.push('-', { label: 'Configurações do Claude…', run: openSettings });
    menu(e.currentTarget, items);
  });
  async function setSetting(patch) {
    try { st = await call('claude:save-settings', { patch }); await refresh(); } catch (er) { alertBox('Claude', er.message); }
  }

  async function openSettings() {
    if (!st) await refresh();
    if (!st) return;
    const s = st;
    const modelOpts = s.models.map((m) => `<label class="cl-opt"><input type="radio" name="clModel" value="${esc(m.id)}"${m.id === s.model ? ' checked' : ''}><span><b>${esc(m.name)}</b> <small>${esc(price(m))}</small><br><small>${esc(m.blurb || '')}</small></span></label>`).join('');
    const effOpts = s.efforts.map((ef) => `<option value="${ef}"${ef === s.effort ? ' selected' : ''}>${EFFORT_NAMES[ef]} — ${EFFORT_HELP[ef]}</option>`).join('');
    dialog({
      title: 'Configurações do Claude',
      width: 620,
      body: `<div class="cl-settings">
        <fieldset><legend>Como o Claude roda</legend>
          <label class="cl-opt"><input type="radio" name="clEngine" value="code"${s.engine === 'code' ? ' checked' : ''}><span><b>Claude Code — sua assinatura do claude.ai</b><br><small>Usa o Claude Code instalado no computador, com o seu login (Pro/Max). Sem créditos de API. Os limites de uso são os da sua assinatura.</small></span></label>
          <div class="cl-row cl-ccrow"><span class="cl-small" id="clCC">Verificando o Claude Code…</span></div>
          <label class="cl-opt"><input type="radio" name="clEngine" value="api"${s.engine !== 'code' ? ' checked' : ''}><span><b>API da Anthropic</b><br><small>Conta do Console ou chave, cobrado em créditos de API. Permite aprovar cada edição e mostra o custo.</small></span></label>
        </fieldset>
        <fieldset><legend>Chave de API (<a href="https://console.anthropic.com/settings/keys" data-ext="1">criar no Console</a>)</legend>
          <div class="cl-keyrow">${s.keySource === 'saved' ? `Chave salva: <code>${esc(s.keyMask)}</code>` : s.keySource === 'env' ? `Usando a variável ANTHROPIC_API_KEY (<code>${esc(s.keyMask)}</code>)` : 'Nenhuma chave configurada (opcional).'}</div>
          <div class="cl-row"><input type="password" id="clKey" placeholder="${s.keySource ? 'Trocar a chave: sk-ant-...' : 'sk-ant-...'}" autocomplete="off" spellcheck="false"><button class="btn" id="clKeySave">Salvar chave</button>${s.keySource === 'saved' ? '<button class="btn" id="clKeyDel">Remover</button>' : ''}</div>
          <div class="cl-row"><button class="btn" id="clTest">Testar conexão</button><button class="btn" id="clLive">Ver modelos da minha conta</button><span id="clMsg" class="cl-small"></span></div>
        </fieldset>
        <fieldset><legend>Modelo</legend><div class="cl-models">${modelOpts}</div></fieldset>
        <fieldset><legend>Raciocínio</legend>
          <label>Esforço <select id="clEffort">${effOpts}</select></label>
          <label class="cl-check"><input type="checkbox" id="clThink"${s.showThinking ? ' checked' : ''}> Mostrar o resumo do raciocínio do Claude</label>
          <label class="cl-check"><input type="checkbox" id="clFallback"${s.fallbacks ? ' checked' : ''}> Se o modelo recusar um pedido, continuar automaticamente com um modelo alternativo (recomendado)</label>
          <label>Limite de tokens de saída por resposta <input type="number" id="clMax" min="1024" max="128000" step="1024" value="${s.maxTokens}"></label>
        </fieldset>
        <fieldset><legend>Edição</legend>
          <label class="cl-check"><input type="checkbox" id="clApprove"${s.approve ? ' checked' : ''}> Pedir minha aprovação antes de cada edição</label>
          <label>Instruções personalizadas para o modo ${mode === 'latex' ? 'LaTeX' : mode === 'sheet' ? 'Planilhas' : mode === 'slides' ? 'Apresentações' : mode === 'pdf' ? 'Editor de PDF' : 'Documentos'}
            <textarea id="clInstr" rows="4" placeholder="${mode === 'latex' ? 'Ex.: Use biblatex com estilo ABNT. Comente o código em português.' : mode === 'sheet' ? 'Ex.: Use duas casas decimais e cabeçalhos em negrito.' : mode === 'slides' ? 'Ex.: No máximo 5 tópicos por slide; tom informal.' : mode === 'pdf' ? 'Ex.: Resuma em no máximo 5 tópicos e sempre cite as páginas.' : 'Ex.: Escreva no padrão ABNT, tom formal, sem gerundismo.'}">${esc(s.instructions[mode] || '')}</textarea></label>
        </fieldset>
        <div class="cl-small">Gasto estimado até agora: <b>${money(s.spent)}</b> · <a href="https://console.anthropic.com/settings/usage" data-ext="1">Ver uso no Console</a> <button class="btn" id="clZero" style="min-width:0;height:24px;padding:0 8px">Zerar contador</button></div>
      </div>`,
      buttons: [
        {
          label: 'Salvar', primary: true, run: (d) => {
            setSetting({
              engine: d.$('input[name=clEngine]:checked')?.value || s.engine,
              model: d.$('input[name=clModel]:checked')?.value || s.model,
              effort: d.$('#clEffort').value,
              showThinking: d.$('#clThink').checked,
              fallbacks: d.$('#clFallback').checked,
              approve: d.$('#clApprove').checked,
              maxTokens: +d.$('#clMax').value,
              instructions: { [mode]: d.$('#clInstr').value },
            });
          },
        },
        { label: 'Cancelar', cancel: true },
      ],
      onOpen: (d) => {
        const msg = d.$('#clMsg');
        const busyBtn = async (btn, fn) => { btn.disabled = true; msg.textContent = 'Aguarde…'; try { await fn(); } catch (e) { msg.textContent = e.message; } finally { btn.disabled = false; } };
        d.el.addEventListener('click', (e) => { const a = e.target.closest('a[data-ext]'); if (a) { e.preventDefault(); window.api.openExternal(a.href); } });
        d.$('#clKeySave').onclick = (e) => busyBtn(e.target, async () => { st = await call('claude:set-key', { key: d.$('#clKey').value }); d.$('#clKey').value = ''; msg.textContent = 'Chave verificada e salva.'; d.$('.cl-keyrow').innerHTML = `Chave salva: <code>${esc(st.keyMask)}</code>`; refresh(); });
        d.$('#clKeyDel')?.addEventListener('click', (e) => busyBtn(e.target, async () => { st = await call('claude:clear-key'); msg.textContent = 'Chave removida.'; d.$('.cl-keyrow').textContent = st.keySource === 'env' ? 'Usando a variável ANTHROPIC_API_KEY.' : 'Nenhuma chave configurada.'; e.target.remove(); refresh(); }));
        d.$('#clLogout')?.addEventListener('click', (e) => busyBtn(e.target, async () => { st = await call('claude:logout'); d.close(); refresh(true); openSettings(); }));
        call('claude:cc-status').then((c) => {
          const el = d.$('#clCC');
          if (!c.found) { el.innerHTML = 'Claude Code não encontrado neste computador. '; const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Como instalar'; b.onclick = () => call('claude:cc-install'); el.appendChild(b); return; }
          el.textContent = c.loggedIn ? `Conectado como ${c.email || 'conta Claude'}${c.plan ? ` (plano ${c.plan})` : ''}.` : 'Claude Code instalado, mas sem login. ';
          const b = document.createElement('button'); b.className = 'btn'; b.textContent = c.loggedIn ? 'Entrar de novo' : 'Entrar no Claude Code'; b.onclick = () => call('claude:cc-login').then(() => { el.firstChild.textContent = 'Conclua o login na janela do terminal que abriu e depois feche-a. '; });
          el.appendChild(b);
          if (c.loggedIn) { const o = document.createElement('button'); o.className = 'btn'; o.id = 'clCCOut'; o.textContent = 'Sair da conta'; o.onclick = () => busyBtn(o, async () => { await call('claude:cc-logout'); d.close(); refresh(true); openSettings(); }); el.appendChild(o); }
        }).catch(() => {});
        d.$('#clTest').onclick = (e) => busyBtn(e.target, async () => { const r = await call('claude:test'); msg.textContent = `Conectado ✓ (${r.model})`; });
        d.$('#clLive').onclick = (e) => busyBtn(e.target, async () => {
          const list = await call('claude:models');
          d.$('.cl-models').innerHTML = list.map((m) => `<label class="cl-opt${m.available === false ? ' off' : ''}"><input type="radio" name="clModel" value="${esc(m.id)}"${m.id === s.model ? ' checked' : ''}><span><b>${esc(m.name)}</b> <small>${esc(price(m))}</small>${m.available === false ? ' <small class="cl-warn">não disponível na sua conta</small>' : ''}<br><small>${esc(m.blurb || m.id)}</small></span></label>`).join('');
          msg.textContent = `${list.filter((m) => m.available !== false).length} modelos disponíveis.`;
        });
        d.$('#clZero').onclick = async () => { await setSetting({ spent: 0 }); d.$('#clZero').previousElementSibling.previousElementSibling.textContent = money(0); };
      },
    });
  }

  // ---------- cabeçalho / largura ----------
  el.querySelector('.cl-head').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cl]');
    if (!b) return;
    if (b.dataset.cl === 'close') api.close();
    if (b.dataset.cl === 'settings') openSettings();
    if (b.dataset.cl === 'new') api.reset();
  });
  q('.cl-resize').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = el.offsetWidth;
    const move = (ev) => { el.style.width = `${Math.max(300, Math.min(760, startW + startX - ev.clientX))}px`; };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); try { localStorage.setItem('claude-width', el.offsetWidth); } catch { /* ignora */ } window.dispatchEvent(new Event('resize')); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  const listeners = [];
  const api = {
    el,
    get isOpen() { return !el.hidden; },
    get busy() { return busy; },
    open() {
      if (!el.hidden) return;
      el.hidden = false;
      document.body.classList.add('claude-open');
      listeners.forEach((f) => f(true));
      renderChips();
      if (!st) refresh();
      setTimeout(() => input.focus(), 0);
      window.dispatchEvent(new Event('resize'));
    },
    close() {
      if (el.hidden) return;
      const had = el.contains(document.activeElement);
      el.hidden = true;
      if (had) document.querySelector('.ProseMirror, [data-focus-home]')?.focus?.(); // o foco não fica no vazio
      document.body.classList.remove('claude-open');
      listeners.forEach((f) => f(false));
      window.dispatchEvent(new Event('resize'));
    },
    toggle() { if (el.hidden) api.open(); else api.close(); },
    onToggle(f) { listeners.push(f); },
    ask,
    prefill,
    settings: openSettings,
    refreshStatus: () => refresh(true),
    refreshChips: renderChips,
    reset() {
      if (busy) stopTurn();
      call('claude:reset', { conv }).catch(() => {});
      conv = newId();
      convCost = 0;
      log.innerHTML = '';
      refresh();
      input.focus();
    },
    modelMenu: (anchor) => q('.cl-model').dispatchEvent(new MouseEvent('click', { bubbles: true })) && anchor,
  };
  return api;
}
