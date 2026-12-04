// Seleção estilo Kindle: ao selecionar texto aparece um balão compacto com Destacar (cores), Nota, Copiar, Citar,
// Dicionário (Wiktionary), Wikipédia (resumo) e Traduzir. Módulo COMPARTILHADO: funciona em qualquer modo/janela.
//
//   import { attachLookup, HL_COLORS } from '../lookup/index.js';
//   const h = attachLookup(rootElement, {
//     getSelectionText,        // () => string (padrão: window.getSelection().toString())
//     getContext,              // () => ({ page?, ... })  repassado aos callbacks e usado como localizador da citação (page)
//     onHighlight,             // ({ color, category, text, context }) => void   (sem isto, as cores não aparecem)
//     onNote,                  // ({ text, context }) => void                    (sem isto, o botão Nota não aparece)
//     citeItemId,              // id do item da Biblioteca (ou () => id): habilita "Copiar com citação" no estilo padrão
//     enabled,                 // () => boolean (opcional): false suspende o balão (ex.: ferramenta de destaque ativa)
//     prefer,                  // 'below' abre o balão abaixo da seleção (modos que já têm uma barra própria acima)
//     lang,                    // idioma de partida do dicionário/Wikipédia ('pt'|'en'); padrão: detectado do trecho
//   });
//   h.hide();  h.detach();  h.refresh();
//
// Rede: canais lookup:* do processo principal (lookup/ipc.js). Citação: window.api.library.cite.
const STYLE_ID = 'lookup-popover-style';

export const HL_COLORS = [
  { id: 'yellow', hex: '#FFE45E', category: 'Importante' },
  { id: 'blue', hex: '#8CC8FF', category: 'Definição' },
  { id: 'pink', hex: '#FF9DB4', category: 'Dúvida' },
  { id: 'green', hex: '#9EE493', category: 'Citar' },
  { id: 'purple', hex: '#CBA9FF', category: 'Ideia' },
];

const LANGS = [['pt', 'Português'], ['en', 'Inglês'], ['es', 'Espanhol'], ['fr', 'Francês'], ['de', 'Alemão'], ['it', 'Italiano']];

const CSS = `
.lkp { position: fixed; z-index: 100000; font: 13px/1.45 'Segoe UI', system-ui, sans-serif; color: var(--text, #2B2326); user-select: none; -webkit-user-select: none; animation: lkpIn .14s ease-out; }
@keyframes lkpIn { from { opacity: 0; transform: translateY(4px) scale(.98); } to { opacity: 1; transform: none; } }
.lkp-card { background: var(--card, #fff); border-radius: 12px; box-shadow: 0 10px 30px rgba(60,10,25,.22), 0 0 0 1px rgba(60,10,25,.08); overflow: hidden; }
.lkp-bar { display: flex; align-items: center; gap: 2px; padding: 4px; }
.lkp-sep { width: 1px; height: 20px; background: var(--line, #E4DEE0); margin: 0 4px; }
.lkp-dot { width: 22px; height: 22px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px rgba(60,10,25,.18); cursor: pointer; padding: 0; margin: 0 2px; transition: transform .1s; }
.lkp-dot:hover { transform: scale(1.18); }
.lkp-btn { display: inline-flex; align-items: center; gap: 5px; height: 30px; padding: 0 9px; border: 0; border-radius: 8px; background: transparent; color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
.lkp-btn:hover { background: var(--hover, #EAE5E7); }
.lkp-btn.on { background: var(--accent-soft2, #fbe9ee); color: var(--accent-dark, #7d0d2d); box-shadow: inset 0 0 0 1px var(--accent-mid, #e8b6c4); }
.lkp-btn svg { width: 15px; height: 15px; flex: none; }
.lkp-card { display: grid; max-width: calc(100vw - 16px); }
.lkp-panel { contain: inline-size; border-top: 1px solid var(--line, #E4DEE0); min-width: 300px; max-height: 340px; overflow: auto; padding: 12px 14px 12px; user-select: text; -webkit-user-select: text; }
.lkp-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.lkp-title { font-weight: 600; font-size: 14px; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lkp-chips { display: inline-flex; gap: 2px; background: var(--chrome, #F3F0F1); border-radius: 8px; padding: 2px; }
.lkp-chip { border: 0; background: transparent; font: inherit; font-size: 11.5px; padding: 2px 8px; border-radius: 6px; cursor: pointer; color: var(--muted, #6A5D61); }
.lkp-chip.on { background: var(--card, #fff); color: var(--text, #2B2326); box-shadow: 0 1px 2px rgba(60,10,25,.15); font-weight: 600; }
.lkp-pos { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--accent-dark, #7d0d2d); margin: 8px 0 2px; font-weight: 600; }
.lkp-defs { margin: 0; padding-left: 18px; }
.lkp-defs li { margin: 2px 0; }
.lkp-wiki { display: flex; gap: 12px; }
.lkp-wiki img { width: 88px; height: 88px; object-fit: cover; border-radius: 8px; flex: none; background: var(--chrome, #F3F0F1); }
.lkp-desc { color: var(--muted, #6A5D61); font-size: 12px; margin-bottom: 4px; }
.lkp-text { white-space: pre-wrap; }
.lkp-foot { flex-wrap: wrap; display: flex; align-items: center; gap: 10px; margin-top: 10px; font-size: 11.5px; color: var(--muted, #6A5D61); }
.lkp-link { white-space: nowrap; border: 0; background: none; padding: 0; font: inherit; font-size: 12px; color: var(--accent, #A4133C); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.lkp-err { color: var(--muted, #6A5D61); }
.lkp-load { color: var(--muted, #6A5D61); display: flex; align-items: center; gap: 8px; }
.lkp-spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--line, #E4DEE0); border-top-color: var(--accent, #A4133C); animation: lkpSpin .7s linear infinite; }
@keyframes lkpSpin { to { transform: rotate(360deg); } }
`;

