// Consulta rápida de trechos selecionados (dicionário, Wikipédia, tradução) — canais "lookup:*" (processo principal).
// Respostas { ok, value | error } (como os demais canais de window.api.call). Rede só aqui, com tempo limite, cache em memória
// e User-Agent educado, sem dados pessoais. Para testes: LOOKUP_MOCK=<arquivo .json> troca toda a rede por respostas fixas
//   { define: {...}, wiki: {...}, translate: { text, service, note }, engine: { claude: false } }
//
//   lookup:define    { word, lang('pt'|'en') } -> { word, lang, source, url, entries: [{ pos, defs: [string] }] }
//   lookup:wiki      { term, lang('pt'|'en') } -> { title, lang, description, extract, thumbnail, url }
//   lookup:translate { text, from('auto'|código), to(código) } -> { text, from, to, service: 'Claude'|'MyMemory', note, googleUrl }
//   lookup:engine    {} -> { claude: boolean }
'use strict';
const fs = require('fs');

const TIMEOUT = 9000;
const CACHE_MAX = 300;
const cache = new Map();
const cget = (k) => { const v = cache.get(k); if (v && v.t > Date.now()) return v.v; cache.delete(k); return undefined; };
const cset = (k, v) => { if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); cache.set(k, { v, t: Date.now() + 6 * 3600e3 }); return v; };

function ua() {
  let v = '1';
  try { v = require('electron').app.getVersion(); } catch { /* fora do Electron */ }
  return `EditorDeDocumentos/${v} (leitor de referencias; consulta de trechos)`;
}
async function getJson(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': ua(), Accept: 'application/json', 'Api-User-Agent': ua() } });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return await r.json();
  } catch (e) { if (e.name === 'AbortError') throw new Error('A consulta demorou demais. Verifique a internet.'); throw e; } finally { clearTimeout(t); }
}
const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();
const LANG = /^[a-z]{2,3}$/;
const cleanTerm = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200);
const httpErr = (e) => e && (e.status === 404 || /^HTTP /.test(e.message));

// ---------- dicionário (Wiktionary) ----------
async function defineIn(word, lang, prefer) {
  const j = await getJson(`https://${lang}.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`);
  const keys = Object.keys(j);
  const key = keys.find((k) => k === prefer) || keys.find((k) => k === lang) || keys[0];
  if (!key) return null;
  const entries = (j[key] || []).map((e) => ({ pos: stripHtml(e.partOfSpeech), defs: (e.definitions || []).map((d) => stripHtml(d.definition)).filter(Boolean).slice(0, 5) })).filter((e) => e.defs.length).slice(0, 5);
  return entries.length ? { word, lang, source: `${lang}.wiktionary.org`, url: `https://${lang}.wiktionary.org/wiki/${encodeURIComponent(word)}`, entries } : null;
}
async function define({ word, lang = 'pt' }) {
  word = cleanTerm(word).split(' ')[0].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!word) throw new Error('Selecione uma palavra.');
  lang = LANG.test(lang) ? lang : 'pt';
  const k = `d|${lang}|${word.toLowerCase()}`;
  const hit = cget(k); if (hit) return hit;
  const tries = [[word, lang, lang], [word.toLowerCase(), lang, lang], [word.toLowerCase(), lang === 'pt' ? 'en' : 'pt', lang]];
  const seen = new Set();
  for (const [w, l, pref] of tries) {
    const id = w + l; if (seen.has(id)) continue; seen.add(id);
    try { const r = await defineIn(w, l, pref); if (r) return cset(k, r); } catch (e) { if (!httpErr(e)) throw e; }
  }
  throw new Error(`Nenhuma definição encontrada para “${word}”.`);
}

// ---------- Wikipédia ----------
async function summary(title, lang) {
  const j = await getJson(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`);
  if (!j || !j.extract) return null;
  return { title: j.title, lang, description: j.description || '', extract: j.extract, thumbnail: (j.thumbnail && j.thumbnail.source) || '', url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(j.title)}`, disambiguation: j.type === 'disambiguation' };
}
async function wiki({ term, lang = 'pt' }) {
  term = cleanTerm(term);
  if (!term) throw new Error('Selecione um termo.');
  lang = LANG.test(lang) ? lang : 'pt';
  const k = `w|${lang}|${term.toLowerCase()}`;
  const hit = cget(k); if (hit) return hit;
  const langs = lang === 'en' ? ['en'] : [lang, 'en'];
  for (const l of langs) {
    try { const r = await summary(term, l); if (r) return cset(k, r); } catch (e) { if (!httpErr(e)) throw e; }
    try {
      const s = await getJson(`https://${l}.wikipedia.org/w/rest.php/v1/search/title?q=${encodeURIComponent(term)}&limit=1`);
      const p = s && s.pages && s.pages[0];
      if (p) { const r = await summary(p.title, l); if (r) return cset(k, r); }
    } catch (e) { if (!httpErr(e)) throw e; }
  }
  throw new Error(`Nenhum artigo encontrado para “${term}”.`);
}

