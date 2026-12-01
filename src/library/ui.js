// Primitivas de interface específicas da Biblioteca: pergunta de texto, seletores de coleção/projeto/etiqueta e menus.
import { dialog, openMenu, esc } from '../menu.js';
import { hydrateIcons } from '../icons.js';
import { S, api, safe, toast } from './state.js';
import { PROJECT_COLORS, PROJECT_EMOJIS } from './util.js';

// Pergunta um texto (nome de coleção, etiqueta...) -> string | null
export function promptText({ title, label, value = '', placeholder = '', okLabel = 'OK', hint = '' }) {
  return new Promise((resolve) => {
    let done = false;
    dialog({
      title, width: 420,
      body: `<label class="lb-field"><span>${esc(label)}</span><input type="text" id="ptIn" value="${esc(value)}" placeholder="${esc(placeholder)}" spellcheck="false"></label>${hint ? `<p class="lb-hint">${esc(hint)}</p>` : ''}`,
      buttons: [
        { label: okLabel, primary: true, run: (d) => { const v = d.$('#ptIn').value.trim(); if (!v) return false; done = true; resolve(v); } },
        { label: 'Cancelar', cancel: true, run: () => { if (!done) resolve(null); } },
      ],
    });
  });
}

// Menu com campo de filtro para listas longas (coleções, projetos): items = [{ label, run, icon, checked, sub }]
export function pickMenu(anchor, items, { placeholder = 'Filtrar…', pos, head } = {}) {
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return openMenu(anchor, (m, close) => {
    m.innerHTML = `${head ? `<div class="mhead">${esc(head)}</div>` : ''}<input class="lb-pick-in" placeholder="${esc(placeholder)}" spellcheck="false"><div class="lb-pick-list"></div>`;
    const list = m.querySelector('.lb-pick-list');
    const inp = m.querySelector('input');
    const paint = () => {
      const q = norm(inp.value);
      const rows = items.filter((it) => !q || norm(it.label).includes(q));
      list.innerHTML = rows.map((it) => `<button class="mi" data-i="${items.indexOf(it)}"><span class="ck">${it.checked ? '✓' : ''}</span>${it.icon ? `<i data-icon="${it.icon}"${it.color ? ` style="color:${it.color}"` : ''}></i>` : ''}<span class="two"><span class="lbl" style="${it.indent ? `padding-left:${it.indent * 14}px` : ''}">${esc(it.label)}</span>${it.sub ? `<span class="sub">${esc(it.sub)}</span>` : ''}</span></button>`).join('') || '<div class="lb-pick-empty">Nada encontrado.</div>';
      hydrateIcons(list);
    };
    paint();
    inp.addEventListener('input', paint);
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; close(); items[+b.dataset.i].run?.(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') list.querySelector('[data-i]')?.click(); });
    setTimeout(() => inp.focus(), 0);
  }, { ...(pos || {}), className: 'lb-pick' });
}

// Coleções em ordem de árvore, com recuo
export function flatCollections() {
  const out = [];
  const walk = (nodes, depth) => { for (const n of nodes) { out.push({ ...n, depth }); walk(n.children || [], depth + 1); } };
  walk(S.tree, 0);
  return out;
}

export function pickCollection(anchor, { title = 'Coleção', onPick, includeNew = true, exclude = [], pos } = {}) {
  const items = flatCollections().filter((c) => !exclude.includes(c.id)).map((c) => ({ label: c.name, icon: 'lbFolder', color: c.color || undefined, indent: c.depth, sub: undefined, run: () => onPick(c.id) }));
  if (includeNew) items.unshift({ label: 'Nova coleção…', icon: 'lbFolderPlus', run: async () => { const name = await promptText({ title: 'Nova coleção', label: 'Nome da coleção', okLabel: 'Criar' }); if (!name) return; const c = await safe(() => api.createCollection({ name })); if (c) onPick(c.id); } });
  return pickMenu(anchor, items, { placeholder: 'Procurar coleção…', head: title, pos });
}
export function pickProject(anchor, { onPick, pos, includeNew = true } = {}) {
  const items = S.projects.map((p) => ({ label: `${p.emoji ? p.emoji + ' ' : ''}${p.name}`, icon: p.emoji ? undefined : 'lbProject', color: p.color, run: () => onPick(p.id) }));
  if (includeNew) items.unshift({ label: 'Novo projeto…', icon: 'plus', run: async () => { const name = await promptText({ title: 'Novo projeto', label: 'Nome do projeto', okLabel: 'Criar' }); if (!name) return; const p = await safe(() => api.createProject({ name })); if (p) onPick(p.id); } });
  return pickMenu(anchor, items, { placeholder: 'Procurar projeto…', head: 'Projeto', pos });
}

// Etiquetas: diálogo com chips e sugestões; devolve { add[], remove[] }
export function editTags(ids, { onDone } = {}) {
  const sets = ids.map((id) => new Set((S.all.find((i) => i.id === id) || {}).tags || []));
  const common = [...(sets[0] || [])].filter((t) => sets.every((s) => s.has(t)));
  const add = new Set(); const remove = new Set();
  const known = S.tags.map((t) => t.tag);
  dialog({
    title: ids.length > 1 ? `Etiquetas de ${ids.length} referências` : 'Etiquetas', width: 460,
    body: `<div class="tagedit"><div class="chips" id="teChips"></div><input type="text" id="teIn" placeholder="Digite e pressione Enter para adicionar…" spellcheck="false" list="teList"><datalist id="teList">${known.map((t) => `<option value="${esc(t)}">`).join('')}</datalist><div class="lb-hint">Separe várias etiquetas com vírgula. ${ids.length > 1 ? 'Etiquetas em comum aparecem aqui; remover tira de todas as selecionadas.' : ''}</div></div>`,
    buttons: [
      { label: 'Salvar', primary: true, run: async () => { const d = document.getElementById('teIn'); if (d && d.value.trim()) d.value.split(',').map((x) => x.trim()).filter(Boolean).forEach((t) => add.add(t)); if (add.size) await safe(() => api.addTags({ ids, tags: [...add] })); if (remove.size) await safe(() => api.removeTags({ ids, tags: [...remove] })); onDone?.(); } },
      { label: 'Cancelar', cancel: true },
    ],
    onOpen: (d) => {
      const chips = d.$('#teChips'); const inp = d.$('#teIn');
      const paint = () => {
        const cur = [...common.filter((t) => !remove.has(t)), ...add];
        chips.innerHTML = cur.map((t) => `<span class="chip">${esc(t)}<button data-t="${esc(t)}" title="Remover" aria-label="Remover ${esc(t)}">×</button></span>`).join('') || '<span class="muted">Nenhuma etiqueta em comum.</span>';
      };
      paint();
      chips.addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; const t = b.dataset.t; if (add.has(t)) add.delete(t); else remove.add(t); paint(); });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); e.stopPropagation(); inp.value.split(',').map((x) => x.trim()).filter(Boolean).forEach((t) => { remove.delete(t); if (!common.includes(t)) add.add(t); }); inp.value = ''; paint(); } });
    },
  });
}

