// Tela "Projetos": cartões com progresso e, ao abrir um, lista de leitura, documentos vinculados e coleções.
import { menu, dialog } from '../menu.js';
import { S, api, safe, toast, ask, refresh, getItem, emit } from './state.js';
import { esc, ic, norm, plural, until, fmtDate, authorsShort, yearOf, progressOf, STATUS, DOC_KINDS, DOC_MODE, DOC_ICON, guessKind, fileKind, hasFile, ago } from './util.js';
import { projectDialog, pickCollection } from './ui.js';
import { openItem, exportDialog, itemMenu } from './actions.js';
import { openAdd } from './addDialog.js';

let host = null;

export function descendantsOf(id) {
  const out = new Set([id]);
  for (let k = 0; k < 6; k++) for (const c of S.cols_flat) if (c.parentId && out.has(c.parentId)) out.add(c.id);
  return out;
}
export function projectItems(p) {
  const cols = new Set((p.collections || []).flatMap((c) => [...descendantsOf(c)]));
  return S.all.filter((i) => (i.projects || []).includes(p.id) || (i.collections || []).some((c) => cols.has(c)));
}
export function projectStats(p) {
  const items = projectItems(p);
  const done = items.filter((i) => i.readStatus === 'lido').length;
  const reading = items.filter((i) => i.readStatus === 'lendo').length;
  const pct = items.length ? Math.round((items.reduce((n, i) => n + progressOf(i), 0) / items.length) * 100) : 0;
  return { items, total: items.length, done, reading, unread: items.length - done - reading, pct };
}
export function deadlineChip(p) {
  const d = until(p.deadline);
  if (d == null) return '';
  const cls = d < 0 ? 'late' : d <= 7 ? 'soon' : '';
  const txt = d < 0 ? `venceu há ${-d} ${-d === 1 ? 'dia' : 'dias'}` : d === 0 ? 'vence hoje' : d === 1 ? 'vence amanhã' : `em ${d} dias`;
  return `<span class="dl ${cls}" title="Prazo: ${esc(fmtDate(p.deadline))}">${ic('lbCalendar')}${txt}</span>`;
}
export const projectColor = (p) => p.color || 'var(--accent)';

function ring(pct, color) {
  const r = 17; const c = 2 * Math.PI * r;
  return `<svg class="ring" viewBox="0 0 44 44" aria-label="${pct}% lido"><circle cx="22" cy="22" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".14" stroke-width="5"/><circle cx="22" cy="22" r="${r}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${(c * pct / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 22 22)"/><text x="22" y="26" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">${pct}%</text></svg>`;
}

export function projectCard(p, { compact = false } = {}) {
  const st = projectStats(p);
  const col = projectColor(p);
  return `<article class="pcard" data-open-project="${p.id}" tabindex="0" style="--pc:${col}" role="button" aria-label="Abrir projeto ${esc(p.name)}">
    <div class="pc-band"><span class="pc-emoji">${p.emoji ? esc(p.emoji) : ic('lbProject')}</span>${deadlineChip(p)}</div>
    <div class="pc-body"><h3>${esc(p.name)}</h3>${p.description ? `<p>${esc(p.description)}</p>` : '<p class="muted">Sem descrição</p>'}</div>
    <div class="pc-prog"><div class="pbar" title="${st.done} lidas, ${st.reading} em leitura, ${st.unread} por ler"><i class="done" style="width:${st.total ? (st.done / st.total) * 100 : 0}%"></i><i class="rdg" style="width:${st.total ? (st.reading / st.total) * 100 : 0}%"></i></div><span>${st.total ? `${st.done} de ${st.total} lidas` : 'Sem referências'}</span></div>
    <div class="pc-foot"><span>${ic('lbBooks')}${st.total}</span><span>${ic('lbFolder')}${(p.collections || []).length}</span><span>${ic('lbDocx')}${(p.documents || []).length}</span></div>
  </article>`;
}

