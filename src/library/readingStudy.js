// Telas "Leitura" (fila e andamento), "Pastas" (coleções) e "Estudo" (destaques, notas e ponto de entrada das ferramentas de estudo).
import { menu } from '../menu.js';
import { S, api, safe, toast, getItem, openInReader } from './state.js';
import { esc, ic, typeInfo, authorsShort, yearOf, venueOf, progressOf, plural, ago, fmtMin, initials, hasFile, htmlText, STATUS, norm } from './util.js';
import { openItem, setStatus } from './actions.js';
import { openAdd } from './addDialog.js';
import { promptText } from './ui.js';
import { collectionMenu, newCollection } from './libraryView.js';

// ---------------------------------------------------------------- Leitura
let rTab = 'now';
const cover = (it) => `<span class="bcover" style="--tc:${typeInfo(it.type).color}"><b>${esc(initials(it))}</b><i>${yearOf(it) || ''}</i></span>`;
function readItem(it) {
  const p = progressOf(it); const pr = it.readingProgress || {};
  return `<article class="rcard wide" data-read="${it.id}" tabindex="0">${cover(it)}<div class="rtx"><b>${esc(it.title)}</b><small>${esc([authorsShort(it), venueOf(it), yearOf(it) || ''].filter(Boolean).join(' · '))}</small><div class="pbar thin"><i class="rd" style="width:${Math.round(p * 100)}%"></i></div><small class="rmeta">${pr.pages ? `p. ${pr.page || 1} de ${pr.pages} · ${Math.round(p * 100)}%` : it.readStatus === 'lido' ? 'Concluído' : 'Sem progresso'}${pr.lastOpened ? ` · aberto ${esc(ago(pr.lastOpened))}` : ''}${pr.minutes ? ` · ${esc(fmtMin(pr.minutes))}` : ''}</small></div><div class="racts"><button class="btn sm primary" data-ropen>${hasFile(it) ? 'Ler' : 'Abrir'}</button><button class="hd-ico sm" data-rmore title="Mais" aria-label="Mais">${ic('more')}</button></div></article>`;
}
export const readingView = {
  id: 'reading',
  mount(h) {
    const render = () => {
      const a = S.all;
      const sets = {
        now: a.filter((i) => i.readStatus === 'lendo').sort((x, y) => ((y.readingProgress || {}).lastOpened || 0) - ((x.readingProgress || {}).lastOpened || 0)),
        queue: a.filter((i) => i.readStatus === 'não lido' && hasFile(i)).sort((x, y) => y.addedAt - x.addedAt),
        recent: a.filter((i) => (i.readingProgress || {}).lastOpened).sort((x, y) => y.readingProgress.lastOpened - x.readingProgress.lastOpened).slice(0, 30),
        done: a.filter((i) => i.readStatus === 'lido').sort((x, y) => y.modifiedAt - x.modifiedAt),
      };
      const tabs = [['now', 'Lendo agora'], ['queue', 'Para ler'], ['recent', 'Recentes'], ['done', 'Concluídos']];
      const list = sets[rTab];
      const empty = { now: 'Nada em andamento. Abra um PDF no leitor para começar.', queue: 'Nenhuma referência com PDF aguardando leitura.', recent: 'Os últimos documentos abertos no leitor aparecem aqui.', done: 'Marque referências como lidas para vê-las aqui.' }[rTab];
      h.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>Leitura</h1><p>Retome de onde parou e monte sua fila de leitura.</p></div></div>
        <div class="seg lg" role="tablist">${tabs.map(([k, l]) => `<button role="tab" class="${rTab === k ? 'on' : ''}" data-rt="${k}">${l}<i class="bd">${sets[k].length}</i></button>`).join('')}</div>
        ${list.length ? `<div class="rcol">${list.map(readItem).join('')}</div>` : `<div class="empty small"><svg class="art" viewBox="0 0 120 80" aria-hidden="true"><path d="M60 22c-10-8-24-10-42-9v46c18-1 32 1 42 9 10-8 24-10 42-9V13c-18-1-32 1-42 9ZM60 22v46" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" opacity=".4"/></svg><p>${esc(empty)}</p></div>`}</div>`;
    };
    h.addEventListener('click', (e) => {
      const t = e.target.closest('[data-rt]');
      if (t) { rTab = t.dataset.rt; render(); return; }
      const c = e.target.closest('[data-read]');
      if (!c) return;
      const id = c.dataset.read;
      if (e.target.closest('[data-rmore]')) { menu(e.target.closest('[data-rmore]'), [{ label: 'Marcar como lido', run: () => setStatus([id], 'lido') }, { label: 'Marcar como não lido', run: () => setStatus([id], 'não lido') }, { label: 'Ver na Biblioteca', run: () => document.dispatchEvent(new CustomEvent('lib:reveal', { detail: id })) }]); return; }
      openItem(id);
    });
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-read]')) openItem(e.target.dataset.read); });
    this.render = render;
    document.getElementById('ribbon').innerHTML = `<span class="bar-title">${ic('lbBookOpen')}Leitura</span><span class="grow"></span><button class="tbtn" data-x="add">${ic('plus')}<span class="lbl">Adicionar referência</span></button>`;
    document.getElementById('ribbon').onclick = (e) => { if (e.target.closest('[data-x=add]')) openAdd({}); };
    render();
  },
  update() { this.render && this.render(); },
};

// ---------------------------------------------------------------- Pastas (coleções)
export const foldersView = {
  id: 'collections',
  mount(h) {
    const render = () => {
      const path = (c) => { const out = [c.name]; let p = S.cols_flat.find((x) => x.id === c.parentId); while (p) { out.unshift(p.name); p = S.cols_flat.find((x) => x.id === p.parentId); } return out; };
      const roots = S.cols_flat.filter((c) => !c.parentId);
      const kids = (id) => S.cols_flat.filter((c) => c.parentId === id);
      h.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>Pastas</h1><p>Coleções organizam a biblioteca por tema. Uma referência pode estar em várias; arraste na lista para guardar.</p></div><button class="btn primary" data-newcol>${ic('lbFolderPlus')}Nova coleção</button></div>
      ${roots.length ? `<div class="fgrid2">${roots.map((c) => `<article class="fcard" data-col="${c.id}" tabindex="0" style="--fc:${c.color || 'var(--accent)'}"><div class="fc-top"><span class="fc-ico">${ic('lbFolder')}</span><span class="fc-n">${c.count}</span><button class="hd-ico sm" data-fmore title="Mais" aria-label="Mais">${ic('more')}</button></div><h3>${esc(c.name)}</h3><div class="fc-sub">${kids(c.id).length ? kids(c.id).slice(0, 6).map((k) => `<button class="mini" data-col="${k.id}">${esc(k.name)}<i>${k.count}</i></button>`).join('') + (kids(c.id).length > 6 ? `<span class="muted tiny">+${kids(c.id).length - 6}</span>` : '') : '<span class="muted tiny">Sem subcoleções</span>'}</div></article>`).join('')}<button class="fcard new" data-newcol>${ic('lbFolderPlus')}<b>Nova coleção</b><small>Ex.: Metodologia, Capítulo 2</small></button></div>` : `<div class="empty big"><svg class="art" viewBox="0 0 200 130" aria-hidden="true"><path d="M30 40a10 10 0 0 1 10-10h38l12 14h70a10 10 0 0 1 10 10v50a10 10 0 0 1-10 10H40a10 10 0 0 1-10-10Z" fill="var(--accent-soft2)" stroke="var(--accent)" stroke-width="3.500"/><path d="M100 62v30M85 77h30" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/></svg><h3>Nenhuma coleção ainda</h3><p>Crie coleções por tema, disciplina ou capítulo. Dá para aninhar coleções dentro de outras.</p><button class="btn primary" data-newcol>Criar a primeira coleção</button></div>`}
      ${S.cols_flat.some((c) => c.parentId) ? `<h2 class="sec-t">Todas as coleções</h2><div class="plist">${S.cols_flat.map((c) => `<button class="prow" data-col="${c.id}"><span style="${c.color ? `color:${c.color}` : ''}">${ic('lbFolder')}</span><span class="pn">${esc(path(c).join(' › '))}</span><span class="tn">${c.count}</span></button>`).join('')}</div>` : ''}</div>`;
    };
    h.addEventListener('click', (e) => {
      if (e.target.closest('[data-newcol]')) { newCollection(); return; }
      const m = e.target.closest('[data-fmore]');
      if (m) { const c = S.cols_flat.find((x) => x.id === m.closest('[data-col]').dataset.col); collectionMenu(c, null, m); return; }
      const c = e.target.closest('[data-col]');
      if (c) document.dispatchEvent(new CustomEvent('lib:scope', { detail: { kind: 'collection', id: c.dataset.col } }));
    });
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-col]')) e.target.click(); });
    this.render = render;
    document.getElementById('ribbon').innerHTML = `<span class="bar-title">${ic('lbFolder')}Pastas</span><span class="grow"></span><button class="tbtn" data-x="n">${ic('lbFolderPlus')}<span class="lbl">Nova coleção</span></button>`;
    document.getElementById('ribbon').onclick = (e) => { if (e.target.closest('[data-x=n]')) newCollection(); };
    render();
  },
  update() { this.render && this.render(); },
};

