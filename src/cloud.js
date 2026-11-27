// Botão "Drive" da barra de título (Documentos e Planilhas): salvar na pasta do Google Drive,
// PDF automático ao lado do arquivo e recarregar quando o arquivo mudar na nuvem.
import { menu, dialog, esc } from './menu.js';
import { hydrateIcons } from './icons.js';

export const cloudCall = async (ch, arg) => { const r = await window.api.call(ch, arg); if (!r.ok) throw new Error(r.error); return r.value; };
const PDF_MODES = [['cloud', 'Só para arquivos no Drive'], ['always', 'Sempre'], ['never', 'Nunca']];

// opts: { getPath, isDirty, reload, saveMine, saveAsIn(dir), makePdf(target), flash, ext }
export function initCloud(opts) {
  const btn = document.createElement('button');
  btn.className = 'tb-cloud';
  btn.title = 'Google Drive: salvar na nuvem, PDF automático e sincronização';
  btn.innerHTML = '<i data-icon="cloud"></i><span>Drive</span>';
  const anchor = document.querySelector('.tb-present-split') || document.querySelector('.tb-claude') || document.querySelector('.tb-right');
  anchor.parentNode.insertBefore(btn, anchor);
  hydrateIcons(btn);
  let current = null;
  let status = null;

  async function refresh() {
    try { status = await cloudCall('cloud:status', { path: current }); } catch { status = null; }
    const here = status?.here;
    btn.classList.toggle('on', !!here);
    btn.querySelector('span').textContent = here ? `No ${here === 'Google Drive' ? 'Drive' : here}` : 'Drive';
    btn.title = here ? `Este arquivo está no ${here} e é sincronizado com a nuvem.` : status?.main ? `Salvar no ${status.main.label}: clique para as opções.` : 'Google Drive para computador não encontrado: clique para as opções.';
  }
  async function setPath(p) {
    current = p || null;
    await cloudCall('cloud:watch', { path: current }).catch(() => {});
    refresh();
  }

  // PDF automático (agrupado: salvamentos seguidos geram um PDF só)
  let pdfTimer = 0;
  async function afterSave(p) {
    if (!p) return;
    await cloudCall('cloud:mark-own', { path: p }).catch(() => {});
    if (p !== current) await setPath(p); else refresh();
    if (await cloudCall('cloud:want-pdf', { path: p }).catch(() => false)) {
      clearTimeout(pdfTimer);
      pdfTimer = setTimeout(() => makePdf(p, true), 2500);
    }
  }
  const pdfPath = (p) => p.replace(/\.[^.\\/]+$/, '.pdf');
  async function makePdf(p = current, quiet = false) {
    if (!p) { opts.flash('Salve o arquivo primeiro.'); return; }
    try { const t = await opts.makePdf(pdfPath(p)); if (!quiet || status?.here) opts.flash(`PDF ${status?.here ? 'atualizado no Drive' : 'salvo'}: ${t}`); } catch (e) { opts.flash(`Não foi possível gerar o PDF: ${e.message}`); }
  }

  // o arquivo mudou na nuvem (outro computador, celular, navegador)
  window.api.onFileChanged?.(({ path: p }) => {
    if (!current || p.toLowerCase() !== current.toLowerCase()) return;
    if (!opts.isDirty()) { opts.reload().then(() => opts.flash('Atualizado com a versão mais nova da nuvem.')); return; }
    dialog({
      title: 'O arquivo mudou na nuvem',
      width: 640,
      body: `<div style="line-height:1.5"><b>${esc(p.split(/[\\/]/).pop())}</b> foi alterado em outro lugar (outro computador, o celular ou o navegador), e você tem alterações não salvas aqui.<br><br>Qual versão você quer manter?</div>`,
      buttons: [
        { label: 'Usar a da nuvem', primary: true, run: () => { opts.reload().then(() => opts.flash('Versão da nuvem carregada.')); } },
        { label: 'Manter a minha', run: () => { opts.saveMine(); } },
        { label: 'Salvar a minha como cópia', run: () => { opts.saveAsIn(null); } },
        { label: 'Decidir depois', cancel: true },
      ],
    });
  });

  btn.addEventListener('click', async () => {
    await refresh();
    const s = status || { clouds: [], prefs: { pdf: 'cloud' } };
    const items = [];
    if (s.main) items.push({ head: s.here ? `Este arquivo está no ${s.here}` : `${s.main.label}: ${s.main.root}` });
    else items.push({ head: 'Google Drive para computador não encontrado' });
    if (s.main) {
      items.push({ label: `Salvar no ${s.main.label}...`, icon: 'cloud', run: async () => { opts.saveAsIn(await cloudCall('cloud:folder', {})); } });
      items.push({ label: 'Abrir a pasta no Explorador', icon: 'open', run: () => cloudCall('cloud:open-folder', {}).catch((e) => opts.flash(e.message)) });
    } else {
      items.push({ label: 'Instalar o Google Drive para computador...', icon: 'cloud', run: () => cloudCall('cloud:install-help', {}) });
      items.push({ label: 'Procurar de novo (depois de instalar)', run: refresh });
    }
    items.push('-', { label: 'Gerar PDF agora', icon: 'pdf', disabled: !current, run: () => makePdf(current) });
    items.push({ head: 'PDF automático ao salvar' });
    for (const [k, l] of PDF_MODES) items.push({ label: l, checked: (s.prefs?.pdf || 'cloud') === k, run: () => cloudCall('cloud:prefs', { patch: { pdf: k } }) });
    menu(btn, items);
  });

  refresh();
  return { setPath, afterSave, makePdf, refresh };
}
