// Painel de detalhes de uma referência: Detalhes, Notas, Anexos, Citar e Relacionados.
import { menu } from '../menu.js';
import { S, api, safe, toast, ask, getItem, openInReader, persist } from './state.js';
import { esc, ic, typeInfo, TYPE_OPTIONS, STATUS, nameStr, authorsOf, yearOf, hasFile, fmtDate, fmtSize, sanitize, copyText, plural, initials, venueOf, authorsShort, ago, pdfFile } from './util.js';
import { toggleStar, setStatus, setRating, trash, restore, openItem, addToCollection, addToProject, tagDialog, copyCitation, mergeDialog, exportDialog, itemMenu } from './actions.js';
import { copyToast, pickCollection } from './ui.js';
import { attachLookup } from '../lookup/index.js';

let el = null;
let full = null;            // item completo exibido
let renderedId = null;
let relatedState = { id: null, kind: 'related', list: null, loading: false, error: '' };
let citeState = { style: null, cite: '', bib: '', bibHtml: '', id: null };
const noteSave = {};

const TABS = [['details', 'Detalhes', 'lbEdit'], ['notes', 'Notas', 'lbNote'], ['files', 'Anexos', 'attach'], ['cite', 'Citar', 'lbQuote'], ['related', 'Relacionados', 'lbLink']];

const FIELDS = {
  _base: [['container-title', 'Revista / fonte'], ['volume', 'Volume'], ['issue', 'Número'], ['page', 'Páginas'], ['publisher', 'Editora'], ['DOI', 'DOI'], ['ISSN', 'ISSN'], ['URL', 'Endereço (URL)'], ['language', 'Idioma']],
  'article-journal': [['container-title', 'Revista'], ['volume', 'Volume'], ['issue', 'Número'], ['page', 'Páginas'], ['DOI', 'DOI'], ['ISSN', 'ISSN'], ['publisher', 'Editora'], ['URL', 'Endereço (URL)'], ['language', 'Idioma']],
  book: [['publisher', 'Editora'], ['publisher-place', 'Local'], ['edition', 'Edição'], ['ISBN', 'ISBN'], ['number-of-pages', 'Nº de páginas'], ['DOI', 'DOI'], ['URL', 'Endereço (URL)'], ['language', 'Idioma']],
  chapter: [['container-title', 'Livro'], ['page', 'Páginas'], ['publisher', 'Editora'], ['publisher-place', 'Local'], ['ISBN', 'ISBN'], ['DOI', 'DOI'], ['URL', 'Endereço (URL)'], ['language', 'Idioma']],
  'paper-conference': [['container-title', 'Anais'], ['page', 'Páginas'], ['publisher', 'Editora'], ['publisher-place', 'Local'], ['DOI', 'DOI'], ['URL', 'Endereço (URL)'], ['language', 'Idioma']],
  thesis: [['publisher', 'Instituição'], ['genre', 'Tipo de trabalho'], ['number-of-pages', 'Nº de páginas'], ['URL', 'Endereço (URL)'], ['DOI', 'DOI'], ['language', 'Idioma']],
  report: [['publisher', 'Instituição'], ['number', 'Número'], ['genre', 'Tipo'], ['URL', 'Endereço (URL)'], ['DOI', 'DOI'], ['language', 'Idioma']],
  webpage: [['container-title', 'Site'], ['URL', 'Endereço (URL)'], ['DOI', 'DOI'], ['language', 'Idioma']],
};
const fieldsFor = (t) => FIELDS[t] || FIELDS._base;
const WIDE = new Set(['container-title', 'URL', 'publisher']);

const ext = (it) => it.ext || {};
const dateParts = (it) => (it.issued && it.issued['date-parts'] && it.issued['date-parts'][0]) || [];

async function patch(id, p) {
  const r = await safe(() => api.update({ id, patch: p }));
  if (r && full && full.id === id) full = r;
  return r;
}

