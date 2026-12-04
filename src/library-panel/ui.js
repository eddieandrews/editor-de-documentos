// Interface compartilhada da Biblioteca nos modos: CSS, janela modal simples e o seletor de referências (citar).
import { L, esc, shortAuthors, yearOf, entryFor, toSnapshot } from './lib.js';

const CSS = `
.lbp-root, .lbp-modal { --lb-bg: var(--card, #fff); --lb-text: var(--text, #242424); --lb-muted: var(--muted, #6b6b6b); --lb-line: var(--line, #e1e1e1); --lb-hover: var(--hover, #f0f0f0); --lb-acc: var(--accent, #0e6b73); --lb-accd: var(--accent-dark, #0a4f55); --lb-soft: var(--accent-soft2, #e4eef0); font: 13px/1.35 "Segoe UI", system-ui, sans-serif; color: var(--lb-text); }
.lbp-root *, .lbp-modal * { box-sizing: border-box; }
.lbp-root button, .lbp-modal button { font: inherit; color: inherit; cursor: pointer; }
.lbp-root input, .lbp-root select, .lbp-modal input, .lbp-modal select, .lbp-modal textarea { font: inherit; color: inherit; background: var(--lb-bg); border: 1px solid var(--ctl-bd, #bdbdbd); border-radius: 7px; padding: 5px 8px; min-width: 0; }
.lbp-root input:focus, .lbp-modal input:focus, .lbp-root select:focus, .lbp-modal select:focus { outline: 2px solid var(--lb-acc); outline-offset: -1px; }
.lbp-btn { border: 1px solid var(--ctl-bd, #bdbdbd); background: var(--lb-bg); border-radius: 7px; padding: 4px 10px; }
.lbp-btn:hover { background: var(--lb-hover); }
.lbp-btn.pri { background: var(--lb-acc); border-color: var(--lb-acc); color: #fff; }
.lbp-btn.pri:hover { background: var(--lb-accd); }
.lbp-btn.sm { padding: 2px 8px; font-size: 12px; }
.lbp-btn:disabled { opacity: .45; cursor: default; }
.lbp-modal-ov { position: fixed; inset: 0; z-index: 100000; background: rgba(20, 8, 12, .38); display: grid; place-items: center; }
.lbp-modal { background: var(--lb-bg); border-radius: 12px; box-shadow: 0 18px 60px rgba(30, 10, 20, .35); width: min(720px, calc(100vw - 40px)); max-height: calc(100vh - 60px); display: flex; flex-direction: column; overflow: hidden; }
.lbp-modal header { padding: 12px 16px; font-weight: 600; font-size: 15px; border-bottom: 1px solid var(--lb-line); display: flex; align-items: center; }
.lbp-modal header span { flex: 1; }
.lbp-modal .lbp-x { border: 0; background: none; font-size: 18px; line-height: 1; padding: 0 4px; color: var(--lb-muted); }
.lbp-modal .lbp-body { padding: 12px 16px; overflow: auto; display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.lbp-modal footer { padding: 10px 16px; border-top: 1px solid var(--lb-line); display: flex; gap: 8px; justify-content: flex-end; align-items: center; }
.lbp-modal footer .lbp-hint { margin-right: auto; color: var(--lb-muted); font-size: 12px; }
.lbp-pick-res { border: 1px solid var(--lb-line); border-radius: 8px; height: 220px; overflow: auto; flex: none; }
.lbp-row { display: flex; gap: 8px; align-items: flex-start; padding: 6px 9px; border-bottom: 1px solid var(--lb-line); cursor: pointer; }
.lbp-row:last-child { border-bottom: 0; }
.lbp-row:hover { background: var(--lb-hover); }
.lbp-row.on { background: var(--lb-soft); }
.lbp-row input[type=checkbox] { margin-top: 3px; padding: 0; }
.lbp-row .t { font-weight: 600; }
.lbp-row .s { color: var(--lb-muted); font-size: 12px; }
.lbp-empty { padding: 18px; text-align: center; color: var(--lb-muted); }
.lbp-sel { display: flex; flex-direction: column; gap: 8px; max-height: 190px; overflow: auto; flex: none; }
.lbp-selitem { border: 1px solid var(--lb-line); border-radius: 8px; padding: 7px 9px; display: grid; grid-template-columns: 1fr auto; gap: 6px; background: color-mix(in srgb, var(--lb-soft) 40%, var(--lb-bg)); }
.lbp-selitem .t { font-weight: 600; grid-column: 1; }
.lbp-selitem .rm { grid-column: 2; grid-row: 1; border: 0; background: none; color: var(--lb-muted); }
.lbp-selitem .f { grid-column: 1 / -1; display: grid; grid-template-columns: 90px 110px 1fr 1fr; gap: 6px; align-items: center; }
.lbp-selitem .chk { grid-column: 1 / -1; font-size: 12px; display: flex; gap: 6px; align-items: center; color: var(--lb-muted); }
.lbp-top { display: flex; gap: 8px; }
.lbp-top input { flex: 1; }
`;
let cssDone = false;
export function ensureCss() {
  if (cssDone) return;
  cssDone = true;
  const st = document.createElement('style');
  st.id = 'lbp-style';
  st.textContent = CSS;
  document.head.appendChild(st);
}

