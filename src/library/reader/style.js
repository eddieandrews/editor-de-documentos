// Estilo do leitor de estudo e das telas de Estudo (injetado uma vez). Usa as variáveis do aplicativo (--card, --accent...)
// com valores padrão e define o próprio tema de leitura (claro, sépia, noite) em .rd[data-theme].
export const READER_CSS = `
.rd { --rd-bg: var(--canvas, #E8E4E6); --rd-bar: var(--card, #fff); --rd-side: var(--card, #fff); --rd-text: var(--text, #2B2326); --rd-muted: var(--muted, #6A5D61); --rd-line: var(--line, #E4DEE0); --rd-hover: var(--hover, #EAE5E7); --rd-acc: var(--accent, #1A6FB0); --rd-acc-soft: var(--accent-soft2, #E4EFF8); --rd-acc-dark: var(--accent-dark, #12507F); --rd-page: #fff; --rd-shadow: 0 1px 3px rgba(40,10,20,.2), 0 6px 22px rgba(40,10,20,.14);
  position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; background: var(--rd-bg); color: var(--rd-text); font: 13px/1.4 'Segoe UI', system-ui, sans-serif; }
.rd.embedded { position: absolute; }
.rd[data-theme="sepia"] { --rd-bg: #E6DBC1; --rd-bar: #F4ECD8; --rd-side: #F4ECD8; --rd-text: #4A3B28; --rd-muted: #7C6B54; --rd-line: #DBCCAA; --rd-hover: #EADFC4; --rd-page: #F8F1DE; --rd-acc: #9A5B13; --rd-acc-soft: #F0DEB8; --rd-acc-dark: #6F400B; --rd-shadow: 0 1px 3px rgba(80,50,10,.25), 0 6px 22px rgba(80,50,10,.16); }
.rd[data-theme="noite"] { --rd-bg: #131216; --rd-bar: #211E25; --rd-side: #211E25; --rd-text: #E8E2E6; --rd-muted: #A79EA4; --rd-line: #38333C; --rd-hover: #2C2830; --rd-page: #1B191E; --rd-acc: #86B8EC; --rd-acc-soft: #2A3A4E; --rd-acc-dark: #B3D3F4; --rd-shadow: 0 1px 3px rgba(0,0,0,.6), 0 6px 22px rgba(0,0,0,.5); }
.rd *, .rd *::before, .rd *::after { box-sizing: border-box; }
.rd button { font: inherit; color: inherit; cursor: pointer; }
.rd svg.i { width: 17px; height: 17px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }

/* barra superior */
.rd-top { display: flex; align-items: center; gap: 6px; height: 48px; padding: 0 calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 10px) 0 10px; background: var(--rd-bar); border-bottom: 1px solid var(--rd-line); -webkit-app-region: drag; flex: none; z-index: 3; }
.rd.embedded .rd-top { padding-right: 10px; }
.rd-top > * { -webkit-app-region: no-drag; flex: none; }
.rd-top { white-space: nowrap; }
.rd-tools { display: inline-flex; align-items: center; gap: 1px; }
.rd-pgn { margin-right: 6px; }
.rd-top .grow { flex: 1 1 8px; min-width: 8px; -webkit-app-region: drag; }
.rd-back { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px 0 8px; border: 0; border-radius: 16px; background: var(--rd-acc-soft); color: var(--rd-acc-dark); font-weight: 600; }
.rd-back:hover { filter: brightness(.96); }
.rd-ttl { display: flex; flex-direction: column; min-width: 0; max-width: 28vw; margin: 0 6px 0 4px; line-height: 1.2; }
.rd-ttl b { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rd-ttl span { font-size: 11.5px; color: var(--rd-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rd-ib { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-width: 32px; height: 32px; padding: 0 7px; border: 0; border-radius: 8px; background: transparent; color: var(--rd-text); }
.rd-ib:hover { background: var(--rd-hover); }
.rd-ib.on { background: var(--rd-acc-soft); color: var(--rd-acc-dark); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--rd-acc) 35%, transparent); }
.rd-ib[disabled] { opacity: .4; pointer-events: none; }
.rd-sep { width: 1px; height: 22px; background: var(--rd-line); margin: 0 4px; flex: none; }
.rd-pgin { width: 44px; height: 28px; text-align: center; border: 1px solid var(--rd-line); border-radius: 7px; background: transparent; color: var(--rd-text); font: inherit; }
.rd-pgin:focus { outline: none; border-color: var(--rd-acc); box-shadow: 0 0 0 3px var(--rd-acc-soft); }
.rd-zoom { min-width: 54px; }
.rd-colors { display: inline-flex; align-items: center; gap: 3px; padding: 0 4px; }
.rd-dot { width: 18px; height: 18px; border-radius: 50%; border: 2px solid var(--rd-bar); box-shadow: 0 0 0 1px rgba(60,10,25,.25); padding: 0; cursor: pointer; transition: transform .1s; }
.rd-dot:hover { transform: scale(1.15); }
.rd-dot.on { box-shadow: 0 0 0 2px var(--rd-acc); }
@media (max-width: 1180px) { .rd-ttl { display: none; } .rd-find { width: 150px; } .rd-themename { display: none; } }
.rd-find { display: flex; align-items: center; gap: 4px; height: 32px; padding: 0 4px 0 10px; border: 1px solid var(--rd-line); border-radius: 16px; background: transparent; width: 230px; transition: width .15s; }
.rd-find:focus-within { border-color: var(--rd-acc); box-shadow: 0 0 0 3px var(--rd-acc-soft); }
.rd-find input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--rd-text); font: inherit; }
.rd-find small { color: var(--rd-muted); font-size: 11.5px; white-space: nowrap; }
.rd-find .rd-ib { height: 24px; min-width: 24px; padding: 0 3px; }

/* corpo */
.rd-body { flex: 1; min-height: 0; display: flex; position: relative; }
.rd-side { width: 288px; flex: none; display: flex; flex-direction: column; background: var(--rd-side); border-right: 1px solid var(--rd-line); min-width: 0; }
.rd-tabs { display: flex; gap: 2px; padding: 8px 8px 0; border-bottom: 1px solid var(--rd-line); }
.rd-tab { flex: 1; height: 32px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--rd-muted); font-weight: 500; border-radius: 6px 6px 0 0; }
.rd-tab:hover { background: var(--rd-hover); }
.rd-tab.on { color: var(--rd-acc-dark); border-bottom-color: var(--rd-acc); }
.rd-pane { flex: 1; min-height: 0; overflow: auto; display: none; }
.rd-pane.on { display: block; }
.rd-pane.flex.on { display: flex; flex-direction: column; }
.rd-thumbs { padding: 12px 0; display: flex; flex-direction: column; align-items: center; gap: 12px; }
.rd-th { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px; border-radius: 8px; border: 0; background: transparent; }
.rd-th:hover { background: var(--rd-hover); }
.rd-th canvas { display: block; background: var(--rd-page); box-shadow: var(--rd-shadow); border-radius: 2px; }
.rd-th span { font-size: 11.5px; color: var(--rd-muted); }
.rd-th.cur { background: var(--rd-acc-soft); }
.rd-th.cur span { color: var(--rd-acc-dark); font-weight: 600; }
.rd-outline { padding: 8px 6px 14px; }
.rd-ol { list-style: none; margin: 0; padding: 0; }
.rd-ol .rd-ol { padding-left: 14px; }
.rd-oli { display: flex; align-items: flex-start; gap: 2px; }
.rd-olt { flex: none; width: 20px; height: 24px; border: 0; background: transparent; color: var(--rd-muted); border-radius: 5px; padding: 0; }
.rd-olt:hover { background: var(--rd-hover); }
.rd-oll { flex: 1; text-align: left; border: 0; background: transparent; padding: 4px 6px; border-radius: 6px; line-height: 1.3; }
.rd-oll:hover { background: var(--rd-hover); }
.rd-empty { padding: 22px 18px; color: var(--rd-muted); text-align: center; }

/* painel de anotações */
.rd-ahead { padding: 10px 10px 8px; border-bottom: 1px solid var(--rd-line); display: flex; flex-direction: column; gap: 8px; }
.rd-chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.rd-chip { height: 24px; padding: 0 9px; border-radius: 12px; border: 1px solid var(--rd-line); background: transparent; font-size: 11.5px; color: var(--rd-muted); }
.rd-chip:hover { background: var(--rd-hover); }
.rd-chip.on { background: var(--rd-acc-soft); color: var(--rd-acc-dark); border-color: color-mix(in srgb, var(--rd-acc) 40%, transparent); }
.rd-chip.dot { width: 22px; height: 22px; padding: 0; border-radius: 50%; border: 2px solid var(--rd-side); box-shadow: 0 0 0 1px rgba(60,10,25,.25); opacity: .55; }
.rd-chip.dot.on { opacity: 1; box-shadow: 0 0 0 2px var(--rd-acc); }
.rd-alist { flex: 1; overflow: auto; padding: 8px; display: flex; flex-direction: column; gap: 8px; }
.rd-an { position: relative; border-radius: 10px; border: 1px solid var(--rd-line); padding: 8px 10px 8px 14px; cursor: pointer; background: transparent; }
.rd-an::before { content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 4px; border-radius: 0 3px 3px 0; background: var(--c, #ffd54f); }
.rd-an:hover { background: var(--rd-hover); }
.rd-an.flash { box-shadow: 0 0 0 2px var(--rd-acc); }
.rd-an .m { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--rd-muted); margin-bottom: 3px; }
.rd-an .m b { color: var(--rd-text); font-weight: 600; }
.rd-an .q { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
.rd-an .c { margin-top: 5px; font-style: italic; color: var(--rd-muted); white-space: pre-wrap; }
.rd-an img { display: block; max-width: 100%; max-height: 110px; border-radius: 6px; margin-top: 4px; }
.rd-an .k { margin-left: auto; opacity: 0; border: 0; background: transparent; padding: 2px; border-radius: 5px; color: var(--rd-muted); }
.rd-an:hover .k { opacity: 1; }
.rd-an .k:hover { background: var(--rd-line); color: var(--rd-text); }
.rd-afoot { border-top: 1px solid var(--rd-line); padding: 8px; display: flex; gap: 4px; flex-wrap: wrap; }
.rd-afoot .rd-ib { height: 28px; font-size: 12px; padding: 0 8px; border: 1px solid var(--rd-line); }

/* área de leitura */
.rd-main { flex: 1; min-width: 0; position: relative; display: flex; flex-direction: column; }
.rd-scroll { flex: 1; overflow: auto; position: relative; scroll-behavior: auto; outline: none; }
.rd-inner { position: relative; display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 18px 22px 40vh; min-width: min-content; }
.rd-pg { position: relative; flex: none; background: var(--rd-page); box-shadow: var(--rd-shadow); isolation: isolate; border-radius: 1px; }
.rd-pg canvas.cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.rd[data-theme="sepia"] .rd-pg canvas.cv { filter: sepia(.32) saturate(1.05) brightness(.97) contrast(.97); mix-blend-mode: multiply; }
.rd[data-theme="noite"] .rd-pg canvas.cv { filter: invert(.9) hue-rotate(180deg) contrast(.92) brightness(.95); }
.rd-pg .lay { position: absolute; inset: 0; pointer-events: none; }
.rd-pg .l-hl { z-index: 1; }
.rd-pg .l-find { z-index: 1; }
.rd-pg .textLayer { z-index: 2; }
.rd-pg .l-ink { z-index: 3; }
.rd-pg .l-note { z-index: 4; }
.rd-pg .l-draw { z-index: 5; display: none; pointer-events: auto; touch-action: none; }
.rd[data-tool="pen"] .l-draw, .rd[data-tool="area"] .l-draw, .rd[data-tool="note"] .l-draw { display: block; }
.rd[data-tool="pen"] .l-draw { cursor: crosshair; }
.rd[data-tool="area"] .l-draw { cursor: crosshair; }
.rd[data-tool="note"] .l-draw { cursor: copy; }
.rd-pg .textLayer ::selection { background: color-mix(in srgb, var(--rd-acc) 32%, transparent); }
.rd-hlr { position: absolute; border-radius: 2px; background: var(--c); opacity: .5; mix-blend-mode: multiply; }
.rd[data-theme="noite"] .rd-hlr { mix-blend-mode: normal; opacity: .46; }
.rd-hlr.ul { background: none; opacity: 1; mix-blend-mode: normal; box-shadow: inset 0 -2.5px 0 var(--c); border-radius: 0; }
.rd-hlr.cm::after { content: ''; position: absolute; right: -3px; top: -4px; width: 8px; height: 8px; border-radius: 50%; background: var(--rd-acc); box-shadow: 0 0 0 2px var(--rd-page); }
.rd-hlr.sel { outline: 2px solid var(--rd-acc); outline-offset: 1px; }
.rd-area { position: absolute; border: 2px dashed var(--c); border-radius: 3px; background: color-mix(in srgb, var(--c) 14%, transparent); }
.rd-note { position: absolute; width: 24px; height: 24px; margin: -12px 0 0 -12px; border-radius: 50% 50% 50% 4px; background: var(--c); border: 2px solid var(--rd-page); box-shadow: 0 1px 4px rgba(0,0,0,.35); display: grid; place-items: center; pointer-events: auto; cursor: pointer; padding: 0; color: #3a2a00; }
.rd-note svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.rd-ink { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.rd-ink path { fill: none; stroke-linecap: round; stroke-linejoin: round; pointer-events: stroke; cursor: pointer; }
.rd-fm { background: color-mix(in srgb, #ff9a00 40%, transparent); position: absolute; border-radius: 2px; mix-blend-mode: multiply; }
.rd-fm.cur { background: color-mix(in srgb, #ff6a00 62%, transparent); outline: 1.5px solid #d65a00; }
.rd[data-theme="noite"] .rd-fm { mix-blend-mode: normal; background: rgba(255,190,70,.4); }
.rd-flash { animation: rdFlash 1.4s ease-out; }
@keyframes rdFlash { 0% { box-shadow: 0 0 0 4px var(--rd-acc); } 100% { box-shadow: 0 0 0 4px transparent; } }
.rd-loading { position: absolute; inset: 0; display: grid; place-items: center; color: var(--rd-muted); gap: 10px; align-content: center; z-index: 5; background: var(--rd-bg); }
.rd-spin { width: 26px; height: 26px; border-radius: 50%; border: 3px solid var(--rd-line); border-top-color: var(--rd-acc); animation: rdSpin .8s linear infinite; }
@keyframes rdSpin { to { transform: rotate(360deg); } }
.rd-prog { height: 3px; background: transparent; flex: none; }
.rd-prog i { display: block; height: 100%; width: 0; background: var(--rd-acc); transition: width .2s; }
.rd-toast { position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); background: #2B2326; color: #fff; padding: 9px 14px; border-radius: 22px; box-shadow: 0 8px 26px rgba(0,0,0,.3); display: flex; gap: 12px; align-items: center; z-index: 8; animation: lkpIn .18s ease-out; }
.rd-toast button { border: 0; background: transparent; color: #ffd0dc; text-decoration: underline; padding: 0; }

/* modo foco */
.rd.focus .rd-top { position: absolute; left: 0; right: 0; top: 0; transform: translateY(-100%); opacity: 0; transition: transform .18s, opacity .18s; box-shadow: 0 6px 22px rgba(0,0,0,.2); }
.rd.focus .rd-topzone { display: block; }
.rd.focus.showbar .rd-top { transform: none; opacity: 1; }
.rd.focus .rd-side { display: none; }
.rd.focus .rd-inner { padding-top: 28px; }
.rd-topzone { display: none; position: absolute; left: 0; right: 0; top: 0; height: 10px; z-index: 6; }
.rd.focus .rd-scroll { background: var(--rd-bg); }
.rd.focus .rd-pg { box-shadow: var(--rd-shadow), 0 0 0 100vmax color-mix(in srgb, var(--rd-bg) 0%, transparent); }

/* menu da anotação */
.rd-pop { position: fixed; z-index: 99990; width: 292px; background: var(--card, #fff); color: var(--text, #2B2326); border-radius: 12px; box-shadow: 0 12px 34px rgba(60,10,25,.26), 0 0 0 1px rgba(60,10,25,.08); padding: 10px; font: 13px/1.4 'Segoe UI', system-ui, sans-serif; animation: lkpIn .14s ease-out; }
.rd-pop .row { display: flex; align-items: center; gap: 4px; margin-bottom: 8px; flex-wrap: wrap; }
.rd-pop textarea { width: 100%; min-height: 70px; resize: vertical; border: 1px solid var(--ctl-bd, #B9AEB2); border-radius: 8px; padding: 7px 9px; font: inherit; color: inherit; background: transparent; outline: none; }
.rd-pop textarea:focus { border-color: var(--accent, #1A6FB0); box-shadow: 0 0 0 3px var(--accent-soft2, #E4EFF8); }
.rd-pop .q { font-size: 12px; color: var(--muted, #6A5D61); max-height: 54px; overflow: hidden; margin-bottom: 8px; border-left: 3px solid var(--c, #ffd54f); padding-left: 8px; }
.rd-pop .pb { height: 28px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.rd-pop .pb:hover { background: var(--hover, #EAE5E7); }
.rd-pop .pb.del { color: #B3261E; }
.rd-pop .pb.on { background: var(--accent-soft2, #E4EFF8); color: var(--accent-dark, #12507F); }
.rd-pop .dot { width: 20px; height: 20px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px rgba(60,10,25,.25); padding: 0; cursor: pointer; }
.rd-pop .dot.on { box-shadow: 0 0 0 2px var(--accent, #1A6FB0); }
.rd-pop .cat { font-size: 11.5px; color: var(--muted, #6A5D61); margin-left: auto; }

/* ===== Estudo ===== */
.st { --st-line: var(--line, #E4DEE0); --st-muted: var(--muted, #6A5D61); --st-acc: var(--accent, #1A6FB0); --st-soft: var(--accent-soft2, #E4EFF8); --st-dark: var(--accent-dark, #12507F); display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--text, #2B2326); font: 13px/1.45 'Segoe UI', system-ui, sans-serif; }
.st *, .st *::before, .st *::after { box-sizing: border-box; }
.st button { font: inherit; color: inherit; cursor: pointer; }
.st-head { display: flex; align-items: center; gap: 10px; padding: 12px 18px; flex-wrap: wrap; }
.st-head h2 { margin: 0; font-size: 18px; font-weight: 650; margin-right: 8px; }
.st-seg { display: inline-flex; background: var(--chrome, #F3F0F1); border-radius: 10px; padding: 3px; gap: 2px; }
.st-seg button { border: 0; background: transparent; height: 28px; padding: 0 14px; border-radius: 8px; color: var(--st-muted); display: inline-flex; align-items: center; gap: 6px; }
.st-seg button.on { background: var(--card, #fff); color: var(--text, #2B2326); box-shadow: 0 1px 2px rgba(60,10,25,.18); font-weight: 600; }
.st-badge { background: var(--st-acc); color: #fff; border-radius: 9px; padding: 0 6px; font-size: 11px; line-height: 17px; }
.st-body { flex: 1; min-height: 0; overflow: auto; padding: 0 18px 24px; }
.st-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 0 18px 10px; }
.st-bar select, .st-bar input { height: 30px; border: 1px solid var(--ctl-bd, #B9AEB2); border-radius: 8px; background: var(--card, #fff); color: inherit; padding: 0 8px; font: inherit; }
.st-bar select:focus, .st-bar input:focus { outline: none; border-color: var(--st-acc); box-shadow: 0 0 0 3px var(--st-soft); }
.st-btn { height: 30px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--ctl-bd, #B9AEB2); background: var(--card, #fff); display: inline-flex; align-items: center; gap: 6px; }
.st-btn:hover { background: var(--hover, #EAE5E7); }
.st-btn.pri { background: var(--st-acc); border-color: var(--st-acc); color: #fff; }
.st-btn.pri:hover { filter: brightness(1.08); background: var(--st-acc); }
.st-grp { margin: 16px 0 6px; font-size: 12px; color: var(--st-muted); display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
.st-grp b { color: var(--text, #2B2326); font-size: 14px; font-weight: 650; }
.st-card { position: relative; background: var(--card, #fff); border-radius: 12px; box-shadow: var(--sh-card, 0 1px 2px rgba(60,10,25,.1), 0 0 0 1px rgba(60,10,25,.05)); padding: 10px 14px 10px 18px; margin-bottom: 8px; }
.st-card::before { content: ''; position: absolute; left: 0; top: 10px; bottom: 10px; width: 4px; border-radius: 0 3px 3px 0; background: var(--c, #ffd54f); }
.st-card .m { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--st-muted); margin-bottom: 3px; }
.st-card .m .sp { flex: 1; }
.st-card .q { white-space: pre-wrap; }
.st-card .c { margin-top: 5px; color: var(--st-muted); font-style: italic; white-space: pre-wrap; }
.st-card .acts { display: flex; gap: 4px; }
.st-card .acts button { height: 24px; padding: 0 8px; border: 0; background: transparent; border-radius: 6px; font-size: 12px; color: var(--st-muted); }
.st-card .acts button:hover { background: var(--hover, #EAE5E7); color: var(--text, #2B2326); }
.st-card .acts button.on { color: var(--st-dark); background: var(--st-soft); }
.st-card img { max-width: 100%; max-height: 160px; border-radius: 8px; margin-top: 6px; display: block; }
.st-empty { padding: 56px 20px; text-align: center; color: var(--st-muted); }
.st-empty b { display: block; font-size: 15px; color: var(--text, #2B2326); margin-bottom: 4px; }
.st-chip { height: 24px; padding: 0 9px; border-radius: 12px; border: 1px solid var(--st-line); background: transparent; font-size: 11.5px; color: var(--st-muted); }
.st-chip.dot { width: 22px; padding: 0; border-radius: 50%; border: 2px solid var(--card, #fff); box-shadow: 0 0 0 1px rgba(60,10,25,.25); opacity: .55; }
.st-chip.dot.on { opacity: 1; box-shadow: 0 0 0 2px var(--st-acc); }
.st-chip.on { background: var(--st-soft); color: var(--st-dark); }

/* revisão */
.st-rev { max-width: 720px; margin: 14px auto 0; display: flex; flex-direction: column; gap: 16px; align-items: stretch; }
.st-stat { display: flex; gap: 10px; justify-content: center; color: var(--st-muted); font-size: 12.5px; }
.st-stat b { color: var(--text, #2B2326); }
.st-face { background: var(--card, #fff); border-radius: 16px; box-shadow: 0 2px 4px rgba(60,10,25,.08), 0 14px 38px rgba(60,10,25,.1), 0 0 0 1px rgba(60,10,25,.05); padding: 28px 32px; min-height: 230px; display: flex; flex-direction: column; gap: 14px; justify-content: center; position: relative; }
.st-face::before { content: ''; position: absolute; left: 0; top: 24px; bottom: 24px; width: 5px; border-radius: 0 4px 4px 0; background: var(--c, #ffd54f); }
.st-face .lab { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; color: var(--st-muted); }
.st-face .big { font-size: 18px; line-height: 1.5; white-space: pre-wrap; }
.st-face .back { border-top: 1px dashed var(--st-line); padding-top: 14px; }
.st-face .src { font-size: 12px; color: var(--st-muted); }
.st-grade { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.st-grade button { height: 54px; border-radius: 12px; border: 1px solid var(--st-line); background: var(--card, #fff); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; }
.st-grade button small { color: var(--st-muted); font-size: 11px; }
.st-grade button kbd { font: 600 11px/1 'Segoe UI', sans-serif; color: var(--st-muted); }
.st-grade button:hover { background: var(--hover, #EAE5E7); }
.st-grade button.g1:hover { border-color: #c0392b; } .st-grade button.g2:hover { border-color: #d98a1d; } .st-grade button.g3:hover { border-color: #2e8b57; } .st-grade button.g4:hover { border-color: var(--st-acc); }
.st-show { height: 48px; border-radius: 12px; border: 0; background: var(--st-acc); color: #fff; font-weight: 600; font-size: 14px; }
.st-show:hover { filter: brightness(1.08); }
.st-front-edit { width: 100%; min-height: 70px; border: 1px solid var(--ctl-bd, #B9AEB2); border-radius: 8px; padding: 8px 10px; font: inherit; background: transparent; color: inherit; resize: vertical; margin-top: 6px; }
.st-front-edit:focus { outline: none; border-color: var(--st-acc); box-shadow: 0 0 0 3px var(--st-soft); }
.st-done { text-align: center; padding: 50px 20px; }
.st-done .ico { font-size: 44px; }
`;

