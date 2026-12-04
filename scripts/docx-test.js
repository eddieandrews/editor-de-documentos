// Teste de ida e volta do formato .docx (sem interface): JSON -> .docx -> JSON.
// Uso: node scripts/docx-test.js [saida.docx]
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { exportDocx } = require('../docx/export');
const { importDocx } = require('../docx/import');

function png(w, h) {
  const chunk = (t, d) => {
    const b = Buffer.alloc(12 + d.length);
    b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8);
    b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length);
    return b;
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([x % 256, y % 256, 160], y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const t = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (content, attrs = {}) => ({ type: 'paragraph', attrs, content });
const ts = (a) => ({ type: 'textStyle', attrs: { color: null, fontFamily: null, fontSize: null, ...a } });
const B = { type: 'bold' }, I = { type: 'italic' }, U = { type: 'underline' }, S = { type: 'strike' };
const item = (...c) => ({ type: 'listItem', content: c });
const cell = (text, attrs = {}, type = 'tableCell') => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: null, ...attrs }, content: [p(text ? [t(text)] : undefined)] });

const DOC = {
  type: 'doc',
  content: [
    p([t('Relatório de Teste')], { pstyle: 'title' }),
    p([t('Subtítulo do documento')], { pstyle: 'subtitle' }),
    { type: 'heading', attrs: { level: 1 }, content: [t('Introdução')] },
    p([t('Texto '), t('negrito', B), t(' '), t('itálico', I), t(' '), t('sublinhado', U), t(' '), t('tachado', S), t(' '), t('tudo junto', B, I, U, S), t(' fim.')], { textAlign: 'justify' }),
    p([t('Vermelho Arial 16', ts({ color: '#FF0000', fontFamily: 'Arial', fontSize: '16pt' })), t(' realce', { type: 'highlight', attrs: { color: '#FFFF00' } }), t(' H'), t('2', { type: 'subscript' }), t('O x'), t('2', { type: 'superscript' })]),
    p([t('Link aqui', { type: 'link', attrs: { href: 'https://example.com/a?b=1&c=2' } })]),
    p([t('Centralizado 1,5 com recuo')], { textAlign: 'center', lineHeight: '1.5', indentLeft: 2.5, spaceBefore: 12, spaceAfter: 6 }),
    p([t('Coluna1\tColuna2')]),
    { type: 'heading', attrs: { level: 2 }, content: [t('Listas')] },
    { type: 'bulletList', content: [item(p([t('Item A')]), { type: 'bulletList', content: [item(p([t('Sub A1')]))] }), item(p([t('Item B')]))] },
    { type: 'orderedList', attrs: { start: 1 }, content: [item(p([t('Primeiro')])), item(p([t('Segundo')]), { type: 'orderedList', attrs: { start: 1 }, content: [item(p([t('Segundo.a')]))] })] },
    { type: 'orderedList', attrs: { start: 5 }, content: [item(p([t('Cinco')]))] },
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p([t('Feito')])] }, { type: 'taskItem', attrs: { checked: false }, content: [p([t('Pendente')])] }] },
    { type: 'heading', attrs: { level: 3 }, content: [t('Tabela')] },
    {
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('Nome', {}, 'tableHeader'), cell('Valor', {}, 'tableHeader'), cell('Obs', {}, 'tableHeader')] },
        { type: 'tableRow', content: [cell('Mesclado', { rowspan: 2 }), cell('10'), cell('a')] },
        { type: 'tableRow', content: [cell('20'), cell('b')] },
        { type: 'tableRow', content: [cell('Largo', { colspan: 2 }), cell('c', { background: '#DDEEFF' })] },
      ],
    },
    p([t('Citação famosa')], { pstyle: 'quote' }),
    { type: 'codeBlock', attrs: { language: null }, content: [t('const x = 1;\nconsole.log(x);')] },
    { type: 'horizontalRule' },
    { type: 'pageBreak' },
    { type: 'heading', attrs: { level: 1 }, content: [t('Página dois')] },
    p([t('Imagem: '), { type: 'image', attrs: { src: 'data:image/png;base64,' + png(800, 400).toString('base64'), width: 300 } }]),
    p([t('Sem espaçamento')], { pstyle: 'noSpacing' }),
  ],
};
const PAGE = { size: 'A4', width: 21, height: 29.7, orientation: 'portrait', margins: { top: 2.5, right: 3, bottom: 2.5, left: 3 }, header: 'Cabeçalho do teste', footer: 'Rodapé do teste', pageNumbers: true };

