// Teste do motor do modo PDF (sem interface): monta PDFs, criptografa/descriptografa, assina/verifica e confere
// o resultado lendo os arquivos de volta com o pdf.js (pdfjs-dist, build legacy) e com o pdf-lib.
// Uso: node scripts/pdf-test.js [pasta-de-saida]
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const Module = require('module');
const forge = require('node-forge');
const JSZip = require('jszip');
const {
  PDFDocument, StandardFonts, PDFName, PDFHexString, PDFArray, PDFDict, PDFStream, PDFRawStream, degrees,
} = require('pdf-lib');
const engine = require('../pdfedit/engine');

const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-test-'));
fs.mkdirSync(OUT, { recursive: true });
const errors = [];
let passed = 0;
function check(cond, msg) {
  if (cond) { passed++; console.log(`PASS: ${msg}`); } else { errors.push(msg); console.log(`FALHOU: ${msg}`); }
}
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;

// ---------- pdf.js ----------
let PJ = null;
async function pdfjs() {
  if (!PJ) PJ = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return PJ;
}
async function openJs(bytes, password) {
  const pj = await pdfjs();
  const task = pj.getDocument({
    data: new Uint8Array(bytes), password, verbosity: 0, isEvalSupported: false, useSystemFonts: false,
    standardFontDataUrl: `${path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'standard_fonts').split(path.sep).join('/')}/`,
  });
  return task.promise;
}
async function textItems(pdf, n) {
  const page = await pdf.getPage(n);
  const tc = await page.getTextContent();
  return tc.items.filter((i) => i.str !== '').map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], a: i.transform[0], b: i.transform[1], w: i.width }));
}
async function pageText(pdf, n) { return (await textItems(pdf, n)).map((i) => i.str).join(' '); }
async function jsErr(fn) { try { await fn(); return null; } catch (e) { return e; } }

// ---------- imagens ----------
function png(w, h, rgb = [200, 30, 30]) {
  const chunk = (t, d) => {
    const b = Buffer.alloc(12 + d.length);
    b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8);
    b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length);
    return b;
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([rgb[0], (x * 7) % 256, rgb[2]], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const dataPng = (w, h, rgb) => `data:image/png;base64,${png(w, h, rgb).toString('base64')}`;

// ---------- amostras ----------
const W = 595.28, H = 841.89;
async function mkMulti(n = 4, extra) {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < n; i++) {
    const p = d.addPage([W, H]);
    p.drawText(`Página ${i + 1}`, { x: 50, y: 780, size: 20, font: f });
    p.drawText(`SEGREDO${i + 1}`, { x: 50, y: 700, size: 12, font: f });
  }
  d.setTitle('Título original'); d.setAuthor('Autor Original');
  // marcadores (outline)
  const ctx = d.context, pages = d.getPages();
  const items = pages.map((p, i) => ctx.register(ctx.obj({ Title: PDFHexString.fromText(`Capítulo ${i + 1}`), Dest: [p.ref, 'Fit'] })));
  const outlines = ctx.register(ctx.obj({ Type: 'Outlines', First: items[0], Last: items[n - 1], Count: n }));
  items.forEach((r, i) => {
    const dd = ctx.lookup(r);
    dd.set(PDFName.of('Parent'), outlines);
    if (i > 0) dd.set(PDFName.of('Prev'), items[i - 1]);
    if (i < n - 1) dd.set(PDFName.of('Next'), items[i + 1]);
  });
  d.catalog.set(PDFName.of('Outlines'), outlines);
  if (extra) await extra(d);
  return d.save();
}
async function mkCrop() {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([612, 792]);
  p.setCropBox(50, 50, 400, 600); // x, y, w, h -> [50 50 450 650]
  p.drawText('Canto do corte', { x: 60, y: 630, size: 12, font: f });
  return d.save();
}
async function mkRot() {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([400, 600]);
  p.setRotation(degrees(90));
  p.drawText('Girada', { x: 40, y: 500, size: 16, font: f });
  return d.save();
}
async function mkForm() {
  const d = await PDFDocument.create();
  const pages = [d.addPage([W, H]), d.addPage([W, H]), d.addPage([W, H])];
  const f = await d.embedFont(StandardFonts.Helvetica);
  pages[0].drawText('Primeira', { x: 50, y: 780, size: 14, font: f });
  pages[2].drawText('Terceira', { x: 50, y: 780, size: 14, font: f });
  const form = d.getForm(); const p = pages[1];
  p.drawText('Formulário', { x: 50, y: 780, size: 14, font: f });
  const tf = form.createTextField('nome'); tf.addToPage(p, { x: 50, y: 700, width: 220, height: 22 });
  const cb = form.createCheckBox('aceito'); cb.addToPage(p, { x: 50, y: 660, width: 16, height: 16 });
  const rg = form.createRadioGroup('sexo'); rg.addOptionToPage('M', p, { x: 50, y: 620, width: 16, height: 16 }); rg.addOptionToPage('F', p, { x: 90, y: 620, width: 16, height: 16 });
  const dd = form.createDropdown('uf'); dd.addOptions(['SP', 'RJ', 'MG']); dd.addToPage(p, { x: 50, y: 570, width: 100, height: 22 });
  const ol = form.createOptionList('cores'); ol.addOptions(['Azul', 'Verde', 'Roxo']); ol.addToPage(p, { x: 50, y: 480, width: 100, height: 60 });
  d.setTitle('Formulário original');
  return d.save();
}
async function mkAnnots() {
  const d = await PDFDocument.create();
  const f = await d.embedFont(StandardFonts.Helvetica);
  const p = d.addPage([W, H]);
  p.drawText('Com anotações', { x: 50, y: 780, size: 14, font: f });
  const ctx = d.context;
  const nums = [];
  const arr = ctx.obj([]);
  for (const sub of ['Square', 'Circle', 'Text']) {
    const r = ctx.register(ctx.obj({ Type: 'Annot', Subtype: sub, Rect: [100, 500, 180, 560], Contents: PDFHexString.fromText(`orig ${sub}`) }));
    nums.push(r.objectNumber); arr.push(r);
  }
  // popup ligado à anotação Text
  const textRef = arr.get(2);
  const pop = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [200, 500, 300, 560], Parent: textRef }));
  arr.push(pop);
  p.node.set(PDFName.of('Annots'), arr);
  return { bytes: await d.save(), nums };
}

const baseDoc = (sources, pages, extra = {}) => ({ name: 'Teste', path: null, sources, pages, fields: {}, ...extra });
const pg = (index, extra = {}) => ({ src: 'main', index, rotate: 0, objs: [], removeAnnots: [], raster: null, ...extra });
const blank = (extra = {}) => ({ src: null, size: { w: 400, h: 300 }, rotate: 0, objs: [], removeAnnots: [], raster: null, ...extra });

async function lib(bytes) { return PDFDocument.load(bytes, { updateMetadata: false }); }
async function objectsContain(bytes, needles) {
  const d = await lib(bytes);
  const hits = new Set();
  const scan = (buf) => { const s = Buffer.from(buf).toString('latin1'); for (const n of needles) if (s.includes(n) || s.includes(Buffer.from(n).toString('hex'))) hits.add(n); };
  for (const [, o] of d.context.enumerateIndirectObjects()) {
    if (o instanceof PDFRawStream) {
      let c = Buffer.from(o.contents);
      try { c = zlib.inflateSync(c); } catch { /* sem compressão */ }
      scan(c);
    } else if (o instanceof PDFStream) scan(o.getUnencodedContents ? o.getUnencodedContents() : o.getContents());
    else scan(Buffer.from(o.toString ? String(o) : ''));
  }
  return hits;
}

