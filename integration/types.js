// Tipos de arquivo do aplicativo: fonte única para a associação no Windows (package.json > build.fileAssociations,
// build/installer.nsh), no Linux (tipos MIME, .desktop, XML do shared-mime-info) e para o roteamento do "Abrir com".
// Módulo CommonJS puro (sem Electron), testado em scripts/integration-test.js.
const path = require('path');
const { fileURLToPath } = require('url');

const APP_NAME = 'Editor de Documentos';
const LINUX_ID = 'editor-de-documentos';
const DESKTOP_ID = `${LINUX_ID}.desktop`;
const WIN_PROGID_PREFIX = 'EditorDeDocumentos';

// ext: extensão sem ponto | mode: modo do app | logo: id em src/logos.js (ícone do tipo) | mime: tipo principal
// aliases: outros MIME aceitos | name: nome amigável (Windows e Linux) | default: o app é o padrão natural do tipo
const FILE_TYPES = [
  { ext: 'docx', mode: 'word', logo: 'word', name: 'Documento do Word', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { ext: 'xlsx', mode: 'sheet', logo: 'sheet', name: 'Planilha do Excel', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { ext: 'xlsm', mode: 'sheet', logo: 'sheet', name: 'Planilha do Excel com macros', mime: 'application/vnd.ms-excel.sheet.macroEnabled.12' },
  { ext: 'csv', mode: 'sheet', logo: 'sheet', name: 'Planilha CSV', mime: 'text/csv' },
  { ext: 'pptx', mode: 'slides', logo: 'slides', name: 'Apresentação do PowerPoint', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  { ext: 'tex', mode: 'latex', logo: 'latex', name: 'Documento LaTeX', mime: 'text/x-tex', aliases: ['application/x-tex'] },
  { ext: 'bib', mode: 'latex', logo: 'latex', name: 'Bibliografia BibTeX', mime: 'text/x-bibtex' },
  { ext: 'pdf', mode: 'pdf', logo: 'pdf', name: 'Documento PDF', mime: 'application/pdf' },
  { ext: 'quadro', mode: 'board', logo: 'board', name: 'Quadro branco', mime: 'application/x-editor-quadro', own: true },
  { ext: 'ris', mode: 'library', logo: 'library', name: 'Referências RIS', mime: 'application/x-research-info-systems', custom: true },
];

const winProgId = (ext) => `${WIN_PROGID_PREFIX}.${ext}`;
const allMimeTypes = () => [...new Set(FILE_TYPES.flatMap((t) => [t.mime, ...(t.aliases || [])]))];

// ---------- roteamento: caminhos recebidos (argv) -> o que a janela deve abrir ----------
const SLIDES_RE = /\.(pptx|ppsx|potx|pptm)$/i;
const SHEET_RE = /\.(xlsx|xlsm|csv)$/i;

// converte argv em caminhos existentes (aceita file:// e caminhos relativos ao cwd do segundo processo)
function extractPaths(argv, { cwd = process.cwd(), fs = require('fs'), appDir = '' } = {}) {
  const out = [];
  for (const raw of argv || []) {
    if (typeof raw !== 'string' || !raw || raw.startsWith('-')) continue;
    let a = raw;
    if (/^file:\/\//i.test(a)) { try { a = fileURLToPath(a); } catch { continue; } }
    a = path.resolve(cwd, a);
    if (a === path.resolve(cwd, '.') && raw === '.') continue;
    if (appDir && a === path.resolve(appDir)) continue;
    try { if (!fs.existsSync(a)) continue; } catch { continue; }
    out.push(a);
  }
  return out;
}

// Retorna { mode, open | root | action, paths } ou null. Vale o primeiro caminho reconhecido (na ordem recebida).
function routePath(p, { fs = require('fs') } = {}) {
  const isDir = (a) => { try { return fs.statSync(a).isDirectory(); } catch { return false; } };
  const hasTex = (d) => { try { return fs.readdirSync(d).some((f) => /\.tex$/i.test(f)); } catch { return false; } };
  const base = path.basename(p);
  if (isDir(p)) return hasTex(p) ? { mode: 'latex', root: p } : null; // pasta só conta como projeto LaTeX se tiver algum .tex
  if (/\.docx$/i.test(base)) return { mode: 'word', open: p };
  if (/\.tex$/i.test(base)) return { mode: 'latex', root: path.dirname(p) };
  // .bib: dentro de um projeto LaTeX abre o projeto; solto numa pasta qualquer vira importação para a Biblioteca
  if (/\.bib$/i.test(base)) return hasTex(path.dirname(p)) ? { mode: 'latex', root: path.dirname(p) } : { mode: 'library', action: 'import', paths: [p] };
  if (/\.(ris|bibtex|enw)$/i.test(base)) return { mode: 'library', action: 'import', paths: [p] };
  if (SHEET_RE.test(base)) return { mode: 'sheet', open: p };
  if (SLIDES_RE.test(base)) return { mode: 'slides', open: p };
  if (/\.quadro$/i.test(base)) return { mode: 'board', open: p };
  if (/\.pdf$/i.test(base)) return { mode: 'pdf', open: p };
  return null;
}

function routeArgv(argv, opts = {}) {
  for (const p of extractPaths(argv, opts)) {
    const r = routePath(p, opts);
    if (r) return r;
  }
  return null;
}

module.exports = { APP_NAME, LINUX_ID, DESKTOP_ID, WIN_PROGID_PREFIX, FILE_TYPES, winProgId, allMimeTypes, extractPaths, routePath, routeArgv };
