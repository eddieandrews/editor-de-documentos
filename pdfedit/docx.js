// Exporta o texto extraído de um PDF como .docx editável, reaproveitando o exportador de Word do aplicativo.
// pages: [{ blocks: [{ text, size, bold, italic }] }] -> Buffer do .docx
async function toDocx(pages, title = '') {
  const { exportDocx } = require('../docx/export');
  const content = [];
  (pages || []).forEach((pg, pi) => {
    if (pi > 0) content.push({ type: 'pageBreak' });
    let any = false;
    for (const b of (pg && pg.blocks) || []) {
      const text = String(b.text == null ? '' : b.text).replace(/\r\n?/g, '\n');
      if (!text.trim()) continue;
      any = true;
      const marks = [];
      if (b.bold) marks.push({ type: 'bold' });
      if (b.italic) marks.push({ type: 'italic' });
      if (b.size > 0) marks.push({ type: 'textStyle', attrs: { color: null, fontFamily: null, fontSize: `${Math.round(b.size * 2) / 2}pt` } });
      const runs = [];
      text.split('\n').forEach((line, i) => {
        if (i > 0) runs.push({ type: 'hardBreak' });
        if (line) runs.push({ type: 'text', text: line, ...(marks.length ? { marks } : {}) });
      });
      content.push({ type: 'paragraph', attrs: {}, content: runs });
    }
    if (!any) content.push({ type: 'paragraph', attrs: {} });
  });
  if (!content.length) content.push({ type: 'paragraph', attrs: {} });
  return exportDocx({ type: 'doc', content }, {}, title);
}

module.exports = { toDocx };