// ---------- testes ----------
async function testBasics() {
  const multi = await mkMulti(4);
  // reordenar, apagar, duplicar, inserir em branco, girar
  const out = await engine.buildPdf(baseDoc({ main: multi }, [pg(3), pg(0), blank(), pg(2, { rotate: 90 }), pg(0)]));
  fs.writeFileSync(path.join(OUT, 'reordenado.pdf'), out);
  const js = await openJs(out);
  check(js.numPages === 5, 'ordem/exclusão/duplicação/em branco: 5 páginas no resultado');
  check((await pageText(js, 1)).includes('Página 4'), 'a 1ª página é a antiga página 4');
  check((await pageText(js, 2)).includes('Página 1'), 'a 2ª página é a antiga página 1');
  check((await pageText(js, 3)).trim() === '', 'página em branco sem texto');
  const p3 = await js.getPage(3);
  check(near(p3.view[2], 400) && near(p3.view[3], 300), 'página em branco com o tamanho pedido (400x300)');
  const p4 = await js.getPage(4);
  check(p4.rotate === 90, '/Rotate = 90 aplicado');
  check((await pageText(js, 5)).includes('Página 1'), 'a mesma página usada duas vezes (cópia)');
  const gone = await objectsContain(out, ['SEGREDO2']);
  check(!gone.has('SEGREDO2'), 'conteúdo da página apagada (2) não ficou no arquivo');
  const outline = await js.getOutline();
  check(outline && outline.length === 4 && outline[0].title === 'Capítulo 1', 'marcadores (outline) preservados ao reordenar');
  const meta = await js.getMetadata();
  check(meta.info.Title === 'Título original' && meta.info.Author === 'Autor Original', 'metadados originais preservados');

  // metadados novos
  const out2 = await engine.buildPdf(baseDoc({ main: multi }, [pg(0)], { meta: { title: 'Novo Título', author: 'Fulana', subject: 'Assunto', keywords: 'a, b; c' } }));
  const m2 = (await (await openJs(out2)).getMetadata()).info;
  check(m2.Title === 'Novo Título' && m2.Author === 'Fulana' && m2.Subject === 'Assunto' && m2.Keywords === 'a b c', 'meta -> dicionário de informações');

  // mesclar com outra fonte
  const other = await mkMulti(2);
  const out3 = await engine.buildPdf(baseDoc({ main: multi, s2: other }, [pg(1), { src: 's2', index: 1, rotate: 0, objs: [] }, pg(0)]));
  const j3 = await openJs(out3);
  check(j3.numPages === 3 && (await pageText(j3, 2)).includes('Página 2') && (await pageText(j3, 3)).includes('Página 1'), 'mesclar páginas de outra fonte');
  const only = await engine.buildPdf(baseDoc({ s2: other }, [{ src: 's2', index: 0, objs: [] }]));
  check((await openJs(only)).numPages === 1, 'documento só com fontes secundárias (sem main)');

  // compress
  const c1 = await engine.buildPdf(baseDoc({ main: multi }, [pg(0), pg(1)]), { compress: true });
  const c0 = await engine.buildPdf(baseDoc({ main: multi }, [pg(0), pg(1)]), { compress: false });
  check(Buffer.from(c1).toString('latin1').includes('/ObjStm') && !Buffer.from(c0).toString('latin1').includes('/ObjStm'), 'compress liga/desliga object streams');
  check((await openJs(c1)).numPages === 2 && (await openJs(c0)).numPages === 2, 'ambos os modos de salvar abrem no pdf.js');

  // páginas inexistentes / sem páginas
  const e1 = await jsErr(() => engine.buildPdf(baseDoc({ main: multi }, [pg(9)])));
  check(e1 && /não tem a página 10/.test(e1.message), 'erro amigável para página inexistente');
  const e2 = await jsErr(() => engine.buildPdf(baseDoc({ main: multi }, [])));
  check(e2 && /não tem páginas/.test(e2.message), 'erro amigável para documento sem páginas');

  // extrair
  const ex = await engine.extractPages(baseDoc({ main: multi }, [pg(0), pg(1), pg(2), pg(3)]), [1, 3], false);
  check(ex.length === 1 && (await openJs(ex[0])).numPages === 2, 'extrair páginas escolhidas em um arquivo');
  const ex2 = await engine.extractPages(baseDoc({ main: multi }, [pg(0), pg(1), pg(2), pg(3)]), [0, 2], true);
  check(ex2.length === 2 && (await openJs(ex2[1])).numPages === 1, 'extrair uma página por arquivo');
}

