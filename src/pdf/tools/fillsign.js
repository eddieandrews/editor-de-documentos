// Ferramenta "Preencher e assinar" (estilo Acrobat Fill & Sign): texto, marcas, data, detecção de campos, formulários,
// assinaturas/rubricas (signpad.js), carimbos (stamps.js), assinatura digital com certificado e validação de assinaturas.
import { openMenu, dialog } from '../../menu.js';
import { hydrateIcons } from '../../icons.js';
import { h } from '../util.js';
import { newObj } from '../model.js';
import { section } from './ui.js';
import { openSignPad, loadSignatures, saveSignature, deleteSignature, renderTyped, INKS } from '../signpad.js';
import { placeGhost, stampMenu, stampGrid, fmtDate } from './stamps.js';

let off = [];
let panelCtx = null;
let markColor = '#111111';
let refreshPanel = null;
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

// ---------- estilos ----------
let styled = false;
function injectStyle() {
  if (styled) return; styled = true;
  const st = document.createElement('style');
  st.textContent = `
body.pdf-fs-hl .annotationLayer { --annotation-unfocused-field-background: url("data:image/svg+xml;charset=UTF-8,<svg width='1px' height='1px' xmlns='http://www.w3.org/2000/svg'><rect width='100%' height='100%' style='fill:rgba(164, 19, 60, 0.11);'/></svg>"); }
body:not(.pdf-fs-hl) .annotationLayer { --annotation-unfocused-field-background: none; }
body.pdf-fs-hl .annotationLayer :is(.textWidgetAnnotation, .choiceWidgetAnnotation) :is(input, textarea, select) { box-shadow: inset 0 0 0 1px rgba(164,19,60,.35); }
.annotationLayer :is(input, textarea, select):focus { outline: 2px solid #A4133C !important; }
.pdf-fs-marks { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.pdf-fs-mark { height: 38px; border: 1px solid #e6dde0; border-radius: 9px; background: #fff; font-size: 19px; line-height: 1; display: grid; place-items: center; }
.pdf-fs-mark:hover { background: #FDF0F3; border-color: #eec3cd; } .pdf-fs-mark.on { background: #FFE3E8; border-color: #A4133C; color: #800F2F; }
.pdf-fs-row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.pdf-fs-btn { min-height: 34px; padding: 0 8px; border: 1px solid #e6dde0; border-radius: 9px; background: #fff; font-size: 12.5px; display: flex; align-items: center; justify-content: center; gap: 6px; text-align: center; line-height: 1.15; }
.pdf-fs-btn i { width: 17px; height: 17px; color: #4a3f43; flex: none; } .pdf-fs-btn:hover { background: #FDF0F3; border-color: #eec3cd; } .pdf-fs-btn.on { background: #FFE3E8; border-color: #A4133C; color: #800F2F; }
.pdf-fs-btn.wide { grid-column: 1 / -1; }
.pdf-fs-btn.pri { background: #A4133C; color: #fff; border-color: #A4133C; } .pdf-fs-btn.pri:hover { background: #800F2F; } .pdf-fs-btn.pri i { color: #fff; }
.pdf-fs-chk { display: flex; align-items: center; gap: 8px; font-size: 12.5px; cursor: pointer; } .pdf-fs-chk input { accent-color: #A4133C; }
.pdf-fs-lib { display: flex; flex-direction: column; gap: 6px; }
.pdf-fs-sig { position: relative; display: grid; place-items: center; height: 52px; border: 1px solid #e6dde0; border-radius: 9px; background: #fff; cursor: pointer; }
.pdf-fs-sig:hover { border-color: #e3a9b6; background: #fffafb; } .pdf-fs-sig img { max-width: 86%; max-height: 40px; }
.pdf-fs-sig .rm { position: absolute; top: 3px; right: 4px; width: 20px; height: 20px; border-radius: 50%; color: #9a8b90; font-size: 14px; line-height: 20px; }
.pdf-fs-sig .rm:hover { background: #FFE3E8; color: #A4133C; }
.pdf-fs-target { position: absolute; border: 1.5px dashed #A4133C; background: rgba(164,19,60,.1); border-radius: 3px; pointer-events: auto; cursor: text; z-index: 8; }
.pdf-fs-target:hover { background: rgba(164,19,60,.22); }
.pdf-fs-menu { padding: 8px; width: 300px; }
.pdf-fs-menu .h { font-size: 11px; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: #8a7b80; margin: 6px 4px 4px; }
.pdf-fs-menu .lib { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.pdf-fs-menu .mi { width: 100%; }
#pdf-fs-banner { position: absolute; left: 50%; transform: translateX(-50%); top: 10px; z-index: 12; width: min(640px, calc(100% - 40px)); border-radius: 12px; background: #fff; box-shadow: 0 6px 24px rgba(40,10,20,.22), 0 0 0 1px rgba(0,0,0,.06); overflow: hidden; font-size: 13px; }
#pdf-fs-banner .bh { display: flex; align-items: center; gap: 10px; padding: 10px 12px 10px 14px; border-left: 5px solid; }
#pdf-fs-banner.ok .hd { border-color: #2E7D32; background: #EDF7EE; } #pdf-fs-banner.warn .hd { border-color: #F9A825; background: #FFF8E1; } #pdf-fs-banner.bad .hd { border-color: #C62828; background: #FDECEA; }
#pdf-fs-banner .bi { width: 22px; height: 22px; border-radius: 50%; color: #fff; display: grid; place-items: center; font-weight: 700; flex: none; }
#pdf-fs-banner.ok .bi { background: #2E7D32; } #pdf-fs-banner.warn .bi { background: #F9A825; } #pdf-fs-banner.bad .bi { background: #C62828; }
#pdf-fs-banner .bt { flex: 1; min-width: 0; } #pdf-fs-banner .bt small { display: block; color: #6d6064; margin-top: 2px; }
#pdf-fs-banner button { height: 26px; padding: 0 10px; border-radius: 13px; font-size: 12px; } #pdf-fs-banner button:hover { background: rgba(0,0,0,.07); }
#pdf-fs-banner .bd { padding: 6px 14px 10px; display: none; max-height: 220px; overflow: auto; border-top: 1px solid #eee; }
#pdf-fs-banner.open .bd { display: block; }
#pdf-fs-banner .bs { padding: 7px 0; border-bottom: 1px solid #f0e8ea; line-height: 1.4; } #pdf-fs-banner .bs:last-child { border: 0; }
#pdf-fs-banner .bs b.v { color: #2E7D32; } #pdf-fs-banner .bs b.i { color: #C62828; } #pdf-fs-banner .bs b.w { color: #B26A00; }
.pdf-dc { width: 440px; display: grid; grid-template-columns: 110px 1fr; gap: 10px; align-items: center; font-size: 13px; }
.pdf-dc input[type=text], .pdf-dc input[type=password], .pdf-dc select { height: 30px !important; width: 100%; box-sizing: border-box; }
.pdf-dc .full { grid-column: 1 / -1; }
.pdf-fs-rect { position: absolute; border: 2px solid #A4133C; background: rgba(164,19,60,.12); pointer-events: none; z-index: 9; }
`;
  document.head.append(st);
}

