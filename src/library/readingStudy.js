// Telas "Leitura" (fila e andamento), "Pastas" (coleções) e "Estudo" (destaques, notas e ponto de entrada das ferramentas de estudo).
import { menu, dialog } from '../menu.js';
import { S, api, safe, toast, getItem, openInReader, refresh } from './state.js';
import { hydrateCovers } from './covers.js';
import { projectStats, projectColor, deadlineChip } from './projects.js';
import { esc, ic, typeInfo, authorsShort, yearOf, venueOf, progressOf, plural, ago, fmtMin, initials, hasFile, htmlText, STATUS, norm } from './util.js';
import { openItem, setStatus } from './actions.js';
import { openAdd } from './addDialog.js';
import { promptText } from './ui.js';
import { collectionMenu, newCollection } from './libraryView.js';

// ---------------------------------------------------------------- Acompanhamento (leitura)
let rTab = 'now';
const cover = (it, size = '') => `<span class="bcover ${size}" data-cover="${it.id}" style="--tc:${typeInfo(it.type).color}"><b>${esc(initials(it))}</b><i>${yearOf(it) || ''}</i></span>`;
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function goalStats() {
  const log = S.stats.readingLog || {}; const g = (S.settings && S.settings.goals) || {};
  const now = new Date(); const mon = new Date(now); mon.setHours(0, 0, 0, 0); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  let week = 0; for (let d = new Date(mon); d <= now; d.setDate(d.getDate() + 1)) week += log[dayKey(d)] || 0;
  let streak = 0; for (let d = new Date(now); streak < 400; d.setDate(d.getDate() - 1)) { if ((log[dayKey(d)] || 0) > 0) streak++; else if (streak || d.toDateString() !== now.toDateString()) break; }
  const y0 = new Date(now.getFullYear(), 0, 1).getTime();
  const yearDone = (S.stats.finished || []).filter((t) => t >= y0).length;
  return { weekMin: Math.round(week), weeklyGoal: Number(g.weeklyMinutes) || 0, yearDone, yearlyGoal: Number(g.yearlyItems) || 0, streak };
}
function goalBar(label, cur, goal, unit) {
  const pct = goal ? Math.min(100, Math.round((cur / goal) * 100)) : 0;
  return `<div class="goal"><div class="goal-h"><b>${esc(label)}</b><span>${goal ? `${esc(String(cur))} de ${esc(String(goal))} ${esc(unit)}` : 'sem meta'}</span></div><div class="pbar"><i class="${pct >= 100 ? 'done' : 'rdg'}" style="width:${goal ? pct : 0}%"></i></div></div>`;
}
function goalsDialog() {
  const g = (S.settings && S.settings.goals) || {};
  dialog({ title: 'Metas de leitura', width: 420,
    body: `<div class="goal-form"><label>Minutos de leitura por semana<input id="gMin" type="number" min="0" step="10" value="${Number(g.weeklyMinutes) || 0}"></label><label>Obras concluídas por ano<input id="gYear" type="number" min="0" step="1" value="${Number(g.yearlyItems) || 0}"></label><p class="muted tiny">Use 0 para não ter meta. O tempo é contado automaticamente enquanto você lê no leitor.</p></div>`,
    buttons: [{ label: 'Cancelar', cancel: true }, { label: 'Salvar', primary: true, run: () => { const w = Math.max(0, Number(document.querySelector('#gMin').value) || 0); const y = Math.max(0, Number(document.querySelector('#gYear').value) || 0); safe(() => api.setSettings({ goals: { weeklyMinutes: w, yearlyItems: y } })).then(() => refresh({ list: false })); } }] });
}
function readItem(it) {
  const p = progressOf(it); const pr = it.readingProgress || {};
  const st = STATUS.map((s) => `<button class="${it.readStatus === s.id ? 'on' : ''}" data-rstat="${s.id}" title="Marcar como ${esc(s.id)}">${esc(s.id)}</button>`).join('');
  return `<article class="rcard wide" data-read="${it.id}" tabindex="0">${cover(it)}<div class="rtx"><b>${esc(it.title)}</b><small>${esc([authorsShort(it), venueOf(it), yearOf(it) || ''].filter(Boolean).join(' · '))}</small><div class="pbar thin"><i class="rdg" style="width:${Math.round(p * 100)}%"></i></div><small class="rmeta">${pr.pages ? `p. ${pr.page || 1} de ${pr.pages} · ${Math.round(p * 100)}%` : it.readStatus === 'lido' ? 'Concluído' : 'Sem progresso'}${pr.lastOpened ? ` · aberto ${esc(ago(pr.lastOpened))}` : ''}${pr.minutes ? ` · ${esc(fmtMin(pr.minutes))} lendo` : ''}</small></div><div class="racts"><span class="seg sm rstat" role="group" aria-label="Situação de leitura">${st}</span><button class="btn sm primary" data-ropen>${hasFile(it) ? 'Ler' : 'Abrir'}</button><button class="hd-ico sm" data-rmore title="Mais" aria-label="Mais">${ic('more')}</button></div></article>`;
}
function shelfCard(it) {
  const p = progressOf(it); const pr = it.readingProgress || {};
  return `<article class="shelf-book" data-read="${it.id}" tabindex="0" role="button" aria-label="Continuar lendo ${esc(it.title)}">${cover(it, 'lg')}<b>${esc(it.title)}</b><div class="pbar thin"><i class="rdg" style="width:${Math.round(p * 100)}%"></i></div><small>${pr.pages ? `${Math.round(p * 100)}% · p. ${pr.page || 1}/${pr.pages}` : 'Começar'}</small></article>`;
}
function projectProgress() {
  const list = S.projects.map((p) => ({ p, st: projectStats(p) })).filter((x) => x.st.total || (x.p.documents || []).length);
  if (!list.length) return `<div class="empty small"><p>Crie um projeto e ligue as referências e os documentos que você escreve: o andamento de cada trabalho aparece aqui.</p></div>`;
  return `<div class="pp-list">${list.map(({ p, st }) => `<article class="pp" data-open-project="${p.id}" tabindex="0" role="button" style="--pc:${projectColor(p)}"><div class="pp-h"><span class="pc-emoji">${p.emoji ? esc(p.emoji) : ic('lbProject')}</span><b>${esc(p.name)}</b>${deadlineChip(p)}<span class="grow"></span><span class="pp-pct">${st.pct}%</span></div><div class="pbar"><i class="done" style="width:${st.total ? (st.done / st.total) * 100 : 0}%"></i><i class="rdg" style="width:${st.total ? (st.reading / st.total) * 100 : 0}%"></i></div><small>${st.done} lidas · ${st.reading} lendo · ${st.unread} por ler${(p.documents || []).length ? ` · ${plural((p.documents || []).length, 'trabalho escrito', 'trabalhos escritos')}: ${esc((p.documents || []).slice(0, 3).map((d) => d.title || d.path.split(/[\\/]/).pop()).join(', '))}` : ''}</small></article>`).join('')}</div>`;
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
        done: a.filter((i) => i.readStatus === 'lido').sort((x, y) => (y.finishedAt || y.modifiedAt) - (x.finishedAt || x.modifiedAt)),
      };
      const tabs = [['now', 'Lendo agora'], ['queue', 'Para ler'], ['recent', 'Recentes'], ['done', 'Concluídos']];
      const list = sets[rTab];
      const empty = { now: 'Nada em andamento. Abra um PDF no leitor para começar.', queue: 'Nenhuma referência com PDF aguardando leitura.', recent: 'Os últimos documentos abertos no leitor aparecem aqui.', done: 'Marque referências como lidas para vê-las aqui.' }[rTab];
      const gs = goalStats();
      const shelf = sets.now.concat(sets.recent.filter((i) => i.readStatus === 'não lido')).slice(0, 8);
      h.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>Acompanhamento</h1><p>Sua estante de leituras: onde você parou, quanto já leu e como andam seus trabalhos.</p></div><div class="kpis inl"><div><b>${sets.now.length}</b><span>lendo</span></div><div><b>${sets.done.length}</b><span>lidas</span></div><div><b>${gs.streak}</b><span>${gs.streak === 1 ? 'dia seguido' : 'dias seguidos'}</span></div></div></div>
        ${a.length ? `<section class="acomp-top"><div class="shelf-box"><div class="sec-h"><h2>Continuar lendo</h2></div>${shelf.length ? `<div class="shelf">${shelf.map(shelfCard).join('')}</div>` : `<div class="empty small"><p>Abra um PDF no leitor e ele aparece aqui, com a capa e a página em que você parou.</p></div>`}</div>
        <div class="goals-box"><div class="sec-h"><h2>Metas</h2><span class="grow"></span><button class="lnk" data-goals>Definir metas</button></div>${goalBar('Esta semana', gs.weekMin, gs.weeklyGoal, 'min')}${goalBar('Este ano', gs.yearDone, gs.yearlyGoal, 'obras')}</div></section>
        <div class="sec-h"><h2>Projetos e trabalhos escritos</h2></div>${projectProgress()}
        <div class="sec-h"><h2>Minhas leituras</h2></div>` : ''}
        <div class="seg lg" role="tablist">${tabs.map(([k, l]) => `<button role="tab" class="${rTab === k ? 'on' : ''}" data-rt="${k}">${l}<i class="bd">${sets[k].length}</i></button>`).join('')}</div>
        ${list.length ? `<div class="rcol">${list.map(readItem).join('')}</div>` : `<div class="empty small"><svg class="art" viewBox="0 0 120 80" aria-hidden="true"><path d="M60 22c-10-8-24-10-42-9v46c18-1 32 1 42 9 10-8 24-10 42-9V13c-18-1-32 1-42 9ZM60 22v46" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" opacity=".4"/></svg><p>${esc(empty)}</p>${a.length ? '' : '<button class="btn primary" data-addref>Adicionar referência</button>'}</div>`}</div>`;
      hydrateCovers(h);
    };
    h.addEventListener('click', (e) => {
      const t = e.target.closest('[data-rt]');
      if (t) { rTab = t.dataset.rt; render(); return; }
      if (e.target.closest('[data-goals]')) { goalsDialog(); return; }
      if (e.target.closest('[data-addref]')) { openAdd({}); return; }
      const op = e.target.closest('[data-open-project]');
      if (op) { S.openProject = op.dataset.openProject; document.dispatchEvent(new CustomEvent('lib:goto', { detail: 'projects' })); return; }
      const c = e.target.closest('[data-read]');
      if (!c) return;
      const id = c.dataset.read;
      const rs = e.target.closest('[data-rstat]');
      if (rs) { setStatus([id], rs.dataset.rstat); return; }
      if (e.target.closest('[data-rmore]')) { menu(e.target.closest('[data-rmore]'), [{ label: 'Ver na Biblioteca', run: () => document.dispatchEvent(new CustomEvent('lib:reveal', { detail: id })) }]); return; }
      openItem(id);
    });
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-read], [data-open-project]')) e.target.click(); });
    this.render = render;
    document.getElementById('ribbon').innerHTML = `<span class="bar-title">${ic('lbBookOpen')}Acompanhamento</span><span class="grow"></span><button class="tbtn" data-x="goals">${ic('lbCalendar')}<span class="lbl">Metas</span></button><button class="tbtn" data-x="add">${ic('plus')}<span class="lbl">Adicionar referência</span></button>`;
    document.getElementById('ribbon').onclick = (e) => { if (e.target.closest('[data-x=add]')) openAdd({}); else if (e.target.closest('[data-x=goals]')) goalsDialog(); };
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