// ---------- cabeçalho ----------
function headerHtml(it) {
  const t = typeInfo(it.type);
  const inTrash = !!it.deletedAt;
  const a = authorsShort(it);
  const e = ext(it);
  return `<div class="dh">
    <div class="dh-top"><span class="tpill" style="--tc:${t.color}">${esc(t.label)}</span>${e.oaPdfUrl ? `<span class="oa" title="Acesso aberto">${ic('lbUnlock')}Acesso aberto</span>` : ''}${e.citedBy ? `<span class="muted" title="Citações (OpenAlex)">${e.citedBy.toLocaleString('pt-BR')} cit.</span>` : ''}<span class="grow"></span><button class="hd-ico sm ${it.starred ? 'on star' : ''}" data-d="star" title="Favoritar">${ic(it.starred ? 'lbStarFill' : 'lbStar')}</button><button class="hd-ico sm" data-d="more" title="Mais ações">${ic('more')}</button></div>
    <h3 class="dtitle" id="dTitle" contenteditable="${inTrash ? 'false' : 'plaintext-only'}" spellcheck="false" data-ph="Sem título">${esc(it.title || '')}</h3>
    <div class="dauth">${esc(authorsOf(it).map(nameStr).join(', ') || 'Autor desconhecido')}</div>
    <div class="dvenue">${esc([venueOf(it), yearOf(it)].filter(Boolean).join(' · '))}</div>
    <div class="dact">
      ${inTrash ? `<button class="btn sm primary" data-d="restore">${ic('undo')}Restaurar</button><button class="btn sm" data-d="del">${ic('trash')}Excluir de vez</button>` : `
      <button class="btn sm primary" data-d="open">${ic(hasFile(it) ? 'lbBookOpen' : 'lbOpen')}${hasFile(it) ? 'Ler' : it.URL || it.DOI ? 'Abrir link' : 'Abrir'}</button>
      <span class="seg status" role="group" aria-label="Estado de leitura">${STATUS.map((s) => `<button class="${it.readStatus === s.id ? 'on' : ''}" data-d="status" data-v="${s.id}">${s.label}</button>`).join('')}</span>`}
    </div>
    ${inTrash ? '' : `<div class="rating" role="radiogroup" aria-label="Nota">${[1, 2, 3, 4, 5].map((n) => `<button data-d="rate" data-v="${n}" class="${n <= (it.rating || 0) ? 'on' : ''}" aria-label="${n} estrela${n > 1 ? 's' : ''}">${ic('lbStarFill')}</button>`).join('')}${it.rating ? `<button class="clr" data-d="rate" data-v="0" title="Limpar nota">${ic('lbX')}</button>` : ''}</div>`}
  </div>`;
}

// ---------- aba Detalhes ----------
function authorsEditor(it) {
  const list = it.author && it.author.length ? it.author : [];
  return `<div class="authors" id="dAuthors">${list.map((n, i) => `<div class="arow" data-i="${i}" draggable="true"><span class="ag" title="Arraste para reordenar">${ic('lbDrag')}</span>${n.literal ? `<input data-an="literal" value="${esc(n.literal)}" placeholder="Nome completo" aria-label="Nome">` : `<input data-an="family" value="${esc(n.family || '')}" placeholder="Sobrenome" aria-label="Sobrenome"><input data-an="given" value="${esc(n.given || '')}" placeholder="Nome" aria-label="Nome">`}<button data-arm title="Remover autor" aria-label="Remover autor">${ic('lbX')}</button></div>`).join('')}<div class="arow-add"><button class="lnk" data-aadd>${ic('plus')}Autor</button><button class="lnk" data-apaste title="Cole vários nomes separados por ponto e vírgula ou quebra de linha">Colar lista…</button></div></div>`;
}
function chipsRow(label, kind, ids, namer, icon) {
  return `<div class="frow wide"><label>${label}</label><div class="chips">${ids.map((id) => `<span class="chip" data-k="${kind}" data-id="${esc(id)}">${icon ? ic(icon) : ''}<button class="go" data-go="${kind}" data-id="${esc(id)}">${esc(namer(id))}</button><button data-rm="${kind}" data-id="${esc(id)}" title="Remover" aria-label="Remover">×</button></span>`).join('')}<button class="chip add" data-add="${kind}">${ic('plus')}${kind === 'tag' ? 'Etiqueta' : kind === 'col' ? 'Coleção' : 'Projeto'}</button></div></div>`;
}
function detailsHtml(it) {
  const dp = dateParts(it);
  const e = ext(it);
  const fields = fieldsFor(it.type);
  const ro = it.deletedAt ? 'disabled' : '';
  const idLinks = [it.DOI && ['DOI', it.DOI, `https://doi.org/${it.DOI}`], e.arxiv && ['arXiv', e.arxiv, `https://arxiv.org/abs/${e.arxiv}`], e.pmid && ['PMID', e.pmid, `https://pubmed.ncbi.nlm.nih.gov/${e.pmid}`], it.ISBN && ['ISBN', it.ISBN, ''], e.openAlexId && ['OpenAlex', e.openAlexId, `https://openalex.org/${e.openAlexId}`]].filter(Boolean);
  return `
    ${idLinks.length ? `<div class="ids">${idLinks.map(([k, v, u]) => `<span class="idc"><b>${k}</b>${u ? `<a data-ext="${esc(u)}" href="#" title="Abrir ${esc(u)}">${esc(v)}</a>` : esc(v)}</span>`).join('')}</div>` : ''}
    <div class="fgrid">
      <div class="frow wide"><label for="f-type">Tipo</label><select id="f-type" data-f="type" ${ro}>${[...new Set([it.type, ...TYPE_OPTIONS])].map((t) => `<option value="${t}"${t === it.type ? ' selected' : ''}>${esc(typeInfo(t).label)}</option>`).join('')}</select></div>
      <div class="frow wide"><label>Título</label><textarea data-f="title" rows="2" ${ro} spellcheck="false">${esc(it.title || '')}</textarea></div>
      <div class="frow wide"><label>Autores</label>${authorsEditor(it)}</div>
      <div class="frow date"><label>Data</label><div class="d3"><input data-d3="0" inputmode="numeric" placeholder="Ano" value="${dp[0] || ''}" ${ro} aria-label="Ano"><input data-d3="1" inputmode="numeric" placeholder="Mês" value="${dp[1] || ''}" ${ro} aria-label="Mês"><input data-d3="2" inputmode="numeric" placeholder="Dia" value="${dp[2] || ''}" ${ro} aria-label="Dia"></div></div>
      ${fields.map(([k, l]) => `<div class="frow${WIDE.has(k) ? ' wide' : ''}"><label for="f-${k}">${l}</label><input id="f-${k}" data-f="${k}" value="${esc(it[k] || '')}" ${ro} spellcheck="false"></div>`).join('')}
      <div class="frow wide"><label>Resumo</label><div class="abs" id="dAbs" contenteditable="${it.deletedAt ? 'false' : 'plaintext-only'}" data-ph="Resumo do trabalho" spellcheck="false">${esc(it.abstract || '')}</div></div>
      ${chipsRow('Etiquetas', 'tag', it.tags || [], (x) => x, 'lbTag')}
      ${chipsRow('Coleções', 'col', it.collections || [], (id) => (S.cols_flat.find((c) => c.id === id) || { name: '?' }).name, 'lbFolder')}
      ${chipsRow('Projetos', 'proj', it.projects || [], (id) => (S.projects.find((p) => p.id === id) || { name: '?' }).name, 'lbProject')}
      ${e.topics && e.topics.length ? `<div class="frow wide"><label>Tópicos</label><div class="chips">${e.topics.map((t) => `<span class="chip ro">${esc(t)}</span>`).join('')}</div></div>` : ''}
      <div class="frow wide"><label for="f-citeKey">Chave de citação</label><input id="f-citeKey" data-f="citeKey" class="mono" value="${esc(it.citeKey || '')}" ${ro} spellcheck="false"></div>
    </div>
    <div class="dmeta"><span>Adicionado ${esc(fmtDate(it.addedAt))}</span><span>Modificado ${esc(ago(it.modifiedAt))}</span>${e.enrichedAt ? `<span>Dados online ${esc(ago(e.enrichedAt))}</span>` : ''}<button class="lnk" data-d="enrich" title="Buscar resumo, citações e PDF aberto no OpenAlex">${ic('lbRefresh')}Atualizar dados online</button></div>`;
}

