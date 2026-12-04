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
// versão falsa para os testes do aviso de atualização (sem rede); só a tela inicial e o Documentos a usam
const updateMock = path.join(os.tmpdir(), 'editor-smoke-update.json');
fs.writeFileSync(updateMock, JSON.stringify({ release: { tag_name: 'v99.0.0', name: 'Versão 99', published_at: '2030-01-01T00:00:00Z', body: ['## Novidades', '- Item **novo** de teste', '- Outro item com `codigo`'].join(String.fromCharCode(10)), assets: [{ name: 'Editor-de-Documentos-Setup-99.0.0.exe', size: 1000, browser_download_url: 'https://example.invalid/x' }, { name: 'Editor-de-Documentos-99.0.0-amd64.deb', size: 1000, browser_download_url: 'https://example.invalid/x' }, { name: 'Editor-de-Documentos-99.0.0-x86_64.AppImage', size: 1000, browser_download_url: 'https://example.invalid/x' }, { name: 'SHA256SUMS.txt', size: 10, browser_download_url: 'https://example.invalid/s' }] } }));
const libDir = path.join(os.tmpdir(), 'editor-smoke-biblioteca-' + mode); // biblioteca descartável: a real do usuário nunca é tocada
if (mode === 'library' || mode === 'library-reader' || mode === 'nav-library' || mode === 'nav-latex' || mode === 'nav-pdf') fs.rmSync(libDir, { recursive: true, force: true });
// leitor da Biblioteca: respostas simuladas do dicionário/Wikipédia/tradução (sem rede)
const lookupMock = path.join(os.tmpdir(), 'editor-smoke-lookup.json');
if (mode === 'library-reader' || mode === 'nav-library') fs.writeFileSync(lookupMock, JSON.stringify({
  define: { word: 'aprendizagem', lang: 'pt', source: 'pt.wiktionary.org', url: 'https://pt.wiktionary.org/wiki/aprendizagem', entries: [{ pos: 'Substantivo', defs: ['ato ou efeito de aprender', 'tempo em que se aprende um ofício'] }] },
  wiki: { title: 'Aprendizado de máquina', lang: 'pt', description: 'subcampo da inteligência artificial', extract: 'Aprendizado de máquina é um subcampo da inteligência artificial dedicado ao desenvolvimento de algoritmos.', thumbnail: '', url: 'https://pt.wikipedia.org/wiki/Aprendizado_de_m%C3%A1quina' },
  translate: { text: 'Deep learning allows computational models to learn representations of data.', from: 'pt', to: 'en', service: 'MyMemory', note: 'traduzido por MyMemory (serviço gratuito)', googleUrl: 'https://translate.google.com/?sl=pt&tl=en' },
  engine: { claude: false },
}));
const env = { ...process.env, GH_CMD: path.join(__dirname, 'fake-gh.js'), ...(mode === 'library-reader' || mode === 'nav-library' ? { LOOKUP_MOCK: lookupMock } : {}), SMOKE: '1', SMOKE_MODE: mode, SMOKE_SAVE: path.join(os.tmpdir(), 'smoke-salvo.docx'), ...(mode === 'slides' ? { SMOKE_SAVE_SLIDES: path.join(os.tmpdir(), 'smoke-salvo.pptx') } : {}), ...(/^pdf/.test(mode) ? { SMOKE_SAVE_PDF: process.env.SMOKE_SAVE_PDF || path.join(os.tmpdir(), 'smoke-salvo-' + mode + '.pdf') } : {}), ...(mode === 'board' ? { SMOKE_SAVE_BOARD: process.env.SMOKE_SAVE_BOARD || path.join(os.tmpdir(), 'smoke-salvo.quadro'), SMOKE_BOARD_OUT: process.env.SMOKE_BOARD_OUT || path.join(os.tmpdir(), 'smoke-board-out') } : {}), ...(['word', 'start', 'nav-word', 'nav-start'].includes(mode) ? { UPDATE_MOCK: process.env.UPDATE_MOCK || updateMock } : {}), ...(mode === 'library' || mode === 'library-reader' || mode === 'nav-latex' || mode === 'nav-pdf' || mode === 'nav-library' ? { SMOKE_LIBRARY_DIR: libDir } : {}), SMOKE_LATEX_DIR: latexDir, SMOKE_NODE: process.execPath };
const r = spawnSync(electron, ['.'], { stdio: 'inherit', env, cwd: path.join(__dirname, '..') });
process.exit(r.status ?? 1);
