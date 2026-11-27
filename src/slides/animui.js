// Animações do modo Apresentações: aplicar efeitos a qualquer seleção (inclusive a parágrafos/tópicos de uma
// caixa de texto), Painel de Animação, Opções de Efeito (sequência) e visualização.
// Modelo: e.anims = [{ id, type, trigger, dur, delay, order, para: null | [parágrafos], seq, grp }] (ver model.js).
import { ANIMATIONS, ANIM_KIND, animName, TRIGGERS, SHAPES, newAnim, sortedAnims, normalizeOrder, dedupeAnimIds, uid, plainText } from './model.js';
import { renderSlide, isEmptyHtml } from './render.js';
import { animBadges } from './stage.js';
import { htmlToParas, paraCount, paraText } from './text.js';
import { animSteps, playStep, applyDone } from './fx.js';
import { esc } from '../menu.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const isTextual = (el) => !!el && (el.type === 'text' || el.type === 'shape') && !isEmptyHtml(el.html);
const NAMES = { title: 'Título', body: 'Conteúdo', subtitle: 'Subtítulo' };
export const elName = (e) => NAMES[e.placeholder] || { text: 'Caixa de Texto', image: 'Imagem', table: 'Tabela', line: 'Linha', shape: SHAPES[e.shape]?.name || 'Forma' }[e.type] || e.type;
const KIND_LABEL = { entrance: 'Entrada', emphasis: 'Ênfase', exit: 'Saída' };
const KIND_GLYPH = { entrance: '★', emphasis: '★', exit: '★' };
const TRIG_ICON = {
  click: '<svg viewBox="0 0 14 14" width="13" height="13"><rect x="3" y="1" width="8" height="12" rx="4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 1v5M3 6h8" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
  with: '<svg viewBox="0 0 14 14" width="13" height="13"><path d="M2 4h10M2 10h10" stroke="currentColor" stroke-width="2.2" fill="none"/></svg>',
  after: '<svg viewBox="0 0 14 14" width="13" height="13"><circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M7 3.5V7l2.6 1.6" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>',
};

// remove parágrafos que não existem mais e ids repetidos; refaz a ordem (chamado a cada alteração do slide)
export function normalizeAnims(s) {
  if (!s?.elements.some((e) => e.anims?.length)) return;
  for (const e of s.elements) {
    if (!e.anims) continue;
    const textual = isTextual(e);
    const n = textual ? paraCount(e.html) : 0;
    e.anims = e.anims.filter((a) => {
      if (!a.para) return true;
      if (!textual) return false;
      a.para = [...new Set(a.para)].filter((i) => i >= 0 && i < n).sort((x, y) => x - y);
      return a.para.length > 0;
    });
    if (!e.anims.length) delete e.anims;
  }
  dedupeAnimIds(s);
  normalizeOrder(s);
}

// ---------- criar efeitos (também usado pelo Claude) ----------
// mode: object | all | para | level; paras: índices (0...) ou null para o texto todo
export function makeAnims(el, type, base, mode, paras) {
  const mk = (o) => newAnim(type, { ...base, ...o });
  if (!isTextual(el) || (!paras && mode === 'object')) return [mk({ para: null, seq: 'object' })];
  const n = paraCount(el.html);
  const all = paras?.length ? paras.filter((i) => i < n) : [...Array(n).keys()];
  if (mode === 'object' || mode === 'all') return [mk({ para: all, seq: paras && mode === 'object' ? 'all' : mode })];
  const ps = htmlToParas(el.html);
  const groups = [];
  if (mode === 'level') {
    let top = 0;
    for (const i of all) { const lv = ps[i]?.level || 0; if (!groups.length || lv <= top) { groups.push([i]); top = lv; } else groups.at(-1).push(i); }
  } else for (const i of all) groups.push([i]);
  let keep = groups.filter((g) => g.some((i) => ps[i]?.runs.length));
  if (!keep.length) keep = groups;
  const grp = uid('g');
  return keep.map((g, k) => mk({ para: g, seq: mode, grp, ...(k ? { trigger: 'click', delay: 0 } : {}) }));
}
export function insertAnims(s, el, news, at) {
  const list = sortedAnims(s).map((x) => x.a);
  list.splice(at == null ? list.length : Math.min(at, list.length), 0, ...news);
  list.forEach((a, i) => { a.order = i; });
  el.anims = [...(el.anims || []), ...news];
}
export const dropAnims = (el, rm) => { const set = new Set(rm); el.anims = (el.anims || []).filter((a) => !set.has(a)); if (!el.anims.length) delete el.anims; };

