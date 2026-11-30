// Grava o modelo do editor como .pptx (PptxGenJS) e completa o XML com transições, animações
// (no formato do PowerPoint) e slides ocultos. Uma cópia dos extras fica em editor/deck-meta.json.
const PptxGenJS = require('pptxgenjs');
const JSZip = require('jszip');

const IN = 72; // pontos por polegada
const hex = (c) => (c ? String(c).replace('#', '').toUpperCase().slice(0, 6) : undefined);
const plain = (h) => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n+$/, '');

function textRuns(el, theme) {
  const paras = el.paras && el.paras.length ? el.paras : [{ runs: [{ t: plain(el.html) }] }];
  const out = [];
  paras.forEach((p, pi) => {
    const runs = p.runs.length ? p.runs : [{ t: '' }];
    runs.forEach((r, ri) => {
      const o = {};
      if (r.b ?? el.bold) o.bold = true;
      if (r.i ?? el.italic) o.italic = true;
      if (r.u) o.underline = { style: 'sng' };
      if (r.s) o.strike = 'sngStrike';
      const color = r.color || el.color || (el.type === 'shape' ? '#ffffff' : theme.text);
      if (color) o.color = hex(color);
      o.fontSize = r.size || el.fontSize || 18;
      o.fontFace = r.font || el.font || theme.fontBody;
      if (r.link) o.hyperlink = { url: r.link };
      o.align = p.align || el.align || (el.type === 'shape' ? 'center' : 'left');
      if (p.bullet === 'char') o.bullet = true;
      if (p.bullet === 'num') o.bullet = { type: 'number' };
      if (p.level) o.indentLevel = p.level;
      if (ri === runs.length - 1 && pi < paras.length - 1) o.breakLine = true;
      out.push({ text: r.t, options: o });
    });
  });
  return out;
}

const DASH = { dash: 'dash', dot: 'sysDot' };
function lineOpts(line) {
  if (!line || !line.width || !line.color || line.color === 'none') return undefined;
  return { color: hex(line.color), width: line.width, dashType: DASH[line.dash] || 'solid' };
}
const dataOf = (src) => String(src || '').replace(/^data:/, '');

