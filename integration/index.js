// Integração com o sistema: "Definir como aplicativo padrão…" (Windows e Linux) e "Integrar ao sistema" do AppImage.
// Canais IPC (via window.api.call): system:default-info | system:set-defaults | system:open-default-apps |
// system:integrate | system:unintegrate. Respostas { ok, value | error }.
const { app, dialog, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const linux = require('./linux');
const { FILE_TYPES, APP_NAME } = require('./types');

const WIN_SETTINGS_URI = `ms-settings:defaultapps?registeredAppUser=${encodeURIComponent(APP_NAME)}`;

module.exports = function register(ipcMain, getWin) {
  const platform = process.platform;
  const appImage = platform === 'linux' && !!process.env.APPIMAGE ? process.env.APPIMAGE : '';
  const prefsFile = () => path.join(app.getPath('userData'), 'integration.json');
  const readPrefs = () => { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; } };
  const writePrefs = (p) => { try { fs.writeFileSync(prefsFile(), JSON.stringify(p)); } catch { /* sem permissão */ } };
  const iconDir = () => path.join(process.resourcesPath || '', 'icons');
  const wrap = (fn) => async (_e, a) => { try { return { ok: true, value: await fn(a || {}) }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } };

  // instala (ou atualiza) os arquivos de ~/.local/share apontando para o AppImage atual
  async function integrate(p = appImage) {
    if (!p) throw new Error('Só o AppImage precisa de integração (o pacote .deb já se instala no sistema).');
    const plan = linux.planAppImageIntegration({ appImage: p, home: os.homedir(), iconDir: iconDir() });
    await linux.applyPlan(plan);
    const prefs = readPrefs();
    writePrefs({ ...prefs, choice: 'yes', appImage: p, version: app.getVersion() });
    return { appImage: p };
  }
  async function unintegrate() {
    for (const [cmd, args] of linux.removeIntegration({ home: os.homedir() })) { try { require('child_process').execFile(cmd, args, () => {}); } catch { /* ausente */ } }
    writePrefs({ ...readPrefs(), choice: 'never' });
    return {};
  }

  const info = () => {
    const prefs = readPrefs();
    const desktopFile = platform === 'linux' ? linux.desktopFileLocation(os.homedir()) : null;
    return {
      platform, appImage: !!appImage, integrated: !!desktopFile, desktopFile,
      packaged: app.isPackaged,
      types: FILE_TYPES.map((t) => ({ ext: t.ext, name: t.name, mime: t.mime, aliases: t.aliases || [] })),
      choice: prefs.choice || '',
    };
  };

  ipcMain.handle('system:default-info', wrap(info));
  ipcMain.handle('system:set-defaults', wrap(async ({ mimes }) => linux.setDefaults(Array.isArray(mimes) ? mimes.map(String) : [])));
  ipcMain.handle('system:open-default-apps', wrap(async () => { await shell.openExternal(platform === 'win32' ? WIN_SETTINGS_URI : 'ms-settings:defaultapps'); return {}; }));
  ipcMain.handle('system:integrate', wrap(() => integrate()));
  ipcMain.handle('system:unintegrate', wrap(() => unintegrate()));

  // AppImage: depois de abrir (e depois de cada atualização) oferece a integração uma vez; se já aceitou, só mantém o caminho em dia
  async function offerOrRefresh() {
    if (!appImage || process.env.SMOKE || !app.isPackaged) return;
    const prefs = readPrefs();
    if (prefs.choice === 'yes') {
      if (prefs.appImage !== appImage || prefs.version !== app.getVersion() || !linux.desktopFileLocation(os.homedir())) await integrate().catch(() => {});
      return;
    }
    if (prefs.choice === 'never' || prefs.askedVersion === app.getVersion()) return;
    writePrefs({ ...prefs, askedVersion: app.getVersion() });
    const win = getWin();
    const { response } = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
      type: 'question', title: 'Integrar ao sistema', noLink: true, defaultId: 0, cancelId: 1,
      buttons: ['Integrar ao sistema', 'Agora não', 'Não perguntar mais'],
      message: 'Integrar o Editor de Documentos ao sistema?',
      detail: 'Cria o atalho no menu de aplicativos e registra os tipos de arquivo (.docx, .xlsx, .pptx, .pdf, .tex, .quadro…), para abrir arquivos com um duplo clique e escolher o aplicativo padrão. Nada é instalado fora da sua pasta pessoal (~/.local/share).',
    });
    if (response === 0) { try { await integrate(); } catch (e) { dialog.showErrorBox('Integrar ao sistema', String((e && e.message) || e)); } }
    else if (response === 2) writePrefs({ ...readPrefs(), choice: 'never' });
  }
  if (appImage) app.whenReady().then(() => setTimeout(() => { offerOrRefresh().catch(() => {}); }, 4000).unref?.());

  return { integrate, refreshPath: (p) => (readPrefs().choice === 'yes' ? integrate(p).catch(() => {}) : Promise.resolve()), WIN_SETTINGS_URI };
};
