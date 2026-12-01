// Ações sobre referências (usadas por lista, grade, detalhes, paleta e atalhos).
import { menu } from '../menu.js';
import { S, api, safe, toast, ask, openInReader, getItem, refresh } from './state.js';
import { pickCollection, pickProject, editTags, copyToast } from './ui.js';
import { copyText, esc, hasFile, pdfFile, plural, STATUS } from './util.js';

export const items = (ids) => ids.map(getItem).filter(Boolean);

export async function toggleStar(ids) {
  const list = items(ids);
  const on = !list.every((i) => i.starred);
  await safe(() => api.updateMany({ ids, patch: { starred: on } }));
}
export const setStatus = (ids, readStatus) => safe(() => api.updateMany({ ids, patch: { readStatus } }));
export const setRating = (ids, rating) => safe(() => api.updateMany({ ids, patch: { rating } }));

export async function trash(ids) {
  if (!ids.length) return;
  if (S.scope.kind === 'trash') {
    if (!(await ask('Excluir definitivamente', `${plural(ids.length, 'referência será excluída', 'referências serão excluídas')} para sempre, com os arquivos anexados.<br>Isso não pode ser desfeito.`, 'Excluir para sempre'))) return;
    await safe(() => api.remove({ ids, permanent: true }));
    toast(`${plural(ids.length, 'referência excluída', 'referências excluídas')} definitivamente.`);
    return;
  }
  await safe(() => api.remove({ ids }));
  toast(`${plural(ids.length, 'referência movida', 'referências movidas')} para a Lixeira.`, { action: { label: 'Desfazer', run: () => safe(() => api.restore({ ids })) } });
}
export const restore = (ids) => safe(() => api.restore({ ids })).then(() => toast(`${plural(ids.length, 'referência restaurada', 'referências restauradas')}.`));

export function addToCollection(ids, anchor, pos) {
  pickCollection(anchor, { title: 'Adicionar à coleção', pos, onPick: async (cid) => { await safe(() => api.addToCollection({ ids, collectionId: cid })); toast(`Adicionada${ids.length > 1 ? 's' : ''} à coleção.`); } });
}
export function addToProject(ids, anchor, pos) {
  pickProject(anchor, { pos, onPick: async (pid) => { await safe(() => api.projectAddItems({ id: pid, ids })); toast(`Adicionada${ids.length > 1 ? 's' : ''} ao projeto.`); } });
}
export const tagDialog = (ids) => editTags(ids, { onDone: () => {} });

// abre o PDF (ou o primeiro anexo) no leitor; sem anexo, tenta o PDF aberto; senão avisa
export async function openItem(id, fileId) {
  const it = getItem(id);
  if (!it) return;
  if (!hasFile(it)) {
    if (it.ext && it.ext.oaPdfUrl) { toast('Esta referência não tem arquivo. Use "Baixar PDF de acesso aberto" nos Anexos.', { ms: 4500 }); return; }
    if (it.URL || it.DOI) { window.api.openExternal(it.URL || `https://doi.org/${it.DOI}`); return; }
    toast('Esta referência não tem arquivo anexado.');
    return;
  }
  await openInReader(id, fileId || pdfFile(it).id);
}

export async function copyCitation(ids, { kind = 'bibliography', style, format } = {}) {
  style = style || S.style;
  try {
    if (kind === 'cite') {
      const text = await api.cite({ entries: ids.map((id) => ({ id })), style, locale: S.locale, format: 'text' });
      const html = await api.cite({ entries: ids.map((id) => ({ id })), style, locale: S.locale, format: 'html' });
      copyToast(await copyText(text, html), 'Citação copiada');
    } else if (kind === 'bibtex') {
      const r = await api.exportItems({ format: 'bibtex', ids });
      copyToast(await copyText(r.text), 'BibTeX copiado');
    } else if (kind === 'key') {
      copyToast(await copyText(items(ids).map((i) => i.citeKey).join(', ')), 'Chave de citação copiada');
    } else {
      const b = await api.bibliography({ ids, style, locale: S.locale, format: 'text' });
      const h = await api.bibliography({ ids, style, locale: S.locale, format: 'html' });
      copyToast(await copyText(b.text, h.html), 'Referências copiadas');
    }
  } catch (e) { toast(e.message, { kind: 'err' }); }
}