async function writePptx(deck) {
  const theme = deck.themeResolved;
  const p = new PptxGenJS();
  p.defineLayout({ name: 'EDITOR', width: deck.size.w / IN, height: deck.size.h / IN });
  p.layout = 'EDITOR';
  p.author = 'Editor de Documentos';
  p.theme = { headFontFace: theme.fontTitle, bodyFontFace: theme.fontBody };
  const box = (el) => ({ x: el.x / IN, y: el.y / IN, w: Math.max(0.01, el.w / IN), h: Math.max(0.01, el.h / IN), rotate: el.rot || 0, flipH: !!el.flipH, flipV: !!el.flipV, objectName: el.id });
  for (const s of deck.slides) {
    const slide = p.addSlide();
    const bg = s.bgResolved;
    const bgImg = bg?.image && (deck.media[bg.image] || (/^data:/.test(bg.image) ? bg.image : null));
    if (bgImg) slide.background = { data: dataOf(bgImg) };
    else slide.background = { color: hex(bg?.color || theme.bg) };
    for (const el of s.elements) {
      try {
        if (el.type === 'image') {
          const src = deck.media[el.image] || el.src;
          if (!src) continue;
          slide.addImage({ ...box(el), data: dataOf(src), ...(el.formula ? { altText: 'latex:' + JSON.stringify({ l: el.formula.latex, d: el.formula.display ? 1 : 0, c: el.formula.color, s: el.formula.size }) } : {}), ...(el.crop ? { sizing: { type: 'cover', w: el.w / IN, h: el.h / IN } } : {}) });
        } else if (el.type === 'line') {
          slide.addShape('line', { ...box(el), line: { ...(lineOpts(el.line) || { color: '000000', width: 1 }), ...(el.line?.head === 'arrow' ? { endArrowType: 'triangle' } : {}), ...(el.line?.tail === 'arrow' ? { beginArrowType: 'triangle' } : {}) } });
        } else if (el.type === 'table') {
          const rows = (el.table?.rows || []).map((row, ri) => row.map((cell) => ({ text: plain(cell), options: ri === 0 && el.table?.header !== false ? { bold: true, color: 'FFFFFF', fill: { color: hex(el.table?.color || theme.accents[0]) } } : {} })));
          if (rows.length) slide.addTable(rows, { x: el.x / IN, y: el.y / IN, w: el.w / IN, h: el.h / IN, fontSize: el.fontSize || 14, fontFace: theme.fontBody, border: { type: 'solid', color: 'FFFFFF', pt: 1 }, fill: { color: 'F2F2F2' }, objectName: el.id });
        } else {
          const isShape = el.type === 'shape';
          const opts = {
            ...box(el),
            valign: { top: 'top', middle: 'middle', bottom: 'bottom' }[el.valign || (isShape ? 'middle' : 'top')],
            margin: [3.6, 7.2, 3.6, 7.2],
            fit: 'none',
          };
          if (isShape) {
            opts.shape = el.shape || 'rect';
            if (el.fill !== 'none') opts.fill = { color: hex(el.fill || theme.accents[0]), ...(el.opacity !== undefined && el.opacity < 1 ? { transparency: Math.round((1 - el.opacity) * 100) } : {}) };
            const l = lineOpts(el.line);
            if (l) opts.line = l;
          } else {
            if (el.fill && el.fill !== 'none') opts.fill = { color: hex(el.fill) };
            const l = lineOpts(el.line);
            if (l) opts.line = l;
          }
          if (el.placeholder && !el.html) continue; // espaço reservado vazio não vai para o arquivo
          slide.addText(textRuns(el, theme), opts);
        }
      } catch { /* elemento com dados inválidos: segue com os outros */ }
    }
    if (s.notes) slide.addNotes(s.notes);
  }
  let buf = await p.write({ outputType: 'nodebuffer' });
  // ---------- completa o XML: transições, animações, slides ocultos e metadados do editor ----------
  const z = await JSZip.loadAsync(buf);
  const meta = { version: 1, theme: deck.theme, themeOverride: deck.themeOverride || null, slides: [] };
  for (let i = 0; i < deck.slides.length; i++) {
    const s = deck.slides[i];
    const file = `ppt/slides/slide${i + 1}.xml`;
    let xml = await z.file(file)?.async('string');
    if (!xml) continue;
    const ids = {};
    xml.replace(/<p:cNvPr id="(\d+)" name="([^"]*)"/g, (m, id, name) => { ids[name] = id; return m; });
    let extra = '';
    if (s.transition && s.transition.type && s.transition.type !== 'none') extra += transitionXml(s.transition);
    const units = animUnits(s, ids);
    if (units.length) extra += timingXml(units, ids);
    if (extra) xml = xml.replace('</p:clrMapOvr>', `</p:clrMapOvr>${extra}`);
    if (s.hidden) xml = xml.replace('<p:sld ', '<p:sld show="0" ');
    z.file(file, xml);
    meta.slides.push({ transition: s.transition || null, anims: s.elements.filter((e) => e.anims?.length).map((e) => ({ id: e.id, anims: e.anims })), hidden: !!s.hidden, layout: s.layout });
  }
  z.file('editor/deck-meta.json', JSON.stringify(meta));
  let ct = await z.file('[Content_Types].xml').async('string');
  if (!ct.includes('Extension="json"')) ct = ct.replace('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="json" ContentType="application/json"/>');
  z.file('[Content_Types].xml', ct);
  buf = await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return buf;
}

function transitionXml(t) {
  const spd = t.dur <= 500 ? 'fast' : t.dur <= 900 ? 'med' : 'slow';
  const inner = { fade: '<p:fade/>', push: '<p:push dir="u"/>', wipe: '<p:wipe dir="r"/>', cover: '<p:cover dir="l"/>', split: '<p:split orient="vert" dir="out"/>', zoom: '<p:zoom/>', morph: '<p:fade/>' }[t.type] || '<p:fade/>';
  return `<p:transition spd="${spd}">${inner}</p:transition>`;
}

