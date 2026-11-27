// Modelo da apresentação. Unidades em pontos (como o PowerPoint): 16:9 = 960 x 540 pt, 4:3 = 720 x 540 pt.
// deck = { size: { w, h }, theme, slides: [slide], media: { id: dataURL } }
// slide = { id, layout, bg: { color?, image? }, transition: { type, dur }, notes, elements: [el] }
// el = { id, type: text|shape|image|table|line, x, y, w, h, rot, shape, fill, line: { color, width, dash },
//        html, fontSize, color, font, bold, align, valign, placeholder, image, table: { rows: [[html]] }, anims: [animação] }

export const SIZES = { wide: { w: 960, h: 540, label: 'Widescreen (16:9)' }, standard: { w: 720, h: 540, label: 'Padrão (4:3)' } };
let seq = Date.now() % 100000;
export const uid = (p = 'e') => `${p}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// temas: cores e fontes (como os temas do PowerPoint)
export const THEMES = [
  { id: 'office', name: 'Office', bg: '#ffffff', text: '#000000', title: '#000000', accents: ['#156082', '#e97132', '#196b24', '#0f9ed5', '#a02b93', '#4ea72e'], fontTitle: 'Aptos Display', fontBody: 'Aptos' },
  { id: 'laranja', name: 'Laranja', bg: '#ffffff', text: '#262626', title: '#c43e1c', accents: ['#d35230', '#ed7d31', '#ffc000', '#a5a5a5', '#5b9bd5', '#70ad47'], fontTitle: 'Aptos Display', fontBody: 'Aptos', band: '#c43e1c' },
  { id: 'escuro', name: 'Escuro', bg: '#1f1f1f', text: '#f2f2f2', title: '#ffffff', accents: ['#ff8a3d', '#4cc2ff', '#9be564', '#ffd166', '#ef476f', '#c77dff'], fontTitle: 'Segoe UI Semibold', fontBody: 'Segoe UI' },
  { id: 'ion', name: 'Íon', bg: '#0f5a5a', text: '#ffffff', title: '#ffffff', accents: ['#b6f2e4', '#f2c14e', '#f78154', '#4d9078', '#ffffff', '#5fad56'], fontTitle: 'Century Gothic', fontBody: 'Century Gothic' },
  { id: 'faceta', name: 'Faceta', bg: '#ffffff', text: '#2b3a2b', title: '#3a7d44', accents: ['#90c226', '#54a021', '#e6b91e', '#e76618', '#c42f1a', '#918655'], fontTitle: 'Trebuchet MS', fontBody: 'Trebuchet MS', band: '#90c226' },
  { id: 'ardosia', name: 'Ardósia', bg: '#2e3a46', text: '#e8edf2', title: '#ffffff', accents: ['#5fa8d3', '#f6ae2d', '#f26419', '#86bbd8', '#9ad1d4', '#e9f1f7'], fontTitle: 'Calibri Light', fontBody: 'Calibri' },
  { id: 'retro', name: 'Retrospectiva', bg: '#fbf5e9', text: '#3d3024', title: '#8c3b1e', accents: ['#c0504d', '#d6a548', '#7d9a5b', '#4f81bd', '#8064a2', '#4bacc6'], fontTitle: 'Georgia', fontBody: 'Georgia', band: '#d6a548' },
  { id: 'integral', name: 'Integral', bg: '#ffffff', text: '#1d2b36', title: '#1d2b36', accents: ['#1cade4', '#2683c6', '#27ced7', '#42ba97', '#3e8853', '#62a39f'], fontTitle: 'Tw Cen MT', fontBody: 'Tw Cen MT', band: '#1cade4' },
];
export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
// tema efetivo do deck: o tema escolhido + as cores/fontes vindas do .pptx importado (deck.themeOverride)
export function themeOf(deck) {
  const base = themeById(deck?.theme);
  const o = deck?.themeOverride;
  if (!o) return base;
  const t = { ...base };
  for (const [k, v] of Object.entries(o)) if (v != null && v !== '') t[k] = Array.isArray(v) ? [...v] : v;
  if (!o.title && o.text) t.title = o.text;
  if (!Array.isArray(t.accents) || t.accents.length < 6) t.accents = [...(t.accents || []), ...base.accents].slice(0, 6);
  return t;
}

// layouts (Página Inicial > Layout)
export const LAYOUTS = [
  { id: 'title', name: 'Slide de Título' },
  { id: 'content', name: 'Título e Conteúdo' },
  { id: 'section', name: 'Cabeçalho da Seção' },
  { id: 'two', name: 'Duas Partes de Conteúdo' },
  { id: 'titleOnly', name: 'Somente Título' },
  { id: 'blank', name: 'Em Branco' },
];
export const PROMPT = { title: 'Clique para adicionar um título', subtitle: 'Clique para adicionar um subtítulo', body: 'Clique para adicionar texto' };

export function textEl(props) {
  return { id: uid(), type: 'text', x: 60, y: 60, w: 400, h: 60, rot: 0, html: '', fontSize: 18, align: 'left', valign: 'top', ...props };
}
// elementos de um layout novo (posições como no PowerPoint)
export function layoutElements(layout, deck) {
  const { w, h } = deck.size;
  const t = themeOf(deck);
  const m = w * 0.0875; // margem lateral
  const title = (props) => textEl({ placeholder: 'title', fontSize: 40, font: t.fontTitle, color: t.title, valign: 'bottom', ...props });
  const body = (props) => textEl({ placeholder: 'body', fontSize: 24, font: t.fontBody, color: t.text, html: '<ul><li></li></ul>', ...props });
  switch (layout) {
    case 'title': return [
      title({ x: w * 0.125, y: h * 0.16, w: w * 0.75, h: h * 0.35, fontSize: 54, align: 'center' }),
      textEl({ placeholder: 'subtitle', x: w * 0.125, y: h * 0.53, w: w * 0.75, h: h * 0.24, fontSize: 24, align: 'center', font: t.fontBody, color: t.text }),
    ];
    case 'section': return [
      title({ x: m, y: h * 0.25, w: w - 2 * m, h: h * 0.42, fontSize: 54 }),
      textEl({ placeholder: 'subtitle', x: m, y: h * 0.67, w: w - 2 * m, h: h * 0.22, fontSize: 24, font: t.fontBody, color: t.text }),
    ];
    case 'two': return [
      title({ x: m * 0.75, y: h * 0.05, w: w - 1.5 * m, h: h * 0.18 }),
      body({ x: m * 0.75, y: h * 0.27, w: (w - 1.5 * m) / 2 - 10, h: h * 0.64 }),
      body({ x: w / 2 + 10, y: h * 0.27, w: (w - 1.5 * m) / 2 - 10, h: h * 0.64 }),
    ];
    case 'titleOnly': return [title({ x: m * 0.75, y: h * 0.05, w: w - 1.5 * m, h: h * 0.18 })];
    case 'blank': return [];
    default: return [
      title({ x: m * 0.75, y: h * 0.05, w: w - 1.5 * m, h: h * 0.18 }),
      body({ x: m * 0.75, y: h * 0.27, w: w - 1.5 * m, h: h * 0.64 }),
    ];
  }
}
export function newSlide(deck, layout = 'content') {
  return { id: uid('s'), layout, bg: null, transition: null, notes: '', elements: layoutElements(layout, deck) };
}
export function newDeck(theme = 'office', size = 'wide') {
  const deck = { size: { ...SIZES[size] }, theme, slides: [], media: {} };
  delete deck.size.label;
  deck.slides.push(newSlide(deck, 'title'));
  return deck;
}
// troca o tema: placeholders e textos que usavam as cores/fontes do tema antigo passam para o novo
export function applyTheme(deck, id) {
  const old = themeOf(deck);
  const t = themeById(id);
  deck.theme = id;
  deck.themeOverride = null;
  for (const s of deck.slides) for (const e of s.elements) {
    if (e.type !== 'text' && e.type !== 'shape') continue;
    if (!e.color || e.color === old.text || e.color === old.title) e.color = e.placeholder === 'title' ? t.title : t.text;
    if (!e.font || e.font === old.fontTitle || e.font === old.fontBody) e.font = e.placeholder === 'title' ? t.fontTitle : t.fontBody;
    const ai = old.accents.indexOf(e.fill);
    if (ai >= 0) e.fill = t.accents[ai];
  }
}

// formas (Inserir > Formas): caminho SVG numa caixa 0..1
export const SHAPES = {
  rect: { name: 'Retângulo' }, roundRect: { name: 'Retângulo de Cantos Arredondados' }, ellipse: { name: 'Elipse' },
  triangle: { name: 'Triângulo' }, rtTriangle: { name: 'Triângulo Retângulo' }, diamond: { name: 'Losango' },
  pentagon: { name: 'Pentágono' }, hexagon: { name: 'Hexágono' }, octagon: { name: 'Octógono' }, parallelogram: { name: 'Paralelogramo' }, trapezoid: { name: 'Trapézio' },
  rightArrow: { name: 'Seta para a Direita' }, leftArrow: { name: 'Seta para a Esquerda' }, upArrow: { name: 'Seta para Cima' }, downArrow: { name: 'Seta para Baixo' },
  chevron: { name: 'Divisa' }, homePlate: { name: 'Pentágono (seta)' },
  star5: { name: 'Estrela de 5 Pontas' }, star4: { name: 'Estrela de 4 Pontas' }, heart: { name: 'Coração' }, plus: { name: 'Adição' },
  wedgeRectCallout: { name: 'Texto Explicativo Retangular' }, cloud: { name: 'Nuvem' }, flowChartDecision: { name: 'Fluxograma: Decisão' },
};
const poly = (pts) => `M${pts.map((p) => p.join(' ')).join('L')}Z`;
export function shapePath(kind, w, h) {
  const P = (x, y) => [x * w, y * h];
  switch (kind) {
    case 'ellipse': return `M0 ${h / 2}A${w / 2} ${h / 2} 0 1 0 ${w} ${h / 2}A${w / 2} ${h / 2} 0 1 0 0 ${h / 2}Z`;
    case 'roundRect': { const r = Math.min(w, h) * 0.166; return `M${r} 0H${w - r}Q${w} 0 ${w} ${r}V${h - r}Q${w} ${h} ${w - r} ${h}H${r}Q0 ${h} 0 ${h - r}V${r}Q0 0 ${r} 0Z`; }
    case 'triangle': return poly([P(0.5, 0), P(1, 1), P(0, 1)]);
    case 'rtTriangle': return poly([P(0, 0), P(1, 1), P(0, 1)]);
    case 'diamond': case 'flowChartDecision': return poly([P(0.5, 0), P(1, 0.5), P(0.5, 1), P(0, 0.5)]);
    case 'pentagon': return poly([P(0.5, 0), P(1, 0.38), P(0.81, 1), P(0.19, 1), P(0, 0.38)]);
    case 'hexagon': return poly([P(0.25, 0), P(0.75, 0), P(1, 0.5), P(0.75, 1), P(0.25, 1), P(0, 0.5)]);
    case 'octagon': return poly([P(0.29, 0), P(0.71, 0), P(1, 0.29), P(1, 0.71), P(0.71, 1), P(0.29, 1), P(0, 0.71), P(0, 0.29)]);
    case 'parallelogram': return poly([P(0.25, 0), P(1, 0), P(0.75, 1), P(0, 1)]);
    case 'trapezoid': return poly([P(0.25, 0), P(0.75, 0), P(1, 1), P(0, 1)]);
    case 'rightArrow': return poly([P(0, 0.25), P(0.6, 0.25), P(0.6, 0), P(1, 0.5), P(0.6, 1), P(0.6, 0.75), P(0, 0.75)]);
    case 'leftArrow': return poly([P(1, 0.25), P(0.4, 0.25), P(0.4, 0), P(0, 0.5), P(0.4, 1), P(0.4, 0.75), P(1, 0.75)]);
    case 'upArrow': return poly([P(0.25, 1), P(0.25, 0.4), P(0, 0.4), P(0.5, 0), P(1, 0.4), P(0.75, 0.4), P(0.75, 1)]);
    case 'downArrow': return poly([P(0.25, 0), P(0.25, 0.6), P(0, 0.6), P(0.5, 1), P(1, 0.6), P(0.75, 0.6), P(0.75, 0)]);
    case 'chevron': return poly([P(0, 0), P(0.7, 0), P(1, 0.5), P(0.7, 1), P(0, 1), P(0.3, 0.5)]);
    case 'homePlate': return poly([P(0, 0), P(0.75, 0), P(1, 0.5), P(0.75, 1), P(0, 1)]);
    case 'star5': { const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const r = i % 2 ? 0.19 : 0.5; pts.push(P(0.5 + r * Math.cos(a), 0.52 + r * Math.sin(a))); } return poly(pts); }
    case 'star4': return poly([P(0.5, 0), P(0.62, 0.38), P(1, 0.5), P(0.62, 0.62), P(0.5, 1), P(0.38, 0.62), P(0, 0.5), P(0.38, 0.38)]);
    case 'plus': return poly([P(0.33, 0), P(0.67, 0), P(0.67, 0.33), P(1, 0.33), P(1, 0.67), P(0.67, 0.67), P(0.67, 1), P(0.33, 1), P(0.33, 0.67), P(0, 0.67), P(0, 0.33), P(0.33, 0.33)]);
    case 'heart': return `M${w / 2} ${h * 0.25}C${w * 0.5} ${-h * 0.05} ${-w * 0.05} ${h * 0.05} ${w * 0.03} ${h * 0.38}C${w * 0.1} ${h * 0.62} ${w * 0.4} ${h * 0.8} ${w / 2} ${h}C${w * 0.6} ${h * 0.8} ${w * 0.9} ${h * 0.62} ${w * 0.97} ${h * 0.38}C${w * 1.05} ${h * 0.05} ${w * 0.5} ${-h * 0.05} ${w / 2} ${h * 0.25}Z`;
    case 'wedgeRectCallout': return poly([P(0, 0), P(1, 0), P(1, 0.75), P(0.42, 0.75), P(0.2, 1), P(0.25, 0.75), P(0, 0.75)]);
    case 'cloud': return `M${w * 0.25} ${h * 0.85}C${w * 0.02} ${h * 0.85} ${w * 0.02} ${h * 0.5} ${w * 0.2} ${h * 0.48}C${w * 0.15} ${h * 0.2} ${w * 0.45} ${h * 0.1} ${w * 0.52} ${h * 0.3}C${w * 0.62} ${h * 0.05} ${w * 0.92} ${h * 0.15} ${w * 0.85} ${h * 0.45}C${w * 1.02} ${h * 0.5} ${w * 1.0} ${h * 0.85} ${w * 0.78} ${h * 0.85}Z`;
    default: return `M0 0H${w}V${h}H0Z`;
  }
}

// transições e animações disponíveis (nomes como no PowerPoint)
export const TRANSITIONS = [
  { id: 'none', name: 'Nenhuma' }, { id: 'fade', name: 'Esmaecer' }, { id: 'push', name: 'Empurrar' }, { id: 'wipe', name: 'Revelar' },
  { id: 'cover', name: 'Cobrir' }, { id: 'split', name: 'Dividir' }, { id: 'zoom', name: 'Zoom' }, { id: 'morph', name: 'Transformar (suave)' },
];
export const ANIMATIONS = {
  entrance: [{ id: 'appear', name: 'Aparecer' }, { id: 'fade', name: 'Esmaecer' }, { id: 'flyIn', name: 'Surgir (de baixo)' }, { id: 'flyLeft', name: 'Surgir (da esquerda)' }, { id: 'wipe', name: 'Revelar' }, { id: 'zoom', name: 'Zoom' }, { id: 'bounce', name: 'Saltar' }, { id: 'spin', name: 'Girar' }],
  emphasis: [{ id: 'pulse', name: 'Pulsar' }, { id: 'grow', name: 'Aumentar/Reduzir' }, { id: 'teeter', name: 'Balançar' }, { id: 'colorPulse', name: 'Pulso de Cor' }],
  exit: [{ id: 'disappear', name: 'Desaparecer' }, { id: 'fadeOut', name: 'Esmaecer (saída)' }, { id: 'flyOut', name: 'Sair (para baixo)' }, { id: 'zoomOut', name: 'Zoom (saída)' }],
};
export const ANIM_KIND = Object.fromEntries(Object.entries(ANIMATIONS).flatMap(([k, list]) => list.map((a) => [a.id, k])));
export const animName = (id) => Object.values(ANIMATIONS).flat().find((a) => a.id === id)?.name || id;
export const TRIGGERS = { click: 'Ao Clicar', with: 'Com o Anterior', after: 'Após o Anterior' };
// Opções de Efeito > Sequência (só para texto): como o PowerPoint
export const SEQUENCES = { object: 'Como um objeto', all: 'Todos de uma vez', para: 'Por parágrafo', level: 'Por nível de tópico' };

// Animações de um elemento: e.anims = [{ id, type, trigger, dur, delay, order, para: null | [índices de parágrafo], seq, grp }]
// - order: posição na sequência do slide (todos os efeitos de todos os elementos, na ordem em que tocam)
// - para: null = o objeto inteiro; [2,3] = só esses parágrafos (tópicos) da caixa de texto
// - seq: modo escolhido em Opções de Efeito; grp: efeitos criados juntos (um "construir por parágrafo" é um grupo)
export const newAnim = (type, o = {}) => ({ id: uid('a'), type, trigger: 'click', dur: 500, delay: 0, order: 0, para: null, seq: 'object', ...o });
// formato antigo (e.anim, um só efeito por elemento) -> e.anims
export function migrateAnims(slide) {
  for (const e of slide.elements || []) {
    if (e.anim) { e.anims = [...(e.anims || []), { id: uid('a'), para: null, seq: 'object', ...e.anim }]; delete e.anim; }
    if (e.anims && !e.anims.length) delete e.anims;
    for (const a of e.anims || []) { a.id ||= uid('a'); if (a.para && !a.para.length) a.para = null; }
  }
  dedupeAnimIds(slide);
  normalizeOrder(slide);
}
// ids de efeito únicos no slide (elementos duplicados/colados trazem cópias dos mesmos ids)
export function dedupeAnimIds(slide) {
  const seen = new Set();
  for (const e of slide.elements || []) for (const a of e.anims || []) { if (!a.id || seen.has(a.id)) a.id = uid('a'); seen.add(a.id); }
}
// todos os efeitos do slide na ordem de reprodução: [{ el, a }]
export function sortedAnims(slide) {
  const out = [];
  (slide.elements || []).forEach((el, ei) => (el.anims || []).forEach((a, k) => out.push({ el, a, key: [a.order ?? 0, ei, k] })));
  out.sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1] || x.key[2] - y.key[2]);
  return out.map(({ el, a }) => ({ el, a }));
}
export function normalizeOrder(slide) { sortedAnims(slide).forEach(({ a }, i) => { a.order = i; }); }
export const hasAnims = (slide) => (slide.elements || []).some((e) => e.anims?.length);
// quem começa escondido na apresentação: elementos e parágrafos cujo primeiro efeito é de entrada
export function initialHidden(slide) {
  const els = new Set(); const paras = new Map(); const seenEl = new Set(); const seenPara = new Set();
  for (const { el, a } of sortedAnims(slide)) {
    const entr = ANIM_KIND[a.type] === 'entrance';
    if (!a.para) { if (!seenEl.has(el.id)) { seenEl.add(el.id); if (entr) els.add(el.id); } continue; }
    for (const p of a.para) { const k = `${el.id}:${p}`; if (seenPara.has(k)) continue; seenPara.add(k); if (entr) { if (!paras.has(el.id)) paras.set(el.id, new Set()); paras.get(el.id).add(p); } }
  }
  return { els, paras };
}

// texto simples de um html (miniaturas, busca, Claude)
export const plainText = (html) => String(html || '').replace(/<\/(p|li|div|h\d)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n{2,}/g, '\n').trim();
export const clone = (o) => JSON.parse(JSON.stringify(o));
