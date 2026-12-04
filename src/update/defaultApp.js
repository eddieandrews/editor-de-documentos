// "Definir como aplicativo padrão…": no Linux roda `xdg-mime default` para os tipos escolhidos; no Windows (que não permite
// definir o padrão por programa) abre Configurações > Aplicativos > Aplicativos padrão já no Editor de Documentos.
// No AppImage também oferece "Integrar ao sistema". Processo principal: integration/index.js (canais system:*).
import { dialog, esc } from '../menu.js';

const call = (ch, arg) => window.api.call(ch, arg).then((r) => { if (r && r.ok) return r.value; throw new Error((r && r.error) || 'Falha'); });
const live = () => !!(window.api && window.api.call) && window.api.platform !== 'android'; // no Android não há app padrão do sistema a definir aqui

export async function openDefaultAppDialog() {
  if (!live()) return;
  let info;
  try { info = await call('system:default-info'); } catch (e) { dialog({ title: 'Definir como aplicativo padrão', body: esc(e.message), buttons: [{ label: 'OK', primary: true, cancel: true }] }); return; }

  if (info.platform === 'win32') {
    dialog({
      title: 'Definir como aplicativo padrão', width: 480,
      body: `<div style="line-height:1.5"><p style="margin-top:0">O Windows não deixa um programa se definir como padrão: a escolha é sua, em <b>Configurações &gt; Aplicativos &gt; Aplicativos padrão</b>.</p><p style="margin-bottom:0">O Editor de Documentos aparece nessa lista com os tipos que abre (${info.types.map((t) => '.' + t.ext).join(', ')}). Escolha o tipo e clique em <b>Editor de Documentos</b>. Também dá para clicar com o botão direito num arquivo &gt; <b>Abrir com</b> &gt; <b>Escolher outro aplicativo</b> &gt; <b>Sempre</b>.</p></div>`,
      buttons: [{ label: 'Fechar', cancel: true }, { label: 'Abrir as configurações', primary: true, run: () => { call('system:open-default-apps').catch(() => {}); } }],
    });
    return;
  }

  const rows = info.types.map((t) => `<label class="da-row"><input type="checkbox" data-mime="${esc(t.mime)}" checked> <span>${esc(t.name)}</span> <small>.${esc(t.ext)}</small></label>`).join('');
  const needIntegration = info.appImage && !info.integrated;
  const d = dialog({
    title: 'Definir como aplicativo padrão', width: 500,
    body: `<style>.da-row{display:flex;align-items:center;gap:8px;padding:4px 0}.da-row small{color:#707070;margin-left:auto}.da-res{margin:10px 0 0;font-size:13px;line-height:1.5}.da-res .bad{color:#b3261e}</style>
      <div style="line-height:1.5">
        ${needIntegration ? '<p style="margin-top:0"><b>Antes:</b> este AppImage ainda não está integrado ao sistema. Clique em <b>Integrar ao sistema</b> para criar o atalho e registrar os tipos de arquivo.</p>' : '<p style="margin-top:0">Marque os tipos que devem abrir no Editor de Documentos por padrão.</p>'}
        <div>${rows}</div>
        <div class="da-res" id="daRes" aria-live="polite"></div>
      </div>`,
    buttons: [
      { label: 'Fechar', cancel: true },
      ...(info.appImage ? [{ label: info.integrated ? 'Atualizar integração' : 'Integrar ao sistema', keepOpen: true, run: async (api) => { const res = api.$('#daRes'); try { await call('system:integrate'); res.textContent = 'Integrado: o aplicativo agora aparece no menu de aplicativos.'; } catch (e) { res.innerHTML = `<span class="bad">${esc(e.message)}</span>`; } return false; } }] : []),
      { label: 'Definir como padrão', primary: true, keepOpen: true, run: async (api) => {
        const mimes = api.$$('[data-mime]:checked').flatMap((c) => {
          const t = info.types.find((x) => x.mime === c.dataset.mime);
          return t ? [t.mime, ...t.aliases] : [];
        });
        const res = api.$('#daRes');
        if (!mimes.length) { res.textContent = 'Marque pelo menos um tipo.'; return false; }
        res.textContent = 'Aplicando…';
        try {
          const out = await call('system:set-defaults', { mimes });
          const ok = out.filter((r) => r.ok).length;
          const bad = out.filter((r) => !r.ok);
          res.innerHTML = `${ok} de ${out.length} tipos definidos.${bad.length ? `<div class="bad">${bad.map((r) => `${esc(r.mime)}: ${esc(r.message)}`).join('<br>')}</div>` : ''}`;
        } catch (e) { res.innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
        return false;
      } },
    ],
  });
  void d;
}

export function defaultAppCommands(section = 'Ajuda') {
  return live() ? [{ id: 'ajuda|aplicativo-padrao', label: 'Definir como aplicativo padrão…', section, icon: 'settings', keywords: 'padrão default abrir com associar tipos de arquivo integrar sistema xdg-mime', run: () => openDefaultAppDialog() }] : [];
}

// botão para o painel Ajuda de cada modo
export function addDefaultAppButton(root = document) {
  if (!live()) return;
  const body = root.querySelector('.panel[data-panel="help"] .gbody:last-of-type') || root.querySelector('.panel[data-panel="help"] .gbody');
  if (!body || body.querySelector('[data-default-app]')) return;
  const b = document.createElement('button');
  b.className = 'big'; b.type = 'button'; b.dataset.defaultApp = '1'; b.title = 'Definir como aplicativo padrão';
  b.innerHTML = '<i data-icon="settings" class="i32"></i><span>Aplicativo padrão</span>';
  body.appendChild(b);
}

let wired = false;
export function initDefaultApp() {
  if (wired) return; wired = true;
  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target.closest('[data-default-app]') : null;
    if (t) { e.preventDefault(); openDefaultAppDialog(); }
  });
}