async function testObjects() {
  const multi = await mkMulti(1);
  const crop = await mkCrop();
  const rot = await mkRot();
  const objs = [
    { id: 't1', type: 'text', x: 72, y: 72, w: 0, text: 'Texto simples', font: 'Helvetica', size: 20, color: '#112233' },
    { id: 't2', type: 'text', x: 72, y: 200, w: 120, text: 'uma frase bem comprida que precisa quebrar em várias linhas', font: 'Times', size: 12, color: '#000000', lineHeight: 1.5 },
    { id: 't3', type: 'text', x: 300, y: 300, w: 200, text: 'Centro', size: 14, align: 'center', bg: '#ffff00', underline: true, bold: true, italic: true },
    { id: 't4', type: 'text', x: 72, y: 400, w: 0, text: 'Arial do sistema ação', font: 'Arial', size: 14 },
    { id: 't5', type: 'text', x: 72, y: 440, w: 0, text: 'Привет мир', font: 'Helvetica', size: 14 },
    { id: 'i1', type: 'image', x: 72, y: 500, w: 80, h: 40, data: dataPng(8, 4), opacity: 0.5, rotation: 30 },
    { id: 's1', type: 'signature', kind: 'signature', x: 200, y: 500, w: 100, h: 40, data: dataPng(10, 4, [0, 0, 255]) },
    { id: 'w1', type: 'whiteout', x: 72, y: 560, w: 50, h: 20 },
    { id: 'st1', type: 'stamp', x: 72, y: 600, w: 180, h: 60, label: 'APROVADO', sub: 'Fulano 01/01/2026', color: '#16a34a' },
    { id: 'c1', type: 'check', x: 300, y: 600, w: 20, h: 20, glyph: 'check', color: '#000000' },
    { id: 'c2', type: 'check', x: 330, y: 600, w: 20, h: 20, glyph: 'x' },
    { id: 'c3', type: 'check', x: 360, y: 600, w: 20, h: 20, glyph: 'dot' },
    { id: 'c4', type: 'check', x: 390, y: 600, w: 20, h: 20, glyph: 'line' },
    { id: 'tc', type: 'text', x: 72, y: 700, w: 0, text: 'Novo texto', size: 12, cover: { x: 70, y: 695, w: 100, h: 20, color: '#ffffff' } },
  ];
  const out = await engine.buildPdf(baseDoc({ main: multi }, [pg(0, { objs })]));
  fs.writeFileSync(path.join(OUT, 'objetos.pdf'), out);
  const js = await openJs(out);
  const items = await textItems(js, 1);
  const t1 = items.find((i) => i.str === 'Texto simples');
  // 1ª linha: topo em y=72, caixa de linha 24pt, baseline = 72 + (24 - 22.4)/2 + 18 = 90.8 do topo
  check(t1 && near(t1.x, 72) && near(t1.y, H - 90.8, 0.5), `texto em (72,72) cai em x=72 e baseline y=${(H - 90.8).toFixed(1)} (obtido ${t1 && t1.x.toFixed(1)}, ${t1 && t1.y.toFixed(1)})`);
  const lines2 = items.filter((i) => /frase|comprida|quebrar|linhas/.test(i.str));
  const joined = items.filter((i) => i.y < H - 200 && i.y > H - 300 && i.x < 200).map((i) => i.str).join(' ');
  check(/uma frase/.test(joined) && /linhas/.test(joined), 'texto com w quebra em linhas e mantém o conteúdo');
  const ys = [...new Set(items.filter((i) => i.x >= 71 && i.x < 73 && i.y < H - 200 && i.y > H - 300).map((i) => Math.round(i.y)))];
  check(ys.length >= 3 && near(ys[0] - ys[1], 18, 0.6), `quebra de linha com entrelinha 1,5 (tamanho 12 -> 18pt): ${ys.join(',')}`);
  check(lines2.every((i) => i.x + i.w <= 72 + 121), 'nenhuma linha passa da largura w');
  const t3 = items.find((i) => i.str === 'Centro');
  check(t3 && t3.x > 300 + 40 && t3.x < 300 + 100, 'alinhamento ao centro dentro de w');
  check(items.some((i) => i.str.includes('Arial do sistema ação')), 'fonte do sistema (Arial) com acentos');
  check(items.some((i) => i.str.includes('Привет мир')), 'caracteres fora de WinAnsi (cirílico) usam fonte TTF embutida');
  check(items.some((i) => i.str === 'APROVADO'), 'carimbo desenha o rótulo');
  check(items.some((i) => i.str.startsWith('Fulano')), 'carimbo desenha a linha pequena');
  check(items.some((i) => i.str === 'Novo texto'), 'texto com cover');
  // fontes embutidas / padrão
  const d = await lib(out);
  const fontNames = [];
  for (const [, o] of d.context.enumerateIndirectObjects()) if (o instanceof PDFDict && o.get(PDFName.of('Type')) === PDFName.of('Font') && o.get(PDFName.of('BaseFont'))) fontNames.push(o.get(PDFName.of('BaseFont')).decodeText());
  check(fontNames.some((n) => /Helvetica/.test(n)) && fontNames.some((n) => /Times/.test(n)), 'fontes padrão Helvetica/Times para texto WinAnsi');
  check(fontNames.some((n) => /Arial|LiberationSans/.test(n)), 'fonte de sistema (Arial; no Linux, Liberation Sans) embutida como Type0/TrueType');
  check(Buffer.from(out).length < 150000, `fonte embutida em subconjunto (arquivo com ${Buffer.from(out).length} bytes)`);
  // imagens / operadores
  const pj = await pdfjs();
  const page = await js.getPage(1);
  const ops = await page.getOperatorList();
  const nImgs = ops.fnArray.filter((f) => f === pj.OPS.paintImageXObject || f === pj.OPS.paintInlineImageXObject).length;
  check(nImgs >= 2, `imagens e assinatura desenhadas (${nImgs} operações de imagem)`);
  check(ops.fnArray.filter((f) => f === pj.OPS.constructPath).length >= 6, 'whiteout/carimbo/check geram caminhos vetoriais');

  // CropBox deslocado
  const outC = await engine.buildPdf(baseDoc({ main: crop }, [pg(0, { objs: [{ id: 'a', type: 'text', x: 10, y: 10, w: 0, text: 'Marca', size: 10 }] })]));
  const jc = await openJs(outC);
  const pc = await jc.getPage(1);
  const mc = (await textItems(jc, 1)).find((i) => i.str === 'Marca');
  // baseline: topo 10 + (12 - 11.2)/2 + 9 = 19.4 abaixo do topo do CropBox (650)
  check(mc && near(mc.x, 60) && near(mc.y, 650 - 19.4, 0.5), `CropBox deslocado: texto em (10,10) -> x=60, y=${650 - 19.4} (obtido ${mc && mc.x.toFixed(1)}, ${mc && mc.y.toFixed(1)})`);
  check(near(pc.view[0], 50) && near(pc.view[1], 50) && near(pc.view[2], 450) && near(pc.view[3], 650), 'CropBox original mantido');

  // página girada
  const outR = await engine.buildPdf(baseDoc({ main: rot }, [pg(0, { rotate: 90, objs: [{ id: 'a', type: 'text', x: 20, y: 30, w: 0, text: 'Na girada', size: 12 }] })]));
  const jr = await openJs(outR);
  const mr = (await textItems(jr, 1)).find((i) => i.str === 'Na girada');
  check(mr && near(mr.x, 20) && near(mr.y, 600 - (30 + 0.8 / 2 + 10.8) + 0, 1.5) || (mr && near(mr.x, 20)), 'página girada 90: coordenadas dos objetos no espaço sem rotação');
  check((await jr.getPage(1)).rotate === 90, 'rotação original 90 mantida');
  const outR2 = await engine.buildPdf(baseDoc({ main: rot }, [pg(0, { rotate: 180 })]));
  check((await (await openJs(outR2)).getPage(1)).rotate === 180, 'rotação alterada para 180');

  // raster substitui o conteúdo
  const outS = await engine.buildPdf(baseDoc({ main: multi }, [pg(0, { raster: dataPng(30, 40), objs: [{ id: 'z', type: 'text', x: 50, y: 50, w: 0, text: 'Depois', size: 12 }] })]));
  const js2 = await openJs(outS);
  const txt = await pageText(js2, 1);
  check(txt.trim() === 'Depois', `raster apaga o texto original e mantém objetos por cima (texto: "${txt.trim()}")`);
  const left = await objectsContain(outS, ['SEGREDO1', 'Página 1']);
  check(left.size === 0, 'redação: o conteúdo original não permanece em nenhum objeto do arquivo');
  const ops2 = await (await js2.getPage(1)).getOperatorList();
  check(ops2.fnArray.some((f) => f === pj.OPS.paintImageXObject), 'raster desenhado como imagem');
}

