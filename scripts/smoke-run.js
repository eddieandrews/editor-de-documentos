// Roda o aplicativo real em modo de teste.
// Uso: node scripts/smoke-run.js [word|latex|start]
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const electron = require('electron');

const mode = process.argv[2] || process.env.SMOKE_MODE || 'word';
const latexDir = path.join(os.tmpdir(), 'editor-smoke-latex');
fs.mkdirSync(latexDir, { recursive: true });
const env = { ...process.env, SMOKE: '1', SMOKE_MODE: mode, SMOKE_SAVE: path.join(os.tmpdir(), 'smoke-salvo.docx'), ...(mode === 'slides' ? { SMOKE_SAVE_SLIDES: path.join(os.tmpdir(), 'smoke-salvo.pptx') } : {}), ...(/^pdf/.test(mode) ? { SMOKE_SAVE_PDF: process.env.SMOKE_SAVE_PDF || path.join(os.tmpdir(), 'smoke-salvo-' + mode + '.pdf') } : {}), ...(mode === 'board' ? { SMOKE_SAVE_BOARD: process.env.SMOKE_SAVE_BOARD || path.join(os.tmpdir(), 'smoke-salvo.quadro'), SMOKE_BOARD_OUT: process.env.SMOKE_BOARD_OUT || path.join(os.tmpdir(), 'smoke-board-out') } : {}), SMOKE_LATEX_DIR: latexDir, SMOKE_NODE: process.execPath };
const r = spawnSync(electron, ['.'], { stdio: 'inherit', env, cwd: path.join(__dirname, '..') });
process.exit(r.status ?? 1);
