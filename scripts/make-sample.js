// Gera um .docx variado (títulos, citações, listas, tabelas, tamanhos e espaçamentos) para comparar com o Word.
// Uso: node scripts/make-sample.js saida.docx
const fs = require('fs');
const { exportDocx } = require('../docx/export');

const t = (text, ...marks) => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (text, attrs = {}, marks = []) => ({ type: 'paragraph', attrs, content: [t(text, ...marks)] });
const h = (level, text) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const lorem = (n) => 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Vivamus lacinia odio vitae vestibulum vestibulum. Cras porttitor metus justo, ut fringilla velit fermentum a. '.repeat(n).trim();
const size = (pt) => ({ type: 'textStyle', attrs: { fontSize: `${pt}pt`, color: null, fontFamily: null } });

const content = [p('Relatório Anual de Atividades', { pstyle: 'title' }), p('Versão para comparação de paginação', { pstyle: 'subtitle' })];
for (let s = 1; s <= 6; s++) {
  content.push(h(1, `${s}. Seção principal número ${s}`));
  content.push(p(lorem(2), { textAlign: 'justify' }));
  content.push(h(2, `${s}.1 Subseção com detalhes`));
  content.push(p(lorem(1)));
  content.push(p(`Citação da seção ${s}: o importante é medir e comparar.`, { pstyle: 'quote' }));
  content.push({ type: 'orderedList', attrs: { start: 1 }, content: [1, 2, 3, 4].map((i) => ({ type: 'listItem', content: [p(`Etapa ${i} da seção ${s}: ${lorem(1).slice(0, 60 + i * 20)}`)] })) });
  content.push(h(3, `${s}.2 Dados`));
  content.push({
    type: 'table',
    content: Array.from({ length: 5 }, (_, r) => ({
      type: 'tableRow',
      content: ['A', 'B', 'C'].map((c) => ({ type: r ? 'tableCell' : 'tableHeader', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(r ? `${c}${r} valor ${s * r}` : `Coluna ${c}`)] })),
    })),
  });
  content.push(p(lorem(3), { lineHeight: '1.5' }));
  content.push(p(`Texto maior em 14 pt na seção ${s}. ${lorem(1).slice(0, 120)}`, {}, [size(14)]));
  content.push({ type: 'bulletList', content: [1, 2, 3].map((i) => ({ type: 'listItem', content: [p(`Ponto ${i}: ${lorem(1).slice(0, 90)}`)] })) });
  content.push(p(lorem(2), { spaceAfter: 12, indentLeft: 1.25 }));
}
const page = { size: 'A4', width: 21, height: 29.7, orientation: 'portrait', margins: { top: 2.5, right: 3, bottom: 2.5, left: 3 }, header: 'Relatório', footer: '', pageNumbers: true };
exportDocx({ type: 'doc', content }, page, 'Amostra').then((b) => { fs.writeFileSync(process.argv[2], b); console.log('ok'); });