// C: { $, deck(), slide(), sel, selEls(), stage, act(fn), flash(msg), syncUI() }
export function initAnimUI(C) {
  const { $ } = C;
  let selAid = null; // efeito selecionado no painel
  const refOf = (aid) => sortedAnims(C.slide()).find((x) => x.a.id === aid) || null;
  const byOrder = (el) => [...(el.anims || [])].sort((x, y) => x.order - y.order);
  const groupOf = (el, a) => (a.grp ? el.anims.filter((x) => x.grp === a.grp) : [a]);
  // o grupo de efeitos que a galeria/sequência altera: o do efeito selecionado ou o único grupo do elemento
  function focusGroup(el) {
    const sa = selAid && el.anims?.find((x) => x.id === selAid);
    if (sa) return groupOf(el, sa).sort((x, y) => x.order - y.order);
    const seen = new Set(); const groups = [];
    for (const a of byOrder(el)) { const k = a.grp || a.id; if (!seen.has(k)) { seen.add(k); groups.push(groupOf(el, a).sort((x, y) => x.order - y.order)); } }
    return groups.length === 1 ? groups[0] : null;
  }
  const readBase = () => ({
    trigger: $('animTrigger').value || 'click',
    dur: Math.max(50, Math.round((parseFloat($('animDur').value) || 0.5) * 1000)),
    delay: Math.max(0, Math.round((parseFloat($('animDelay').value) || 0) * 1000)),
  });

  // ---------- criar efeitos ----------
  // alvos: o texto em edição (só os parágrafos tocados pelo cursor) ou a seleção de objetos
  function targets() {
    const ed = C.stage.editing;
    if (ed && ed.el.type !== 'table' && isTextual(ed.el)) {
      const ps = C.stage.caretParas();
      if (ps?.length) return { els: [ed.el], paras: ps };
    }
    return { els: C.selEls(), paras: null };
  }
  // type: id do efeito ou 'none'; add: "Adicionar Animação" (não substitui o que já existe)
  function applyEffect(type, { add = false } = {}) {
    const tg = targets();
    if (!tg.els.length) { C.flash('Selecione um objeto (ou clique num tópico do texto) para aplicar a animação.'); return []; }
    const base = readBase();
    const mode = $('animSeq').value || 'object';
    const s = C.slide();
    const ids = [];
    const grouped = new Set();
    C.act(() => {
      for (const el of tg.els) {
        let at = null;
        const list = sortedAnims(s).map((x) => x.a);
        if (!add && el.anims?.length) {
          if (tg.paras) {
            for (const a of [...el.anims]) {
              if (!a.para) continue;
              const keep = a.para.filter((p) => !tg.paras.includes(p));
              if (keep.length === a.para.length) continue;
              if (at == null) at = list.indexOf(a);
              if (keep.length) a.para = keep; else dropAnims(el, [a]);
            }
          } else {
            const g = type === 'none' ? byOrder(el) : focusGroup(el);
            if (g?.length) { at = Math.min(...g.map((a) => list.indexOf(a))); dropAnims(el, g); }
          }
        }
        if (type === 'none') continue;
        const o = { ...base };
        if (el.group && !tg.paras) { if (grouped.has(el.group)) { o.trigger = 'with'; o.delay = 0; } else grouped.add(el.group); } // grupo = um objeto só
        const news = makeAnims(el, type, o, mode, tg.paras);
        insertAnims(s, el, news, at);
        ids.push(...news.map((x) => x.id));
      }
      normalizeOrder(s);
    });
    selAid = null;
    if (ids.length) {
      preview({ only: new Set(ids) });
      if (mode === 'object' && !tg.paras && tg.els.some((e) => isTextual(e) && paraCount(e.html) > 1)) C.flash('Dica: em Opções de Efeito > Sequência escolha "Por parágrafo" para animar cada tópico separadamente.', 7000);
    }
    return ids;
  }
  // Opções de Efeito > Sequência: refaz o grupo de efeitos do texto no modo escolhido
  function setSeq(mode) {
    const s = C.slide();
    const todo = C.selEls().filter(isTextual).map((el) => ({ el, g: focusGroup(el) })).filter((x) => x.g?.length);
    if (!todo.length) return;
    C.act(() => {
      for (const { el, g } of todo) {
        const list = sortedAnims(s).map((x) => x.a);
        const at = Math.min(...g.map((a) => list.indexOf(a)));
        const head = g[0];
        let paras = null;
        if (g.every((a) => a.para)) { paras = [...new Set(g.flatMap((a) => a.para))].sort((x, y) => x - y); if (paras.length >= paraCount(el.html)) paras = null; }
        dropAnims(el, g);
        insertAnims(s, el, makeAnims(el, head.type, { trigger: head.trigger, dur: head.dur, delay: head.delay }, mode, paras), at);
      }
      normalizeOrder(s);
    });
    selAid = null;
  }
  // alterar propriedades (Iniciar/Duração/Atraso) pela faixa: o efeito selecionado ou o grupo do objeto
  function ribbonSet(key, val) {
    const list = [];
    const sel = selAid && refOf(selAid);
    if (sel) list.push(sel.a);
    else for (const el of C.selEls()) { const g = focusGroup(el) || (el.anims ? [byOrder(el)[0]] : []); if (key === 'trigger') { if (g[0]) list.push(g[0]); } else list.push(...g); }
    if (!list.length) return;
    C.act(() => list.forEach((a) => { a[key] = val; }));
  }
  function setOne(aid, patch) {
    const r = refOf(aid);
    if (!r) return;
    C.act(() => Object.assign(r.a, patch));
  }

  // ---------- ordem ----------
  function moveTo(aid, toIndex) {
    const s = C.slide();
    C.act(() => {
      const list = sortedAnims(s).map((x) => x.a);
      const i = list.findIndex((a) => a.id === aid);
      if (i < 0) return;
      const [a] = list.splice(i, 1);
      list.splice(Math.max(0, Math.min(list.length, toIndex)), 0, a);
      list.forEach((x, k) => { x.order = k; });
    });
  }
  function moveTarget(aid, targetAid, after) {
    if (aid === targetAid) return;
    const list = sortedAnims(C.slide()).map((x) => x.a).filter((a) => a.id !== aid);
    const t = list.findIndex((a) => a.id === targetAid);
    if (t >= 0) moveTo(aid, t + (after ? 1 : 0));
  }
  function currentRef() {
    if (selAid) return refOf(selAid);
    const el = C.selEls().find((e) => e.anims?.length);
    const a = el && (focusGroup(el)?.[0] || byOrder(el)[0]);
    return a ? refOf(a.id) : null;
  }
  function moveBy(d) {
    const r = currentRef();
    if (!r) return;
    const i = sortedAnims(C.slide()).findIndex((x) => x.a.id === r.a.id);
    if (i + d < 0 || i + d >= sortedAnims(C.slide()).length) return;
    moveTo(r.a.id, i + d);
  }
  function remove() {
    if (selAid && refOf(selAid)) { const r = refOf(selAid); C.act(() => { dropAnims(r.el, [r.a]); normalizeOrder(C.slide()); }); selAid = null; return; }
    applyEffect('none');
  }

  // ---------- visualização ----------
  // only: Set de ids de efeito (só esses tocam); from: id do efeito a partir do qual reproduzir
  async function preview({ from = null, only = null } = {}) {
    let s = C.slide();
    if (!s) return;
    if (C.stage.editing) C.stage.stopEdit();
    if (!only && !from) { C.sel.clear(); C.stage.drawOverlay(); }
    if (only) s = { ...s, elements: s.elements.map((e) => ({ ...e, anims: (e.anims || []).filter((a) => only.has(a.id)) })) };
    const sl = renderSlide(s, C.deck(), { show: true });
    const canvas = $('canvas');
    canvas.innerHTML = '';
    canvas.appendChild(sl);
    const steps = animSteps(s);
    let k0 = 0;
    if (from) {
      k0 = Math.max(0, steps.findIndex((st) => st.items.some((it) => it.aid === from)));
      for (let k = 0; k < k0; k++) steps[k].items.forEach((it) => applyDone(sl, it));
    }
    for (let k = k0; k < steps.length; k++) {
      const end = playStep(sl, steps[k]);
      await sleep(end + 350);
      if (!sl.isConnected) return;
    }
    setTimeout(() => { if (sl.isConnected) C.stage.render(); }, 500);
  }

  // ---------- Painel de Animação ----------
  const typeOptions = Object.entries(ANIMATIONS).map(([k, l]) => `<optgroup label="${KIND_LABEL[k]}">${l.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</optgroup>`).join('');
  $('apType').innerHTML = typeOptions;
  function subOf(e, a) {
    if (!isTextual(e)) return '';
    if (a.para) {
      const first = a.para[0] + 1;
      const rng = a.para.length > 1 ? `${first}–${a.para.at(-1) + 1}` : `${first}`;
      return `¶${rng} “${paraText(e.html, a.para[0], 30)}”`;
    }
    const t = plainText(e.html).split('\n')[0];
    return t ? `“${t.length > 30 ? `${t.slice(0, 29)}…` : t}”` : '';
  }
  function renderList() {
    if ($('animPaneEl').hidden) return;
    const s = C.slide();
    const rows = animBadges(s);
    const selEl = new Set(C.sel);
    $('animList').innerHTML = rows.length ? rows.map(({ el, a, n }, i) => {
      const kind = ANIM_KIND[a.type] || 'entrance';
      const num = i === 0 || a.trigger === 'click' ? n : '';
      return `<div class="ap-item${a.id === selAid ? ' on' : selEl.has(el.id) ? ' near' : ''}" draggable="true" data-aid="${a.id}" data-id="${el.id}">
        <span class="num">${num}</span><span class="k ${kind}" title="${KIND_LABEL[kind]}">${KIND_GLYPH[kind]}</span>
        <span class="nm"><b>${esc(elName(el))}</b><i>${esc(subOf(el, a))}</i></span>
        <span class="tg" title="${TRIGGERS[a.trigger] || TRIGGERS.click}">${TRIG_ICON[a.trigger] || TRIG_ICON.click}</span>
        <span class="ty">${esc(animName(a.type))} · ${(a.dur / 1000).toFixed(1).replace('.', ',')} s</span>
        <span class="ab"><button data-ap="up" title="Mover antes">▲</button><button data-ap="down" title="Mover depois">▼</button><button data-ap="del" title="Remover efeito">✕</button></span></div>`;
    }).join('') : '<p class="ap-empty">Nenhuma animação neste slide.<br>Selecione um objeto — ou clique num tópico dentro do texto — e escolha um efeito na guia Animações. Em <b>Opções de Efeito &#9656; Sequência</b> escolha <b>Por parágrafo</b> para animar cada tópico.</p>';
    const r = selAid && refOf(selAid);
    $('animDetail').hidden = !r;
    if (r) {
      const set = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
      set('apType', r.a.type); set('apTrigger', r.a.trigger || 'click'); set('apDur', String((r.a.dur || 500) / 1000)); set('apDelay', String((r.a.delay || 0) / 1000));
    }
  }
  const listEl = $('animList');
  listEl.addEventListener('click', (e) => {
    const it = e.target.closest('.ap-item');
    if (!it) return;
    const aid = it.dataset.aid;
    const b = e.target.closest('button[data-ap]');
    if (b) {
      selAid = aid;
      if (b.dataset.ap === 'del') remove(); else moveBy(b.dataset.ap === 'up' ? -1 : 1);
      return;
    }
    selectAnim(aid);
  });
  let dragAid = null;
  listEl.addEventListener('dragstart', (e) => { const it = e.target.closest('.ap-item'); if (!it) return; dragAid = it.dataset.aid; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragAid); it.classList.add('dragging'); });
  listEl.addEventListener('dragend', () => { dragAid = null; listEl.querySelectorAll('.dragging, .drop-before, .drop-after').forEach((x) => x.classList.remove('dragging', 'drop-before', 'drop-after')); });
  listEl.addEventListener('dragover', (e) => {
    const it = e.target.closest('.ap-item');
    if (!it || !dragAid) return;
    e.preventDefault();
    const r = it.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    listEl.querySelectorAll('.drop-before, .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
    it.classList.add(after ? 'drop-after' : 'drop-before');
  });
  listEl.addEventListener('drop', (e) => {
    const it = e.target.closest('.ap-item');
    if (!it || !dragAid) return;
    e.preventDefault();
    const r = it.getBoundingClientRect();
    const aid = dragAid;
    dragAid = null;
    moveTarget(aid, it.dataset.aid, e.clientY > r.top + r.height / 2);
  });
  function selectAnim(aid) {
    const r = refOf(aid);
    if (!r) return;
    if (C.stage.editing) C.stage.stopEdit();
    C.sel.clear(); C.sel.add(r.el.id);
    selAid = aid;
    C.stage.drawOverlay();
    C.syncUI();
  }
  // detalhes do efeito selecionado
  $('apType').addEventListener('change', () => selAid && setOne(selAid, { type: $('apType').value }));
  $('apTrigger').addEventListener('change', () => selAid && setOne(selAid, { trigger: $('apTrigger').value }));
  $('apDur').addEventListener('change', () => selAid && setOne(selAid, { dur: Math.max(50, Math.round((parseFloat($('apDur').value) || 0.5) * 1000)) }));
  $('apDelay').addEventListener('change', () => selAid && setOne(selAid, { delay: Math.max(0, Math.round((parseFloat($('apDelay').value) || 0) * 1000)) }));

  // ---------- faixa de opções ----------
  function syncRibbon() {
    if (selAid && !refOf(selAid)) selAid = null;
    if (selAid && !C.sel.has(refOf(selAid).el.id)) selAid = null;
    const els = C.selEls();
    const ref = currentRef();
    const fa = ref?.a;
    document.querySelectorAll('#animGallery [data-anim]').forEach((x) => x.classList.toggle('on', els.length > 0 && x.dataset.anim === (fa?.type || 'none')));
    const set = (id, v) => { if (document.activeElement !== $(id)) $(id).value = v; };
    set('animTrigger', fa?.trigger || 'click'); set('animDur', String((fa?.dur || 500) / 1000)); set('animDelay', String((fa?.delay || 0) / 1000));
    const text = els.some(isTextual);
    $('animSeq').disabled = !text;
    if (document.activeElement !== $('animSeq')) $('animSeq').value = fa && fa.seq && isTextual(ref.el) ? fa.seq : $('animSeq').value || 'object';
    $('animSeqHint').textContent = C.stage.editing && text ? 'Cursor no texto: só os tópicos tocados pelo cursor.' : text ? 'Texto: escolha Por parágrafo para animar cada tópico.' : '';
    renderList();
  }
  $('animTrigger').addEventListener('change', () => ribbonSet('trigger', $('animTrigger').value));
  $('animDur').addEventListener('change', () => ribbonSet('dur', Math.max(50, Math.round((parseFloat($('animDur').value) || 0.5) * 1000))));
  $('animDelay').addEventListener('change', () => ribbonSet('delay', Math.max(0, Math.round((parseFloat($('animDelay').value) || 0) * 1000))));
  $('animSeq').addEventListener('change', () => setSeq($('animSeq').value));
  const togglePane = (open) => { $('animPaneEl').hidden = open === undefined ? !$('animPaneEl').hidden : !open; renderList(); C.stage.drawOverlay(); };

  return {
    applyEffect, setSeq, preview, previewFrom: () => preview({ from: currentRef()?.a.id || null }), moveBy, moveTo, moveTarget, remove, selectAnim, togglePane, syncRibbon, renderList,
    get selAid() { return selAid; },
    animMenu: () => [{ head: 'Entrada' }, ...ANIMATIONS.entrance, '-', { head: 'Ênfase' }, ...ANIMATIONS.emphasis, '-', { head: 'Saída' }, ...ANIMATIONS.exit]
      .map((x) => (typeof x === 'string' || x.head ? x : { label: x.name, run: () => applyEffect(x.id, { add: true }) })),
  };
}
