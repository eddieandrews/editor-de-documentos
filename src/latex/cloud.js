// LaTeX + nuvem: projeto na pasta do Google Drive, PDF na pasta do projeto ao compilar
// e arquivos alterados em outro computador recarregados sozinhos.
import { menu, dialog, esc } from '../menu.js';
import { hydrateIcons } from '../icons.js';
import { S, call, on, flash } from './state.js';
import { openProject, refreshTree, compile, flushSave } from './project.js';

const PDF_MODES = [['cloud', 'Só para projetos no Drive'], ['always', 'Sempre'], ['never', 'Nunca']];

export function initLatexCloud() {
  const btn = document.createElement('button');
  btn.className = 'tb-cloud';
  btn.innerHTML = '<i data-icon="cloud"></i><span>Drive</span>';
  const anchor = document.querySelector('.tb-present-split') || document.querySelector('.tb-claude');
  anchor.parentNode.insertBefore(btn, anchor);
  hydrateIcons(btn);
  let status = null;
  let baseline = null; // { arquivo: data } da última vez que olhamos
  let timer = 0;

  async function refresh() {
    try { status = await call('cloud:status', { path: S.root }); } catch { status = null; }
    const here = status?.here;
    btn.classList.toggle('on', !!here);
    btn.querySelector('span').textContent = here ? 'No Drive' : 'Drive';
    btn.title = here ? `Este projeto está no ${here} e é sincronizado com a nuvem.` : 'Google Drive: clique para as opções.';
    clearInterval(timer);
    baseline = null;
    if (here && S.root) { baseline = await call('cloud:scan', { root: S.root }).catch(() => null); timer = setInterval(poll, 4000); }
  }
  // nossas próprias gravações não contam como "mudou na nuvem"
  const rebase = async () => { if (baseline && S.root) baseline = await call('cloud:scan', { root: S.root }).catch(() => baseline); };
  let polling = false;
  async function poll() {
    if (polling || !baseline || !S.root || document.hidden) return;
    polling = true;
    try {
      const root = S.root;
      const now = await call('cloud:scan', { root });
      if (root !== S.root) return;
      const changed = Object.keys(now).filter((f) => baseline[f] !== now[f]);
      const removed = Object.keys(baseline).filter((f) => !(f in now));
      if (!changed.length && !removed.length) return;
      // o arquivo aberto com edição ainda não gravada: guarda a versão daqui e avisa
      const pendingHere = document.getElementById('saveState')?.textContent === 'Salvando...';
      baseline = now;
      await refreshTree();
      for (const f of changed) {
        if (f === S.editor.file && pendingHere) continue;
        try { const r = await call('latex:read', { root, file: f }); if (!r.binary) S.editor.replaceIfOpen(f, r.text); } catch { /* sumiu */ }
      }
      for (const f of removed) S.editor.forget?.(f);
      await rebase();
      flash(`Atualizado da nuvem: ${[...changed, ...removed].slice(0, 3).join(', ')}${changed.length + removed.length > 3 ? '…' : ''}`, 6000);
      if (S.settings.autoCompile) compile();
    } finally { polling = false; }
  }
  on('saved', rebase);
  on('project', refresh);
  // PDF na pasta do projeto (fica junto no Drive)
  on('compiled', async () => {
    const r = S.lastCompile;
    if (!r?.pdf || !S.root) return;
    if (!(await call('cloud:want-pdf', { path: S.root }).catch(() => false))) return;
    const target = `${S.root}\\${(S.settings.main || 'main.tex').replace(/^.*[\\/]/, '').replace(/\.tex$/i, '')}.pdf`;
    try { await call('cloud:pdf', { from: r.pdf, target }); } catch { /* PDF aberto em outro programa */ }
  });

  btn.addEventListener('click', async () => {
    await refresh();
    const s = status || { prefs: { pdf: 'cloud' } };
    const items = [];
    items.push({ head: s.here ? `Este projeto está no ${s.here}` : s.main ? `${s.main.label}: ${s.main.root}` : 'Google Drive para computador não encontrado' });
    if (s.main) {
      if (S.root && !s.here) items.push({ label: `Copiar este projeto para o ${s.main.label}`, icon: 'cloud', run: copyToCloud });
      items.push({ label: 'Criar novos projetos no Drive', checked: !!s.prefs?.latexNew, run: () => call('cloud:prefs', { patch: { latexNew: !s.prefs?.latexNew } }) });
      items.push({ label: 'Abrir a pasta no Explorador', icon: 'open', run: () => call('cloud:open-folder', {}).catch((e) => flash(e.message)) });
    } else {
      items.push({ label: 'Instalar o Google Drive para computador...', icon: 'cloud', run: () => call('cloud:install-help', {}) });
      items.push({ label: 'Procurar de novo (depois de instalar)', run: refresh });
    }
    items.push({ head: 'PDF na pasta do projeto ao compilar' });
    for (const [k, l] of PDF_MODES) items.push({ label: l, checked: (s.prefs?.pdf || 'cloud') === k, run: () => call('cloud:prefs', { patch: { pdf: k } }) });
    menu(btn, items);
  });

  async function copyToCloud() {
    if (!S.root) return;
    await flushSave();
    try {
      const dest = await call('cloud:copy-project', { root: S.root });
      dialog({
        title: 'Projeto copiado para o Drive',
        width: 480,
        body: `<div style="line-height:1.5">O projeto foi copiado para:<br><b>${esc(dest)}</b><br><br>A partir de agora, trabalhe na cópia do Drive para ela ficar sincronizada com a nuvem. A pasta original continua onde estava.</div>`,
        buttons: [{ label: 'Abrir a cópia do Drive', primary: true, run: () => { openProject(dest); } }, { label: 'Agora não', cancel: true }],
      });
    } catch (e) { flash(e.message, 8000); }
  }
  return { refresh };
}