// ---------- aba Notas ----------
const NOTE_TOOLS = [['bold', 'B', 'Negrito (Ctrl+B)'], ['italic', 'I', 'Itálico (Ctrl+I)'], ['underline', 'U', 'Sublinhado (Ctrl+U)'], ['hl', '▮', 'Realçar'], ['h', 'H', 'Título'], ['ul', '•', 'Lista'], ['ol', '1.', 'Lista numerada'], ['quote', '❝', 'Citação'], ['link', '🔗', 'Link'], ['clear', '⌫', 'Limpar formatação']];
function notesHtml(it) {
  return `<div class="notes"><div class="ntools" role="toolbar" aria-label="Formatação">${NOTE_TOOLS.map(([k, g, t]) => `<button data-nt="${k}" title="${t}" aria-label="${t}"${k === 'bold' ? ' style="font-weight:800"' : k === 'italic' ? ' style="font-style:italic"' : k === 'underline' ? ' style="text-decoration:underline"' : ''}>${g}</button>`).join('')}</div><div class="neditor" id="dNotes" contenteditable="${it.deletedAt ? 'false' : 'true'}" data-ph="Escreva suas notas sobre esta referência: ideias, trechos, perguntas…" spellcheck="true">${sanitize(it.notes || '')}</div><div class="nstat" id="nStat">As notas são salvas automaticamente.</div></div>`;
}
function noteCommand(k) {
  const ed = document.getElementById('dNotes');
  if (!ed) return;
  ed.focus();
  const ex = (c, v) => document.execCommand(c, false, v);
  if (k === 'bold') ex('bold'); else if (k === 'italic') ex('italic'); else if (k === 'underline') ex('underline');
  else if (k === 'hl') ex('hiliteColor', '#ffe58f'); else if (k === 'h') ex('formatBlock', 'H3');
  else if (k === 'ul') ex('insertUnorderedList'); else if (k === 'ol') ex('insertOrderedList');
  else if (k === 'quote') ex('formatBlock', 'BLOCKQUOTE');
  else if (k === 'clear') { ex('removeFormat'); ex('formatBlock', 'P'); }
  else if (k === 'link') { const u = prompt('Endereço do link (https://…)'); if (u && /^https?:/i.test(u)) ex('createLink', u); }
  ed.dispatchEvent(new Event('input', { bubbles: true }));
}