// ---------- utilidades ----------
const svgUrl = (inner, w = 100, hh = 100, color = '#111') => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${hh}" preserveAspectRatio="none" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`)}`;
const GLYPH_SVG = {
  check: '<path d="M12 55L40 82L88 18"/>', x: '<path d="M15 15L85 85M85 15L15 85"/>', dot: '<circle cx="50" cy="50" r="30" fill="currentColor"/>', line: '<path d="M10 50L90 50"/>',
};
const glyphUrl = (g, color) => svgUrl((GLYPH_SVG[g] || '').replace('currentColor', color), 100, 100, color);
const fontFor = (fam) => (/times|serif(?!.*sans)/i.test(fam || '') && !/sans/i.test(fam || '') ? 'Times' : /courier|mono/i.test(fam || '') ? 'Courier' : 'Helvetica');

// estilo do texto vizinho ao ponto: tamanho e família do item de texto mais próximo
async function nearbyStyle(ctx, page, x, y) {
  let best = null; let bd = 60;
  try {
    for (const it of await ctx.pageText(page)) {
      const dx = x < it.x ? it.x - x : x > it.x + it.w ? x - it.x - it.w : 0;
      const dy = y < it.y ? it.y - y : y > it.y + it.h ? y - it.y - it.h : 0;
      const d = Math.hypot(dx, dy * 1.4);
      if (d < bd) { bd = d; best = it; }
    }
  } catch { /* sem texto */ }
  if (!best) return { size: 12, font: 'Helvetica' };
  return { size: Math.max(7, Math.min(24, Math.round(best.size * 2) / 2)), font: fontFor(best.family) };
}
const textObj = (x, y, w, size, font, text, color) => newObj('text', { x, y, w, h: size * 1.2, text, font, size, color, bold: false, italic: false, underline: false, align: 'left', lineHeight: 1.2, bg: null });