// Editor de projeto (criar/editar): nome, descrição, emoji, cor, prazo
export function projectDialog(project, onSaved) {
  const p = { name: '', description: '', color: PROJECT_COLORS[0], emoji: '', deadline: '', ...(project || {}) };
  dialog({
    title: project ? 'Editar projeto' : 'Novo projeto', width: 500,
    body: `<div class="pj-form">
      <label class="lb-field"><span>Nome</span><input type="text" id="pfName" value="${esc(p.name)}" placeholder="Ex.: Revisão de literatura — capítulo 2" spellcheck="false"></label>
      <label class="lb-field"><span>Descrição</span><textarea id="pfDesc" rows="3" placeholder="Pergunta de pesquisa, escopo, observações…">${esc(p.description)}</textarea></label>
      <div class="lb-field"><span>Emoji</span><div class="emoji-row" id="pfEmoji">${['', ...PROJECT_EMOJIS].map((e) => `<button type="button" data-e="${e}" class="${e === (p.emoji || '') ? 'on' : ''}">${e || '∅'}</button>`).join('')}</div></div>
      <div class="lb-field"><span>Cor</span><div class="color-row" id="pfColor">${PROJECT_COLORS.map((c) => `<button type="button" data-c="${c}" class="${c.toLowerCase() === String(p.color).toLowerCase() ? 'on' : ''}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
      <label class="lb-field"><span>Prazo (opcional)</span><input type="date" id="pfDue" value="${esc(p.deadline || '')}"></label>
    </div>`,
    buttons: [
      { label: project ? 'Salvar' : 'Criar projeto', primary: true, run: async (d) => {
        const name = d.$('#pfName').value.trim(); if (!name) { d.$('#pfName').focus(); return false; }
        const patch = { name, description: d.$('#pfDesc').value.trim(), emoji: d.$('#pfEmoji .on')?.dataset.e || '', color: d.$('#pfColor .on')?.dataset.c || PROJECT_COLORS[0], deadline: d.$('#pfDue').value || '' };
        const r = await safe(() => (project ? api.updateProject({ id: project.id, ...patch }) : api.createProject(patch)));
        if (r) onSaved?.(r);
      } },
      { label: 'Cancelar', cancel: true },
    ],
    onOpen: (d) => {
      for (const sel of ['#pfEmoji', '#pfColor']) d.$(sel).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; d.$(sel).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
    },
  });
}

export function copyToast(ok, what = 'Copiado') { toast(ok ? `${what} para a área de transferência.` : 'Não foi possível copiar.', { kind: ok ? '' : 'err' }); }
