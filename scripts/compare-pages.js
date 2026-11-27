// Compara a página de cada parágrafo no editor (smoke-pages.json) com a do Word (word-pages.json).
// Uso: node scripts/compare-pages.js <editor.json> <word.json>
const fs = require('fs');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
const mine = read(process.argv[2]);
const word = [].concat(read(process.argv[3]));
let j = 0;
let same = 0;
let total = 0;
const diffs = [];
for (const w of word) {
  // avança no editor até achar o mesmo texto
  let k = j;
  while (k < mine.length && !mine[k].text.startsWith(w.text.slice(0, 20)) && !w.text.startsWith(mine[k].text.slice(0, 20))) k++;
  if (k >= mine.length) continue;
  j = k + 1;
  total++;
  if (mine[k].page === w.page) same++;
  else diffs.push(`${w.text.padEnd(30)} Word p.${w.page}  Editor p.${mine[k].page}`);
  if (process.env.Y && (process.env.Y === 'all' || (w.page === 1 && mine[k].page === 1))) console.log(`p${w.page}/${mine[k].page} ` +`${w.text.slice(0, 26).padEnd(26)} Word y=${String(w.y).padStart(6)}  Editor y=${String(mine[k].y).padStart(6)}  dif=${(mine[k].y - w.y).toFixed(1).padStart(6)}  lh=${mine[k].lh} h=${mine[k].h}`);
}
console.log(`Parágrafos comparados: ${total}; mesma página: ${same} (${Math.round((same / Math.max(1, total)) * 100)}%)`);
console.log(`Páginas: Word ${Math.max(...word.map((w) => w.page))}, Editor ${Math.max(...mine.map((m) => m.page))}`);
if (diffs.length) console.log(diffs.slice(0, 15).join('\n') + (diffs.length > 15 ? `\n... +${diffs.length - 15}` : ''));