// ---------- aba Anexos ----------
function filesHtml(it) {
  const e = ext(it);
  return `<div class="files">
    ${(it.files || []).map((f) => `<div class="fl" data-fid="${f.id}"><span class="fico">${ic(/pdf/i.test(f.mime || f.name) ? 'pdf' : 'attach')}</span><div class="ftx"><b title="${esc(f.name)}">${esc(f.name)}</b><small>${esc(fmtSize(f.size))} · ${esc(fmtDate(f.addedAt))}${f.external ? ' · externo' : ''}</small></div><button class="btn sm primary" data-fa="read">Ler</button><button class="hd-ico sm" data-fa="menu" title="Mais" aria-label="Mais ações do arquivo">${ic('more')}</button></div>`).join('') || `<div class="fempty">${ic('attach')}<p>Nenhum arquivo anexado.</p></div>`}
    ${!hasFile(it) && e.oaPdfUrl ? `<button class="oa-dl" data-fa="oa">${ic('lbUnlock')}<span><b>Baixar PDF de acesso aberto</b><small>Disponível gratuitamente</small></span></button>` : ''}
    <div class="drop" id="dAttach" tabindex="0" role="button">${ic('lbImport')}<span><b>Anexar arquivo</b><small>Clique ou solte um PDF aqui</small></span></div>
    <input type="file" id="dFile" multiple hidden>
  </div>`;
}

// ---------- aba Citar ----------
function citeHtml(it) {
  const styles = S.styles.length ? S.styles : [{ id: 'abnt', title: 'ABNT' }];
  return `<div class="citep">
    <div class="crow"><label>Estilo<select id="cStyle">${styles.map((s) => `<option value="${s.id}"${s.id === S.style ? ' selected' : ''}>${esc(s.title)}</option>`).join('')}</select></label><label>Idioma<select id="cLoc"><option value="pt-BR"${S.locale === 'pt-BR' ? ' selected' : ''}>Português (Brasil)</option><option value="en-US"${S.locale === 'en-US' ? ' selected' : ''}>English (US)</option></select></label></div>
    <div class="cbox"><small>Citação no texto</small><div class="ctext" id="cInline"><span class="muted">…</span></div></div>
    <div class="cbox"><small>Referência</small><div class="ctext bib" id="cBib"><span class="muted">…</span></div></div>
    <div class="cbtns"><button class="btn primary" data-c="bib">${ic('copy')}Copiar referência</button><button class="btn" data-c="cite">Copiar citação</button><button class="btn" data-c="bibtex">BibTeX</button><button class="btn" data-c="key" title="Para usar com \\cite{} no LaTeX">Chave</button></div>
    <div class="lb-hint">Chave de citação: <code>${esc(it.citeKey || '')}</code> — use <code>\\cite{${esc(it.citeKey || '')}}</code> no LaTeX.</div>
  </div>`;
}
async function fillCite(it) {
  const a = document.getElementById('cInline'); const b = document.getElementById('cBib');
  if (!a || !b) return;
  try {
    const [c, bib] = await Promise.all([api.cite({ entries: [{ id: it.id }], style: S.style, locale: S.locale, format: 'text' }), api.bibliography({ ids: [it.id], style: S.style, locale: S.locale, format: 'html' })]);
    if (!document.getElementById('cInline')) return;
    a.textContent = c || '—'; b.innerHTML = sanitize(bib.html || bib.text || '—');
  } catch (e) { a.textContent = 'Não foi possível formatar.'; b.textContent = e.message; }
}