export async function exportDialog(format, sel) {
  const r = await safe(() => api.exportDialog({ format, ...sel }));
  if (r && !r.canceled) toast(`${plural(r.count, 'referência exportada', 'referências exportadas')}.`, { action: r.path ? { label: 'Mostrar', run: () => window.api.call('start:reveal', { path: r.path }) } : undefined });
}

// menu de contexto de referências
export function itemMenu(ids, anchor, pos) {
  const list = items(ids);
  const one = list.length === 1 ? list[0] : null;
  const inTrash = S.scope.kind === 'trash';
  if (inTrash) {
    return menu(anchor, [{ label: 'Restaurar', icon: 'undo', run: () => restore(ids) }, '-', { label: 'Excluir definitivamente…', icon: 'trash', run: () => trash(ids) }], pos);
  }
  return menu(anchor, [
    { label: one && hasFile(one) ? 'Ler no leitor' : one ? 'Abrir' : `Abrir ${ids.length}`, icon: 'lbBookOpen', disabled: !one, run: () => openItem(one.id) },
    { label: list.every((i) => i.starred) ? 'Tirar dos favoritos' : 'Favoritar', icon: 'lbStar', run: () => toggleStar(ids) },
    { head: 'Estado de leitura' },
    ...STATUS.map((s) => ({ label: s.label, checked: list.every((i) => i.readStatus === s.id), run: () => setStatus(ids, s.id) })),
    '-',
    { label: 'Adicionar à coleção…', icon: 'lbFolder', run: () => addToCollection(ids, null, pos) },
    { label: 'Adicionar ao projeto…', icon: 'lbProject', run: () => addToProject(ids, null, pos) },
    { label: 'Etiquetas…', icon: 'lbTag', run: () => tagDialog(ids) },
    S.scope.kind === 'collection' ? { label: 'Remover desta coleção', icon: 'lbX', run: () => safe(() => api.removeFromCollection({ ids, collectionId: S.scope.id })) } : null,
    S.scope.kind === 'project' ? { label: 'Remover deste projeto', icon: 'lbX', run: () => safe(() => api.projectRemoveItems({ id: S.scope.id, ids })) } : null,
    '-',
    { label: 'Copiar referência', icon: 'lbQuote', run: () => copyCitation(ids) },
    { label: 'Copiar citação no texto', run: () => copyCitation(ids, { kind: 'cite' }) },
    { label: 'Copiar BibTeX', run: () => copyCitation(ids, { kind: 'bibtex' }) },
    { label: 'Exportar seleção…', icon: 'lbExport', run: () => exportDialog('bibtex', { ids }) },
    ids.length > 1 ? { label: 'Mesclar duplicadas…', icon: 'lbMerge', run: () => mergeDialog(ids) } : null,
    one && one.DOI ? { label: 'Abrir DOI no navegador', icon: 'lbOpen', run: () => window.api.openExternal(`https://doi.org/${one.DOI}`) } : null,
    '-',
    { label: 'Mover para a Lixeira', icon: 'trash', run: () => trash(ids) },
  ].filter((x) => x !== null), pos);
}

export async function mergeDialog(ids) {
  const list = items(ids);
  if (list.length < 2) return;
  if (!(await ask('Mesclar referências', `Manter <b>${esc(list[0].title)}</b> e mesclar ${plural(list.length - 1, 'outra referência', 'outras referências')} nela (arquivos, notas, anotações e etiquetas são preservados).`, 'Mesclar', false))) return;
  const r = await safe(() => api.mergeDuplicates({ ids }));
  if (r) { toast('Referências mescladas.'); S.sel = new Set([r.id]); S.focus = r.id; }
}

export async function findDuplicates() {
  const groups = await safe(() => api.findDuplicates());
  if (!groups) return;
  if (!groups.length) { toast('Nenhuma referência duplicada encontrada.'); return; }
  S.view = 'library'; S.scope = { kind: 'all', id: null };
  S.dupGroups = groups;
  await refresh();
  toast(`${plural(groups.length, 'grupo de duplicadas', 'grupos de duplicadas')} — selecionei o primeiro para mesclar.`);
  S.sel = new Set(groups[0]); S.focus = groups[0][0];
  document.dispatchEvent(new CustomEvent('lib:rerender'));
}
