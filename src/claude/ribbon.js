// Guia "Claude" da faixa de opções: configurações direto na guia (motor, modelo, esforço, opções)
// e a situação da conexão. Usada nos modos Documentos, LaTeX e Planilhas.
import { hydrateIcons } from '../icons.js';
import { esc } from '../menu.js';
import { refresh as refreshShell } from '../shell/shell.js';

const EFFORT = { low: 'Baixo', medium: 'Médio', high: 'Alto', xhigh: 'Muito alto', max: 'Máximo' };
async function call(ch, arg) { const r = await window.api.call(ch, arg); if (!r.ok) throw new Error(r.error); return r.value; }

export function initClaudeRibbon(panel) {
  const tab = document.querySelector('[data-panel="claude"]');
  if (!tab) return;
  // troca o grupo antigo "Claude" (só botões que abriam outras janelas) pelos controles
  const old = [...tab.querySelectorAll('.group')].find((g) => (g.dataset.name || g.querySelector('.glabel')?.textContent.trim()) === 'Claude');
  const group = document.createElement('div');
  group.className = 'group cl-rib';
  group.innerHTML = `
    <div class="gbody rows">
      <div class="row"><span class="cl-rib-l">Usar</span><select id="clrEngine" title="Como o Claude roda">
        <option value="code">Minha assinatura do Claude (Claude Code)</option>
        <option value="api">API da Anthropic (créditos)</option></select></div>
      <div class="row"><span class="cl-rib-l">Modelo</span><select id="clrModel" title="Modelo do Claude"></select>
        <span class="cl-rib-l" style="margin-left:8px">Esforço</span><select id="clrEffort" title="Quanto o Claude pensa antes de responder"></select></div>
      <div class="row"><label class="ck" id="clrApproveL"><input type="checkbox" id="clrApprove"> Pedir aprovação antes de editar</label>
        <label class="ck" style="margin-left:10px"><input type="checkbox" id="clrThink"> Mostrar raciocínio</label></div>
    </div>
    <div class="glabel">Configuração</div>`;
  const status = document.createElement('div');
  status.className = 'group cl-rib';
  status.innerHTML = `
    <div class="gbody rows">
      <div class="row cl-rib-status"><span class="dot"></span><span id="clrStatus">Verificando…</span></div>
      <div class="row"><button class="btn" id="clrLogin" hidden>Entrar</button><button class="btn" id="clrMore">Instruções e conta...</button></div>
    </div>
    <div class="glabel">Conexão</div>`;
  if (old) { old.replaceWith(group); group.after(status); } else { tab.append(group, status); }
  hydrateIcons(group);
  refreshShell(); // no shell, os grupos novos viram parte da barra de ferramentas
  const $ = (id) => document.getElementById(id);
  let st = null;
  let cc = null;

  async function refresh(full = false) {
    try { st = await call('claude:status'); } catch { return; }
    if (full || !cc) cc = await call('claude:cc-status').catch(() => ({ found: false }));
    $('clrEngine').value = st.engine === 'code' ? 'code' : 'api';
    $('clrModel').innerHTML = st.models.map((m) => `<option value="${esc(m.id)}"${m.id === st.model ? ' selected' : ''}>${esc(m.name.replace('Claude ', ''))}${m.price ? ` — US$ ${String(m.price[0]).replace('.', ',')}/${String(m.price[1]).replace('.', ',')}` : ''}</option>`).join('');
    $('clrEffort').innerHTML = st.efforts.map((e) => `<option value="${e}"${e === st.effort ? ' selected' : ''}>${EFFORT[e]}</option>`).join('');
    $('clrThink').checked = !!st.showThinking;
    const code = st.engine === 'code';
    // no Claude Code a edição é feita pelo próprio programa; dá para desfazer tudo depois
    $('clrApprove').checked = !code && !!st.approve;
    $('clrApprove').disabled = code;
    $('clrApproveL').title = code ? 'Com a assinatura (Claude Code), as edições são feitas direto; use "Desfazer tudo" no painel para voltar.' : 'Mostra cada edição antes e espera você clicar em Aplicar.';
    $('clrApproveL').style.opacity = code ? 0.5 : 1;
    // os preços só valem para a API (na assinatura não há cobrança por uso)
    if (code) [...$('clrModel').options].forEach((o) => { o.textContent = o.textContent.replace(/ — US\$.*$/, ''); });
    let text; let ok; let login = null;
    if (code) {
      if (!cc.found) { text = 'Claude Code não está instalado neste computador'; ok = false; login = 'Como instalar'; }
      else if (!cc.loggedIn) { text = 'Claude Code sem login'; ok = false; login = 'Entrar no Claude Code'; }
      else { text = `Assinatura ${cc.plan ? cc.plan.charAt(0).toUpperCase() + cc.plan.slice(1) : ''} conectada${cc.email ? ` (${cc.email})` : ''}`; ok = true; }
    } else if (st.keySource === 'profile') { text = `API: conta da Anthropic conectada${st.profile?.account ? ` (${st.profile.account})` : ''}`; ok = true; }
    else if (st.keySource) { text = 'API: chave configurada'; ok = true; }
    else { text = 'API sem conta nem chave'; ok = false; login = 'Entrar com a conta da Anthropic'; }
    $('clrStatus').textContent = text;
    status.querySelector('.dot').className = `dot ${ok ? 'ok' : 'bad'}`;
    $('clrLogin').hidden = !login;
    $('clrLogin').textContent = login || '';
  }
  const save = async (patch) => { await call('claude:save-settings', { patch }); await refresh(); panel.refreshStatus?.(); };
  $('clrEngine').onchange = (e) => save({ engine: e.target.value }).then(() => refresh(true));
  $('clrModel').onchange = (e) => save({ model: e.target.value });
  $('clrEffort').onchange = (e) => save({ effort: e.target.value });
  $('clrApprove').onchange = (e) => save({ approve: e.target.checked });
  $('clrThink').onchange = (e) => save({ showThinking: e.target.checked });
  $('clrMore').onclick = () => panel.settings();
  $('clrLogin').onclick = async () => {
    const code = $('clrEngine').value === 'code';
    if (code) await call(cc?.found ? 'claude:cc-login' : 'claude:cc-install').catch(() => {});
    else { panel.open(); }
    $('clrStatus').textContent = code && cc?.found ? 'Conclua o login na janela do terminal e depois clique em Claude de novo.' : $('clrStatus').textContent;
  };
  // atualiza ao abrir a guia (a situação do login pode ter mudado)
  document.querySelector('[data-tab="claude"]')?.addEventListener('click', () => refresh(true));
  refresh(true);
  return { refresh };
}