// ---------- aba Relacionados ----------
function relatedHtml(it) {
  const e = ext(it);
  const st = relatedState.id === it.id ? relatedState : { kind: 'related', list: null };
  const has = (e.relatedWorks && e.relatedWorks.length) || (e.referencedWorks && e.referencedWorks.length);
  const head = `<div class="rtop"><span class="seg"><button class="${st.kind === 'related' ? 'on' : ''}" data-rk="related">Relacionados${e.relatedWorks ? ` · ${e.relatedWorks.length}` : ''}</button><button class="${st.kind === 'references' ? 'on' : ''}" data-rk="references">Referências${e.referencedWorks ? ` · ${e.referencedWorks.length}` : ''}</button></span></div>`;
  if (!has) return `<div class="related">${head}<div class="fempty">${ic('lbLink')}<p>Esta referência ainda não tem dados do OpenAlex.</p><button class="btn primary" data-d="enrich">Buscar dados online</button></div></div>`;
  if (st.loading) return `<div class="related">${head}<div class="loading"><span class="spin"></span>Buscando no OpenAlex…</div></div>`;
  if (st.error) return `<div class="related">${head}<div class="fempty"><p>${esc(st.error)}</p><button class="btn" data-rk="${st.kind}">Tentar de novo</button></div></div>`;
  if (!st.list) return `<div class="related">${head}<div class="fempty"><p>Veja obras ligadas a esta e adicione à biblioteca com um clique.</p><button class="btn primary" data-rload>Carregar ${st.kind === 'related' ? 'relacionados' : 'referências'}</button></div></div>`;
  if (!st.list.length) return `<div class="related">${head}<div class="fempty"><p>Nenhum resultado.</p></div></div>`;
  return `<div class="related">${head}${st.list.map((c, i) => { const w = c.item; return `<div class="rel" data-ri="${i}"><div class="rt">${esc(w.title)}</div><div class="rs">${esc([authorsShort(w), venueOf(w), yearOf(w) || ''].filter(Boolean).join(' · '))}${w.ext && w.ext.citedBy ? ` · ${w.ext.citedBy.toLocaleString('pt-BR')} citações` : ''}</div><div class="rb">${c.duplicateId ? `<span class="inlib">${ic('lbCheckCircle')}Na biblioteca</span><button class="lnk" data-rgo="${c.duplicateId}">Ver</button>` : `<button class="btn sm primary" data-radd="${i}">${ic('plus')}Adicionar</button>`}${w.DOI ? `<button class="lnk" data-ext="https://doi.org/${esc(w.DOI)}">DOI</button>` : ''}</div></div>`; }).join('')}</div>`;
}
async function loadRelated(it, kind) {
  relatedState = { id: it.id, kind, list: null, loading: true, error: '' };
  renderBody();
  try { const list = await api.relatedWorks({ id: it.id, kind, limit: 20 }); if (relatedState.id !== it.id || relatedState.kind !== kind) return; relatedState.list = list; } catch (e) { relatedState.error = e.message; }
  relatedState.loading = false;
  if (full && full.id === it.id && S.detailTab === 'related') renderBody();
}

// ---------- seleção múltipla e vazio ----------
function emptyHtml() {
  return `<div class="dempty"><svg class="art" viewBox="0 0 140 100" aria-hidden="true"><rect x="22" y="14" width="70" height="78" rx="9" fill="none" stroke="currentColor" stroke-width="3" opacity=".45"/><path d="M36 36h42M36 50h42M36 64h26" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".3"/><circle cx="98" cy="68" r="20" fill="var(--accent-soft2)" stroke="var(--accent)" stroke-width="3"/><path d="m112 82 14 14" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/></svg><h3>Selecione uma referência</h3><p>Veja e edite os dados, escreva notas, anexe PDFs e copie a citação no estilo que precisar.</p><ul class="keys"><li><kbd>↑</kbd><kbd>↓</kbd> navegar</li><li><kbd>Enter</kbd> ler</li><li><kbd>F2</kbd> renomear</li><li><kbd>Del</kbd> excluir</li></ul></div>`;
}
function multiHtml(ids) {
  const list = ids.map(getItem).filter(Boolean);
  return `<div class="dmulti"><div class="mcount">${ic('lbBooks')}<b>${ids.length}</b><span>referências selecionadas</span></div>
    <div class="mact"><button class="btn" data-m="star">${ic('lbStar')}Favoritar</button><button class="btn" data-m="col">${ic('lbFolder')}Coleção</button><button class="btn" data-m="proj">${ic('lbProject')}Projeto</button><button class="btn" data-m="tags">${ic('lbTag')}Etiquetas</button></div>
    <div class="seg status wide">${STATUS.map((s) => `<button data-m="status" data-v="${s.id}" class="${list.length && list.every((i) => i.readStatus === s.id) ? 'on' : ''}">${s.label}</button>`).join('')}</div>
    <h4>Citar a seleção</h4><div class="mact"><button class="btn primary" data-m="bib">${ic('copy')}Copiar referências</button><button class="btn" data-m="cite">Citações</button><button class="btn" data-m="bibtex">BibTeX</button></div>
    <div class="mact"><button class="btn" data-m="merge">${ic('lbMerge')}Mesclar duplicadas</button><button class="btn" data-m="export">${ic('lbExport')}Exportar…</button><button class="btn danger" data-m="trash">${ic('trash')}Excluir</button></div>
    <ul class="mlist">${list.slice(0, 12).map((i) => `<li>${esc(i.title)}</li>`).join('')}${list.length > 12 ? `<li class="muted">… e mais ${list.length - 12}</li>` : ''}</ul></div>`;
}

