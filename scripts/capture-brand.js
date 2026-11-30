// Captura telas (início e cada modo) nas duas paletas, para conferir a identidade visual.
// Uso: node scripts/capture-brand.js <pasta-de-saída> [modos...]   (padrão: start word sheet slides latex board pdf)
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const electron = require('electron');
const out = path.resolve(process.argv[2] || 'brand-shots');
fs.mkdirSync(out, { recursive: true });
const modes = process.argv.slice(3).length ? process.argv.slice(3) : ['start', 'word', 'sheet', 'slides', 'latex', 'board', 'pdf'];
for (const m of modes) {
  const r = spawnSync(electron, [path.join(__dirname, 'capture-brand-main.js')], { stdio: 'inherit', env: { ...process.env, SMOKE: '1', SMOKE_MODE: m, CAPTURE_OUT: out, CAPTURE_MODE: m }, cwd: path.join(__dirname, '..') });
  if (r.status) console.error('falhou:', m, r.status);
}
