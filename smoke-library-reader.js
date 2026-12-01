// Teste do leitor de estudo, do balão de seleção (Dicionário/Wikipédia/Traduzir, respostas simuladas) e do Estudo (cartões).
// Roda em library-reader.html com uma Biblioteca temporária (scripts/smoke-run.js library-reader). Sem rede.
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = (win) => {
  const errors = [];
  const check = (c, m) => { if (!c) { errors.push(m); console.log('FALHOU -', m); } else console.log('OK -', m); };
  setTimeout(() => { console.error('FALHOU: timeout'); app.exit(1); }, 200000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code);
  const until = async (code, ms = 15000) => { for (let t = 0; t < ms; t += 120) { try { if (await js(code)) return true; } catch { /* carregando */ } await wait(120); } return false; };
  const shotDir = process.env.SHOTS || path.join(os.tmpdir(), 'library-reader-shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => { const f = path.join(shotDir, `${name}.png`); fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); console.log('captura:', f); };
  const consoleErr = [];
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) { consoleErr.push(msg); console.log('console:', msg); } });
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  const click = async (x, y) => { mouse('mouseMove', x, y); await wait(40); mouse('mouseDown', x, y); mouse('mouseUp', x, y); await wait(160); };
  const drag = async (x0, y0, x1, y1, steps = 10) => {
    mouse('mouseMove', x0, y0); await wait(40); mouse('mouseDown', x0, y0);
    for (let k = 1; k <= steps; k++) { mouse('mouseMove', x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps, { modifiers: ['leftButtonDown'] }); await wait(16); }
    mouse('mouseUp', x1, y1); await wait(220);
  };
  const center = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
  const clickSel = async (sel) => { const c = await center(sel); if (!c) throw new Error('sem elemento ' + sel); await click(c.x, c.y); };
  const key = async (keyCode) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); await wait(120); };
  // retângulo (em px da janela) de um trecho de texto numa página
  const textRect = (page, needle, from = 0, to = null) => js(`(() => {
    const spans = [...document.querySelectorAll('.rd-pg[data-i="${page}"] .textLayer span')].filter((s) => s.textContent.includes(${JSON.stringify(needle)}));
    const s = spans[0]; if (!s) return null; const tn = s.firstChild; const t = tn.textContent; const i = t.indexOf(${JSON.stringify(needle)});
    const rg = document.createRange(); rg.setStart(tn, i + ${from}); rg.setEnd(tn, ${to == null ? 'i + ' + JSON.stringify(needle).length + ' - 2' : 'i + ' + to});
    const r = rg.getBoundingClientRect(); return { x0: r.left + 1, x1: r.right - 1, y: r.top + r.height / 2 };
  })()`);
  const L = (code) => js(`(async () => { const lib = window.api.library; ${code} })()`);

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1400, 940);
      check(await until('!!window.__libHost'), 'página do leitor carregou');
      const fixture = path.join(__dirname, 'scripts', 'fixtures', 'library', 'estudo.pdf');
      const ids = await L(`const r = await lib.add({ item: { type: 'article-journal', title: 'Aprendizagem de máquina: uma introdução', author: [{ family: 'Silva', given: 'Ana' }], issued: { 'date-parts': [[2021]] }, 'container-title': 'Revista de Testes' } });
        const f = await lib.attachFile({ id: r.item.id, path: ${JSON.stringify(fixture)}, copy: true }); return { id: r.item.id, fileId: f.id };`);
      check(ids && ids.id && ids.fileId, 'item com PDF criado na biblioteca temporária');
      const open = (page) => js(`window.__libHost.openReader(${JSON.stringify(ids.id)}, ${JSON.stringify(ids.fileId)}${page ? `, { page: ${page} }` : ''}).then(() => true)`);
      const ready = (i = 0) => until(`(() => { const pg = document.querySelector('.rd-pg[data-i="${i}"]'); if (!pg) return false; const c = pg.querySelector('canvas.cv'); if (!c || c.width < 50) return false; return pg.querySelectorAll('.textLayer span').length > 3; })()`);

      // ---------- abrir ----------
      await open();
      check(await ready(0), 'PDF renderizado (canvas + camada de texto)');
      check(await js('document.querySelectorAll(".rd-pg").length === 6'), 'seis páginas no leitor');
      check(await js('document.querySelector(".rd-ttl b").textContent.includes("Aprendizagem")'), 'título do item na barra');
      await clickSel('.rd-tab[data-tab="thumbs"]');
      check(await until('document.querySelectorAll(".rd-th canvas").length === 6'), 'miniaturas criadas');
      await wait(500);
      await shot('reader-1-aberto');

      // ---------- seleção -> balão ----------
      const rect = await textRect(0, 'aprendizagem profunda', 0, 21);
      check(!!rect, 'trecho encontrado na página 1');
      await drag(rect.x0 - 1, rect.y, rect.x1 + 1, rect.y);
      check(await until('!!document.querySelector(".lkp")'), 'balão de seleção apareceu');
      check(await js('[...document.querySelectorAll(".lkp .lkp-btn")].map((b) => b.textContent.trim()).join("|").includes("Dicionário") && document.querySelector(".lkp").textContent.includes("Wikipédia") && document.querySelector(".lkp").textContent.includes("Traduzir")'), 'balão tem Dicionário, Wikipédia e Traduzir');
      check(await js('document.querySelectorAll(".lkp .lkp-dot").length === 5 && document.querySelector(".lkp").textContent.includes("Citar")'), 'balão tem cores de destaque e "Citar"');
      await shot('reader-2-balao');
      await clickSel('.lkp .lkp-btn[data-kind="define"]');
      check(await until('document.querySelector(".lkp-panel")?.textContent.includes("ato ou efeito de aprender")'), 'Dicionário mostra a definição (simulada)');
      await shot('reader-3-dicionario');
      await clickSel('.lkp .lkp-btn[data-kind="wiki"]');
      check(await until('document.querySelector(".lkp-panel")?.textContent.includes("subcampo da inteligência artificial") && document.querySelector(".lkp-panel .lkp-link")'), 'Wikipédia mostra o resumo (simulado) com "abrir artigo"');
      await shot('reader-4-wikipedia');
      await clickSel('.lkp .lkp-btn[data-kind="translate"]');
      check(await until('document.querySelector(".lkp-panel")?.textContent.includes("Deep learning allows") && document.querySelector(".lkp-panel .lkp-foot")?.textContent.includes("MyMemory")'), 'Traduzir mostra a tradução com nota do serviço');
      await shot('reader-5-traduzir');
      check(await js('!!document.querySelector(".lkp")'), 'balão continua aberto após consultas (seleção preservada)');

      // ---------- destacar ----------
      await clickSel('.lkp .lkp-dot[data-color="#8CC8FF"]');
      check(await until('window.__libReader.current().state.anns.length === 1'), 'destaque criado');
      const a1 = await js('(() => { const a = window.__libReader.current().state.anns[0]; return { type: a.type, page: a.page, n: a.rects.length, text: a.text, color: a.color, cat: a.category, r: a.rects[0] }; })()');
      check(a1.type === 'highlight' && a1.page === 1 && a1.n >= 1 && /aprendizagem profunda/.test(a1.text) && a1.color === '#8CC8FF' && a1.cat === 'Definição', 'destaque tem página, retângulos, texto, cor e categoria: ' + JSON.stringify(a1).slice(0, 160));
      check(a1.r && a1.r.x > 0 && a1.r.x < 1 && a1.r.w > 0 && a1.r.w < 1 && a1.r.h < 0.05, 'retângulos em frações da página');
      check(await until('document.querySelectorAll(".rd-pg[data-i=\\"0\\"] .rd-hlr").length >= 1'), 'destaque desenhado na página');
      check(await js('!document.querySelector(".lkp")'), 'balão fechou após destacar');
      const saved = await L(`const it = await lib.get({ id: ${JSON.stringify(ids.id)} }); return it.annotations.map((a) => ({ type: a.type, page: a.page, category: a.category, fileId: a.fileId }));`);
      check(saved.length === 1 && saved[0].fileId === ids.fileId && saved[0].category === 'Definição', 'destaque salvo no item pelo backend');
      await wait(300);
      await shot('reader-6-destaque');

      // ---------- nota adesiva ----------
      await js('window.__libReader.current().setTool("note"); true');
      const pc = await center('.rd-pg[data-i="0"]');
      await click(pc.x + 160, pc.y - 40);
      check(await until('!!document.querySelector(".rd-pop textarea")'), 'editor da nota abriu');
      await js(`(() => { const t = document.querySelector('.rd-pop textarea'); t.value = 'Revisar esta definição com o orientador'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await key('Escape');
      check(await until('window.__libReader.current().state.anns.some((a) => a.type === "note" && a.comment.includes("orientador"))'), 'nota com comentário salva');
      await js('window.__libReader.current().setTool("select"); true');

      // ---------- caneta e figura ----------
      await js('window.__libReader.current().setTool("pen"); true');
      const pr = await center('.rd-scroll');
      await drag(pr.x - 100, pr.y - 80, pr.x + 40, pr.y - 30, 14);
      check(await until('window.__libReader.current().state.anns.some((a) => a.type === "ink" && a.points[0].length > 3)'), 'traço da caneta salvo (points)');
      await js('window.__libReader.current().setTool("area"); true');
      await drag(pr.x - 150, pr.y + 20, pr.x + 30, pr.y + 150, 8);
      check(await until('window.__libReader.current().state.anns.some((a) => a.type === "area" && /^data:image\\/jpeg/.test(a.image))'), 'figura capturada como imagem');
      await key('Escape');
      await js('window.__libReader.current().setTool("select"); true');
      await wait(300);

      // ---------- lista de anotações ----------
      await clickSel('.rd-tab[data-tab="anns"]');
      check(await until('document.querySelectorAll(".rd-alist .rd-an").length === 4'), 'painel de anotações lista as 4 anotações');
      await clickSel('.rd-fcolors .rd-chip.dot:nth-child(2)');
      check(await js('document.querySelectorAll(".rd-alist .rd-an").length === 1'), 'filtro por cor');
      await clickSel('.rd-fcolors .rd-chip.dot:nth-child(2)');
      await shot('reader-7-anotacoes');

      // ---------- busca ----------
      await js('(() => { const i = document.querySelector(".rd-find input"); i.focus(); i.value = "retropropagacao"; i.dispatchEvent(new Event("input", { bubbles: true })); })()');
      check(await until('/\\d+\\/\\d+/.test(document.querySelector(".rd-find small").textContent)', 20000), 'busca sem acento encontra o termo: ' + await js('document.querySelector(".rd-find small").textContent'));
      check(await until('document.querySelectorAll(".rd-fm").length > 0'), 'resultado da busca realçado na página');
      await wait(500);
      await shot('reader-8-busca');
      await js('(() => { const i = document.querySelector(".rd-find input"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); })()');

      // ---------- progresso, tempo e "continuar de onde parou" ----------
      await js('window.__libReader.current().goTo(4, 0, { instant: true }); true');
      check(await until('window.__libReader.current().state.cur === 4', 8000), 'rolou até a página 4');
      await js('window.__libReader.current().state.sec = 150; true');
      await clickSel('[data-a="back"]');
      check(await until('!document.querySelector(".rd")'), 'voltar fecha o leitor');
      const prog = await L(`const it = await lib.get({ id: ${JSON.stringify(ids.id)} }); return it.readingProgress;`);
      check(prog.page === 4 && prog.pages === 6, 'progresso salvo: página 4 de 6 (' + JSON.stringify(prog) + ')');
      check(prog.minutes >= 2.4, 'tempo de leitura somado (' + prog.minutes + ' min)');
      await open();
      check(await until('document.querySelector(".rd-toast")?.textContent.includes("Continuando da página 4")'), '"continuar de onde parou" avisa a página 4');
      check(await until('window.__libReader.current().state.cur === 4'), 'reabriu na página 4');
      await js('window.__libReader.current().goTo(1, 0, { instant: true }); true');
      check(await until('window.__libReader.current().state.cur === 1'), 'voltou à página 1');
      check(await until('document.querySelectorAll(".rd-pg[data-i=\\"0\\"] .rd-hlr").length >= 1 && document.querySelectorAll(".rd-pg[data-i=\\"0\\"] .rd-note").length === 1 && document.querySelectorAll(".rd-pg[data-i=\\"0\\"] .rd-ink path").length === 1'), 'anotações reaparecem ao reabrir (destaque, nota, traço)');
      await wait(400);
      await shot('reader-9-reaberto');

      // ---------- zoom, temas, foco ----------
      await js('window.__libReader.current().state.fit = null; window.__libReader.current().setScale(2.0); true');
      await wait(700);
      check(await js('document.querySelector(".rd-zoom").textContent.includes("%")'), 'zoom aplicado');
      await clickSel('[data-a="zfit"]');
      await clickSel('[data-a="theme"]');
      check(await js('document.querySelector(".rd").dataset.theme === "sepia"'), 'tema sépia');
      await wait(400); await shot('reader-10-sepia');
      await clickSel('[data-a="theme"]');
      check(await js('document.querySelector(".rd").dataset.theme === "noite"'), 'tema noite');
      await wait(400); await shot('reader-11-noite');
      await clickSel('[data-a="focus"]');
      await wait(900);
      check(await js('document.querySelector(".rd").classList.contains("focus")'), 'modo foco');
      await shot('reader-12-foco');
      await key('Escape');
      check(await js('!document.querySelector(".rd").classList.contains("focus")'), 'Esc sai do modo foco');
      await clickSel('[data-a="theme"]'); // volta ao claro

      // ---------- exportar para a nota do item ----------
      await clickSel('.rd-tab[data-tab="anns"]');
      await js('window.__libReader.current().exportAnns("note"); true');
      const notes = await L(`await new Promise((r) => setTimeout(r, 500)); const it = await lib.get({ id: ${JSON.stringify(ids.id)} }); return it.notes;`);
      check(/Anotações de leitura/.test(notes) && /aprendizagem profunda/.test(notes), 'anotações exportadas para a nota do item');
      const md = await js('(() => { const r = window.__libReader.current(); return r.state.anns.length; })()');
      check(md === 4, 'estado local com 4 anotações');
      await clickSel('[data-a="back"]');
      check(await until('!document.querySelector(".rd")'), 'leitor fechado');

      // ---------- Estudo: cartões ----------
      await L(`const a = (await lib.get({ id: ${JSON.stringify(ids.id)} })).annotations.find((x) => x.type === 'highlight');
        await lib.addAnnotation({ id: ${JSON.stringify(ids.id)}, annotation: { fileId: ${JSON.stringify(ids.fileId)}, type: 'highlight', page: 2, rects: [{ x: .1, y: .1, w: .5, h: .02 }], color: '#FFE45E', category: 'Importante', text: 'Uma rede neural é um sistema formado por camadas de unidades simples.' } });
        return true;`);
      await js('window.__libHost.renderStudy(document.getElementById("study"), { tab: "notes" }); true');
      check(await until('document.querySelectorAll(".st-card").length >= 3'), 'Estudo lista as anotações do acervo');
      await shot('reader-13-estudo');
      await js('document.querySelector(\'.st-seg button[data-tab="cards"]\').click(); true');
      check(await until('!!document.querySelector("[data-x=gen]") && !document.querySelector("[data-x=gen]").disabled'), 'botão de gerar cartões disponível');
      await clickSel('[data-x="gen"]');
      check(await until('window.__study.dueCount() === 3', 8000), 'cartões gerados dos destaques e da figura; 3 para hoje');
      await shot('reader-14-cartoes');
      await js('document.querySelector(\'.st-seg button[data-tab="review"]\').click(); true');
      check(await until('!!document.querySelector("[data-show]")'), 'revisão mostra a frente do cartão');
      await key('Space');
      check(await until('document.querySelectorAll(".st-grade button").length === 4'), 'Espaço revela o verso e os 4 botões de nota');
      await shot('reader-15-revisao');
      await key('3');
      check(await until('window.__study.dueCount() === 2', 8000), 'nota 3 reagenda o cartão (restam 2 para hoje)');
      await key('Space'); await wait(200); await key('1');
      await wait(500);
      const cards = await L(`const all = await lib.listAnnotations({}); return all.filter((r) => r.annotation.card).map((r) => r.annotation.card);`);
      const good = cards.find((c) => c.reps === 1 && c.interval >= 1);
      const lapse = cards.find((c) => c.lapses === 1);
      check(!!good && good.due > Date.now() + 3600e3, 'cartão "Bom": intervalo de dias gravado no backend');
      check(!!lapse && lapse.due > Date.now() && lapse.due < Date.now() + 3600e3, 'cartão "Errei": volta em minutos e conta uma falha');

      check(consoleErr.length === 0, 'sem erros no console' + (consoleErr.length ? ': ' + consoleErr[0] : ''));
    } catch (e) {
      errors.push('exceção: ' + (e && e.stack || e));
      console.log('FALHOU - exceção:', e && e.stack || e);
    }
    if (errors.length) { console.log(`\n${errors.length} falha(s)`); app.exit(1); return; }
    console.log('\nLeitor da Biblioteca: tudo certo');
    app.exit(0);
  });
};