let injected = false;
export function ensureReaderStyle() {
  if (injected || document.getElementById('lib-reader-style')) { injected = true; return; }
  injected = true;
  const st = document.createElement('style');
  st.id = 'lib-reader-style';
  st.textContent = READER_CSS + TEXT_LAYER_CSS;
  document.head.append(st);
}
// camada de texto do pdf.js (cópia reduzida do pdf_viewer.css)
export const TEXT_LAYER_CSS = `
.rd .textLayer { position: absolute; text-align: initial; inset: 0; overflow: clip; opacity: 1; line-height: 1; letter-spacing: normal; word-spacing: normal; -webkit-text-size-adjust: none; text-size-adjust: none; forced-color-adjust: none; transform-origin: 0 0; caret-color: CanvasText; --min-font-size: 1; --text-scale-factor: calc(var(--total-scale-factor, 1) * var(--min-font-size)); --min-font-size-inv: calc(1 / var(--min-font-size)); }
.rd .textLayer :is(span, br) { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0% 0%; -webkit-user-select: text; user-select: text; }
.rd .textLayer > :not(.markedContent), .rd .textLayer .markedContent span:not(.markedContent) { z-index: 1; --font-height: 0; font-size: calc(var(--text-scale-factor) * var(--font-height)); --scale-x: 1; --rotate: 0deg; transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv)); }
.rd .textLayer .markedContent { display: contents; }
.rd .textLayer br::selection { background: transparent; }
.rd .textLayer .endOfContent { display: block; position: absolute; inset: 100% 0 0; z-index: 0; cursor: default; -webkit-user-select: none; user-select: none; }
.rd .textLayer.selecting .endOfContent { top: 0; }
`;
