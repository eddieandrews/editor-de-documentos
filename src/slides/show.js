import '../theme.js';
// Janela da apresentação de slides: tela cheia, transições e animações, passador de slides,
// tela preta/branca e modo do apresentador (slide atual, próximo, anotações e cronômetro).
import { renderSlide } from './render.js';
import { animSteps, playStep, playTransition, finishAll, applyDone } from './fx.js';

const $ = (id) => document.getElementById(id);
let deck = null;
let role = 'audience';
let loop = false;
let order = []; // índices dos slides visíveis
const st = { i: 0, step: 0, cover: null, ended: false };
let frames = []; // [{ el, slot, kind: 'main'|'next' }]
let started = Date.now();

const stepsOf = (i) => animSteps(deck.slides[i]);
const clickSteps = (i) => { const s = stepsOf(i); return s.filter((x, k) => !(k === 0 && x.auto)); };

// ---------- desenho ----------
function makeFrame(parent, rect) {
  const el = document.createElement('div');
  el.className = 'frame';
  const slot = document.createElement('div');
  slot.className = 'slot';
  el.appendChild(slot);
  parent.appendChild(el);
  const f = { el, slot };
  place(f, rect);
  return f;
}
function place(f, rect) {
  const { w, h } = deck.size;
  const s = Math.min(rect.w / w, rect.h / h);
  Object.assign(f.el.style, { left: `${rect.x + (rect.w - w * s) / 2}px`, top: `${rect.y + (rect.h - h * s) / 2}px`, width: `${w * s}px`, height: `${h * s}px` });
  Object.assign(f.slot.style, { width: `${w}px`, height: `${h}px`, transform: `scale(${s})` });
}
// slide i com os passos 0..step já feitos (sem animar)
function slideAt(i, step) {
  const s = deck.slides[i];
  const node = renderSlide(s, deck, { show: true });
  const steps = stepsOf(i);
  const auto = steps[0]?.auto ? 1 : 0;
  const upto = Math.min(steps.length, step + auto);
  for (let k = 0; k < upto; k++) for (const it of steps[k].items) applyDone(node, it);
  node.querySelectorAll('a[href]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); window.api.openExternal(a.href); }));
  return node;
}
function show(f, i, step) { f.slot.innerHTML = ''; f.slot.appendChild(slideAt(i, step)); }

// ---------- navegação ----------
const pos = () => order.indexOf(st.i);
function apply(next, { animate = true } = {}) {
  const prev = { ...st };
  Object.assign(st, next);
  const main = frames[0];
  $('cover').style.display = st.cover ? 'block' : 'none';
  $('cover').classList.toggle('white', st.cover === 'white');
  $('end').style.display = st.ended ? 'grid' : 'none';
  if (st.ended) { render(); return; }
  finishAll(main.slot);
  if (animate && prev.i === st.i && st.step === prev.step + 1) {
    // próximo clique dentro do mesmo slide
    const steps = stepsOf(st.i);
    const k = st.step - 1 + (steps[0]?.auto ? 1 : 0);
    const sl = main.slot.querySelector('.sl');
    if (steps[k] && sl) playStep(sl, steps[k]);
  } else if (animate && st.i !== prev.i && st.step === 0 && order.indexOf(st.i) === order.indexOf(prev.i) + 1) {
    // slide seguinte: transição e as animações automáticas do começo
    const old = main.slot.querySelector('.sl');
    const node = slideAt(st.i, -1);
    main.slot.appendChild(node);
    const t = deck.slides[st.i].transition;
    const a = t ? playTransition(old, node, t) : null;
    if (!a) old?.remove();
    const steps = stepsOf(st.i);
    if (steps[0]?.auto) setTimeout(() => { if (node.isConnected) playStep(node, steps[0]); }, a ? t.dur || 700 : 0);
  } else if (st.i !== prev.i || st.step !== prev.step || !main.slot.firstChild) {
    show(main, st.i, st.step);
    if (st.step === 0 && st.i !== prev.i) { const steps = stepsOf(st.i); const n = main.slot.querySelector('.sl'); if (steps[0]?.auto && n) { show(main, st.i, -1); playStep(main.slot.querySelector('.sl'), steps[0]); } }
  }
  render();
}
function next() {
  if (st.ended) { exit(); return; }
  if (st.cover) { go({ cover: null }); return; }
  if (st.step < clickSteps(st.i).length) { go({ step: st.step + 1 }); return; }
  const p = pos();
  if (p < order.length - 1) go({ i: order[p + 1], step: 0 });
  else if (loop) go({ i: order[0], step: 0 }, false);
  else go({ ended: true });
}
function prev() {
  if (st.cover) { go({ cover: null }); return; }
  if (st.ended) { go({ ended: false }, false); return; }
  if (st.step > 0) { go({ step: st.step - 1 }, false); return; }
  const p = pos();
  if (p > 0) { const i = order[p - 1]; go({ i, step: clickSteps(i).length }, false); }
}
function goSlide(n) { const i = Math.max(0, Math.min(deck.slides.length - 1, n)); go({ i, step: 0, ended: false, cover: null }, false); }
// muda o estado aqui e avisa a outra janela (plateia <-> apresentador)
function go(patch, animate = true) {
  apply(patch, { animate });
  window.api.presentSync({ ...st, animate });
}
const exit = () => window.api.presentClose();

// ---------- modo do apresentador ----------
let notesSize = 20;
function buildPresenter() {
  document.body.className = 'presenter';
  $('hud').style.display = 'none';
  $('view').innerHTML = `<div class="pv"><div class="top"><span>Tempo:</span><span class="timer" id="pvTimer">0:00:00</span><button data-k="pause" id="pvPause" title="Pausar o cronômetro">⏸</button><button data-k="reset" title="Zerar o cronômetro">↺</button><span class="clock" id="pvClock"></span></div>
    <div class="cur" id="pvCur"></div>
    <div class="side"><div class="lbl">Próximo</div><div class="next" id="pvNext"></div><div class="lbl">Anotações <button class="zoomA" data-k="nplus" title="Aumentar o texto">A+</button><button data-k="nminus" title="Diminuir o texto">A−</button></div><div class="notes" id="pvNotes"></div></div>
    <div class="bottom"><button data-k="prev" title="Anterior">◀</button><span class="count" id="pvCount"></span><button data-k="next" title="Próximo">▶</button><span class="grow"></span><button data-k="black" title="Tela preta (B)">■ Tela preta</button><button data-k="screen" title="Trocar as telas (T)">⇄ Trocar telas</button><button data-k="exit" title="Encerrar (Esc)">Encerrar apresentação</button></div></div>`;
  frames = [];
  requestAnimationFrame(() => { layout(); show(frames[0], st.i, st.step); render(); });
}
function layout() {
  if (role === 'presenter') {
    const a = $('pvCur').getBoundingClientRect(); const b = $('pvNext').getBoundingClientRect();
    if (!frames.length) { frames = [makeFrame($('pvCur'), { x: 0, y: 0, w: a.width, h: a.height }), makeFrame($('pvNext'), { x: 0, y: 0, w: b.width, h: b.height })]; }
    else { place(frames[0], { x: 0, y: 0, w: a.width, h: a.height }); place(frames[1], { x: 0, y: 0, w: b.width, h: b.height }); }
    return;
  }
  if (!frames.length) frames = [makeFrame($('view'), { x: 0, y: 0, w: innerWidth, h: innerHeight })];
  else place(frames[0], { x: 0, y: 0, w: innerWidth, h: innerHeight });
}
let paused = 0; let pauseAt = 0;
function render() {
  if (role !== 'presenter') return;
  const cs = clickSteps(st.i).length;
  const nf = frames[1];
  if (st.ended) { nf.slot.innerHTML = '<div style="color:#999;padding:40px;font-size:40px">Fim</div>'; }
  else if (st.step < cs) show(nf, st.i, st.step + 1);
  else { const p = pos(); if (p >= 0 && p < order.length - 1) show(nf, order[p + 1], 0); else nf.slot.innerHTML = `<div style="width:${deck.size.w}px;height:${deck.size.h}px;display:grid;place-items:center;color:#999;font-size:48px;background:#111">Fim da apresentação</div>`; }
  $('pvNotes').textContent = deck.slides[st.i].notes || 'Sem anotações neste slide.';
  $('pvNotes').style.fontSize = `${notesSize}px`;
  $('pvCount').textContent = `Slide ${st.i + 1} de ${deck.slides.length}${cs ? ` · animação ${st.step} de ${cs}` : ''}`;
}
setInterval(() => {
  if (role !== 'presenter' || !$('pvTimer')) return;
  const t = Math.floor(((pauseAt || Date.now()) - started - paused) / 1000);
  $('pvTimer').textContent = `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  $('pvClock').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}, 500);

// ---------- teclado, mouse e passador ----------
let typed = '';
window.addEventListener('keydown', (e) => {
  if ($('help').style.display === 'block') { $('help').style.display = 'none'; e.preventDefault(); return; }
  const k = e.key;
  if (/^[0-9]$/.test(k)) { typed += k; $('goto').textContent = `Slide ${typed}`; $('goto').style.display = 'block'; return; }
  if (k === 'Enter' && typed) { goSlide(parseInt(typed, 10) - 1); typed = ''; $('goto').style.display = 'none'; return; }
  if (typed && k !== 'Enter') { typed = ''; $('goto').style.display = 'none'; }
  switch (k) {
    case 'ArrowRight': case 'ArrowDown': case ' ': case 'PageDown': case 'Enter': case 'n': case 'N': e.preventDefault(); next(); break;
    case 'ArrowLeft': case 'ArrowUp': case 'Backspace': case 'PageUp': case 'p': case 'P': e.preventDefault(); prev(); break;
    case 'Home': goSlide(order[0] ?? 0); break;
    case 'End': goSlide(order.at(-1) ?? deck.slides.length - 1); break;
    case 'b': case 'B': case '.': go({ cover: st.cover === 'black' ? null : 'black' }, false); break;
    case 'w': case 'W': case ',': go({ cover: st.cover === 'white' ? null : 'white' }, false); break;
    case 't': case 'T': window.api.presentMove(); break;
    case '?': case 'F1': e.preventDefault(); $('help').style.display = 'block'; break;
    case 'Escape': case 'Esc': exit(); break;
    default:
  }
});
window.addEventListener('wheel', (e) => { if (role === 'presenter' && e.target.closest?.('.notes')) return; if (e.deltaY > 0) next(); else if (e.deltaY < 0) prev(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('button[data-k]');
  if (b) { e.stopPropagation(); hudAction(b.dataset.k); return; }
  if ($('help').style.display === 'block') { $('help').style.display = 'none'; return; }
  if (role === 'presenter' && !e.target.closest('#pvCur')) return;
  next();
});
document.addEventListener('contextmenu', (e) => { e.preventDefault(); prev(); });
function hudAction(k) {
  ({
    next, prev, exit, help: () => { $('help').style.display = 'block'; },
    black: () => go({ cover: st.cover === 'black' ? null : 'black' }, false),
    screen: () => window.api.presentMove(),
    pause: () => { if (pauseAt) { paused += Date.now() - pauseAt; pauseAt = 0; $('pvPause').textContent = '⏸'; } else { pauseAt = Date.now(); $('pvPause').textContent = '▶'; } },
    reset: () => { started = Date.now(); paused = 0; pauseAt = pauseAt ? Date.now() : 0; },
    nplus: () => { notesSize = Math.min(48, notesSize + 2); render(); },
    nminus: () => { notesSize = Math.max(12, notesSize - 2); render(); },
  })[k]?.();
}
let mouseT = 0;
window.addEventListener('mousemove', () => { document.body.classList.add('mouse'); clearTimeout(mouseT); mouseT = setTimeout(() => document.body.classList.remove('mouse'), 2200); });
window.addEventListener('resize', () => { if (!deck) return; layout(); if (role === 'presenter') { show(frames[0], st.i, st.step); render(); } });
window.api.onPresentSync?.((s) => { if (deck) apply(s, { animate: s.animate !== false }); });

// ---------- início ----------
(async () => {
  const d = await window.api.presentData();
  if (!d || d.error || !d.deck) { $('msg').textContent = d?.error || 'Nada para apresentar.'; return; }
  deck = d.deck;
  role = d.role || 'audience';
  loop = !!d.loop;
  document.title = `${d.title || 'Apresentação'} - Apresentação de Slides`;
  order = deck.slides.map((s, i) => (s.hidden ? -1 : i)).filter((i) => i >= 0);
  if (!order.length) order = deck.slides.map((_, i) => i);
  $('msg').remove();
  const start = Math.max(0, Math.min(deck.slides.length - 1, d.start || 0));
  if (d.windowed) document.body.classList.add('mouse');
  if (role === 'presenter') { st.i = start; buildPresenter(); return; }
  layout();
  apply({ i: start, step: 0 }, { animate: false });
  // primeiro slide: as animações automáticas do começo
  const steps = stepsOf(start);
  if (steps[0]?.auto) { show(frames[0], start, -1); playStep(frames[0].slot.querySelector('.sl'), steps[0]); }
})();
window.__show = { st, get deck() { return deck; }, get role() { return role; }, next, prev, clickSteps: (i) => clickSteps(i ?? st.i).length };