(async () => {
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const buf = await exportDocx(DOC, PAGE, 'Teste');
  const out = process.argv[2] || path.join(os.tmpdir(), 'docx-test.docx');
  fs.writeFileSync(out, buf);

  const { doc, page } = await importDocx(buf);
  const s = JSON.stringify(doc);
  const types = (n, acc = []) => { acc.push(n.type); (n.content || []).forEach((c) => types(c, acc)); return acc; };
  const all = types(doc);
  const has = (needle, msg) => check(s.includes(needle), msg || `faltou ${needle}`);

  check(doc.content[0].attrs.pstyle === 'title', 'título');
  check(doc.content[1].attrs.pstyle === 'subtitle', 'subtítulo');
  check(doc.content[2].type === 'heading' && doc.content[2].attrs.level === 1, 'título 1');
  const marksOf = (word) => {
    let found = null;
    JSON.stringify(doc, (k, v) => { if (v && v.type === 'text' && v.text === word) found = (v.marks || []).map((m) => m.type).sort().join(','); return v; });
    return found;
  };
  check(marksOf('negrito') === 'bold', `negrito: ${marksOf('negrito')}`);
  check(marksOf('tudo junto') === 'bold,italic,strike,underline', `combinado: ${marksOf('tudo junto')}`);
  check(marksOf('tachado') === 'strike', 'tachado');
  has('"color":"#FF0000"'); has('"fontFamily":"Arial"'); has('"fontSize":"16pt"'); has('"highlight"'); has('subscript'); has('superscript');
  has('https://example.com/a?b=1&c=2', 'link');
  has('"textAlign":"justify"'); has('"lineHeight":"1.5"'); has('"indentLeft":2.5'); has('"spaceBefore":12');
  has('Coluna1\\tColuna2', 'tabulação');
  check(all.filter((x) => x === 'bulletList').length === 2, `listas com marcador: ${all.filter((x) => x === 'bulletList').length}`);
  check(all.filter((x) => x === 'orderedList').length === 3, `listas numeradas: ${all.filter((x) => x === 'orderedList').length}`);
  has('"start":5', 'numeração começando em 5');
  has('☑ ', 'tarefa marcada');
  check(all.includes('table') && all.includes('tableHeader'), 'tabela/cabeçalho');
  has('"rowspan":2', 'mesclagem vertical'); has('"colspan":2', 'mesclagem horizontal'); has('#DDEEFF', 'sombreamento de célula');
  has('"pstyle":"quote"', 'citação'); check(all.includes('codeBlock'), 'código'); has('console.log(x);');
  check(all.includes('pageBreak'), 'quebra de página');
  check(all.includes('image'), 'imagem'); has('"width":300', 'largura da imagem');
  has('"pstyle":"noSpacing"');
  check(page.size === 'A4' && page.margins.left === 3 && page.margins.top === 2.5, `página ${JSON.stringify(page)}`);
  check(page.header === 'Cabeçalho do teste' && page.footer === 'Rodapé do teste' && page.pageNumbers, `cabeçalho/rodapé ${page.header}|${page.footer}|${page.pageNumbers}`);

  // paisagem / Carta
  const land = await importDocx(await exportDocx({ type: 'doc', content: [p([t('x')])] }, { ...PAGE, size: 'Carta', width: 21.59, height: 27.94, orientation: 'landscape' }));
  check(land.page.orientation === 'landscape' && land.page.size === 'Carta', `paisagem ${JSON.stringify(land.page)}`);
  // documento vazio
  const empty = await importDocx(await exportDocx({ type: 'doc', content: [{ type: 'paragraph' }] }, {}));
  check(empty.warnings.length === 0, `documento simples não deveria ter avisos: ${empty.warnings}`);
  // recursos não suportados geram aviso (equação do Word e nota de rodapé)
  const JSZip = require('jszip');
  const z = await JSZip.loadAsync(buf);
  const xml = (await z.file('word/document.xml').async('string')).replace('<w:body>', '<w:body><w:p><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>x</m:t></m:r></m:oMath><w:r><w:footnoteReference w:id="1"/></w:r></w:p>');
  z.file('word/document.xml', xml);
  const warned = await importDocx(await z.generateAsync({ type: 'nodebuffer' }));
  check(warned.warnings.some((w) => /equações/.test(w)) && true, `avisos: ${warned.warnings}`);

  // fórmulas (OMML + fonte LaTeX), sumário e comentários
  {
    const JSZip2 = require('jszip');
    const LATEX = [
      String.raw`\frac{-b \pm \sqrt{b^2-4ac}}{2a}`, String.raw`\sum_{i=1}^{n} i^2`, String.raw`\int_{0}^{\infty} e^{-x}\,dx`,
      String.raw`\begin{pmatrix} a & b \\ c & d \end{pmatrix}`, String.raw`\left( \frac{x}{y} \right)`, String.raw`\hat{x}+\overline{y}+\vec{v}`,
      String.raw`\lim_{x \to 0} \frac{\sin x}{x} = \alpha`, String.raw`\begin{cases} x & x \geq 0 \\ -x & x < 0 \end{cases}`, String.raw`\sqrt[3]{x_1^2}`,
    ];
    const png1 = 'data:image/png;base64,' + png(30, 10).toString('base64');
    const fx = (latex, display, extra = {}) => ({ latex, display, color: '#000000', size: 18, png: png1, w: 30, ...extra });
    const BAD = String.raw`\notamacro{x}`;
    const fdoc = { type: 'doc', content: [
      { type: 'heading', attrs: { level: 1 }, content: [t('Cap 1')] },
      { type: 'toc', attrs: { entries: [{ text: 'Cap 1', level: 1, page: 1, idx: 0 }] } },
      p([t('Texto '), { type: 'formula', attrs: fx(LATEX[1], false) }, t(' fim '), { type: 'formula', attrs: fx(BAD, false) }]),
      ...LATEX.map((l) => ({ type: 'formulaBlock', attrs: fx(l, true) })),
      { type: 'formulaBlock', attrs: fx('x^2', true, { color: '#FF0000' }) },
      p([t('comentado', { type: 'comment', attrs: { id: '1' } }), t(' normal')]),
    ] };
    const fbuf = await exportDocx(fdoc, { ...PAGE, comments: [{ id: '1', author: 'Maria Silva', date: '2026-01-02T03:04:05Z', text: 'Revisar\nisto' }] });
    const fz = await JSZip2.loadAsync(fbuf);
    const fxml = await fz.file('word/document.xml').async('string');
    check(/<m:f>/.test(fxml) && /<m:nary>/.test(fxml) && /<m:rad>/.test(fxml) && /<m:m>/.test(fxml) && /<m:d>/.test(fxml) && /<m:acc>/.test(fxml) && /<m:limLow>/.test(fxml) && /<m:sSup>/.test(fxml), 'OMML: faltam estruturas');
    check((fxml.match(/<m:oMathPara>/g) || []).length === LATEX.length + 1, 'OMML: um oMathPara por fórmula exibida');
    check(/<w:drawing>/.test(fxml) && /descr="latex:/.test(fxml), 'fórmula inválida deveria virar imagem com LaTeX no texto alternativo');
    check(fz.file('word/comments.xml') && /commentRangeStart/.test(fxml), 'comentários no .docx');
    const back = await importDocx(fbuf);
    const fs2 = JSON.stringify(back.doc);
    for (const l of [...LATEX, BAD, 'x^2']) check(fs2.includes(JSON.stringify(l).slice(1, -1)), 'fórmula perdeu o LaTeX: ' + l);
    const ft = (n, acc = []) => { acc.push(n); (n.content || []).forEach((c) => ft(c, acc)); return acc; };
    const nodes = ft(back.doc);
    check(nodes.filter((n) => n.type === 'formulaBlock').length === LATEX.length + 1, 'blocos de fórmula na volta');
    check(nodes.filter((n) => n.type === 'formula').length === 2, 'fórmulas em linha na volta');
    check(nodes.some((n) => n.type === 'formula' && n.attrs.latex === BAD && n.attrs.png), 'fallback PNG volta como fórmula com imagem');
    check(nodes.some((n) => n.type === 'formulaBlock' && n.attrs.color === '#FF0000'), 'cor da fórmula');
    check(nodes.some((n) => n.type === 'toc' && n.attrs.entries[0].text === 'Cap 1'), 'sumário volta como bloco');
    check(back.page.comments && back.page.comments[0].text === 'Revisar\nisto' &&back.page.comments[0].author === 'Maria Silva', 'comentário volta na página');
    check(nodes.some((n) => n.marks && n.marks.some((m) => m.type === 'comment')), 'marca de comentário volta no texto');
    check(!back.warnings.some((w) => /equações|comentários/.test(w)), 'fórmulas/comentários do Editor não geram aviso: ' + back.warnings);
  }

  // notas de rodapé: ida e volta (footnotes.xml)
  {
    const fr = await exportDocx({ type: 'doc', content: [p([t('Texto'), { type: 'footnote', attrs: { text: 'Primeira nota & <1>' } }, t(' meio'), { type: 'footnote', attrs: { text: 'Segunda' } }])] }, {}, 'F');
    const fz = await require('jszip').loadAsync(fr);
    const fxml = fz.file('word/footnotes.xml') ? await fz.file('word/footnotes.xml').async('string') : '';
    check((await fz.file('word/document.xml').async('string')).match(/<w:footnoteReference /g)?.length === 2 && /Primeira nota/.test(fxml), 'notas de rodapé não foram exportadas');
    const fb = await importDocx(fr);
    const fns = []; JSON.stringify(fb.doc, (k, v) => { if (v && v.type === 'footnote') fns.push(v.attrs.text); return v; });
    check(fns.join('|') === 'Primeira nota & <1>|Segunda', `notas de rodapé na volta: ${fns.join('|')}`);
    check(!fb.warnings.some((w) => /rodapé/.test(w)), 'não deveria avisar sobre notas de rodapé');
  }
  // importação: texto movido (moveTo), campo HYPERLINK complexo e quebra <w:cr/>
  {
    const JSZip3 = require('jszip');
    const z3 = await JSZip3.loadAsync(await exportDocx({ type: 'doc', content: [p([t('x')])] }, {}, 'T'));
    const body = '<w:p><w:r><w:t>A</w:t></w:r><w:moveTo w:id="1"><w:r><w:t>MOVIDO</w:t></w:r></w:moveTo><w:moveFrom w:id="2"><w:r><w:t>SAIU</w:t></w:r></w:moveFrom></w:p>'
      + '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "https://a.com/" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>TEXTOLINK</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t> depois</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t>L1</w:t></w:r><w:r><w:cr/></w:r><w:r><w:t>L2</w:t></w:r></w:p>';
    z3.file('word/document.xml', (await z3.file('word/document.xml').async('string')).replace(/<w:body>[\s\S]*?(<w:sectPr)/, (m, s) => `<w:body>${body}${s}`));
    const r3 = await importDocx(await z3.generateAsync({ type: 'nodebuffer' }));
    const j3 = JSON.stringify(r3.doc);
    check(j3.includes('MOVIDO') && !j3.includes('SAIU'), 'moveTo deve ser aceito e moveFrom descartado');
    check(/TEXTOLINK[^}]*|"text":"TEXTOLINK","marks":\[\{"type":"link","attrs":\{"href":"https:\/\/a.com\/"/.test(j3) && j3.includes('"href":"https://a.com/"'), 'campo HYPERLINK deveria virar link');
    check(!j3.includes('"text":" depois","marks":[{"type":"link"'), 'link do campo vazou para depois do fim do campo');
    check(j3.includes('hardBreak'), '<w:cr/> deveria virar quebra de linha');
  }

  if (errors.length) { console.error('FALHOU:\n - ' + errors.join('\n - ')); process.exit(1); }
  console.log(`DOCX OK -> ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