// ---------- montagem ----------
function bodyHtml(it) {
  switch (S.detailTab) {
    case 'notes': return notesHtml(it);
    case 'files': return filesHtml(it);
    case 'cite': return citeHtml(it);
    case 'related': return relatedHtml(it);
    default: return detailsHtml(it);
  }
}
function tabsHtml(it) {
  const n = (it.files || []).length;
  return `<div class="dtabs" role="tablist">${TABS.map(([id, label, icon]) => `<button role="tab" class="${S.detailTab === id ? 'on' : ''}" data-tab="${id}" aria-selected="${S.detailTab === id}">${label}${id === 'files' && n ? `<i class="bd">${n}</i>` : id === 'notes' && it.notes && it.notes.replace(/<[^>]*>/g, '').trim() ? '<i class="bd dot"></i>' : ''}</button>`).join('')}</div>`;
}
function renderBody() {
  const b = el.querySelector('.dbody');
  if (!b || !full) return;
  b.innerHTML = bodyHtml(full);
  el.querySelectorAll('.dtabs button').forEach((x) => { x.classList.toggle('on', x.dataset.tab === S.detailTab); x.setAttribute('aria-selected', x.dataset.tab === S.detailTab); });
  if (S.detailTab === 'cite') fillCite(full);
}
function editing() { const a = document.activeElement; return a && el && el.contains(a) && (a.matches('input, textarea, [contenteditable=true], [contenteditable=plaintext-only]')); }

export async function renderDetail(host) {
  el = host;
  const ids = [...S.sel];
  if (ids.length === 0) { full = null; renderedId = null; el.innerHTML = emptyHtml(); return; }
  if (ids.length > 1) { full = null; renderedId = null; el.innerHTML = multiHtml(ids); return; }
  const id = S.focus && S.sel.has(S.focus) ? S.focus : ids[0];
  if (id === renderedId && full && editing()) { // não derruba o cursor: atualiza só o cabeçalho
    const light = getItem(id);
    if (light && light.modifiedAt === full.modifiedAt) return;
    return;
  }
  const keepScroll = renderedId === id ? (el.querySelector('.dbody') || {}).scrollTop : 0;
  const it = await safe(() => api.get({ id }));
  if (!it || [...S.sel][0] !== id && S.focus !== id) return;
  full = it; renderedId = id;
  el.innerHTML = `<div class="dscroll">${headerHtml(it)}${tabsHtml(it)}<div class="dbody"></div></div>`;
  renderBody();
  const s = el.querySelector('.dscroll'); if (s && keepScroll) s.scrollTop = keepScroll;
}

