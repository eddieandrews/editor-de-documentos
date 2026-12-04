// Lê o que o .xlsx guarda em xl/drawings: imagens, gráficos, formas e caixas de texto (o ExcelJS não expõe gráficos nem formas).
// Devolve, por nome de planilha, itens no formato da camada flutuante do editor, com âncora em células
// (a posição em pixels é calculada depois, com as larguras/alturas reais: placeItems).
const JSZip = require('jszip');
const { DOMParser } = require('@xmldom/xmldom');

const EMU = 9525; // EMU por pixel
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' };
const SCHEME = { accent1: 4, accent2: 5, accent3: 6, accent4: 7, accent5: 8, accent6: 9, dk1: 1, lt1: 0, dk2: 3, lt2: 2, tx1: 1, bg1: 0, tx2: 3, bg2: 2 };

const kids = (el, name) => (el ? Array.from(el.childNodes).filter((n) => n.nodeType === 1 && (!name || n.localName === name)) : []);
const kid = (el, name) => kids(el, name)[0] || null;
const all = (el, name) => (el ? Array.from(el.getElementsByTagNameNS('*', name)) : []);
const attrR = (el, n) => (el && (el.getAttributeNS(NS_R, n) || el.getAttribute(`r:${n}`))) || null;
const norm = (base, t) => {
  if (!t) return null;
  if (t.startsWith('/')) return t.slice(1);
  const parts = base.split('/'); parts.pop();
  for (const seg of t.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
  return parts.join('/');
};

async function readDrawings(buf, theme) {
  const out = {}; // nome da planilha -> [item]
  const warnings = [];
  let z;
  try { z = await JSZip.loadAsync(buf); } catch { return { out, warnings }; }
  const files = Object.keys(z.files);
  const find = (p) => z.file(p) || z.file(files.find((f) => f.toLowerCase() === String(p).toLowerCase()) || '');
  const parse = async (p) => { const f = find(p); return f ? new DOMParser().parseFromString(await f.async('string'), 'text/xml') : null; };
  const relsOf = async (part) => {
    const dir = part.split('/').slice(0, -1).join('/');
    const doc = await parse(`${dir}/_rels/${part.split('/').pop()}.rels`);
    const m = {};
    for (const r of all(doc, 'Relationship')) m[r.getAttribute('Id')] = { type: r.getAttribute('Type') || '', target: norm(`${part}`, r.getAttribute('Target')) };
    return m;
  };
  const wbx = await parse('xl/workbook.xml');
  if (!wbx) return { out, warnings };
  const wrels = await relsOf('xl/workbook.xml');
  const hex = (clr) => {
    if (!clr) return undefined;
    const rgb = kid(clr, 'srgbClr');
    if (rgb) return `#${rgb.getAttribute('val').toLowerCase()}`;
    const sc = kid(clr, 'schemeClr');
    if (sc) { const i = SCHEME[sc.getAttribute('val')]; if (i !== undefined && theme[i]) return `#${theme[i].toLowerCase()}`; }
    return undefined;
  };
  const fillOf = (spPr) => { const sf = kid(spPr, 'solidFill'); return sf ? hex(sf) : undefined; };
  const sheets = all(wbx, 'sheet');
  for (let i = 0; i < sheets.length; i++) {
    const se = sheets[i];
    const name = se.getAttribute('name');
    const sp = (wrels[attrR(se, 'id')] || {}).target || `xl/worksheets/sheet${i + 1}.xml`;
    const srels = await relsOf(sp);
    const dRel = Object.values(srels).find((r) => /\/drawing$/.test(r.type));
    if (!dRel) continue;
    const ddoc = await parse(dRel.target);
    if (!ddoc) continue;
    const drels = await relsOf(dRel.target);
    const items = [];
    for (const anchor of kids(ddoc.documentElement)) {
      const kind = anchor.localName;
      if (!/^(twoCellAnchor|oneCellAnchor|absoluteAnchor)$/.test(kind)) continue;
      const pt = (el) => (el ? { c: +(kid(el, 'col')?.textContent || 0), co: +(kid(el, 'colOff')?.textContent || 0) / EMU, r: +(kid(el, 'row')?.textContent || 0), ro: +(kid(el, 'rowOff')?.textContent || 0) / EMU } : null);
      const place = { from: pt(kid(anchor, 'from')), to: pt(kid(anchor, 'to')) };
      if (kind !== 'twoCellAnchor') {
        const e = kid(anchor, 'ext');
        if (e) place.ext = { w: +e.getAttribute('cx') / EMU, h: +e.getAttribute('cy') / EMU };
      }
      if (kind === 'absoluteAnchor') { const p = kid(anchor, 'pos'); if (p) place.abs = { x: +p.getAttribute('x') / EMU, y: +p.getAttribute('y') / EMU }; }
      const content = kids(anchor).find((n) => /^(pic|graphicFrame|sp|grpSp|cxnSp)$/.test(n.localName));
      if (!content) continue;
      let item = null;
      if (content.localName === 'pic') {
        const blip = all(content, 'blip')[0];
        const rel = blip && drels[attrR(blip, 'embed')];
        const media = rel && find(rel.target);
        const ext2 = rel && rel.target.split('.').pop().toLowerCase();
        if (media && MIME[ext2]) {
          const data = await media.async('base64');
          if (data.length < 12e6) item = { kind: 'image', png: `data:${MIME[ext2]};base64,${data}`, ext: ext2, alt: (all(content, 'cNvPr')[0] || { getAttribute: () => '' }).getAttribute('descr') || '' };
        } else if (rel) warnings.push(`Uma imagem em formato não suportado (${ext2}) foi ignorada.`);
      } else if (content.localName === 'graphicFrame') {
        const ch = all(content, 'chart')[0];
        const rel = ch && drels[attrR(ch, 'id')];
        if (rel) {
          const cdoc = await parse(rel.target);
          item = cdoc ? readChart(cdoc, hex) : null;
          if (!item) warnings.push('Um gráfico de tipo não suportado foi ignorado.');
        }
      } else if (content.localName === 'sp') {
        const spPr = kid(content, 'spPr');
        const tx = kid(content, 'txBody');
        const paras = kids(tx, 'p').map((p) => all(p, 't').map((t) => t.textContent).join(''));
        const text = paras.join('\n').replace(/\n+$/, '');
        const geom = all(spPr, 'prstGeom')[0];
        const ln = kid(spPr, 'ln');
        const run = all(tx, 'rPr')[0] || all(tx, 'defRPr')[0];
        const isBox = content.getElementsByTagNameNS('*', 'cNvSpPr')[0]?.getAttribute('txBox') === '1';
        if (text || fillOf(spPr) || ln) {
          item = {
            kind: 'shape', text, geom: geom ? geom.getAttribute('prst') : 'rect', box: isBox,
            fill: fillOf(spPr), line: ln && !kid(ln, 'noFill') ? (hex(kid(ln, 'solidFill')) || '#41719c') : undefined,
            color: run && kid(run, 'solidFill') ? hex(kid(run, 'solidFill')) : undefined,
            size: run && run.getAttribute('sz') ? +run.getAttribute('sz') / 100 : undefined, b: run && run.getAttribute('b') === '1' ? true : undefined,
            h: (all(tx, 'pPr')[0] || { getAttribute: () => '' }).getAttribute('algn') || undefined,
          };
        }
      }
      if (item) items.push({ ...item, place });
    }
    if (items.length) out[name] = items;
  }
  return { out, warnings };
}

// gráfico (DrawingML chart) -> definição do editor com séries e referências (resolvidas ao vivo no renderizador)
function readChart(doc, hex) {
  const plot = all(doc, 'plotArea')[0];
  if (!plot) return null;
  const typeEl = kids(plot).find((n) => /Chart$/.test(n.localName) && !/^(layout)$/.test(n.localName));
  if (!typeEl) return null;
  const tn = typeEl.localName.replace(/3D/, '');
  const dir = kid(typeEl, 'barDir')?.getAttribute('val');
  const type = { barChart: dir === 'bar' ? 'bar' : 'column', lineChart: 'line', pieChart: 'pie', ofPieChart: 'pie', doughnutChart: 'doughnut', areaChart: 'area', scatterChart: 'scatter', bubbleChart: 'scatter', radarChart: 'line', stockChart: 'line', surfaceChart: 'area' }[tn];
  if (!type) return null;
  const ref = (el) => {
    if (!el) return null;
    const r = kid(el, 'strRef') || kid(el, 'numRef') || kid(el, 'multiLvlStrRef');
    if (r) {
      const f = kid(r, 'f')?.textContent || '';
      const cache = kid(r, 'strCache') || kid(r, 'numCache') || kid(r, 'multiLvlStrCache');
      const pts = [];
      for (const p of all(cache, 'pt')) { if (p.parentNode !== cache && !(cache.localName === 'multiLvlStrCache')) continue; pts[+p.getAttribute('idx')] = kid(p, 'v')?.textContent ?? ''; }
      const n = +(kid(cache, 'ptCount')?.getAttribute('val') || pts.length);
      const arr = Array.from({ length: n }, (_, i) => (pts[i] === undefined ? null : pts[i]));
      return { f, cache: arr, num: !!kid(r, 'numRef') };
    }
    const lit = kid(el, 'numLit') || kid(el, 'strLit');
    if (lit) { const pts = []; for (const p of all(lit, 'pt')) pts[+p.getAttribute('idx')] = kid(p, 'v')?.textContent ?? ''; return { f: '', cache: Array.from(pts), num: !!kid(el, 'numLit') }; }
    return null;
  };
  const series = [];
  for (const ser of kids(typeEl, 'ser')) {
    const tx = ref(kid(ser, 'tx'));
    const cat = ref(kid(ser, 'cat') || kid(ser, 'xVal'));
    const val = ref(kid(ser, 'val') || kid(ser, 'yVal'));
    if (!val) continue;
    const spPr = kid(ser, 'spPr');
    const color = fillOf2(spPr, hex);
    series.push({ name: tx ? (tx.cache[0] ?? '') : '', nameRef: tx?.f || '', cat: cat && { f: cat.f, cache: cat.cache }, val: { f: val.f, cache: val.cache.map((v) => (v === null || v === '' || isNaN(+v) ? null : +v)) }, color });
  }
  if (!series.length) return null;
  const titleEl = kid(all(doc, 'chart')[0], 'title');
  const title = titleEl ? all(titleEl, 't').map((t) => t.textContent).join('') : '';
  const stacked = /stacked|percentStacked/i.test(kid(typeEl, 'grouping')?.getAttribute('val') || '');
  const legend = !!kid(all(doc, 'chart')[0], 'legend');
  return { kind: 'chart', type, title, series, legend, stacked };
}
function fillOf2(spPr, hex) {
  const sf = kid(spPr, 'solidFill');
  if (sf) return hex(sf);
  const ln = kid(spPr, 'ln');
  const lf = ln && kid(ln, 'solidFill');
  return lf ? hex(lf) : undefined;
}

// converte âncoras em x/y/w/h (px lógicos), usando as larguras de coluna e alturas de linha da planilha
function placeItems(s, items, idPrefix) {
  const colW = (c) => (s.hiddenCols?.includes(c) ? 0 : s.cols[c] ?? s.defW ?? 72);
  const rowH = (r) => (s.hiddenRows?.includes(r) ? 0 : s.rows[r] ?? s.defH ?? 20);
  const colX = (c) => { let x = 0; for (let i = 0; i < c; i++) x += colW(i); return x; };
  const rowY = (r) => { let y = 0; for (let i = 0; i < r; i++) y += rowH(i); return y; };
  return items.map((it, n) => {
    const p = it.place;
    let x; let y; let w; let h;
    if (p.from) {
      x = colX(p.from.c) + p.from.co; y = rowY(p.from.r) + p.from.ro;
      if (p.to) { w = colX(p.to.c) + p.to.co - x; h = rowY(p.to.r) + p.to.ro - y; }
      else if (p.ext) { w = p.ext.w; h = p.ext.h; }
    } else if (p.abs) { x = p.abs.x; y = p.abs.y; w = p.ext?.w; h = p.ext?.h; }
    const def = { ...it };
    delete def.place;
    const dflt = it.kind === 'chart' ? { w: 480, h: 290 } : { w: 120, h: 60 };
    return { id: `${idPrefix}${n}`, ...def, x: Math.max(0, Math.round(x || 0)), y: Math.max(0, Math.round(y || 0)), w: Math.max(10, Math.round(w > 4 ? w : dflt.w)), h: Math.max(10, Math.round(h > 4 ? h : dflt.h)) };
  });
}

module.exports = { readDrawings, placeItems, readChart };

// ---------- gravar: gráficos e formas como DrawingML (o ExcelJS não escreve) ----------
const xe = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colL = (c) => { let s = ''; c++; while (c > 0) { const r = (c - 1) % 26; s = String.fromCharCode(65 + r) + s; c = Math.floor((c - 1) / 26); } return s; };
const qs = (n) => `'${String(n).replace(/'/g, "''")}'`;
function chartXml(def, sheetName, cells) {
  let series = [];
  if (def.series?.length && def.range === def.seriesRange) series = def.series;
  else if (def.range) {
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(def.range);
    if (m) {
      const ci = (s) => [...s].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const c1 = ci(m[1]); const c2 = ci(m[3]); const r1 = +m[2]; const r2 = +m[4];
      const nm = qs(sheetName);
      for (let c = c1 + 1; c <= c2; c++) series.push({ name: '', nameRef: `${nm}!$${colL(c)}$${r1}`, cat: { f: `${nm}!$${colL(c1)}$${r1 + 1}:$${colL(c1)}$${r2}` }, val: { f: `${nm}!$${colL(c)}$${r1 + 1}:$${colL(c)}$${r2}` } });
    }
  }
  void cells;
  if (!series.length) return null;
  const ref = (f, cache, num) => {
    if (!f) return '';
    const pts = cache ? `<c:${num ? 'numCache' : 'strCache'}>${num ? '<c:formatCode>General</c:formatCode>' : ''}<c:ptCount val="${cache.length}"/>${cache.map((v, i) => (v === null || v === undefined ? '' : `<c:pt idx="${i}"><c:v>${xe(v)}</c:v></c:pt>`)).join('')}</c:${num ? 'numCache' : 'strCache'}>` : '';
    return `<c:${num ? 'numRef' : 'strRef'}><c:f>${xe(f)}</c:f>${pts}</c:${num ? 'numRef' : 'strRef'}>`;
  };
  const sers = series.map((s, i) => {
    const color = s.color ? `<c:spPr><a:solidFill><a:srgbClr val="${s.color.slice(1)}"/></a:solidFill></c:spPr>` : '';
    const tx = s.nameRef ? `<c:tx>${ref(s.nameRef, s.name ? [s.name] : null, false)}</c:tx>` : s.name ? `<c:tx><c:v>${xe(s.name)}</c:v></c:tx>` : '';
    const cat = s.cat?.f ? `<c:${def.type === 'scatter' ? 'xVal' : 'cat'}>${ref(s.cat.f, s.cat.cache, def.type === 'scatter')}</c:${def.type === 'scatter' ? 'xVal' : 'cat'}>` : '';
    const val = `<c:${def.type === 'scatter' ? 'yVal' : 'val'}>${ref(s.val.f, s.val.cache, true)}</c:${def.type === 'scatter' ? 'yVal' : 'val'}>`;
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}${color}${cat}${val}</c:ser>`;
  }).join('');
  const ax = '<c:axId val="111"/><c:axId val="222"/>';
  let plot;
  const t = def.type;
  if (t === 'pie') plot = `<c:pieChart><c:varyColors val="1"/>${sers}</c:pieChart>`;
  else if (t === 'doughnut') plot = `<c:doughnutChart><c:varyColors val="1"/>${sers}<c:holeSize val="50"/></c:doughnutChart>`;
  else if (t === 'line') plot = `<c:lineChart><c:grouping val="standard"/>${sers}<c:marker val="1"/>${ax}</c:lineChart>`;
  else if (t === 'area') plot = `<c:areaChart><c:grouping val="standard"/>${sers}${ax}</c:areaChart>`;
  else if (t === 'scatter') plot = `<c:scatterChart><c:scatterStyle val="lineMarker"/>${sers}${ax}</c:scatterChart>`;
  else plot = `<c:barChart><c:barDir val="${t === 'bar' ? 'bar' : 'col'}"/><c:grouping val="${def.stacked ? 'stacked' : 'clustered'}"/>${sers}${def.stacked ? '<c:overlap val="100"/>' : ''}${ax}</c:barChart>`;
  const axes = /pie|doughnut/.test(t) ? '' : `<c:${t === 'scatter' ? 'valAx' : 'catAx'}><c:axId val="111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${t === 'bar' ? 'l' : 'b'}"/><c:crossAx val="222"/></c:${t === 'scatter' ? 'valAx' : 'catAx'}><c:valAx><c:axId val="222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${t === 'bar' ? 'b' : 'l'}"/><c:crossAx val="111"/></c:valAx>`;
  const title = def.title ? `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>${xe(def.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>` : '<c:autoTitleDeleted val="1"/>';
  const legend = (def.legend === undefined ? series.length > 1 || /pie|doughnut/.test(t) : def.legend) ? '<c:legend><c:legendPos val="b"/></c:legend>' : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:chart>${title}<c:plotArea><c:layout/>${plot}${axes}</c:plotArea>${legend}<c:plotVisOnly val="1"/></c:chart></c:chartSpace>`;
}
function shapeXml(def, id) {
  const fill = def.fill ? `<a:solidFill><a:srgbClr val="${def.fill.slice(1)}"/></a:solidFill>` : '<a:noFill/>';
  const ln = def.line ? `<a:ln><a:solidFill><a:srgbClr val="${def.line.slice(1)}"/></a:solidFill></a:ln>` : '<a:ln><a:noFill/></a:ln>';
  const rp = `<a:rPr lang="pt-BR" sz="${Math.round((def.size || 11) * 100)}"${def.b ? ' b="1"' : ''}>${def.color ? `<a:solidFill><a:srgbClr val="${def.color.slice(1)}"/></a:solidFill>` : ''}</a:rPr>`;
  const paras = String(def.text || '').split('\n').map((l) => `<a:p><a:r>${rp}<a:t>${xe(l)}</a:t></a:r></a:p>`).join('');
  return `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${id}" name="Forma ${id}"/><xdr:cNvSpPr${def.box ? ' txBox="1"' : ''}/></xdr:nvSpPr><xdr:spPr><a:prstGeom prst="${xe(def.geom || 'rect')}"><a:avLst/></a:prstGeom>${fill}${ln}</xdr:spPr><xdr:txBody><a:bodyPr wrap="square" anchor="ctr"/><a:lstStyle/>${paras}</xdr:txBody></xdr:sp>`;
}
// acrescenta gráficos e formas ao .xlsx já gravado pelo ExcelJS
async function injectDrawings(buf, model, at) {
  const items = model.sheets.map((s) => (s.charts || []).filter((c) => c.kind === 'chart' || c.kind === 'shape'));
  if (!items.some((l) => l.length)) return buf;
  const z = await JSZip.loadAsync(buf);
  let ct = await z.file('[Content_Types].xml').async('string');
  let chartN = 0; let drawN = Object.keys(z.files).filter((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f)).length;
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  for (let i = 0; i < model.sheets.length; i++) {
    const list = items[i];
    if (!list.length) continue;
    const s = model.sheets[i];
    const sp = `xl/worksheets/sheet${i + 1}.xml`;
    const rp = `xl/worksheets/_rels/sheet${i + 1}.xml.rels`;
    if (!z.file(sp)) continue;
    let rels = z.file(rp) ? await z.file(rp).async('string') : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    let dTarget; let dPath;
    const dm = /Target="\.\.\/drawings\/(drawing\d+\.xml)"/.exec(rels);
    if (dm) { dPath = `xl/drawings/${dm[1]}`; } else {
      drawN++; dPath = `xl/drawings/drawing${drawN}.xml`;
      dTarget = `../drawings/drawing${drawN}.xml`;
      rels = rels.replace('</Relationships>', `<Relationship Id="rIdDrw1" Type="${R}/drawing" Target="${dTarget}"/></Relationships>`);
      let sx = await z.file(sp).async('string');
      if (!/xmlns:r=/.test(sx)) sx = sx.replace('<worksheet ', `<worksheet xmlns:r="${R}" `);
      const tag = '<drawing r:id="rIdDrw1"/>';
      sx = /<legacyDrawing|<tableParts/.test(sx) ? sx.replace(/<legacyDrawing|<tableParts/, (m) => tag + m) : sx.replace('</worksheet>', `${tag}</worksheet>`);
      z.file(sp, sx);
      z.file(dPath, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"></xdr:wsDr>');
      ct = ct.replace('</Types>', `<Override PartName="/${dPath}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
    }
    const drp = dPath.replace('drawings/', 'drawings/_rels/') + '.rels';
    let drels = z.file(drp) ? await z.file(drp).async('string') : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    let d = await z.file(dPath).async('string');
    if (!/xmlns:a=/.test(d)) d = d.replace('<xdr:wsDr ', '<xdr:wsDr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ');
    let add = '';
    let n = 0;
    for (const def of list) {
      n++;
      const col = at.col(s, def.x); const row = at.row(s, def.y);
      const from = `<xdr:from><xdr:col>${Math.floor(col)}</xdr:col><xdr:colOff>${Math.round((col % 1) * (s.cols?.[Math.floor(col)] ?? s.defW ?? 72) * 9525)}</xdr:colOff><xdr:row>${Math.floor(row)}</xdr:row><xdr:rowOff>${Math.round((row % 1) * (s.rows?.[Math.floor(row)] ?? s.defH ?? 20) * 9525)}</xdr:rowOff></xdr:from>`;
      const ext = `<xdr:ext cx="${Math.round(def.w * 9525)}" cy="${Math.round(def.h * 9525)}"/>`;
      let body;
      if (def.kind === 'shape') body = shapeXml(def, 2000 + n);
      else {
        const cx = chartXml(def, model.sheets[def.sheet ?? i].name, null);
        if (!cx) continue;
        chartN++;
        while (z.file(`xl/charts/chart${chartN}.xml`)) chartN++;
        z.file(`xl/charts/chart${chartN}.xml`, cx);
        ct = ct.replace('</Types>', `<Override PartName="/xl/charts/chart${chartN}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
        const rid = `rIdCh${chartN}`;
        drels = drels.replace('</Relationships>', `<Relationship Id="${rid}" Type="${R}/chart" Target="../charts/chart${chartN}.xml"/></Relationships>`);
        body = `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${2000 + n}" name="Gráfico ${n}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${R}" r:id="${rid}"/></a:graphicData></a:graphic></xdr:graphicFrame>`;
      }
      add += `<xdr:oneCellAnchor>${from}${ext}${body}<xdr:clientData/></xdr:oneCellAnchor>`;
    }
    z.file(dPath, d.replace('</xdr:wsDr>', `${add}</xdr:wsDr>`));
    z.file(drp, drels);
    z.file(rp, rels);
  }
  z.file('[Content_Types].xml', ct);
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
module.exports.injectDrawings = injectDrawings;
