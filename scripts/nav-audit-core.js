// MOTOR GENÉRICO DA AUDITORIA DE NAVEGAÇÃO ("dá para entrar e sair de todo comando?").
// Roda no processo principal, dentro de um smoke (SMOKE=1, janela invisível): usa entrada REAL (webContents.sendInputEvent:
// teclado e mouse), então Esc/Tab/setas/cliques fora passam pelos mesmos ouvintes de um usuário de verdade.
//
//   const { createNavAudit } = require('./scripts/nav-audit-core');
//   const a = createNavAudit(win, { mode: 'word', editorSel: '.ProseMirror', report: process.env.NAV_REPORT });
//   await a.probe({ id: 'menu:tabela', group: 'Inserir', label: 'Tabela', invoker: '[data-menu="table"]',
//                   open: `document.querySelector('[data-menu="table"]').click()`,   // JS (string) ou async (a) => {}
//                   exits: ['esc', 'outside', 'toggle'] });                         // formas de sair a testar
//   opts.reset(a)  (opcional) é chamado antes de cada ciclo para fechar painéis/estados que o próprio app deixa abertos
//   await a.finish();   // grava JSON + markdown, imprime o resumo e encerra o processo (exit 1 se houver falha)
//
// SPEC de probe(spec):
//   id, label, group        identificação na tabela do relatório
//   open                    string JS (executada na página) ou async (a) => ...; abre o comando
//   invoker                 seletor do elemento que abriu (foco deve voltar a ele OU ao editor)
//   isOpen                  expressão JS opcional que deve ser verdadeira com o comando aberto (senão: surgiu uma camada nova)
//   layer                   seletor da raiz da camada (para o armadilha de foco e o "tudo fechado"); padrão: camada nova detectada
//   exits                   lista de saídas: 'esc' | 'x' | 'cancel' | 'outside' | 'toggle' | 'back' | { name, js|fn }
//   x / cancel / back       seletores (dentro da camada) dos botões; padrões: .x / botão "Cancelar|Fechar|Voltar" / [data-act=...]
//   toggle                  JS que "aperta o mesmo botão de novo" (padrão: o mesmo open)
//   outside                 'close' (padrão para menus) | 'stay' (modal: clicar fora NÃO deve fechar) | 'any' (só registra)
//   trap                    true: Tab/Shift+Tab não podem sair da camada (armadilha de foco)
//   arrows                  true: ArrowDown deve destacar (.kb / aria-selected) ou focar um item da camada (menus)
//   topmost                 true: aberto sobre outra camada (nested), Esc deve fechar só a de cima (use 'nested')
//   noFocusCheck, noTyping  desligam as verificações de foco e de digitação no editor
//   setup / teardown        async (a) => ...  antes / depois de cada ciclo
//   settle                  ms de espera depois de abrir/fechar (padrão 150)
// Cada ciclo: abre -> confirma que apareceu -> (trap/arrows) -> sai -> confirma que sumiu, nenhuma camada sobrando,
// sem trava de rolagem, foco num lugar sensato (invoker/editor/onde estava), editor aceita digitar, sem erro de console.
const fs = require('fs');
const path = require('path');

const LAYERS_JS = (extra) => `(() => {
  const SEL = ${JSON.stringify(['.overlay', '.menu', '.cmdk:not([hidden])', '.more-pop:not([hidden])', '#backstage.open', '#backstage:not([hidden])', '.dialog', '.modal', '.popover', '.ctxmenu', '[role=dialog]', '[role=menu]', ...extra].join(','))};
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return (r.width > 0 || r.height > 0) && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.hidden; };
  const out = [];
  for (const e of document.querySelectorAll(SEL)) {
    if (!vis(e) || e.closest('[hidden]')) continue;
    if (out.some((o) => o.el.contains(e) && o.el !== e)) continue; // só a raiz
    out.push({ el: e });
  }
  return out;
})`;

