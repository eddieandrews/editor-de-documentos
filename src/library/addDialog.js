// "Adicionar referência": detecção automática de DOI/ISBN/arXiv/PMID/URL/título, cartão de prévia com várias fontes,
// edição antes de salvar, destino (coleção, projeto, etiquetas), PDF de acesso aberto, lote e importação de arquivos.
import { dialog } from '../menu.js';
import { hydrateIcons } from '../icons.js';
import { S, api, toast, fail, refresh } from './state.js';
import { esc, ic, typeInfo, TYPE_OPTIONS, nameStr, authorsOf, yearOf, venueOf, debounce, plural, authorsFull, norm } from './util.js';
import { flatCollections } from './ui.js';

const SRC = { crossref: 'Crossref', openalex: 'OpenAlex', datacite: 'DataCite', doi: 'doi.org', 'doi.org': 'doi.org', arxiv: 'arXiv', pubmed: 'PubMed', openlibrary: 'Open Library', googlebooks: 'Google Livros', url: 'Página web' };
const IDLABEL = { doi: 'DOI', arxiv: 'arXiv', isbn: 'ISBN', pmid: 'PMID', url: 'Link' };
const sourcesOf = (src, item) => {
  const out = new Set(String(src || '').split(/[+,\s]+/).filter(Boolean).map((s) => s.toLowerCase()));
  if (item && item.ext && item.ext.openAlexId) out.add('openalex');
  return [...out].map((k) => SRC[k] || k);
};
export function parseNames(text) {
  return String(text || '').split(/\n|;/).map((x) => x.trim()).filter(Boolean).map((s) => {
    const p = s.split(',');
    if (p.length >= 2) return { family: p[0].trim(), given: p.slice(1).join(',').trim() };
    const w = s.split(/\s+/);
    return w.length > 1 ? { family: w.pop(), given: w.join(' ') } : { literal: s };
  });
}