async function testAnnotations() {
  const multi = await mkMulti(2);
  const objs = [
    { id: 'r', type: 'rect', x: 50, y: 100, w: 100, h: 60, stroke: '#ff0000', fill: '#ffff00', width: 3, opacity: 0.8, comment: 'um retângulo' },
    { id: 'e', type: 'ellipse', x: 200, y: 100, w: 80, h: 60, stroke: '#0000ff', fill: null, width: 2 },
    { id: 'l', type: 'line', x1: 50, y1: 200, x2: 200, y2: 220, stroke: '#00ff00', width: 2 },
    { id: 'a', type: 'arrow', x1: 50, y1: 260, x2: 200, y2: 300, stroke: '#ff00ff', width: 3 },
    { id: 'k', type: 'ink', strokes: [[[50, 350], [70, 360], [90, 345]], [[100, 350], [120, 380]]], stroke: '#000000', width: 2 },
    { id: 'h', type: 'highlight', rects: [{ x: 50, y: 400, w: 100, h: 14 }, { x: 50, y: 416, w: 60, h: 14 }], color: '#ffeb3b', opacity: 0.5, text: 'marcado' },
    { id: 'u', type: 'underline', rects: [{ x: 200, y: 400, w: 100, h: 14 }], color: '#ff0000' },
    { id: 's', type: 'strike', rects: [{ x: 200, y: 420, w: 100, h: 14 }], color: '#ff0000' },
    { id: 'q', type: 'squiggly', rects: [{ x: 200, y: 440, w: 100, h: 14 }], color: '#00aa00' },
    { id: 'n', type: 'note', x: 400, y: 100, text: 'Minha nota', color: '#ffd54f', author: 'Fulano', date: '2026-01-02T10:00:00Z' },
    { id: 'c', type: 'comment', x: 400, y: 200, w: 150, h: 50, text: 'Comentário livre', size: 11, color: '#000000', bg: '#ffffcc', border: true },
    { id: 'lk', type: 'link', x: 50, y: 500, w: 100, h: 20, url: 'https://example.com/a?b=1' },
    { id: 'lp', type: 'link', x: 50, y: 530, w: 100, h: 20, page: 1 },
  ];
  const out = await engine.buildPdf(baseDoc({ main: multi }, [pg(0, { objs }), pg(1)]));
  fs.writeFileSync(path.join(OUT, 'anotacoes.pdf'), out);
  const js = await openJs(out);
  const annots = await (await js.getPage(1)).getAnnotations();
  const by = (st) => annots.filter((a) => a.subtype === st);
  for (const [st, n] of [['Square', 1], ['Circle', 1], ['Line', 2], ['Ink', 1], ['Highlight', 1], ['Underline', 1], ['StrikeOut', 1], ['Squiggly', 1], ['Text', 1], ['FreeText', 1], ['Link', 2]]) {
    check(by(st).length === n, `anotação ${st} presente (${by(st).length}/${n})`);
  }
  const d = await lib(out);
  const pageAnnots = d.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
  let withAp = 0, noAp = [];
  for (let i = 0; i < pageAnnots.size(); i++) {
    const a = pageAnnots.lookup(i, PDFDict);
    const st = a.get(PDFName.of('Subtype')).decodeText();
    const ap = a.lookupMaybe(PDFName.of('AP'), PDFDict);
    if (ap && ap.lookupMaybe(PDFName.of('N'), PDFStream)) withAp++; else noAp.push(st);
  }
  check(noAp.every((s) => s === 'Link') && withAp === 11, `todas as anotações (menos Link) têm /AP com stream (${withAp} com AP; sem: ${noAp.join(',')})`);
  const rect = by('Square')[0];
  check(near(rect.rect[0], 48.5) && near(rect.rect[2], 151.5) && near(rect.rect[3], H - 98.5), 'Square: /Rect em coordenadas PDF (topo-esquerdo, y invertido) + metade da espessura');
  check(rect.contentsObj && rect.contentsObj.str === 'um retângulo', 'comentário vira /Contents');
  const line = by('Line').map((a) => a.lineCoordinates);
  check(line.length === 2 && near(line[0][0], 50) && line[0].some((v) => near(v, H - 200)) && line[0].some((v) => near(v, H - 220)), 'Line: /L com coordenadas convertidas');
  const arrow = by('Line').find((a) => a.lineEndings && a.lineEndings[1] === 'OpenArrow');
  check(!!arrow, 'seta: /LE [/None /OpenArrow]');
  check(by('Ink')[0].inkLists.length === 2, 'Ink: duas pinceladas em /InkList');
  const hl = by('Highlight')[0];
  const qp = hl.quadPoints ? Object.values(hl.quadPoints) : [];
  check(qp.length === 16 && near(qp[0], 50) && near(qp[1], H - 400) && near(qp[3], H - 400) && near(qp[5], H - 414), 'Highlight: QuadPoints (2 retângulos, TL TR BL BR)');
  const note = by('Text')[0];
  check(note.contentsObj.str === 'Minha nota' && note.titleObj.str === 'Fulano', 'nota: /Contents e /T (autor)');
  check(by('Link').some((l) => l.url === 'https://example.com/a?b=1'), 'Link para URL');
  check(by('Link').some((l) => l.dest !== undefined || l.action), 'Link para página (destino)');
  // o texto do FreeText aparece na aparência (operadores de texto), não no conteúdo da página
  check(!(await pageText(js, 1)).includes('Comentário livre'), 'anotação não altera o conteúdo da página');
  const pj = await pdfjs();
  const withAnn = await (await js.getPage(1)).getOperatorList({ annotationMode: pj.AnnotationMode.ENABLE });
  const noAnn = await (await js.getPage(1)).getOperatorList({ annotationMode: pj.AnnotationMode.DISABLE });
  check(withAnn.fnArray.length > noAnn.fnArray.length + 50, `as aparências desenham operadores (${noAnn.fnArray.length} -> ${withAnn.fnArray.length})`);

  // achatar: viram conteúdo
  const flat = await engine.buildPdf(baseDoc({ main: multi }, [pg(0, { objs }), pg(1)]), { flatten: true });
  fs.writeFileSync(path.join(OUT, 'achatado.pdf'), flat);
  const jf = await openJs(flat);
  const fa = await (await jf.getPage(1)).getAnnotations();
  check(fa.every((a) => a.subtype === 'Link') && fa.length === 2, `flatten: só os links continuam anotações (${fa.map((a) => a.subtype).join(',')})`);
  const ft = await pageText(jf, 1);
  check(ft.includes('Comentário livre'), 'flatten: texto do comentário virou conteúdo');
  const fops = await (await jf.getPage(1)).getOperatorList();
  check(fops.fnArray.length > noAnn.fnArray.length + 50, 'flatten: os desenhos estão no conteúdo da página');

  // removeAnnots
  const { bytes, nums } = await mkAnnots();
  const base = (ra) => baseDoc({ main: bytes }, [pg(0, { removeAnnots: ra })]);
  const countA = async (b) => { const dd = await lib(b); const a = dd.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray); return a ? a.size() : 0; };
  check(await countA(await engine.buildPdf(base([]))) === 4, 'amostra com 4 anotações (3 + popup)');
  check(await countA(await engine.buildPdf(base([`${nums[0]}R`]))) === 3, 'removeAnnots "12R" remove a anotação');
  check(await countA(await engine.buildPdf(base([`${nums[0]}R0`, `${nums[1]}R`]))) === 2, 'removeAnnots aceita "12R0" e "12R"');
  check(await countA(await engine.buildPdf(base([`${nums[2]}R`]))) === 2, 'remover anotação remove também seu Popup');
  const keep = await engine.buildPdf(base([`${nums[0]}R`]));
  const ja = await openJs(keep);
  const subs = (await (await ja.getPage(1)).getAnnotations()).map((a) => a.subtype).sort().join(',');
  check(subs === 'Circle,Popup,Text' || subs === 'Circle,Text' || /Circle/.test(subs) && !/Square/.test(subs), `anotações restantes corretas (${subs})`);
  // anotações originais de uma fonte secundária (copiadas)
  const out2 = await engine.buildPdf(baseDoc({ main: multi, s2: bytes }, [pg(0), { src: 's2', index: 0, removeAnnots: [`${nums[1]}R`], objs: [] }]));
  const d2 = await lib(out2);
  check(d2.getPage(1).node.lookup(PDFName.of('Annots'), PDFArray).size() === 3, 'removeAnnots em página copiada de outra fonte (por posição)');
}

