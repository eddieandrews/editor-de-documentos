// Gaveta "Arquivo": local da biblioteca, exportação, cópias de segurança e preferências.
import { dialog } from '../menu.js';
import { hydrateIcons } from '../icons.js';
import { S, api, safe, toast, ask, refresh, persist } from './state.js';
import { esc, ic, plural, fmtDate, ago } from './util.js';
import { exportDialog } from './actions.js';

let el = null; let sec = 'local'; let backups = []; let exp = { format: 'bibtex', scope: 'all', ref: '' };

const SECS = [['local', 'Biblioteca', 'lbDisk'], ['export', 'Exportar', 'lbExport'], ['import', 'Importar', 'lbImport'], ['backup', 'Cópias de segurança', 'lbBackup'], ['prefs', 'Preferências', 'settings']];

function localHtml() {
  const s = S.settings; const st = S.stats;
  return `<h1>Biblioteca</h1>
    ${s.recovered ? `<div class="notice warn">${ic('help')}<div><b>A biblioteca foi recuperada de uma cópia de segurança.</b><small>${esc(String(s.recovered))}</small></div></div>` : ''}
    <div class="card"><h2>Onde ela está</h2><div class="pathbox"><code id="arPath">${esc(s.dir || '')}</code></div>
      <p class="muted">Tudo fica numa pasta só: <code>library.json</code> com os dados e a pasta <code>arquivos</code> com os PDFs. Pode ficar em Drive ou OneDrive para sincronizar entre computadores; alterações externas são relidas sozinhas.</p>
      <div class="row-btns"><button class="btn" data-ar="reveal">${ic('lbFolder')}Abrir a pasta</button><button class="btn" data-ar="change">Mudar local…</button><button class="btn" data-ar="copy">Copiar caminho</button></div></div>
    <div class="card"><h2>Em números</h2><div class="kpis big"><div><b>${st.items}</b><span>referências</span></div><div><b>${st.withFile}</b><span>com arquivo</span></div><div><b>${st.annotations}</b><span>anotações</span></div><div><b>${st.collections}</b><span>coleções</span></div><div><b>${st.projects}</b><span>projetos</span></div><div><b>${st.trash}</b><span>na Lixeira</span></div></div></div>`;
}
function exportHtml() {
  const sel = S.sel.size;
  const scopes = [['all', 'Toda a biblioteca'], ['sel', sel ? `Seleção atual (${sel})` : 'Seleção atual (nenhuma)', !sel], ['col', 'Uma coleção'], ['proj', 'Um projeto']];
  return `<h1>Exportar</h1><div class="card"><h2>Formato</h2><div class="seg lg" id="arFmt">${[['bibtex', 'BibTeX (.bib)'], ['ris', 'RIS (.ris)'], ['csl-json', 'CSL-JSON (.json)']].map(([k, l]) => `<button data-fmt="${k}" class="${exp.format === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <h2>O que exportar</h2><div class="opts">${scopes.map(([k, l, dis]) => `<label class="opt ${dis ? 'dis' : ''}"><input type="radio" name="arScope" value="${k}" ${exp.scope === k ? 'checked' : ''} ${dis ? 'disabled' : ''}> ${esc(l)}</label>`).join('')}</div>
    ${exp.scope === 'col' ? `<select id="arRef">${S.cols_flat.map((c) => `<option value="${c.id}" ${exp.ref === c.id ? 'selected' : ''}>${esc(c.name)} (${c.count})</option>`).join('') || '<option value="">Sem coleções</option>'}</select>` : exp.scope === 'proj' ? `<select id="arRef">${S.projects.map((p) => `<option value="${p.id}" ${exp.ref === p.id ? 'selected' : ''}>${esc(p.name)} (${p.itemCount})</option>`).join('') || '<option value="">Sem projetos</option>'}</select>` : ''}
    <div class="row-btns"><button class="btn primary" data-ar="export">${ic('lbExport')}Exportar…</button></div>
    <p class="muted">As chaves de citação são estáveis: o mesmo <code>.bib</code> serve ao LaTeX e a outros programas de referência. Para manter um <code>.bib</code> sempre atualizado ao lado do seu projeto LaTeX, exporte um projeto e escolha a pasta dele.</p></div>`;
}
function importHtml() {
  return `<h1>Importar</h1><div class="card"><p>Traga o que você já tem: PDFs (os metadados são lidos do arquivo), BibTeX, RIS, CSL-JSON e EndNote XML. Também é possível soltar arquivos direto na janela.</p><div class="row-btns"><button class="btn primary" data-ar="imp-files">${ic('lbImport')}Importar arquivos…</button><button class="btn" data-ar="imp-folder">Importar pasta de PDFs…</button><button class="btn" data-ar="imp-add">${ic('lbSearchPlus')}Adicionar por DOI ou título…</button></div></div>
    <div class="card"><h2>Pastas vigiadas</h2><p class="muted">PDFs novos nestas pastas podem ser importados automaticamente: ${(S.settings.watchFolders || []).length ? (S.settings.watchFolders || []).map((f) => `<code>${esc(f)}</code>`).join(', ') : 'nenhuma configurada.'}</p></div>`;
}
function backupHtml() {
  return `<h1>Cópias de segurança</h1><div class="card"><p>A Biblioteca guarda automaticamente as últimas versões de <code>library.json</code> (no máximo uma por minuto). Se algo der errado, restaure uma delas.</p>
    <div class="blist">${backups.length ? backups.map((b) => `<div class="brow2"><span>${ic('lbBackup')}</span><div><b>${esc(fmtDate(b.mtime))} · ${esc(new Date(b.mtime).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }))}</b><small>${esc(ago(b.mtime))}</small></div><button class="btn sm" data-restore="${esc(b.file)}">Restaurar</button></div>`).join('') : '<p class="muted">Ainda não há cópias; elas surgem com o uso.</p>'}</div></div>`;
}
function prefsHtml() {
  const s = S.settings;
  return `<h1>Preferências</h1><div class="card"><h2>Citações</h2><div class="frm"><label>Estilo padrão<select id="prStyle">${(S.styles.length ? S.styles : [{ id: 'abnt', title: 'ABNT' }]).map((x) => `<option value="${x.id}" ${x.id === (s.defaultStyle || S.style) ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>
    <label>Idioma<select id="prLoc"><option value="pt-BR" ${(s.defaultLocale || S.locale) === 'pt-BR' ? 'selected' : ''}>Português (Brasil)</option><option value="en-US" ${(s.defaultLocale || S.locale) === 'en-US' ? 'selected' : ''}>English (US)</option></select></label></div></div>
    <div class="card"><h2>Arquivos e dados</h2><div class="chk"><label><input type="checkbox" id="prRename" ${s.renameFiles !== false ? 'checked' : ''}> Renomear PDFs como “Autor Ano - Título.pdf”</label><label><input type="checkbox" id="prEnrich" ${s.autoEnrich !== false ? 'checked' : ''}> Completar dados online (resumo, citações, PDF aberto) ao adicionar</label></div>
    <div class="frm"><label>Cópias de segurança a manter<input type="number" id="prBk" min="0" max="100" value="${s.backups ?? 10}"></label></div></div>`;
}

function paint() {
  const body = { local: localHtml, export: exportHtml, import: importHtml, backup: backupHtml, prefs: prefsHtml }[sec]();
  el.innerHTML = `<div class="bs-drawer" role="dialog" aria-label="Arquivo">
    <nav class="bs-nav"><button class="bs-back" data-ar="close"><span>Arquivo</span><span class="bs-x">${ic('lbX')}</span></button>${SECS.map(([k, l, i]) => `<button data-sec="${k}" class="${sec === k ? 'active' : ''}">${ic(i)}${l}</button>`).join('')}<hr><button data-ar="home">${ic('home')}Voltar ao início</button></nav>
    <div class="bs-content ar">${body}</div></div>`;
}

export async function openArquivo(section = 'local') {
  el = document.getElementById('backstage');
  sec = section;
  await refresh({ list: false });
  if (sec === 'backup') backups = (await safe(() => api.backups())) || [];
  el.hidden = false;
  paint();
  el.querySelector('.bs-nav button.active')?.focus();
  if (!el.dataset.bound) {
    el.dataset.bound = '1';
    el.addEventListener('mousedown', (e) => { if (e.target === el) closeArquivo(); });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeArquivo(); return; }
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) { // a gaveta cobre a tela: o foco não pode escapar para a Biblioteca atrás dela
        const f = [...el.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.getClientRects().length);
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      }
    });
    el.addEventListener('change', async (e) => {
      const t = e.target;
      if (t.name === 'arScope') { exp.scope = t.value; exp.ref = ''; paint(); return; }
      if (t.id === 'arRef') { exp.ref = t.value; return; }
      if (t.id === 'prStyle') { S.style = t.value; await safe(() => api.setSettings({ defaultStyle: t.value })); persist(); toast('Estilo padrão salvo.'); }
      else if (t.id === 'prLoc') { S.locale = t.value; await safe(() => api.setSettings({ defaultLocale: t.value })); persist(); toast('Idioma salvo.'); }
      else if (t.id === 'prRename') await safe(() => api.setSettings({ renameFiles: t.checked }));
      else if (t.id === 'prEnrich') await safe(() => api.setSettings({ autoEnrich: t.checked }));
      else if (t.id === 'prBk') await safe(() => api.setSettings({ backups: Number(t.value) }));
    });
    el.addEventListener('click', onClick);
  }
  document.body.classList.add('bs-open');
}
export function closeArquivo() { if (!el) return; el.hidden = true; document.body.classList.remove('bs-open'); }
export const arquivoOpen = () => !!el && !el.hidden;

