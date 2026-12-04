// Painel único do GitHub: conectar, escolher/criar repositório, "Enviar alterações" e "Receber atualizações".
// Acessível pelo teclado (Tab/Shift+Tab presos no diálogo, Esc fecha, Enter confirma) e com rótulos ARIA.
// Recebe de ui.js as funções de que precisa (d) para não depender dele.
const stamp = () => { const n = new Date(); const p = (x) => String(x).padStart(2, '0'); return `${p(n.getDate())}/${p(n.getMonth() + 1)}/${n.getFullYear()} ${p(n.getHours())}:${p(n.getMinutes())}`; };

export async function openGithubHub(d) {
  const { S, call, esc, dialog, alertBox } = d;
  const hasProject = () => !!S.root;
  let avail = {};
  let g = null; // estado do repositório do projeto
  let repos = null; // lista de repositórios da conta (carregada sob demanda)
  let reposErr = '';
  let busy = false;
  let dlg;

  const msg = (text, kind = 'info') => {
    const m = dlg.$('#gh-msg');
    m.textContent = text || '';
    m.className = `gh-msg ${kind}`;
    m.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  };
  const setBusy = (b, text) => {
    busy = b;
    dlg.$$('#gh-body button, #gh-body input').forEach((e) => { if (e.dataset.keep !== '1') e.disabled = b; });
    if (b) msg(text, 'info');
  };
  const guard = async (text, fn) => {
    if (busy) return;
    setBusy(true, text);
    try { await fn(); } catch (e) { setBusy(false); msg(e.message || String(e), 'err'); await load(false); return; }
    setBusy(false);
    await load(false);
  };

  async function load(keepMsg) {
    const old = dlg.$('#gh-msg');
    const keep = keepMsg === false && old ? old.textContent : '';
    const kind = old ? old.className.replace('gh-msg ', '') : 'info';
    avail = await call('git:available').catch(() => ({}));
    g = hasProject() ? await call('git:status', { root: S.root }).catch(() => null) : null;
    if (g) { S.git = { ...g, account: S.git?.account }; }
    draw();
    if (keep) msg(keep, kind);
    d.refreshGit?.();
  }

  const statusHtml = () => {
    if (!avail.git) return `<div class="gh-row"><span>O <b>Git</b> não está instalado neste computador.</span><button class="btn primary" data-do="get-git">Baixar o Git</button></div><div class="hint">Instale, reinicie o Editor e abra este painel de novo. Guia: git-scm.com/downloads.</div>`;
    if (!avail.gh) return `<div class="gh-row"><span>O <b>GitHub CLI</b> (o programa oficial para entrar na conta) não está instalado.</span><button class="btn primary" data-do="get-gh">Baixar o GitHub CLI</button></div><div class="hint">Instale, reinicie o Editor e abra este painel de novo. Guia: cli.github.com.</div>`;
    if (!avail.ghAuth) return `<div class="gh-row"><span>Você não está conectado ao GitHub.</span><button class="btn primary" data-do="login">Entrar no GitHub</button></div><div class="hint">O Editor mostra um código e abre o site do GitHub para você autorizar. Nenhuma senha passa pelo Editor.</div>`;
    const who = (avail.accounts.find((a) => a.active) || avail.accounts[0] || {}).login || '';
    const cur = S.git?.account || who;
    return `<div class="gh-row"><span id="gh-who">Conectado como <b>${esc(cur)}</b></span><button class="btn" data-do="accounts" aria-label="Gerenciar contas do GitHub">Contas</button></div>`;
  };

  const projectHtml = () => {
    if (!avail.git || !avail.gh || !avail.ghAuth) return '';
    if (!hasProject()) return '<div class="hint">Abra um projeto para enviar ou receber alterações. Para trazer um repositório como novo projeto, use "Importar repositório".</div>';
    if (g && g.repo && g.remote) {
      const info = [`ramo ${esc(g.branch)}`, `${g.changes.length} alteração(ões)`, g.ahead ? `${g.ahead} a enviar` : '', g.behind ? `${g.behind} a receber` : ''].filter(Boolean).join(' · ');
      return `<div class="gh-repo"><div>Repositório: <b>${esc(g.github || g.remote)}</b></div><div class="hint">${info}</div></div>
        <label for="gh-commit">Mensagem da versão</label>
        <input type="text" id="gh-commit" value="Atualização feita no Editor — ${stamp()}" aria-label="Mensagem da versão a enviar">
        <div class="gh-row"><button class="btn primary" data-do="send" aria-label="Enviar alterações para o GitHub">Enviar alterações</button><button class="btn" data-do="receive" aria-label="Receber atualizações do GitHub">Receber atualizações</button><button class="btn" data-do="open">Abrir no GitHub</button></div>`;
    }
    return `<div><b>Este projeto ainda não está no GitHub.</b> Escolha um repositório existente ou crie um novo.</div>
      <div class="gh-cols"><div>
        <label for="gh-q">Repositório existente</label>
        <input type="text" id="gh-q" placeholder="Pesquisar repositórios..." aria-label="Pesquisar repositórios" aria-controls="gh-repos">
        <div class="gh-list" id="gh-repos" role="listbox" aria-label="Seus repositórios"><div class="hint" style="padding:8px">Carregando...</div></div>
        <button class="btn" data-do="link" id="gh-link" disabled>Vincular e receber</button>
      </div><div>
        <label for="gh-name">Novo repositório</label>
        <input type="text" id="gh-name" value="${esc(d.repoName(S.name || 'projeto'))}" aria-label="Nome do novo repositório">
        <div><label><input type="radio" name="gh-vis" value="private" checked> Privado</label> <label><input type="radio" name="gh-vis" value="public"> Público</label></div>
        <button class="btn primary" data-do="create">Publicar no GitHub</button>
      </div></div>`;
  };

  const draw = () => {
    dlg.$('#gh-body').innerHTML = `<div class="gh-box" id="gh-status">${statusHtml()}</div><div class="gh-box" id="gh-proj">${projectHtml()}</div>
      ${avail.git && avail.gh && avail.ghAuth ? '<div class="gh-row"><button class="btn" data-do="import">Importar repositório como novo projeto...</button></div>' : ''}
      <div id="gh-msg" class="gh-msg" role="status" aria-live="polite"></div>`;
    if (dlg.$('#gh-repos')) loadRepos();
    (dlg.$('#gh-commit') || dlg.$('button[data-do]'))?.focus();
  };

  let chosen = null;
  const renderRepos = () => {
    const box = dlg.$('#gh-repos');
    if (!box) return;
    if (reposErr) { box.innerHTML = `<div class="hint" style="padding:8px">${esc(reposErr)}</div>`; return; }
    const q = (dlg.$('#gh-q').value || '').toLowerCase();
    const list = (repos || []).filter((r) => r.nameWithOwner.toLowerCase().includes(q));
    box.innerHTML = list.slice(0, 200).map((r) => `<button class="gh-item${chosen && chosen.url === r.url ? ' sel' : ''}" role="option" aria-selected="${!!(chosen && chosen.url === r.url)}" data-url="${esc(r.url)}" data-account="${esc(r.account || '')}">${esc(r.nameWithOwner)}${r.isPrivate ? ' (privado)' : ''}<small>${esc(r.description || '')}</small></button>`).join('') || '<div class="hint" style="padding:8px">Nenhum repositório encontrado.</div>';
  };
  async function loadRepos() {
    if (repos === null && !reposErr) {
      try { repos = await call('git:repos'); } catch (e) { reposErr = e.message; }
    }
    renderRepos();
  }

  dlg = dialog({
    title: 'GitHub', width: 600,
    body: '<div id="gh-body" class="gh-hub"><div class="hint">Verificando...</div></div>',
    buttons: [{ label: 'Fechar', cancel: true, primary: false }],
    onOpen: (x) => { dlg = x; },
  });
  dlg.el.setAttribute('aria-label', 'GitHub: enviar e receber alterações');
  // Tab/Shift+Tab ficam presos dentro do diálogo
  dlg.el.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const f = [...dlg.el.querySelectorAll('button, input, select, textarea, a[href]')].filter((x) => !x.disabled && x.getClientRects().length);
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !dlg.el.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  dlg.el.addEventListener('input', (e) => { if (e.target.id === 'gh-q') renderRepos(); });
  dlg.el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'gh-commit') { e.preventDefault(); e.stopPropagation(); dlg.$('[data-do=send]')?.click(); }
  });
  dlg.el.addEventListener('click', (e) => {
    const item = e.target.closest('.gh-item[data-url]');
    if (item && dlg.$('#gh-repos')?.contains(item)) {
      chosen = (repos || []).find((r) => r.url === item.dataset.url) || null;
      renderRepos();
      dlg.$('#gh-link').disabled = !chosen;
      dlg.$(`.gh-item[data-url="${CSS.escape(item.dataset.url)}"]`)?.focus();
      return;
    }
    const b = e.target.closest('button[data-do]');
    if (!b || busy) return;
    const act = b.dataset.do;
    if (act === 'get-git') d.openExternal('https://git-scm.com/downloads');
    else if (act === 'get-gh') d.openExternal('https://cli.github.com');
    else if (act === 'login') { dlg.close(); d.loginDialog(); }
    else if (act === 'accounts') { dlg.close(); d.accountsDialog(); }
    else if (act === 'import') { dlg.close(); d.importDialog(); }
    else if (act === 'open') { if (g?.github) d.openExternal(`https://github.com/${g.github}`); }
    else if (act === 'send') {
      const message = dlg.$('#gh-commit').value.trim() || 'Atualização feita no Editor';
      guard('Enviando para o GitHub...', async () => {
        await d.flushSave();
        const r = await call('git:push', { root: S.root, message });
        await load(true);
        msg(r.committed ? 'Pronto: as alterações foram enviadas para o GitHub.' : 'Pronto: não havia nada novo; o GitHub está em dia.', 'ok');
        d.flash('Projeto enviado para o GitHub');
      }).then(() => {});
    } else if (act === 'receive') {
      guard('Recebendo atualizações do GitHub...', async () => {
        await d.flushSave();
        const r = await call('git:pull', { root: S.root });
        await d.afterPull();
        await load(true);
        msg(r.updated ? 'Pronto: as atualizações do GitHub foram trazidas para o projeto.' : (r.message || 'Pronto: o projeto já estava em dia com o GitHub.'), 'ok');
      });
    } else if (act === 'create') {
      const name = d.repoName(dlg.$('#gh-name').value);
      const visibility = dlg.$('[name=gh-vis]:checked').value;
      guard('Criando o repositório e enviando o projeto...', async () => {
        await d.flushSave();
        const r = await call('git:create', { root: S.root, name, description: 'Projeto LaTeX', visibility });
        await load(true);
        msg(`Pronto: repositório criado em ${r.url}`, 'ok');
      });
    } else if (act === 'link') {
      if (!chosen) return;
      guard('Vinculando o repositório...', async () => {
        await d.flushSave();
        await call('git:link', { root: S.root, url: d.normalizeRepoUrl(chosen.url) });
        if (chosen.account) await call('git:set-project-account', { root: S.root, login: chosen.account }).catch(() => {});
        const r = await call('git:pull', { root: S.root });
        await d.afterPull();
        await load(true);
        msg(r.updated ? 'Pronto: repositório vinculado e arquivos recebidos.' : 'Pronto: repositório vinculado.', 'ok');
      });
    }
  });
  await load(true);
  window.__githubHub = { get state() { return { avail, g, busy }; } };
  return dlg;
}