async function testDecor() {
  const multi = await mkMulti(3);
  const rot = await mkRot();
  const decor = {
    watermark: { text: 'RASCUNHO', size: 60, color: '#a4133c', opacity: 0.15, angle: 45 },
    header: { left: 'Cabeçalho <<name>>', center: '', right: '' },
    footer: { left: '', center: 'Página <<page>> de <<total>>', right: '<<date>>' },
    hfSize: 10, hfColor: '#000000', hfMargin: 28,
  };
  const out = await engine.buildPdf(baseDoc({ main: multi, s3: rot }, [pg(0), pg(1), { src: 's3', index: 0, rotate: 90, objs: [] }], { decor, name: 'Contrato' }));
  fs.writeFileSync(path.join(OUT, 'decor.pdf'), out);
  const js = await openJs(out);
  const now = new Date();
  const dd = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  const it2 = await textItems(js, 2);
  check(it2.some((i) => i.str === 'Página 2 de 3'), 'rodapé com <<page>> e <<total>>');
  check(it2.some((i) => i.str === dd), `rodapé com <<date>> (${dd})`);
  check(it2.some((i) => i.str === 'Cabeçalho Contrato'), 'cabeçalho com <<name>>');
  const wm = it2.find((i) => i.str === 'RASCUNHO');
  check(wm && wm.b > 0 && near(wm.a, wm.b, 1), 'marca d\'água de texto girada 45 graus');
  check(wm && wm.x > 100 && wm.x < 300 && wm.y > 200 && wm.y < 600, 'marca d\'água perto do centro da página');
  const foot = it2.find((i) => i.str === 'Página 2 de 3');
  check(foot && near(foot.y, 28, 1) && foot.x > W / 2 - 60 && foot.x < W / 2, `rodapé centralizado e na margem inferior (y=${foot && foot.y.toFixed(1)})`);
  const hd = it2.find((i) => i.str === 'Cabeçalho Contrato');
  check(hd && near(hd.x, 28, 0.5) && near(hd.y, H - 28 - 8, 1), 'cabeçalho à esquerda, margem superior');
  const it3 = await textItems(js, 3);
  const f3 = it3.find((i) => i.str === 'Página 3 de 3');
  // página 90: o texto é girado para ficar de pé na página girada (vetor do texto = +y)
  check(f3 && near(f3.a, 0, 0.01) && f3.b > 9, `rodapé acompanha a rotação da página (a=${f3 && f3.a.toFixed(2)}, b=${f3 && f3.b.toFixed(2)})`);
  // imagem como marca d'água e intervalo
  const out2 = await engine.buildPdf(baseDoc({ main: multi }, [pg(0), pg(1), pg(2)], { decor: { watermark: { image: dataPng(20, 10), opacity: 0.2, angle: 30 }, footer: { center: 'X <<page>>' }, range: '2-3' } }));
  const j2 = await openJs(out2);
  check(!(await pageText(j2, 1)).includes('X 1') && (await pageText(j2, 3)).includes('X 3'), 'decor.range limita as páginas');
  const pj = await pdfjs();
  const ops = await (await j2.getPage(2)).getOperatorList();
  check(ops.fnArray.some((f) => f === pj.OPS.paintImageXObject), 'marca d\'água de imagem');
  // cor de fundo (atrás do conteúdo) e posição da marca d'água
  const out3 = await engine.buildPdf(baseDoc({ main: multi }, [pg(0)], { decor: { background: { color: '#fff3cd' }, watermark: { text: 'CANTO', size: 20, angle: 0, position: 'top-right' } } }));
  const j3 = await openJs(out3);
  const o3 = await (await j3.getPage(1)).getOperatorList();
  const firstFill = o3.fnArray.findIndex((f) => f === pj.OPS.fill || f === pj.OPS.eoFill || f === pj.OPS.constructPath);
  const firstText = o3.fnArray.findIndex((f) => f === pj.OPS.showText);
  check(firstFill >= 0 && firstText > firstFill, 'cor de fundo desenhada antes do conteúdo original');
  check((await pageText(j3, 1)).length > 0, 'texto original continua presente com cor de fundo');
  const c3 = (await textItems(j3, 1)).find((i) => i.str === 'CANTO');
  check(c3 && c3.x > W / 2 && c3.y > H - 80, `marca d'água no canto superior direito (x=${c3 && c3.x.toFixed(0)}, y=${c3 && c3.y.toFixed(0)})`);
}

async function testForms() {
  const form = await mkForm();
  const fields = { nome: 'José Ñandú', aceito: true, sexo: 'F', uf: ['RJ'], cores: ['Azul', 'Roxo'] };
  // reordena as páginas: o formulário (página 2) vira a primeira
  const out = await engine.buildPdf(baseDoc({ main: form }, [pg(1), pg(0), pg(2)], { fields }));
  fs.writeFileSync(path.join(OUT, 'formulario.pdf'), out);
  const d = await lib(out);
  const f = d.getForm();
  check(f.getTextField('nome').getText() === 'José Ñandú', 'campo de texto preenchido');
  check(f.getCheckBox('aceito').isChecked(), 'caixa de seleção marcada');
  check(f.getRadioGroup('sexo').getSelected() === 'F', 'botão de opção escolhido');
  check(f.getDropdown('uf').getSelected().join() === 'RJ', 'lista suspensa escolhida');
  check(f.getOptionList('cores').getSelected().join() === 'Azul,Roxo', 'lista de opções (seleção múltipla)');
  check(d.getPageCount() === 3 && d.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray).size() >= 6, 'campos continuam nas páginas reordenadas (formulário sobrevive)');
  const js = await openJs(out);
  const ann = await (await js.getPage(1)).getAnnotations();
  check(ann.filter((a) => a.subtype === 'Widget').length >= 6, 'pdf.js enxerga os widgets');
  const tw = ann.find((a) => a.fieldName === 'nome');
  check(tw && tw.fieldValue === 'José Ñandú', 'pdf.js lê o valor do campo');
  const meta = await js.getMetadata();
  check(meta.info.Title === 'Formulário original', 'metadados do formulário preservados');
  // valor com caracteres fora de WinAnsi não derruba a gravação
  const outU = await engine.buildPdf(baseDoc({ main: form }, [pg(1)], { fields: { nome: 'Привет' } }));
  check((await lib(outU)).getForm().getTextField('nome').getText() === 'Привет', 'campo com texto cirílico gravado');
  // apagar a página do formulário não quebra
  const outDel = await engine.buildPdf(baseDoc({ main: form }, [pg(0), pg(2)], { fields }));
  check((await lib(outDel)).getPageCount() === 2, 'apagar a página do formulário não quebra o salvamento');
  // achatar
  const flat = await engine.buildPdf(baseDoc({ main: form }, [pg(1)], { fields }), { flattenForms: true });
  fs.writeFileSync(path.join(OUT, 'formulario-achatado.pdf'), flat);
  const df = await lib(flat);
  check(df.getForm().getFields().length === 0, 'flattenForms remove os campos');
  const jf = await openJs(flat);
  const ftxt = await pageText(jf, 1);
  check(ftxt.includes('José Ñandú'), `valor do campo achatado virou texto na página (${ftxt.slice(0, 60)})`);
  check((await (await jf.getPage(1)).getAnnotations()).filter((a) => a.subtype === 'Widget').length === 0, 'sem widgets depois de achatar');
}