async function onClick(e) {
  const s = e.target.closest('[data-sec]');
  if (s) { sec = s.dataset.sec; if (sec === 'backup') backups = (await safe(() => api.backups())) || []; paint(); el.querySelector('.bs-nav button.active')?.focus(); return; }
  const f = e.target.closest('[data-fmt]');
  if (f) { exp.format = f.dataset.fmt; paint(); return; }
  const r = e.target.closest('[data-restore]');
  if (r) {
    if (await ask('Restaurar cópia', 'A biblioteca voltará ao estado desta cópia. O estado atual também é guardado como cópia antes.', 'Restaurar', false)) { await safe(() => api.restoreBackup({ file: r.dataset.restore })); await refresh(); toast('Cópia restaurada.'); closeArquivo(); }
    return;
  }
  const b = e.target.closest('[data-ar]');
  if (!b) return;
  const k = b.dataset.ar;
  if (k === 'close') closeArquivo();
  else if (k === 'home') { closeArquivo(); document.dispatchEvent(new CustomEvent('lib:home')); }
  else if (k === 'reveal') window.api.call('start:reveal', { path: S.settings.dir });
  else if (k === 'copy') { await navigator.clipboard?.writeText(S.settings.dir).catch(() => {}); toast('Caminho copiado.'); }
  else if (k === 'change') changeDir();
  else if (k === 'export') {
    const sel = exp.scope === 'sel' ? { ids: [...S.sel] } : exp.scope === 'col' ? { collectionId: exp.ref || (S.cols_flat[0] || {}).id } : exp.scope === 'proj' ? { projectId: exp.ref || (S.projects[0] || {}).id } : {};
    if ((exp.scope === 'col' || exp.scope === 'proj') && !Object.values(sel)[0]) { toast('Nada para exportar aqui ainda.'); return; }
    await exportDialog(exp.format, { ...sel, suggested: 'referencias' });
  } else if (k === 'imp-files') { closeArquivo(); document.dispatchEvent(new CustomEvent('lib:import')); }
  else if (k === 'imp-folder') { closeArquivo(); document.dispatchEvent(new CustomEvent('lib:import', { detail: { folder: true } })); }
  else if (k === 'imp-add') { closeArquivo(); document.dispatchEvent(new CustomEvent('lib:add')); }
}

async function changeDir() {
  const r = await safe(() => api.chooseDir());
  if (!r || r.canceled) return;
  dialog({
    title: 'Mudar a pasta da Biblioteca', width: 480,
    body: `<div style="line-height:1.5">Nova pasta: <code>${esc(r.dir)}</code><br><br>Se a pasta já tiver uma biblioteca, ela será aberta. Caso contrário, você escolhe se copia a biblioteca atual para lá.</div>`,
    buttons: [
      { label: 'Copiar a biblioteca para lá', primary: true, run: async () => { await safe(() => api.setSettings({ dir: r.dir, move: true })); await refresh(); toast('Pasta da Biblioteca alterada.'); closeArquivo(); } },
      { label: 'Usar sem copiar', run: async () => { await safe(() => api.setSettings({ dir: r.dir, move: false })); await refresh(); toast('Pasta da Biblioteca alterada.'); closeArquivo(); } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
