// Painel lateral direito: Miniaturas, Marcadores, Comentários e Anexos.
import { h, esc, fmtDate } from './util.js';
import { ANNOT_TYPES, TYPE_LABEL, TYPE_ICON, bbox, objSummary, getAuthor } from './model.js';
import { hydrateIcons } from '../icons.js';

const TABS = [
  ['thumbs', 'thumbsP', 'Miniaturas'], ['outline', 'bookmark', 'Marcadores'], ['comments', 'commentsP', 'Comentários'], ['attach', 'attach', 'Anexos'],
];

export function installPanels(ctx, { rail, body, aside }) {
  let tab = ctx.prefs.panelTab || null;
  const views = {};
  const sigOf = (o) => JSON.stringify(o, (k, v) => (k === 'data' && typeof v === 'string' ? v.length : v));

  // ---------- miniaturas ----------
  views.thumbs = (() => {
    const root = h('div', { class: 'pp-thumbs' });
    const cache = new Map(); // i -> { sig, url }
    let items = [];
    let io = null;
    let busy = false;
    const pending = [];
    const pageSig = (i) => { const p = ctx.doc.pages[i]; return `${p.src}|${p.index}|${p.rotate}|${sigOf(p.objs)}|${ctx.S.gen}`; };
    async function pump() {
      if (busy) return;
      busy = true;
      while (pending.length) {
        const i = pending.shift();
        const it = items[i];
        if (!it || !ctx.doc.pages[i]) continue;
        const sg = pageSig(i);
        if (cache.get(i)?.sig === sg) { paint(i); continue; }
        try {
          const ps = ctx.pageSize(i);
          const cv = await ctx.renderPage(i, Math.min(2, (150 * devicePixelRatio) / ps.rw));
          cache.set(i, { sig: sg, url: cv });
          paint(i);
        } catch { /* página não renderizada */ }
        await new Promise((r) => setTimeout(r, 0));
      }
      busy = false;
    }
    function paint(i) {
      const it = items[i];
      const c = cache.get(i);
      if (!it || !c) return;
      const old = it.querySelector('canvas');
      c.url.style.cssText = 'width:100%;height:100%;display:block';
      const cl = document.createElement('canvas');
      cl.width = c.url.width; cl.height = c.url.height;
      cl.getContext('2d').drawImage(c.url, 0, 0);
      cl.style.cssText = 'width:100%;height:100%;display:block';
      if (old) old.replaceWith(cl); else it.querySelector('.tb').append(cl);
    }
    function build() {
      root.replaceChildren();
      items = [];
      io?.disconnect();
      io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { const i = +e.target.dataset.i; if (!pending.includes(i)) pending.push(i); } pump(); }, { root: body, rootMargin: '300px' });
      ctx.doc.pages.forEach((p, i) => {
        const ps = ctx.pageSize(i);
        const w = 128;
        const it = h('div', { class: 'thumb', 'data-i': i }, h('div', { class: 'tb', style: { width: `${w}px`, height: `${Math.round(w * (ps.rh / ps.rw))}px` } }), h('div', { class: 'tn' }, String(i + 1)));
        it.addEventListener('click', () => ctx.goTo(i));
        root.append(it);
        items.push(it);
        io.observe(it);
      });
      mark();
    }
    function mark() { items.forEach((it, i) => it.classList.toggle('cur', i === ctx.S.cur)); items[ctx.S.cur]?.scrollIntoView({ block: 'nearest' }); }
    ctx.on('pages', () => { cache.clear(); if (tab === 'thumbs') build(); else root.dataset.stale = '1'; });
    ctx.on('open', () => { cache.clear(); if (tab === 'thumbs') build(); else root.dataset.stale = '1'; });
    ctx.on('close', () => { cache.clear(); root.replaceChildren(); items = []; });
    ctx.on('page', mark);
    let t = 0;
    ctx.on('objs', ({ page }) => { clearTimeout(t); t = setTimeout(() => { if (tab !== 'thumbs') return; if (page != null && items[page]) { if (!pending.includes(page)) pending.push(page); pump(); } }, 250); });
    return { el: root, show() { if (root.dataset.stale || !items.length) { delete root.dataset.stale; build(); } else mark(); } };
  })();

  // ---------- marcadores ----------
  views.outline = (() => {
    const root = h('div', { class: 'pp-outline' });
    let loaded = false;
    async function load() {
      root.replaceChildren(h('div', { class: 'pp-empty' }, 'Carregando...'));
      const pdf = ctx.pdfDoc('main');
      let out = null;
      try { out = pdf ? await pdf.getOutline() : null; } catch { out = null; }
      root.replaceChildren();
      if (!out || !out.length) { root.append(h('div', { class: 'pp-empty' }, 'Este documento não tem marcadores.')); return; }
      const mk = (list, depth) => {
        const ul = h('div', { class: 'ol', style: { paddingLeft: depth ? '14px' : '0' } });
        for (const n of list) {
          const row = h('div', { class: 'ol-row' });
          const tg = h('button', { class: 'ol-t' }, n.items?.length ? h('i', { 'data-icon': 'chevronR' }) : null);
          const lb = h('button', { class: 'ol-l', title: n.title, style: { fontWeight: n.bold ? 700 : 400, fontStyle: n.italic ? 'italic' : 'normal' } }, n.title || '(sem título)');
          lb.addEventListener('click', () => ctx.goToDest?.(n.dest, n.url));
          row.append(tg, lb);
          ul.append(row);
          if (n.items?.length) {
            const sub = mk(n.items, depth + 1);
            sub.hidden = depth > 0;
            tg.classList.toggle('open', !sub.hidden);
            tg.addEventListener('click', () => { sub.hidden = !sub.hidden; tg.classList.toggle('open', !sub.hidden); });
            ul.append(sub);
          }
        }
        return ul;
      };
      root.append(mk(out, 0));
      hydrateIcons(root);
    }
    ctx.on('open', () => { loaded = false; if (tab === 'outline') { loaded = true; load(); } });
    ctx.on('close', () => { root.replaceChildren(); loaded = false; });
    return { el: root, show() { if (!loaded) { loaded = true; load(); } } };
  })();

  // ---------- comentários ----------
  views.comments = (() => {
    const root = h('div', { class: 'pp-comments' });
    const head = h('div', { class: 'pc-head' });
    const list = h('div', { class: 'pc-list' });
    const filter = h('select', { class: 'pc-filter', title: 'Filtrar por tipo' });
    filter.innerHTML = `<option value="">Todos os tipos</option>${ANNOT_TYPES.filter((t) => t !== 'stamp').map((t) => `<option value="${t}">${TYPE_LABEL[t]}</option>`).join('')}`;
    const count = h('span', { class: 'pc-count' });
    head.append(filter, count);
    root.append(head, list);
    let timer = 0;
    function render() {
      list.replaceChildren();
      const f = filter.value;
      let total = 0;
      ctx.doc.pages.forEach((p, i) => {
        const objs = p.objs.filter((o) => ANNOT_TYPES.includes(o.type) && (!f || o.type === f));
        if (!objs.length) return;
        total += objs.length;
        const g = h('div', { class: 'pc-group' }, h('div', { class: 'pc-gh' }, `Página ${i + 1}`));
        for (const o of objs) {
          const sel = ctx.S.sel.page === i && ctx.S.sel.ids.includes(o.id);
          const txt = objSummary(o);
          const card = h('div', { class: `pc-card${sel ? ' sel' : ''}`, 'data-id': o.id });
          card.innerHTML = `<div class="pc-top"><span class="pc-ic" style="color:${esc(o.color || o.stroke || '#A4133C')}"><i data-icon="${TYPE_ICON[o.type]}"></i></span><b>${esc(o.author || 'Autor')}</b><span class="pc-date">${esc(fmtDate(o.date))}</span></div>
            <div class="pc-type">${esc(TYPE_LABEL[o.type])}${o.type !== 'note' && o.type !== 'comment' && o.text ? `: “${esc(o.text.slice(0, 60))}”` : ''}</div>
            ${txt && (o.type === 'note' || o.type === 'comment' || o.comment) ? `<div class="pc-text">${esc(o.type === 'note' || o.type === 'comment' ? o.text : o.comment)}</div>` : ''}
            ${(o.replies || []).map((r) => `<div class="pc-reply"><b>${esc(r.author)}</b> <span>${esc(fmtDate(r.date))}</span><div>${esc(r.text)}</div></div>`).join('')}
            <div class="pc-acts"><button data-a="edit" title="Editar o texto">Editar</button><button data-a="reply">Responder</button><button data-a="del" title="Excluir">Excluir</button></div>`;
          card.addEventListener('click', (e) => {
            const a = e.target.closest('button')?.dataset.a;
            if (a === 'edit') { ctx.goTo(i, { y: Math.max(0, bbox(o).y - 40) }); ctx.editComment(i, o.id); return; }
            if (a === 'del') { ctx.removeObj(i, o.id); return; }
            if (a === 'reply') { replyBox(card, i, o); return; }
            ctx.goTo(i, { y: Math.max(0, bbox(o).y - 60) });
            ctx.select(i, [o.id]);
          });
          g.append(card);
        }
        list.append(g);
      });
      count.textContent = `${total} comentário${total === 1 ? '' : 's'}`;
      if (!total) list.append(h('div', { class: 'pp-empty' }, f ? 'Nenhum comentário deste tipo.' : 'Nenhum comentário ainda. Use a ferramenta Comentar para adicionar notas, realces e desenhos.'));
      hydrateIcons(list);
    }
    function replyBox(card, i, o) {
      if (card.querySelector('.pc-replybox')) return;
      const box = h('div', { class: 'pc-replybox' }, h('input', { type: 'text', placeholder: 'Escreva uma resposta e tecle Enter' }));
      card.insertBefore(box, card.querySelector('.pc-acts'));
      const inp = box.firstChild;
      inp.focus();
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape') box.remove();
        if (e.key === 'Enter' && inp.value.trim()) { (o.replies ||= []).push({ author: getAuthor(), date: new Date().toISOString(), text: inp.value.trim() }); ctx.emit('change', { kind: 'obj', page: i }); ctx.commit('Responder comentário'); }
      });
    }
    filter.addEventListener('change', render);
    const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (tab === 'comments') render(); }, 120); };
    ctx.on('change', later); ctx.on('select', later); ctx.on('open', later); ctx.on('pages', later);
    return { el: root, show: render };
  })();

  // ---------- anexos ----------
  views.attach = (() => {
    const root = h('div', { class: 'pp-attach' });
    async function load() {
      root.replaceChildren(h('div', { class: 'pp-empty' }, 'Carregando...'));
      let a = null;
      try { a = await ctx.pdfDoc('main')?.getAttachments(); } catch { a = null; }
      root.replaceChildren();
      const names = a ? Object.keys(a) : [];
      if (!names.length) { root.append(h('div', { class: 'pp-empty' }, 'Este documento não tem arquivos anexados.')); return; }
      for (const k of names) {
        const f = a[k];
        const row = h('div', { class: 'at-row' }, h('i', { 'data-icon': 'attach' }), h('span', { title: f.filename }, f.filename || k), h('button', { class: 'btn' }, 'Salvar'));
        row.querySelector('button').addEventListener('click', () => {
          const url = URL.createObjectURL(new Blob([f.content]));
          const link = Object.assign(document.createElement('a'), { href: url, download: f.filename || k });
          document.body.append(link); link.click(); link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
        });
        root.append(row);
      }
      hydrateIcons(root);
    }
    let loaded = false;
    ctx.on('open', () => { loaded = false; if (tab === 'attach') { loaded = true; load(); } });
    ctx.on('close', () => { root.replaceChildren(); loaded = false; });
    return { el: root, show() { if (!loaded) { loaded = true; load(); } } };
  })();

  // ---------- abas ----------
  for (const [id, icon, label] of TABS) {
    const b = h('button', { class: 'rail-b', 'data-tab': id, title: label }, h('i', { 'data-icon': icon }));
    b.addEventListener('click', () => ctx.showPanel(tab === id ? null : id));
    rail.append(b);
  }
  hydrateIcons(rail);
  const badge = h('span', { class: 'rail-badge', hidden: true });
  rail.querySelector('[data-tab=comments]').append(badge);
  ctx.on('change', () => { const n = ctx.doc.pages.reduce((a, p) => a + p.objs.filter((o) => ANNOT_TYPES.includes(o.type)).length, 0); badge.textContent = n > 99 ? '99+' : String(n); badge.hidden = !n; });

  ctx.showPanel = (id) => {
    tab = id;
    ctx.prefs.panelTab = id; ctx.savePrefs();
    aside.classList.toggle('collapsed', !id);
    rail.querySelectorAll('.rail-b').forEach((b) => b.classList.toggle('on', b.dataset.tab === id));
    body.replaceChildren();
    if (id) {
      const [, , label] = TABS.find((t) => t[0] === id);
      body.append(h('div', { class: 'pp-title' }, label), views[id].el);
      views[id].show();
    }
    ctx.emit('panel', id);
  };
  ctx.showPanel(tab && views[tab] ? tab : null);
}