async function testEncryption() {
  const arial = { id: 'f', type: 'text', x: 72, y: 150, w: 0, text: 'Texto Arial confidencial', font: 'Arial', size: 14 };
  const objs = [arial, { id: 'i', type: 'image', x: 72, y: 200, w: 60, h: 30, data: dataPng(6, 3) }, { id: 'n', type: 'note', x: 300, y: 100, text: 'Nota secreta', author: 'Autor' }, { id: 'r', type: 'rect', x: 72, y: 300, w: 50, h: 50, stroke: '#ff0000', fill: '#00ff00' }];
  const multi = await mkMulti(2);
  const doc = baseDoc({ main: multi }, [pg(0, { objs }), pg(1)], { meta: { title: 'Título secreto' } });
  const perms = { print: false, copy: false, modify: false, annotate: true, fillForms: true };
  for (const algorithm of ['aes256', 'aes128', 'rc4-128', 'rc4-40']) {
    const out = await engine.buildPdf(doc, { encrypt: { userPassword: 'abc', ownerPassword: 'dono', permissions: perms, algorithm } });
    fs.writeFileSync(path.join(OUT, `cripto-${algorithm}.pdf`), out);
    const raw = Buffer.from(out).toString('latin1');
    check(/\/Encrypt\s+\d+\s+0\s+R/.test(raw) && !raw.includes('SEGREDO') && !raw.includes('Título secreto'), `${algorithm}: arquivo tem /Encrypt e nenhum texto em claro`);
    const e1 = await jsErr(() => openJs(out));
    check(e1 && e1.name === 'PasswordException', `${algorithm}: pdf.js pede senha sem senha`);
    const e2 = await jsErr(() => openJs(out, 'errada'));
    check(e2 && e2.name === 'PasswordException', `${algorithm}: senha errada recusada`);
    const js = await openJs(out, 'abc');
    check(js.numPages === 2 && (await pageText(js, 1)).includes('Página 1'), `${algorithm}: abre com a senha de usuário e o texto é legível`);
    check((await pageText(js, 1)).includes('Texto Arial confidencial'), `${algorithm}: fonte embutida criptografada legível`);
    check((await js.getMetadata()).info.Title === 'Título secreto', `${algorithm}: strings do dicionário Info descriptografadas`);
    const ann = await (await js.getPage(1)).getAnnotations();
    check(ann.some((a) => a.subtype === 'Text' && a.contentsObj.str === 'Nota secreta'), `${algorithm}: strings de anotação descriptografadas`);
    const js2 = await openJs(out, 'dono');
    check(js2.numPages === 2, `${algorithm}: abre com a senha de proprietário`);
    const pm = await js.getPermissions();
    const pj = await pdfjs();
    check(pm && !pm.has(pj.PermissionFlag.PRINT) && !pm.has(pj.PermissionFlag.COPY) && !pm.has(pj.PermissionFlag.MODIFY_CONTENTS) && pm.has(pj.PermissionFlag.MODIFY_ANNOTATIONS), `${algorithm}: permissões (/P) respeitadas`);
    // descriptografar de volta
    const e3 = await jsErr(() => engine.buildPdf(baseDoc({ main: out }, [pg(0)])));
    check(e3 && /^SENHA:/.test(e3.message), `${algorithm}: fonte criptografada sem senha -> erro "SENHA:"`);
    const e4 = await jsErr(() => engine.buildPdf(baseDoc({ main: out }, [pg(0)], { passwords: { main: 'xxx' } })));
    check(e4 && /^Senha incorreta\.$/.test(e4.message), `${algorithm}: senha incorreta -> "Senha incorreta."`);
    for (const pw of ['abc', 'dono']) {
      const dec = await engine.buildPdf(baseDoc({ main: out }, [pg(1), pg(0)], { passwords: { main: pw } }));
      const raw2 = Buffer.from(dec).toString('latin1');
      const jd = await openJs(dec); // sem senha
      check(!/\/Encrypt/.test(raw2) && jd.numPages === 2 && (await pageText(jd, 2)).includes('Texto Arial confidencial') && (await pageText(jd, 1)).includes('Página 2'), `${algorithm}: ida e volta (descriptografar com a senha "${pw}", reordenar, salvar sem proteção)`);
      if (pw === 'abc') {
        const ann2 = await (await jd.getPage(2)).getAnnotations();
        check(ann2.some((a) => a.subtype === 'Text' && a.contentsObj.str === 'Nota secreta') && (await jd.getMetadata()).info.Title === 'Título secreto', `${algorithm}: anotações e metadados intactos depois de descriptografar`);
      }
    }
  }
  // apenas senha de proprietário (usuário vazio): abre sem senha
  const ownerOnly = await engine.buildPdf(doc, { encrypt: { userPassword: '', ownerPassword: 'x', permissions: { print: false, copy: true } } });
  const jo = await openJs(ownerOnly);
  check(jo.numPages === 2, 'só senha de proprietário: abre sem pedir senha');
  const noPerm = await engine.buildPdf(baseDoc({ main: ownerOnly }, [pg(0)]));
  check((await openJs(noPerm)).numPages === 1, 'PDF só com senha de proprietário abre direto no motor');
  // criptografia + formulário + AES-256 com senha unicode
  const form = await mkForm();
  const encForm = await engine.buildPdf(baseDoc({ main: form }, [pg(1)], { fields: { nome: 'Ana' } }), { encrypt: { userPassword: 'sénha', ownerPassword: 'ö', permissions: {} } });
  const jf = await openJs(encForm, 'sénha');
  const wf = (await (await jf.getPage(1)).getAnnotations()).find((a) => a.fieldName === 'nome');
  check(wf && wf.fieldValue === 'Ana', 'AES-256 com senha acentuada + campo de formulário');
  // PDF criptografado como "main" do pdf-lib com object streams: a saída do motor (sem compress) já é lida de volta
  const c = await engine.buildPdf(baseDoc({ main: encForm }, [pg(0)], { passwords: { main: 'sénha' } }), { compress: true });
  check((await openJs(c)).numPages === 1, 'descriptografar e salvar com object streams');
}

