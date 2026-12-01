// Teste da integração com o sistema: roteamento extensão -> modo ("Abrir com", segunda instância, Linux/argv),
// arquivos do Linux (.desktop, XML do shared-mime-info, plano do AppImage, xdg-mime) e a configuração do instalador.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const T = require('../integration/types');
const L = require('../integration/linux');

const root = path.join(__dirname, '..');
const pkg = require('../package.json');

// ---------- roteamento ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'edd-int-'));
const mk = (rel, body = 'x') => { const p = path.join(tmp, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); return p; };
const texDir = path.join(tmp, 'projeto'); mk('projeto/main.tex'); mk('projeto/refs.bib');
mk('vazia/x.txt');
const OPEN = { 'a.docx': 'word', 'a.DOCX': 'word', 'p.xlsx': 'sheet', 'p.xlsm': 'sheet', 'd.csv': 'sheet', 's.pptx': 'slides', 's.ppsx': 'slides', 'doc.pdf': 'pdf', 'q.quadro': 'board' };
for (const [rel, mode] of Object.entries(OPEN)) {
  const p = mk(rel);
  assert.deepStrictEqual(T.routeArgv([p]), { mode, open: p }, `rota de ${rel}`);
}
assert.deepStrictEqual(T.routeArgv([path.join(texDir, 'main.tex')]), { mode: 'latex', root: texDir }, '.tex abre a pasta do projeto');
assert.deepStrictEqual(T.routeArgv([path.join(texDir, 'refs.bib')]), { mode: 'latex', root: texDir }, '.bib dentro de projeto LaTeX abre o projeto');
const bib = mk('solto/a.bib');
assert.deepStrictEqual(T.routeArgv([bib]), { mode: 'library', action: 'import', paths: [bib] }, '.bib fora de projeto LaTeX vai para a Biblioteca');
const ris = mk('r.ris');
assert.deepStrictEqual(T.routeArgv([ris]), { mode: 'library', action: 'import', paths: [ris] }, '.ris vai para a Biblioteca');
assert.deepStrictEqual(T.routeArgv([texDir]), { mode: 'latex', root: texDir }, 'pasta com .tex');
assert.strictEqual(T.routeArgv([path.join(tmp, 'vazia')]), null, 'pasta sem .tex não é projeto');
assert.strictEqual(T.routeArgv([mk('x/y.txt')]), null, 'extensão desconhecida');
assert.strictEqual(T.routeArgv(['--updated', '/S', '--force-run', '.', path.join(tmp, 'nao-existe.docx')], { appDir: root, cwd: tmp }), null, 'flags, "." e arquivos inexistentes são ignorados');
// file:// (Linux %U), caminho relativo ao cwd do segundo processo, flags antes do arquivo, primeiro reconhecido vence
const docx = mk('com espaço/relatório.docx');
assert.strictEqual(T.routeArgv([require('url').pathToFileURL(docx).href]).open, docx, 'file:// com espaço e acento');
assert.strictEqual(T.routeArgv(['--no-sandbox', path.join('com espaço', 'relatório.docx')], { cwd: tmp }).open, docx, 'relativo ao cwd');
assert.strictEqual(T.routeArgv([mk('lixo.txt'), docx, mk('z.pdf')]).mode, 'word', 'primeiro reconhecido');
// todo tipo declarado tem rota
for (const t of T.FILE_TYPES) {
  const r = T.routeArgv([mk(`todos/${t.ext}/arquivo.${t.ext}`)]);
  assert.ok(r, `rota de .${t.ext}`);
  assert.strictEqual(r.mode, t.ext === 'bib' ? 'library' : t.mode, `.${t.ext}`);
}