// janela modal simples: modal({ title, body (Element|string), buttons:[{label, primary, run(api)->false mantém}], hint, width })
export function modal({ title, body, buttons = [], hint = '', width, onClose } = {}) {
  ensureCss();
  const ov = document.createElement('div');
  ov.className = 'lbp-modal-ov';
  ov.innerHTML = `<div class="lbp-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"${width ? ` style="width:min(${width}px, calc(100vw - 40px))"` : ''}><header><span>${esc(title)}</span><button class="lbp-x" title="Fechar (Esc)" type="button">×</button></header><div class="lbp-body"></div><footer></footer></div>`;
  const box = ov.firstElementChild;
  const bodyEl = box.querySelector('.lbp-body');
  if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
  const foot = box.querySelector('footer');
  if (hint) foot.insertAdjacentHTML('beforeend', `<span class="lbp-hint">${esc(hint)}</span>`);
  const prev = document.activeElement;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    ov.remove();
    document.removeEventListener('keydown', key, true);
    try { prev && prev.isConnected && prev.focus && prev.focus(); } catch { /* sem foco */ }
    // se quem tinha o foco sumiu, o foco vai para o editor/área principal (nunca fica no vazio)
    if (!document.activeElement || document.activeElement === document.body) { try { document.querySelector('[data-focus-home], .ProseMirror, .cm-content, [contenteditable=true]')?.focus(); } catch { /* sem foco */ } }
    onClose && onClose();
  };
  const api = { close, el: box, body: bodyEl, foot };
  for (const b of buttons) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `lbp-btn${b.primary ? ' pri' : ''}`;
    el.textContent = b.label;
    el.addEventListener('click', () => { if (b.run && b.run(api) === false) return; close(); });
    foot.appendChild(el);
    if (b.primary) api.primary = el;
  }
  function key(e) {
    if (!document.body.contains(ov)) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) { // o foco gira dentro do modal
      const f = [...box.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')].filter((x) => x.getClientRects().length);
      if (!f.length) { e.preventDefault(); return; }
      const i = f.indexOf(document.activeElement);
      if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && api.primary) { e.preventDefault(); e.stopPropagation(); api.primary.click(); }
  }
  document.addEventListener('keydown', key, true);
  box.querySelector('.lbp-x').addEventListener('click', close);
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  document.body.appendChild(ov);
  return api;
}

export const modalOpen = () => !!document.querySelector('.lbp-modal-ov');

const LABELS = [['page', 'Página'], ['chapter', 'Capítulo'], ['section', 'Seção'], ['paragraph', 'Parágrafo'], ['figure', 'Figura'], ['table', 'Tabela'], ['volume', 'Volume'], ['verse', 'Versículo'], ['line', 'Linha']];