// ---------- tradução ----------
const NAMES = { pt: 'português (Brasil)', en: 'inglês', es: 'espanhol', fr: 'francês', de: 'alemão', it: 'italiano', ja: 'japonês', zh: 'chinês', ru: 'russo', la: 'latim' };
const STOP = {
  pt: /\b(de|que|não|uma|para|com|os|as|do|da|em|é|por|mais|como|dos|foi|são|ao|se|seu|sua)\b/gi,
  en: /\b(the|of|and|to|in|is|that|for|it|as|with|was|on|are|by|this|be|from|or|an)\b/gi,
  es: /\b(el|los|las|que|de|y|en|un|una|por|con|para|es|del|se|su)\b/gi,
  fr: /\b(le|la|les|des|et|est|que|dans|pour|une|du|qui|pas|sur)\b/gi,
  de: /\b(der|die|das|und|ist|nicht|ein|eine|mit|den|von|zu|auf)\b/gi,
};
function guessLang(t) {
  let best = 'en', n = 0;
  for (const [l, re] of Object.entries(STOP)) { const c = (t.match(re) || []).length; if (c > n) { n = c; best = l; } }
  if (!n && /[ãõçáéíóúâêô]/i.test(t)) return 'pt';
  return best;
}
const googleUrl = (text, from, to) => `https://translate.google.com/?sl=${from || 'auto'}&tl=${to}&text=${encodeURIComponent(text.slice(0, 1500))}&op=translate`;
function chunks(text, max = 440) {
  const parts = text.match(/[^.!?;\n]+[.!?;]*\s*/g) || [text];
  const out = []; let cur = '';
  for (const p of parts) {
    if ((cur + p).length > max && cur) { out.push(cur); cur = ''; }
    if (p.length > max) { for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max)); } else cur += p;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
async function myMemory(text, from, to) {
  const out = [];
  for (const part of chunks(text)) {
    const j = await getJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(part.trim())}&langpair=${from}|${to}`);
    if (!j || !j.responseData || (j.responseStatus && Number(j.responseStatus) !== 200)) throw new Error((j && j.responseDetails) || 'O serviço de tradução não respondeu.');
    out.push(stripHtml(j.responseData.translatedText));
  }
  return out.join(' ');
}
async function translate({ text, from = 'auto', to = 'pt' }, claude) {
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 2400);
  if (!text) throw new Error('Selecione um trecho para traduzir.');
  to = LANG.test(to) ? to : 'pt';
  const f = from === 'auto' || !LANG.test(from) ? guessLang(text) : from;
  const k = `t|${f}|${to}|${text}`;
  const hit = cget(k); if (hit) return hit;
  if (f === to) return { text, from: f, to, service: '', note: 'O trecho já está nesse idioma.', googleUrl: googleUrl(text, f, to) };
  if (claude && (await claude.available())) {
    try {
      const out = await claude.ask({ system: 'Você é um tradutor. Traduza o texto do usuário com fidelidade e naturalidade. Responda somente com a tradução, sem comentários, aspas extras nem explicações.', prompt: `Traduza de ${NAMES[f] || f} para ${NAMES[to] || to}:\n\n${text}`, maxTokens: 1500 });
      if (out) return cset(k, { text: out.trim(), from: f, to, service: 'Claude', note: 'traduzido por Claude', googleUrl: googleUrl(text, f, to) });
    } catch { /* cai no serviço gratuito */ }
  }
  const t = await myMemory(text, f, to);
  return cset(k, { text: t, from: f, to, service: 'MyMemory', note: 'traduzido por MyMemory (serviço gratuito)', googleUrl: googleUrl(text, f, to) });
}

module.exports = function register(ipcMain, _getWin, opts = {}) {
  let mock = null;
  if (process.env.LOOKUP_MOCK) { try { mock = JSON.parse(fs.readFileSync(process.env.LOOKUP_MOCK, 'utf8')); } catch { mock = null; } }
  const claude = opts.claude || null;
  const mocked = (name) => { const m = mock[name]; if (m == null) throw new Error('Sem resposta simulada.'); if (m.error) throw new Error(m.error); return m; };
  const handle = (ch, fn) => ipcMain.handle('lookup:' + ch, async (_e, a) => {
    try { return { ok: true, value: mock ? mocked(ch) : await fn(a || {}) }; } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
  });
  handle('define', define);
  handle('wiki', wiki);
  handle('translate', (a) => translate(a, claude));
  handle('engine', async () => ({ claude: !!(claude && (await claude.available())) }));
  return { define, wiki, translate };
};
module.exports.translate = translate;
module.exports.guessLang = guessLang;
