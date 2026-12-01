// Gera os pacotes da interface: Documentos (Word), tela inicial, LaTeX, Planilhas, Apresentações, Quadro branco e as janelas de apresentação.
const esbuild = require('esbuild');
const path = require('path');

const root = path.join(__dirname, '..');
// dados do pdf.js (mapas de caracteres, fontes padrão, decodificadores wasm de JPEG 2000/JBIG2 e perfis ICC)
const fs = require('fs');
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) fs.cpSync(path.join(root, 'node_modules/pdfjs-dist', d), path.join(root, 'pdfjs', d), { recursive: true });
// pdf.js para o processo principal (extração de DOI/título de PDFs importados na Biblioteca; library/pdfmeta.js)
fs.mkdirSync(path.join(root, 'pdfjs/lib'), { recursive: true });
for (const f of ['pdf.mjs', 'pdf.worker.mjs']) fs.copyFileSync(path.join(root, 'node_modules/pdfjs-dist/legacy/build', f), path.join(root, 'pdfjs/lib', f));
// editor de fórmulas: CSS do KaTeX com as fontes woff2 embutidas (data URL) para funcionar offline/empacotado
{
  const kd = path.join(root, 'node_modules/katex/dist');
  let css = fs.readFileSync(path.join(kd, 'katex.min.css'), 'utf8');
  css = css.replace(/src:\s*url\(([^)]*?\.woff2)\)\s*format\("woff2"\)[^;}]*/g, (_m, u) => `src:url(data:font/woff2;base64,${fs.readFileSync(path.join(kd, u.replace(/['"]/g, ''))).toString('base64')}) format("woff2")`);
  fs.writeFileSync(path.join(root, 'src/formula/assets.generated.js'), `// gerado por scripts/build.js\nexport const katexCss = ${JSON.stringify(css)};\nexport const formulaCss = ${JSON.stringify(fs.readFileSync(path.join(root, 'src/formula/formula.css'), 'utf8'))};\n`);
}
// modo LaTeX (visual e pré-visualização de fórmulas): katex/katex.min.css com as fontes woff2 embutidas, carregado por latex.html
{
  const kd = path.join(root, 'node_modules/katex/dist');
  const css = fs.readFileSync(path.join(kd, 'katex.min.css'), 'utf8')
    .replace(/src:\s*url\(([^)]*?\.woff2)\)\s*format\("woff2"\)[^;}]*/g, (_m, u) => `src:url(data:font/woff2;base64,${fs.readFileSync(path.join(kd, u.replace(/['"]/g, ''))).toString('base64')}) format("woff2")`);
  fs.mkdirSync(path.join(root, 'katex'), { recursive: true });
  fs.writeFileSync(path.join(root, 'katex/katex.min.css'), css);
}
const common = { bundle: true, target: 'chrome130', logLevel: 'warning', absWorkingDir: root, legalComments: 'none' };
// Biblioteca: o leitor (src/library/reader) e as telas de estudo são de outro módulo; se ainda não existirem, usa-se um substituto inofensivo
const optional = (alias, rel, stub) => ({ name: 'opt-' + alias, setup(b) { b.onResolve({ filter: new RegExp(`^@${alias}$`) }, () => ({ path: path.join(root, fs.existsSync(path.join(root, rel)) ? rel : stub) })); } });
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
  esbuild.build({ ...common, entryPoints: ['src/library/main.js'], outfile: 'library.bundle.js', plugins: [optional('reader', 'src/library/reader/index.js', 'src/library/readerStub.js'), optional('study', 'src/library/reader/study.js', 'src/library/studyStub.js')] }),
  esbuild.build({ ...common, entryPoints: ['src/library/reader/host.js'], outfile: 'library-reader.bundle.js' }), // página de teste do leitor/estudo (smoke library-reader)
]).catch(() => process.exit(1));
