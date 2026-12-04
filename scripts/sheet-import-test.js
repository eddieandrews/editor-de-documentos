// Teste do leitor de .xlsx do modo Planilhas (sem Electron): fonte padrão automática e itens que o arquivo já traz
// (gráficos, imagens, formas, mesclagens, formatação condicional, validação, links, notas, painéis congelados, tamanhos).
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const { readXlsx, writeXlsx } = require('../sheet/ipc');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const errors = [];
const check = (c, m) => { if (!c) errors.push(m); };

async function build(defaultFont) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Vendas');
  ws.addRows([['Mês', 'Receita', 'Custo'], ['Jan', 10, 4], ['Fev', 20, 8], ['Mar', 15, 6]]);
  ws.getColumn(1).width = 20;
  ws.getRow(2).height = 30;
  ws.mergeCells('E1:F2');
  ws.getCell('E1').value = 'Título';
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
  ws.addConditionalFormatting({ ref: 'B2:B4', rules: [{ type: 'cellIs', operator: 'greaterThan', formulae: ['12'], priority: 1, style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFC7CE' } } } }] });
  ws.getCell('H1').dataValidation = { type: 'list', formulae: ['"Sim,Não"'] };
  ws.getCell('H2').dataValidation = { type: 'list', formulae: ['$A$2:$A$4'] };
  ws.getCell('H3').value = { text: 'site', hyperlink: 'https://example.com' };
  ws.getCell('B2').note = 'Nota de teste';
  ws.getCell('A1').font = { name: 'Verdana', size: 14, bold: true };
  const id = wb.addImage({ base64: PNG, extension: 'png' });
  ws.addImage(id, { tl: { col: 8, row: 5 }, ext: { width: 80, height: 40 } });
  let buf = await wb.xlsx.writeBuffer();
  const z = await JSZip.loadAsync(buf);
  // desenho já criado pelo ExcelJS: acrescenta um gráfico de colunas e uma caixa de texto
  const dPath = Object.keys(z.files).find((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f));
  let d = await z.file(dPath).async('string');
  const rPath = dPath.replace('drawings/', 'drawings/_rels/') + '.rels';
  let rels = await z.file(rPath).async('string');
  rels = rels.replace('</Relationships>', '<Relationship Id="rIdC1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>');
  z.file(rPath, rels);
  const frame = '<xdr:twoCellAnchor><xdr:from><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>10</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>15</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="9" name="Gráfico 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdC1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>';
  const box = '<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>20</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="1905000" cy="476250"/><xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="10" name="Caixa 1"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="476250"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFF00"/></a:solidFill></xdr:spPr><xdr:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="pt-BR" sz="1400"/><a:t>Olá caixa</a:t></a:r></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:oneCellAnchor>';
  d = d.replace('</xdr:wsDr>', `${frame}${box}</xdr:wsDr>`);
  if (!/xmlns:a=/.test(d)) d = d.replace('<xdr:wsDr ', '<xdr:wsDr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ');
  z.file(dPath, d);
  const ser = (idx, col, color) => `<c:ser><c:idx val="${idx}"/><c:order val="${idx}"/><c:tx><c:strRef><c:f>Vendas!$${col}$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>${idx ? 'Custo' : 'Receita'}</c:v></c:pt></c:strCache></c:strRef></c:tx><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr><c:cat><c:strRef><c:f>Vendas!$A$2:$A$4</c:f><c:strCache><c:ptCount val="3"/><c:pt idx="0"><c:v>Jan</c:v></c:pt><c:pt idx="1"><c:v>Fev</c:v></c:pt><c:pt idx="2"><c:v>Mar</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>Vendas!$${col}$2:$${col}$4</c:f><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>${idx ? 4 : 10}</c:v></c:pt><c:pt idx="1"><c:v>${idx ? 8 : 20}</c:v></c:pt><c:pt idx="2"><c:v>${idx ? 6 : 15}</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>`;
  z.file('xl/charts/chart1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Receita x Custo</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${ser(0, 'B', 'FF0000')}${ser(1, 'C', '0000FF')}</c:barChart></c:plotArea><c:legend><c:legendPos val="b"/></c:legend></c:chart></c:chartSpace>`);
  let ct = await z.file('[Content_Types].xml').async('string');
  ct = ct.replace('</Types>', '<Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>');
  z.file('[Content_Types].xml', ct);
  if (defaultFont) {
    let st = await z.file('xl/styles.xml').async('string');
    st = st.replace(/<fonts[^>]*>\s*<font>[\s\S]*?<\/font>/, (m) => m.replace(/<name val="[^"]*"\/>/, `<name val="${defaultFont}"/>`));
    z.file('xl/styles.xml', st);
  }
  return z.generateAsync({ type: 'nodebuffer' });
}

module.exports = { build };
if (require.main === module) (async () => {
  const buf = await build('Arial');
  const r = await readXlsx(buf);
  const s = r.model.sheets[0];
  check(r.model.defaults.font === 'Arial', `fonte padrão do arquivo: ${JSON.stringify(r.model.defaults)}`);
  check(s.cells.B2?.s?.font === undefined && s.cells.A2?.s?.font === undefined, 'célula sem fonte própria deve usar a padrão');
  check(s.cells.A1?.s?.font === 'Verdana' && s.cells.A1.s.size === 14, `fonte explícita: ${JSON.stringify(s.cells.A1?.s)}`);
  check(s.merges.includes('E1:F2'), 'mesclagem');
  check(s.freeze.r === 1 && s.freeze.c === 1, `painel congelado: ${JSON.stringify(s.freeze)}`);
  check(s.cols[0] > 100 && s.rows[1] === 40, `larguras/alturas: ${JSON.stringify([s.cols, s.rows])}`);
  check(s.cf.length === 1 && s.cf[0].type === 'gt', 'formatação condicional');
  check(s.validation?.some((v) => v.range === 'H1' && v.list.join() === 'Sim,Não'), 'validação com lista');
  check(s.validation?.some((v) => v.range === 'H2' && v.list.join() === 'Jan,Fev,Mar'), `validação por intervalo: ${JSON.stringify(s.validation)}`);
  check(s.cells.H3?.s?.link === 'https://example.com', 'hiperlink');
  check(s.cells.B2?.s?.note === 'Nota de teste', 'comentário');
  const ch = s.charts.find((c) => c.kind === 'chart');
  check(ch && ch.type === 'column' && ch.title === 'Receita x Custo' && ch.series.length === 2 && ch.legend, `gráfico: ${JSON.stringify(ch)}`);
  check(ch && ch.series[0].color === '#ff0000' && ch.series[1].val.cache.join() === '4,8,6', 'séries do gráfico');
  check(ch && ch.range === 'A1:C4' && ch.seriesRange === 'A1:C4', `intervalo do gráfico: ${ch?.range}`);
  check(ch && ch.x > 100 && ch.w > 100 && ch.h > 100, `posição do gráfico: ${ch?.x},${ch?.y},${ch?.w},${ch?.h}`);
  const im = s.charts.find((c) => c.kind === 'image');
  check(im && /^data:image\/png;base64,/.test(im.png) && Math.round(im.w) === 80 && Math.round(im.h) === 40, `imagem: ${im && [im.w, im.h]}`);
  check(im && im.x > 300, `âncora da imagem: ${im?.x},${im?.y}`);
  const sh = s.charts.find((c) => c.kind === 'shape');
  check(sh && sh.text === 'Olá caixa' && sh.fill === '#ffff00' && Math.round(sh.w) === 200, `caixa de texto: ${JSON.stringify(sh)}`);
  // sem fonte configurada no arquivo: Calibri; e salvar/reabrir não perde imagem, gráfico nem nota
  const plain = await readXlsx(await build(null));
  check(!!plain.model.defaults.font, 'fonte padrão sempre definida');
  const out = await writeXlsx({ ...r.model, defaults: r.model.defaults });
  const back = await readXlsx(Buffer.from(out));
  const b = back.model.sheets[0];
  check(b.charts.filter((c) => c.kind === 'chart').length === 1 && b.charts.some((c) => c.kind === 'image') && b.charts.some((c) => c.kind === 'shape'), `salvar mantém: ${b.charts.map((c) => c.kind)}`);
  check(b.cells.B2?.s?.note === 'Nota de teste', 'nota depois de salvar');
  check(back.model.defaults.font === 'Arial', 'fonte padrão depois de salvar');
  // o .xlsx salvo tem a peça do gráfico ligada ao desenho da planilha, com XML bem formado
  const zz = await JSZip.loadAsync(Buffer.from(out));
  const names = Object.keys(zz.files);
  const chartFiles = names.filter((f) => /^xl\/charts\/chart\d+\.xml$/.test(f));
  check(chartFiles.length === 1, `peça de gráfico no arquivo salvo: ${chartFiles}`);
  const { DOMParser } = require('@xmldom/xmldom');
  let wellFormed = true;
  for (const f of [...chartFiles, ...names.filter((n) => /drawings\/[^/]+\.xml$/.test(n))]) {
    const errs = [];
    new DOMParser({ errorHandler: (lvl, m) => { if (lvl !== "warning") errs.push(f + m); } }).parseFromString(await zz.file(f).async('string'), 'text/xml');
    if (errs.length) { wellFormed = false; console.log(errs.slice(0, 2)); }
  }
  check(wellFormed, 'XML de gráfico/desenho bem formado');
  let linked = false;
  for (const f of names.filter((n) => /drawings\/_rels\/.*\.rels$/.test(n))) if ((await zz.file(f).async('string')).includes('charts/chart1.xml')) linked = true;
  check(linked, 'gráfico ligado ao desenho');
  check((await zz.file('[Content_Types].xml').async('string')).includes('/xl/charts/chart1.xml'), 'tipo de conteúdo do gráfico');
  check(/drawings\/drawing\d+\.xml/.test(await zz.file('xl/worksheets/_rels/sheet1.xml.rels').async('string')), 'desenho ligado à planilha');
  console.log(errors.length ? `FALHOU: ${errors.join('; ')}` : 'sheet-import-test: ok');
  process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