const ICONS = {
  note: '<path d="M4 3h12a1 1 0 0 1 1 1v8l-5 5H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M12 17v-4a1 1 0 0 1 1-1h4"/>',
  copy: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/>',
  quote: '<path d="M4 11V8a3 3 0 0 1 3-3M4 11h3v4H4zM11 11V8a3 3 0 0 1 3-3M11 11h3v4h-3z"/>',
  book: '<path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H16v13H5.5A1.5 1.5 0 0 0 4 17.5z"/><path d="M4 17.5A1.5 1.5 0 0 0 5.5 19H16"/>',
  globe: '<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2.5 2.2 2.5 11.8 0 14M10 3c-2.5 2.2-2.5 11.8 0 14"/>',
  translate: '<path d="M3 5h8M7 3v2M5 5c0 3 2 5 5 6M9 5c0 3-2 5-5 6M11 17l3-8 3 8M12 14.5h4"/>',
};
const icon = (n) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = STYLE_ID;
  st.textContent = CSS;
  document.head.append(st);
}

const PT_HINT = /\b(de|que|não|uma|para|com|os|as|do|da|em|é|por|mais|como|dos|são|ao|se|seu|sua)\b|[ãõçáéíóúâêô]/gi;
const EN_HINT = /\b(the|of|and|to|in|is|that|for|it|as|with|was|on|are|by|this|be|from|or|an)\b/gi;
export function guessLang(t) {
  const p = (t.match(PT_HINT) || []).length, e = (t.match(EN_HINT) || []).length;
  return e > p ? 'en' : 'pt';
}
const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

const call = async (ch, arg) => {
  const r = await window.api.call(ch, arg);
  if (r && r.ok) return r.value;
  throw new Error((r && r.error) || 'Falha na consulta.');
};
const open = (url) => { try { window.api.openExternal(url); } catch { /* sem ponte */ } };

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* tenta o método antigo */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;left:-999px';
  document.body.append(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* sem permissão */ }
  ta.remove();
  return ok;
}

