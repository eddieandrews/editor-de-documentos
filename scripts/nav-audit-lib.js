// Auditoria de navegação (entrar e sair de cada comando) para os modos Planilhas e Apresentações.
// Uso (dentro do smoke): const A = require('./nav-audit-lib')(win, { name: 'sheet', report: '...md', focusSel: '#grid' });
// Tudo roda na janela invisível do smoke; cliques e teclas são eventos reais (sendInputEvent).
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

module.exports = (win, cfg) => {
  const wc = win.webContents;
  try { wc.focus(); } catch { /* invisível */ }
  const rows = []; // { area, item, step, ok, note }
  const errors = [];
  let curErr = [];
  let ctx = '';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const run = (js) => wc.executeJavaScript(js);
  const until = async (js, ms = 4000) => { for (let t = 0; t < ms; t += 50) { try { if (await run(js)) return true; } catch { /* carregando */ } await wait(50); } return false; };
  wc.on('console-message', (e) => { const lvl = e.level; const msg = e.message; if (lvl === 'error' || lvl === 3) { curErr.push(msg); errors.push(`[${ctx}] ${msg}`); } });
  wc.on('render-process-gone', (_e, d) => { errors.push(`renderer caiu: ${d.reason}`); });

  const KM = { ArrowDown: 'Down', ArrowUp: 'Up', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return', Esc: 'Escape', ' ': 'Space' };
  const kd = (k, mods = []) => { k = KM[k] || k; wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); if (k.length === 1) wc.sendInputEvent({ type: 'char', keyCode: k, modifiers: mods }); else if (k === 'Return') wc.sendInputEvent({ type: 'char', keyCode: String.fromCharCode(13), modifiers: mods }); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); };
  const key = async (k, mods = [], ms = 60) => { kd(k, mods); await wait(ms); };
  const typeText = async (t) => { for (const ch of t) { kd(ch, /^[A-ZÀ-Ý]$/.test(ch) ? ['shift'] : []); await wait(12); } await wait(40); };
  const mouseAt = async (x, y, button = 'left') => {
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 });
    await wait(80);
  };
  // centro de um elemento (seletor + índice) em coordenadas da janela
  const center = (sel, idx = 0) => run(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => { const b = e.getBoundingClientRect(); return (b.width || b.height) && getComputedStyle(e).visibility !== 'hidden'; }); const el = els[${idx}]; if (!el) return null; el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); const b = el.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
  const click = async (sel, idx = 0, button = 'left') => { const c = await center(sel, idx); if (!c) return false; await mouseAt(c.x, c.y, button); return true; };

  // ---- estado de camadas: o que não pode ficar para trás depois de sair de um comando ----
  const LAYERS = cfg.layers || '#layer > *, .cmdk:not([hidden]), #backstage:not([hidden])';
  const snap = () => run(`(() => {
    const vis = (el) => { const s = getComputedStyle(el); return !el.hidden && s.display !== 'none' && s.visibility !== 'hidden'; };
    const layers = [...document.querySelectorAll(${JSON.stringify(LAYERS)})].filter(vis).map((e) => (e.id ? '#' + e.id : '') + '.' + (e.className || e.tagName).toString().split(' ')[0]);
    const a = document.activeElement;
    return { layers, menus: document.querySelectorAll('.menu').length, dialogs: document.querySelectorAll('.overlay').length,
      overflow: document.body.style.overflow || '', pe: document.body.style.pointerEvents || '',
      active: a ? (a.tagName + (a.id ? '#' + a.id : '') + (a.className && typeof a.className === 'string' ? '.' + a.className.split(' ')[0] : '')) : 'null',
      focusOk: !!a && a !== document.body && a !== document.documentElement };
  })()`);
  const record = (area, item, step, ok, note = '') => { rows.push({ area, item, step, ok: !!ok, note }); if (!ok) console.log(`FALHA [${area}] ${item} :: ${step} ${note}`); };

  // garante estado limpo (fecha tudo o que estiver aberto) e devolve o que precisou fechar
  const reset = async () => {
    const before = await snap();
    for (let i = 0; i < 5; i++) {
      const s = await snap();
      if (!s.layers.length) break;
      await key('Escape', [], 80);
    }
    const s = await snap();
    if (s.layers.length) await run(cfg.forceClose || '0');
    if (cfg.afterReset) await run(cfg.afterReset);
    return before;
  };

  // estado "limpo" depois de sair: nenhuma camada, sem trava de rolagem, foco no lugar certo
  const expectClean = async (area, item, step, { focus = true } = {}) => {
    await wait(cfg.settle || 90);
    const s = await snap();
    const probs = [];
    if (s.layers.length) probs.push('restou: ' + s.layers.join(', '));
    if (s.overflow === 'hidden') probs.push('rolagem travada');
    if (s.pe === 'none') probs.push('pointer-events travado');
    if (focus && !s.focusOk) probs.push('foco perdido (' + s.active + ')');
    record(area, item, step, !probs.length, probs.join('; '));
    return !probs.length;
  };

  // a área de trabalho ainda responde: foca, digita uma letra, vê o editor abrir (ou a sua marca) e cancela
  const expectResponsive = async (area, item, step) => {
    const ok = await run(cfg.respondProbe);
    record(area, item, step, ok === true, ok === true ? '' : 'área principal não responde: ' + JSON.stringify(ok));
    return ok === true;
  };

  const errorsSince = () => { const e = curErr; curErr = []; return e; };

  const dumpReport = () => {
    const by = new Map();
    for (const r of rows) { if (!by.has(r.area)) by.set(r.area, new Map()); const m = by.get(r.area); if (!m.has(r.item)) m.set(r.item, []); m.get(r.item).push(r); }
    let md = `# Auditoria de navegação: ${cfg.title || cfg.name}\n\nGerado por scripts/nav-${cfg.name}.js (smoke-run.js nav-${cfg.name}). Cada linha = um comando; "Passos" lista as verificações feitas (entrar, sair, estado limpo, área responde).\n\n`;
    const total = rows.length; const bad = rows.filter((r) => !r.ok).length;
    md += `**${total} verificações, ${bad} falhas.**\n\n`;
    for (const [area, items] of by) {
      md += `## ${area}\n\n| Item | Passos | Resultado | Observações |\n|---|---|---|---|\n`;
      for (const [item, rs] of items) {
        const fails = rs.filter((r) => !r.ok);
        md += `| ${String(item).replace(/\|/g, '/')} | ${rs.map((r) => r.step).join(', ').replace(/\|/g, '/')} | ${fails.length ? 'FALHA' : 'OK'} | ${fails.map((f) => `${f.step}: ${f.note}`).join(' / ').replace(/\|/g, '/')} |\n`;
      }
      md += '\n';
    }
    if (cfg.notes) md += cfg.notes() + '\n';
    if (errors.length) md += `## Erros de console\n\n${[...new Set(errors)].map((e) => `- ${e.replace(/\n/g, ' ').slice(0, 300)}`).join('\n')}\n`;
    try { fs.mkdirSync(path.dirname(cfg.report), { recursive: true }); fs.writeFileSync(cfg.report, md); } catch (e) { console.log('relatório não gravado', e.message); }
  };

  const finish = (extra = []) => {
    dumpReport();
    const bad = rows.filter((r) => !r.ok);
    const all = [...bad.map((r) => `[${r.area}] ${r.item} :: ${r.step} ${r.note}`), ...errors.filter((e) => !(cfg.ignoreErrors || []).some((rx) => rx.test(e))), ...extra];
    console.log(`nav-${cfg.name}: ${rows.length} verificações, ${bad.length} falhas, ${errors.length} erros de console`);
    if (all.length) { console.error('FALHOU:\n' + all.slice(0, 80).join('\n')); app.exit(1); return; }
    console.log('OK');
    app.exit(0);
  };

  return { wc, win, wait, run, until, key, kd, typeText, mouseAt, center, click, snap, record, reset, expectClean, expectResponsive, errorsSince, finish, setCtx: (c) => { ctx = c; }, rows, errors, cfg };
};
