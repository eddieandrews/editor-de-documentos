// Lê um .pptx (PowerPoint ou Google Apresentações) para o modelo do editor.
// Herança de posição/estilo dos espaços reservados (layout -> mestre), tema, textos, formas, imagens,
// tabelas, linhas, grupos, anotações, plano de fundo, transições e animações (as mais comuns).
const JSZip = require('jszip');
const { DOMParser } = require('@xmldom/xmldom');
const path = require('path');

const EMU = 12700; // EMU por ponto
const kids = (el, name) => (el ? Array.from(el.childNodes).filter((n) => n.nodeType === 1 && (!name || n.localName === name)) : []);
const kid = (el, name) => kids(el, name)[0] || null;
const desc = (el, name) => (el ? el.getElementsByTagNameNS('*', name)[0] || null : null);
const descAll = (el, name) => (el ? Array.from(el.getElementsByTagNameNS('*', name)) : []);
const attr = (el, a) => (el ? el.getAttribute(a) : null);
const num = (v, d = 0) => (v === null || v === undefined || v === '' ? d : +v);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SHAPE_MAP = { rect: 'rect', roundRect: 'roundRect', ellipse: 'ellipse', triangle: 'triangle', rtTriangle: 'rtTriangle', diamond: 'diamond', pentagon: 'pentagon', hexagon: 'hexagon', octagon: 'octagon', parallelogram: 'parallelogram', trapezoid: 'trapezoid', rightArrow: 'rightArrow', leftArrow: 'leftArrow', upArrow: 'upArrow', downArrow: 'downArrow', chevron: 'chevron', homePlate: 'homePlate', star5: 'star5', star4: 'star4', heart: 'heart', plus: 'plus', wedgeRectCallout: 'wedgeRectCallout', wedgeRoundRectCallout: 'wedgeRectCallout', cloud: 'cloud', cloudCallout: 'cloud', flowChartDecision: 'flowChartDecision', flowChartProcess: 'rect', flowChartAlternateProcess: 'roundRect', snip1Rect: 'rect', round1Rect: 'roundRect', round2SameRect: 'roundRect', flowChartTerminator: 'roundRect', can: 'rect', cube: 'rect', donut: 'ellipse', flowChartConnector: 'ellipse', star6: 'star5', star7: 'star5', star8: 'star5', star10: 'star5', star12: 'star5', star16: 'star5', star24: 'star5', star32: 'star5' };
const TRANS_MAP = { fade: 'fade', push: 'push', wipe: 'wipe', cover: 'cover', pull: 'cover', split: 'split', zoom: 'zoom', morph: 'morph', dissolve: 'fade', cut: 'none', randomBar: 'wipe', blinds: 'wipe', checker: 'fade', circle: 'zoom', diamond: 'zoom', plus: 'zoom', wedge: 'wipe', wheel: 'wipe', strips: 'wipe', comb: 'split', newsflash: 'zoom', random: 'fade', vortex: 'zoom', ripple: 'zoom', glitter: 'fade', prism: 'push', doors: 'split', window: 'split', ferris: 'push', gallery: 'push', conveyor: 'push', pan: 'push', switch: 'push', flip: 'push', flythrough: 'zoom', shred: 'fade', reveal: 'wipe', curtains: 'split', wind: 'push', prestige: 'zoom', fracture: 'fade', crush: 'zoom', peelOff: 'cover', pageCurlDouble: 'cover', pageCurlSingle: 'cover', airplane: 'push', origami: 'push' };