export function attachLookup(root, opts = {}) {
  ensureStyle();
  const getText = opts.getSelectionText || (() => String(window.getSelection() || ''));
  let pop = null;
  let panelKind = null;
  let token = 0;
  let down = false;
  let current = '';
  const citeId = () => (typeof opts.citeItemId === 'function' ? opts.citeItemId() : opts.citeItemId) || null;
  const ctx = () => { try { return (opts.getContext && opts.getContext()) || {}; } catch { return {}; } };

  function selRect() {
    const s = window.getSelection();
    if (!s || !s.rangeCount || s.isCollapsed) return null;
    const rg = s.getRangeAt(0);
    if (!root.contains(rg.commonAncestorContainer.nodeType === 3 ? rg.commonAncestorContainer.parentNode : rg.commonAncestorContainer)) return null;
    const rects = [...rg.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) { const b = rg.getBoundingClientRect(); return b.width || b.height ? { first: b, last: b, all: b } : null; }
    return { first: rects[0], last: rects[rects.length - 1], all: rg.getBoundingClientRect() };
  }

  function place() {
    if (!pop) return;
    const r = selRect();
    if (!r) { hide(); return; }
    const w = pop.offsetWidth, hgt = pop.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let x = (r.all.left + r.all.right) / 2 - w / 2;
    x = Math.max(8, Math.min(vw - w - 8, x));
    let y = opts.prefer === 'below' ? r.last.bottom + 10 : r.first.top - hgt - 10;
    if (opts.prefer === 'below' ? y + hgt > vh - 8 : y < 8) y = opts.prefer === 'below' ? Math.max(8, r.first.top - hgt - 10) : Math.min(vh - hgt - 8, r.last.bottom + 10);
    pop.style.left = `${Math.round(x)}px`;
    pop.style.top = `${Math.round(Math.max(8, y))}px`;
  }

  function hide() { token++; panelKind = null; if (pop) { pop.remove(); pop = null; } }

  const btn = (label, ic, onclick, title) => {
    const b = document.createElement('button');
    b.className = 'lkp-btn'; b.type = 'button'; b.title = title || label;
    b.innerHTML = `${ic ? icon(ic) : ''}<span>${label}</span>`;
    b.addEventListener('click', onclick);
    return b;
  };

  function show() {
    const text = getText().replace(/\s+/g, ' ').trim();
    if (!text || !selRect()) { hide(); return; }
    current = text;
    if (pop) { pop.remove(); pop = null; panelKind = null; }
    pop = document.createElement('div');
    pop.className = 'lkp';
    pop.setAttribute('data-lookup-popover', '');
    pop.innerHTML = '<div class="lkp-card"><div class="lkp-bar"></div></div>';
    pop.addEventListener('mousedown', (e) => e.preventDefault()); // não perde a seleção
    pop.addEventListener('pointerdown', (e) => e.stopPropagation());
    const bar = pop.querySelector('.lkp-bar');
    if (opts.onHighlight) {
      for (const c of HL_COLORS) {
        const d = document.createElement('button');
        d.className = 'lkp-dot'; d.type = 'button'; d.style.background = c.hex; d.title = `Destacar — ${c.category}`; d.dataset.color = c.hex;
        d.addEventListener('click', () => { const t = current; const cx = ctx(); hide(); opts.onHighlight({ color: c.hex, category: c.category, text: t, context: cx }); });
        bar.append(d);
      }
      const s = document.createElement('span'); s.className = 'lkp-sep'; bar.append(s);
    }
    if (opts.onNote) bar.append(btn('Nota', 'note', () => { const t = current; const cx = ctx(); hide(); opts.onNote({ text: t, context: cx }); }, 'Anotar este trecho'));
    const copy = btn('Copiar', 'copy', async () => { const ok = await copyText(current); copy.querySelector('span').textContent = ok ? 'Copiado' : 'Falhou'; });
    bar.append(copy);
    if (citeId() && window.api && window.api.library) {
      const cb = btn('Citar', 'quote', async () => {
        try {
          const page = ctx().page;
          const entry = { id: citeId() };
          if (page) { entry.locator = String(page); entry.label = 'page'; }
          const c = await window.api.library.cite({ entries: [entry], format: 'text' });
          const ok = await copyText(`“${current}” ${String(c).trim()}`);
          cb.querySelector('span').textContent = ok ? 'Copiado' : 'Falhou';
        } catch { cb.querySelector('span').textContent = 'Sem citação'; }
      }, 'Copiar com citação (estilo padrão)');
      bar.append(cb);
    }
    const sep = document.createElement('span'); sep.className = 'lkp-sep'; bar.append(sep);
    const kinds = [['define', 'Dicionário', 'book'], ['wiki', 'Wikipédia', 'globe'], ['translate', 'Traduzir', 'translate']];
    for (const [k, label, ic] of kinds) { const b = btn(label, ic, () => openPanel(k)); b.dataset.kind = k; bar.append(b); }
    document.body.append(pop);
    place();
  }

  // ---------- painel de resultado ----------
  function openPanel(kind) {
    if (!pop) return;
    const card = pop.querySelector('.lkp-card');
    for (const b of pop.querySelectorAll('.lkp-btn[data-kind]')) b.classList.toggle('on', b.dataset.kind === kind && panelKind !== kind);
    const old = card.querySelector('.lkp-panel');
    if (old) old.remove();
    if (panelKind === kind) { panelKind = null; place(); return; }
    panelKind = kind;
    const panel = document.createElement('div');
    panel.className = 'lkp-panel';
    card.append(panel);
    run(kind, panel);
    place();
  }

  function header(panel, title, chips, cur, onPick) {
    const hd = document.createElement('div'); hd.className = 'lkp-head';
    const t = document.createElement('div'); t.className = 'lkp-title'; t.textContent = title; hd.append(t);
    if (chips) {
      const c = document.createElement('div'); c.className = 'lkp-chips';
      for (const [id, label] of chips) { const b = document.createElement('button'); b.type = 'button'; b.className = 'lkp-chip' + (id === cur ? ' on' : ''); b.textContent = label; b.dataset.lang = id; b.addEventListener('click', () => onPick(id)); c.append(b); }
      hd.append(c);
    }
    panel.append(hd);
  }
  const loading = (panel, msg) => { const d = document.createElement('div'); d.className = 'lkp-load'; d.innerHTML = `<span class="lkp-spin"></span><span>${msg}</span>`; panel.append(d); return d; };
  const fail = (panel, e) => { const d = document.createElement('div'); d.className = 'lkp-err'; d.textContent = (e && e.message) || 'Não foi possível consultar agora.'; panel.append(d); };
  const foot = (panel, parts) => { const f = document.createElement('div'); f.className = 'lkp-foot'; for (const p of parts) f.append(p); panel.append(f); return f; };
  const link = (label, url) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'lkp-link'; b.textContent = label; b.addEventListener('click', () => open(url)); return b; };
  const note = (t) => { const s = document.createElement('span'); s.textContent = t; return s; };

  async function run(kind, panel) {
    const my = ++token;
    const alive = () => my === token && pop && pop.contains(panel);
    const text = current;
    if (kind === 'define') {
      const word = text.split(' ')[0].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      let lang = lsGet('lookup-dict-lang', '') || opts.lang || guessLang(text);
      const go = async (l) => {
        lang = l; lsSet('lookup-dict-lang', l);
        panel.replaceChildren();
        header(panel, word, [['pt', 'PT'], ['en', 'EN']], l, go);
        const ld = loading(panel, 'Buscando definição…');
        try {
          const r = await call('lookup:define', { word, lang: l });
          if (!alive()) return;
          ld.remove();
          for (const e of r.entries) {
            const p = document.createElement('div'); p.className = 'lkp-pos'; p.textContent = e.pos || 'definição'; panel.append(p);
            const ol = document.createElement('ol'); ol.className = 'lkp-defs';
            for (const d of e.defs) { const li = document.createElement('li'); li.textContent = d; ol.append(li); }
            panel.append(ol);
          }
          foot(panel, [note(`fonte: ${r.source}`), link('abrir no Wiktionary', r.url)]);
        } catch (e) { if (alive()) { ld.remove(); fail(panel, e); } }
        place();
      };
      go(lang);
    } else if (kind === 'wiki') {
      let lang = lsGet('lookup-wiki-lang', '') || opts.lang || guessLang(text);
      const go = async (l) => {
        lang = l; lsSet('lookup-wiki-lang', l);
        panel.replaceChildren();
        header(panel, text.length > 60 ? text.slice(0, 57) + '…' : text, [['pt', 'PT'], ['en', 'EN']], l, go);
        const ld = loading(panel, 'Buscando na Wikipédia…');
        try {
          const r = await call('lookup:wiki', { term: text, lang: l });
          if (!alive()) return;
          ld.remove();
          const box = document.createElement('div'); box.className = 'lkp-wiki';
          if (r.thumbnail) { const im = document.createElement('img'); im.src = r.thumbnail; im.alt = ''; im.referrerPolicy = 'no-referrer'; im.addEventListener('load', place); box.append(im); }
          const col = document.createElement('div');
          const t = document.createElement('div'); t.className = 'lkp-title'; t.style.whiteSpace = 'normal'; t.textContent = r.title; col.append(t);
          if (r.description) { const d = document.createElement('div'); d.className = 'lkp-desc'; d.textContent = r.description; col.append(d); }
          const x = document.createElement('div'); x.className = 'lkp-text'; x.textContent = r.extract.length > 700 ? r.extract.slice(0, 697) + '…' : r.extract; col.append(x);
          box.append(col); panel.append(box);
          foot(panel, [note(`Wikipédia (${r.lang})`), link('abrir artigo', r.url)]);
        } catch (e) { if (alive()) { ld.remove(); fail(panel, e); } }
        place();
      };
      go(lang);
    } else {
      let to = lsGet('lookup-translate-to', '') || (guessLang(text) === 'pt' ? 'en' : 'pt');
      const go = async (l) => {
        to = l; lsSet('lookup-translate-to', l);
        panel.replaceChildren();
        header(panel, 'Traduzir para', [['pt', 'PT'], ['en', 'EN'], ['es', 'ES'], ['fr', 'FR'], ['de', 'DE'], ['it', 'IT']].filter((c) => LANGS.some((x) => x[0] === c[0])), l, go);
        const ld = loading(panel, 'Traduzindo…');
        const gurl = `https://translate.google.com/?sl=auto&tl=${l}&text=${encodeURIComponent(text.slice(0, 1500))}&op=translate`;
        try {
          const r = await call('lookup:translate', { text, from: 'auto', to: l });
          if (!alive()) return;
          ld.remove();
          const x = document.createElement('div'); x.className = 'lkp-text'; x.textContent = r.text; panel.append(x);
          const cp = link('copiar', '#'); cp.addEventListener('click', async () => { cp.textContent = (await copyText(r.text)) ? 'copiado' : 'falhou'; });
          foot(panel, [note(r.note || (r.service ? `traduzido por ${r.service}` : '')), cp, link('Google Tradutor', r.googleUrl || gurl)]);
        } catch (e) {
          if (!alive()) return;
          ld.remove(); fail(panel, e);
          foot(panel, [link('abrir no Google Tradutor', gurl)]);
        }
        place();
      };
      go(to);
    }
  }

  // ---------- eventos ----------
  const evaluate = () => {
    if (down) return;
    if (opts.enabled && !opts.enabled()) { hide(); return; }
    const t = getText().trim();
    if (t && selRect()) show(); else hide();
  };
  const onDown = (e) => { if (pop && pop.contains(e.target)) return; down = true; if (pop) { hide(); try { window.getSelection().removeAllRanges(); } catch { /* ok */ } } }; // clicar fora fecha e solta a seleção (senão o balão reaparece ao soltar o mouse)
  const onUp = (e) => { if (pop && pop.contains(e.target)) return; if (!down) return; down = false; setTimeout(evaluate, 12); };
  const onKey = (e) => { if (e.key === 'Escape') hide(); else if (e.shiftKey || /^(Arrow|Home|End)/.test(e.key)) setTimeout(() => { down = false; evaluate(); }, 30); };
  const onSel = () => { const s = window.getSelection(); if (s && s.isCollapsed && pop && !down) hide(); };
  const onScroll = () => { if (pop) requestAnimationFrame(place); };
  root.addEventListener('mousedown', onDown);
  document.addEventListener('mouseup', onUp);
  root.addEventListener('keyup', onKey);
  document.addEventListener('selectionchange', onSel);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);
  const onDocDown = (e) => { if (pop && !pop.contains(e.target) && !root.contains(e.target)) { hide(); try { window.getSelection().removeAllRanges(); } catch { /* ok */ } } };
  document.addEventListener('mousedown', onDocDown, true);

  return {
    hide,
    refresh: evaluate,
    detach() { hide(); root.removeEventListener('mousedown', onDown); document.removeEventListener('mouseup', onUp); root.removeEventListener('keyup', onKey); document.removeEventListener('selectionchange', onSel); window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onScroll); document.removeEventListener('mousedown', onDocDown, true); },
  };
}
