// Painel de Navegação, régua, barra de status, zoom, lista de fontes e a tela Arquivo (Backstage).
import { TextSelection } from '@tiptap/pm/state';
import { app, $, CM, GAP, relayout, pageDims, newDoc, openDoc, saveDoc, exportPdf, recent, setPage, flash, PAGE_SIZES } from './app.js';
import { openMenu, fillItems, esc } from './menu.js';
import { hydrateIcons } from './icons.js';
import { selectTab } from './ribbon.js';
import { selectMatch } from './dialogs.js';

const ed = () => app.editor;

// ---------- fontes ----------
let FONTS = ['Aptos', 'Aptos Display', 'Arial', 'Calibri', 'Cambria', 'Consolas', 'Courier New', 'Georgia', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana'];
export const fontNames = () => FONTS;
export async function loadFonts() {
  try {
    const r = await window.api.listFonts();
    for (const f of r.cloud || []) {
      try {
        const face = new FontFace(f.family, f.data, { weight: String(f.weight), style: f.style });
        document.fonts.add(face);
        face.load().catch(() => {});
      } catch { /* arquivo de fonte inválido */ }
    }
    FONTS = [...new Set([...(r.system || []), ...(r.cloud || []).map((f) => f.family)])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  } catch { /* mantém a lista padrão */ }
}
export function fontMenu(anchor) {
  const used = new Set();
  ed().state.doc.descendants((n) => n.marks?.forEach((m) => m.type.name === 'textStyle' && m.attrs.fontFamily && used.add(m.attrs.fontFamily.split(',')[0].replace(/["']/g, ''))));
  openMenu(anchor, (el, close) => {
    const pick = (f) => () => ed().chain().focus().setFontFamily(f).run();
    fillItems(el, [
      { head: 'Fontes do Tema' },
      { label: 'Aptos Display', sub: 'Títulos', style: 'font-family:"Aptos Display"', run: pick('Aptos Display') },
      { label: 'Aptos', sub: 'Corpo', style: 'font-family:Aptos', run: () => ed().chain().focus().unsetFontFamily().run() },
      ...(used.size ? [{ head: 'Fontes Usadas Recentemente' }, ...[...used].map((f) => ({ label: f, style: `font-family:"${f}"`, run: pick(f) }))] : []),
      { head: 'Todas as Fontes' },
      ...FONTS.map((f) => ({ label: f, style: `font-family:"${f}"`, run: pick(f) })),
    ], close);
  }, { className: 'fontlist' });
}

// ---------- zoom / modos ----------
export function setZoom(z) {
  app.zoom = Math.round(z * 100) / 100;
  $('sheet').style.zoom = app.zoom;
  $('zoom').value = Math.round(app.zoom * 100);
  $('zoomPct').textContent = `${Math.round(app.zoom * 100)}%`;
  relayout();
  drawRuler();
}
export function fitWidth() {
  const avail = $('scroller').clientWidth - 40;
  setZoom(Math.max(0.1, Math.min(5, avail / (pageDims().w * CM))));
}
export function fitPage() {
  const s = $('scroller');
  const { w, h } = pageDims();
  setZoom(Math.max(0.1, Math.min(5, Math.min((s.clientHeight - 30) / (h * CM), (s.clientWidth - 40) / (w * CM)))));
  scrollToPage(currentPage());
}
export function setWeb(web) {
  app.web = web;
  document.body.classList.toggle('web', web);
  $('sheet').style.height = '';
  relayout();
  app.emit('selection');
  drawRuler();
}

// ---------- páginas / estatísticas ----------
function caretY() {
  try {
    const c = ed().view.coordsAtPos(ed().state.selection.head);
    const r = $('sheet').getBoundingClientRect();
    return (c.top - r.top) / app.zoom;
  } catch { return 0; }
}
export function currentPage() {
  if (app.web || !app.pages.length) return 1;
  const y = caretY();
  let p = 1;
  app.pages.forEach((pg, i) => { if (y >= pg.top - GAP / 2) p = i + 1; });
  return p;
}
export function scrollToPage(n) {
  const pg = app.pages[Math.max(0, Math.min(app.pages.length - 1, n - 1))];
  if (!pg) return;
  const s = $('scroller');
  s.scrollTop = $('sheet').offsetTop * app.zoom + pg.top * app.zoom - 10;
  // coloca o cursor no começo da página
  const r = $('sheet').getBoundingClientRect();
  const m = app.page.margins;
  const hit = ed().view.posAtCoords({ left: r.left + (m.left * CM + 5) * app.zoom, top: r.top + (pg.top + m.top * CM + 8) * app.zoom });
  if (hit) ed().view.dispatch(ed().state.tr.setSelection(TextSelection.near(ed().state.doc.resolve(hit.pos))));
  ed().view.focus();
}
const countWords = (t) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;
export function docStats() {
  const doc = ed().state.doc;
  const text = doc.textBetween(0, doc.content.size, '\n', ' ');
  let paragraphs = 0;
  doc.descendants((n) => { if (n.isTextblock && n.textContent.trim()) paragraphs++; });
  let lines = 0;
  ed().view.dom.querySelectorAll('p, h1, h2, h3, h4, h5, h6, pre').forEach((el) => {
    if (!el.textContent.trim()) return;
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 16;
    lines += Math.max(1, Math.round(el.getBoundingClientRect().height / app.zoom / lh));
  });
  return { pages: app.web ? 1 : app.pages.length || 1, words: countWords(text), chars: text.replace(/\n/g, '').length, charsNoSpace: text.replace(/\s/g, '').length, paragraphs, lines };
}

// ---------- barra de status ----------
let statusRaf = 0;
function updateStatus() {
  statusRaf = 0;
  const total = app.web ? 1 : app.pages.length || 1;
  $('sbPage').textContent = `Página ${currentPage()} de ${total}`;
  const { from, to, empty } = ed().state.selection;
  const all = ed().storage.characterCount.words();
  if (!empty) {
    const sel = countWords(ed().state.doc.textBetween(from, to, ' ', ' '));
    $('sbWords').textContent = `${sel} de ${all.toLocaleString('pt-BR')} palavras`;
  } else $('sbWords').textContent = `${all.toLocaleString('pt-BR')} ${all === 1 ? 'palavra' : 'palavras'}`;
}
const scheduleStatus = () => { if (!statusRaf) statusRaf = requestAnimationFrame(updateStatus); };

// ---------- régua ----------
let rulerCanvas;
let markers = {};
export function drawRuler() {
  const host = $('hruler');
  if (!host || app.web || host.hidden) return;
  if (!rulerCanvas) {
    rulerCanvas = document.createElement('canvas');
    host.appendChild(rulerCanvas);
    const mk = (cls, svg, title) => {
      const d = document.createElement('div');
      d.className = `ind-marker ${cls}`;
      d.title = title;
      d.innerHTML = svg;
      host.appendChild(d);
      return d;
    };
    const tri = '<svg viewBox="0 0 10 8"><path d="M5 0 10 6H0Z" fill="#fff" stroke="#616161"/></svg>';
    markers.left = mk('left', tri, 'Recuo à Esquerda');
    markers.right = mk('right', tri, 'Recuo à Direita');
    for (const side of ['left', 'right']) dragMarker(markers[side], side);
  }
  const { w } = pageDims();
  const z = app.zoom;
  const m = app.page.margins;
  const dpr = devicePixelRatio || 1;
  const width = w * CM * z;
  const height = 18;
  rulerCanvas.width = Math.round(width * dpr);
  rulerCanvas.height = Math.round(height * dpr);
  rulerCanvas.style.width = `${width}px`;
  rulerCanvas.style.height = `${height}px`;
  const sheetR = $('sheet').getBoundingClientRect();
  const hostR = host.getBoundingClientRect();
  const left = sheetR.left - hostR.left;
  rulerCanvas.style.left = `${left}px`;
  const c = rulerCanvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#d4d4d4';
  c.fillRect(0, 0, width, height);
  const x0 = m.left * CM * z;
  const x1 = (w - m.right) * CM * z;
  c.fillStyle = '#fff';
  c.fillRect(x0, 0, x1 - x0, height);
  c.strokeStyle = '#bdbdbd';
  c.strokeRect(0.5, 0.5, width - 1, height - 1);
  c.fillStyle = '#505050';
  c.strokeStyle = '#505050';
  c.font = '10px "Segoe UI", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const step = 0.25;
  for (let cm = -m.left; cm <= w - m.left + 0.001; cm += step) {
    const x = x0 + cm * CM * z;
    if (x < 1 || x > width - 1) continue;
    const q = Math.round(cm / step);
    if (q % 4 === 0) {
      if (q !== 0 && z > 0.45) c.fillText(String(Math.abs(Math.round(cm))), x, height / 2 + 0.5);
    } else {
      const len = q % 2 === 0 ? 5 : 2;
      c.beginPath();
      c.moveTo(Math.round(x) + 0.5, height / 2 - len / 2);
      c.lineTo(Math.round(x) + 0.5, height / 2 + len / 2);
      c.stroke();
    }
  }
  // marcadores do parágrafo atual
  let indL = 0;
  let indR = 0;
  try {
    const d = ed().view.domAtPos(ed().state.selection.from).node;
    const el = (d.nodeType === 1 ? d : d.parentElement).closest('p, h1, h2, h3, h4, h5, h6');
    if (el) {
      const cs = getComputedStyle(el);
      indL = parseFloat(cs.marginLeft) || 0;
      indR = parseFloat(cs.marginRight) || 0;
      // recuo extra de listas/citações
      const pm = ed().view.dom.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      indL = (er.left - pm.left) / z;
      indR = (pm.right - er.right) / z;
    }
  } catch { /* sem seleção */ }
  markers.left.style.left = `${left + x0 + indL * z}px`;
  markers.right.style.left = `${left + x1 - indR * z}px`;
  markers.left.style.top = markers.right.style.top = '13px';
}
function dragMarker(el, side) {
  el.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const start = parseFloat(el.style.left);
    const move = (ev) => { el.style.left = `${start + ev.clientX - startX}px`; };
    const up = (ev) => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      const deltaCm = (ev.clientX - startX) / (CM * app.zoom);
      const attr = side === 'left' ? 'indentLeft' : 'indentRight';
      const curPx = side === 'left' ? currentIndentPx('marginLeft') : currentIndentPx('marginRight');
      const cur = curPx / CM;
      const next = Math.max(0, Math.round((cur + (side === 'left' ? deltaCm : -deltaCm)) * 4) / 4);
      ed().chain().focus().setParagraphAttrs({ [attr]: next || null }).run();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
}
function currentIndentPx(prop) {
  try {
    const d = ed().view.domAtPos(ed().state.selection.from).node;
    const el = (d.nodeType === 1 ? d : d.parentElement).closest('p, h1, h2, h3, h4, h5, h6');
    return parseFloat(getComputedStyle(el)[prop]) || 0;
  } catch { return 0; }
}

// ---------- Painel de Navegação ----------
let npTab = 'headings';
export function openNav(focusSearch) {
  $('navpane').hidden = false;
  $('showNav').checked = true;
  if (focusSearch) {
    const { from, to } = ed().state.selection;
    const sel = ed().state.doc.textBetween(from, to, ' ');
    if (sel && sel.length < 80) $('npSearch').value = sel;
    $('npSearch').focus();
    $('npSearch').select();
    if ($('npSearch').value) runSearch();
  }
  renderNav();
  setTimeout(drawRuler, 0);
}
export function closeNav() {
  const had = $('navpane').contains(document.activeElement);
  $('navpane').hidden = true;
  if (had) ed().commands.focus();
  $('showNav').checked = false;
  ed().commands.setSearch('');
  setTimeout(drawRuler, 0);
}
function runSearch() {
  const q = $('npSearch').value;
  ed().commands.setSearch(q, false);
  npTab = q ? 'results' : 'headings';
  renderNav();
  const res = ed().storage.search.results;
  if (res.length) selectMatch(res.find((r) => r.from >= ed().state.selection.from) || res[0]);
}
function renderNav() {
  if ($('navpane').hidden) return;
  document.querySelectorAll('.np-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.np === npTab));
  const list = $('npList');
  if (npTab === 'headings') {
    const hs = [];
    ed().state.doc.descendants((n, pos) => { if (n.type.name === 'heading') hs.push({ level: n.attrs.level, text: n.textContent, pos }); });
    list.innerHTML = hs.length
      ? hs.map((h) => `<button class="np-item" data-pos="${h.pos}" style="padding-left:${8 + (h.level - 1) * 16}px">${esc(h.text || '(vazio)')}</button>`).join('')
      : '<div class="np-empty">Crie um roteiro interativo do seu documento.<br><br>É uma ótima maneira de controlar onde você está ou de mover rapidamente seu conteúdo.<br><br>Para começar, vá até a seção Texto e aplique estilos de Título aos títulos do seu documento.</div>';
  } else {
    const q = ed().storage.search.query;
    const res = ed().storage.search.results;
    const doc = ed().state.doc;
    list.innerHTML = `<div class="np-empty" style="padding:4px 8px">${res.length} resultado${res.length === 1 ? '' : 's'}</div>` + res.slice(0, 300).map((r, i) => {
      const before = doc.textBetween(Math.max(0, r.from - 30), r.from, ' ', ' ');
      const after = doc.textBetween(r.to, Math.min(doc.content.size, r.to + 40), ' ', ' ');
      return `<button class="np-item" data-res="${i}">…${esc(before)}<mark>${esc(q)}</mark>${esc(after)}</button>`;
    }).join('');
  }
}

// ---------- Arquivo (Backstage) ----------
export function openBackstage(pane = 'home') {
  $('backstage').hidden = false;
  showPane(pane);
  // o foco entra na gaveta (item da tela atual) e fica presa nela até fechar
  ($('backstage').querySelector('.bs-nav [data-bs].active') || $('backstage').querySelector('.bs-nav [data-bs]'))?.focus();
}
export function closeBackstage() {
  $('backstage').hidden = true;
  $('bsContent').innerHTML = '';
  ed().commands.focus();
}
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };
const blankTile = '<button class="bs-tile" data-do="new"><div class="thumb"><i data-icon="doc" style="width:56px;height:56px"></i></div><span>Documento em branco</span></button>';
function recentList() {
  const list = recent();
  if (!list.length) return '<div style="color:#616161">Nenhum documento aberto recentemente.</div>';
  return list.map((p) => `<button class="bs-big" data-open="${esc(p)}" style="width:min(640px,100%)"><i data-icon="doc"></i><span><b>${esc(p.split(/[\\/]/).pop())}</b><br><small style="color:#616161">${esc(p)}</small></span></button>`).join('');
}
async function showPane(pane) {
  document.querySelectorAll('.bs-nav [data-bs]').forEach((b) => b.classList.toggle('active', b.dataset.bs === pane));
  const c = $('bsContent');
  const s = docStats();
  if (pane === 'home') c.innerHTML = `<h1>${greeting()}</h1><h2>Novo</h2><div class="bs-tiles">${blankTile}</div><h2>Recentes</h2>${recentList()}`;
  else if (pane === 'new') c.innerHTML = `<h1>Novo</h1><div class="bs-tiles">${blankTile}</div>`;
  else if (pane === 'open') c.innerHTML = `<h1>Abrir</h1><button class="bs-big" data-do="browse"><i data-icon="open"></i>Procurar</button><h2>Documentos recentes</h2>${recentList()}`;
  else if (pane === 'saveas') c.innerHTML = `<h1>Salvar Como</h1><button class="bs-big" data-do="saveas"><i data-icon="open"></i>Procurar</button><div style="color:#616161;margin-top:8px">Salva como Documento do Word (*.docx).</div>`;
  else if (pane === 'export') c.innerHTML = `<h1>Exportar</h1><button class="bs-big" data-do="pdf"><i data-icon="pdf"></i><span><b>Criar Documento PDF</b><br><small style="color:#616161">Preserva layout, formatação, fontes e imagens</small></span></button>`;
  else if (pane === 'info') {
    c.innerHTML = `<h1>Informações</h1><h2>${esc(app.name)}</h2><div style="color:#616161;margin-bottom:20px">${esc(app.path || 'Ainda não salvo')}</div>
      <h2>Propriedades</h2><div class="bs-props">
        <div>Páginas</div><div>${s.pages}</div><div>Palavras</div><div>${s.words.toLocaleString('pt-BR')}</div>
        <div>Caracteres</div><div>${s.chars.toLocaleString('pt-BR')}</div><div>Parágrafos</div><div>${s.paragraphs}</div>
        <div>Tamanho do papel</div><div>${esc(app.page.size)} (${String(pageDims().w).replace('.', ',')} x ${String(pageDims().h).replace('.', ',')} cm)</div>
        <div>Status</div><div>${app.dirty ? 'Alterações não salvas' : 'Salvo'}</div></div>`;
  } else if (pane === 'print') {
    c.innerHTML = `<h1>Imprimir</h1><div class="bs-print"><div class="settings">
        <div style="display:flex;gap:14px;align-items:center"><button class="printbtn" data-do="print"><i data-icon="print"></i>Imprimir</button>
        <label>Cópias: <input type="number" id="pr-copies" value="1" min="1" max="999" style="width:64px"></label></div>
        <label>Impressora<br><select id="pr-printer" style="width:100%"><option>Carregando...</option></select></label>
        <div style="font-weight:600;margin-top:6px">Configurações</div>
        <select id="pr-orient"><option value="portrait">Orientação Retrato</option><option value="landscape">Orientação Paisagem</option></select>
        <select id="pr-size">${Object.keys(PAGE_SIZES).map((k) => `<option>${k}</option>`).join('')}</select>
        <button class="bs-big" style="width:100%" data-do="pdfpreview"><i data-icon="pdf"></i>Abrir pré-visualização em PDF</button>
      </div><div class="preview"><iframe id="pr-frame" title="Visualização"></iframe></div></div>`;
    $('pr-orient').value = app.page.orientation;
    $('pr-size').value = PAGE_SIZES[app.page.size] ? app.page.size : 'A4';
    const refresh = async () => {
      const url = await window.api.previewPdf();
      if (url && $('pr-frame')) $('pr-frame').src = `${url}#toolbar=0&view=FitH`;
    };
    $('pr-orient').addEventListener('change', (e) => { setPage({ orientation: e.target.value }); refresh(); });
    $('pr-size').addEventListener('change', (e) => { const [w, h] = PAGE_SIZES[e.target.value]; setPage({ size: e.target.value, width: w, height: h }); refresh(); });
    window.api.getPrinters().then((ps) => {
      const sel = $('pr-printer');
      if (!sel) return;
      sel.innerHTML = ps.length ? ps.map((p) => `<option value="${esc(p.name)}" ${p.isDefault ? 'selected' : ''}>${esc(p.displayName || p.name)}</option>`).join('') : '<option value="">(nenhuma impressora)</option>';
    });
    setTimeout(refresh, 50);
  }
  hydrateIcons(c);
}

// ---------- ligação com o DOM ----------
export function initPanels() {
  // navegação
  $('npSearch').addEventListener('input', runSearch);
  $('npSearch').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const res = ed().storage.search.results;
      const cur = ed().state.selection.to;
      selectMatch(e.shiftKey ? [...res].reverse().find((r) => r.to < cur - 1) || res[res.length - 1] : res.find((r) => r.from >= cur) || res[0]);
    }
    if (e.key === 'Escape') { $('npSearch').value = ''; runSearch(); ed().commands.focus(); }
  });
  document.querySelector('.np-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-np]');
    if (b) { npTab = b.dataset.np; renderNav(); }
  });
  $('npList').addEventListener('click', (e) => {
    const b = e.target.closest('.np-item');
    if (!b) return;
    if (b.dataset.pos) {
      const pos = +b.dataset.pos + 1;
      const { view, state } = ed();
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)).scrollIntoView());
      view.focus();
    } else selectMatch(ed().storage.search.results[+b.dataset.res]);
  });
  $('showNav').addEventListener('change', (e) => (e.target.checked ? openNav() : closeNav()));
  $('showRuler').addEventListener('change', (e) => { $('hruler').hidden = !e.target.checked; drawRuler(); });

  // status e zoom
  $('zoom').addEventListener('input', (e) => setZoom(e.target.value / 100));
  $('sbWords').addEventListener('click', () => import('./dialogs.js').then((d) => d.wordCountDialog()));
  $('sbPage').addEventListener('click', () => import('./dialogs.js').then((d) => d.replaceDialog('goto')));
  $('scroller').addEventListener('scroll', () => { drawRuler(); scheduleStatus(); });
  $('scroller').addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(Math.min(5, Math.max(0.1, app.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))));
  }, { passive: false });
  window.addEventListener('resize', drawRuler);

  // clique nas folhas (fora do texto): coloca o cursor na posição mais próxima
  $('pages').addEventListener('mousedown', (e) => {
    if (app.hfEdit || e.target.closest('.hf')) return;
    e.preventDefault();
    const pm = ed().view.dom.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX, pm.left + 2), pm.right - 2);
    const hit = ed().view.posAtCoords({ left: x, top: Math.min(Math.max(e.clientY, pm.top + 2), pm.bottom - 2) });
    ed().commands.focus(hit ? hit.pos : 'end');
  });
  // clique duplo na margem superior/inferior: editar cabeçalho/rodapé
  $('sheet').addEventListener('dblclick', async (e) => {
    const { enterHF } = await import('./app.js');
    if (app.hfEdit || e.target.closest('p, h1, h2, h3, h4, h5, h6, li, td, th, pre')) return;
    // pela posição: margem superior = cabeçalho, inferior = rodapé daquela página
    const y = (e.clientY - $('sheet').getBoundingClientRect().top) / app.zoom;
    const idx = app.pages.findIndex((p) => y >= p.top && y < p.top + p.height);
    if (idx < 0) return;
    const p = app.pages[idx];
    if (y < p.top + app.page.margins.top * CM) enterHF('head', idx);
    else if (y > p.top + p.height - app.page.margins.bottom * CM) enterHF('foot', idx);
  });
  // sair da edição de cabeçalho com clique duplo no corpo
  $('pages').addEventListener('dblclick', async (e) => {
    if (app.hfEdit && !e.target.closest('.hf')) (await import('./app.js')).exitHF();
  });

  // backstage: Tab/Shift+Tab giram dentro da gaveta
  $('backstage').addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey) return;
    const f = [...$('backstage').querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), iframe, [tabindex]:not([tabindex="-1"])')].filter((x) => x.getClientRects().length);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
  });
  document.addEventListener('focusin', (e) => { if (!$('backstage').hidden && e.target instanceof Element && !$('backstage').contains(e.target) && !e.target.closest('.overlay, .menu, .cmdk')) $('backstage').querySelector('.bs-nav button')?.focus(); });
  document.querySelector('.bs-nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-bs]');
    if (b) showPane(b.dataset.bs);
  });
  $('bsContent').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-do], [data-open]');
    if (!b) return;
    if (b.dataset.open) { closeBackstage(); return openDoc(b.dataset.open); }
    const k = b.dataset.do;
    if (k === 'new') { closeBackstage(); newDoc(); }
    else if (k === 'browse') { closeBackstage(); openDoc(); }
    else if (k === 'saveas') { if (await saveDoc(true)) closeBackstage(); }
    else if (k === 'pdf') { if (await exportPdf(false)) closeBackstage(); }
    else if (k === 'pdfpreview') exportPdf(true);
    else if (k === 'print') {
      const ok = await window.api.print({ deviceName: $('pr-printer').value, copies: +$('pr-copies').value || 1 });
      flash(ok ? 'Documento enviado para a impressora' : 'A impressão foi cancelada ou falhou');
      if (ok) closeBackstage();
    }
  });

  app.on('selection', () => { scheduleStatus(); drawRuler(); });
  app.on('change', scheduleStatus);
  app.on('layout', () => { scheduleStatus(); drawRuler(); renderNav(); });
  app.on('page', drawRuler);
  app.on('loaded', () => { renderNav(); setTimeout(drawRuler, 0); });
  app.on('change', () => { clearTimeout(renderNav.t); renderNav.t = setTimeout(renderNav, 300); });
}

export { selectTab };