// ---------- eventos ----------
// salva o título editado no lugar (Enter ou perda de foco); não depende só do evento de foco
async function commitTitle(t) {
  if (!full) return;
  const v = t.textContent.trim();
  if (v !== full.title) await patch(full.id, { title: v || 'Sem título' });
}
export function bindDetail(host) {
  el = host;
  // dicionário, tradução e destaque ao selecionar texto no resumo e nas notas
  attachLookup(host, { citeItemId: () => (full && full.id) || null, getContext: () => ({ title: full ? full.title : '' }) });
  host.addEventListener('click', async (e) => {
    const t = e.target;
    const ex = t.closest('[data-ext]');
    if (ex) { e.preventDefault(); window.api.openExternal(ex.dataset.ext); return; }
    // múltipla seleção
    const m = t.closest('[data-m]');
    if (m) {
      const ids = [...S.sel]; const k = m.dataset.m;
      if (k === 'star') toggleStar(ids); else if (k === 'col') addToCollection(ids, m); else if (k === 'proj') addToProject(ids, m);
      else if (k === 'tags') tagDialog(ids); else if (k === 'status') setStatus(ids, m.dataset.v);
      else if (k === 'bib') copyCitation(ids); else if (k === 'cite') copyCitation(ids, { kind: 'cite' }); else if (k === 'bibtex') copyCitation(ids, { kind: 'bibtex' });
      else if (k === 'merge') mergeDialog(ids); else if (k === 'export') exportDialog('bibtex', { ids }); else if (k === 'trash') trash(ids);
      return;
    }
    if (!full) return;
    const tab = t.closest('[data-tab]');
    if (tab) { S.detailTab = tab.dataset.tab; renderBody(); return; }
    const d = t.closest('[data-d]');
    if (d) {
      const k = d.dataset.d;
      if (k === 'star') toggleStar([full.id]);
      else if (k === 'more') itemMenu([full.id], d);
      else if (k === 'open') openItem(full.id);
      else if (k === 'status') setStatus([full.id], d.dataset.v);
      else if (k === 'rate') setRating([full.id], Number(d.dataset.v));
      else if (k === 'restore') restore([full.id]);
      else if (k === 'del') trash([full.id]);
      else if (k === 'enrich') { d.disabled = true; const r = await safe(() => api.enrich({ id: full.id })); toast(r && r.enriched ? 'Dados online atualizados.' : 'Nada novo encontrado online.'); }
      return;
    }
    // autores
    if (t.closest('[data-aadd]')) { const list = [...(full.author || []), { family: '', given: '' }]; await patch(full.id, { author: list }); renderBody(); el.querySelector('#dAuthors .arow:last-of-type input')?.focus(); return; }
    if (t.closest('[data-arm]')) { const i = +t.closest('.arow').dataset.i; const list = (full.author || []).filter((_, k) => k !== i); await patch(full.id, { author: list }); renderBody(); return; }
    if (t.closest('[data-apaste]')) { pasteAuthors(); return; }
    // chips
    const rm = t.closest('[data-rm]');
    if (rm) {
      const { rm: kind, id } = rm.dataset;
      if (kind === 'tag') await safe(() => api.removeTags({ ids: [full.id], tags: [id] }));
      else if (kind === 'col') await safe(() => api.removeFromCollection({ ids: [full.id], collectionId: id }));
      else await safe(() => api.projectRemoveItems({ id, ids: [full.id] }));
      return;
    }
    const add = t.closest('[data-add]');
    if (add) { const k = add.dataset.add; if (k === 'tag') tagDialog([full.id]); else if (k === 'col') addToCollection([full.id], add); else addToProject([full.id], add); return; }
    const go = t.closest('[data-go]');
    if (go) { document.dispatchEvent(new CustomEvent('lib:scope', { detail: { kind: go.dataset.go === 'tag' ? 'tag' : go.dataset.go === 'col' ? 'collection' : 'project', id: go.dataset.id } })); return; }
    // notas
    const nt = t.closest('[data-nt]');
    if (nt) { noteCommand(nt.dataset.nt); return; }
    // anexos
    const fa = t.closest('[data-fa]');
    if (fa) {
      const fid = (fa.closest('.fl') || {}).dataset?.fid;
      const k = fa.dataset.fa;
      if (k === 'read') openInReader(full.id, fid);
      else if (k === 'oa') { fa.disabled = true; toast('Baixando o PDF…'); const r = await safe(() => api.downloadOaPdf({ id: full.id })); if (r) toast('PDF anexado.'); else fa.disabled = false; }
      else if (k === 'menu') menu(fa, [
        { label: 'Ler no leitor', icon: 'lbBookOpen', run: () => openInReader(full.id, fid) },
        { label: 'Abrir no programa padrão', icon: 'lbOpen', run: () => safe(() => api.openFile({ id: full.id, fileId: fid })) },
        { label: 'Mostrar na pasta', run: () => safe(() => api.revealFile({ id: full.id, fileId: fid })) },
        '-',
        { label: 'Remover anexo…', icon: 'trash', run: async () => { if (await ask('Remover anexo', 'O arquivo será removido desta referência e apagado da pasta da Biblioteca.', 'Remover')) await safe(() => api.removeFile({ id: full.id, fileId: fid })); } },
      ]);
      return;
    }
    if (t.closest('#dAttach')) { el.querySelector('#dFile').click(); return; }
    // citar
    const c = t.closest('[data-c]');
    if (c) { copyCitation([full.id], { kind: c.dataset.c }); return; }
    // relacionados
    const rk = t.closest('[data-rk]');
    if (rk) { loadRelated(full, rk.dataset.rk); return; }
    if (t.closest('[data-rload]')) { loadRelated(full, relatedState.kind || 'related'); return; }
    const ra = t.closest('[data-radd]');
    if (ra) { const cand = relatedState.list[+ra.dataset.radd]; ra.disabled = true; const r = await safe(() => api.add({ item: cand.item, collections: full.collections })); if (r) { toast(r.created ? 'Adicionada à biblioteca.' : 'Já estava na biblioteca.'); cand.duplicateId = r.item.id; renderBody(); } return; }
    const rg = t.closest('[data-rgo]');
    if (rg) { S.sel = new Set([rg.dataset.rgo]); S.focus = rg.dataset.rgo; relatedState = { id: null, kind: 'related', list: null }; document.dispatchEvent(new CustomEvent('lib:rerender')); }
  });

  // campos
  host.addEventListener('change', async (e) => {
    if (!full) return;
    const t = e.target;
    if (t.id === 'cStyle') { S.style = t.value; persist(); fillCite(full); return; }
    if (t.id === 'cLoc') { S.locale = t.value; persist(); fillCite(full); return; }
    if (t.id === 'dFile') { for (const f of t.files) { const p = window.api.pathForFile(f); if (p) await safe(() => api.attachFile({ id: full.id, path: p })); } t.value = ''; toast('Arquivo anexado.'); return; }
    if (t.dataset.cancel) { delete t.dataset.cancel; return; } // Esc cancelou a edição: o blur não pode salvar
    const f = t.dataset.f;
    if (f) {
      const v = t.value.trim();
      if (f === 'citeKey') { const r = await safe(() => patch(full.id, { citeKey: v })); if (!r) t.value = full.citeKey; return; }
      await patch(full.id, { [f]: v });
      if (f === 'type') renderBody();
      return;
    }
    if (t.dataset.d3 !== undefined) {
      const vals = [...host.querySelectorAll('[data-d3]')].map((x) => parseInt(x.value, 10)).map((n) => (Number.isFinite(n) ? n : null));
      const parts = vals.filter((x, i) => vals.slice(0, i + 1).every((y) => y != null));
      await patch(full.id, { issued: parts.length ? { 'date-parts': [parts] } : null });
      return;
    }
    if (t.dataset.an) {
      const row = t.closest('.arow'); const i = +row.dataset.i;
      const list = (full.author || []).map((a) => ({ ...a }));
      list[i] = t.dataset.an === 'literal' ? { literal: t.value.trim() } : { family: row.querySelector('[data-an=family]').value.trim(), given: row.querySelector('[data-an=given]').value.trim() };
      await patch(full.id, { author: list.filter((a) => a.family || a.given || a.literal) });
    }
  });
  host.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t.id === 'dTitle') { if (e.key === 'Enter') { e.preventDefault(); commitTitle(t); t.blur(); } if (e.key === 'Escape') { t.textContent = full.title; t.blur(); } e.stopPropagation(); return; }
    if (t.matches('input, textarea') && e.key === 'Escape') { if (t.dataset.f && full && t.dataset.f !== 'issued') { t.value = String(full[t.dataset.f] ?? ''); t.dataset.cancel = '1'; } t.blur(); e.stopPropagation(); } // Esc cancela a edição do campo
    if (t.matches('input:not([type=checkbox]), textarea, [contenteditable]')) e.stopPropagation();
  });
  host.addEventListener('focusin', (e) => { const t = e.target; if (t.matches && t.matches('input:not([type=checkbox]), textarea')) { t.dataset.orig = t.value; delete t.dataset.cancel; } });
  host.addEventListener('focusout', async (e) => {
    if (e.target.id === 'dAbs' && full) { const v = e.target.textContent.trim(); if (v !== (full.abstract || '')) await patch(full.id, { abstract: v }); return; }
    if (e.target.id === 'dTitle') await commitTitle(e.target);
  });
  host.addEventListener('input', (e) => {
    if (e.target.dataset && e.target.dataset.cancel) delete e.target.dataset.cancel;
    if (e.target.id === 'dNotes' && full) {
      const id = full.id; const html = sanitize(e.target.innerHTML);
      document.getElementById('nStat').textContent = 'Salvando…';
      clearTimeout(noteSave[id]);
      noteSave[id] = setTimeout(async () => { await patch(id, { notes: html }); const s = document.getElementById('nStat'); if (s) s.textContent = 'Salvo agora.'; }, 600);
    }
  });
  // reordenar autores
  let dragFrom = null;
  host.addEventListener('dragstart', (e) => { const r = e.target.closest('.arow'); if (r) { dragFrom = +r.dataset.i; e.dataTransfer.effectAllowed = 'move'; } });
  host.addEventListener('dragover', (e) => { if (dragFrom != null && e.target.closest('.arow')) e.preventDefault(); if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); host.querySelector('#dAttach')?.classList.add('over'); } });
  host.addEventListener('dragleave', () => host.querySelector('#dAttach')?.classList.remove('over'));
  host.addEventListener('drop', async (e) => {
    const r = e.target.closest('.arow');
    if (dragFrom != null && r) { e.preventDefault(); const to = +r.dataset.i; const list = [...(full.author || [])]; const [x] = list.splice(dragFrom, 1); list.splice(to, 0, x); dragFrom = null; await patch(full.id, { author: list }); renderBody(); return; }
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length && full) { e.preventDefault(); e.stopPropagation(); host.querySelector('#dAttach')?.classList.remove('over'); for (const f of files) { const p = window.api.pathForFile(f); if (p) await safe(() => api.attachFile({ id: full.id, path: p })); } toast('Arquivo anexado.'); }
  });
  document.addEventListener('lib:rename', () => { const t = document.getElementById('dTitle'); if (t) { S.detailTab = 'details'; t.focus(); const r = document.createRange(); r.selectNodeContents(t); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } });
}

function pasteAuthors() {
  import('../menu.js').then(({ dialog }) => dialog({
    title: 'Colar lista de autores', width: 460,
    body: '<label class="lb-field"><span>Um autor por linha, ou separados por ponto e vírgula</span><textarea id="paIn" rows="6" placeholder="Silva, João Paulo; Souza, Maria&#10;Ada Lovelace"></textarea></label>',
    buttons: [{ label: 'Substituir autores', primary: true, run: async (d) => {
      const txt = d.$('#paIn').value; const names = txt.split(/\n|;/).map((x) => x.trim()).filter(Boolean).map((s) => { const p = s.split(','); return p.length >= 2 ? { family: p[0].trim(), given: p.slice(1).join(',').trim() } : (() => { const w = s.split(/\s+/); return w.length > 1 ? { family: w.pop(), given: w.join(' ') } : { literal: s }; })(); });
      if (names.length) { await patch(full.id, { author: names }); renderBody(); }
    } }, { label: 'Cancelar', cancel: true }],
  }));
}
