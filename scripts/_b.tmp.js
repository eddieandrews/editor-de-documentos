const esbuild = require('C:/Users/eddie/Clones/word-clone/node_modules/esbuild');
const root='C:/Users/eddie/Clones/word-clone';
const common = { bundle: true, target: 'chrome130', logLevel: 'warning', absWorkingDir: root, legalComments: 'none' };
const only=(process.argv[2]||'renderer,latex,sheet,slides,pdf,board,start').split(',');
const map={renderer:['src/renderer.js','renderer.bundle.js'],latex:['src/latex/main.js','latex.bundle.js'],sheet:['src/sheet/main.js','sheet.bundle.js'],slides:['src/slides/main.js','slides.bundle.js'],pdf:['src/pdf/main.js','pdf.bundle.js'],board:['src/board/main.js','board.bundle.js'],start:['src/start.js','start.bundle.js']};
Promise.all(only.map(k=>esbuild.build({...common,entryPoints:[map[k][0]],outfile:map[k][1]}))).then(()=>console.log('ok')).catch(()=>process.exit(1));