// ---------- API principal ----------
function build(ctx) {
  const api = {};

  const stopTool = () => { if (/^fs-/.test(ctx.pointerTool()?.id || '')) ctx.setPointerTool(null); };

  api.textTool = () => {
    if (!ctx.S.loaded) return;
    ctx.annot.setTool(null);
    ctx.setPointerTool({
      id: 'fs-text', cursor: 'text',
      onDown: async ({ page, x, y }) => {
        const hitT = ctx.objsAt(page, x, y).filter((o) => o.type === 'text').pop();
        if (hitT) { ctx.setPointerTool(null); ctx.editText(page, hitT.id, { select: 'end' }); return; }
        const st = await nearbyStyle(ctx, page, x, y);
        const pb = ctx.pageBase(page);
        const o = textObj(x, y - st.size * 0.6, Math.min(220, Math.max(60, pb.w - x - 12)), st.size, st.font, '', markColor);
        ctx.addObj(page, o, { commit: false, select: false });
        ctx.setPointerTool(null);
        ctx.editText(page, o.id, { isNew: true });
      },
    });
  };

  api.dateTool = () => {
    if (!ctx.S.loaded) return;
    ctx.annot.setTool(null);
    ctx.setPointerTool({
      id: 'fs-date', cursor: 'text',
      onDown: async ({ page, x, y }) => {
        const st = await nearbyStyle(ctx, page, x, y);
        const txt = fmtDate();
        const o = textObj(x, y - st.size * 0.6, txt.length * st.size * 0.62 + 6, st.size, st.font, txt, markColor);
        ctx.addObj(page, o, { commit: false, select: false });
        ctx.setPointerTool(null);
        ctx.editText(page, o.id, { isNew: true, select: 'end' });
      },
    });
  };

  // marcas: ✓ ✗ ● — e retângulo, posicionadas com o fantasma (continua ativo até Esc)
  api.markTool = (kind) => {
    if (!ctx.S.loaded) return;
    ctx.annot.setTool(null);
    const isRect = kind === 'rect';
    const w = isRect ? 80 : kind === 'line' ? 26 : 14;
    const hh = isRect ? 24 : kind === 'line' ? 10 : 14;
    const render = () => (isRect ? svgUrl('<rect x="4" y="6" width="92" height="88" rx="4"/>', 100, 100, markColor) : glyphUrl(kind, markColor));
    placeGhost(ctx, {
      w, h: hh, render, keep: true, label: 'Adicionar marca', cursor: 'crosshair', hint: 'Clique para marcar (várias vezes). Esc termina.',
      make: (x, y) => (isRect ? newObj('rect', { x, y, w, h: hh, stroke: markColor, fill: null, width: 1.3, opacity: 1 }) : newObj('check', { x, y, w, h: hh, glyph: kind, color: markColor })),
    });
  };

  // ----- assinaturas -----
  api.placeSignature = (sig, kind = sig.kind || 'signature') => {
    if (!ctx.S.loaded) { ctx.toast('Abra um PDF para assinar.'); return null; }
    ctx.annot.setTool(null);
    const hh = kind === 'initials' ? 28 : 44;
    let w = hh * (sig.w / sig.h);
    let h2 = hh;
    if (w > 220) { w = 220; h2 = w * (sig.h / sig.w); }
    return placeGhost(ctx, { w, h: h2, render: () => sig.data, label: kind === 'initials' ? 'Adicionar rubrica' : 'Adicionar assinatura', hint: 'Clique para posicionar a assinatura. Esc cancela.',
      make: (x, y) => newObj('signature', { kind, x, y, w, h: h2, data: sig.data, opacity: 1, rotation: 0 }) });
  };
  api.createSignature = async (kind = 'signature', opts) => {
    if (!ctx.S.loaded) { ctx.toast('Abra um PDF para assinar.'); return null; }
    const r = await openSignPad(ctx, { kind, ...opts });
    if (!r) return null;
    if (r.save) { try { await saveSignature(ctx, r, kind); refreshPanel?.(); } catch (e) { ctx.toast(`Não foi possível salvar: ${e.message}`); } }
    api.placeSignature(r, kind);
    return r;
  };
  api.typedSignature = (text, font, color = '#111111') => renderTyped(text, font, color);

  api.signMenu = async (anchor) => {
    injectStyle();
    const lib = await loadSignatures(ctx);
    openMenu(anchor, (el, close) => {
      el.classList.add('pdf-fs-menu');
      const draw = (list) => {
        const sec = (title, kind) => {
          const items = list.filter((s) => (s.kind || 'signature') === kind);
          if (!items.length) return [];
          return [h('div', { class: 'h' }, title), h('div', { class: 'lib' }, ...items.map((s) => h('div', { class: 'pdf-fs-sig', 'data-sig': s.id, onclick: () => { close(); api.placeSignature(s, kind); } }, Object.assign(new Image(), { src: s.data }),
            h('button', { class: 'rm', title: 'Excluir', onclick: async (e) => { e.stopPropagation(); draw(await deleteSignature(ctx, s.id)); refreshPanel?.(); } }, '×'))))];
        };
        const mi = (label, icon, fn, sub) => { const b = h('button', { class: 'mi', onclick: () => { close(); fn(); } }, h('span', { class: 'ck' }), h('i', { 'data-icon': icon }), h('span', { class: 'two' }, h('span', { class: 'lbl' }, label), sub ? h('span', { class: 'sub' }, sub) : null)); return b; };
        el.replaceChildren(...sec('Minhas assinaturas', 'signature'), ...sec('Minhas rubricas', 'initials'),
          h('div', { class: 'h' }, 'Adicionar'),
          mi('Adicionar assinatura…', 'signT', () => api.createSignature('signature')),
          mi('Adicionar rubrica…', 'pen', () => api.createSignature('initials')),
          h('div', { class: 'msep' }),
          mi('Assinar com certificado digital…', 'lock', () => api.digitalDialog()),
          mi('Validar assinaturas', 'check', () => api.validate({ toast: true })));
        hydrateIcons(el);
      };
      draw(lib);
    }, { className: 'pdf-fs-menu' });
  };

  // ----- certificado digital -----
  api.signDigital = async (p) => {
    const doc = await ctx.buildDoc();
    const r = await ctx.call('pdf:sign-digital', {
      doc, options: {}, p12: p.p12, password: p.password || '', reason: p.reason || '', location: p.location || '', name: p.name || '', contact: p.contact || '',
      page: p.page ?? 0, rect: p.rect || null, appearance: p.appearance || null, suggested: `${ctx.doc.name}-assinado.pdf`,
    });
    if (!r) return null;
    const f = await ctx.call('pdf:open-path', { path: r.path });
    await ctx.open({ name: f.name ? f.name.replace(/\.pdf$/i, '') : r.name, path: f.path || r.path, data: f.data });
    ctx.toast('Documento assinado digitalmente.');
    return r;
  };

  // desenha o retângulo da assinatura numa página; resolve { page, rect } ou null (Esc)
  const drawRect = () => new Promise((res) => {
    ctx.toast('Arraste na página para desenhar a área da assinatura. Esc cancela.');
    let st = null; let box = null; let fin = false;
    const done = (v) => { if (fin) return; fin = true; box?.remove(); document.removeEventListener('keydown', onKey, true); if (ctx.pointerTool()?.id === 'fs-sigrect') ctx.setPointerTool(null); res(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } };
    document.addEventListener('keydown', onKey, true);
    ctx.annot.setTool(null);
    ctx.setPointerTool({
      id: 'fs-sigrect', cursor: 'crosshair',
      onDown: ({ page, x, y }) => { st = { page, x0: x, y0: y }; box = h('div', { class: 'pdf-fs-rect' }); ctx.seluiEl(page)?.append(box); },
      onMove: ({ x, y, down }) => {
        if (!st || !down) return;
        const s = ctx.view.s;
        Object.assign(box.style, { left: `${Math.min(st.x0, x) * s}px`, top: `${Math.min(st.y0, y) * s}px`, width: `${Math.abs(x - st.x0) * s}px`, height: `${Math.abs(y - st.y0) * s}px` });
      },
      onUp: ({ x, y }) => {
        if (!st) return;
        const r = { x: Math.min(st.x0, x), y: Math.min(st.y0, y), w: Math.abs(x - st.x0), h: Math.abs(y - st.y0) };
        const page = st.page; st = null;
        if (r.w < 20 || r.h < 12) { box?.remove(); ctx.toast('Área muito pequena. Tente de novo.'); return; }
        done({ page, rect: r });
      },
      onCancel: () => done(null),
    });
  });

  api.digitalDialog = async () => {
    if (!ctx.S.loaded) { ctx.toast('Abra um PDF para assinar.'); return; }
    injectStyle();
    const last = lsGet('pdf-sign-last', {});
    const sigs = (await loadSignatures(ctx)).filter((s) => (s.kind || 'signature') === 'signature');
    let p12 = null; let p12Name = '';
    const T = window.__pdfTest;
    if (T && T.p12) { p12 = T.p12; p12Name = 'teste.p12'; }
    const fileLbl = h('span', { style: { color: '#6d6064', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p12Name || 'Nenhum arquivo escolhido');
    const pickBtn = h('button', { class: 'pdf-fs-btn', 'data-dc': 'pick', onclick: async () => {
      const f = await ctx.call('pdf:pick-files', { title: 'Escolher certificado digital', kind: 'p12', multi: false }).catch((e) => { ctx.toast(e.message); return []; });
      if (f?.[0]) { p12 = f[0].data; fileLbl.textContent = f[0].name; }
    } }, 'Escolher…');
    const inp = (id, v, ph, type = 'text') => h('input', { type, id, value: v || '', placeholder: ph || '' });
    const pw = inp('dc-pw', '', '', 'password'); pw.dataset.dc = 'pw';
    const nm = inp('dc-nm', last.name, 'Nome do assinante'); const rs = inp('dc-rs', last.reason, 'Motivo (opcional)'); const lc = inp('dc-lc', last.location, 'Local (opcional)');
    const vis = h('input', { type: 'checkbox', checked: last.visible !== false, 'data-dc': 'visible' });
    const sel = h('select', {}, h('option', { value: '' }, 'Sem imagem (só texto)'), ...sigs.map((s) => h('option', { value: s.id }, `Assinatura salva ${sigs.indexOf(s) + 1}`)));
    const body = h('div', { class: 'pdf-dc' },
      h('span', {}, 'Certificado'), h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', minWidth: 0 } }, pickBtn, fileLbl),
      h('span', {}, 'Senha'), pw, h('span', {}, 'Nome'), nm, h('span', {}, 'Motivo'), rs, h('span', {}, 'Local'), lc,
      h('label', { class: 'pdf-fs-chk full' }, vis, 'Assinatura visível (desenhar o retângulo na página)'),
      h('span', {}, 'Aparência'), sel,
      h('div', { class: 'full', style: { color: '#8a7b80', fontSize: '12px' } }, 'A senha nunca é guardada. Ao assinar, o arquivo é salvo como uma cópia assinada e reaberto.'));
    dialog({
      title: 'Assinar com certificado digital', width: 520, body,
      buttons: [{ label: 'Cancelar', cancel: true }, { label: 'Assinar', primary: true, run: () => {
        if (!p12) { ctx.toast('Escolha o arquivo do certificado (.p12 ou .pfx).'); return false; }
        lsSet('pdf-sign-last', { name: nm.value, reason: rs.value, location: lc.value, visible: vis.checked });
        const base = { p12, password: pw.value, name: nm.value.trim(), reason: rs.value.trim(), location: lc.value.trim(), appearance: sigs.find((s) => s.id === sel.value)?.data || null };
        setTimeout(async () => {
          try {
            let place = { page: 0, rect: null };
            if (vis.checked) {
              if (T && T.signRect) place = T.signRect;
              else { place = await drawRect(); if (!place) return; }
            }
            await api.signDigital({ ...base, page: place.page, rect: place.rect });
          } catch (e) { ctx.dialog.alert('Assinatura digital', e.message); }
        }, 0);
        return true;
      } }],
    });
  };

  // ----- validação / banner -----
  let banner = null; let signedOpen = false; let warned = false;
  const closeBanner = () => { banner?.remove(); banner = null; };
  api.hasBanner = () => !!banner;
  api.verify = async () => {
    const bytes = ctx.doc.sources?.main;
    if (!bytes) return [];
    try { return await ctx.call('pdf:verify', { data: bytes }); } catch { return []; }
  };
  const showBanner = (sigs) => {
    closeBanner();
    const bad = sigs.filter((s) => !s.valid); const partial = sigs.filter((s) => s.valid && !s.coversWholeDocument);
    const kind = bad.length ? 'bad' : partial.length ? 'warn' : 'ok';
    const title = kind === 'ok' ? 'Assinado e todas as assinaturas são válidas.' : kind === 'warn' ? 'As assinaturas são válidas, mas o documento foi alterado depois de assinado.' : 'Há assinaturas inválidas: o documento foi modificado ou a assinatura está corrompida.';
    const el = h('div', { id: 'pdf-fs-banner', class: kind });
    const detBtn = h('button', { 'data-fs': 'details', onclick: () => el.classList.toggle('open') }, 'Detalhes');
    el.append(h('div', { class: 'bh' }, h('span', { class: 'bi' }, kind === 'ok' ? '✓' : '!'),
      h('div', { class: 'bt' }, h('b', {}, title), h('small', {}, `${sigs.length} assinatura${sigs.length > 1 ? 's' : ''}. Editar este documento invalidará as assinaturas existentes.`)), detBtn,
      h('button', { title: 'Fechar', onclick: closeBanner }, '✕')));
    el.append(h('div', { class: 'bd' }, ...sigs.map((s) => h('div', { class: 'bs' },
      h('b', { class: s.valid ? (s.coversWholeDocument ? 'v' : 'w') : 'i' }, `${s.valid ? (s.coversWholeDocument ? 'Válida' : 'Válida (documento alterado depois)') : 'Inválida'}: `), s.signer || s.name || 'Assinante',
      s.issuer ? ` · emitido por ${s.issuer}` : '', h('br'),
      h('span', { style: { color: '#6d6064' } }, [s.reason && `Motivo: ${s.reason}`, s.location && `Local: ${s.location}`, s.date && `Data: ${new Date(s.date).toLocaleString('pt-BR')}`, s.error && `Erro: ${s.error}`].filter(Boolean).join('  ·  '))))));
    document.getElementById('center')?.append(el);
    banner = el;
  };
  api.validate = async ({ toast = false } = {}) => {
    const sigs = await api.verify();
    if (!sigs.length) { closeBanner(); if (toast) ctx.toast('Este documento não tem assinaturas digitais.'); return sigs; }
    showBanner(sigs);
    return sigs;
  };

  // ----- formulário -----
  api.fieldCount = () => ctx.S.pdfs?.main?.widgetInfo?.size || 0;
  api.clearForm = async () => {
    if (!api.fieldCount()) { ctx.toast('Este documento não tem campos de formulário.'); return; }
    ctx.doc.fields = {};
    await ctx.applyFields();
    ctx.emit('fields-restored', {});
    ctx.emit('change', { kind: 'fields' });
    ctx.commit('Limpar formulário');
    ctx.toast('Formulário limpo.');
  };
  api.setHighlight = (on) => { document.body.classList.toggle('pdf-fs-hl', !!on); lsSet('pdf-fs-hl', !!on); };

  // Tab / Shift+Tab entre campos (também entre páginas)
  const fieldEls = () => [...document.querySelectorAll('#inner .annotationLayer :is(input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]))')]
    .filter((e) => e.offsetParent !== null || e.getClientRects().length)
    .map((e) => ({ e, p: +(e.closest('.pg')?.dataset.i || 0), r: e.getBoundingClientRect() }))
    .sort((a, b) => a.p - b.p || (Math.abs(a.r.top - b.r.top) > 4 ? a.r.top - b.r.top : a.r.left - b.r.left)).map((o) => o.e);
  const onTab = async (e) => {
    if (e.key !== 'Tab' || !e.target.closest?.('.annotationLayer')) return;
    e.preventDefault();
    const list = fieldEls();
    const i = list.indexOf(e.target);
    const next = list[i + (e.shiftKey ? -1 : 1)];
    if (next) { next.focus(); next.scrollIntoView?.({ block: 'center', inline: 'nearest' }); return; }
    const cur = +(e.target.closest('.pg')?.dataset.i || 0);
    const np = cur + (e.shiftKey ? -1 : 1);
    if (np < 0 || np >= ctx.doc.pages.length) return;
    ctx.goTo(np);
    for (let t = 0; t < 30; t++) {
      await new Promise((r) => setTimeout(r, 120));
      const l = fieldEls().filter((x) => +(x.closest('.pg')?.dataset.i) === np);
      if (l.length) { (e.shiftKey ? l[l.length - 1] : l[0]).focus(); return; }
    }
  };
  api.nextField = (dir = 1) => { const l = fieldEls(); const i = l.indexOf(document.activeElement); const n = l[(i + dir + l.length) % l.length]; n?.focus(); return n; };
  document.addEventListener('keydown', onTab, true);

  // ----- detectar campos em PDFs sem formulário -----
  let targetsOn = false;
  const clearTargets = () => document.querySelectorAll('.pdf-fs-target').forEach((e) => e.remove());
  api.findTargets = async (page) => {
    const out = [];
    for (const it of await ctx.pageText(page)) {
      const s = it.str; if (!s || !s.length) continue;
      const cw = it.w / s.length;
      for (const m of s.matchAll(/_{3,}|\.{6,}/g)) out.push({ kind: 'line', page, x: it.x + m.index * cw, y: it.y, w: m[0].length * cw, h: it.h, size: it.size, baseline: it.baseline, font: fontFor(it.family) });
      for (const m of s.matchAll(/[☐□▢❏]|\[\s?\]/g)) out.push({ kind: 'box', page, x: it.x + m.index * cw, y: it.y, w: m[0].length * cw, h: it.h, size: it.size, baseline: it.baseline });
    }
    return out;
  };
  const useTarget = (t) => {
    if (t.kind === 'box') {
      const sz = Math.min(t.h * 0.9, Math.max(9, t.w * 1.1));
      ctx.addObj(t.page, newObj('check', { x: t.x + (t.w - sz) / 2, y: t.y + (t.h - sz) / 2, w: sz, h: sz, glyph: 'check', color: markColor }), { label: 'Marcar caixa' });
      return;
    }
    const size = Math.max(8, Math.min(14, t.size));
    const o = textObj(t.x + 1, t.baseline - size * 0.94 - 1, t.w, size, t.font || 'Helvetica', '', markColor);
    ctx.addObj(t.page, o, { commit: false, select: false });
    ctx.editText(t.page, o.id, { isNew: true });
  };
  const drawTargets = async () => {
    clearTargets();
    if (!targetsOn) return;
    let n = 0;
    for (const p of ctx.mountedPages()) {
      const ui = ctx.seluiEl(p); if (!ui) continue;
      const s = ctx.view.s;
      for (const t of await api.findTargets(p)) {
        const el = h('div', { class: 'pdf-fs-target', 'data-kind': t.kind, title: t.kind === 'box' ? 'Clique para marcar' : 'Clique para escrever' });
        Object.assign(el.style, { left: `${t.x * s}px`, top: `${t.y * s}px`, width: `${t.w * s}px`, height: `${t.h * s}px` });
        el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); el.remove(); useTarget(t); });
        ui.append(el); n++;
      }
    }
    return n;
  };
  api.detect = async (on = !targetsOn) => {
    targetsOn = on;
    const n = await drawTargets();
    if (on) ctx.toast(n ? `${n} campos detectados nesta tela. Clique em um para preencher.` : 'Nenhum campo (linhas ____ ou caixas) encontrado nas páginas visíveis.');
    refreshPanel?.();
    return n || 0;
  };
  api.targetsOn = () => targetsOn;
  ctx.on('pgrendered', () => { if (targetsOn) drawTargets(); });
  ctx.on('select', () => { if (targetsOn) setTimeout(drawTargets, 0); });
  ctx.on('open', () => { targetsOn = false; clearTargets(); });

  // ao abrir um PDF assinado: banner automático e aviso de edição
  ctx.on('open', async () => {
    closeBanner(); signedOpen = false; warned = false;
    const sigs = await api.verify();
    if (sigs.length) { signedOpen = true; showBanner(sigs); }
    refreshPanel?.();
  });
  ctx.on('close', closeBanner);
  ctx.on('commit', () => { if (signedOpen && !warned) { warned = true; ctx.toast('Atenção: editar um documento assinado invalida as assinaturas digitais.', 5000); } });

  api.stopTool = stopTool;
  api.lastPad = () => openSignPad.last;
  return api;
}

