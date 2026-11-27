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
  check(warned.warnings.some((w) => /equações/.test(w)) && warned.warnings.some((w) => /notas de rodapé/.test(w)), `avisos: ${warned.warnings}`);

  if (errors.length) { console.error('FALHOU:\n - ' + errors.join('\n - ')); process.exit(1); }
  console.log(`DOCX OK -> ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
