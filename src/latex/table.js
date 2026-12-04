// Geração do código LaTeX de uma tabela (função pura, sem DOM).
const SPECIAL = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', '$': '\\$', '#': '\\#', '_': '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
export const texEscape = (s) => String(s).replace(/[\\&%$#_{}~^]/g, (c) => SPECIAL[c]);

// cells: matriz de textos; aligns: 'l'|'c'|'r' por coluna;
// border: 'none' | 'horizontal' | 'all' | 'booktabs'; header: 1ª linha em negrito
export function buildTable({ cells, aligns, border = 'horizontal', header = true, caption = '', label = '', center = true }) {
  const cols = cells[0]?.length || 1;
  const al = Array.from({ length: cols }, (_, i) => (/^[lcr]$/.test(aligns?.[i]) ? aligns[i] : 'l'));
  const spec = border === 'all' ? `|${al.join('|')}|` : al.join('');
  const book = border === 'booktabs';
  const hline = border === 'all' || border === 'horizontal';
  const cell = (t, bold) => { const e = texEscape(t).trim(); return bold && e ? `\\textbf{${e}}` : e; };
  const lines = ['\\begin{table}[htbp]'];
  if (center) lines.push('  \\centering');
  if (caption.trim()) lines.push(`  \\caption{${texEscape(caption.trim())}}`);
  if (label.trim()) lines.push(`  \\label{${label.trim().replace(/[^\w:.-]/g, '')}}`);
  lines.push(`  \\begin{tabular}{${spec}}`);
  if (book) lines.push('    \\toprule'); else if (hline) lines.push('    \\hline');
  cells.forEach((row, r) => {
    lines.push(`    ${row.map((t) => cell(t, header && r === 0)).join(' & ')} \\\\`);
    if (book) { if (r === 0 && header && cells.length > 1) lines.push('    \\midrule'); } else if (hline) lines.push('    \\hline');
  });
  if (book) lines.push('    \\bottomrule');
  lines.push('  \\end{tabular}', '\\end{table}', '');
  return lines.join('\n');
}
