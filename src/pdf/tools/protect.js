// Ferramenta Proteger: senha de abertura e de permissões (AES-256 / AES-128), remover segurança,
// propriedades de segurança, propriedades do documento e remoção de informações ocultas.
import { h } from '../util.js';
import { section } from './ui.js';

const PREFIX = 'pdf-protect';
const SVG = (d, extra = '') => `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICON = {
  lock: SVG('<rect x="4" y="9" width="12" height="8.500" rx="1.800"/><path d="M6.500 9V6.500a3.500 3.500 0 0 1 7 0V9"/><path d="M10 12.500v2"/>'),
  open: SVG('<rect x="4" y="9" width="12" height="8.500" rx="1.800"/><path d="M6.500 9V6.500a3.500 3.500 0 0 1 6.600-1.600"/>'),
  eye: SVG('<path d="M1.800 10S5 4.500 10 4.500 18.200 10 18.200 10 15 15.500 10 15.500 1.800 10 1.800 10Z"/><circle cx="10" cy="10" r="2.400"/>'),
  eyeOff: SVG('<path d="M2.500 2.500l15 15"/><path d="M8.200 4.700A8 8 0 0 1 10 4.500c5 0 8.200 5.500 8.200 5.500a13 13 0 0 1-2.600 3.100M5.400 6.100A13 13 0 0 0 1.800 10S5 15.500 10 15.500a8 8 0 0 0 3-.6"/><path d="M8.300 8.300a2.400 2.400 0 0 0 3.400 3.400"/>'),
  x: SVG('<path d="M5.500 5.500l9 9M14.500 5.500l-9 9"/>', 'stroke-width="1.8"'),
  shield: SVG('<path d="M10 2.500 16 5v4.500c0 3.800-2.500 6.500-6 8-3.500-1.500-6-4.200-6-8V5Z"/><path d="M7.200 10l2 2 3.600-3.800"/>'),
  info: SVG('<circle cx="10" cy="10" r="7.500"/><path d="M10 9v4.500M10 6.500v.1"/>'),
};

const CSS = `
.${PREFIX}-card { border: 1px solid var(--line); border-radius: 12px; padding: 12px; background: #fff; display: flex; flex-direction: column; gap: 8px; }
.${PREFIX}-card.ok { background: linear-gradient(180deg,#fff,#f7fbf6); border-color: #cfe3cb; }
.${PREFIX}-card.lock { background: linear-gradient(180deg,#fff,var(--accent-soft)); border-color: #efc2cc; }
.${PREFIX}-head { display: flex; gap: 10px; align-items: center; }
.${PREFIX}-ico { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: #eee7ea; color: #6d6064; flex: none; }
.${PREFIX}-card.lock .${PREFIX}-ico { background: var(--accent); color: #fff; }
.${PREFIX}-card.ok .${PREFIX}-ico { background: #e3f1e0; color: #3d7a35; }
.${PREFIX}-head b { display: block; font-size: 13.5px; } .${PREFIX}-head small { color: #7d6e73; font-size: 12px; }
.${PREFIX}-perms { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; font-size: 12px; color: #5a4e52; }
.${PREFIX}-perms span::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; background: #3d9a4a; }
.${PREFIX}-perms span.no::before { background: #c62828; } .${PREFIX}-perms span.no { color: #8a7b80; text-decoration: line-through; }
.${PREFIX}-btn { height: 34px; border-radius: 17px; border: 1px solid #d9ced2; background: #fff; padding: 0 14px; font-size: 12.5px; display: inline-flex; gap: 7px; align-items: center; justify-content: center; cursor: pointer; }
.${PREFIX}-btn:hover { background: var(--accent-soft); border-color: #eec3cd; }
.${PREFIX}-btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
.${PREFIX}-btn.primary:hover { background: var(--accent-dark); }
.${PREFIX}-btn svg { width: 16px; height: 16px; }
.${PREFIX}-btn:disabled { opacity: .5; pointer-events: none; }
.${PREFIX}-chip { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 10px; border-radius: 999px; background: var(--accent); color: #fff; font-size: 12.5px; font-weight: 600; box-shadow: 0 2px 8px rgba(164,19,60,.28); }
.${PREFIX}-chip svg { width: 16px; height: 16px; flex: none; } .${PREFIX}-chip span { flex: 1; }
.${PREFIX}-chip button { width: 24px; height: 24px; border-radius: 50%; border: 0; background: rgba(255,255,255,.22); color: #fff; display: grid; place-items: center; cursor: pointer; padding: 0; }
.${PREFIX}-chip button:hover { background: rgba(255,255,255,.4); } .${PREFIX}-chip button svg { width: 13px; height: 13px; }
.${PREFIX}-fields { display: flex; flex-direction: column; gap: 6px; } .${PREFIX}-fields label { font-size: 12px; color: #6d6064; display: flex; flex-direction: column; gap: 3px; }
.${PREFIX}-fields input[type=text] { height: 30px; }
.${PREFIX}-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.${PREFIX}-dlg { width: 440px; max-width: 100%; display: flex; flex-direction: column; gap: 12px; font-size: 13px; }
.${PREFIX}-dlg fieldset { border: 1px solid var(--line); border-radius: 10px; margin: 0; padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.${PREFIX}-dlg legend { padding: 0 6px; font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
.${PREFIX}-pw { position: relative; width: 100%; } .${PREFIX}-pw input { width: 100%; box-sizing: border-box; padding-right: 36px !important; }
.${PREFIX}-pw button { position: absolute; right: 3px; top: 3px; width: 24px; height: 22px; border: 0; background: transparent; color: #6d6064; display: grid; place-items: center; border-radius: 5px; cursor: pointer; padding: 0; }
.${PREFIX}-pw button:hover { background: var(--hover); } .${PREFIX}-pw button svg { width: 16px; height: 16px; }
.${PREFIX}-meter { height: 5px; border-radius: 3px; background: #ece5e8; overflow: hidden; } .${PREFIX}-meter i { display: block; height: 100%; width: 0; border-radius: 3px; transition: width .2s, background .2s; }
.${PREFIX}-mtxt { font-size: 11.5px; color: #7d6e73; min-height: 14px; }
.${PREFIX}-checks { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; }
.${PREFIX}-checks label { display: flex; gap: 7px; align-items: center; } .${PREFIX}-checks input { accent-color: var(--accent); }
.${PREFIX}-err { color: #b3261e; font-size: 12.5px; min-height: 16px; }
.${PREFIX}-dlg select { height: 30px; }
`;
function injectCss() {
  if (document.getElementById(`${PREFIX}-css`)) return;
  const s = document.createElement('style'); s.id = `${PREFIX}-css`; s.textContent = CSS; document.head.append(s);
}

// ---------- estado do módulo ----------
let pending = null; // { encrypt } aplicado no próximo salvamento
let offs = [];
let refreshPanel = null;
const listeners = new Set();
const notify = () => { listeners.forEach((f) => { try { f(); } catch { /* painel fechado */ } }); };

// intercepta ctx.save / ctx.build para incluir options.encrypt quando houver proteção pendente
function installHook(ctx) {
  if (ctx.__protectHooked) return;
  ctx.__protectHooked = true;
  const save = ctx.save; const build = ctx.build;
  ctx.save = async (o = {}) => {
    const options = { ...(o.options || {}) };
    if (pending && !options.encrypt) options.encrypt = pending.encrypt;
    const r = await save({ ...o, options });
    if (r && options.encrypt && pending && options.encrypt === pending.encrypt) { pending = null; notify(); }
    return r;
  };
  ctx.build = (options = {}) => build(pending && !options.encrypt ? { ...options, encrypt: pending.encrypt } : options);
  ctx.on('open', ({ keepView }) => { if (!keepView && pending) { pending = null; notify(); } });
  ctx.on('close', () => { pending = null; notify(); });
}

function strength(pw) {
  if (!pw) return { score: 0, label: '', color: '#ddd' };
  let s = 0;
  if (pw.length >= 8) s++; if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  if (pw.length < 6) s = Math.min(s, 1);
  const lv = [['Muito fraca', '#c62828'], ['Fraca', '#e65100'], ['Razoável', '#f9a825'], ['Boa', '#7cb342'], ['Forte', '#2e7d32'], ['Excelente', '#1b5e20']][s];
  return { score: s, label: lv[0], color: lv[1] };
}

// campo de senha com botão mostrar/ocultar
function pwField(placeholder) {
  const inp = h('input', { type: 'password', placeholder, autocomplete: 'new-password' });
  const btn = h('button', { type: 'button', title: 'Mostrar ou ocultar a senha', html: ICON.eye });
  btn.addEventListener('click', () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; btn.innerHTML = show ? ICON.eyeOff : ICON.eye; });
  return { wrap: h('div', { class: `${PREFIX}-pw` }, inp, btn), inp };
}

async function securityInfo(ctx) {
  const info = { encrypted: false, perms: null, hasPassword: !!ctx.doc.passwords?.main };
  try {
    const pdf = ctx.pdfDoc('main');
    const pm = pdf ? await pdf.getPermissions() : null;
    if (pm) {
      info.encrypted = true;
      const has = (f) => (pm.has ? pm.has(f) : pm.includes(f));
      info.perms = { print: has(4) || has(2048), modify: has(8), copy: has(16), annotate: has(32), fillForms: has(256) };
    }
  } catch { /* sem informação */ }
  return info;
}

function protectDialog(ctx, onChoose) {
  const op = pwField('Senha para abrir o documento');
  const cf = pwField('Confirmar senha');
  const ow = pwField('Senha de permissões (proprietário)');
  const meter = h('div', { class: `${PREFIX}-meter` }, h('i'));
  const mtxt = h('div', { class: `${PREFIX}-mtxt` });
  op.inp.addEventListener('input', () => { const s = strength(op.inp.value); meter.firstChild.style.width = `${(s.score / 5) * 100}%`; meter.firstChild.style.background = s.color; mtxt.textContent = s.label ? `Força da senha: ${s.label}` : ''; });
  const perm = (k, label, on = true) => { const c = h('input', { type: 'checkbox', 'data-k': k }); c.checked = on; return h('label', {}, c, label); };
  const checks = h('div', { class: `${PREFIX}-checks` }, perm('print', 'Permitir impressão'), perm('copy', 'Permitir cópia de texto'), perm('modify', 'Permitir edição'), perm('annotate', 'Permitir comentários'), perm('fillForms', 'Permitir preencher formulários'));
  const alg = h('select', {}, h('option', { value: 'aes256' }, 'AES de 256 bits (recomendado)'), h('option', { value: 'aes128' }, 'AES de 128 bits (compatibilidade com leitores antigos)'));
  const err = h('div', { class: `${PREFIX}-err` });
  const body = h('div', { class: `${PREFIX}-dlg` },
    h('fieldset', {}, h('legend', {}, 'Senha para abrir'), op.wrap, meter, mtxt, cf.wrap),
    h('fieldset', {}, h('legend', {}, 'Permissões'), ow.wrap, checks, h('div', { class: `${PREFIX}-mtxt` }, 'As restrições só valem com uma senha de permissões; ela também abre o arquivo com todos os direitos.')),
    h('fieldset', {}, h('legend', {}, 'Criptografia'), alg),
    err);
  const read = () => {
    const user = op.inp.value; const owner = ow.inp.value;
    const permissions = {};
    checks.querySelectorAll('input').forEach((c) => { permissions[c.dataset.k] = c.checked; });
    const restricted = Object.values(permissions).some((v) => !v);
    if (user && user !== cf.inp.value) return { error: 'A confirmação da senha não confere.' };
    if (restricted && !owner) return { error: 'Para restringir permissões, defina a senha de permissões.' };
    if (!user && !owner) return { error: 'Defina a senha para abrir ou a senha de permissões.' };
    if (user && owner && user === owner) return { error: 'Use senhas diferentes para abrir e para permissões.' };
    return { encrypt: { userPassword: user, ownerPassword: owner || user, permissions, algorithm: alg.value }, summary: user ? 'senha para abrir' : 'permissões restritas' };
  };
  const go = (mode) => (d) => { const r = read(); if (r.error) { err.textContent = r.error; return false; } onChoose(mode, r.encrypt); return undefined; };
  ctx.dialog.dialog({
    title: 'Proteger com senha', width: 480, body,
    buttons: [{ label: 'Cancelar', cancel: true }, { label: 'Salvar cópia protegida…', run: go('copy') }, { label: 'Proteger ao salvar', primary: true, run: go('pending') }],
    onOpen: () => op.inp.focus(),
  });
  setTimeout(() => op.inp.focus(), 50);
}

export default {
  id: 'protect', label: 'Proteger', icon: 'protect', color: '#6A1B9A', order: 7,
  open(panel, ctx) {
    injectCss();
    installHook(ctx);
    const statusBox = h('div');
    const pendBox = h('div');
    const secActions = h('div', { class: `${PREFIX}-actions` });
    const meta = {};
    const field = (k, label, ph) => { const i = h('input', { type: 'text', placeholder: ph || '' }); meta[k] = i; return h('label', {}, label, i); };
    const propsBox = h('div', { class: `${PREFIX}-fields` }, field('title', 'Título'), field('author', 'Autor'), field('subject', 'Assunto'), field('keywords', 'Palavras-chave', 'separadas por vírgula'));
    const fillMeta = () => { const m = ctx.doc.meta || {}; for (const k of Object.keys(meta)) meta[k].value = m[k] || ''; };

    const btn = (label, icon, cls, fn) => { const b = h('button', { class: `${PREFIX}-btn ${cls || ''}`, type: 'button', html: icon || '' }, label); b.addEventListener('click', fn); return b; };

    const doSave = async (opts) => {
      const keepName = ctx.doc.name;
      try {
        if (opts.copy) ctx.doc.name = `${keepName}_protegido`;
        const r = await ctx.save({ saveAs: true, options: opts.options });
        if (r) ctx.toast('Cópia protegida salva.');
        return r;
      } catch (e) { if (!e.cancelled) ctx.dialog.alert('Proteger', e.message); return null; } finally { if (ctx.doc.name === `${keepName}_protegido`) ctx.doc.name = keepName; }
    };

    const startProtect = () => {
      if (!ctx.S.loaded) { ctx.toast('Abra um PDF para protegê-lo.'); return; }
      protectDialog(ctx, async (mode, encrypt) => {
        if (mode === 'pending') { pending = { encrypt }; ctx.setDirty(true); notify(); ctx.toast('A proteção será aplicada ao salvar.'); } else await doSave({ copy: true, options: { encrypt } });
      });
    };
    const removeSecurity = async () => {
      if (!ctx.S.loaded) return;
      const ok = await ctx.dialog.confirm('Remover segurança', 'O arquivo será gravado sem senha e sem restrições de permissão. Qualquer pessoa poderá abri-lo, copiar e editar. Deseja continuar?', { yes: 'Remover e salvar' });
      if (!ok) return;
      pending = null;
      try {
        const r = await ctx.save({ saveAs: !ctx.doc.path, options: {} });
        if (r) { delete ctx.doc.passwords.main; ctx.toast('Segurança removida do arquivo.'); }
      } catch (e) { if (!e.cancelled) ctx.dialog.alert('Remover segurança', e.message); }
      notify();
    };

    const draw = async () => {
      const info = ctx.S.loaded ? await securityInfo(ctx) : { encrypted: false };
      const cls = info.encrypted ? 'lock' : 'ok';
      const permList = info.perms ? h('div', { class: `${PREFIX}-perms` }, ...[['print', 'Impressão'], ['copy', 'Cópia de texto'], ['modify', 'Edição'], ['annotate', 'Comentários'], ['fillForms', 'Preencher formulários']].map(([k, l]) => h('span', { class: info.perms[k] ? '' : 'no' }, l))) : null;
      statusBox.replaceChildren(h('div', { class: `${PREFIX}-card ${cls}` },
        h('div', { class: `${PREFIX}-head` }, h('div', { class: `${PREFIX}-ico`, html: info.encrypted ? ICON.lock : ICON.open }),
          h('div', {}, h('b', {}, !ctx.S.loaded ? 'Nenhum documento aberto' : info.encrypted ? (info.hasPassword ? 'Protegido por senha' : 'Permissões restritas') : 'Sem proteção'),
            h('small', {}, !ctx.S.loaded ? 'Abra um PDF para ver a segurança.' : info.encrypted ? 'O arquivo aberto está criptografado.' : 'Qualquer pessoa pode abrir e editar.'))),
        permList,
        info.encrypted ? h('p', { class: 'tp-note' }, 'Ao salvar normalmente, a proteção é removida do arquivo. Para mantê-la, use "Proteger com senha" novamente antes de salvar.') : null));
      secActions.replaceChildren(btn('Proteger com senha…', ICON.lock, 'primary', startProtect));
      if (info.encrypted) secActions.append(btn('Remover segurança', ICON.open, '', removeSecurity));
      pendBox.replaceChildren();
      if (pending) {
        const e = pending.encrypt;
        pendBox.append(h('div', { class: `${PREFIX}-chip`, title: `${e.algorithm === 'aes128' ? 'AES-128' : 'AES-256'} ${e.userPassword ? '· senha para abrir' : ''}` },
          h('span', { html: ICON.shield }), h('span', {}, 'Protegido ao salvar'),
          (() => { const b = h('button', { title: 'Remover proteção pendente', html: ICON.x }); b.addEventListener('click', () => { pending = null; notify(); ctx.toast('Proteção pendente removida.'); }); return b; })()));
      }
      fillMeta();
    };
    refreshPanel = () => draw();
    listeners.add(refreshPanel);

    const applyMeta = () => {
      if (!ctx.S.loaded) return;
      ctx.doc.meta = { title: meta.title.value, author: meta.author.value, subject: meta.subject.value, keywords: meta.keywords.value };
      ctx.commit('Propriedades do documento'); ctx.setDirty(true); ctx.toast('Propriedades atualizadas. Elas são gravadas ao salvar.');
    };
    const clearHidden = async () => {
      if (!ctx.S.loaded) return;
      const ok = await ctx.dialog.confirm('Remover informações ocultas', 'Título, autor, assunto e palavras-chave serão apagados do arquivo ao salvar. Deseja continuar?', { yes: 'Remover' });
      if (!ok) return;
      ctx.doc.meta = { title: '', author: '', subject: '', keywords: '' };
      ctx.commit('Remover informações ocultas'); ctx.setDirty(true); fillMeta(); ctx.toast('Metadados removidos. Salve para gravar.');
    };

    panel.replaceChildren(
      section('Segurança do arquivo', statusBox, pendBox, secActions),
      section('Propriedades do documento', propsBox, h('div', { class: `${PREFIX}-actions` }, btn('Aplicar propriedades', '', '', applyMeta))),
      section('Informações ocultas', h('p', { class: 'tp-note' }, 'Apaga os metadados de identificação (título, autor, assunto e palavras-chave) para publicar o arquivo sem rastros.'), h('div', { class: `${PREFIX}-actions` }, btn('Remover informações ocultas', '', '', clearHidden))),
      section('', h('p', { class: 'tp-note', html: `${ICON.info.replace('width="20" height="20"', 'width="14" height="14" style="vertical-align:-2px;margin-right:4px"')}Dica: AES-256 é o padrão atual; use AES-128 só se o destinatário tiver um leitor antigo.` })),
    );
    draw();
    offs = [ctx.on('open', draw), ctx.on('saved', draw), ctx.on('close', draw)];
  },
  close() { offs.forEach((f) => f()); offs = []; if (refreshPanel) listeners.delete(refreshPanel); refreshPanel = null; },
};