// ---------- configuração do electron-builder (Windows) ----------
const fa = pkg.build.fileAssociations;
assert.deepStrictEqual(fa.map((a) => a.ext), T.FILE_TYPES.map((t) => t.ext), 'fileAssociations cobre todos os tipos, na ordem');
const names = new Set();
for (const a of fa) {
  const t = T.FILE_TYPES.find((x) => x.ext === a.ext);
  assert.strictEqual(a.name, T.winProgId(a.ext), 'ProgID (o electron-builder usa "name" como ProgID)');
  assert.ok(!names.has(a.name), 'ProgIDs únicos'); names.add(a.name);
  assert.strictEqual(a.description, t.name); assert.strictEqual(a.role, 'Editor');
  const ico = fs.readFileSync(path.join(root, 'build', a.icon));
  assert.strictEqual(ico.readUInt16LE(2), 1, 'é .ico'); assert.ok(ico.readUInt16LE(4) >= 6, 'vários tamanhos');
}
assert.strictEqual(pkg.build.nsis.include, 'build/installer.nsh');
assert.ok(pkg.build.win.legalTrademarks && pkg.build.copyright, 'publisher/copyright definidos');
const nsh = fs.readFileSync(path.join(root, 'build', 'installer.nsh'), 'utf8').replace(/\r/g, '');
for (const e of T.FILE_TYPES.map((t) => t.ext)) assert.ok(nsh.includes(`!insertmacro EDD_REG ${e}\n`), `installer.nsh registra .${e}`);
for (const s of ['RegisteredApplications', 'Capabilities', 'ApplicationName', 'ApplicationDescription', 'ApplicationIcon', 'FileAssociations', 'SupportedTypes', 'EditorDeDocumentos.${EXT}', 'SHChangeNotify', 'customInstall', 'customUnInstall', 'isUpdated', 'DeleteRegKey']) assert.ok(nsh.includes(s), `installer.nsh: ${s}`);

// ---------- Linux: configuração do pacote ----------
const lin = pkg.build.linux;
assert.deepStrictEqual(lin.mimeTypes, T.allMimeTypes(), 'build.linux.mimeTypes = tipos do app');
assert.ok(lin.executableArgs.includes('%F') && lin.category === 'Office' && lin.icon === 'build/icons');
assert.strictEqual(pkg.desktopName, T.DESKTOP_ID);
for (const f of [pkg.build.deb.afterInstall, pkg.build.deb.afterRemove]) assert.ok(fs.existsSync(path.join(root, f)), f);
assert.ok(pkg.build.deb.fpm.some((a) => a.endsWith('=/usr/share/mime/packages/editor-de-documentos.xml')));
assert.strictEqual(fs.readFileSync(path.join(root, 'build/linux/editor-de-documentos.xml'), 'utf8'), L.mimeXml(), 'rode: node scripts/gen-linux-integration.js');
const after = (n) => fs.readFileSync(path.join(root, 'build/linux', n), 'utf8');
for (const c of ['update-mime-database', 'update-desktop-database', 'gtk-update-icon-cache']) { assert.ok(after('after-install.sh').includes(c), `after-install: ${c}`); assert.ok(after('after-remove.sh').includes(c), `after-remove: ${c}`); }
for (const s of L.ICON_SIZES) assert.ok(fs.existsSync(path.join(root, 'build/icons', `${s}x${s}.png`)), `ícone ${s}`);
assert.ok(pkg.build.files.includes('integration/**'));

// ---------- Linux: arquivos gerados ----------
const xml = L.mimeXml();
assert.ok(xml.includes('type="application/x-editor-quadro"') && xml.includes('<glob pattern="*.quadro"'));
assert.ok(!/<mime-type type="application\/pdf"/.test(xml), 'não redefine tipos do sistema');
assert.strictEqual((xml.match(/<mime-type /g) || []).length, (xml.match(/<\/mime-type>/g) || []).length);
const de = L.desktopEntry({ exe: '/home/u/Aplicativos/Editor de Documentos.AppImage' });
assert.ok(de.startsWith('[Desktop Entry]\n'));
assert.ok(/^Exec="\/home\/u\/Aplicativos\/Editor de Documentos\.AppImage" %F$/m.test(de), 'Exec com aspas e %F');
assert.ok(/^Categories=Office;/m.test(de) && /^StartupWMClass=editor-de-documentos$/m.test(de) && /^Icon=editor-de-documentos$/m.test(de) && /^Terminal=false$/m.test(de));
for (const m of T.allMimeTypes()) assert.ok(de.includes(m + ';'), `MimeType ${m}`);
for (const m of ['application/pdf', 'text/csv', 'application/x-editor-quadro', 'text/x-bibtex', 'application/x-research-info-systems', 'application/vnd.ms-excel.sheet.macroEnabled.12']) assert.ok(T.allMimeTypes().includes(m), m);
assert.strictEqual(L.execLine('/usr/bin/x'), '/usr/bin/x %F');
assert.strictEqual(L.execLine('/a/b$c d'), '"/a/b\\\\$c d" %F', 'escapa $ dentro das aspas (duas camadas, conforme a especificação)');