// efeitos do slide na ordem de reprodução, cada um dividido em "unidades": o objeto inteiro (range null) ou uma
// faixa contínua de parágrafos { st, end } (um efeito com vários trechos vira um efeito "com o anterior" por trecho)
function animUnits(s, ids) {
  const flat = [];
  s.elements.forEach((el, ei) => (el.anims || []).forEach((a, k) => { if (ids[el.id]) flat.push({ el, a, key: [a.order ?? 0, ei, k] }); }));
  flat.sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1] || x.key[2] - y.key[2]);
  const units = [];
  for (const { el, a } of flat) {
    const n = el.paras?.length || 0;
    const paras = a.para && el.paras ? [...new Set(a.para)].filter((i) => i >= 0 && i < n).sort((x, y) => x - y) : null;
    let ranges = [null];
    // cobrindo o texto todo, vira efeito do objeto (o editor guarda os parágrafos em deck-meta.json)
    if (paras?.length && paras.length < n) {
      ranges = [];
      for (const i of paras) { const l = ranges.at(-1); if (l && l.end === i - 1) l.end = i; else ranges.push({ st: i, end: i }); }
    }
    ranges.forEach((range, k) => units.push({ el, type: a.type, dur: a.dur, delay: a.delay || 0, trigger: k ? 'with' : a.trigger || 'click', range }));
  }
  return units;
}

