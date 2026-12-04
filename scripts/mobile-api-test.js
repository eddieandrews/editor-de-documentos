// Teste do atendimento mobile: carrega mobile/www em uma janela Electron OCULTA (plugins do Capacitor em modo web, seletor de
// arquivos simulado por window.__mobileTest) e verifica: cada página sobe sem erros e abrir->editar->salvar->reabrir funciona
// para docx/xlsx/pptx/pdf/quadro pelo window.api. Uso: node scripts/mobile-api-test.js (rode antes: node scripts/build-mobile.js --no-sync)
const path = require('path');
const fs = require('fs');
if (!process.versions.electron) {
  const r = require('child_process').spawnSync(require('electron'), [__filename], { stdio: 'inherit', env: { ...process.env, ELECTRON_ENABLE_LOGGING: '' } });
  process.exit(r.status === null ? 1 : r.status);
}
const { app, BrowserWindow } = require('electron');
const www = path.join(__dirname, '../mobile/www');
let fail = 0;
const check = (c, m) => { if (!c) { fail++; console.log('  FALHOU:', m); } else console.log('  ok:', m); };
const PAGES = ['start', 'index', 'sheet', 'slides', 'latex', 'board', 'pdf', 'library'];

app.on('window-all-closed', () => {});
app.disableHardwareAcceleration();
app.setPath('userData', require('path').join(require('os').tmpdir(), 'mobile-api-test-' + process.pid));
app.whenReady().then(async () => {
  if (!fs.existsSync(path.join(www, 'mobile-api.js'))) { console.log('mobile/www ausente: rode node scripts/build-mobile.js --no-sync'); process.exit(1); }
  const open = async (page) => {
    const w = new BrowserWindow({ show: false, width: 420, height: 860, webPreferences: { contextIsolation: false, nodeIntegration: false, backgroundThrottling: false } });
    const errors = [];
    w.webContents.on('render-process-gone', (_e, d) => console.log('  [renderer gone]', d.reason));
    w.webContents.on('did-fail-load', (_e, c, d) => console.log('  [fail-load]', c, d));
    w.webContents.on('console-message', (_e, level, message) => { if ((level >= 3 || /persist/.test(message)) && !/Failed to load resource|favicon|em breve/.test(message)) errors.push(message); });
    await w.loadFile(path.join(www, page + '.html')).catch((e) => errors.push('load: ' + e.message));
    await new Promise((r) => setTimeout(r, 1500));
    return { w, errors, ev: (js) => w.webContents.executeJavaScript(js, true) };
  };

  console.log('páginas:');
  for (const p of PAGES) {
    const { w, errors, ev } = await open(p);
    const hasApi = await ev("!!(window.api && window.api.platform === 'android' && window.api.call && window.api.library)");
    const uncaught = await ev('window.__errs || []').catch(() => []);
    check(hasApi && !errors.length && !uncaught.length, `${p}.html sobe sem erros${errors.length ? ' | ' + errors.slice(0, 2).join(' | ') : ''}`);
    w.destroy();
  }

  console.log('round-trips (window.api -> shim):');
  const { w, ev } = await open('start');
  const run = (body) => ev(`(async () => { const T = (window.__mobileTest = window.__mobileTest || {}); T.askName = (_t, v) => T.name || v; const api = window.api; ${body} })().catch((e) => 'ERRO: ' + (e && e.message))`);
  // docx
  let r = await run(`
    T.name = 'teste.docx';
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Olá mundo móvel' }] }] };
    const s = await api.saveDocx({ doc, page: { size: 'A4', width: 21, height: 29.7, orientation: 'portrait', margins: { top: 2.5, right: 3, bottom: 2.5, left: 3 } }, title: 'T', saveAs: true });
    const o = await api.openPath(s.path);
    return JSON.stringify({ path: s.path, txt: JSON.stringify(o.doc || o) });`);
  check(/Olá mundo móvel/.test(r) && /teste\.docx/.test(r), 'docx: salvar -> abrir preserva o texto');
  // docx pelo seletor de arquivos (abrir)
  r = await run(`
    const exported = await api.openPath('/Documents/Editor de Documentos/teste.docx');
    const bytes = await window.__mobile.invoke('word:open-path', { path: '/Documents/Editor de Documentos/teste.docx' });
    return bytes.ok ? 'ok' : bytes.error;`);
  check(r === 'ok', 'docx: abrir por caminho via canal');
  // xlsx (CSV -> modelo -> xlsx -> reabrir)
  r = await run(`
    T.pick = async () => [{ name: 'dados.csv', bytes: new TextEncoder().encode('a;b\\n1;Olá\\n2;3') }];
    const o = await api.call('sheet:open');
    if (!o.ok) return 'ERRO ' + o.error;
    T.name = 'pasta.xlsx';
    const m = o.value.model; for (const c of Object.values(m.sheets[0].cells)) c.v = isNaN(c.input) ? c.input : Number(c.input);
    const sv = await api.call('sheet:save', { model: m, saveAs: true, suggested: 'pasta.xlsx' });
    if (!sv.ok) return 'ERRO ' + sv.error;
    const b = await api.call('sheet:open-path', { path: sv.value.path });
    return JSON.stringify(b.ok ? b.value.model.sheets[0] : b.error);`);
  check(/Olá/.test(r), 'xlsx: CSV -> salvar .xlsx -> reabrir preserva células ' + (/Olá/.test(r) ? '' : r.slice(0, 300)));
  // pptx
  r = await run(`
    T.name = 'apres.pptx';
    const deck = { themeResolved: { fontTitle: 'Arial', fontBody: 'Arial', bg: '#ffffff', text: '#000000' }, size: { w: 960, h: 540 }, media: {}, slides: [{ bgResolved: { color: '#ffffff' }, elements: [{ id: 'e1', type: 'text', x: 40, y: 40, w: 400, h: 80, html: 'Slide móvel' }] }] };
    const sv = await api.call('slides:save', { deck, saveAs: true, suggested: 'apres.pptx' });
    if (!sv.ok) return 'ERRO ' + sv.error;
    const o = await api.call('slides:open-path', { path: sv.value.path });
    return JSON.stringify(o.ok ? o.value : o.error);`);
  check(/Slide móvel/.test(r), 'pptx: salvar -> abrir preserva o texto');
  // pdf
  r = await run(`
    T.name = 'novo.pdf';
    const doc = { name: 'Teste', path: null, sources: {}, pages: [{ src: null, size: { w: 400, h: 300 }, rotate: 0, objs: [], removeAnnots: [], raster: null }, { src: null, size: { w: 400, h: 300 }, rotate: 0, objs: [], removeAnnots: [], raster: null }], fields: {} };
    const sv = await api.call('pdf:save', { doc, saveAs: true });
    if (!sv.ok) return 'ERRO ' + sv.error;
    const o = await api.call('pdf:open-path', { path: sv.value.path });
    if (!o.ok) return 'ERRO ' + o.error;
    const head = String.fromCharCode(...o.value.data.slice(0, 5));
    const rec = await api.call('pdf:recent', {});
    return head + '|' + (rec.ok ? rec.value.length : 'x');`);
  check(/^%PDF-\|1$/.test(r), 'pdf: construir -> salvar -> abrir (+ recentes)' + (/ERRO/.test(r) ? ' ' + r : ''));
  // quadro
  r = await run(`
    T.name = 'meu.quadro';
    const doc = { name: 'Meu', frames: [{ id: 'f1', objs: [] }], assets: { a1: 'data:image/png;base64,iVBORw0KGgo=' } };
    const sv = await api.call('board:save', { doc, saveAs: true, suggested: 'Meu' });
    if (!sv.ok) return 'ERRO ' + sv.error;
    const o = await api.call('board:open-path', { path: sv.value.path });
    return o.ok ? o.value.doc.frames.length + '|' + Object.keys(o.value.doc.assets).join(',') : 'ERRO ' + o.error;`);
  check(r === '1|a1', 'quadro: salvar -> abrir preserva páginas e imagens' + (r.startsWith('ERRO') ? ' ' + r : ''));
  // persistência: os arquivos foram para o Filesystem (IndexedDB) e voltam após recarregar
  await run('await window.__mobile.flush(); await new Promise((r) => setTimeout(r, 1500)); return 1');
  await w.loadFile(path.join(www, 'start.html'));
  await new Promise((x) => setTimeout(x, 1500));
  r = await run(`await window.__mobile.ready; const o = await api.call('board:open-path', { path: '/Documents/Editor de Documentos/meu.quadro' }); return o.ok ? 'ok' : o.error + ' ' + JSON.stringify(await window.__mc.host.fsTree('/Documents/Editor de Documentos', 'DOCUMENTS', 'Editor de Documentos'));`);
  check(r === 'ok', 'persistência: .quadro reabre depois de recarregar a página ' + (r === 'ok' ? '' : r));
  r = await run(`const had = !!(window.__mobileBackends && window.__mobileBackends.latex && window.__mobileBackends.library); window.__mobileBackends.latex = { invoke: async (c) => 'v:' + c }; const b = await api.call('latex:compile', {}); const c = await api.call('git:status', {}); return JSON.stringify([had, b.value, typeof c.ok]);`);
  check(r === '[true,"v:latex:compile","boolean"]', 'backends: registro __mobileBackends encaminha latex/git ' + r);
  // navegação / launch
  r = await run(`await api.switchMode('sheet', { open: '/x.xlsx' }); return 1`);
  w.destroy();
  console.log(fail ? `\n${fail} falha(s)` : '\ntudo certo');
  app.exit(fail ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(1); });
