// Efeitos com a Web Animations API: animações dos elementos e transições entre slides.
// Usado pela visualização no editor e pela apresentação de slides.
import { ANIM_KIND, sortedAnims } from './model.js';
import { paraNodes } from './text.js';

const KF = {
  appear: [{ opacity: 0 }, { opacity: 1, offset: 0.01 }, { opacity: 1 }],
  fade: [{ opacity: 0 }, { opacity: 1 }],
  flyIn: [{ transform: 'translateY(var(--fly, 120%))', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }],
  flyLeft: [{ transform: 'translateX(-120%)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }],
  wipe: [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }],
  zoom: [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
  bounce: [{ transform: 'translateY(-60%)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1, offset: 0.5 }, { transform: 'translateY(-14%)', offset: 0.7 }, { transform: 'translateY(0)', offset: 0.85 }, { transform: 'translateY(-4%)', offset: 0.93 }, { transform: 'translateY(0)', opacity: 1 }],
  spin: [{ transform: 'rotate(-360deg) scale(.3)', opacity: 0 }, { transform: 'rotate(0) scale(1)', opacity: 1 }],
  pulse: [{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }],
  grow: [{ transform: 'scale(1)' }, { transform: 'scale(1.5)' }],
  teeter: [{ transform: 'rotate(0)' }, { transform: 'rotate(6deg)' }, { transform: 'rotate(-6deg)' }, { transform: 'rotate(4deg)' }, { transform: 'rotate(-4deg)' }, { transform: 'rotate(0)' }],
  colorPulse: [{ filter: 'none' }, { filter: 'brightness(1.6) saturate(1.6)' }, { filter: 'none' }],
  disappear: [{ opacity: 1 }, { opacity: 1, offset: 0.99 }, { opacity: 0 }],
  fadeOut: [{ opacity: 1 }, { opacity: 0 }],
  flyOut: [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.8 }, { transform: 'translateY(var(--fly, 120%))', opacity: 0 }],
  zoomOut: [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0)', opacity: 0 }],
};

// anima o nó (o .el do elemento ou um parágrafo dentro dele). A rotação do próprio elemento é mantida.
export function playAnim(node, anim, { delay = 0 } = {}) {
  const kind = ANIM_KIND[anim.type] || 'entrance';
  const isEl = node.classList.contains('el');
  const base = isEl ? node.style.transform || '' : '';
  if (!isEl) node.style.transformOrigin = '0 50%';
  const frames = (KF[anim.type] || KF.fade).map((f) => {
    const o = { ...f };
    if (o.transform) o.transform = `${base} ${o.transform.replace('var(--fly, 120%)', flyDistance(node))}`.trim();
    else if (base && kind !== 'emphasis') o.transform = base;
    return o;
  });
  const dur = Math.max(50, anim.dur || 500);
  node.classList.remove('anim-wait');
  const a = node.animate(frames, { duration: dur, delay: Math.max(0, delay), easing: kind === 'emphasis' ? 'ease-in-out' : 'ease-out', fill: 'both' });
  if (kind === 'emphasis' && anim.type !== 'grow') a.onfinish = () => a.cancel();
  if (kind === 'exit') a.onfinish = () => { node.style.visibility = 'hidden'; a.cancel(); };
  return a;
}
// voar "de baixo": distância até sair pela borda inferior do slide
function flyDistance(node) {
  const slide = node.closest('.sl');
  if (!slide) return '120%';
  const h = parseFloat(slide.style.height) || 540;
  if (node.classList.contains('el')) return `${Math.round(h - (parseFloat(node.style.top) || 0) + 10)}px`;
  // parágrafo: posição dentro do slide (o slide pode estar com zoom)
  const sr = slide.getBoundingClientRect(); const nr = node.getBoundingClientRect();
  const k = slide.offsetWidth ? sr.width / slide.offsetWidth : 1;
  return `${Math.round(h - (nr.top - sr.top) / k + 10)}px`;
}

// Agrupa as animações do slide em passos de clique: [{ auto, items: [{ id, aid, anim, para, at }] }] (at = início em ms dentro do passo)
export function animSteps(slide) {
  const list = sortedAnims(slide);
  const steps = [];
  let prevEnd = 0; let prevStart = 0;
  list.forEach(({ el, a }, i) => {
    const trig = a.trigger || 'click';
    const delay = a.delay || 0;
    const dur = a.dur || 500;
    // a primeira "com o anterior"/"após o anterior" do slide começa sozinha, ao entrar no slide
    if (trig === 'click' || !steps.length) { steps.push({ auto: trig !== 'click' && i === 0, items: [] }); prevEnd = 0; prevStart = 0; }
    let at;
    if (trig === 'after') at = prevEnd + delay;
    else if (trig === 'with') at = prevStart + delay;
    else at = delay;
    steps.at(-1).items.push({ id: el.id, aid: a.id, anim: a, para: a.para || null, at });
    prevStart = at - delay;
    prevEnd = Math.max(prevEnd, at + dur);
  });
  return steps;
}
// nós do slide desenhado que um efeito atinge: o elemento ou os parágrafos escolhidos
export function itemNodes(root, it) {
  const el = root.querySelector(`.el[data-id="${CSS.escape(it.id)}"]`);
  if (!el) return [];
  if (!it.para) return [el];
  const ns = paraNodes(el.querySelector('.txi'));
  return it.para.map((i) => ns[i]).filter(Boolean);
}
export function playStep(root, step) {
  let end = 0;
  for (const it of step.items) {
    const ns = itemNodes(root, it);
    if (!ns.length) continue;
    for (const n of ns) playAnim(n, it.anim, { delay: it.at });
    end = Math.max(end, it.at + (it.anim.dur || 500));
  }
  return end;
}
// estado final de um efeito já feito, sem animar (voltar/pular na apresentação)
export function applyDone(root, it) {
  const kind = ANIM_KIND[it.anim.type];
  for (const n of itemNodes(root, it)) {
    if (kind === 'entrance') { n.classList.remove('anim-wait'); n.style.visibility = ''; }
    if (kind === 'exit') n.style.visibility = 'hidden';
    if (it.anim.type === 'grow') { if (!n.classList.contains('el')) n.style.transformOrigin = '0 50%'; n.style.transform = `${n.style.transform} scale(1.5)`; }
  }
}
// termina na hora tudo o que está animando (clique rápido durante uma animação)
export function finishAll(root) { for (const a of root.getAnimations({ subtree: true })) { try { a.finish(); } catch { /* infinita */ } } }

// transição: o slide novo (next) entra sobre o antigo (prev); os dois estão no mesmo lugar
export function playTransition(prev, next, t) {
  const type = t?.type || 'none';
  const dur = Math.max(50, t?.dur || 700);
  if (type === 'none' || !prev) return null;
  const o = { duration: dur, easing: 'ease-in-out', fill: 'both' };
  const done = (a) => { a.onfinish = () => { prev.remove(); }; return a; };
  switch (type) {
    case 'push': prev.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }], o); return done(next.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }], o));
    case 'wipe': return done(next.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], o));
    case 'cover': return done(next.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], o));
    case 'split': return done(next.animate([{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }], o));
    case 'zoom': return done(next.animate([{ transform: 'scale(.3)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], o));
    case 'morph': prev.animate([{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(6px)' }], o); return done(next.animate([{ opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'blur(0)' }], o));
    default: return done(next.animate([{ opacity: 0 }, { opacity: 1 }], o));
  }
}