// animações no formato do PowerPoint: uma sequência principal; "ao clicar" abre um grupo novo.
// Texto por parágrafo: <p:spTgt><p:txEl><p:pRg/></p:txEl></p:spTgt> por efeito e <p:bldP build="p"> na lista de construção.
function timingXml(anims, ids) {
  let n = 2;
  const id = () => ++n;
  const groups = [];
  for (const u of anims) {
    if (u.trigger === 'click' || !groups.length) groups.push([]);
    groups.at(-1).push(u);
  }
  const KIND = { appear: 'entr', fade: 'entr', flyIn: 'entr', flyLeft: 'entr', wipe: 'entr', zoom: 'entr', bounce: 'entr', spin: 'entr', disappear: 'exit', fadeOut: 'exit', flyOut: 'exit', zoomOut: 'exit', pulse: 'emph', grow: 'emph', teeter: 'emph', colorPulse: 'emph' };
  const PRESET = { appear: [1, 0], fade: [10, 0], flyIn: [2, 4], flyLeft: [2, 8], wipe: [22, 4], zoom: [53, 16], bounce: [10, 0], spin: [10, 0], disappear: [1, 0], fadeOut: [10, 0], flyOut: [2, 4], zoomOut: [10, 0], pulse: [6, 0], grow: [6, 0], teeter: [6, 0], colorPulse: [6, 0] };
  const isSp = (el) => el.type === 'text' || el.type === 'shape';
  const effect = (u, nodeType, delay) => {
    const el = u.el;
    const spid = ids[el.id];
    const type = u.type;
    const cls = KIND[type] || 'entr';
    const [pid, sub] = PRESET[type] || [10, 0];
    const dur = Math.max(100, Math.round(u.dur || 500));
    const tgt = `<p:tgtEl><p:spTgt spid="${spid}"${u.range ? `><p:txEl><p:pRg st="${u.range.st}" end="${u.range.end}"/></p:txEl></p:spTgt>` : '/>'}</p:tgtEl>`;
    const setVis = (val, at = 0) => `<p:set><p:cBhvr><p:cTn id="${id()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${at}"/></p:stCondLst></p:cTn>${tgt}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${val}"/></p:to></p:set>`;
    const anim = (attrName, from, to) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="${id()}" dur="${dur}" fill="hold"/>${tgt}<p:attrNameLst><p:attrName>${attrName}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${from}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${to}"/></p:val></p:tav></p:tavLst></p:anim>`;
    let body = '';
    if (cls === 'entr') {
      body += setVis('visible');
      if (type === 'fade' || type === 'bounce' || type === 'spin') body += `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="${id()}" dur="${dur}"/>${tgt}</p:cBhvr></p:animEffect>`;
      else if (type === 'wipe') body += `<p:animEffect transition="in" filter="wipe(down)"><p:cBhvr><p:cTn id="${id()}" dur="${dur}"/>${tgt}</p:cBhvr></p:animEffect>`;
      else if (type === 'flyIn') body += anim('ppt_x', '#ppt_x', '#ppt_x') + anim('ppt_y', '1+#ppt_h/2', '#ppt_y');
      else if (type === 'flyLeft') body += anim('ppt_x', '0-#ppt_w/2', '#ppt_x') + anim('ppt_y', '#ppt_y', '#ppt_y');
      else if (type === 'zoom') body += anim('ppt_w', '0', '#ppt_w') + anim('ppt_h', '0', '#ppt_h');
    } else if (cls === 'exit') {
      if (type === 'fadeOut' || type === 'zoomOut') body += `<p:animEffect transition="out" filter="fade"><p:cBhvr><p:cTn id="${id()}" dur="${dur}"/>${tgt}</p:cBhvr></p:animEffect>`;
      else if (type === 'flyOut') body += anim('ppt_x', '#ppt_x', '#ppt_x') + anim('ppt_y', '#ppt_y', '1+#ppt_h/2');
      body += setVis('hidden', type === 'disappear' ? 0 : dur - 1);
    } else {
      body += `<p:animScale><p:cBhvr><p:cTn id="${id()}" dur="${dur}" fill="hold"${type === 'pulse' || type === 'colorPulse' || type === 'teeter' ? ' autoRev="1"' : ''}/>${tgt}</p:cBhvr><p:by x="${type === 'grow' ? 150000 : 110000}" y="${type === 'grow' ? 150000 : 110000}"/></p:animScale>`;
    }
    return `<p:par><p:cTn id="${id()}" presetID="${pid}" presetClass="${cls}" presetSubtype="${sub}" fill="hold"${isSp(el) ? ' grpId="0"' : ''} nodeType="${nodeType}"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst><p:childTnLst>${body}</p:childTnLst></p:cTn></p:par>`;
  };
  let seq = '';
  for (const g of groups) {
    const outerId = id();
    let inner = '';
    let t = 0;
    // "com o anterior" fica no mesmo bloco; "após o anterior" abre um bloco depois do anterior terminar
    const blocks = [];
    g.forEach((u, k) => {
      const trig = k === 0 ? 'click' : u.trigger;
      if (k === 0 || trig === 'after') blocks.push({ at: k === 0 ? 0 : t, items: [] });
      blocks.at(-1).items.push({ u, nodeType: k === 0 ? 'clickEffect' : trig === 'with' ? 'withEffect' : 'afterEffect' });
      t = Math.max(t, blocks.at(-1).at + (u.delay || 0) + (u.dur || 500));
    });
    for (const b of blocks) {
      const bid = id();
      inner += `<p:par><p:cTn id="${bid}" fill="hold"><p:stCondLst><p:cond delay="${b.at}"/></p:stCondLst><p:childTnLst>${b.items.map((x) => effect(x.u, x.nodeType, x.u.delay || 0)).join('')}</p:childTnLst></p:cTn></p:par>`;
    }
    seq += `<p:par><p:cTn id="${outerId}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>${inner}</p:childTnLst></p:cTn></p:par>`;
  }
  const bldEls = [...new Set(anims.map((u) => u.el))].filter(isSp);
  const bld = bldEls.map((el) => `<p:bldP spid="${ids[el.id]}" grpId="0"${anims.some((u) => u.el === el && u.range) ? ' build="p"' : ' animBg="1"'}/>`).join('');
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${seq}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>${bld ? `<p:bldLst>${bld}</p:bldLst>` : ''}</p:timing>`;
}
module.exports = { writePptx };
