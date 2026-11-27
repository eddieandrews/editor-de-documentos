// Gera os pacotes da interface: Documentos (Word), tela inicial, LaTeX, Planilhas, Apresentações, Quadro branco e as janelas de apresentação.
const esbuild = require('esbuild');
const path = require('path');

const root = path.join(__dirname, '..');
// dados do pdf.js (mapas de caracteres, fontes padrão, decodificadores wasm de JPEG 2000/JBIG2 e perfis ICC)
const fs = require('fs');
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) fs.cpSync(path.join(root, 'node_modules/pdfjs-dist', d), path.join(root, 'pdfjs', d), { recursive: true });
const common = { bundle: true, target: 'chrome130', logLevel: 'warning', absWorkingDir: root, legalComments: 'none' };
Promise.all([
  esbuild.build({ ...common, entryPoints: ['src/renderer.js'], outfile: 'renderer.bundle.js' }),
  esbuild.build({ ...common, entryPoints: ['src/start.js'], outfile: 'start.bundle.js' }),
  esbuild.build({ ...common, entryPoints: ['src/latex/main.js'], outfile: 'latex.bundle.js' }),
  esbuild.build({ ...common, entryPoints: ['src/present.js'], outfile: 'present.bundle.js' }),
  esbuild.build({ ...common, entryPoints: ['src/sheet/main.js'], outfile: 'sheet.bundle.js' }),
  esbuild.build({ ...common, entryPoints: ['src/slides/main.js'], outfile: 'slides.bundle.js' }),
  esbuild.build({ ...common, entryPoints: ['src/slides/show.js'], outfile: 'show.bundle.js' }),
  esbuild.build({ ...common, entryPoints: ['src/pdf/main.js'], outfile: 'pdf.bundle.js' }),
  esbuild.build({ ...common, entryPoints: ['src/board/main.js'], outfile: 'board.bundle.js' }),
]).catch(() => process.exit(1));
