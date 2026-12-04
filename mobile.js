// Comportamento responsivo/toque (celular e tablet). Script clássico, carregado no <head> de todas as páginas.
// Define as classes html/body: touch (ponteiro grosso ou Android), m-phone (<600px), m-tablet (600-1024), m-land (paisagem);
// variáveis --kb/--vvh (teclado na tela); gavetas de painéis laterais; barra inferior "Mais"; abas Código/PDF do LaTeX;
// pressão longa = menu de contexto; pinça (zoom) nas telas de documento/slide/PDF; deslizar para fechar.
// Na área de trabalho (ponteiro fino, janela larga) nada disso ativa: o layout fica como era.
(function () {
  'use strict';
  var de = document.documentElement;
  var isTouch = function () {
    try { return matchMedia('(pointer: coarse)').matches || (window.api && window.api.platform === 'android') || false; } catch (e) { return false; }
  };
  var touch = isTouch();
  var vv = window.visualViewport;
  var body = null;
  function classes() {
    var w = innerWidth, h = innerHeight, t = isTouch();
    var ph = w < 600, tb = w >= 600 && w <= 1024;
    [de, body].forEach(function (el) {
      if (!el) return;
      el.classList.toggle('touch', t);
      el.classList.toggle('m-phone', ph);
      el.classList.toggle('m-tablet', tb);
      el.classList.toggle('m-land', w > h);
      el.classList.toggle('m-narrow', w < 900);
    });
    touch = t;
  }
  function kb() {
    var h = vv ? vv.height : innerHeight;
    var inset = Math.max(0, Math.round(innerHeight - h - (vv ? vv.offsetTop : 0)));
    de.style.setProperty('--vvh', h + 'px');
    de.style.setProperty('--kb', inset + 'px');
    var open = inset > 120;
    [de, body].forEach(function (el) { if (el) el.classList.toggle('kb-open', open); });
    if (open) keepVisible();
  }
  var kt = 0;
  function keepVisible() {
    clearTimeout(kt);
    kt = setTimeout(function () {
      var a = document.activeElement;
      if (!a || a === document.body) return;
      var r = a.getBoundingClientRect();
      var sel = getSelection();
      if (sel && sel.rangeCount && a.isContentEditable) { var rr = sel.getRangeAt(0).getClientRects(); if (rr.length) r = rr[rr.length - 1]; }
      var vh = vv ? vv.height : innerHeight;
      var bar = document.getElementById('fbar') || document.querySelector('.cl-input, #claudeInput');
      var lim = vh - (bar && bar.getBoundingClientRect().height > 0 && bar.getBoundingClientRect().top > vh - 140 ? 0 : 56);
      if (r.bottom > lim || r.top < 56) { try { a.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch (e) { /* sem rolagem */ } }
    }, 120);
  }
  classes();
  if (vv) { vv.addEventListener('resize', kb); vv.addEventListener('scroll', kb); }
  addEventListener('resize', function () { classes(); kb(); });
  addEventListener('orientationchange', function () { classes(); kb(); });
  document.addEventListener('selectionchange', function () { if (de.classList.contains('kb-open')) keepVisible(); });
  document.addEventListener('focusin', function () { if (touch) keepVisible(); });

  // ---------- gavetas (painéis laterais viram folhas em tela cheia no celular) ----------
  // kind: open = fechada por padrão no celular (classe m-open); hidden = visível quando sem [hidden]; collapsed = visível sem .collapsed
  var DRAWERS = [
    { sel: '#navpane', label: 'Navegação', kind: 'hidden' },
    { sel: '#thumbs', label: 'Slides', kind: 'open' },
    { sel: '#animPaneEl', label: 'Animações', kind: 'hidden' },
    { sel: '#sidebar', label: 'Arquivos', kind: 'open' },
    { sel: '#left', label: 'Páginas', kind: 'open' },
    { sel: '#right', label: 'Detalhes', kind: 'collapsed' },
    { sel: '#frames', label: 'Quadros', kind: 'open' },
    { sel: '#claudePane', label: 'Claude', kind: 'hidden', noBtn: true },
    { sel: '#libpanel', label: 'Biblioteca', kind: 'hidden', noBtn: true }
  ];
  var CLOSE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var PANEL_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/></svg>';
  var MORE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><circle cx="5.5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="18.5" cy="12" r="1.9"/></svg>';
  function isOpen(d, el) {
    if (d.kind === 'open') return el.classList.contains('m-open');
    if (d.kind === 'hidden') return !el.hidden;
    return !el.classList.contains('collapsed');
  }
  function setOpen(d, el, on) {
    if (d.kind === 'open') el.classList.toggle('m-open', on);
    else if (d.kind === 'hidden') {
      el.hidden = !on;
    } else el.classList.toggle('collapsed', !on);
    refreshDrawerState();
  }
  function refreshDrawerState() {
    var any = DRAWERS.some(function (d) { var el = document.querySelector(d.sel); return el && el.dataset.mDrawer && isOpen(d, el) && body.classList.contains('m-phone'); });
    body.classList.toggle('m-drawer-open', any);
  }
  function decorateDrawer(d, el) {
    if (el.dataset.mDrawer) return;
    el.dataset.mDrawer = '1';
    el.classList.add('m-drawer');
    var bar = document.createElement('div');
    bar.className = 'm-drawer-bar';
    bar.innerHTML = '<span class="m-grip"></span><b>' + d.label + '</b><button type="button" class="m-close" aria-label="Fechar">' + CLOSE_SVG + '</button>';
    el.insertBefore(bar, el.firstChild);
    bar.querySelector('.m-close').addEventListener('click', function (ev) { ev.stopPropagation(); setOpen(d, el, false); });
    // deslizar para fechar (para a esquerda/para baixo)
    var sx = 0, sy = 0, tracking = false;
    el.addEventListener('touchstart', function (ev) { if (ev.touches.length !== 1) return; sx = ev.touches[0].clientX; sy = ev.touches[0].clientY; tracking = true; }, { passive: true });
    el.addEventListener('touchend', function (ev) {
      if (!tracking) return; tracking = false;
      var t = ev.changedTouches[0]; var dx = t.clientX - sx, dy = t.clientY - sy;
      var onBar = ev.target instanceof Element && !!ev.target.closest('.m-drawer-bar');
      if ((Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 2 && !(ev.target instanceof Element && ev.target.closest('input, textarea, [contenteditable], .scroll-x'))) || (onBar && dy > 70 && dy > Math.abs(dx))) setOpen(d, el, false);
    }, { passive: true });
  }
  function setupDrawers() {
    var nav = document.getElementById('tabs');
    if (!nav || !nav.querySelector('.rail-main')) return;
    var sheet = nav.querySelector('.rail-bottom') || nav;
    DRAWERS.forEach(function (d) {
      var el = document.querySelector(d.sel);
      if (!el || el.dataset.mDrawer) return;
      decorateDrawer(d, el);
      new MutationObserver(refreshDrawerState).observe(el, { attributes: true, attributeFilter: ['hidden', 'class'] });
      if (!d.noBtn) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'rail-item m-extra'; b.title = d.label;
        b.innerHTML = PANEL_SVG + '<span class="rl">' + d.label + '</span>';
        b.addEventListener('click', function () { setOpen(d, el, !isOpen(d, el)); body.classList.remove('m-more-open'); });
        sheet.appendChild(b);
      }
    });
  }
  // ---------- barra inferior: "Início + ferramentas + Mais" ----------
  function setupNav() {
    var nav = document.getElementById('tabs');
    if (!nav || !nav.querySelector('.rail-main') || nav.querySelector('.m-more')) return;
    var home = document.createElement('button');
    home.type = 'button'; home.className = 'rail-item m-home'; home.title = 'Início';
    home.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/></svg><span class="rl">Início</span>';
    home.addEventListener('click', function () { var g = document.querySelector('[data-act="goStart"]'); if (g) g.click(); });
    nav.insertBefore(home, nav.firstChild);
    var more = document.createElement('button');
    more.type = 'button'; more.className = 'rail-item m-more'; more.title = 'Mais';
    more.innerHTML = MORE_SVG + '<span class="rl">Mais</span>';
    more.addEventListener('click', function (e) { e.stopPropagation(); body.classList.toggle('m-more-open'); });
    nav.appendChild(more);
    document.addEventListener('click', function (e) {
      if (!body.classList.contains('m-more-open')) return;
      if (e.target instanceof Element && e.target.closest('#tabs .m-more, #tabs .m-extra')) return;
      body.classList.remove('m-more-open');
    }, true);
    // escolher qualquer item fecha a folha
    nav.addEventListener('click', function (e) { var b = e.target instanceof Element && e.target.closest('.rail-item'); if (b && !b.classList.contains('m-more')) setTimeout(function () { body.classList.remove('m-more-open'); }, 0); });
    // faixa de comandos: botão "Todos" abre o conjunto completo numa folha inferior
    var rb = document.getElementById('ribbon') || document.getElementById('quickbar');
    if (rb && !rb.querySelector('.m-ribbon-all')) {
      var all = document.createElement('button');
      all.type = 'button'; all.className = 'm-ribbon-all'; all.title = 'Todos os comandos'; all.setAttribute('aria-label', 'Todos os comandos');
      all.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 9l7 7 7-7"/></svg>';
      all.addEventListener('click', function (e) { e.stopPropagation(); body.classList.toggle('m-ribbon-sheet'); });
      rb.insertBefore(all, rb.firstChild);
      document.addEventListener('pointerdown', function (e) { if (body.classList.contains('m-ribbon-sheet') && !(e.target instanceof Element && e.target.closest('#ribbon, #quickbar, .menu, .overlay'))) body.classList.remove('m-ribbon-sheet'); }, true);
      rb.addEventListener('click', function (e) { var b = e.target instanceof Element && e.target.closest('button'); if (b && b !== all && !b.dataset.menu && !b.classList.contains('dd') && !b.classList.contains('tab')) setTimeout(function () { body.classList.remove('m-ribbon-sheet'); }, 0); });
    }
    // LaTeX: Código | PDF como abas no celular
    var pdfPane = document.getElementById('pdfPane'), edPane = document.getElementById('editorPane');
    if (pdfPane && edPane && !document.getElementById('mTabs')) {
      var seg = document.createElement('div');
      seg.id = 'mTabs'; seg.className = 'm-seg';
      seg.innerHTML = '<button type="button" data-v="code" class="on">Código</button><button type="button" data-v="pdf">PDF</button>';
      edPane.parentElement.insertBefore(seg, edPane);
      seg.addEventListener('click', function (e) {
        var b = e.target instanceof Element && e.target.closest('button[data-v]'); if (!b) return;
        body.classList.toggle('m-pdf-tab', b.dataset.v === 'pdf');
        seg.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
      });
      var compile = document.querySelector('[data-act="compile"]');
      if (compile) compile.addEventListener('click', function () { if (body.classList.contains('m-phone') || body.classList.contains('m-narrow')) seg.querySelector('[data-v="pdf"]').click(); });
    }
  }

  // ---------- gestos ----------
  function zoomTarget(t) {
    if (!(t instanceof Element)) return null;
    if (t.closest('#stage.board, body.boardmode #stage, body.boardmode canvas')) return null; // o quadro já trata pinça/pan
    return t.closest('#scroller, #canvasWrap, #stage, #pdfView, #gridwrap, #grid, #pdfPages, #center') || null;
  }
  function wheel(el, x, y, dy, ctrl) {
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaY: dy, ctrlKey: ctrl, deltaMode: 0 }));
  }
  function setupGestures() {
    var d0 = 0, acc = 0, el = null;
    var dist = function (t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); };
    document.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) { el = zoomTarget(e.target); d0 = dist(e.touches); acc = 0; } else el = null;
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (!el || e.touches.length !== 2) return;
      var d = dist(e.touches); if (!d0) { d0 = d; return; }
      acc += Math.log(d / d0); d0 = d;
      e.preventDefault();
      if (Math.abs(acc) > 0.045) { var mx = (e.touches[0].clientX + e.touches[1].clientX) / 2, my = (e.touches[0].clientY + e.touches[1].clientY) / 2; wheel(el, mx, my, -acc * 160, true); acc = 0; }
    }, { passive: false });
    document.addEventListener('touchend', function () { el = null; }, { passive: true });
    // pressão longa = menu de contexto (se o sistema não gerar o evento sozinho)
    var timer = 0, sx = 0, sy = 0, fired = false, native = false;
    document.addEventListener('contextmenu', function () { native = true; clearTimeout(timer); });
    document.addEventListener('touchstart', function (e) {
      clearTimeout(timer); fired = false; native = false;
      if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
      var t = e.target;
      if (t.closest('input, textarea, select, .cm-content, #editor, [contenteditable="true"], #fbar, .menu')) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      timer = setTimeout(function () {
        if (native) return;
        fired = true;
        t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: sx, clientY: sy, button: 2 }));
        if (navigator.vibrate) try { navigator.vibrate(10); } catch (er) { /* sem vibração */ }
      }, 520);
    }, { passive: true });
    document.addEventListener('touchmove', function (e) { var t = e.touches[0]; if (t && Math.hypot(t.clientX - sx, t.clientY - sy) > 10) clearTimeout(timer); }, { passive: true });
    ['touchend', 'touchcancel'].forEach(function (n) { document.addEventListener(n, function (e) { clearTimeout(timer); if (fired && e.cancelable) e.preventDefault(); }, { passive: false }); });
    // menus viram folhas de ações: toque no fundo fecha
    document.addEventListener('pointerdown', function (e) {
      if (!body.classList.contains('m-phone')) return;
      var l = document.getElementById('layer'); if (!l || !(e.target instanceof Element)) return;
      if (e.target === l || e.target.closest('.menu, .overlay > .dialog')) return;
    }, true);
  }
  // abas de folha: dialogos fecham ao tocar no fundo (apenas celular)
  function setupSheets() {
    document.addEventListener('click', function (e) {
      if (!body.classList.contains('touch') || !(e.target instanceof Element)) return;
      if (e.target.classList.contains('overlay') && body.classList.contains('m-phone')) { var c = e.target.querySelector('.dlg-title button, [data-act="cancel"], .btn.cancel'); if (c) c.click(); }
    });
  }

  function ready() {
    body = document.body;
    classes(); kb();
    setupGestures(); setupSheets();
    // o shell monta o #tabs/#ribbon depois do DOMContentLoaded e alguns painéis nascem depois; observa o corpo e tenta de novo
    var pending = 0;
    var go = function () { pending = 0; setupNav(); setupDrawers(); };
    new MutationObserver(function () { if (!pending) pending = setTimeout(go, 60); }).observe(body, { childList: true, subtree: true });
    go();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