const home = path.join(tmp, 'home'); fs.mkdirSync(home);
const iconDir = path.join(tmp, 'icons'); fs.mkdirSync(iconDir);
for (const s of L.ICON_SIZES) fs.writeFileSync(path.join(iconDir, `${s}x${s}.png`), 'png' + s);
const app1 = '/home/u/Apps/Editor-1.AppImage';
const plan = L.planAppImageIntegration({ appImage: app1, home, iconDir, env: {} });
const data = path.join(home, '.local', 'share');
assert.deepStrictEqual(plan.files.map((f) => path.relative(data, f.dest).replace(/\\/g, '/')), ['applications/editor-de-documentos.desktop', 'mime/packages/editor-de-documentos.xml']);
assert.strictEqual(plan.copies.length, L.ICON_SIZES.length);
assert.ok(plan.copies.every((c) => /icons[\\/]hicolor[\\/]\d+x\d+[\\/]apps[\\/]editor-de-documentos\.png$/.test(c.dest)));
assert.deepStrictEqual(plan.commands.map((c) => c[0]), ['update-desktop-database', 'update-mime-database', 'gtk-update-icon-cache']);
assert.ok(L.planAppImageIntegration({ appImage: app1, home, iconDir, env: { XDG_DATA_HOME: '/x/dados' } }).files[0].dest.replace(/\\/g, '/').startsWith('/x/dados/applications'), 'respeita XDG_DATA_HOME');

(async () => {
  const ran = [];
  const fakeExec = (cmd, args, _o, cb) => { ran.push([cmd, ...args]); cb(cmd === 'gtk-update-icon-cache' ? new Error('ENOENT') : null, ''); };
  await L.applyPlan(plan, { exec: fakeExec });
  const desktop = path.join(data, 'applications', 'editor-de-documentos.desktop');
  assert.ok(fs.readFileSync(desktop, 'utf8').includes(`Exec=${app1} %F`));
  assert.strictEqual(fs.readFileSync(path.join(data, 'icons/hicolor/48x48/apps/editor-de-documentos.png'), 'utf8'), 'png48');
  assert.strictEqual(ran.length, 3, 'comandos ausentes/falhos não interrompem');
  assert.strictEqual(L.desktopFileLocation(home, { XDG_DATA_HOME: data, XDG_DATA_DIRS: '/nada' }), desktop);
  // o updater troca o caminho do AppImage: refazer o plano atualiza o Exec
  const app2 = '/home/u/.local/bin/Editor-2.AppImage';
  await L.applyPlan(L.planAppImageIntegration({ appImage: app2, home, iconDir, env: {} }), { exec: fakeExec });
  const now = fs.readFileSync(desktop, 'utf8');
  assert.ok(now.includes(`Exec=${app2} %F`) && !now.includes('Editor-1'));
  L.removeIntegration({ home, env: {} });
  assert.ok(!fs.existsSync(desktop) && !fs.existsSync(path.join(data, 'mime/packages/editor-de-documentos.xml')));

  // xdg-mime default
  const calls = [];
  const xdg = (cmd, args, _o, cb) => { calls.push(args.join(' ')); cb(null, args[0] === 'query' ? (args[2] === 'text/csv' ? 'outro.desktop\n' : 'editor-de-documentos.desktop\n') : ''); };
  const res = await L.setDefaults(['application/pdf', 'text/csv', 'x/desconhecido'], { exec: xdg });
  assert.ok(calls.includes('default editor-de-documentos.desktop application/pdf'));
  assert.deepStrictEqual(res.map((r) => r.ok), [true, false, false]);
  assert.ok(/outro\.desktop/.test(res[1].message));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('integration-test: ok');
})().catch((e) => { console.error(e); process.exit(1); });