async function readPptx(buf) {
  const z = await JSZip.loadAsync(buf);
  const xml = async (p) => { const f = z.file(p); return f ? new DOMParser().parseFromString(await f.async('string'), 'text/xml') : null; };
  const rels = async (p) => {
    const rp = path.posix.join(path.posix.dirname(p), '_rels', `${path.posix.basename(p)}.rels`);
    const d = await xml(rp);
    const map = {};
    for (const r of descAll(d, 'Relationship')) map[attr(r, 'Id')] = { target: path.posix.normalize(path.posix.join(path.posix.dirname(p), attr(r, 'Target'))), type: (attr(r, 'Type') || '').split('/').pop(), external: attr(r, 'TargetMode') === 'External' };
    return map;
  };
  const warnings = new Set();
  const pres = await xml('ppt/presentation.xml');
  const sz = desc(pres, 'sldSz');
  const W = num(attr(sz, 'cx'), 12192000) / EMU;
  const H = num(attr(sz, 'cy'), 6858000) / EMU;
  const presRels = await rels('ppt/presentation.xml');

  // ---------- tema ----------
  const themePath = Object.values(presRels).find((r) => r.type === 'theme')?.target || 'ppt/theme/theme1.xml';
  const th = await xml(themePath);
  const scheme = {};
  const cs = desc(th, 'clrScheme');
  for (const c of kids(cs)) { const v = kid(c); if (v) scheme[c.localName] = ((v.localName === 'sysClr' ? attr(v, 'lastClr') || (attr(v, 'val') === 'window' ? 'ffffff' : '000000') : attr(v, 'val')) || '000000').toLowerCase(); }
  const fontMajor = attr(desc(desc(th, 'majorFont'), 'latin'), 'typeface') || 'Calibri Light';
  const fontMinor = attr(desc(desc(th, 'minorFont'), 'latin'), 'typeface') || 'Calibri';
  const fontRef = (f) => (f === '+mj-lt' ? fontMajor : f === '+mn-lt' ? fontMinor : f);

  // cores: srgbClr / schemeClr / sysClr com lumMod, lumOff, tint, shade
  function color(el, clrMap) {
    if (!el) return null;
    const c = kids(el).find((n) => /Clr$/.test(n.localName)) || (/Clr$/.test(el.localName) ? el : null);
    if (!c) return null;
    let hex = null;
    if (c.localName === 'srgbClr') hex = attr(c, 'val');
    else if (c.localName === 'sysClr') hex = attr(c, 'lastClr') || (attr(c, 'val') === 'window' ? 'ffffff' : '000000');
    else if (c.localName === 'schemeClr') {
      let k = attr(c, 'val');
      k = (clrMap && clrMap[k]) || { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }[k] || k;
      hex = scheme[k] || '000000';
    } else if (c.localName === 'prstClr') hex = { black: '000000', white: 'ffffff', red: 'ff0000', blue: '0000ff', green: '008000', yellow: 'ffff00' }[attr(c, 'val')] || '000000';
    if (!hex) return null;
    let [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    for (const m of kids(c)) {
      const v = num(attr(m, 'val')) / 100000;
      if (m.localName === 'lumMod') { [r, g, b] = [r, g, b].map((x) => x * v); }
      if (m.localName === 'lumOff') { [r, g, b] = [r, g, b].map((x) => x + 255 * v); }
      if (m.localName === 'tint') { [r, g, b] = [r, g, b].map((x) => x + (255 - x) * (1 - v)); }
      if (m.localName === 'shade') { [r, g, b] = [r, g, b].map((x) => x * v); }
    }
    const alpha = kids(c).find((m) => m.localName === 'alpha');
    const hexOut = `#${[r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('')}`;
    return alpha ? { hex: hexOut, alpha: num(attr(alpha, 'val')) / 100000 } : hexOut;
  }
  const solid = (v) => (v && typeof v === 'object' ? v.hex : v);

  // ---------- mestres e layouts (com cache) ----------
  const cache = new Map();
  async function loadPart(p) {
    if (cache.has(p)) return cache.get(p);
    const doc = await xml(p);
    const r = await rels(p);
    const part = { p, doc, rels: r, phs: [] };
    const cm = desc(doc, 'clrMap');
    if (cm) { part.clrMap = {}; for (let i = 0; i < cm.attributes.length; i++) part.clrMap[cm.attributes[i].name] = cm.attributes[i].value; }
    for (const sp of descAll(doc, 'sp')) {
      const ph = desc(kid(sp, 'nvSpPr'), 'ph');
      if (!ph) continue;
      part.phs.push({ type: attr(ph, 'type') || 'body', idx: attr(ph, 'idx'), sp });
    }
    cache.set(p, part);
    // a cadeia é sempre slide -> layout -> mestre (o mestre também aponta para os layouts: não seguir)
    if (/\/slides\//.test(p)) { const lr = Object.values(r).find((x) => x.type === 'slideLayout'); if (lr) part.parent = await loadPart(lr.target); }
    else if (/\/slideLayouts\//.test(p)) { const mr = Object.values(r).find((x) => x.type === 'slideMaster'); if (mr) part.parent = await loadPart(mr.target); }
    return part;
  }
  const findPh = (part, type, idx) => {
    if (!part) return null;
    const norm = (t) => (t === 'ctrTitle' ? 'title' : t === 'subTitle' ? 'body' : t || 'body');
    return part.phs.find((x) => idx && x.idx === idx && norm(x.type) === norm(type)) || part.phs.find((x) => idx && x.idx === idx) || part.phs.find((x) => norm(x.type) === norm(type) && (type === 'title' || type === 'ctrTitle' || !x.idx || !idx))
      // no mestre o PowerPoint casa só pelo tipo (o idx do layout não precisa existir no mestre)
      || (!part.parent && part.phs.find((x) => norm(x.type) === norm(type)));
  };
  const clrMapOf = (part) => { let p = part; while (p) { if (p.clrMap) return p.clrMap; p = p.parent; } return null; };
  const masterOf = (part) => { let p = part; while (p?.parent) p = p.parent; return p; };

  function xfrmOf(sp) { const x = desc(kid(sp, 'spPr') || kid(sp, 'grpSpPr'), 'xfrm') || desc(sp, 'xfrm'); return x; }
  function readXfrm(x) {
    if (!x) return null;
    const off = kid(x, 'off'); const ext = kid(x, 'ext');
    if (!off || !ext) return null;
    return { x: num(attr(off, 'x')) / EMU, y: num(attr(off, 'y')) / EMU, w: num(attr(ext, 'cx')) / EMU, h: num(attr(ext, 'cy')) / EMU, rot: num(attr(x, 'rot')) / 60000, flipH: attr(x, 'flipH') === '1', flipV: attr(x, 'flipV') === '1' };
  }

  // estilo de texto padrão de um nível (mestre: titleStyle/bodyStyle/otherStyle; layout/espaço reservado: lstStyle)
  function lvlProps(lst, lvl, clrMap) {
    if (!lst) return {};
    const p = kid(lst, `lvl${lvl + 1}pPr`);
    if (!p) return {};
    const d = kid(p, 'defRPr');
    const o = {};
    if (attr(d, 'sz')) o.size = num(attr(d, 'sz')) / 100;
    if (attr(d, 'b') === '1') o.b = true;
    const fill = kid(d, 'solidFill');
    if (fill) o.color = solid(color(fill, clrMap));
    const latin = kid(d, 'latin');
    if (latin) o.font = fontRef(attr(latin, 'typeface'));
    if (attr(p, 'algn')) o.align = attr(p, 'algn');
    if (kid(p, 'buNone')) o.bullet = 'none'; else if (kid(p, 'buChar')) o.bullet = 'char'; else if (kid(p, 'buAutoNum')) o.bullet = 'num';
    return o;
  }
  // propriedades herdadas para um espaço reservado (do mais geral para o mais específico)
  function inherited(part, phType, phIdx, lvl, clrMap) {
    const chain = [];
    let p = part;
    while (p) { chain.unshift(p); p = p.parent; }
    let out = {};
    const master = chain[0];
    const txStyles = desc(master.doc, 'txStyles');
    const kind = phType === 'title' || phType === 'ctrTitle' ? 'titleStyle' : phType && phType !== 'other' ? 'bodyStyle' : 'otherStyle';
    out = { ...out, ...lvlProps(kid(txStyles, kind), lvl, clrMap) };
    for (const pt of chain) {
      const ph = phType ? findPh(pt, phType, phIdx) : null;
      if (ph) out = { ...out, ...lvlProps(desc(kid(ph.sp, 'txBody'), 'lstStyle'), lvl, clrMap) };
    }
    return out;
  }

  // ---------- texto -> html ----------
  function textHtml(txBody, ctx) {
    if (!txBody) return { html: '', props: {} };
    const own = desc(txBody, 'lstStyle');
    const paras = kids(txBody, 'p');
    let html = '';
    let list = null;
    const props = {};
    const sizes = [];
    paras.forEach((p) => {
      const pPr = kid(p, 'pPr');
      const lvl = num(attr(pPr, 'lvl'));
      const inh = { ...inherited(ctx.part, ctx.phType, ctx.phIdx, lvl, ctx.clrMap), ...lvlProps(own, lvl, ctx.clrMap) };
      const align = attr(pPr, 'algn') || inh.align;
      let bullet = inh.bullet || (ctx.phType && ctx.phType !== 'title' && ctx.phType !== 'ctrTitle' && ctx.phType !== 'subTitle' && ctx.phType !== 'body2' ? (ctx.isBody ? 'char' : 'none') : 'none');
      if (kid(pPr, 'buNone')) bullet = 'none'; else if (kid(pPr, 'buAutoNum')) bullet = 'num'; else if (kid(pPr, 'buChar')) bullet = 'char';
      let runs = '';
      let empty = true;
      for (const r of kids(p)) {
        if (r.localName === 'br') { runs += '<br>'; continue; }
        if (r.localName !== 'r' && r.localName !== 'fld') continue;
        const t = desc(r, 't')?.textContent ?? '';
        if (t) empty = false;
        const rPr = kid(r, 'rPr');
        const css = [];
        const size = attr(rPr, 'sz') ? num(attr(rPr, 'sz')) / 100 : inh.size;
        if (size) { css.push(`font-size:${size}px`); sizes.push(size); }
        const b = attr(rPr, 'b') ? attr(rPr, 'b') === '1' : inh.b;
        if (b) css.push('font-weight:700');
        if (attr(rPr, 'i') === '1') css.push('font-style:italic');
        const deco = [attr(rPr, 'u') && attr(rPr, 'u') !== 'none' ? 'underline' : '', attr(rPr, 'strike') && attr(rPr, 'strike') !== 'noStrike' ? 'line-through' : ''].filter(Boolean).join(' ');
        if (deco) css.push(`text-decoration:${deco}`);
        const fill = kid(rPr, 'solidFill');
        const c = fill ? solid(color(fill, ctx.clrMap)) : inh.color;
        if (c) css.push(`color:${c}`);
        const latin = kid(rPr, 'latin');
        const font = latin ? fontRef(attr(latin, 'typeface')) : inh.font;
        if (font) css.push(`font-family:'${font.replace(/'/g, '')}'`);
        if (attr(rPr, 'baseline') && +attr(rPr, 'baseline') > 0) css.push('vertical-align:super;font-size:smaller');
        const link = desc(rPr, 'hlinkClick');
        const inner = esc(t);
        const span = css.length ? `<span style="${css.join(';')}">${inner}</span>` : inner;
        const rid = link && attr(link, 'r:id');
        runs += rid && ctx.rels[rid]?.external ? `<a href="${esc(ctx.rels[rid].target.replace(/^.*?(https?:)/, '$1'))}">${span}</a>` : span;
      }
      if (!props.size && inh.size) props.size = inh.size;
      if (!props.color && inh.color) props.color = inh.color;
      if (!props.font && inh.font) props.font = inh.font;
      const style = align && align !== 'l' ? ` style="text-align:${{ ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[align] || 'left'}"` : '';
      const content = empty && !runs.includes('<br>') ? '<br>' : runs;
      if (bullet === 'none' || empty) {
        if (list) { html += `</${list}>`; list = null; }
        html += `<p${style}>${content}</p>`;
      } else {
        const tag = bullet === 'num' ? 'ol' : 'ul';
        if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; }
        html += `<li${style}${lvl ? ` class="lv${Math.min(lvl, 4)}"` : ''}>${content}</li>`;
      }
    });
    if (list) html += `</${list}>`;
    props.maxSize = sizes.length ? Math.max(...sizes) : props.size;
    return { html, props };
  }

  // ---------- slides ----------
  const sldIds = descAll(pres, 'sldId');
  const slides = [];
  const media = {};
  let mediaSeq = 0;
  const byPath = {};
  const byHash = {};
  async function mediaFor(target) {
    if (byPath[target]) return byPath[target];
    const f = z.file(target);
    if (!f) return null;
    // a mesma imagem repetida em vários slides vira uma só
    const raw = await f.async('nodebuffer');
    const hash = require('crypto').createHash('sha1').update(raw).digest('hex').slice(0, 16);
    if (byHash[hash]) { byPath[target] = byHash[hash]; return byHash[hash]; }
    const key = `m${hash}`;
    const ext = path.extname(target).slice(1).toLowerCase();
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff' }[ext];
    if (!mime) { warnings.add('Algumas imagens em formato não suportado (EMF/WMF) foram omitidas.'); return null; }
    byPath[target] = key; byHash[hash] = key;
    media[key] = `data:${mime};base64,${raw.toString('base64')}`;
    mediaSeq++;
    return key;
  }
  async function bgOf(part, clrMap) {
    let p = part;
    while (p) {
      const bg = desc(desc(p.doc, 'cSld'), 'bg');
      if (bg) {
        const bgPr = kid(bg, 'bgPr');
        const ref = kid(bg, 'bgRef');
        if (bgPr) {
          const blip = desc(bgPr, 'blip');
          if (blip) { const rid = attr(blip, 'r:embed'); const m = p.rels[rid] && await mediaFor(p.rels[rid].target); if (m) return { image: m }; }
          const sf = kid(bgPr, 'solidFill') || desc(bgPr, 'gs');
          if (sf) return { color: solid(color(sf, clrMap)) };
        }
        if (ref) { const c = solid(color(ref, clrMap)); if (c) return { color: c }; }
      }
      p = p.parent;
    }
    return { color: `#${scheme.lt1 || 'ffffff'}` };
  }

  for (let si = 0; si < sldIds.length; si++) {
    const rid = attr(sldIds[si], 'r:id');
    const target = presRels[rid]?.target;
    if (!target) continue;
    const part = await loadPart(target);
    const clrMap = clrMapOf(part);
    const slide = { id: `s${si}${Date.now().toString(36)}`, layout: 'blank', bg: null, transition: null, notes: '', elements: [], hidden: attr(part.doc.documentElement, 'show') === '0' };
    // elementos herdados do layout/mestre que não são espaços reservados (logotipos, faixas): aparecem por baixo
    const decor = [];
    for (const anc of [part.parent?.parent, part.parent].filter(Boolean)) {
      if (anc && attr(desc(anc.doc, 'cSld')?.parentNode, 'showMasterSp') === '0') continue;
      const tree = desc(desc(anc.doc, 'cSld'), 'spTree');
      await walk(tree, anc, decor, null, true);
    }
    const bg = await bgOf(part, clrMap);
    slide.bg = bg;
    const tree = desc(desc(part.doc, 'cSld'), 'spTree');
    const els = [];
    const idMap = {};
    await walk(tree, part, els, null, false, idMap);
    slide.elements = [...decor, ...els];
    // transição
    const tr = desc(part.doc, 'transition');
    if (tr) {
      const kind = kids(tr).find((n) => n.localName !== 'sndAc' && n.localName !== 'extLst');
      const t = kind ? TRANS_MAP[kind.localName] || 'fade' : 'fade';
      const dur = num(attr(tr, 'p14:dur') || attr(tr, 'dur')) || ({ slow: 1000, med: 750, fast: 500 }[attr(tr, 'spd')] || 700);
      if (t !== 'none') slide.transition = { type: t, dur };
    }
    // animações (efeitos de entrada/saída/ênfase mais comuns)
    const timing = desc(part.doc, 'timing');
    if (timing) {
      let order = 0;
      for (const ctn of descAll(timing, 'cTn')) {
        const cls = attr(ctn, 'presetClass');
        if (!cls) continue;
        const tgt = desc(ctn, 'spTgt');
        const spid = attr(tgt, 'spid');
        const el = idMap[spid];
        if (!el) continue;
        // construção por parágrafo: <p:txEl><p:pRg st end/> = só esses parágrafos do texto
        const pRg = tgt ? desc(tgt, 'pRg') : null;
        let para = null;
        if (pRg) { const st = num(attr(pRg, 'st')); const en = Math.max(st, num(attr(pRg, 'end'), st)); para = Array.from({ length: en - st + 1 }, (_, i) => st + i); }
        const pid = num(attr(ctn, 'presetID'));
        const sub = num(attr(ctn, 'presetSubtype'));
        const node = attr(ctn, 'nodeType');
        let type;
        if (cls === 'entr') type = { 1: 'appear', 10: 'fade', 2: sub === 8 ? 'flyLeft' : 'flyIn', 22: 'wipe', 53: 'zoom', 23: 'zoom', 21: 'wipe', 26: 'bounce', 8: 'spin' }[pid] || 'fade';
        else if (cls === 'exit') type = { 1: 'disappear', 10: 'fadeOut', 2: 'flyOut', 53: 'zoomOut' }[pid] || 'fadeOut';
        else if (cls === 'emph') type = { 6: 'grow', 26: 'pulse', 32: 'teeter', 8: 'grow' }[pid] || 'pulse';
        else continue;
        const durEl = descAll(ctn, 'cTn').map((c) => attr(c, 'dur')).find((d) => d && d !== 'indefinite' && +d > 1);
        (el.anims ||= []).push({ type, trigger: node === 'withEffect' ? 'with' : node === 'afterEffect' ? 'after' : 'click', dur: num(durEl, 500), delay: num(attr(desc(ctn, 'cond'), 'delay')), order: order++, para, seq: para ? (para.length > 1 ? 'level' : 'para') : 'object', ...(para ? { grp: `p${spid}` } : {}) });
      }
    }
    // anotações
    const notesRel = Object.values(part.rels).find((r) => r.type === 'notesSlide');
    if (notesRel) {
      const nd = await xml(notesRel.target);
      const body = descAll(nd, 'sp').find((sp) => { const ph = desc(sp, 'ph'); return ph && (attr(ph, 'type') === 'body' || (!attr(ph, 'type') && attr(ph, 'idx') === '1')); });
      if (body) slide.notes = kids(desc(body, 'txBody'), 'p').map((p) => descAll(p, 't').map((t) => t.textContent).join('')).join('\n').trim();
    }
    // layout aproximado (para o menu Layout)
    const lt = attr(desc(part.parent?.doc, 'cSld')?.parentNode, 'type');
    slide.layout = { title: 'title', obj: 'content', secHead: 'section', twoObj: 'two', titleOnly: 'titleOnly', blank: 'blank' }[lt] || 'content';
    slides.push(slide);
  }

  // percorre a árvore de formas (com grupos)
  async function walk(tree, part, out, group, decorOnly, idMap = {}) {
    const clrMap = clrMapOf(part);
    for (const n of kids(tree)) {
      const name = n.localName;
      if (name === 'grpSp') {
        const gx = desc(kid(n, 'grpSpPr'), 'xfrm');
        const off = readXfrm(gx);
        const chOff = kid(gx, 'chOff'); const chExt = kid(gx, 'chExt');
        const g = off && chOff && chExt ? { off, ch: { x: num(attr(chOff, 'x')) / EMU, y: num(attr(chOff, 'y')) / EMU, w: num(attr(chExt, 'cx')) / EMU || 1, h: num(attr(chExt, 'cy')) / EMU || 1 } } : null;
        const gid = `g${Math.random().toString(36).slice(2, 7)}`;
        const before = out.length;
        await walk(n, part, out, g ? { map: (b) => mapGroup(b, g, group) } : group, decorOnly, idMap);
        for (let i = before; i < out.length; i++) out[i].group = out[i].group || gid;
        continue;
      }
      if (!['sp', 'pic', 'cxnSp', 'graphicFrame'].includes(name)) continue;
      const nv = kids(n).find((k) => /^nv/.test(k.localName));
      const cNvPr = desc(nv, 'cNvPr');
      if (attr(cNvPr, 'hidden') === '1') continue;
      const ph = desc(nv, 'ph');
      if (decorOnly && ph) continue; // espaços reservados do layout/mestre não aparecem no slide
      const phType = ph ? attr(ph, 'type') || 'body' : null;
      const phIdx = ph ? attr(ph, 'idx') : null;
      if (ph && ['dt', 'ftr', 'sldNum', 'hdr'].includes(phType) && !desc(n, 't')?.textContent) continue;
      let box = readXfrm(xfrmOf(n));
      if (!box && ph) {
        // posição herdada do layout/mestre
        let p = part.parent;
        while (p && !box) { const x = findPh(p, phType, phIdx); if (x) box = readXfrm(xfrmOf(x.sp)); p = p.parent; }
      }
      if (!box) continue;
      if (group) box = group.map(box);
      const objName = attr(cNvPr, 'name') || '';
      const base = { id: /^e[0-9a-z]{4,}$/.test(objName) ? objName : `e${Math.random().toString(36).slice(2, 9)}`, x: box.x, y: box.y, w: box.w, h: box.h, rot: box.rot || 0 };
      if (box.flipH) base.flipH = true;
      if (box.flipV) base.flipV = true;
      if (ph) base.placeholder = phType === 'title' || phType === 'ctrTitle' ? 'title' : phType === 'subTitle' ? 'subtitle' : 'body';
      if (cNvPr) idMap[attr(cNvPr, 'id')] = base;
      if (name === 'pic') {
        const blip = desc(n, 'blip');
        const rid = attr(blip, 'r:embed');
        const m = part.rels[rid] && await mediaFor(part.rels[rid].target);
        if (!m) continue;
        const ln = desc(kid(n, 'spPr'), 'ln');
        const fm = (attr(cNvPr, 'descr') || '').startsWith('latex:') ? (() => { try { const o = JSON.parse(attr(cNvPr, 'descr').slice(6)); return { latex: o.l, display: o.d !== 0, color: o.c || '#000000', size: o.s || 24, w: base.w }; } catch { return null; } })() : null;
        out.push({ ...base, type: 'image', image: m, ...(fm ? { formula: fm } : {}), ...(ln && !kid(ln, 'noFill') && attr(ln, 'w') ? { line: { width: num(attr(ln, 'w')) / EMU, color: solid(color(kid(ln, 'solidFill'), clrMap)) || '#000000' } } : {}) });
        continue;
      }
      if (name === 'graphicFrame') {
        const tbl = desc(n, 'tbl');
        if (!tbl) { warnings.add('Gráficos e diagramas SmartArt do PowerPoint aparecem como espaço vazio.'); continue; }
        const rows = kids(tbl, 'tr').map((tr) => kids(tr, 'tc').map((tc) => textHtml(desc(tc, 'txBody'), { part, clrMap, rels: part.rels }).html.replace(/^<p>(.*)<\/p>$/s, '$1')));
        const firstFill = kid(desc(kid(tbl, 'tr'), 'tcPr'), 'solidFill'); // o preenchimento da célula, não o da borda (lnL/lnR...)
        out.push({ ...base, type: 'table', fontSize: 14, table: { rows, header: true, color: firstFill ? solid(color(firstFill, clrMap)) : undefined } });
        continue;
      }
      const spPr = kid(n, 'spPr');
      const geom = attr(desc(spPr, 'prstGeom'), 'prst');
      const ln = desc(spPr, 'ln');
      const lnFill = ln && (kid(ln, 'solidFill') ? solid(color(kid(ln, 'solidFill'), clrMap)) : kid(ln, 'noFill') ? 'none' : null);
      // estilo da forma (p:style) quando não há preenchimento/contorno explícito
      const style = kid(n, 'style');
      const styleFill = style && solid(color(kid(style, 'fillRef'), clrMap));
      const styleLine = style && solid(color(kid(style, 'lnRef'), clrMap));
      if (name === 'cxnSp' || geom === 'line' || geom === 'straightConnector1' || /Connector/.test(geom || '')) {
        const tail = desc(ln, 'tailEnd'); const head = desc(ln, 'headEnd');
        out.push({ ...base, type: 'line', line: { color: lnFill && lnFill !== 'none' ? lnFill : styleLine || '#000000', width: ln && attr(ln, 'w') ? num(attr(ln, 'w')) / EMU : 1, dash: attr(desc(ln, 'prstDash'), 'val')?.includes('dash') ? 'dash' : attr(desc(ln, 'prstDash'), 'val')?.includes('dot') ? 'dot' : undefined, head: tail && attr(tail, 'type') !== 'none' ? 'arrow' : undefined, tail: head && attr(head, 'type') !== 'none' ? 'arrow' : undefined } });
        continue;
      }
      const sf = kid(spPr, 'solidFill') || desc(kid(spPr, 'gradFill'), 'gs');
      const noFill = kid(spPr, 'noFill');
      const blipFill = kid(spPr, 'blipFill');
      let fill = noFill ? 'none' : sf ? color(sf, clrMap) : null;
      let opacity;
      if (fill && typeof fill === 'object') { opacity = fill.alpha; fill = fill.hex; }
      if (!fill && !noFill && styleFill && !ph) fill = styleFill;
      const tx = textHtml(kid(n, 'txBody'), { part, phType, phIdx, clrMap, rels: part.rels, isBody: phType === 'body' || (phType === 'obj') || (ph && !['title', 'ctrTitle', 'subTitle'].includes(phType)) });
      const bodyPr = desc(kid(n, 'txBody'), 'bodyPr');
      const anchor = attr(bodyPr, 'anchor') || (ph && (phType === 'title' || phType === 'ctrTitle') ? 'b' : null);
      // "Ajustar texto ao espaço" do PowerPoint: o arquivo guarda a escala que ele aplicou
      const autofit = kid(bodyPr, 'normAutofit');
      const fontScale = autofit && attr(autofit, 'fontScale') ? num(attr(autofit, 'fontScale')) / 100000 : 1;
      const lnRed = autofit && attr(autofit, 'lnSpcReduction') ? num(attr(autofit, 'lnSpcReduction')) / 100000 : 0;
      if (fontScale > 0 && fontScale < 1) {
        tx.html = tx.html.replace(/font-size:([\d.]+)px/g, (m, v) => `font-size:${Math.round(v * fontScale * 2) / 2}px`);
        if (tx.props.size) tx.props.size = Math.round(tx.props.size * fontScale * 2) / 2;
      }
      const valign = { t: 'top', ctr: 'middle', b: 'bottom' }[anchor] || (geom && geom !== 'rect' && !ph ? 'middle' : 'top');
      const lineObj = ln && attr(ln, 'w') !== '0' ? { width: ln && attr(ln, 'w') ? num(attr(ln, 'w')) / EMU : 0.75, color: lnFill || styleLine || undefined, dash: attr(desc(ln, 'prstDash'), 'val')?.includes('dash') ? 'dash' : undefined } : (styleLine && !ph ? { width: 0.75, color: styleLine } : null);
      if (blipFill && !ph) {
        const rid = attr(desc(blipFill, 'blip'), 'r:embed');
        const m = part.rels[rid] && await mediaFor(part.rels[rid].target);
        if (m) { out.push({ ...base, type: 'image', image: m, crop: true }); continue; }
      }
      const isShape = (geom && geom !== 'rect') || (fill && fill !== 'none') || (lineObj && lineObj.color && lineObj.color !== 'none');
      const el = {
        ...base,
        type: isShape && !ph ? 'shape' : 'text',
        html: tx.html,
        fontSize: tx.props.size || 18,
        color: tx.props.color || undefined,
        font: tx.props.font || undefined,
        valign,
        align: 'left',
        ...(lnRed > 0 ? { lineHeight: Math.round(1.15 * (1 - lnRed) * 100) / 100 } : {}),
      };
      if (el.type === 'shape') { el.shape = SHAPE_MAP[geom] || 'rect'; el.fill = fill || 'none'; el.line = lineObj || { color: 'none', width: 0 }; if (opacity !== undefined) el.opacity = opacity; el.align = 'center'; }
      else { if (fill && fill !== 'none') el.fill = fill; if (lineObj?.color && lineObj.color !== 'none') el.line = lineObj; }
      if (!tx.html && el.type === 'text' && !ph) continue;
      out.push(el);
    }
  }
  function mapGroup(b, g, parent) {
    const sx = g.off.w / g.ch.w; const sy = g.off.h / g.ch.h;
    const r = { ...b, x: g.off.x + (b.x - g.ch.x) * sx, y: g.off.y + (b.y - g.ch.y) * sy, w: b.w * sx, h: b.h * sy };
    return parent ? parent.map(r) : r;
  }

  let theme = 'office';
  let themeOverride = { fontTitle: fontMajor, fontBody: fontMinor, text: `#${scheme.dk1 || '000000'}`, bg: `#${scheme.lt1 || 'ffffff'}`, accents: ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'].map((k) => `#${scheme[k] || '777777'}`) };
  const metaFile = z.file('editor/deck-meta.json');
  if (metaFile) {
    try {
      const meta = JSON.parse(await metaFile.async('string'));
      theme = meta.theme || theme;
      themeOverride = meta.themeOverride || null;
      (meta.slides || []).forEach((m, i) => {
        const sl = slides[i];
        if (!sl) return;
        sl.transition = m.transition || null;
        sl.hidden = !!m.hidden;
        if (m.layout) sl.layout = m.layout;
        for (const a of m.anims || []) { const el = sl.elements.find((e) => e.id === a.id); if (!el) continue; if (a.anims) { el.anims = a.anims; delete el.anim; } else if (a.anim) { delete el.anims; el.anim = a.anim; } }
      });
    } catch { /* metadados inválidos: usa o que veio do XML */ }
  }
  return {
    deck: { size: { w: Math.round(W), h: Math.round(H) }, theme, themeOverride, slides, media },
    warnings: [...warnings],
  };
}
module.exports = { readPptx };