// ---------------------------------------------------------------- Estudo
let sTab = 'highlights';
export const studyView = {
  id: 'study',
  async mount(h) {
    document.getElementById('ribbon').innerHTML = `<span class="bar-title">${ic('lbStudy')}Estudo</span><span class="grow"></span><span class="muted tiny">Destaques, notas e revisão das suas leituras</span>`;
    document.getElementById('ribbon').onclick = null;
    let ctl = null;
    try { const mod = await import('@study'); ctl = mod.renderStudy ? mod.renderStudy(h, {}) : null; } catch (e) { console.warn('estudo indisponível', e); }
    if (ctl) { this.render = () => ctl.refresh && ctl.refresh(); return; }
    const render = async () => {
      const anns = (await safe(() => api.listAnnotations({}))) || [];
      const withNotes = S.all.filter((i) => i.hasNotes);
      const tabs = [['highlights', 'Destaques', anns.length], ['notes', 'Notas', withNotes.length], ['review', 'Revisão', null]];
      let body = '';
      if (sTab === 'highlights') {
        body = anns.length ? `<div class="hl-list">${anns.slice(0, 80).map((x) => `<article class="hl" data-item="${x.itemId}" data-file="${esc(x.annotation.fileId || '')}"><span class="hl-bar" style="background:${esc(x.annotation.color || '#ffd54f')}"></span><div><p>${esc(x.annotation.text || x.annotation.comment || '(anotação sem texto)')}</p>${x.annotation.text && x.annotation.comment ? `<p class="hl-c">${esc(x.annotation.comment)}</p>` : ''}<small>${esc(x.title)} · p. ${x.annotation.page}</small></div></article>`).join('')}</div>` : `<div class="empty small"><svg class="art" viewBox="0 0 120 80" aria-hidden="true"><rect x="20" y="20" width="80" height="12" rx="3" fill="var(--accent)" opacity=".35"/><rect x="20" y="40" width="64" height="8" rx="3" fill="currentColor" opacity=".2"/><rect x="20" y="54" width="72" height="8" rx="3" fill="currentColor" opacity=".2"/></svg><p>Realce trechos no leitor e eles aparecem aqui, prontos para revisar e citar.</p></div>`;
      } else if (sTab === 'notes') {
        body = withNotes.length ? `<div class="rlist">${withNotes.map((i) => `<div class="ritem" data-reveal="${i.id}" tabindex="0">${ic('lbNote')}<div class="rtx"><b>${esc(i.title)}</b><small>${esc(authorsShort(i))}</small></div></div>`).join('')}</div>` : '<div class="empty small"><p>As notas que você escrever na aba Notas de cada referência aparecem aqui.</p></div>';
      } else {
        body = `<div class="empty small"><svg class="art" viewBox="0 0 120 80" aria-hidden="true"><rect x="22" y="14" width="76" height="52" rx="8" fill="none" stroke="currentColor" stroke-width="3" opacity=".4"/><path d="M60 30v20M50 40h20" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/></svg><h3>Revisão</h3><p>As ferramentas de revisão (fichas e resumos) usam seus destaques e notas. Elas aparecem nesta aba assim que ficarem disponíveis.</p></div>`;
      }
      h.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>Estudo</h1><p>Tudo o que você destacou e escreveu, num só lugar.</p></div><div class="kpis inl"><div><b>${S.stats.annotations}</b><span>anotações</span></div><div><b>${withNotes.length}</b><span>com notas</span></div></div></div><div class="seg lg" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" class="${sTab === k ? 'on' : ''}" data-st="${k}">${l}${n != null ? `<i class="bd">${n}</i>` : ''}</button>`).join('')}</div>${body}<div id="studyMount"></div></div>`;
    };
    h.addEventListener('click', (e) => {
      const t = e.target.closest('[data-st]');
      if (t) { sTab = t.dataset.st; render(); return; }
      const hl = e.target.closest('.hl');
      if (hl) { openInReader(hl.dataset.item, hl.dataset.file || undefined); return; }
      const r = e.target.closest('[data-reveal]');
      if (r) document.dispatchEvent(new CustomEvent('lib:reveal', { detail: r.dataset.reveal }));
    });
    this.render = render;
    await render();
  },
  update() { this.render && this.render(); },
};