function createNavAudit(win, opts = {}) {
  const o = {
    mode: 'app', editorSel: '.ProseMirror', focusEditor: true, outsidePref: '', settle: 150, extraLayers: [], ignoreConsole: [],
    report: process.env.NAV_REPORT || '', timeout: 900000, ...opts,
  };
  const wc = win.webContents;
  const results = [];
  const consoleErrors = []; // { t, msg }
  const t0 = Date.now();
  wc.on('console-message', (e) => {
    if (e.level !== 'error') return;
    const msg = String(e.message || '');
    if (o.ignoreConsole.some((re) => re.test(msg))) return;
    consoleErrors.push({ t: Date.now(), msg });
  });
  wc.on('render-process-gone', (_e, d) => { console.error('FALHOU: renderer caiu', d); process.exit(1); });
  const killer = setTimeout(() => { console.error('FALHOU: timeout da auditoria'); try { write(); } catch { /* ok */ } process.exit(1); }, o.timeout);
  killer.unref?.();
  try { wc.focus(); } catch { /* invisível */ }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = (js) => Promise.race([wc.executeJavaScript(js), new Promise((_, rej) => setTimeout(() => rej(new Error('executeJavaScript sem resposta em 20 s')), 20000))]);
  const until = async (js, ms = 2000) => { for (let t = 0; t < ms; t += 50) { if (await run(js).catch(() => false)) return true; await wait(50); } return false; };
  const jsOrFn = async (x, a) => (typeof x === 'function' ? x(a) : typeof x === 'string' ? run(x) : undefined);

  // ---------- entrada real ----------
  const KEYMAP = { Esc: 'Escape', Escape: 'Escape', Enter: 'Return', Return: 'Return', Tab: 'Tab', ' ': 'Space', Space: 'Space', Up: 'Up', ArrowUp: 'Up', Down: 'Down', ArrowDown: 'Down', Left: 'Left', ArrowLeft: 'Left', Right: 'Right', ArrowRight: 'Right', Home: 'Home', End: 'End', Backspace: 'Backspace', Delete: 'Delete', PageDown: 'PageDown', PageUp: 'PageUp' };
  async function key(k, mods = []) {
    if (typeof mods === 'string') mods = mods.split('+').filter(Boolean);
    const m = mods.map((s) => s.toLowerCase().replace('ctrl', 'control'));
    const keyCode = KEYMAP[k] || k;
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: m });
    if (keyCode === 'Return') wc.sendInputEvent({ type: 'char', keyCode: '\r', modifiers: m });
    else if (keyCode.length === 1 && !m.includes('control')) wc.sendInputEvent({ type: 'char', keyCode, modifiers: m });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: m });
    await wait(40);
  }
  const type = async (text) => { for (const ch of text) await key(ch); };
  async function mouseAt(x, y, { button = 'left', clickCount = 1 } = {}) {
    x = Math.round(x); y = Math.round(y);
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount });
    await wait(60);
  }
  // clique real no centro de um elemento (seletor) ou em (x, y)
  async function click(target, opt) {
    const p = await run(`(() => { const e = document.querySelector(${JSON.stringify(target)}); if (!e) return null; e.scrollIntoView?.({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    if (!p) throw new Error(`click: elemento não encontrado: ${target}`);
    return mouseAt(p.x, p.y, opt);
  }
  // ponto "de fora": algo que não é camada nem controle (menus devem fechar; modais ficam)
  const outsidePoint = () => run(`(() => {
    const CONTENT = '.menu, .dialog, .cmdk-box, .bs-drawer, .more-pop, [role=dialog], [role=menu]';
    const INTER = 'button, a, input, select, textarea, label, [data-act], [data-menu], [contenteditable=true], [contenteditable=plaintext-only]';
    const pts = [];
    for (let fy = 0.92; fy > 0.1; fy -= 0.08) for (let fx = 0.97; fx > 0.1; fx -= 0.08) pts.push([innerWidth * fx, innerHeight * fy]);
    const PREF = ${JSON.stringify(o.outsidePref || o.editorSel)};
    const ranked = pts.map(([x, y]) => [x, y, document.elementFromPoint(x, y)]).sort((a, b) => (b[2]?.closest(PREF) ? 1 : 0) - (a[2]?.closest(PREF) ? 1 : 0));
    for (const [x, y] of ranked.map((r) => [r[0], r[1]])) {
      const e = document.elementFromPoint(x, y);
      if (!e || e.closest(CONTENT) || e.closest(INTER)) continue;
      return { x, y, over: (e.id ? '#' + e.id : e.tagName.toLowerCase()) + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '') };
    }
    return null;
  })()`);

  // ---------- fotografia da página ----------
  const snapshot = () => run(`(() => {
    const layers = (${LAYERS_JS(o.extraLayers)})().map(({ el }) => { const d = (n) => (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\\s+/).join('.') : ''); return { sel: el.tagName.toLowerCase() + d(el), text: (el.getAttribute('aria-label') || el.querySelector('.dlg-title,.cmdk-in,h1,h2,h3')?.textContent || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 40) }; });
    const a = document.activeElement;
    const ed = document.querySelector(${JSON.stringify(o.editorSel)});
    const d = (n) => (n ? n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\\s+/)[0] : '') : 'null');
    const cs = getComputedStyle(document.body), hs = getComputedStyle(document.documentElement);
    return { layers, focus: d(a), focusIsBody: !a || a === document.body || a === document.documentElement, focusInEditor: !!(ed && a && ed.contains(a)),
      focusText: a ? ((a.title || a.getAttribute?.('aria-label') || a.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 30)) : '',
      lock: cs.overflow === 'hidden' && document.body.dataset.lock !== undefined || /lock|noscroll|modal-open/.test(document.body.className) || document.body.style.overflow === 'hidden' || document.documentElement.style.overflow === 'hidden',
      bodyClass: document.body.className, pointerBlocked: cs.pointerEvents === 'none', editorText: ed ? ed.textContent.length : -1 };
  })()`);

  const sameLayers = (a, b) => a.length === b.length && a.every((l, i) => l.sel === b[i].sel);
  const layerDesc = (ls) => ls.map((l) => l.sel.replace(/^div/, '') + (l.text ? `("${l.text}")` : '')).join(' + ') || 'nenhuma';

  async function pressEscClean(n = 4) {
    for (let i = 0; i < n; i++) {
      const s = await snapshot();
      if (!s.layers.length) return;
      await key('Escape');
      await wait(80);
    }
  }
  // volta a um estado limpo entre ciclos (e relata o que sobrou)
  async function ensureClean(spec) {
    await pressEscClean();
    const s = await snapshot();
    if (s.layers.length) { await run(`document.querySelectorAll('.overlay').forEach((e) => e.remove()); true`).catch(() => {}); }
    await o.reset?.(api);
    await spec?.reset?.(api);
    if (o.focusEditor !== false) await run(`(() => { const e = document.querySelector(${JSON.stringify(o.editorSel)}); if (e && !e.contains(document.activeElement)) e.focus(); return true; })()`).catch(() => {});
    await wait(60);
    return snapshot();
  }

  const defX = '.x, [data-close], [aria-label="Fechar"], button[title="Fechar"], .bs-x, .bs-back';
  const clickInLayer = async (spec, kind, layerSel) => {
    const sel = spec[kind];
    const re = kind === 'cancel' ? /^(cancelar|fechar|não|nao|ok|concluído|concluido|fechar painel)$/i : kind === 'back' ? /^(voltar|‹|←)/i : null;
    const p = await run(`(() => {
      const root = ${layerSel ? `document.querySelector(${JSON.stringify(layerSel)})` : 'null'} || (${LAYERS_JS(o.extraLayers)})().map((x) => x.el).pop() || document;
      let e = null;
      const sel = ${JSON.stringify(sel || (kind === 'x' ? defX : ''))};
      if (sel) e = root.querySelector(sel) || document.querySelector(sel);
      if (!e && ${JSON.stringify(!!re)}) { const re = new RegExp(${JSON.stringify(re ? re.source : '.')}, 'i'); e = [...root.querySelectorAll('button')].filter((b) => re.test(b.textContent.trim()) || re.test(b.title || '')).pop(); }
      if (!e) return null;
      const r = e.getBoundingClientRect(); if (!r.width && !r.height) return null;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, tag: e.tagName };
    })()`);
    if (!p) return false;
    await mouseAt(p.x, p.y);
    return true;
  };

  // ---------- um probe ----------
  async function openIt(spec) { await jsOrFn(spec.open, api); }
  async function isOpen(spec, base, ms = 2000) {
    if (spec.isOpen) return until(spec.isOpen, ms);
    for (let t = 0; t < ms; t += 50) {
      const s = await snapshot();
      if (s.layers.length > base.layers.length || !sameLayers(s.layers, base.layers)) return s;
      await wait(50);
    }
    return false;
  }

  // o editor ainda aceita digitar? (opts.typingPrepare(a) põe o cursor num lugar seguro; por padrão só foca o editor)
  async function typingWorks() {
    const info = () => run(`(() => { const e = document.querySelector(${JSON.stringify(o.editorSel)}); if (!e) return null; const r = e.getBoundingClientRect(); const top = document.elementFromPoint(Math.min(innerWidth - 2, r.left + Math.min(40, r.width / 2)), Math.min(innerHeight - 2, Math.max(2, r.top + 8))); return { n: e.textContent.length, editable: e.isContentEditable, covered: !!top && !e.contains(top) && !top.contains(e) }; })()`);
    if (o.typingPrepare) await o.typingPrepare(api);
    else await run(`(() => { const e = document.querySelector(${JSON.stringify(o.editorSel)}); if (e) e.focus(); return true; })()`);
    await wait(40);
    const before = await info();
    if (!before) return null;
    if (!before.editable) return false;
    await key('z');
    await wait(60);
    const after = await info();
    if (after.n !== before.n) { await key('Backspace'); return true; }
    return false;
  }

  async function exitVia(name, spec, ctx) {
    const ex = typeof name === 'object' ? name : { name };
    switch (ex.name) {
      case 'esc': await key('Escape'); return true;
      case 'x': return clickInLayer(spec, 'x', spec.layer);
      case 'cancel': return clickInLayer(spec, 'cancel', spec.layer);
      case 'back': return typeof spec.back === 'function' ? (await spec.back(api), true) : clickInLayer(spec, 'back', spec.layer);
      case 'toggle': await jsOrFn(spec.toggle || spec.open, api); return true;
      case 'outside': {
        const p = await outsidePoint();
        if (!p) { ctx.notes.push('sem ponto livre para clicar fora'); return false; }
        ctx.outsideOver = p.over;
        await mouseAt(p.x, p.y);
        return true;
      }
      default:
        if (ex.js || ex.fn) { await jsOrFn(ex.js || ex.fn, api); return true; }
        throw new Error(`saída desconhecida: ${ex.name}`);
    }
  }

  async function probe(spec) {
    const res = { id: spec.id, group: spec.group || '', label: spec.label || spec.id, open: null, exits: {}, focus: null, clean: null, typing: null, errors: [], notes: [], issues: [] };
    results.push(res);
    if (process.env.NAV_VERBOSE) console.log(`[nav] > ${res.group} / ${res.label}`);
    const exits = spec.exits || ['esc'];
    const issue = (m) => { res.issues.push(m); };
    const errMark = () => consoleErrors.length;
    let first = true;
    for (const name of exits) {
      const exName = typeof name === 'object' ? name.name : name;
      const ctx = { notes: [] };
      try {
        const base0 = await ensureClean(spec);
        await spec.setup?.(api);
        const base = await snapshot();
        const e0 = errMark();
        const focusBefore = base.focus;
        await openIt(spec);
        await wait(o.settle);
        const opened = await isOpen(spec, base);
        if (first) res.open = !!opened;
        if (!opened) {
          if (first) issue(`não abriu (${spec.open && typeof spec.open === 'string' ? spec.open.slice(0, 60) : 'open()'})`);
          res.exits[exName] = null;
          await spec.teardown?.(api);
          first = false;
          break;
        }
        const openSnap = await snapshot();
        // extras de teclado, só no primeiro ciclo
        if (first && spec.arrows) {
          await key('Down'); await wait(60);
          const f = await run(`(() => { const a = document.activeElement; const l = (${LAYERS_JS(o.extraLayers)})().map((x) => x.el); return (!!a && l.some((e) => e.contains(a)) && a !== document.body) || !!l.some((e) => e.querySelector('.kb, [aria-selected=true]')); })()`);
          res.arrows = !!f;
          if (!f) issue('setas não navegam pelos itens');
        }
        if (first && spec.trap) {
          const inside = `(() => { const a = document.activeElement; const l = (${LAYERS_JS(o.extraLayers)})().map((x) => x.el); const root = ${spec.layer ? `document.querySelector(${JSON.stringify(spec.layer)})` : 'null'}; const rs = root ? [root] : l; return !!a && rs.some((e) => e.contains(a)); })()`;
          let okTrap = true; let where = '';
          for (let i = 0; i < 14 && okTrap; i++) { await key('Tab'); if (!(await run(inside))) { okTrap = false; where = (await snapshot()).focus; } }
          for (let i = 0; i < 14 && okTrap; i++) { await key('Tab', ['shift']); if (!(await run(inside))) { okTrap = false; where = (await snapshot()).focus; } }
          res.trap = okTrap;
          if (!okTrap) issue(`Tab sai do diálogo (foco foi para ${where})`);
        }
        const okExit = await exitVia(name, spec, ctx);
        if (!okExit) {
          res.exits[exName] = null; // não há esse botão
          ctx.notes.push(`${exName}: controle não encontrado`);
          res.notes.push(...ctx.notes);
          await ensureClean(spec);
          await spec.teardown?.(api);
          first = false;
          continue;
        }
        await wait(o.settle);
        let after = await snapshot();
        // saída esperada
        const expectStay = exName === 'outside' && spec.outside === 'stay';
        let closed = after.layers.length === base.layers.length && sameLayers(after.layers, base.layers);
        if (spec.isOpen) closed = !(await run(spec.isOpen).catch(() => false)) && closed;
        if (!closed && !expectStay) { for (let t = 0; t < 600 && !closed; t += 100) { await wait(100); after = await snapshot(); closed = sameLayers(after.layers, base.layers); } }
        let good;
        if (exName === 'outside' && (spec.outside === 'any')) { good = true; res.notes.push(`fora: ${closed ? 'fecha' : 'não fecha'}`); } else if (expectStay) { good = !closed; if (closed) issue('clicar fora fechou o modal (era para ficar)'); } else {
          good = closed;
          if (!closed) issue(`"${exName}" não fechou (sobrou: ${layerDesc(after.layers)}; esperado: ${layerDesc(base.layers)})`);
        }
        res.exits[exName] = !!good;
        if (expectStay && !closed) await ensureClean(spec);
        if (after.lock && !base.lock) { issue('trava de rolagem ficou'); good = false; res.clean = false; }
        if (after.pointerBlocked) { issue('body com pointer-events:none'); res.clean = false; }
        if (closed) {
          // foco
          if (!spec.noFocusCheck && !(exName === 'outside' && o.focusAfterOutside === false)) {
            const inv = spec.invoker ? await run(`(() => { const i = document.querySelector(${JSON.stringify(spec.invoker)}); const a = document.activeElement; return !!(i && a && (i === a || i.contains(a))); })()`) : false;
            const focusOk = !after.focusIsBody || (base.focusIsBody && spec.focus === 'body-ok');
            const sensible = after.focusInEditor || inv || (after.focus === focusBefore && !after.focusIsBody) || (focusOk && after.focus === focusBefore);
            if (res.focus !== false) res.focus = !!sensible;
            if (!sensible) issue(`foco perdido após "${exName}" (está em ${after.focus}${after.focusText ? ' "' + after.focusText + '"' : ''}; antes ${focusBefore})`);
          }
          if (res.clean !== false) res.clean = true;
        }
        const errs = consoleErrors.slice(e0).map((x) => x.msg.slice(0, 160));
        if (errs.length) { res.errors.push(...errs); issue(`erro de console: ${errs[0]}`); }
        if (!spec.noTyping && closed && exName === exits[exits.length - 1]) {
          res.typing = await typingWorks();
          if (res.typing === false) issue('o editor não aceita digitar depois de fechar');
        }
        await spec.teardown?.(api);
        void base0; void openSnap;
      } catch (e) {
        issue(`exceção em "${exName}": ${String(e.message || e).slice(0, 200)}`);
        res.exits[exName] = false;
      }
      res.notes.push(...ctx.notes);
      first = false;
    }
    await ensureClean(spec);
    res.pass = res.issues.length === 0;
    if (!res.pass) console.log(`[nav] FALHA ${res.group ? res.group + ' › ' : ''}${res.label}: ${res.issues.join(' | ')}`);
    return res;
  }

  // Esc fecha só a camada de cima: abre `bottom`, depois `top` (spec.open do probe), Esc -> sobra só a de baixo.
  async function nested(spec) {
    const res = { id: spec.id, group: spec.group || 'Aninhados', label: spec.label || spec.id, open: null, exits: {}, focus: null, clean: null, typing: null, errors: [], notes: [], issues: [], pass: true };
    results.push(res);
    try {
      const base = await ensureClean(spec);
      const e0 = consoleErrors.length;
      await jsOrFn(spec.bottom, api); await wait(o.settle);
      const s1 = await snapshot();
      res.open = s1.layers.length > base.layers.length;
      if (!res.open) res.issues.push('camada de baixo não abriu');
      else {
        await jsOrFn(spec.top, api); await wait(o.settle + 100);
        const s2 = await snapshot();
        if (s2.layers.length <= s1.layers.length && sameLayers(s2.layers, s1.layers)) res.issues.push('a camada de cima não abriu');
        else {
          if (spec.trap) { let ok = true; for (let i = 0; i < 12 && ok; i++) { await key('Tab'); ok = await run(`(() => { const a = document.activeElement; const ls = (${LAYERS_JS(o.extraLayers)})().map((x) => x.el); const top = ls[ls.length - 1]; return !!a && !!top && top.contains(a); })()`); } res.trap = ok; if (!ok) res.issues.push('Tab sai da camada de cima'); }
          await key('Escape'); await wait(o.settle + 100);
          const s3 = await snapshot();
          const onlyBottom = s3.layers.length === s1.layers.length && sameLayers(s3.layers, s1.layers);
          res.exits.esc1 = onlyBottom;
          if (!onlyBottom) res.issues.push(`1º Esc deveria fechar só a de cima (sobrou: ${layerDesc(s3.layers)}; esperado: ${layerDesc(s1.layers)})`);
          await key('Escape'); await wait(o.settle + 100);
          const s4 = await snapshot();
          const clean = sameLayers(s4.layers, base.layers);
          res.exits.esc2 = clean; res.clean = clean;
          if (!clean) res.issues.push(`2º Esc não limpou tudo (sobrou: ${layerDesc(s4.layers)})`);
          const sens = s4.focusInEditor || (!s4.focusIsBody);
          res.focus = !!sens; if (!sens) res.issues.push('foco perdido ao final');
          res.typing = await typingWorks(); if (res.typing === false) res.issues.push('editor não aceita digitar ao final');
        }
      }
      const errs = consoleErrors.slice(e0).map((x) => x.msg.slice(0, 160));
      if (errs.length) { res.errors.push(...errs); res.issues.push(`erro de console: ${errs[0]}`); }
    } catch (e) { res.issues.push(`exceção: ${String(e.message || e).slice(0, 200)}`); }
    await ensureClean(spec);
    res.pass = res.issues.length === 0;
    if (!res.pass) console.log(`[nav] FALHA aninhado ${res.label}: ${res.issues.join(' | ')}`);
    return res;
  }


  // Executa o comando e diz se surgiu alguma camada (sem registrar nada no relatório). Útil para classificar botões:
  // { opened, layers, errors, focusOk, closedAfterEsc } e deixa a página limpa.
  async function detect(spec) {
    const base = await ensureClean(spec);
    await spec.setup?.(api);
    const b2 = await snapshot();
    const e0 = consoleErrors.length;
    let err = null;
    try { await openIt(spec); } catch (e) { err = String(e.message || e); }
    await wait(o.settle);
    const s = await snapshot();
    const opened = s.layers.length > b2.layers.length || !sameLayers(s.layers, b2.layers);
    const errors = consoleErrors.slice(e0).map((x) => x.msg.slice(0, 160));
    if (err) errors.push(err);
    await spec.teardown?.(api);
    void base;
    return { opened, layers: s.layers, errors, snap: s, base: b2 };
  }
  // Comando que NÃO abre camada (ação direta): confere que nada ficou aberto/travado, o foco é sensato e não houve erro.
  async function action(spec) {
    const res = { id: spec.id, group: spec.group || '', label: spec.label || spec.id, open: null, exits: {}, focus: null, clean: null, typing: null, errors: [], notes: ['ação direta (sem camada)'], issues: [] };
    results.push(res);
    try {
      const d = await detect(spec);
      res.open = true;
      if (d.opened) { res.issues.push(`abriu uma camada inesperada: ${layerDesc(d.layers)}`); await ensureClean(spec); }
      res.errors.push(...d.errors);
      if (d.errors.length) res.issues.push(`erro de console: ${d.errors[0]}`);
      const s = await ensureClean(spec);
      if (!d.opened) {
        const sensible = d.snap.focusInEditor || !d.snap.focusIsBody || d.base.focusIsBody;
        res.focus = !!sensible; if (!sensible) res.issues.push(`foco perdido (${d.snap.focus})`);
        if (d.snap.lock) res.issues.push('trava de rolagem');
        res.clean = !d.snap.lock;
      }
      if (!spec.noTyping) { res.typing = await typingWorks(); if (res.typing === false) res.issues.push('o editor não aceita digitar depois'); }
      void s;
    } catch (e) { res.issues.push(`exceção: ${String(e.message || e).slice(0, 200)}`); }
    res.pass = res.issues.length === 0;
    if (!res.pass) console.log(`[nav] FALHA ${res.group ? res.group + ' › ' : ''}${res.label}: ${res.issues.join(' | ')}`);
    return res;
  }

  // registra um resultado avulso feito à mão (ex.: um fluxo específico): a.record({ id, label, group, issues: [...], notes: [...] })
  function record(r) {
    const res = { open: null, exits: {}, focus: null, clean: null, typing: null, errors: [], notes: [], issues: [], ...r };
    res.pass = res.issues.length === 0;
    results.push(res);
    if (!res.pass) console.log(`[nav] FALHA ${res.label}: ${res.issues.join(' | ')}`);
    return res;
  }

  // ---------- relatório ----------
  const mark = (v) => (v === true ? 'ok' : v === false ? 'FALHA' : '-');
  function markdown() {
    const failed = results.filter((r) => !r.pass);
    const L = [];
    L.push(`# Auditoria de navegação — ${o.mode}`, '');
    L.push(`Comandos auditados: **${results.length}** | com problema: **${failed.length}** | erros de console: **${consoleErrors.length}** | duração: ${Math.round((Date.now() - t0) / 1000)} s`, '');
    L.push('Legenda: ok = passou, FALHA = problema, - = não se aplica / controle inexistente.', '');
    L.push('| Grupo | Comando | Abre | Esc | X | Cancelar | Fora | Alternar | Voltar | Foco | Limpo | Digita | Obs. |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of results) {
      const e = r.exits;
      const obs = [...r.issues, ...r.notes.filter((n) => !r.issues.includes(n))].join('; ').replace(/\|/g, '/');
      L.push(`| ${r.group} | ${String(r.label).replace(/\|/g, '/')} | ${mark(r.open)} | ${mark(e.esc ?? e.esc1)} | ${mark(e.x)} | ${mark(e.cancel)} | ${mark(e.outside)} | ${mark(e.toggle)} | ${mark(e.back)} | ${mark(r.focus)} | ${mark(r.clean)} | ${mark(r.typing)} | ${obs.slice(0, 220)} |`);
    }
    if (failed.length) { L.push('', '## Problemas', ''); for (const r of failed) L.push(`- **${r.group ? r.group + ' › ' : ''}${r.label}**: ${r.issues.join('; ')}`); }
    return L.join('\n') + '\n';
  }
  function write() {
    const base = o.report || path.join(require('os').tmpdir(), `nav-${o.mode}.md`);
    const md = base.replace(/\.json$/, '.md');
    const js = md.replace(/\.md$/, '.json');
    fs.mkdirSync(path.dirname(md), { recursive: true });
    fs.writeFileSync(md, markdown());
    fs.writeFileSync(js, JSON.stringify({ mode: o.mode, total: results.length, failed: results.filter((r) => !r.pass).length, consoleErrors: consoleErrors.map((x) => x.msg), results }, null, 1));
    return { md, js };
  }
  async function finish({ exit = true } = {}) {
    const f = write();
    const failed = results.filter((r) => !r.pass);
    console.log(`[nav] ${o.mode}: ${results.length} comandos, ${failed.length} com problema. Relatório: ${f.md}`);
    if (!exit) return { failed: failed.length, ...f };
    if (failed.length) { console.error(`FALHOU: ${failed.length} problema(s) de navegação`); process.exit(1); return { failed: failed.length, ...f }; }
    console.log('OK');
    process.exit(0);
  }

  const api = { win, wc, run, wait, until, key, type, click, mouseAt, outsidePoint, snapshot, probe, nested, record, detect, action, layerDesc, ensureClean, results, consoleErrors, write, finish, opts: o };
  return api;
}

module.exports = { createNavAudit, LAYERS_JS };