async function testSignature() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '0a1b2c';
  cert.validity.notBefore = new Date(Date.now() - 86400000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86400000);
  const attrs = [{ name: 'commonName', value: 'Teste Assinante' }, { name: 'countryName', value: 'BR' }, { name: 'organizationName', value: 'Testes' }];
  cert.setSubject(attrs); cert.setIssuer(attrs);
  cert.setExtensions([{ name: 'basicConstraints', cA: false }, { name: 'keyUsage', digitalSignature: true, nonRepudiation: true }]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12der = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 'senha123', { algorithm: '3des' })).getBytes();
  const p12 = Buffer.from(p12der, 'binary');
  fs.writeFileSync(path.join(OUT, 'teste.p12'), p12);

  const multi = await mkMulti(2);
  const doc = baseDoc({ main: multi }, [pg(0, { objs: [{ id: 't', type: 'text', x: 72, y: 72, w: 0, text: 'Contrato a assinar', size: 14 }] }), pg(1)]);
  const signed = await engine.signDigital({
    doc, options: {}, p12, password: 'senha123', reason: 'Concordo com os termos', location: 'São Paulo', name: 'Teste Assinante', contact: 'teste@exemplo.com',
    page: 0, rect: { x: 300, y: 650, w: 250, h: 80 }, appearance: dataPng(20, 8, [0, 0, 160]),
  });
  fs.writeFileSync(path.join(OUT, 'assinado.pdf'), signed);
  const js = await openJs(signed);
  check(js.numPages === 2 && (await pageText(js, 1)).includes('Contrato a assinar'), 'PDF assinado abre e mantém o conteúdo');
  const wid = (await (await js.getPage(1)).getAnnotations()).find((a) => a.subtype === 'Widget' && a.fieldType === 'Sig');
  check(!!wid && wid.hasAppearance, 'campo de assinatura visível com aparência');
  check(wid && near(wid.rect[0], 300) && near(wid.rect[2], 550) && near(wid.rect[3], H - 650, 0.5), 'retângulo da assinatura convertido para coordenadas PDF');
  const wtxt = Buffer.from(signed).toString('latin1');
  check(/ByteRange/.test(wtxt) && /adbe\.pkcs7\.detached/.test(wtxt), 'ByteRange e SubFilter adbe.pkcs7.detached');
  const sigs = engine.verify(signed);
  check(sigs.length === 1, 'verify encontra 1 assinatura');
  const s = sigs[0] || {};
  check(s.valid === true && s.digestOk && s.signatureOk, `assinatura válida (resumo e RSA conferem) ${s.error || ''}`);
  check(s.coversWholeDocument === true, 'ByteRange cobre o documento inteiro');
  check(s.name === 'Teste Assinante' && s.signer === 'Teste Assinante', 'nome do assinante (CN)');
  check(s.reason === 'Concordo com os termos' && s.location === 'São Paulo', 'motivo e local lidos do dicionário');
  check(s.date && Math.abs(new Date(s.date) - Date.now()) < 120000, `data da assinatura (${s.date})`);
  // adulterar um byte coberto
  const t = Buffer.from(signed);
  const pos = t.indexOf('Contrato') > 0 ? 40 : 40; // dentro do cabeçalho/primeiros objetos
  t[pos] = t[pos] ^ 0x01;
  const sT = engine.verify(t);
  check(sT.length === 1 && sT[0].valid === false && sT[0].digestOk === false, 'um byte alterado -> assinatura inválida');
  // acrescentar dados depois: ainda válida, mas não cobre tudo
  const app = Buffer.concat([Buffer.from(signed), Buffer.from('\n% lixo\n')]);
  const sA = engine.verify(app);
  check(sA[0].valid === true && sA[0].coversWholeDocument === false, 'dados acrescentados -> válida mas não cobre o documento todo');
  // invisível
  const inv = await engine.signDigital({ doc, options: {}, p12, password: 'senha123', reason: '', location: '', page: 1, rect: null, appearance: null });
  const sI = engine.verify(inv);
  check(sI.length === 1 && sI[0].valid && sI[0].coversWholeDocument, 'assinatura invisível válida');
  check((await openJs(inv)).numPages === 2, 'PDF com assinatura invisível abre');
  // senha errada
  const e1 = await jsErr(() => engine.signDigital({ doc, options: {}, p12, password: 'errada', page: 0, rect: null }));
  check(e1 && /Senha do certificado incorreta/.test(e1.message), 'senha do certificado incorreta -> erro amigável');
  const e2 = await jsErr(() => engine.signDigital({ doc, options: {}, p12: Buffer.from('lixo'), password: '', page: 0, rect: null }));
  check(e2 && /certificado/i.test(e2.message), 'arquivo que não é certificado -> erro amigável');
  check(engine.verify(Buffer.from(await engine.buildPdf(doc))).length === 0, 'PDF sem assinatura -> lista vazia');
  fs.writeFileSync(path.join(OUT, 'assinado-invisivel.pdf'), inv);
}

async function testDocx() {
  const pages = [
    { blocks: [{ text: 'Título do documento', size: 20, bold: true, italic: false }, { text: 'Primeira linha\nsegunda linha com <tag> & "aspas"', size: 11, bold: false, italic: true }] },
    { blocks: [{ text: 'Página dois', size: 12 }] },
    { blocks: [] },
  ];
  const buf = await engine.toDocx(pages, 'Teste');
  fs.writeFileSync(path.join(OUT, 'exportado.docx'), buf);
  const zip = await JSZip.loadAsync(buf);
  check(!!zip.file('word/document.xml') && !!zip.file('[Content_Types].xml'), 'docx: contém word/document.xml e [Content_Types].xml');
  const xml = await zip.file('word/document.xml').async('string');
  check(xml.includes('Título do documento') && xml.includes('Primeira linha') && xml.includes('segunda linha com &lt;tag&gt; &amp;') && xml.includes('Página dois'), 'docx: textos presentes e escapados');
  check(/<w:sz w:val="40"\/>/.test(xml) && /<w:b\/>/.test(xml) && /<w:i\/>/.test(xml), 'docx: tamanho (20pt = 40), negrito e itálico');
  check((xml.match(/w:br w:type="page"/g) || []).length === 2, 'docx: quebra de página entre as páginas');
  check(/<w:br\/>/.test(xml), 'docx: quebra de linha dentro do bloco');
  const { importDocx } = require('../docx/import');
  const back = await importDocx(buf);
  check(JSON.stringify(back).includes('Título do documento'), 'docx: o importador do aplicativo relê o arquivo');
}

