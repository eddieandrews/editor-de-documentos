// Registro das ferramentas ("Todas as ferramentas"). Para adicionar uma, crie src/pdf/tools/<id>.js exportando
// { id, label, icon, color, order, open(panelEl, ctx), close?() } e inclua-a aqui.
import edit from './edit.js';
import comment from './comment.js';
import fillsign from './fillsign.js';
import organize from './organize.js';
import combine from './combine.js';
import exportTool from './export.js';
import protect from './protect.js';
import redact from './redact.js';
import watermark from './watermark.js';
import compress from './compress.js';
import print from './print.js';

export default [edit, comment, fillsign, organize, combine, exportTool, protect, redact, watermark, compress, print].sort((a, b) => a.order - b.order);