// ---------- ligação com o app (sem depender de abrir a ferramenta) ----------
function boot() {
  const ctx = window.__pdf?.ctx;
  if (!ctx) { setTimeout(boot, 50); return; }
  if (ctx.fillsign) return;
  injectStyle();
  document.body.classList.toggle('pdf-fs-hl', lsGet('pdf-fs-hl', true));
  ctx.fillsign = build(ctx);
  ctx.hooks.stampMenu = (anchor) => stampMenu(anchor, ctx);
  ctx.hooks.signMenu = (anchor) => ctx.fillsign.signMenu(anchor);
}
boot();

// ---------- painel ----------
const btn = (label, icon, fn, cls = '', key = '') => {
  const b = h('button', { class: `pdf-fs-btn ${cls}`, 'data-key': key, onclick: fn }, icon ? h('i', { 'data-icon': icon }) : null, label);
  return b;
};

export default {
  id: 'fillsign', label: 'Preencher e assinar', icon: 'fillSign', color: '#00897B', order: 3,
  open(panel, ctx) {
    injectStyle();
    boot();
    panelCtx = ctx;
    const F = ctx.fillsign;
    const sync = () => {
      const cur = ctx.pointerTool()?.id;
      panel.querySelectorAll('[data-key]').forEach((b) => b.classList.toggle('on', b.dataset.key === cur || (b.dataset.key === 'fs-detect' && F.targetsOn())));
    };
    const marks = h('div', { class: 'pdf-fs-marks' },
      ...[['check', '✓', 'Marca de verificação'], ['x', '✗', 'Cruz'], ['dot', '●', 'Ponto'], ['line', '—', 'Traço'], ['rect', '▢', 'Retângulo']].map(([k, g, t]) => h('button', { class: 'pdf-fs-mark', 'data-key': `mark-${k}`, title: t, onclick: () => F.markTool(k) }, g)));
    const colors = h('div', { class: 'pdf-fs-marks', style: { gridTemplateColumns: 'repeat(6, 22px)', gap: '8px' } });
    const drawColors = () => colors.replaceChildren(...[...INKS.map((i) => i[0]), '#2E7D32'].map((c) => h('button', { style: { width: '22px', height: '22px', borderRadius: '50%', background: c, border: '2px solid #fff', boxShadow: c === markColor ? '0 0 0 2px #A4133C' : '0 0 0 1px #cfc4c8' }, onclick: () => { markColor = c; drawColors(); } })));
    drawColors();
    const hl = h('input', { type: 'checkbox', checked: document.body.classList.contains('pdf-fs-hl'), 'data-fs': 'hl', onchange: (e) => F.setHighlight(e.target.checked) });
    const lib = h('div', { class: 'pdf-fs-lib' });
    const info = h('p', { class: 'tp-note' });
    const drawLib = async () => {
      const list = await loadSignatures(ctx);
      lib.replaceChildren(...(list.length ? list.map((s) => h('div', { class: 'pdf-fs-sig', onclick: () => F.placeSignature(s, s.kind || 'signature') }, Object.assign(new Image(), { src: s.data }),
        h('button', { class: 'rm', title: 'Excluir', onclick: async (e) => { e.stopPropagation(); await deleteSignature(ctx, s.id); drawLib(); } }, '×'))) : [h('p', { class: 'tp-note' }, 'Nenhuma assinatura salva ainda.')]));
      const n = F.fieldCount();
      info.textContent = n ? `${n} campo${n > 1 ? 's' : ''} de formulário. Use Tab e Shift+Tab para navegar.` : 'Sem formulário: use "Detectar campos" para achar linhas e caixas no texto.';
    };
    refreshPanel = drawLib;
    panel.replaceChildren(
      section('Preencher', h('div', { class: 'pdf-fs-row' },
        btn('Texto', 'textCursor', () => F.textTool(), '', 'fs-text'), btn('Data', 'date', () => F.dateTool(), '', 'fs-date')),
        marks, h('div', { class: 'tp-h' }, 'Cor'), colors),
      section('Campos', info,
        h('div', { class: 'pdf-fs-row' }, btn('Detectar campos', 'find', () => F.detect(), '', 'fs-detect'), btn('Limpar formulário', 'eraser', () => F.clearForm())),
        h('label', { class: 'pdf-fs-chk' }, hl, 'Destacar campos')),
      section('Assinar', h('div', { class: 'pdf-fs-row' },
        btn('Assinar ▾', 'signT', (e) => F.signMenu(e.currentTarget), 'pri', 'sign'), btn('Rubrica ▾', 'pen', () => F.createSignature('initials'), '', 'initials')),
        lib),
      section('Certificado digital', h('div', { class: 'pdf-fs-row' },
        btn('Assinar com certificado…', 'lock', () => F.digitalDialog(), 'wide'), btn('Validar assinaturas', 'check', () => F.validate({ toast: true }), 'wide'))),
      section('Carimbos', stampGrid(ctx, 6), btn('Mais carimbos ▾', 'stampT', (e) => ctx.hooks.stampMenu(e.currentTarget), 'wide')),
    );
    hydrateIcons(panel);
    drawLib();
    sync();
    off = [ctx.on('pointer', sync), ctx.on('open', () => setTimeout(drawLib, 200))];
  },
  close(ctx) {
    off.forEach((f) => f()); off = []; refreshPanel = null;
    const c = ctx || panelCtx;
    c?.fillsign?.stopTool();
    if (c?.fillsign?.targetsOn()) c.fillsign.detect(false);
  },
};