export function openAdd({ text = '', tab = 'one', onDone } = {}) {
  let seq = 0; let cur = null; let cands = []; let candIdx = 0; let detected = []; let busy = false; let dup = 'return';
  let batch = []; let batchBusy = false; let added = 0;
  const dest = { cols: S.scope.kind === 'collection' ? [S.scope.id] : [], projs: S.scope.kind === 'project' ? [S.scope.id] : [], tags: S.scope.kind === 'tag' ? [S.scope.id] : [] };
  const colsAll = flatCollections();

  const body = `<div class="ad">
    <div class="ad-left">
      <div class="ad-tabs" role="tablist"><button data-t="one" role="tab">${ic('lbSearchPlus')}Identificador ou título</button><button data-t="batch" role="tab">${ic('lbList')}Lista</button><button data-t="files" role="tab">${ic('lbImport')}Arquivos</button></div>
      <section data-p="one">
        <label class="ad-lab" for="adIn">Cole um DOI, ISBN, arXiv, PMID, link, citação completa ou o título</label>
        <textarea id="adIn" rows="3" placeholder="10.1038/nature14539&#10;ou: Deep learning LeCun 2015&#10;ou: https://arxiv.org/abs/1706.03762" spellcheck="false"></textarea>
        <div class="ad-detect" id="adDetect" aria-live="polite"></div>
        <div class="ad-cands" id="adCands" role="listbox" aria-label="Resultados da busca"></div>
      </section>
      <section data-p="batch" hidden>
        <label class="ad-lab" for="adBatch">Um DOI, ISBN, arXiv, link ou título por linha</label>
        <textarea id="adBatch" rows="5" placeholder="10.1038/nature14539&#10;978-0-262-03561-3&#10;arXiv:1706.03762" spellcheck="false"></textarea>
        <div class="ad-brow"><button class="btn" id="adBatchGo">Resolver todas</button><span class="muted" id="adBatchSt"></span></div>
        <div class="ad-blist" id="adBList"></div>
      </section>
      <section data-p="files" hidden>
        <div class="ad-dz" id="adDz" tabindex="0" role="button">${ic('lbImport')}<b>Solte PDFs, .bib, .ris ou .json aqui</b><small>ou use os botões abaixo — os metadados dos PDFs são lidos automaticamente</small></div>
        <div class="ad-fbtns"><button class="btn primary" data-fi="files">Escolher arquivos…</button><button class="btn" data-fi="folder">Importar pasta de PDFs…</button></div>
        <label class="ad-lab" for="adBib">Ou cole BibTeX / RIS</label>
        <textarea id="adBib" rows="4" placeholder="@article{silva2021, title={…}, …}" spellcheck="false"></textarea>
        <div class="ad-brow"><button class="btn" id="adBibGo">Importar texto</button><span class="muted" id="adFiSt"></span></div>
      </section>
    </div>
    <div class="ad-right" id="adRight"></div>
  </div>`;

  const dlg = dialog({
    title: 'Adicionar referência', width: 960, body,
    buttons: [],
    onOpen: (d) => { d.el.classList.add('lb-modal'); },
  });
  const $ = (s) => dlg.$(s);
  const $$ = (s) => dlg.$$(s);
  dlg.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(false); } });

  // ---------- abas ----------
  let tabNow = tab;
  function setTab(t) {
    tabNow = t;
    $$('.ad-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    $$('[data-p]').forEach((p) => { p.hidden = p.dataset.p !== t; });
    renderRight();
    setTimeout(() => ({ one: $('#adIn'), batch: $('#adBatch'), files: $('#adDz') }[t] || {}).focus?.(), 0);
  }
  $('.ad-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) setTab(b.dataset.t); });

  // ---------- entrada única ----------
  const input = $('#adIn');
  async function analyze() {
    const q = input.value.trim();
    const my = ++seq;
    cands = []; candIdx = 0; cur = null;
    $('#adCands').innerHTML = '';
    if (q.length < 4) { detected = []; $('#adDetect').innerHTML = ''; renderRight(); return; }
    let found = [];
    try { found = await api.detectIdentifiers({ text: q }); } catch { found = []; }
    if (my !== seq) return;
    detected = found;
    busy = true;
    if (found.length) {
      $('#adDetect').innerHTML = found.slice(0, 3).map((f) => `<span class="dchip">${esc(IDLABEL[f.type] || f.type)}<b>${esc(String(f.value).replace(/^https?:\/\//, '').slice(0, 52))}</b></span>`).join('') + '<span class="spin"></span>';
      renderRight();
      try {
        const r = await api.resolveIdentifier({ text: q });
        if (my !== seq) return;
        cur = { item: JSON.parse(JSON.stringify(r.item)), source: r.source, warnings: r.warnings || [], duplicateId: r.duplicateId, type: r.type };
        $('#adDetect').innerHTML = found.slice(0, 3).map((f) => `<span class="dchip ok">${esc(IDLABEL[f.type] || f.type)}<b>${esc(String(f.value).replace(/^https?:\/\//, '').slice(0, 52))}</b></span>`).join('') + (found.length > 3 ? `<span class="muted">+${found.length - 3}</span>` : '');
        if (found.length > 1) $('#adDetect').insertAdjacentHTML('beforeend', '<span class="muted">usando o primeiro</span>');
      } catch (e) {
        if (my !== seq) return;
        $('#adDetect').innerHTML = `<span class="dchip bad">${esc(IDLABEL[found[0].type] || found[0].type)}<b>${esc(String(found[0].value).slice(0, 48))}</b></span><span class="err">${esc(e.message)}</span>`;
        // sem metadados: tenta como texto livre
        if (q.length > 8) await searchTitle(q, my);
      }
    } else {
      $('#adDetect').innerHTML = `<span class="dchip">Título ou citação<b>buscando…</b></span><span class="spin"></span>`;
      await searchTitle(q, my);
    }
    if (my === seq) busy = false;
    renderRight(); renderCands();
  }
  async function searchTitle(q, my) {
    try {
      const list = await api.searchCandidates({ query: q.replace(/\s+/g, ' ').slice(0, 300), limit: 8 });
      if (my !== seq) return;
      cands = list;
      $('#adDetect').innerHTML = list.length ? `<span class="dchip ok">Título ou citação<b>${plural(list.length, 'resultado', 'resultados')}</b></span>` : '<span class="dchip bad">Título ou citação<b>sem resultados</b></span><span class="muted">Tente um DOI ou mais palavras do título.</span>';
      if (list.length) pickCand(0, false);
    } catch (e) { if (my === seq) $('#adDetect').innerHTML = `<span class="dchip bad">Busca<b>falhou</b></span><span class="err">${esc(e.message)}</span>`; }
  }
  function pickCand(i, scroll = true) {
    candIdx = i;
    const c = cands[i];
    if (!c) return;
    cur = { item: JSON.parse(JSON.stringify(c.item)), source: (c.sources || [c.source]).join('+'), warnings: [], duplicateId: c.duplicateId, type: 'title', fromSearch: true };
    renderCands(); renderRight();
    // com DOI, completa os dados (resumo, citações, PDF aberto) em segundo plano
    if (c.item.DOI) {
      const my = seq;
      api.resolveIdentifier({ text: c.item.DOI }).then((r) => { if (my !== seq || candIdx !== i || !cur) return; cur = { item: JSON.parse(JSON.stringify(r.item)), source: r.source, warnings: r.warnings || [], duplicateId: r.duplicateId, type: 'doi' }; renderRight(); }).catch(() => {});
    }
  }
  function renderCands() {
    const box = $('#adCands');
    if (!cands.length) { box.innerHTML = ''; return; }
    box.innerHTML = cands.map((c, i) => `<button class="cand${i === candIdx ? ' on' : ''}" role="option" aria-selected="${i === candIdx}" data-i="${i}"><span class="ct">${esc(c.item.title)}</span><span class="cs">${esc([authorsOf(c.item).slice(0, 2).map(nameStr).join(', '), venueOf(c.item), yearOf(c.item) || ''].filter(Boolean).join(' · '))}</span><span class="cb">${(c.sources || [c.source]).map((s) => `<i class="src">${esc(SRC[s] || s)}</i>`).join('')}${c.duplicateId ? '<i class="src warn">já na biblioteca</i>' : ''}</span></button>`).join('');
  }
  $('#adCands').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) pickCand(+b.dataset.i); });
  const analyzeSoon = debounce(analyze, 380);
  input.addEventListener('input', () => { seq++; busy = true; analyzeSoon(); });
  input.addEventListener('paste', () => setTimeout(() => analyze(), 30));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (cur) save(false); else analyze(); }
    if (e.key === 'ArrowDown' && cands.length) { e.preventDefault(); pickCand(Math.min(cands.length - 1, candIdx + 1)); }
    if (e.key === 'ArrowUp' && cands.length) { e.preventDefault(); pickCand(Math.max(0, candIdx - 1)); }
  });

  // ---------- cartão de prévia ----------
  function destHtml() {
    return `<div class="ad-dest"><h5>Guardar em</h5>
      <div class="dsel"><label>Coleção</label><div class="chips" id="adCols">${dest.cols.map((id) => `<span class="chip">${esc((S.cols_flat.find((c) => c.id === id) || {}).name || '?')}<button data-rmc="${id}" aria-label="Remover">×</button></span>`).join('')}<select id="adColAdd" aria-label="Adicionar coleção"><option value="">+ Coleção</option>${colsAll.filter((c) => !dest.cols.includes(c.id)).map((c) => `<option value="${c.id}">${'  '.repeat(c.depth)}${esc(c.name)}</option>`).join('')}</select></div></div>
      <div class="dsel"><label>Projeto</label><div class="chips" id="adProjs">${dest.projs.map((id) => `<span class="chip">${esc((S.projects.find((c) => c.id === id) || {}).name || '?')}<button data-rmp="${id}" aria-label="Remover">×</button></span>`).join('')}<select id="adProjAdd" aria-label="Adicionar projeto"><option value="">+ Projeto</option>${S.projects.filter((p) => !dest.projs.includes(p.id)).map((p) => `<option value="${p.id}">${esc((p.emoji ? p.emoji + ' ' : '') + p.name)}</option>`).join('')}</select></div></div>
      <div class="dsel"><label>Etiquetas</label><div class="chips" id="adTags">${dest.tags.map((t) => `<span class="chip">${esc(t)}<button data-rmt="${esc(t)}" aria-label="Remover">×</button></span>`).join('')}<input id="adTagIn" placeholder="+ etiqueta" list="adTagList" spellcheck="false"><datalist id="adTagList">${S.tags.map((t) => `<option value="${esc(t.tag)}">`).join('')}</datalist></div></div></div>`;
  }
  function renderRight() {
    const box = $('#adRight');
    const keepFocus = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : null;
    if (tabNow === 'batch') { box.innerHTML = batchSummaryHtml(); bindRight(); return; }
    if (tabNow === 'files') { box.innerHTML = `<div class="ad-hint"><h4>Importar arquivos</h4><ul><li>PDFs: o DOI, arXiv ou título é lido do arquivo e os metadados são buscados online.</li><li>BibTeX, RIS, CSL-JSON e EndNote XML trazem várias referências de uma vez.</li><li>Referências já existentes são reconhecidas e não duplicam.</li></ul>${destHtml()}</div>`; bindRight(); return; }
    if (!cur) {
      box.innerHTML = `<div class="ad-empty">${busy ? '<span class="spin big"></span><p>Procurando metadados…</p>' : `<svg class="art" viewBox="0 0 160 110" aria-hidden="true"><rect x="40" y="14" width="80" height="82" rx="10" fill="none" stroke="currentColor" stroke-width="3" opacity=".45"/><path d="M54 38h52M54 52h52M54 66h30" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".3"/><circle cx="118" cy="78" r="16" fill="var(--accent-soft2)" stroke="var(--accent)" stroke-width="3"/><path d="m113 78 4 4 8-9" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><h4>A prévia aparece aqui</h4><p>Cole um identificador e os dados completos, com resumo, citações e acesso aberto, são buscados em várias fontes.</p>`}</div>`;
      return;
    }
    const it = cur.item; const e = it.ext || {}; const t = typeInfo(it.type);
    const srcs = sourcesOf(cur.source, it);
    const dupItem = cur.duplicateId && (S.all.find((x) => x.id === cur.duplicateId) || { title: 'referência existente' });
    box.innerHTML = `<div class="ad-card">
      <div class="ac-top"><span class="tpill" style="--tc:${t.color}">${esc(t.label)}</span>${yearOf(it) ? `<span class="muted">${yearOf(it)}</span>` : ''}${e.oaPdfUrl ? `<span class="oa">${ic('lbUnlock')}Acesso aberto</span>` : ''}<span class="grow"></span>${srcs.map((s) => `<i class="src">${esc(s)}</i>`).join('')}</div>
      <h3 class="ac-title">${esc(it.title || 'Sem título')}</h3>
      <div class="ac-auth">${esc(authorsFull(it) || 'Autor desconhecido')}</div>
      <div class="ac-venue">${esc([venueOf(it), it.volume ? `v. ${it.volume}` : '', it.issue ? `n. ${it.issue}` : '', it.page ? `p. ${it.page}` : ''].filter(Boolean).join(', '))}</div>
      ${it.abstract ? `<p class="ac-abs" id="adAbs">${esc(it.abstract)}</p><button class="lnk" id="adAbsMore">Mostrar mais</button>` : '<p class="muted ac-abs">Sem resumo nas fontes consultadas.</p>'}
      <div class="ac-stats">${e.citedBy != null ? `<span><b>${Number(e.citedBy).toLocaleString('pt-BR')}</b> citações</span>` : ''}${it.DOI ? `<span class="mono">${esc(it.DOI)}</span>` : ''}${it.ISBN ? `<span class="mono">ISBN ${esc(it.ISBN)}</span>` : ''}${e.arxiv ? `<span class="mono">arXiv:${esc(e.arxiv)}</span>` : ''}</div>
      ${e.topics && e.topics.length ? `<div class="chips">${e.topics.slice(0, 5).map((x) => `<span class="chip ro">${esc(x)}</span>`).join('')}</div>` : ''}
      ${cur.warnings && cur.warnings.length ? `<div class="ad-warn">${ic('help')}<span>${esc(cur.warnings.slice(0, 2).join(' · '))}</span></div>` : ''}
      ${dupItem ? `<div class="ad-dup">${ic('lbDup')}<div><b>Já está na sua biblioteca</b><small>${esc(dupItem.title)}</small><div class="dopts" role="radiogroup"><label><input type="radio" name="adDup" value="return" ${dup === 'return' ? 'checked' : ''}> Não adicionar de novo</label><label><input type="radio" name="adDup" value="merge" ${dup === 'merge' ? 'checked' : ''}> Mesclar os dados novos</label><label><input type="radio" name="adDup" value="keep" ${dup === 'keep' ? 'checked' : ''}> Manter as duas</label></div></div></div>` : ''}
      <details class="ad-edit"><summary>Editar antes de salvar</summary><div class="ef">
        <label>Título<input data-e="title" value="${esc(it.title || '')}"></label>
        <label>Autores <small>(Sobrenome, Nome; …)</small><textarea data-e="authors" rows="2">${esc(authorsOf(it).map((n) => (n.literal ? n.literal : [n.family, n.given].filter(Boolean).join(', '))).join('; '))}</textarea></label>
        <div class="e3"><label>Tipo<select data-e="type">${[...new Set([it.type, ...TYPE_OPTIONS])].map((x) => `<option value="${x}"${x === it.type ? ' selected' : ''}>${esc(typeInfo(x).label)}</option>`).join('')}</select></label><label>Ano<input data-e="year" value="${yearOf(it) || ''}" inputmode="numeric"></label></div>
        <label>Revista / fonte<input data-e="container-title" value="${esc(it['container-title'] || '')}"></label>
        <div class="e3"><label>DOI<input data-e="DOI" value="${esc(it.DOI || '')}"></label><label>Páginas<input data-e="page" value="${esc(it.page || '')}"></label></div>
      </div></details>
      ${destHtml()}
      ${e.oaPdfUrl ? `<label class="ad-oa"><input type="checkbox" id="adOa" ${cur.oa === false ? '' : 'checked'}> ${ic('lbUnlock')}<span><b>Baixar PDF de acesso aberto</b><small>Anexa o arquivo à referência</small></span></label>` : ''}
      <div class="ad-foot"><button class="btn" data-ad="cancel">Fechar</button><button class="btn" data-ad="more" title="Adicionar e limpar para a próxima (Ctrl+Enter)">Adicionar e continuar</button><button class="btn primary" data-ad="save">${dupItem && dup === 'return' ? 'Ver existente' : 'Adicionar'}</button></div>
    </div>`;
    bindRight();
    if (keepFocus) { const f = box.querySelector('#' + keepFocus); f && f.focus(); }
  }
  function bindRight() {
    const box = $('#adRight');
    box.querySelector('#adAbsMore')?.addEventListener('click', (e) => { const a = box.querySelector('#adAbs'); a.classList.toggle('open'); e.target.textContent = a.classList.contains('open') ? 'Mostrar menos' : 'Mostrar mais'; });
    box.querySelectorAll('[data-e]').forEach((f) => f.addEventListener('change', () => {
      const k = f.dataset.e; const it = cur.item;
      if (k === 'authors') it.author = parseNames(f.value);
      else if (k === 'year') { const y = parseInt(f.value, 10); it.issued = y ? { 'date-parts': [[y, ...((it.issued && it.issued['date-parts'] && it.issued['date-parts'][0] || []).slice(1))]] } : null; }
      else it[k] = f.value.trim();
      const h = box.querySelector('.ac-title'); if (h) h.textContent = it.title || 'Sem título';
    }));
    box.querySelectorAll('input[name=adDup]').forEach((r) => r.addEventListener('change', () => { dup = r.value; renderRight(); }));
    box.querySelector('#adOa')?.addEventListener('change', (e) => { cur.oa = e.target.checked; });
    box.querySelector('#adColAdd')?.addEventListener('change', (e) => { if (e.target.value) { dest.cols.push(e.target.value); renderRight(); } });
    box.querySelector('#adProjAdd')?.addEventListener('change', (e) => { if (e.target.value) { dest.projs.push(e.target.value); renderRight(); } });
    box.querySelector('#adTagIn')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); e.stopPropagation(); const v = e.target.value.trim(); if (v && !dest.tags.includes(v)) dest.tags.push(v); renderRight(); box.querySelector('#adTagIn')?.focus(); } });
  }
  function onRightClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.rmc) { dest.cols = dest.cols.filter((x) => x !== b.dataset.rmc); renderRight(); }
    else if (b.dataset.rmp) { dest.projs = dest.projs.filter((x) => x !== b.dataset.rmp); renderRight(); }
    else if (b.dataset.rmt) { dest.tags = dest.tags.filter((x) => x !== b.dataset.rmt); renderRight(); }
    else if (b.dataset.ad === 'cancel') dlg.close();
    else if (b.dataset.ad === 'save') save(false);
    else if (b.dataset.ad === 'more') save(true);
    else if (b.dataset.ad === 'batchadd') saveBatch();
  }
  // evita ouvintes repetidos: um único, no contêiner
  $('#adRight').addEventListener('click', onRightClick);

  // ---------- salvar ----------
  async function save(keepOpen) {
    if (!cur) return;
    const it = cur.item;
    const dupId = cur.duplicateId;
    if (dupId && dup === 'return') { dlg.close(); document.dispatchEvent(new CustomEvent('lib:reveal', { detail: dupId })); onDone?.(); return; }
    try {
      const r = await api.add({ item: it, collections: dest.cols, projects: dest.projs, tags: dest.tags, onDuplicate: dupId ? dup : 'return' });
      added++;
      const id = r.item.id;
      let msg = r.created ? 'Referência adicionada.' : r.merged ? 'Dados mesclados na referência existente.' : 'Referência já existia.';
      if (cur.oa !== false && it.ext && it.ext.oaPdfUrl && !(r.item.files || []).length) {
        toast(`${msg} Baixando o PDF…`);
        try { await api.downloadOaPdf({ id }); msg = 'Referência e PDF adicionados.'; } catch (e) { msg = `${msg} (PDF não baixado: ${e.message})`; }
      }
      toast(msg);
      await refresh();
      document.dispatchEvent(new CustomEvent('lib:reveal', { detail: id, bubbles: true }));
      if (keepOpen) { input.value = ''; cur = null; cands = []; detected = []; $('#adDetect').innerHTML = ''; $('#adCands').innerHTML = ''; dup = 'return'; renderRight(); input.focus(); }
      else { dlg.close(); onDone?.(r.item); }
    } catch (e) { fail(e); }
  }

  // ---------- lote ----------
  function batchSummaryHtml() {
    const ok = batch.filter((b) => b.state === 'ok' && b.on).length;
    return `<div class="ad-hint"><h4>Lista de referências</h4>${batch.length ? '' : '<p class="muted">Cole vários identificadores à esquerda e toque em “Resolver todas”. Linhas só com título são procuradas e marcadas como “provável”.</p>'}${destHtml()}<div class="ad-foot"><button class="btn" data-ad="cancel">Fechar</button><button class="btn primary" data-ad="batchadd" ${ok ? '' : 'disabled'}>Adicionar ${ok || ''} ${ok === 1 ? 'referência' : 'referências'}</button></div></div>`;
  }
  $('#adBatchGo').addEventListener('click', async () => {
    const lines = $('#adBatch').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 80);
    if (!lines.length || batchBusy) return;
    batchBusy = true;
    batch = lines.map((line) => ({ line, state: 'wait', on: true }));
    paintBatch();
    let next = 0; let done = 0;
    const worker = async () => {
      while (next < batch.length) {
        const row = batch[next++];
        try {
          let found = []; try { found = await api.detectIdentifiers({ text: row.line }); } catch { /* sem id */ }
          if (found.length) { const r = await api.resolveIdentifier({ text: row.line }); row.item = r.item; row.dupId = r.duplicateId; row.state = 'ok'; row.src = r.source; }
          else { const c = await api.searchCandidates({ query: row.line, limit: 3 }); if (!c.length) throw new Error('Nenhum resultado'); row.item = c[0].item; row.dupId = c[0].duplicateId; row.state = 'ok'; row.src = (c[0].sources || []).join('+'); row.guess = true; }
          if (row.dupId) row.on = false;
        } catch (e) { row.state = 'err'; row.err = e.message; row.on = false; }
        done++;
        $('#adBatchSt').textContent = `${done} de ${batch.length}`;
        paintBatch();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    batchBusy = false; $('#adBatchSt').textContent = `${batch.filter((b) => b.state === 'ok').length} encontradas, ${batch.filter((b) => b.state === 'err').length} sem resultado`;
    paintBatch();
  });
  function paintBatch() {
    $('#adBList').innerHTML = batch.map((b, i) => `<label class="brow ${b.state}"><input type="checkbox" data-bi="${i}" ${b.on ? 'checked' : ''} ${b.state !== 'ok' ? 'disabled' : ''}><span class="bst">${b.state === 'wait' ? '<span class="spin"></span>' : b.state === 'ok' ? ic('lbCheckCircle') : ic('lbX')}</span><span class="btx"><b>${esc(b.item ? b.item.title : b.line)}</b><small>${b.state === 'err' ? esc(b.err) : esc([authorsOf(b.item).slice(0, 2).map(nameStr).join(', '), yearOf(b.item) || '', b.guess ? 'provável' : '', b.dupId ? 'já na biblioteca' : ''].filter(Boolean).join(' · '))}</small></span></label>`).join('');
    if (tabNow === 'batch') renderRight();
  }
  $('#adBList').addEventListener('change', (e) => { const i = e.target.dataset.bi; if (i != null) { batch[+i].on = e.target.checked; renderRight(); } });
  async function saveBatch() {
    const rows = batch.filter((b) => b.state === 'ok' && b.on);
    let n = 0;
    for (const r of rows) { try { await api.add({ item: r.item, collections: dest.cols, projects: dest.projs, tags: dest.tags, onDuplicate: 'return' }); n++; } catch (e) { /* segue */ } }
    toast(`${plural(n, 'referência adicionada', 'referências adicionadas')}.`);
    await refresh();
    dlg.close(); onDone?.();
  }

  // ---------- arquivos ----------
  const fileRun = async (fn) => {
    $('#adFiSt').textContent = 'Importando…';
    try {
      const r = await fn();
      if (!r || r.canceled) { $('#adFiSt').textContent = ''; return; }
      const a = r.added ?? 0; const d = r.duplicates ?? 0; const er = r.errors ?? 0;
      $('#adFiSt').textContent = `${plural(a, 'adicionada', 'adicionadas')}${d ? `, ${d} já existiam` : ''}${er ? `, ${plural(er, 'erro', 'erros')}` : ''}.`;
      toast(`${plural(a, 'referência importada', 'referências importadas')}${d ? ` (${d} duplicadas ignoradas)` : ''}.`);
      await refresh();
    } catch (e) { $('#adFiSt').textContent = ''; fail(e); }
  };
  const destArgs = () => ({ collections: dest.cols, projects: dest.projs, tags: dest.tags });
  dlg.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fi]');
    if (b) fileRun(() => api.importDialog({ ...destArgs(), folder: b.dataset.fi === 'folder' }));
  });
  $('#adBibGo').addEventListener('click', () => { const t = $('#adBib').value.trim(); if (t) fileRun(() => api.importText({ text: t, ...destArgs() })); });
  const dz = $('#adDz');
  dz.addEventListener('click', () => fileRun(() => api.importDialog(destArgs())));
  for (const ev of ['dragenter', 'dragover']) dz.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation(); dz.classList.remove('over');
    const paths = [...e.dataTransfer.files].map((f) => window.api.pathForFile(f)).filter(Boolean);
    if (paths.length) fileRun(() => api.importFiles({ paths, ...destArgs() }));
  });

  hydrateIcons(dlg.el);
  setTab(tab);
  if (text) { input.value = text; analyze(); }
  return dlg;
}