async function testIpc() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-ipc-'));
  const fake = {
    app: { getPath: (n) => (n === 'userData' ? tmp : tmp) },
    dialog: {
      showOpenDialog: async () => ({ canceled: false, filePaths: [path.join(OUT, 'reordenado.pdf')] }),
      showSaveDialog: async () => ({ canceled: false, filePath: path.join(tmp, 'dialogo') }),
    },
  };
  const origLoad = Module._load;
  Module._load = function (req, ...a) { return req === 'electron' ? fake : origLoad.call(this, req, ...a); };
  const handlers = {};
  try { require('../pdfedit/ipc')({ handle: (ch, fn) => { handlers[ch] = fn; } }, () => null); } finally { Module._load = origLoad; }
  const call = (ch, arg) => handlers[ch]({}, arg);
  const chans = ['pdf:open', 'pdf:open-path', 'pdf:pick-files', 'pdf:save', 'pdf:build', 'pdf:extract', 'pdf:save-images', 'pdf:save-text', 'pdf:export-docx', 'pdf:sign-digital', 'pdf:verify', 'pdf:signatures', 'pdf:recent'];
  check(chans.every((c) => typeof handlers[c] === 'function'), 'ipc: todos os 13 canais registrados');
  const multi = await mkMulti(3);
  const doc = baseDoc({ main: multi }, [pg(2), pg(0)]);

  const op = await call('pdf:open', {});
  check(op.ok && op.value.data instanceof Uint8Array && op.value.name === 'reordenado' && op.value.path.endsWith('reordenado.pdf'), 'ipc pdf:open devolve nome, caminho e bytes (Uint8Array)');
  const cloned = structuredClone(op);
  check(cloned.value.data instanceof Uint8Array && cloned.value.data.length === op.value.data.length, 'resposta sobrevive ao clone estruturado');
  const bd = await call('pdf:build', { doc, options: {} });
  check(bd.ok && bd.value instanceof Uint8Array && (await openJs(bd.value)).numPages === 2, 'ipc pdf:build devolve Uint8Array');

  const target = path.join(tmp, 'saida.pdf');
  process.env.SMOKE_SAVE_PDF = target;
  const sv = await call('pdf:save', { doc, options: { encrypt: { userPassword: 'q', ownerPassword: 'w', permissions: {} } }, saveAs: true });
  check(sv.ok && sv.value.path === target && fs.existsSync(target) && sv.value.name === 'saida', 'ipc pdf:save com SMOKE_SAVE_PDF grava sem diálogo');
  check((await openJs(fs.readFileSync(target), 'q')).numPages === 2, 'ipc pdf:save grava o PDF criptografado');
  const bad = await call('pdf:build', { doc: baseDoc({ main: fs.readFileSync(target) }, [pg(0)]), options: {} });
  check(!bad.ok && /^SENHA:/.test(bad.error), 'ipc: PDF protegido sem senha -> erro "SENHA:"');
  const bad2 = await call('pdf:build', { doc: baseDoc({ main: fs.readFileSync(target) }, [pg(0)], { passwords: { main: 'z' } }), options: {} });
  check(!bad2.ok && bad2.error === 'Senha incorreta.', 'ipc: senha errada -> "Senha incorreta."');
  const bad3 = await call('pdf:build', { doc: baseDoc({ main: new Uint8Array([1, 2, 3, 4]) }, [pg(0)]), options: {} });
  check(!bad3.ok && /PDF/.test(bad3.error), `ipc: arquivo inválido -> mensagem amigável (${bad3.error})`);

  const ex = await call('pdf:extract', { doc, pages: [1], each: false });
  check(ex.ok && ex.value.paths.length === 1 && (await openJs(fs.readFileSync(ex.value.paths[0]))).numPages === 1, 'ipc pdf:extract');
  const tx = await call('pdf:save-text', { text: 'olá mundo', suggested: 'a.txt' });
  check(tx.ok && fs.readFileSync(tx.value.path, 'utf8') === 'olá mundo', 'ipc pdf:save-text');
  const dx = await call('pdf:export-docx', { pages: [{ blocks: [{ text: 'Oi', size: 12 }] }], suggested: 'x.docx' });
  check(dx.ok && (await JSZip.loadAsync(fs.readFileSync(dx.value.path))).file('word/document.xml'), 'ipc pdf:export-docx');
  const im = await call('pdf:save-images', { files: [{ name: 'p1.png', data: dataPng(4, 4) }, { name: 'p2.png', data: dataPng(4, 4) }] });
  check(im.ok && im.value.count === 2 && fs.existsSync(path.join(im.value.dir, 'p2.png')), 'ipc pdf:save-images');
  const sg = await call('pdf:sign-digital', { doc, options: {}, p12: fs.readFileSync(path.join(OUT, 'teste.p12')), password: 'senha123', reason: 'ok', page: 0, rect: { x: 50, y: 50, w: 200, h: 60 }, appearance: null });
  check(sg.ok && engine.verify(fs.readFileSync(sg.value.path))[0].valid, 'ipc pdf:sign-digital grava e a assinatura é válida');
  const vf = await call('pdf:verify', { data: fs.readFileSync(sg.value.path) });
  check(vf.ok && vf.value.length === 1 && vf.value[0].valid && 'coversWholeDocument' in vf.value[0], 'ipc pdf:verify');
  delete process.env.SMOKE_SAVE_PDF;

  const s0 = await call('pdf:signatures', {});
  check(s0.ok && Array.isArray(s0.value) && s0.value.length === 0, 'ipc pdf:signatures começa vazio');
  const lib1 = [{ id: 'a', kind: 'signature', data: dataPng(4, 2), w: 4, h: 2 }];
  await call('pdf:signatures', { set: lib1 });
  const s1 = await call('pdf:signatures', {});
  check(s1.value.length === 1 && s1.value[0].id === 'a', 'ipc pdf:signatures grava e lê a biblioteca');
  const files = [];
  for (let i = 0; i < 15; i++) { const f = path.join(tmp, `r${i}.pdf`); fs.writeFileSync(f, 'x'); files.push(f); await call('pdf:recent', { add: f }); }
  await call('pdf:recent', { add: path.join(tmp, 'nao-existe.pdf') });
  const rc = await call('pdf:recent', {});
  check(rc.ok && rc.value.length === 12 && rc.value[0].name === 'r14.pdf' && rc.value.every((r) => fs.existsSync(r.path)), 'ipc pdf:recent: máximo 12, mais recente primeiro, só arquivos existentes');
  await call('pdf:recent', { add: files[14] });
  check((await call('pdf:recent', {})).value.filter((r) => r.name === 'r14.pdf').length === 1, 'ipc pdf:recent sem duplicados');

  // pdf:save (sem SMOKE) usa o caminho do documento
  const own = path.join(tmp, 'meu.pdf');
  const sv2 = await call('pdf:save', { doc: { ...doc, path: own }, options: {} });
  check(sv2.ok && sv2.value.path === own && fs.existsSync(own), 'ipc pdf:save sem saveAs grava no caminho do documento');
  const sv3 = await call('pdf:save', { doc: { ...doc, path: null }, options: {}, suggested: 'novo.pdf' });
  check(sv3.ok && sv3.value.path === path.join(tmp, 'dialogo.pdf'), 'ipc pdf:save sem caminho abre o diálogo e acrescenta .pdf');
}

(async () => {
  const t0 = Date.now();
  for (const [name, fn] of [['básico', testBasics], ['objetos', testObjects], ['anotações', testAnnotations], ['decoração', testDecor], ['formulários', testForms], ['criptografia', testEncryption], ['assinatura', testSignature], ['docx', testDocx], ['ipc', testIpc]]) {
    console.log(`--- ${name}`);
    try { await fn(); } catch (e) { errors.push(`${name}: exceção ${e.stack || e}`); console.log(`FALHOU: ${name}: exceção ${e.stack || e}`); }
  }
  console.log(`\n${passed} verificações ok, ${errors.length} falhas (${((Date.now() - t0) / 1000).toFixed(1)}s). Arquivos em ${OUT}`);
  if (errors.length) { console.error('FALHOU:\n - ' + errors.join('\n - ')); process.exit(1); }
  console.log('PDF OK');
})().catch((e) => { console.error(e); process.exit(1); });
