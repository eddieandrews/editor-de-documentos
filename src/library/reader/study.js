// Estudo: todas as anotações da Biblioteca (filtros por projeto, coleção, etiqueta, cor e tipo), cartões de revisão gerados dos
// destaques com repetição espaçada (estilo SM-2, atalhos 1–4) e exportação das notas para Markdown / área de transferência.
//
//   import { renderStudy } from './reader/study.js';
//   const s = renderStudy(containerEl, { tab?: 'notes'|'cards'|'review' })  ->  { destroy(), refresh(), dueCount() }
//
// Cartões ficam na própria anotação (annotation.card = { front, due(ms), interval(dias), ease, reps, lapses, last }), portanto
// são salvos e sincronizados com a Biblioteca sem tabelas novas. Mesma API do módulo: mountStudy(container) devolve true.
import { ensureReaderStyle } from './style.js';
import { HL_COLORS, TYPE_LABEL, categoryOf, copyRich, downloadText, esc, refLabel, safeName, sortAnns, toHtml, toMarkdown } from './annot.js';
import { openReader } from './index.js';

const lib = () => window.api.library;
const DAY = 86400000;
const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

// ---------- repetição espaçada (SM-2 adaptado) ----------
// nota: 1 = errei, 2 = difícil, 3 = bom, 4 = fácil. Retorna o novo estado do cartão.
export function schedule(card, grade, now = Date.now()) {
  const c = { front: '', ease: 2.5, interval: 0, reps: 0, lapses: 0, ...card };
  const q = { 1: 1, 2: 3, 3: 4, 4: 5 }[grade] || 4;
  if (grade === 1) {
    c.lapses += 1; c.reps = 0; c.interval = 0; c.ease = Math.max(1.3, c.ease - 0.2);
    c.due = now + 10 * 60000;
  } else {
    c.reps += 1;
    if (c.reps === 1) c.interval = grade === 4 ? 4 : grade === 2 ? 1 : 2;
    else if (c.reps === 2) c.interval = grade === 4 ? 7 : grade === 2 ? 3 : 5;
    else c.interval = Math.max(c.interval + 1, Math.round(c.interval * c.ease * (grade === 2 ? 0.85 : grade === 4 ? 1.3 : 1)));
    c.ease = Math.max(1.3, c.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
    c.due = now + c.interval * DAY;
  }
  c.last = now;
  return c;
}
export const intervalLabel = (card, grade) => {
  const n = schedule(card, grade, 0);
  if (grade === 1) return '10 min';
  return n.interval === 1 ? '1 dia' : `${n.interval} dias`;
};
export const newCard = () => ({ front: '', due: Date.now(), interval: 0, ease: 2.5, reps: 0, lapses: 0, last: 0 });
export const isDue = (a, now = Date.now()) => !!a.card && (a.card.due || 0) <= now;

function defaultFront(a, ref) {
  if (a.card && a.card.front) return a.card.front;
  if (a.comment) return a.comment;
  const cat = a.category || categoryOf(a.color);
  const where = `${ref ? ref + ', ' : ''}p. ${a.page}`;
  if (a.type === 'area') return `O que mostra a figura de ${where}?`;
  if (cat === 'Definição') return `Qual é a definição apresentada em ${where}?`;
  if (cat === 'Dúvida') return `Você marcou uma dúvida em ${where}. Qual é a resposta?`;
  return `Qual é a ideia destacada em ${where}?`;
}

export function renderStudy(container, opts = {}) {
  ensureReaderStyle();
  container.replaceChildren();
  const root = document.createElement('div');
  root.className = 'st';
  container.append(root);
  const S = {
    tab: opts.tab || (lsGet('study-tab', 'notes') === 'cards' ? 'cards' : 'notes'), rows: [], meta: new Map(), projects: [], collections: [], tags: [],
    f: { project: '', collection: '', tag: '', text: '', type: 'all', colors: new Set() },
    review: null, destroyed: false,
  };
  let offChange = null, timer = 0;

  // ---------- dados ----------
  async function load() {
    const q = {};
    if (S.f.project) q.project = S.f.project;
    if (S.f.collection) q.collection = S.f.collection;
    if (S.f.tag) q.tags = [S.f.tag];
    if (S.f.text.trim()) q.text = S.f.text.trim();
    const [rows, items] = await Promise.all([lib().listAnnotations(q), lib().list({ ...q, text: undefined, limit: 0, light: true })]);
    if (S.destroyed) return;
    S.meta = new Map(items.items.map((i) => [i.id, i]));
    const textQ = S.f.text.trim().toLowerCase();
    S.rows = rows.filter((r) => {
      const a = r.annotation;
      if (S.f.colors.size && !S.f.colors.has(String(a.color).toLowerCase())) return false;
      if (S.f.type === 'text' && !(a.type === 'highlight' || a.type === 'underline')) return false;
      if (S.f.type === 'note' && !(a.type === 'note' || a.comment)) return false;
      if (S.f.type === 'fig' && !(a.type === 'area' || a.type === 'ink')) return false;
      void textQ;
      return true;
    });
  }
  async function loadFilters() {
    const [p, c, t] = await Promise.all([lib().projects(), lib().collections(), lib().tags()]);
    if (S.destroyed) return;
    S.projects = p; S.collections = c; S.tags = t;
  }
  const itemOf = (r) => S.meta.get(r.itemId) || { id: r.itemId, title: r.title, citeKey: r.citeKey, author: [], files: [] };
  const allCards = () => S.rows.filter((r) => r.annotation.card);
  const dueCards = () => allCards().filter((r) => isDue(r.annotation)).sort((a, b) => a.annotation.card.due - b.annotation.card.due);
  const dueCount = () => dueCards().length;

  async function saveCard(r, card) {
    r.annotation.card = card;
    try { await lib().updateAnnotation({ id: r.itemId, annotationId: r.annotation.id, patch: { card } }); } catch (e) { toast('Não foi possível salvar o cartão: ' + e.message); }
  }
  function toast(m) {
    const t = document.createElement('div'); t.className = 'rd-toast'; t.style.position = 'fixed'; t.textContent = m;
    document.body.append(t); setTimeout(() => t.remove(), 2600);
  }

  // ---------- estrutura ----------
  function shell() {
    root.innerHTML = `<div class="st-head"><h2>Estudo</h2>
      <div class="st-seg"><button data-tab="notes">Anotações</button><button data-tab="cards">Cartões</button><button data-tab="review">Revisar <span class="st-badge" hidden></span></button></div>
      <span style="flex:1"></span><span class="st-tools"></span></div>
      <div class="st-bar" data-bar></div><div class="st-body"></div>`;
    for (const b of root.querySelectorAll('.st-seg button')) b.addEventListener('click', () => go(b.dataset.tab));
  }
  function go(tab) {
    S.tab = tab; if (tab !== 'review') lsSet('study-tab', tab);
    if (tab === 'review') S.review = null;
    paint();
  }
  const optList = (arr, val, label, cur, all) => `<option value="">${all}</option>${arr.map((x) => `<option value="${esc(val(x))}"${val(x) === cur ? ' selected' : ''}>${esc(label(x))}</option>`).join('')}`;

  function paintBar() {
    const bar = root.querySelector('[data-bar]');
    for (const b of root.querySelectorAll('.st-seg button')) b.classList.toggle('on', b.dataset.tab === S.tab);
    const badge = root.querySelector('.st-badge'); const n = dueCount(); badge.hidden = !n; badge.textContent = n;
    if (S.tab === 'review') { bar.hidden = true; return; }
    bar.hidden = false;
    bar.innerHTML = `<select data-f="project" title="Projeto">${optList(S.projects, (p) => p.id, (p) => p.name, S.f.project, 'Todos os projetos')}</select>
      <select data-f="collection" title="Coleção">${optList(S.collections, (c) => c.id, (c) => c.name, S.f.collection, 'Todas as coleções')}</select>
      <select data-f="tag" title="Etiqueta">${optList(S.tags, (t) => t.tag, (t) => `${t.tag} (${t.count})`, S.f.tag, 'Todas as etiquetas')}</select>
      <select data-f="type"><option value="all">Todos os tipos</option><option value="text"${S.f.type === 'text' ? ' selected' : ''}>Destaques</option><option value="note"${S.f.type === 'note' ? ' selected' : ''}>Notas e comentários</option><option value="fig"${S.f.type === 'fig' ? ' selected' : ''}>Figuras e desenhos</option></select>
      <span class="colors" style="display:inline-flex;gap:4px">${HL_COLORS.map((c) => `<button class="st-chip dot${S.f.colors.has(c.hex.toLowerCase()) ? ' on' : ''}" data-color="${c.hex}" style="background:${c.hex}" title="${c.category}"></button>`).join('')}</span>
      <input data-f="text" type="search" placeholder="Buscar nas anotações" value="${esc(S.f.text)}" style="width:200px">`;
    bar.querySelectorAll('select').forEach((s) => s.addEventListener('change', async () => { S.f[s.dataset.f] = s.value; await load(); paint(); }));
    bar.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', async () => { const k = b.dataset.color.toLowerCase(); S.f.colors.has(k) ? S.f.colors.delete(k) : S.f.colors.add(k); await load(); paint(); }));
    const inp = bar.querySelector('input'); let t = 0;
    inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { S.f.text = inp.value; await load(); paint(true); }, 260); });
  }

  function paintTools() {
    const tools = root.querySelector('.st-tools');
    tools.innerHTML = S.tab === 'review' ? '' : `<button class="st-btn" data-x="copy" title="Copiar as notas filtradas em Markdown">Copiar Markdown</button><button class="st-btn" data-x="rich" title="Copiar com formatação, para colar no Documentos">Copiar para o Documentos</button><button class="st-btn" data-x="file">Baixar .md</button>`;
    tools.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', () => exportNotes(b.dataset.x)));
  }

  function groups(rows) {
    const m = new Map();
    for (const r of rows) { if (!m.has(r.itemId)) m.set(r.itemId, []); m.get(r.itemId).push(r.annotation); }
    return [...m.entries()].map(([id, anns]) => ({ id, item: itemOf({ itemId: id, ...rows.find((r) => r.itemId === id) }), anns: sortAnns(anns) }));
  }

  function exportText() {
    const proj = S.projects.find((p) => p.id === S.f.project);
    const out = [`# ${proj ? 'Notas — ' + proj.name : 'Notas de estudo'}`, ''];
    const html = [`<h2>${esc(proj ? 'Notas — ' + proj.name : 'Notas de estudo')}</h2>`];
    for (const g of groups(S.rows)) {
      const ref = refLabel(g.item);
      out.push(`## ${g.item.title || 'Sem título'}${ref ? ` (${ref})` : ''}`, '', toMarkdown(g.item, g.anns, { heading: false }).replace(/^## /gm, '### '));
      html.push(`<h3>${esc(g.item.title || 'Sem título')}${ref ? ` (${esc(ref)})` : ''}</h3>${toHtml(g.item, g.anns, { heading: false })}`);
    }
    return { md: out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n', html: html.join('') };
  }
  async function exportNotes(kind) {
    if (!S.rows.length) { toast('Não há anotações para exportar'); return; }
    const { md, html } = exportText();
    if (kind === 'file') downloadText(`${safeName((S.projects.find((p) => p.id === S.f.project) || {}).name || 'notas-de-estudo')}.md`, md);
    else { const ok = await copyRich({ text: md, html: kind === 'rich' ? html : undefined }); toast(ok ? (kind === 'rich' ? 'Copiado com formatação' : 'Markdown copiado') : 'Não foi possível copiar'); }
  }

  // ---------- anotações ----------
  function paintNotes(body) {
    if (!S.rows.length) { body.innerHTML = '<div class="st-empty"><b>Nenhuma anotação ainda</b>Abra um PDF da Biblioteca e destaque trechos, escreva notas ou capture figuras: tudo aparece aqui.</div>'; return; }
    for (const g of groups(S.rows)) {
      const head = document.createElement('div'); head.className = 'st-grp';
      head.innerHTML = `<b>${esc(g.item.title || 'Sem título')}</b><span>${esc(refLabel(g.item))}</span><span>${g.anns.length} ${g.anns.length === 1 ? 'anotação' : 'anotações'}</span>`;
      body.append(head);
      for (const a of g.anns) {
        const r = S.rows.find((x) => x.annotation.id === a.id);
        const d = document.createElement('div'); d.className = 'st-card'; d.dataset.id = a.id; d.style.setProperty('--c', a.color);
        const cat = a.category || categoryOf(a.color);
        d.innerHTML = `<div class="m"><b>p. ${a.page}</b><span>${esc(TYPE_LABEL[a.type] || a.type)}${cat ? ' · ' + esc(cat) : ''}</span><span class="sp"></span><span class="acts"><button data-x="open">Abrir no leitor</button><button data-x="card" class="${a.card ? 'on' : ''}">${a.card ? 'Cartão ✓' : 'Criar cartão'}</button></span></div>${a.text ? `<div class="q">${esc(a.text)}</div>` : ''}${a.image ? `<img src="${a.image}" alt="">` : ''}${a.comment ? `<div class="c">${esc(a.comment)}</div>` : ''}`;
        d.querySelector('[data-x="open"]').addEventListener('click', () => { const f = a.fileId || ((g.item.files || [])[0] || {}).id; openReader(g.id, f, { page: a.page }); });
        d.querySelector('[data-x="card"]').addEventListener('click', async (e) => {
          const has = !!a.card; await saveCard(r, has ? null : newCard());
          e.target.textContent = has ? 'Criar cartão' : 'Cartão ✓'; e.target.classList.toggle('on', !has); paintBar();
        });
        body.append(d);
      }
    }
  }

  // ---------- cartões ----------
  function paintCards(body) {
    const cards = allCards();
    const cands = S.rows.filter((r) => !r.annotation.card && (r.annotation.type === 'highlight' || r.annotation.type === 'underline' || r.annotation.type === 'area') && (r.annotation.text || r.annotation.image));
    const top = document.createElement('div'); top.className = 'st-grp'; top.style.alignItems = 'center';
    top.innerHTML = `<b>${cards.length} ${cards.length === 1 ? 'cartão' : 'cartões'}</b><span>${dueCount()} para hoje</span><span style="flex:1"></span>`;
    const gen = document.createElement('button'); gen.className = 'st-btn pri'; gen.dataset.x = 'gen'; gen.textContent = cands.length ? `Gerar cartões dos destaques (${cands.length})` : 'Sem destaques novos para gerar';
    gen.disabled = !cands.length;
    gen.addEventListener('click', async () => { gen.disabled = true; for (const r of cands) await saveCard(r, newCard()); toast(`${cands.length} cartões criados`); paint(); });
    top.append(gen);
    if (dueCount()) { const rv = document.createElement('button'); rv.className = 'st-btn'; rv.textContent = 'Revisar agora'; rv.addEventListener('click', () => go('review')); top.append(rv); }
    body.append(top);
    if (!cards.length) { body.insertAdjacentHTML('beforeend', '<div class="st-empty"><b>Nenhum cartão</b>Use “Gerar cartões dos destaques” ou “Criar cartão” em uma anotação. A frente é o contexto ou a pergunta (editável); o verso é o trecho destacado.</div>'); return; }
    for (const r of cards.sort((a, b) => a.annotation.card.due - b.annotation.card.due)) {
      const a = r.annotation, it = itemOf(r);
      const d = document.createElement('div'); d.className = 'st-card'; d.dataset.id = a.id; d.style.setProperty('--c', a.color);
      const due = a.card.due <= Date.now() ? 'para hoje' : `em ${Math.max(1, Math.round((a.card.due - Date.now()) / DAY))} d`;
      d.innerHTML = `<div class="m"><b>${esc(it.title || '')}</b><span>p. ${a.page} · ${due} · intervalo ${a.card.interval} d</span><span class="sp"></span><span class="acts"><button data-x="del">Remover</button></span></div><label style="font-size:11.5px;color:var(--st-muted)">Frente</label><textarea class="st-front-edit" rows="2" placeholder="${esc(defaultFront(a, refLabel(it)))}">${esc(a.card.front || '')}</textarea><div class="c" style="font-style:normal"><b style="font-size:11.5px">Verso:</b> ${esc(a.text || '(figura)')}</div>`;
      const ta = d.querySelector('textarea');
      ta.addEventListener('change', () => saveCard(r, { ...a.card, front: ta.value.trim() }));
      d.querySelector('[data-x="del"]').addEventListener('click', async () => { await saveCard(r, null); paint(); });
      body.append(d);
    }
  }

  // ---------- revisão ----------
  function paintReview(body) {
    const queue = S.review ? S.review.queue : dueCards().map((r) => r);
    if (!S.review) S.review = { queue: [...queue], i: 0, shown: false, done: 0, editing: false };
    const R = S.review;
    const r = R.queue[R.i];
    if (!r) {
      const total = allCards().length;
      body.innerHTML = `<div class="st-done"><div class="ico">${R.done ? '🎉' : '✓'}</div><h3 style="margin:8px 0 4px">${R.done ? `Revisão concluída: ${R.done} ${R.done === 1 ? 'cartão' : 'cartões'}` : 'Nada para revisar hoje'}</h3><p style="color:var(--st-muted)">${total ? `Você tem ${total} ${total === 1 ? 'cartão' : 'cartões'} no total. Volte amanhã.` : 'Crie cartões a partir dos seus destaques na aba Cartões.'}</p></div>`;
      return;
    }
    const a = r.annotation, it = itemOf(r);
    const ref = refLabel(it);
    const front = defaultFront(a, ref);
    const left = R.queue.length - R.i;
    body.innerHTML = `<div class="st-rev"><div class="st-stat"><span><b>${left}</b> ${left === 1 ? 'restante' : 'restantes'}</span><span>·</span><span>${R.done} revisados</span></div>
      <div class="st-face" style="--c:${a.color}"><div class="lab">Frente</div><div class="big" data-front>${esc(front)}</div>
      ${R.shown ? `<div class="back"><div class="lab">Verso</div><div class="big">${esc(a.text || '')}</div>${a.image ? `<img src="${a.image}" style="max-width:100%;max-height:260px;border-radius:8px;margin-top:8px">` : ''}${a.comment && a.card.front ? `<div class="src" style="margin-top:8px;font-style:italic">${esc(a.comment)}</div>` : ''}<div class="src" style="margin-top:10px">${esc(it.title || '')}${ref ? ` · ${esc(ref)}` : ''} · p. ${a.page}</div></div>` : ''}</div>
      ${R.shown ? `<div class="st-grade">${[['1', 'Errei'], ['2', 'Difícil'], ['3', 'Bom'], ['4', 'Fácil']].map(([g, l]) => `<button class="g${g}" data-g="${g}"><span>${l}</span><small>${intervalLabel(a.card, +g)}</small><kbd>${g}</kbd></button>`).join('')}</div>` : '<button class="st-show" data-show>Mostrar resposta <span style="opacity:.7;font-weight:400">(Espaço)</span></button>'}
      <div style="display:flex;gap:8px;justify-content:center"><button class="st-btn" data-x="edit">Editar frente</button><button class="st-btn" data-x="open">Abrir no leitor</button></div></div>`;
    body.querySelector('[data-show]')?.addEventListener('click', () => { R.shown = true; paint(true); });
    body.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => grade(+b.dataset.g)));
    body.querySelector('[data-x="open"]').addEventListener('click', () => openReader(r.itemId, a.fileId, { page: a.page }));
    body.querySelector('[data-x="edit"]').addEventListener('click', () => {
      const el = body.querySelector('[data-front]');
      el.innerHTML = `<textarea class="st-front-edit" rows="3">${esc(a.card.front || front)}</textarea>`;
      const ta = el.querySelector('textarea'); ta.focus();
      ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') paint(true); });
      ta.addEventListener('blur', async () => { await saveCard(r, { ...a.card, front: ta.value.trim() }); paint(true); });
    });
  }
  async function grade(g) {
    const R = S.review; if (!R || !R.shown) return;
    const r = R.queue[R.i]; if (!r) return;
    const next = schedule(r.annotation.card, g);
    await saveCard(r, next);
    R.done++;
    if (g === 1) R.queue.push(r); // volta ao fim da fila
    R.i++; R.shown = false;
    paint(true);
  }
  function onKey(e) {
    if (S.destroyed || S.tab !== 'review' || !root.isConnected) return;
    const t = e.target; if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
    if (document.querySelector('.rd[data-tool]')) return; // leitor aberto por cima
    const R = S.review; if (!R) return;
    if (!R.shown && (e.key === ' ' || e.key === 'Enter') && R.queue[R.i]) { e.preventDefault(); R.shown = true; paint(true); }
    else if (R.shown && /^[1-4]$/.test(e.key)) { e.preventDefault(); grade(+e.key); }
  }

  function paint(keepBar) {
    if (S.destroyed) return;
    if (!keepBar || S.tab === 'review') paintBar(); else { const badge = root.querySelector('.st-badge'); const n = dueCount(); badge.hidden = !n; badge.textContent = n; }
    paintTools();
    const body = root.querySelector('.st-body');
    const sc = body.scrollTop;
    body.replaceChildren();
    if (S.tab === 'notes') paintNotes(body); else if (S.tab === 'cards') paintCards(body); else paintReview(body);
    body.scrollTop = sc;
  }

  async function refresh() { await Promise.all([load(), loadFilters()]); paint(); }
  shell();
  document.addEventListener('keydown', onKey);
  refresh().catch((e) => { root.querySelector('.st-body').innerHTML = `<div class="st-empty"><b>Não foi possível carregar</b>${esc(e.message)}</div>`; });
  offChange = window.api.library.onChange((d) => {
    if (d && d.progress) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (!S.destroyed && !S.review?.shown) load().then(() => { if (!S.destroyed && S.tab !== 'review') paint(true); else if (!S.destroyed) paintBar(); }).catch(() => {}); }, 400);
  });
  const api = {
    root, refresh, dueCount, state: S, go, grade, exportText,
    destroy() { S.destroyed = true; clearTimeout(timer); document.removeEventListener('keydown', onKey); try { offChange && offChange(); } catch { /* ok */ } root.remove(); },
  };
  window.__study = api;
  return api;
}

export function mountStudy(container, opts) { renderStudy(container, opts); return true; }
