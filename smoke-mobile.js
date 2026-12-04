// Teste de fumaça do layout para celular/tablet: abre cada página numa janela oculta com emulação de dispositivo
// (visão 412x915 DPR 2.625, e 800x1280) e toque emulado (Emulation.* via debugger). Confere: sem rolagem horizontal,
// barra de navegação inferior, painéis que abrem/fecham e ausência de erros no console. SHOTS=pasta salva capturas.
const fs = require('fs');
const path = require('path');

module.exports = (win) => {
  const fail = (m) => { console.error('FALHOU:', m); process.exit(1); };
  setTimeout(() => fail('timeout'), 240000);
  const wc = win.webContents;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = (js) => wc.executeJavaScript(js);
  const errors = [];
  wc.on('console-message', (_e, level, msg, line, src) => { if (level >= 3 && !/Autofill|net::ERR|Failed to load resource/.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`); });
  const PAGES = [
    { id: 'start', file: 'start.html', nav: false },
    { id: 'word', file: 'index.html', nav: true, panel: { open: '[data-act="navPane"], #navpane', sel: '#navpane' } },
    { id: 'sheet', file: 'sheet.html', nav: true },
    { id: 'slides', file: 'slides.html', nav: true },
    { id: 'latex', file: 'latex.html', nav: true },
    { id: 'pdf', file: 'pdf.html', nav: true },
    { id: 'board', file: 'board.html', nav: true },
    { id: 'library', file: 'library.html', nav: true },
  ];
  const only = process.env.MOBILE_ONLY && process.env.MOBILE_ONLY.split(',');
  const shots = process.env.SHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const loaded = () => new Promise((r) => wc.once('did-finish-load', r));
  const emulate = async (w, h, dpr) => {
    win.setMinimumSize(1, 1); win.setSize(w, h);
    try { wc.debugger.attach('1.3'); } catch { /* já anexado */ }
    await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: true });
    await wc.debugger.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await wc.debugger.sendCommand('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
  };
  wc.once('did-finish-load', async () => {
    try {
      const sizes = [{ n: 'phone', w: 412, h: 915, d: 2.625 }, { n: 'tablet', w: 800, h: 1280, d: 2 }];
      for (const s of sizes) {
        await emulate(s.w, s.h, s.d);
        for (const p of PAGES) {
          if (only && !only.includes(p.id)) continue;
          errors.length = 0;
          const l = loaded();
          wc.loadFile(path.join(__dirname, p.file));
          await l; await wait(1400);
          const tag = `${p.id}@${s.n}`;
          const info = await run(`(() => {
            const de = document.documentElement;
            const bad = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.right > innerWidth + 2 && cs.position !== 'fixed' && !e.closest('[hidden], #pdfPages, #scroller, #grid, #charts, .scroll, [data-allow-x]') && cs.visibility !== 'hidden' && !(function(a){ while (a && a !== document.body) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; a = a.parentElement; } return false; })(e.parentElement); }).slice(0, 3).map((e) => e.tagName + '#' + e.id + '.' + String(e.className).slice(0, 30) + ' r=' + Math.round(e.getBoundingClientRect().right));
            const nav = document.getElementById('tabs'); const nr = nav && nav.getBoundingClientRect();
            return { touch: document.body.classList.contains('touch'), phone: document.body.classList.contains('m-phone'), sw: de.scrollWidth, iw: innerWidth, bad,
              nav: nr ? { top: Math.round(nr.top), h: Math.round(nr.height), w: Math.round(nr.width), vis: nr.height > 0 && getComputedStyle(nav).display !== 'none' } : null, meta: !!document.querySelector('meta[name=viewport][content*="viewport-fit=cover"]') };
          })()`);
          if (shots) fs.writeFileSync(path.join(shots, `${tag}.png`), (await wc.capturePage()).toPNG());
          if (!info.touch) fail(`${tag}: body.touch ausente`);
          if (!info.meta) fail(`${tag}: meta viewport sem viewport-fit=cover`);
          if (info.sw > info.iw + 1) fail(`${tag}: rolagem horizontal (${info.sw} > ${info.iw}) ${info.bad.join(' | ')}`);
          if (info.bad.length) fail(`${tag}: elementos vazando para a direita: ${info.bad.join(' | ')}`);
          if (s.n === 'phone' && p.nav && !(info.nav && info.nav.vis && info.nav.top + info.nav.h >= s.h - 2 && info.nav.w >= s.w - 2)) fail(`${tag}: barra de navegação inferior ausente ${JSON.stringify(info.nav)}`);
          if (s.n === 'phone' && p.nav) {
            // "Mais" abre e fecha a folha de navegação; painéis de documento viram gavetas com botão fechar
            const r = await run(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); const m = document.querySelector('#tabs .m-more'); if (!m) return 'sem botão Mais'; m.click(); await w(250); const o = document.body.classList.contains('m-more-open'); document.body.click(); await w(250); const c = !document.body.classList.contains('m-more-open'); return o && c ? 'ok' : 'Mais não abre/fecha ' + o + c; })()`);
            if (r !== 'ok') fail(`${tag}: ${r}`);
          }
          if (errors.length) fail(`${tag}: erros no console: ${errors.join(' | ')}`);
          console.log('ok', tag, JSON.stringify({ sw: info.sw, nav: info.nav }));
        }
      }
      console.log('OK: mobile');
      process.exit(0);
    } catch (e) { fail(e && e.stack || e); }
  });
};
