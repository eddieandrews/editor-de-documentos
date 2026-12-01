// Integração com a área de trabalho Linux: gera o XML do shared-mime-info, a entrada .desktop e o plano de instalação
// "do usuário" do AppImage (~/.local/share), e define o aplicativo padrão com xdg-mime.
// Os mesmos geradores produzem os arquivos do .deb (scripts/gen-linux-integration.js) e os do AppImage (em tempo de execução).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { APP_NAME, LINUX_ID, DESKTOP_ID, FILE_TYPES, allMimeTypes } = require('./types');

const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Tipos que o shared-mime-info não conhece (ou que só as versões novas conhecem) ficam definidos aqui.
const customMimeTypes = () => FILE_TYPES.filter((t) => t.own || t.custom);

function mimeXml() {
  const items = customMimeTypes().map((t) => `  <mime-type type="${t.mime}">
    <comment>${xmlEsc(t.name)}</comment>
    <comment xml:lang="pt_BR">${xmlEsc(t.name)}</comment>
    <glob pattern="*.${t.ext}" weight="60"/>
    <icon name="${LINUX_ID}"/>
    <generic-icon name="x-office-document"/>
  </mime-type>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">\n${items.join('\n')}\n</mime-info>\n`;
}

const COMMENT = 'Documentos, planilhas, apresentações, PDF e LaTeX';
const KEYWORDS = 'docx;xlsx;pptx;pdf;latex;tex;planilha;documento;apresentação;quadro;csv;bib;';

// Exec: caminho do executável (aspas quando preciso, conforme a especificação) + %F
function execLine(exe) {
  const q = /[\s"'`\\<>~|&;$*?#()]/.test(exe) ? `"${exe.replace(/(["`$\\])/g, '\\$1').replace(/\\/g, '\\\\')}"` : exe;
  return `${q} %F`;
}

function desktopEntry({ exe, tryExec = true, extra = [] } = {}) {
  const lines = [
    '[Desktop Entry]',
    `Name=${APP_NAME}`,
    `Comment=${COMMENT}`,
    `Exec=${execLine(exe)}`,
    ...(tryExec && exe.startsWith('/') ? [`TryExec=${exe}`] : []),
    'Terminal=false',
    'Type=Application',
    `Icon=${LINUX_ID}`,
    `StartupWMClass=${LINUX_ID}`,
    'Categories=Office;WordProcessor;Spreadsheet;Presentation;',
    `MimeType=${allMimeTypes().join(';')};`,
    `Keywords=${KEYWORDS}`,
    'StartupNotify=true',
    ...extra,
  ];
  return lines.join('\n') + '\n';
}

const dataHome = (home, env = process.env) => env.XDG_DATA_HOME || path.join(home, '.local', 'share');

// Plano de instalação do AppImage (puro: não toca no disco). iconDir tem <tamanho>x<tamanho>.png
function planAppImageIntegration({ appImage, home, iconDir, env = process.env }) {
  const data = dataHome(home, env);
  const files = [
    { dest: path.join(data, 'applications', DESKTOP_ID), content: desktopEntry({ exe: appImage, extra: ['X-AppImage-Integrate=false'] }) },
    { dest: path.join(data, 'mime', 'packages', `${LINUX_ID}.xml`), content: mimeXml() },
  ];
  const copies = ICON_SIZES.map((s) => ({ dest: path.join(data, 'icons', 'hicolor', `${s}x${s}`, 'apps', `${LINUX_ID}.png`), from: path.join(iconDir, `${s}x${s}.png`) }));
  const commands = [
    ['update-desktop-database', [path.join(data, 'applications')]],
    ['update-mime-database', [path.join(data, 'mime')]],
    ['gtk-update-icon-cache', ['-f', '-t', path.join(data, 'icons', 'hicolor')]],
  ];
  return { files, copies, commands };
}

function runOptional(cmd, args, exec = execFile) {
  return new Promise((resolve) => { try { exec(cmd, args, { timeout: 30000 }, (err, out) => resolve({ cmd, ok: !err, out: String(out || '') })); } catch { resolve({ cmd, ok: false, out: '' }); } });
}

async function applyPlan(plan, { exec = execFile } = {}) {
  for (const f of plan.files) { fs.mkdirSync(path.dirname(f.dest), { recursive: true }); fs.writeFileSync(f.dest, f.content, f.dest.endsWith('.desktop') ? { mode: 0o755 } : undefined); }
  for (const c of plan.copies) { try { if (fs.existsSync(c.from)) { fs.mkdirSync(path.dirname(c.dest), { recursive: true }); fs.copyFileSync(c.from, c.dest); } } catch { /* ícone opcional */ } }
  const ran = [];
  for (const [cmd, args] of plan.commands) ran.push(await runOptional(cmd, args, exec)); // ausentes: ignora
  return ran;
}

function removeIntegration({ home, env = process.env }) {
  const data = dataHome(home, env);
  const targets = [path.join(data, 'applications', DESKTOP_ID), path.join(data, 'mime', 'packages', `${LINUX_ID}.xml`), ...ICON_SIZES.map((s) => path.join(data, 'icons', 'hicolor', `${s}x${s}`, 'apps', `${LINUX_ID}.png`))];
  for (const t of targets) { try { fs.rmSync(t, { force: true }); } catch { /* já não existe */ } }
  return plan0(data);
}
const plan0 = (data) => [['update-desktop-database', [path.join(data, 'applications')]], ['update-mime-database', [path.join(data, 'mime')]]];

// onde o .desktop do app está instalado (deb: /usr/share/applications; AppImage integrado: ~/.local/share)
function desktopFileLocation(home, env = process.env) {
  const dirs = [path.join(dataHome(home, env), 'applications'), ...(env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean).map((d) => path.join(d, 'applications'))];
  return dirs.map((d) => path.join(d, DESKTOP_ID)).find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
}

// xdg-mime default <desktop> <mime>... e confere com xdg-mime query default
async function setDefaults(mimes, { exec = execFile } = {}) {
  const known = new Set(allMimeTypes());
  const results = [];
  for (const mime of mimes) {
    if (!known.has(mime)) { results.push({ mime, ok: false, message: 'Tipo desconhecido.' }); continue; }
    const set = await runOptional('xdg-mime', ['default', DESKTOP_ID, mime], exec);
    if (!set.ok) { results.push({ mime, ok: false, message: 'O comando xdg-mime falhou ou não está instalado.' }); continue; }
    const q = await runOptional('xdg-mime', ['query', 'default', mime], exec);
    const cur = q.out.trim();
    results.push({ mime, ok: cur === DESKTOP_ID, current: cur, message: cur === DESKTOP_ID ? 'Definido.' : `Continua como ${cur || 'nenhum'}.` });
  }
  return results;
}

module.exports = { ICON_SIZES, mimeXml, desktopEntry, execLine, planAppImageIntegration, applyPlan, removeIntegration, desktopFileLocation, setDefaults, dataHome, customMimeTypes };