// Seletor de referências para citar. opts: { title, initial: [entry], projectId, latex (sem "suprimir autor"), confirm }
// Devolve Promise<entry[] | null>; entry = { id, citeKey, item (snapshot CSL), locator, label, prefix, suffix, suppress }
export function pickReferences(opts = {}) {
  ensureCss();
  return new Promise((resolve) => {
    const sel = new Map(); // id -> entry
    for (const e of opts.initial || []) sel.set(String(e.id), { ...e });
    const body = document.createElement('div');
    body.style.display = 'contents';
    body.innerHTML = '<div class="lbp-top"><input type="search" class="q" placeholder="Buscar na Biblioteca (título, autor, ano, etiqueta...)" autocomplete="off"><select class="proj" title="Filtrar por projeto"></select></div><div class="lbp-pick-res" role="listbox" aria-multiselectable="true"></div><div class="lbp-sel"></div>';
    const q = body.querySelector('.q'); const proj = body.querySelector('.proj'); const res = body.querySelector('.lbp-pick-res'); const selEl = body.querySelector('.lbp-sel');
    let timer = 0; let seq = 0; let shown = [];
    const count = document.createElement('span');
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const renderSel = () => {
      selEl.innerHTML = '';
      for (const [id, en] of sel) {
        const d = document.createElement('div');
        d.className = 'lbp-selitem';
        d.dataset.id = id;
        const it = en.item || {};
        d.innerHTML = `<div class="t">${esc(shortAuthors(it, 2))} ${esc(yearOf(it))} <span style="font-weight:400;color:var(--lb-muted)">${esc(it.title || '')}</span></div><button class="rm" type="button" title="Remover">×</button><div class="f"><select class="lab">${LABELS.map(([v, n]) => `<option value="${v}"${(en.label || 'page') === v ? ' selected' : ''}>${n}</option>`).join('')}</select><input class="loc" placeholder="ex.: 45-47" value="${esc(en.locator || '')}"><input class="pre" placeholder="Prefixo (ex.: ver)" value="${esc(en.prefix || '')}"><input class="suf" placeholder="Sufixo" value="${esc(en.suffix || '')}"></div>${opts.latex ? '' : `<label class="chk"><input type="checkbox" class="sup"${en.suppress ? ' checked' : ''}> Suprimir o autor (já citado no texto)</label>`}`;
        d.querySelector('.rm').addEventListener('click', () => { sel.delete(id); renderSel(); renderRes(); });
        const upd = () => { en.label = d.querySelector('.lab').value; en.locator = d.querySelector('.loc').value.trim(); en.prefix = d.querySelector('.pre').value; en.suffix = d.querySelector('.suf').value; const s = d.querySelector('.sup'); if (s) en.suppress = s.checked; };
        d.addEventListener('input', upd); d.addEventListener('change', upd);
        selEl.appendChild(d);
      }
      if (api && api.primary) api.primary.disabled = !sel.size;
      count.textContent = sel.size ? `${sel.size} selecionada${sel.size > 1 ? 's' : ''}` : 'Nenhuma referência selecionada';
    };
    const renderRes = () => {
      res.innerHTML = '';
      if (!shown.length) { res.innerHTML = '<div class="lbp-empty">Nenhuma referência encontrada.</div>'; return; }
      for (const it of shown) {
        const on = sel.has(String(it.id));
        const r = document.createElement('div');
        r.className = `lbp-row${on ? ' on' : ''}`;
        r.dataset.id = it.id;
        r.setAttribute('role', 'option'); r.setAttribute('aria-selected', String(on));
        r.innerHTML = `<input type="checkbox"${on ? ' checked' : ''} tabindex="-1"><div><div class="t">${esc(it.title || '(sem título)')}</div><div class="s">${esc([shortAuthors(it, 3), yearOf(it), it['container-title']].filter(Boolean).join(' · '))}${it.citeKey ? ` · <code>${esc(it.citeKey)}</code>` : ''}</div></div>`;
        r.addEventListener('click', () => { if (sel.has(String(it.id))) sel.delete(String(it.id)); else sel.set(String(it.id), entryFor(it)); renderSel(); renderRes(); });
        r.addEventListener('dblclick', () => { if (!sel.has(String(it.id))) sel.set(String(it.id), entryFor(it)); renderSel(); api.primary && api.primary.click(); });
        res.appendChild(r);
      }
    };
    const search = async () => {
      const my = ++seq;
      const text = q.value.trim();
      const args = { text: text || undefined, limit: 80, light: true, sort: text ? 'relevance' : { by: 'modifiedAt', dir: 'desc' } };
      if (proj.value) args.project = proj.value;
      try {
        const r = await L().list(args);
        if (my !== seq) return;
        shown = r.items || [];
      } catch (e) { shown = []; res.innerHTML = `<div class="lbp-empty">${esc(e.message)}</div>`; return; }
      renderRes();
    };
    q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 100); });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); const first = res.querySelector('.lbp-row'); if (first && !sel.size) first.click(); else if (sel.size && api.primary) api.primary.click(); } });
    proj.addEventListener('change', search);
    const api = modal({
      title: opts.title || 'Inserir citação',
      body,
      width: 720,
      buttons: [
        { label: 'Cancelar', run: () => { finish(null); } },
        { label: opts.confirm || 'Inserir', primary: true, run: () => {
          if (!sel.size) return false;
          finish([...sel.values()].map((e) => ({ ...e, suppress: !!e.suppress })));
        } },
      ],
      onClose: () => finish(null),
    });
    count.className = 'lbp-hint';
    api.foot.prepend(count);
    renderSel();
    (async () => {
      try {
        const ps = await L().projects();
        proj.innerHTML = '<option value="">Toda a Biblioteca</option>' + ps.map((p) => `<option value="${esc(p.id)}">Projeto: ${esc(p.name)}</option>`).join('');
        if (opts.projectId && ps.some((p) => p.id === opts.projectId)) proj.value = opts.projectId;
      } catch { /* sem projetos */ }
      search();
    })();
    setTimeout(() => q.focus(), 30);
  });
}
export { toSnapshot };
