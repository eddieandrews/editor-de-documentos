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
// versão falsa para os testes do aviso de atualização (sem rede nem gh); só a tela inicial e o Documentos a usam
const updateMock = path.join(os.tmpdir(), 'editor-smoke-update.json');
fs.writeFileSync(updateMock, JSON.stringify({ release: { tagName: 'v99.0.0', name: 'Versão 99', publishedAt: '2030-01-01T00:00:00Z', body: ['## Novidades', '- Item **novo** de teste', '- Outro item com `codigo`'].join(String.fromCharCode(10)), assets: [{ name: 'Editor-de-Documentos-Setup-99.0.0.exe', size: 1000 }, { name: 'Editor-de-Documentos-99.0.0-amd64.deb', size: 1000 }, { name: 'Editor-de-Documentos-99.0.0-x86_64.AppImage', size: 1000 }] } }));
const env = { ...process.env, SMOKE: '1', SMOKE_MODE: mode, SMOKE_SAVE: path.join(os.tmpdir(), 'smoke-salvo.docx'), ...(mode === 'slides' ? { SMOKE_SAVE_SLIDES: path.join(os.tmpdir(), 'smoke-salvo.pptx') } : {}), ...(/^pdf/.test(mode) ? { SMOKE_SAVE_PDF: process.env.SMOKE_SAVE_PDF || path.join(os.tmpdir(), 'smoke-salvo-' + mode + '.pdf') } : {}), ...(mode === 'board' ? { SMOKE_SAVE_BOARD: process.env.SMOKE_SAVE_BOARD || path.join(os.tmpdir(), 'smoke-salvo.quadro'), SMOKE_BOARD_OUT: process.env.SMOKE_BOARD_OUT || path.join(os.tmpdir(), 'smoke-board-out') } : {}), ...(['word', 'start'].includes(mode) ? { UPDATE_MOCK: process.env.UPDATE_MOCK || updateMock } : {}), SMOKE_LATEX_DIR: latexDir, SMOKE_NODE: process.execPath };
const r = spawnSync(electron, ['.'], { stdio: 'inherit', env, cwd: path.join(__dirname, '..') });
process.exit(r.status ?? 1);
