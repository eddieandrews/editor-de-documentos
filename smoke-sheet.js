// Teste de fumaça do modo Planilhas: digitação, fórmulas em português, formatação, preenchimento,
// inserir linhas, classificar, mesclar, desfazer, copiar/colar, gráfico, formatação condicional e .xlsx/.csv.
const { app, ipcMain } = require('electron');
const JSZip = require('jszip');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readXlsx } = require('./sheet/ipc');

module.exports = (win) => {
  if (process.env.SMOKE_EXPLORE) return require(process.env.SMOKE_EXPLORE)(win);
  const errors = [];
  const check = (c, m) => { if (!c) errors.push(m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 150000);
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (js, ms = 15000) => { for (let t = 0; t < ms; t += 150) { try { if (await run(js)) return true; } catch { /* carregando */ } await wait(150); } return false; };
  const key = (k, mods = /^[A-ZÀ-Ý]$/.test(k) ? ['shift'] : []) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); if (k.length === 1) win.webContents.sendInputEvent({ type: 'char', keyCode: k, modifiers: mods }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); };
  const type = async (text) => { for (const ch of text) { key(ch); await wait(15); } };
  const shots = process.env.SHOTS;
  const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, `${name}.png`), (await win.webContents.capturePage()).toPNG()); };
  const disp = (a) => run(`(() => { const m = /^([A-Z]+)(\\d+)$/.exec('${a}'); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return __sheet.book.display(+m[2] - 1, c - 1); })()`);
  const set = (a, text) => run(`(() => { const m = /^([A-Z]+)(\\d+)$/.exec('${a}'); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; __sheet.grid.select(+m[2] - 1, c - 1); __sheet.grid.startEdit(${JSON.stringify(text)}); __sheet.grid.commit(null); })()`);
  win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(`console: ${e.message}`); });
  process.env.SMOKE_SAVE_SHEET = path.join(os.tmpdir(), 'smoke-planilha.xlsx');

  win.webContents.once('did-finish-load', async () => {
    try {
      check(await until('!!window.__sheet'), 'planilha não carregou');
      if (process.env.SMOKE_PROFILE) {
        await run(`(() => { const b = __sheet.book; const rows = []; for (let r = 0; r < 20000; r++) { const row = []; for (let c = 0; c < 10; c++) row.push(c === 0 ? 'Item ' + r : (r * 7 + c * 13) % 1000 / 10); row.push('=SOMA(B' + (r + 1) + ':J' + (r + 1) + ')'); rows.push(row); } b.setBlock(0, 0, rows); __sheet.grid.refresh(); document.querySelector('.sg-scroll').scrollTop = 10000 * 21; })()`);
        await wait(500);
        const dbg = win.webContents.debugger;
        dbg.attach('1.3');
        await dbg.sendCommand('Profiler.enable');
        await dbg.sendCommand('Profiler.start');
        await run('for (let i = 0; i < 5; i++) __sheet.grid.paintNow()');
        const { profile } = await dbg.sendCommand('Profiler.stop');
        const self = new Map();
        const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n) => [n.id, n]));
        profile.samples.forEach((id, i) => { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); });
        console.log('PERFIL', JSON.stringify([...self].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${Math.round(v / 1000)}ms`)));
        app.exit(0);
        return;
      }
      if (process.env.SMOKE_PERF) {
        // planilha grande: 20 mil linhas x 12 colunas, com fórmulas e estilos
        await run("window.__N = " + (process.env.SMOKE_PERF_N || 20000)); win.webContents.on("console-message", (e) => { if (/PASSO/.test(e.message)) console.log(e.message); });
        const t = await run(`(async () => {
          const b = __sheet.book; const N = +(window.__N || 20000); const log = (k) => console.log("PASSO " + k + " " + Math.round(performance.now() - t0)); const t0 = performance.now();
          const rows = []; for (let r = 0; r < N; r++) { const row = []; for (let c = 0; c < 10; c++) row.push(c === 0 ? 'Item ' + r : (r * 7 + c * 13) % 1000 / 10); row.push('=SUM(B' + (r + 1) + ':J' + (r + 1) + ')'); row.push('=IF(K' + (r + 1) + '>250,"alto","baixo")'); rows.push(row); }
          b.setBlock(0, 0, rows);
          for (let r = 0; r < N; r += 2) b.setStyle(r, 0, { fill: '#f6f8f9', b: r % 10 === 0 });
          const tLoad = performance.now() - t0; log("carregou");
          __sheet.grid.refresh();
          const tp0 = performance.now(); for (let i = 0; i < 5; i++) __sheet.grid.paintNow(); log("paint x5"); const tv = performance.now(); for (let r = 0; r < 50; r++) for (let c = 0; c < 15; c++) b.value(r, c); console.log("PASSO value750 " + Math.round(performance.now() - tv)); const tr = performance.now(); for (let r = 0; r < 50; r++) for (let c = 0; c < 15; c++) b.raw(r, c); console.log("PASSO raw750 " + Math.round(performance.now() - tr)); const tu = performance.now(); for (let i = 0; i < 20; i++) b.used(); console.log("PASSO used20 " + Math.round(performance.now() - tu)); const td = performance.now(); for (let r = 0; r < 50; r++) for (let c = 0; c < 15; c++) b.display(r, c); console.log("PASSO display750 " + Math.round(performance.now() - td));
          const scx = document.querySelector(".sg-scroll"); for (const depth of [100, 2000, 10000, 19000]) { scx.scrollTop = depth * 21; const tq = performance.now(); __sheet.grid.paintNow(); console.log("PASSO profundidade " + depth + " paint " + Math.round(performance.now() - tq) + "ms"); } scx.scrollTop = 0;
          const frame = () => { __sheet.grid.paintNow(); return new Promise((res) => setTimeout(res, 0)); };
          await frame();
          const sc = document.querySelector('.sg-scroll');
          const t1 = performance.now();
          for (let i = 0; i < 60; i++) { const ti = performance.now(); sc.scrollTop += 400; await frame(); if (i % 10 === 0) console.log("PASSO rolagem " + i + " " + Math.round(performance.now() - ti) + "ms"); }
          const tScroll = (performance.now() - t1) / 60; log("rolou");
          const t2 = performance.now(); __sheet.grid.select(0, 1, N - 1, 1); __sheet.actions.bold(); const tBold = performance.now() - t2; log("negrito");
          const t3 = performance.now(); __sheet.actions.undo(); const tUndo = performance.now() - t3; log("desfez");
          const t4 = performance.now(); b.sort({ r1: 0, c1: 0, r2: N - 1, c2: 11 }, 1, true, false); const tSort = performance.now() - t4; let bad = 0; for (const r of [0, 1, 500, 9999, N - 1]) { const f = b.raw(r, 10); let sum = 0; for (let c = 1; c <= 9; c++) sum += b.value(r, c); if (f !== "=SUM(B" + (r + 1) + ":J" + (r + 1) + ")" || Math.abs(b.value(r, 10) - sum) > 1e-9) bad++; } let sorted = true; for (let r = 1; r < N; r++) if (b.value(r, 1) < b.value(r - 1, 1)) { sorted = false; break; } console.log("PASSO amostra " + JSON.stringify([0, 1, 500].map((r) => [b.raw(r, 10), b.value(r, 10), b.raw(r, 0), b.raw(r, 1), b.raw(r, 11)])));
          console.log("PASSO formulasOK " + (bad === 0) + " ordenado " + sorted);
          return { carregar: Math.round(tLoad), quadroRolagem: Math.round(tScroll), negritoColuna: Math.round(tBold), desfazer: Math.round(tUndo), classificar: Math.round(tSort) };
        })()`);
        console.log('DESEMPENHO (ms)', JSON.stringify(t));
        app.exit(0);
        return;
      }
      if (process.env.SMOKE_SHEET_FILE) {
        // abre um arquivo real e conta erros de fórmula
        await run(`__sheet.openFile(${JSON.stringify(process.env.SMOKE_SHEET_FILE)})`);
        await wait(1500);
        const info = await run(`(() => { const b = __sheet.book; let err = 0, f = 0, list = []; b.sheets.forEach((s, i) => { const u = b.used(i); for (let r = 0; r < u.rows; r++) for (let c = 0; c < u.cols; c++) { const raw = b.raw(r, c, i); if (typeof raw === 'string' && raw.startsWith('=')) { f++; const v = b.value(r, c, i); if (v && typeof v === 'object') { err++; if (list.length < 5) list.push(s.name + '!' + r + ',' + c + ' ' + raw + ' -> ' + v.value); } } } }); return { sheets: b.sheets.length, f, err, list }; })()`);
        console.log('ARQUIVO', JSON.stringify(info));
        if (process.env.SMOKE_SHEET_COMPARE) {
          const ExcelJS = require('exceljs');
          const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(process.env.SMOKE_SHEET_FILE);
          let total = 0; let diff = 0; const ex = [];
          for (const ws of wb.worksheets) {
            const si = await run(`__sheet.book.sheets.findIndex((s) => s.name === ${JSON.stringify(ws.name)})`);
            const areas = [];
            ws.eachRow((row) => row.eachCell((c) => { if (c.value && c.value.shareType === 'array' && c.value.ref) areas.push(c.value.ref); }));
            for (const ref of areas) {
              const [p, q] = ref.split(':').map((x) => ws.getCell(x));
              for (let r = p.row; r <= q.row; r++) for (let c = p.col; c <= q.col; c++) {
                const cell = ws.getCell(r, c);
                let want = cell.value && typeof cell.value === 'object' && 'result' in cell.value ? cell.value.result : cell.value;
                if (want === null || want === undefined) want = '';
                let got = await run(`(() => { const v = __sheet.book.value(${r - 1}, ${c - 1}, ${si}); return v && typeof v === 'object' ? v.value : v; })()`);
                if (got === null || got === undefined) got = '';
                total++;
                if (String(got) !== String(want) && !(typeof got === 'number' && Math.abs(got - want) < 1e-9)) { diff++; if (ex.length < 6) ex.push(`${ws.name}!${cell.address}: app=${JSON.stringify(got)} arquivo=${JSON.stringify(want)}`); }
              }
            }
          }
          console.log('COMPARA', JSON.stringify({ total, diferentes: diff, exemplos: ex }));
        }
        if (process.env.SMOKE_SHEET_PEEK) console.log('AMOSTRA', JSON.stringify(await run(process.env.SMOKE_SHEET_PEEK)));
        await shot('sheet-real');
        app.exit(0);
        return;
      }
      await run("document.getElementById('grid').focus()");
      // digitar de verdade: "Produto" Tab "Preço" Enter
      await type('Produto'); key('Tab'); await type('Preço'); key('Return');
      await wait(200);
      check(await disp('A1') === 'Produto' && await disp('B1') === 'Preço', `digitação: ${await disp('A1')} / ${await disp('B1')}`);
      check(await run('__sheet.grid.sel.ar === 1 && __sheet.grid.sel.ac === 0'), 'Enter depois de Tab deveria voltar para A2');
      await set('A2', 'Caneta'); await set('B2', '3,50');
      await set('A3', 'Caderno'); await set('B3', '12');
      await set('A4', 'Mochila'); await set('B4', 'R$ 89,90');
      await set('B5', '=SOMA(B2:B4)');
      check(await disp('B5') === '105,4', `SOMA: ${await disp('B5')}`);
      check(await disp('B4') === 'R$ 89,90', `moeda digitada: ${await disp('B4')}`);
      await set('C2', '=SE(B2>5;"caro";"barato")');
      check(await disp('C2') === 'barato', `SE: ${await disp('C2')}`);
      await set('D2', '=PROCV("Caderno";A2:B4;2;FALSO)');
      check(await disp('D2') === '12', `PROCV: ${await disp('D2')}`);
      await set('E2', '=MÉDIA(B2:B4)/0');
      check(await disp('E2') === '#DIV/0!', `erro: ${await disp('E2')}`);
      await set('F2', '25/12/2024');
      check(await disp('F2') === '25/12/2024', `data: ${await disp('F2')}`);
      await set('G2', '=ANO(F2)+0,5');
      check(await disp('G2') === '2024,5', `ANO e decimal: ${await disp('G2')}`);
      check(await run('__sheet.book.raw(1, 6)') === '=YEAR(F2)+0.5', `fórmula interna: ${await run('__sheet.book.raw(1, 6)')}`);
      check(await run('__sheet.book.editText(1, 6)') === '=ANO(F2)+0,5', `fórmula exibida: ${await run('__sheet.book.editText(1, 6)')}`);
      // formatação
      await run('__sheet.grid.select(0, 0, 0, 1); __sheet.actions.bold(); __sheet.actions.fill?.()');
      check(await run('!!__sheet.book.style(0, 0)?.b && !!__sheet.book.style(0, 1)?.b'), 'negrito');
      await run('__sheet.grid.select(1, 1, 4, 1); __sheet.actions.currency()');
      check(await disp('B5') === 'R$ 105,40', `formato moeda: ${await disp('B5')}`);
      // preenchimento: 1, 2 -> 1..5 e fórmula relativa
      await set('H1', '1'); await set('H2', '2');
      await run('__sheet.fillRange({ r1: 0, c1: 7, r2: 1, c2: 7 }, { r1: 0, c1: 7, r2: 4, c2: 7 })');
      check(await disp('H5') === '5', `série: ${await disp('H5')}`);
      await set('I1', '=H1*2');
      await run('__sheet.fillRange({ r1: 0, c1: 8, r2: 0, c2: 8 }, { r1: 0, c1: 8, r2: 4, c2: 8 })');
      check(await disp('I5') === '10' && await run('__sheet.book.raw(4, 8)') === '=H5*2', `fórmula arrastada: ${await disp('I5')} ${await run('__sheet.book.raw(4, 8)')}`);
      await set('J1', 'Item 1');
      await run('__sheet.fillRange({ r1: 0, c1: 9, r2: 0, c2: 9 }, { r1: 0, c1: 9, r2: 2, c2: 9 })');
      check(await disp('J3') === 'Item 3', `texto com número: ${await disp('J3')}`);
      // inserir linha: a SOMA se ajusta
      await run('__sheet.grid.select(2, 0); __sheet.book.insertRows(2, 1); __sheet.grid.refresh()');
      check(await run('__sheet.book.raw(5, 1)') === '=SUM(B2:B5)', `inserir linha ajusta fórmula: ${await run('__sheet.book.raw(5, 1)')}`);
      await run('__sheet.book.deleteRows(2, 1); __sheet.grid.refresh()');
      // classificar por preço (decrescente) com cabeçalho
      await run('__sheet.book.sort({ r1: 0, c1: 0, r2: 3, c2: 1 }, 1, false, true)');
      check(await disp('A2') === 'Mochila' && await disp('A4') === 'Caneta', `classificar: ${await disp('A2')} ${await disp('A4')}`);
      // mesclar + desfazer
      await run('__sheet.grid.select(7, 0, 7, 2); document.querySelector(\'[data-act="mergeCenter"]\').click()');
      check(await run('__sheet.book.sheet.merges.includes("A8:C8")'), 'mesclar');
      await run('__sheet.actions.undo()');
      check(await run('!__sheet.book.sheet.merges.length'), 'desfazer mesclagem');
      await run('__sheet.actions.redo()');
      check(await run('__sheet.book.sheet.merges.includes("A8:C8")'), 'refazer mesclagem');
      // copiar/colar com Ctrl+C / Ctrl+V (fórmula relativa)
      await run('__sheet.grid.select(4, 1); document.getElementById("grid").focus()');
      key('c', ['control']); await wait(200);
      await run('__sheet.grid.select(4, 4); document.getElementById("grid").focus()');
      key('v', ['control']); await wait(300);
      check(await run('__sheet.book.raw(4, 4)') === '=SUM(E2:E4)', `colar fórmula relativa: ${await run('__sheet.book.raw(4, 4)')}`);
      // formatação condicional + gráfico
      await run('__sheet.grid.select(1, 1, 3, 1); __sheet.actions.chartColumn()');
      check(await until('document.querySelectorAll(".chart-box").length === 1'), 'gráfico não apareceu');
      await run('__sheet.grid.select(1, 1, 3, 1)');
      await run('__sheet.book.sheet.cf.push({ range: "B2:B4", type: "gt", a: 10, style: { fill: "#ffc7ce", color: "#9c0006" } }); __sheet.grid.refresh()');
      // nova planilha com referência entre planilhas
      await run('__sheet.actions.addSheet()');
      check(await run('__sheet.book.sheets.length === 2 && __sheet.book.active === 1'), 'nova planilha');
      await set('A1', '=Planilha1!B5*2');
      check(await disp('A1') === '210,8', `referência entre planilhas: ${await disp('A1')}`);
      await run('document.querySelector(\'#sheetTabs [data-sheet="0"]\').click()');
      await wait(300);
      await shot('sheet-1');
      // salvar .xlsx e conferir lendo o arquivo
      await run('__sheet.save(true)');
      const file = process.env.SMOKE_SAVE_SHEET;
      check(fs.existsSync(file), 'xlsx não foi salvo');
      const back = await readXlsx(fs.readFileSync(file));
      const s1 = back.model.sheets[0];
      check(s1.cells.B5?.v === '=SUM(B2:B4)', `xlsx fórmula: ${JSON.stringify(s1.cells.B5)}`);
      check(s1.cells.A1?.s?.b, 'xlsx negrito');
      check(/R\$/.test(s1.cells.B5?.s?.fmt || ''), `xlsx formato: ${s1.cells.B5?.s?.fmt}`);
      check(s1.merges.includes('A8:C8'), 'xlsx mesclagem');
      check(s1.charts?.length === 1, 'xlsx gráfico (metadados)');
      check(s1.cf?.length >= 1, 'xlsx formatação condicional');
      check(back.model.sheets[1]?.cells.A1?.v === '=Planilha1!B5*2', `xlsx entre planilhas: ${JSON.stringify(back.model.sheets[1]?.cells.A1)}`);
      // reabrir no app
      await run(`__sheet.openFile(${JSON.stringify(file)})`);
      await wait(800);
      check(await disp('B5') === 'R$ 105,40' && await disp('A2') === 'Mochila', `reabrir: ${await disp('B5')} ${await disp('A2')}`);
      check(await until('document.querySelectorAll(".chart-box").length === 1'), 'gráfico depois de reabrir');
      // .xlsx com gráfico, imagem, caixa de texto, nota e fonte padrão própria: precisa aparecer no app
      {
        const fx = path.join(os.tmpdir(), 'smoke-planilha-importada.xlsx');
        fs.writeFileSync(fx, await require('./scripts/sheet-import-test').build('Arial'));
        await run(`__sheet.openFile(${JSON.stringify(fx)})`);
        check(await until('document.querySelectorAll(".chart-box").length === 3'), `itens importados: ${await run('document.querySelectorAll(".chart-box").length')}`);
        check(await run('!!document.querySelector(".chart-box canvas") && /^data:image/.test(document.querySelector(".chart-box.formula-box img")?.src || "") && /Olá caixa/.test(document.querySelector(".shape-box")?.textContent || "")'), 'gráfico, imagem e caixa de texto renderizados');
        await run('__sheet.grid.select(2, 2)'); await wait(100);
        check(await run('__sheet.book.defaults.font') === 'Arial' && await run('document.getElementById("fontInput").value') === 'Arial', 'fonte padrão do arquivo no seletor');
        check(await run('__sheet.book.style(1, 1)?.note') === 'Nota de teste', 'nota importada');
        await run(`__sheet.openFile(${JSON.stringify(process.env.SMOKE_SAVE_SHEET)})`);
        await wait(600);
      }
      // fórmula LaTeX flutuante (camada dos gráficos), com o LaTeX guardado e reabertura por duplo clique
      await run('__sheet.actions.insertFormula(); true');
      check(await until('!!document.querySelector("#fxSrc")'), 'diálogo de fórmula abriu');
      await run(`(() => { const t = document.querySelector('#fxSrc'); t.value = 'a^2+b^2=c^2'; t.dispatchEvent(new Event('input')); })()`);
      await wait(250);
      check(await run('!!document.querySelector("#fxOut .katex")'), 'prévia ao vivo da fórmula');
      await run(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Inserir').click()`);
      check(await until('document.querySelectorAll(".formula-box").length === 1'), 'fórmula flutuante inserida');
      check(await run('__sheet.book.sheet.charts.some((c) => c.kind === "formula" && c.formula.latex === "a^2+b^2=c^2" && /^data:image[/]png/.test(c.png))'), 'fórmula guarda LaTeX e imagem');
      await run('document.querySelector(".formula-box").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))');
      check(await until('!!document.querySelector("#fxSrc") && document.querySelector("#fxSrc").value === "a^2+b^2=c^2"'), 'duplo clique reabre o editor com o LaTeX');
      await run(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => b.textContent === 'Cancelar').click()`);
      await wait(200);
      // CSV
      await run("__sheet.save(true, false, 'csv')");
      const csv = fs.readFileSync(file.replace(/\.xlsx$/, '.csv'), 'utf8');
      check(/Produto;Preço/.test(csv) && /R\$ 105,40/.test(csv), `csv: ${csv.slice(0, 80)}`);
      // tela: faixa Fórmulas
      await run('document.querySelector(\'.tab[data-tab="formulas"]\').click()');
      await wait(200);
      await shot('sheet-2-formulas');
      await run('document.querySelector(\'.tab[data-tab="home"]\').click(); __sheet.grid.select(1, 1); __sheet.grid.startEdit("=PRO")');
      await wait(300);
      check(await run('!document.getElementById("acList").hidden && /PROCV/.test(document.getElementById("acList").textContent)'), 'autocompletar de funções');
      await shot('sheet-3-autocomplete');
      await run('__sheet.grid.cancelEdit()');
      // shell: menu lateral, cabeçalho, Ctrl+K (paleta) sem conflito com o Link (Ctrl+Shift+K), estado de salvamento
      check(await run('document.body.classList.contains("shell") && !!document.querySelector("#tabs.rail .rail-item[data-tab=\\"data\\"]") && !!document.querySelector("#titlebar .cmd-field")'), 'shell: rail e campo de comandos');
      check(await run('["home","insert","formulas","data","layout","view","claude","help"].every((t) => !!document.querySelector(\'.rail-item[data-tab="\' + t + \'"]\'))'), 'shell: seções do menu lateral');
      check(await run('!!document.getElementById("saveState").dataset.state && document.getElementById("doctitle").textContent.length > 0'), 'cabeçalho: nome e estado de salvamento');
      await run('document.getElementById("grid").focus()');
      key('k', ['control']);
      check(await until('!document.querySelector(".cmdk").hidden'), 'Ctrl+K abre a paleta de comandos');
      for (const ch of 'tachado') { key(ch); await wait(15); }
      await wait(250);
      check(await run('/Tachado/.test(document.querySelector(".cmdk-it.on")?.textContent || "")'), 'paleta encontra comandos que ficam em "Mais" ou em outras seções');
      key('Escape');
      check(await until('document.querySelector(".cmdk").hidden'), 'Esc fecha a paleta');
      // todo botão com ação continua alcançável (visível ou no "Mais") em alguma seção
      check(await run('[...document.querySelectorAll("#ribbon [data-act]")].every((b) => !!b.closest(".group"))'), 'ações dentro de grupos das seções');
      // Link agora é Ctrl+Shift+K
      await run('__sheet.grid.select(0, 0); document.getElementById("grid").focus()');
      key('k', ['control', 'shift']);
      check(await until('!!document.querySelector(".dialog")', 4000), 'Ctrl+Shift+K abre Inserir Link');
      await run(`[...document.querySelectorAll('.dlg-foot .btn')].find((b) => /Cancelar/.test(b.textContent))?.click()`);
      await wait(200);
      // menu de fontes abre (listFonts devolve { system, cloud })
      await run('document.querySelector(".rail-item[data-tab=\\"home\\"]").click(); document.querySelector("[data-menu=font]")?.click(); 0'); check(await until('document.querySelectorAll(".menu .mi").length > 5', 8000), 'menu de fontes abre');
      await run('document.querySelectorAll(".menu").forEach((m) => m.remove()); 0');
      // TEXTO no formato brasileiro, datas coerentes (DATA = data digitada) e formato de data automático
      await set('P1', '=TEXTO(0,256;"0,00")'); check(await disp('P1') === '0,26', 'TEXTO 0,00: ' + await disp('P1'));
      await set('P2', '=TEXTO(0,5;"0%")'); check(await disp('P2') === '50%', 'TEXTO %: ' + await disp('P2'));
      await set('P3', '=TEXTO(1234,5;"#.##0,00")'); check(await disp('P3') === '1.234,50', 'TEXTO milhar: ' + await disp('P3'));
      await set('P4', '=TEXTO(DATA(2024;12;25);"dd/mm/aaaa")'); check(await disp('P4') === '25/12/2024', 'TEXTO data: ' + await disp('P4'));
      await set('Q1', '25/12/2024'); await set('Q2', '=DATA(2024;12;25)-Q1'); check(await run('__sheet.book.value(1, 16)') === 0, 'DATA coerente com data digitada');
      await set('Q3', '=DATA(2024;2;29)'); check(await disp('Q3') === '29/02/2024', 'DATA ganha formato de data: ' + await disp('Q3'));
      await set('R1', '01/01/2024'); await run('__sheet.fillRange({ r1: 0, c1: 17, r2: 0, c2: 17 }, { r1: 0, c1: 17, r2: 2, c2: 17 })');
      check(await disp('R2') === '02/01/2024' && await disp('R3') === '03/01/2024', 'série de datas: ' + await disp('R2') + ' ' + await disp('R3'));
      // xlsx com prefixo de namespace (Google/LibreOffice): leitor simples, sem a planilha de metadados e com formatos
      {
        const z = await JSZip.loadAsync(fs.readFileSync(file));
        for (const n of Object.keys(z.files)) {
          if (!/^xl\/(worksheets\/sheet\d+|workbook|sharedStrings|styles)\.xml$/.test(n)) continue;
          z.file(n, (await z.file(n).async('string')).replace(/<(\/?)(?![?!])([A-Za-z]\w*)(?![\w:])/g, '<$1x:$2').replace(/xmlns="([^"]+)"/, 'xmlns:x="$1"'));
        }
        const odd = path.join(os.tmpdir(), 'smoke-planilha-prefixo.xlsx');
        fs.writeFileSync(odd, await z.generateAsync({ type: 'nodebuffer' }));
        const r2 = await readXlsx(fs.readFileSync(odd));
        check(r2.model.sheets.length === 2, 'xlsx prefixado: sem planilha de metadados, abas = ' + r2.model.sheets.length);
        check(r2.model.sheets[0].cells.A2?.v === 'Mochila' && /R\$/.test(r2.model.sheets[0].cells.B5?.s?.fmt || ''), 'xlsx prefixado: valores e formato ' + JSON.stringify(r2.model.sheets[0].cells.B5));
      }
      // logo do modo (topo do menu lateral) volta à tela inicial; pergunta se salva quando há alterações
      {
        const sw = []; ipcMain.removeAllListeners('switch-mode'); ipcMain.on('switch-mode', (e, p) => sw.push(p.mode));
        const logo = 'document.querySelector(".rail-top .rail-home")';
        await set('Z1', 'sujo'); check(await run('__sheet.S.dirty'), 'planilha suja');
        await run(logo + '.click(); 0'); await wait(400);
        check(await run('!!document.querySelector(".dialog")') && !sw.length, 'logo pergunta se salva quando há alterações');
        await run('[...document.querySelectorAll(".dlg-foot .btn")].find((b) => /Cancelar/.test(b.textContent)).click(); 0'); await wait(200);
        check(!sw.length, 'Cancelar permanece na planilha');
        check(await run("document.querySelectorAll('#tabs [data-rail-home]').length === 1 && document.querySelector('#tabs [data-rail-home] .rl').textContent === 'Início'"), 'um único item Início no menu lateral');
        await run('document.querySelector("#tabs [data-rail-home]").click(); 0'); await wait(300);
        check(await run('!!document.querySelector(".dialog")'), 'Início pergunta se salva quando há alterações');
        await run('[...document.querySelectorAll(".dlg-foot .btn")].find((b) => /Não Salvar/.test(b.textContent)).click(); 0'); await wait(300);
        check(sw.join() === 'start', 'Não Salvar vai para a tela inicial: ' + sw);
        sw.length = 0; await run('__sheet.S.dirty = false; ' + logo + '.click(); 0'); await wait(300);
        check(sw.join() === 'start', 'sem alterações vai direto para a tela inicial');
      }
    } catch (e) { errors.push(String(e && e.stack || e)); }
    await run("document.querySelector('#tabs [data-lib-toggle]').click(); true"); check(await until("!!document.querySelector('#libpanel:not([hidden]) .lbp-card, #libpanel:not([hidden]) .lbp-empty')", 6000), 'painel da Biblioteca abre neste modo');
    if (errors.length) { console.error(`FALHOU:\n${errors.join('\n')}`); app.exit(1); return; }
    console.log('SMOKE PLANILHAS OK');
    app.exit(0);
  });
};