function listHtml() {
  return `<div class="pg-head"><div><h1>Projetos</h1><p>Um projeto junta o que você lê e o que você escreve: referências, coleções e os documentos do trabalho.</p></div><button class="btn primary" data-newproj>${ic('plus')}Novo projeto</button></div>
    ${S.projects.length ? `<div class="pgrid">${S.projects.map((p) => projectCard(p)).join('')}<button class="pcard new" data-newproj aria-label="Novo projeto">${ic('plus')}<b>Novo projeto</b><small>Reúna referências e documentos</small></button></div>` : `<div class="empty big"><svg class="art" viewBox="0 0 200 130" aria-hidden="true"><rect x="30" y="26" width="110" height="78" rx="12" fill="var(--accent-soft2)" stroke="var(--accent)" stroke-width="3"/><path d="M48 52h56M48 68h40M48 84h28" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" opacity=".6"/><path d="M150 40v34M133 57h34" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/></svg><h3>Crie seu primeiro projeto</h3><p>Use um projeto para cada trabalho: dissertação, artigo, disciplina. Ele acompanha o progresso de leitura e liga os documentos que você escreve.</p><button class="btn primary" data-newproj>Novo projeto</button></div>`}`;
}

async function detailHtml(id) {
  const p = await safe(() => api.getProject({ id }));
  if (!p) return null;
  const st = projectStats(p);
  const order = { lendo: 0, 'não lido': 1, lido: 2 };
  const items = [...st.items].sort((a, b) => (order[a.readStatus] - order[b.readStatus]) || (b.readingProgress?.lastOpened || 0) - (a.readingProgress?.lastOpened || 0));
  const col = projectColor(p);
  const cols = (p.collections || []).map((cid) => S.cols_flat.find((c) => c.id === cid)).filter(Boolean);
  return { p, html: `<div class="pd" style="--pc:${col}">
    <button class="back" data-back>${ic('chevron', 'l')}Todos os projetos</button>
    <header class="pd-hero"><span class="pd-emoji">${p.emoji ? esc(p.emoji) : ic('lbProject')}</span><div class="pd-tx"><h1>${esc(p.name)}</h1>${p.description ? `<p>${esc(p.description)}</p>` : '<p class="muted">Adicione uma descrição para lembrar o foco deste projeto.</p>'}<div class="pd-meta">${deadlineChip(p)}<span>Criado ${esc(fmtDate(p.createdAt))}</span></div></div>${ring(st.pct, col)}<div class="pd-act"><button class="btn primary" data-pa="open">${ic('lbBooks')}Ver na Biblioteca</button><button class="btn" data-pa="edit">${ic('lbEdit')}Editar</button><button class="hd-ico" data-pa="more" title="Mais ações" aria-label="Mais ações">${ic('more')}</button></div></header>
    <div class="pd-stats"><div><b>${st.total}</b><span>referências</span></div><div><b>${st.done}</b><span>lidas</span></div><div><b>${st.reading}</b><span>em leitura</span></div><div><b>${st.unread}</b><span>por ler</span></div><div><b>${(p.documents || []).length}</b><span>documentos</span></div></div>
    <div class="pd-cols">
      <section class="pd-main"><div class="sec-h"><h2>Lista de leitura</h2><span class="grow"></span><button class="btn sm" data-pa="additems">${ic('plus')}Adicionar referências</button><button class="btn sm" data-pa="addnew">${ic('lbSearchPlus')}Nova referência</button></div>
        ${items.length ? `<div class="rlist">${items.map((it) => `<div class="ritem" data-id="${it.id}" tabindex="0"><span class="rst st-${STATUS.findIndex((s) => s.id === it.readStatus)}" title="${esc(it.readStatus)}">${ic(it.readStatus === 'lido' ? 'lbCheckCircle' : it.readStatus === 'lendo' ? 'lbBookOpen' : 'lbDot')}</span><div class="rtx"><b>${esc(it.title)}</b><small>${esc([authorsShort(it), yearOf(it) || ''].filter(Boolean).join(' · '))}</small>${progressOf(it) > 0 && it.readStatus !== 'lido' ? `<div class="pbar thin"><i class="rdg" style="width:${Math.round(progressOf(it) * 100)}%"></i></div>` : ''}</div>${(it.projects || []).includes(p.id) ? `<button class="hd-ico sm" data-ri-rm title="Tirar do projeto" aria-label="Tirar do projeto">${ic('lbX')}</button>` : '<span class="muted tiny" title="Vem de uma coleção do projeto">coleção</span>'}<button class="btn sm ${hasFile(it) ? 'primary' : ''}" data-ri-open>${hasFile(it) ? 'Ler' : 'Abrir'}</button></div>`).join('')}</div>` : `<div class="empty small"><p>Nenhuma referência ainda. Arraste referências da Biblioteca até o projeto, ou adicione agora.</p><button class="btn primary" data-pa="additems">Adicionar referências</button></div>`}
      </section>
      <aside class="pd-side">
        <section><div class="sec-h"><h2>Documentos</h2><span class="grow"></span><button class="btn sm" data-pa="linkdoc">${ic('lbLink')}Vincular</button></div>
          ${(p.documents || []).length ? (p.documents || []).map((d) => `<div class="doc ${d.exists ? '' : 'miss'}" data-doc="${d.id}"><span class="dic">${ic(DOC_ICON[d.kind] || 'lbNote')}</span><div class="dtx"><b>${esc(d.title || d.path.split(/[\\/]/).pop())}</b><small>${esc(DOC_KINDS[d.kind] || 'Arquivo')}${d.exists ? '' : ' · não encontrado'}</small></div><button class="btn sm" data-doc-open ${d.exists && DOC_MODE[d.kind] ? '' : 'disabled'}>Abrir</button><button class="hd-ico sm" data-doc-rm title="Desvincular" aria-label="Desvincular">${ic('lbX')}</button></div>`).join('') : `<p class="muted tiny">Vincule o .docx, .tex ou a apresentação deste trabalho para abri-los daqui e ter as referências à mão ao escrever.</p>`}
          <input type="file" id="pdFile" hidden multiple accept=".docx,.tex,.pptx,.xlsx,.quadro,.pdf">
        </section>
        <section><div class="sec-h"><h2>Coleções</h2><span class="grow"></span><button class="btn sm" data-pa="addcol">${ic('plus')}Adicionar</button></div>
          ${cols.length ? `<div class="chips">${cols.map((c) => `<span class="chip">${ic('lbFolder')}<button class="go" data-colgo="${c.id}">${esc(c.name)}</button><button data-colrm="${c.id}" aria-label="Remover">×</button></span>`).join('')}</div>` : '<p class="muted tiny">Todas as referências de uma coleção vinculada entram no projeto.</p>'}
        </section>
      </aside>
    </div></div>` };
}

function docPayload(d) {
  const mode = DOC_MODE[d.kind];
  if (mode === 'latex') return [mode, { root: /\.tex$/i.test(d.path) ? d.path.replace(/[\\/][^\\/]*$/, '') : d.path }];
  return [mode, { open: d.path }];
}

// seletor de referências para adicionar ao projeto
function pickItems(p) {
  const inProj = new Set(projectItems(p).map((i) => i.id));
  const pool = S.all.filter((i) => !inProj.has(i.id));
  const chosen = new Set();
  dialog({
    title: `Adicionar ao projeto “${p.name}”`, width: 600,
    body: `<div class="pickitems"><input type="search" id="piQ" placeholder="Filtrar por título, autor ou ano…" spellcheck="false"><div class="pi-list" id="piL"></div><div class="muted tiny" id="piN"></div></div>`,
    buttons: [{ label: 'Adicionar selecionadas', primary: true, run: async () => { if (chosen.size) { await safe(() => api.projectAddItems({ id: p.id, ids: [...chosen] })); toast(`${plural(chosen.size, 'referência adicionada', 'referências adicionadas')} ao projeto.`); } } }, { label: 'Cancelar', cancel: true }],
    onOpen: (d) => {
      const L = d.$('#piL');
      const paint = () => {
        const q = norm(d.$('#piQ').value);
        const rows = pool.filter((i) => !q || norm(`${i.title} ${authorsShort(i)} ${yearOf(i)}`).includes(q)).slice(0, 120);
        L.innerHTML = rows.map((i) => `<label class="pi"><input type="checkbox" data-id="${i.id}" ${chosen.has(i.id) ? 'checked' : ''}><span><b>${esc(i.title)}</b><small>${esc([authorsShort(i), yearOf(i) || ''].filter(Boolean).join(' · '))}</small></span></label>`).join('') || '<p class="muted" style="padding:14px">Nenhuma referência disponível.</p>';
        d.$('#piN').textContent = `${chosen.size} selecionada${chosen.size === 1 ? '' : 's'}`;
      };
      paint();
      d.$('#piQ').addEventListener('input', paint);
      L.addEventListener('change', (e) => { const id = e.target.dataset.id; if (!id) return; if (e.target.checked) chosen.add(id); else chosen.delete(id); d.$('#piN').textContent = `${chosen.size} selecionada${chosen.size === 1 ? '' : 's'}`; });
    },
  });
}

async function renderDetail() {
  const r = await detailHtml(S.openProject);
  if (!r) { S.openProject = null; return renderList(); }
  host.innerHTML = `<div class="pg">${r.html}</div>`;
  host.querySelector('.pd').dataset.pid = r.p.id;
  host._project = r.p;
}
function renderList() { host.innerHTML = `<div class="pg">${listHtml()}</div>`; host._project = null; }

export const projectsView = {
  id: 'projects',
  async mount(h) {
    host = h;
    h.addEventListener('click', onClick);
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-open-project], .ritem')) e.target.click(); });
    h.addEventListener('change', onChange);
    document.getElementById('ribbon').innerHTML = '';
    await this.update();
  },
  async update() { if (!host || !host.isConnected) return; if (S.openProject) await renderDetail(); else renderList(); this.toolbar(); },
  toolbar() {
    const bar = document.getElementById('ribbon');
    bar.innerHTML = `<span class="bar-title">${ic('lbProject')}Projetos</span><span class="grow"></span><button class="tbtn" data-pa="new">${ic('plus')}<span class="lbl">Novo projeto</span></button>`;
    bar.onclick = (e) => { if (e.target.closest('[data-pa="new"]')) projectDialog(null, (p) => { S.openProject = p.id; refresh(); }); };
  },
};

async function onChange(e) {
  if (e.target.id !== 'pdFile') return;
  const p = host._project;
  for (const f of e.target.files) { const path = window.api.pathForFile(f); if (path) await safe(() => api.linkDocument({ projectId: p.id, path, kind: guessKind(path) })); }
  e.target.value = '';
  toast('Documento vinculado ao projeto.');
}

async function onClick(e) {
  const t = e.target;
  if (t.closest('[data-newproj]')) { projectDialog(null, (p) => { S.openProject = p.id; refresh(); }); return; }
  const op = t.closest('[data-open-project]');
  if (op) { S.openProject = op.dataset.openProject; await projectsView.update(); return; }
  if (t.closest('[data-back]')) { S.openProject = null; await projectsView.update(); return; }
  const p = host._project;
  if (!p) return;
  const pa = t.closest('[data-pa]');
  if (pa) {
    const k = pa.dataset.pa;
    if (k === 'open') document.dispatchEvent(new CustomEvent('lib:scope', { detail: { kind: 'project', id: p.id } }));
    else if (k === 'edit') projectDialog(p);
    else if (k === 'additems') pickItems(p);
    else if (k === 'addnew') openAdd({});
    else if (k === 'linkdoc') host.querySelector('#pdFile').click();
    else if (k === 'addcol') pickCollection(pa, { includeNew: false, exclude: p.collections || [], title: 'Vincular coleção', onPick: async (cid) => { await safe(() => api.projectAddCollection({ id: p.id, collectionId: cid })); } });
    else if (k === 'more') menu(pa, [
      { label: 'Exportar BibTeX do projeto…', icon: 'lbExport', run: () => exportDialog('bibtex', { projectId: p.id, suggested: p.name }) },
      { label: 'Exportar RIS…', run: () => exportDialog('ris', { projectId: p.id, suggested: p.name }) },
      '-',
      { label: 'Excluir projeto…', icon: 'trash', run: async () => { if (await ask('Excluir projeto', `O projeto <b>${esc(p.name)}</b> será excluído. As referências e os documentos continuam onde estão.`)) { await safe(() => api.removeProject({ id: p.id })); S.openProject = null; toast('Projeto excluído.'); } } },
    ]);
    return;
  }
  const ri = t.closest('.ritem');
  if (ri) {
    const id = ri.dataset.id;
    if (t.closest('[data-ri-rm]')) { await safe(() => api.projectRemoveItems({ id: p.id, ids: [id] })); return; }
    if (t.closest('[data-ri-open]')) { openItem(id); return; }
    document.dispatchEvent(new CustomEvent('lib:reveal', { detail: id }));
    return;
  }
  const doc = t.closest('[data-doc]');
  if (doc) {
    const d = (p.documents || []).find((x) => x.id === doc.dataset.doc);
    if (t.closest('[data-doc-rm]')) { await safe(() => api.unlinkDocument({ projectId: p.id, docId: d.id })); return; }
    if (t.closest('[data-doc-open]') && d) { const [mode, payload] = docPayload(d); window.api.setDirty(false); window.api.switchMode(mode, payload); }
    return;
  }
  const cg = t.closest('[data-colgo]');
  if (cg) { document.dispatchEvent(new CustomEvent('lib:scope', { detail: { kind: 'collection', id: cg.dataset.colgo } })); return; }
  const cr = t.closest('[data-colrm]');
  if (cr) { await safe(() => api.projectRemoveCollection({ id: p.id, collectionId: cr.dataset.colrm })); }
}
