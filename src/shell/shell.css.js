// CSS do shell (menu lateral + cabeçalho fino + barra de ferramentas flutuante + gaveta "Arquivo" + paleta de comandos).
// Tudo sob `body.shell`, com o prefixo `html body.shell` para vencer as regras antigas (style.css, design.js, claude.css)
// sem precisar de !important. Só usa variáveis já existentes (--accent*, --chrome, --card, --line, --hover...), com
// valores de reserva, então funciona nas duas paletas (Cereja e Tradicional). Modo escuro: ainda não existe no app;
// quando existir, basta redefinir as variáveis (nada aqui tem cor fixa, exceto sombras).
const B = 'html body.shell';

export function shellCss() {
  return `
${B} {
  --rail-w: 86px;
  --s-chrome: var(--chrome, #f0f0f0); --s-card: var(--card, #fff); --s-text: var(--text, #242424); --s-muted: var(--muted, #616161);
  --s-line: var(--line, #e1e1e1); --s-hover: var(--hover, #ebebeb); --s-press: var(--pressed, #e0e0e0);
  --s-ctl: var(--ctl-bd, #b4b4b4);
  --s-sh-card: 0 1px 2px rgba(40,10,20,.10), 0 0 0 1px rgba(40,10,20,.05);
  --s-sh-pop: 0 12px 34px rgba(40,10,20,.20), 0 0 0 1px rgba(40,10,20,.06);
  --s-rail: color-mix(in srgb, var(--accent-soft2, #e4eef0) 62%, var(--s-chrome));
}

/* ---------- grade da janela ---------- */
${B} #app { display: grid; grid-template-columns: var(--rail-w) minmax(0, 1fr); grid-template-rows: auto auto minmax(0, 1fr) auto; height: 100vh; background: var(--s-chrome); }
${B} #tabs { grid-column: 1; grid-row: 1 / -1; }
${B} #titlebar { grid-column: 2; grid-row: 1; }
${B} #ribbon { grid-column: 2; grid-row: 2; }
${B} #main { grid-column: 2; grid-row: 3; margin-top: 10px; min-height: 0; }
${B} #statusbar { grid-column: 2; grid-row: 4; }

/* ---------- menu lateral (rail) ---------- */
${B} #tabs { height: auto; width: var(--rail-w); display: flex; flex-direction: column; align-items: stretch; gap: 0; padding: 12px 6px 10px; background: var(--s-rail); overflow-y: auto; overflow-x: hidden; scrollbar-width: none; -webkit-app-region: no-drag; }
${B} #tabs::-webkit-scrollbar { display: none; }
${B} .rail-top { display: grid; place-items: center; height: 44px; margin-bottom: 10px; -webkit-app-region: drag; }
${B} .rail-top .app-icon { width: 34px !important; height: 34px !important; margin: 0; filter: drop-shadow(0 1px 2px rgba(40,10,20,.25)); }
${B} .rail-main, ${B} .rail-ctx, ${B} .rail-bottom { display: flex; flex-direction: column; gap: 3px; }
${B} .rail-main { flex: none; }
${B} .rail-ctx { margin-top: 10px; padding-top: 10px; border-top: 1px dashed color-mix(in srgb, var(--accent, #555) 40%, transparent); }
${B} .rail-ctx:not(:has(.rail-item:not([hidden]))) { display: none; }
${B} .rail-bottom { margin-top: auto; padding-top: 12px; }
${B} .rail-item { position: relative; width: 100%; height: 54px; min-height: 54px; padding: 6px 2px 0; margin: 0; border: 0; border-radius: 13px; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 3px; color: color-mix(in srgb, var(--s-text) 78%, transparent); background: transparent; box-shadow: none; transition: background .12s, color .12s; }
${B} .rail-item i[data-icon] { width: 22px; height: 22px; }
${B} .rail-item .rl { font-size: 10.5px; line-height: 1.1; font-weight: 600; letter-spacing: .1px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${B} .rail-item:hover { background: color-mix(in srgb, var(--s-card) 62%, transparent); }
${B} .rail-item.active { background: var(--s-card); color: var(--accent-dark, var(--accent)); box-shadow: var(--s-sh-card); }
${B} .rail-item.active::before { content: ""; position: absolute; left: -8px; top: 14px; bottom: 14px; width: 4px; border-radius: 0 4px 4px 0; background: var(--accent); }
${B} .rail-item.active::after { display: none; }
/* guias de contexto: marcador de destaque (ponto) e texto na cor da ferramenta */
${B} .rail-item.ctx { color: var(--accent-dark, var(--accent)); }
${B} .rail-item.ctx::after { content: ""; display: block; position: absolute; top: 6px; right: 10px; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 2px var(--s-rail); }
${B} .rail-item.ctx.active::after { display: block; }
${B} .rail-item.claude-tab { color: var(--cl-ink, var(--accent-dark)); }
${B} .rail-item.claude-tab.active::before { background: var(--cl-accent, var(--accent)); }
${B} .rail-item.rail-file { color: var(--s-text); }
${B} .rail-item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; background: color-mix(in srgb, var(--s-card) 62%, transparent); }
${B} .rail-item:active { background: color-mix(in srgb, var(--s-card) 85%, transparent); }
${B} .rail-item.rail-start { color: var(--s-text); }
/* telas baixas: o menu lateral encolhe os itens em vez de rolar */
@media (max-height: 820px) {
  ${B} .rail-item { height: 46px; min-height: 46px; padding-top: 4px; gap: 2px; }
  ${B} .rail-top { height: 38px; margin-bottom: 6px; }
  ${B} .rail-top .app-icon { width: 30px !important; height: 30px !important; }
  ${B} .rail-main, ${B} .rail-ctx, ${B} .rail-bottom { gap: 2px; }
  ${B} .rail-ctx { margin-top: 6px; padding-top: 6px; }
  ${B} .rail-bottom { padding-top: 6px; }
  ${B} .rail-item.active::before { top: 10px; bottom: 10px; }
}
@media (max-height: 740px) {
  ${B} .rail-item { height: 42px; min-height: 42px; padding-top: 3px; gap: 1px; }
  ${B} .rail-item i[data-icon] { width: 20px; height: 20px; }
  ${B} .rail-item .rl { font-size: 10px; }
  ${B} #tabs { padding-top: 8px; padding-bottom: 6px; }
}

/* ---------- cabeçalho ---------- */
${B} #titlebar { height: 56px; padding: 0 0 0 14px; gap: 12px; background: transparent; border: 0; }
${B} .tb-doc { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 0 1 auto; -webkit-app-region: no-drag; }
${B} #doctitle { flex: none; max-width: 300px; min-width: 60px; padding: 5px 9px; border-radius: 9px; font-size: 14px; font-weight: 650; color: var(--s-text); background: transparent; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; outline: none; border: 1px solid transparent; text-align: left; user-select: text; cursor: text; }
${B} #doctitle[contenteditable="false"] { cursor: default; }
${B} #doctitle:hover { background: var(--s-hover); }
${B} #doctitle:focus { background: var(--s-card); border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft2, transparent); text-overflow: clip; }
${B} .save-state { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--s-muted); white-space: nowrap; }
${B} .save-state::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #9a8f93; flex: none; }
${B} .save-state[data-state="saved"]::before { background: #3f9a5a; }
${B} .save-state[data-state="dirty"]::before { background: #d68a1f; }
${B} .save-state[data-state="auto"]::before { background: var(--accent); }
${B} .cmd-field { flex: 1 1 260px; min-width: 150px; max-width: 480px; height: 36px; margin: 0 auto; padding: 0 8px 0 12px; display: flex; align-items: center; gap: 9px; border-radius: 11px; background: var(--s-card); border: 1px solid var(--s-line); box-shadow: 0 1px 1px rgba(40,10,20,.04); color: var(--s-muted); text-align: left; -webkit-app-region: no-drag; transition: border-color .12s, box-shadow .12s; }
${B} .cmd-field:hover { border-color: var(--s-ctl); }
${B} .cmd-field:focus-visible { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft2, transparent); outline: none; }
${B} .cmd-field i { width: 16px; height: 16px; flex: none; }
${B} .cmd-field span { flex: 1; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
${B} kbd.k { font-size: 10.5px; font-weight: 600; line-height: 1; font-family: inherit; padding: 4px 6px; border-radius: 6px; background: var(--s-chrome); border: 1px solid var(--s-line); color: var(--s-muted); white-space: nowrap; }
${B} .tb-actions { display: flex; align-items: center; gap: 6px; flex: none; -webkit-app-region: no-drag; }
${B} .hd-ico { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 9px; color: var(--s-text); }
${B} .hd-ico:hover { background: var(--s-hover); }
${B} .hd-ico i { width: 18px; height: 18px; }
${B} .hd-sep { width: 1px; height: 20px; background: var(--s-line); margin: 0 4px; }
${B} .autosave { gap: 6px; margin: 0 4px 0 0; font-size: 11.5px; color: var(--s-muted); }
${B} .autosave > span:first-child { font-size: 11.5px; display: inline; }
${B} .toggle span { display: block; }
${B} .toggle { width: 32px; height: 18px; border-radius: 9px; }
${B} .toggle span { top: 2px; left: 3px; width: 12px; height: 12px; }
${B} .toggle[aria-checked="true"] span { left: 15px; }
/* botões do cabeçalho: Claude (suave), Apresentar (contorno), Exportar (primário) */
${B} .tb-claude, ${B} .tb-present, ${B} .tb-primary, ${B} .tb-cloud { height: 34px; margin: 0; padding: 0 13px 0 10px; border-radius: 10px; gap: 7px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; white-space: nowrap; }
${B} .tb-claude { border: 1px solid transparent !important; background: color-mix(in srgb, var(--cl-accent-soft, #f6e9e3) 90%, transparent) !important; color: var(--cl-ink, #8a4a30); }
${B} .tb-claude:hover { background: var(--cl-mid, var(--cl-accent-soft)) !important; }
${B} .tb-claude.on { box-shadow: inset 0 0 0 1.5px var(--cl-accent, #a95533); }
${B} .tb-present-split { margin: 0; display: inline-flex; }
${B} .tb-present { border: 1px solid var(--s-ctl) !important; background: var(--s-card) !important; color: var(--s-text); border-radius: 10px 0 0 10px; padding-right: 11px; }
${B} .tb-present:hover, ${B} .tb-present-dd:hover { background: var(--s-hover) !important; }
${B} .tb-present-dd { height: 34px; width: 26px; border: 1px solid var(--s-ctl) !important; border-left: 0 !important; background: var(--s-card) !important; color: var(--s-text); border-radius: 0 10px 10px 0; }
${B} .tb-primary { border: 0; background: var(--accent); color: #fff; box-shadow: 0 1px 2px rgba(40,10,20,.2); }
${B} .tb-primary:hover { background: var(--accent-dark, var(--accent)); }
${B} .tb-cloud { border: 1px solid var(--s-line) !important; background: var(--s-card) !important; color: var(--s-text); }
${B} .tb-claude i, ${B} .tb-present i, ${B} .tb-primary i, ${B} .tb-cloud i { width: 17px; height: 17px; }
${B} .tb-right { width: 148px; flex: none; align-self: stretch; }
@media (max-width: 1320px) {
  ${B} .tb-claude, ${B} .tb-present, ${B} .tb-primary { font-size: 0; gap: 0; padding: 0 9px; }
  ${B} .tb-present { padding-right: 8px; }
  ${B} .autosave > span:first-child { display: none; }
  ${B} .save-state { font-size: 0; gap: 0; }
}
@media (max-width: 1080px) {  ${B} .cmd-field kbd { display: none; }
}

/* ---------- barra de ferramentas flutuante ---------- */
${B} #ribbon { height: 52px; margin: 0 16px; padding: 0 8px; display: flex; align-items: center; gap: 4px; border-radius: 15px; background: var(--s-card); box-shadow: var(--s-sh-card); overflow: visible; position: relative; z-index: 20; }
${B} #ribbon .panel { display: none; height: 100%; padding: 0; align-items: center; }
${B} #ribbon .panel.active { display: flex; flex: 1 1 0; min-width: 0; overflow: hidden; }
${B} .group { display: flex; flex-direction: row; align-items: center; padding: 0 7px; flex: none; position: relative; height: 100%; }
${B} .group + .group::before { content: ""; position: absolute; left: 0; top: 15px; bottom: 15px; width: 1px; background: var(--s-line); }
${B} .group .gbody, ${B} .group .gbody.rows { display: flex; flex-direction: row; align-items: center; gap: 2px; padding: 0; flex: none; }
${B} .group .gbody.rows .row, ${B} .group .col:not(.checks) { display: contents; }
${B} .group .col.checks { flex-direction: row; gap: 14px; padding: 0; }
${B} .glabel { display: none; }
${B} .styles-group { flex: none; min-width: 0; max-width: none; }
${B} .sm, ${B} .dd, ${B} .big, ${B} .launcher { border-radius: 9px; }
${B} .sm { height: 32px; min-width: 32px; padding: 0 6px; gap: 5px; }
${B} .sm i { width: 18px; height: 18px; }
${B} .sm.txt { width: 32px; font-size: 15px; }
${B} .sm.lbl { padding: 0 10px 0 8px; font-size: 12.5px; gap: 6px; }
${B} .sm.wide { padding: 0 5px 0 7px; }
${B} .dd { height: 32px; width: 17px; }
${B} .split { border-radius: 9px; }
${B} .launcher { position: static; width: 32px; height: 32px; padding: 0; display: grid; place-items: center; color: var(--s-muted); }
${B} .launcher i { width: 13px !important; height: 13px !important; }
${B} .launcher:hover { background: var(--s-hover); color: var(--s-text); }
${B} .big, ${B} .bigsplit .big { min-width: 0; height: 32px; padding: 0 11px 0 8px; flex-direction: row; align-items: center; justify-content: center; gap: 7px; font-size: 12.5px; line-height: 1.1; text-align: left; }
${B} .big i.i32 { width: 19px; height: 19px; }
${B} .big span, ${B} .lb { display: inline-flex; align-items: center; flex-wrap: nowrap; white-space: nowrap; gap: 3px; }
${B} .sep { height: 18px; margin: 0 4px; }
${B} .combo { height: 30px; border-radius: 9px; border-color: var(--s-ctl); }
${B} .combo .dd { height: 28px; border-radius: 0; }
${B} .color { padding-top: 0; }
${B} .color .bar { height: 3px; margin-top: 1px; border-radius: 2px; }
${B} .color .glyph { line-height: 15px; }
${B} .fields { flex-direction: row; align-items: center; gap: 10px; padding: 0; }
${B} .fields .fhead { margin-right: -4px; font-size: 11.5px; }
${B} .fields label { gap: 6px; font-size: 12.5px; }
${B} .fields .spin input, ${B} .spin input { height: 28px; width: 52px; border-radius: 8px; border-color: var(--s-ctl); }
${B} .checks label { font-size: 12.5px; }
/* seletor de estilo (substitui a galeria grande) */
${B} .stylepick { height: 30px; width: 138px; padding: 0 8px 0 10px; display: inline-flex; align-items: center; justify-content: space-between; gap: 6px; border: 1px solid var(--s-ctl); border-radius: 9px; background: var(--s-card); font-size: 12.5px; }
${B} .stylepick span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${B} .stylepick i { width: 9px; height: 9px; flex: none; color: var(--s-muted); }
${B} .stylepick:hover { background: var(--s-hover); }
/* "Mais": comandos que não cabem na linha */
${B} .more-btn { flex: none; height: 32px; padding: 0 10px 0 8px; display: inline-flex; align-items: center; gap: 5px; border-radius: 9px; font-size: 12.5px; font-weight: 600; color: var(--s-text); }
${B} .more-btn i { width: 18px; height: 18px; }
${B} .more-btn:hover, ${B} .more-btn.on { background: var(--s-hover); }
${B} .more-btn.on { background: var(--accent-soft2); color: var(--accent-dark); }
${B} .more-pop { position: absolute; right: 0; top: calc(100% + 8px); z-index: 40; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; max-width: min(640px, calc(100vw - 120px)); padding: 8px; border-radius: 15px; background: var(--s-card); box-shadow: var(--s-sh-pop); }
${B} .more-pop .group { height: auto; min-height: 40px; padding: 3px 6px; border-radius: 11px; background: var(--s-chrome); flex-wrap: wrap; }
${B} .more-pop .group::before { display: none; }
${B} .more-pop .combo { background: var(--s-card); }

/* estados */
${B} .sm:hover, ${B} .big:hover, ${B} .dd:hover, ${B} .bigsplit:hover button { background: var(--s-hover); }
${B} .sm.on, ${B} .big.on { background: var(--accent-soft2); border-color: transparent; box-shadow: inset 0 0 0 1px var(--accent-mid, transparent); color: var(--accent-dark, inherit); }
${B} .split:hover { box-shadow: inset 0 0 0 1px var(--s-line); }

/* ---------- área de trabalho ---------- */
${B} #navpane { margin-left: 16px; border-radius: 14px 14px 0 0; }
${B} #hruler { margin: 0 16px; }

/* ---------- barra de status discreta ---------- */
${B} #statusbar { height: 32px; padding: 0 18px 0 12px; gap: 2px; font-size: 11.5px; color: var(--s-muted); background: transparent; }
${B} #statusbar > button, ${B} #statusbar > span:not(.grow):not(.zoom) { height: 24px; padding: 0 9px; border-radius: 8px; }
${B} #statusbar > button:hover { background: var(--s-hover); color: var(--s-text); }
${B} #sbMsg { color: var(--accent-dark, var(--accent)); font-weight: 600; }
${B} .view-btn[data-act="presentStart"] { display: none; }
${B} .view-btn { width: 26px; height: 24px; border-radius: 8px; }
${B} .zoom { height: 26px; margin-left: 8px; padding: 0 2px; gap: 0; border-radius: 10px; background: var(--s-card); box-shadow: var(--s-sh-card); }
${B} .zoom button { width: 24px; height: 24px; border-radius: 8px; }
${B} #zoom { display: none; }
${B} #zoomPct { width: 46px; font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--s-text); }

/* ---------- gaveta "Arquivo" ---------- */
${B} #backstage { top: 0; left: 0; right: 0; bottom: 0; z-index: 60; background: rgba(38, 22, 30, .34); display: flex; align-items: stretch; animation: shFade .18s ease-out; }
${B} .bs-drawer { display: flex; width: min(960px, 94vw); height: 100%; background: var(--s-chrome); border-radius: 0 22px 22px 0; box-shadow: 20px 0 60px rgba(30,10,20,.28); overflow: hidden; animation: shSlide .26s cubic-bezier(.2, .8, .2, 1); }
${B} .bs-nav { width: 236px; flex: none; padding: 14px 10px 12px; gap: 1px; background: var(--s-card); color: var(--s-text); border-right: 1px solid var(--s-line); overflow-y: auto; }
${B} .bs-nav button { padding: 9px 12px; border-radius: 10px; font-size: 13.5px; color: var(--s-text); gap: 11px; }
${B} .bs-nav button:hover { background: var(--s-hover); }
${B} .bs-nav button.active { background: var(--accent-soft2); color: var(--accent-dark, var(--accent)); font-weight: 600; }
${B} .bs-nav hr { border-top-color: var(--s-line); margin: 8px 6px; }
${B} .bs-nav .bs-back { display: flex; align-items: center; justify-content: space-between; padding: 6px 6px 14px 12px; font-size: 19px; font-weight: 700; letter-spacing: -.2px; }
${B} .bs-nav .bs-back .bs-x { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 9px; color: var(--s-muted); }
${B} .bs-nav .bs-back:hover { background: transparent; }
${B} .bs-nav .bs-back:hover .bs-x { background: var(--s-hover); color: var(--s-text); }
${B} .bs-nav .bs-back i { width: 15px; height: 15px; }
${B} .bs-content { padding: 26px 30px; background: transparent; min-width: 0; }
${B} .bs-content h1 { font-size: 26px; font-weight: 700; letter-spacing: -.3px; margin-bottom: 18px; }
${B} .bs-content h2 { font-size: 15px; font-weight: 650; margin: 20px 0 10px; color: var(--s-muted); }
@keyframes shFade { from { opacity: 0; } to { opacity: 1; } }
@keyframes shSlide { from { transform: translateX(-36px); opacity: 0; } to { transform: none; opacity: 1; } }

/* ---------- paleta de comandos (Ctrl+K) ---------- */
.cmdk { position: fixed; inset: 0; z-index: 90; display: flex; justify-content: center; align-items: flex-start; padding-top: 12vh; background: rgba(38, 22, 30, .30); animation: shFade .12s ease-out; font: 13px/1.3 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }
.cmdk[hidden] { display: none; }
.cmdk-box { width: min(640px, 92vw); max-height: 64vh; display: flex; flex-direction: column; border-radius: 18px; background: var(--card, #fff); color: var(--text, #222); box-shadow: 0 22px 64px rgba(30,10,20,.34), 0 0 0 1px rgba(30,10,20,.07); overflow: hidden; animation: shPop .16s cubic-bezier(.2,.8,.2,1); }
@keyframes shPop { from { transform: translateY(-8px) scale(.985); opacity: 0; } to { transform: none; opacity: 1; } }
.cmdk-in { display: flex; align-items: center; gap: 12px; padding: 0 16px; height: 56px; border-bottom: 1px solid var(--line, #e4e4e4); }
.cmdk-in i { width: 20px; height: 20px; color: var(--muted, #666); flex: none; }
.cmdk-in input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; font-size: 16px; color: inherit; user-select: text; }
.cmdk-in kbd, .cmdk-foot kbd { font-size: 10.5px; font-weight: 600; line-height: 1; font-family: inherit; padding: 4px 6px; border-radius: 6px; background: var(--chrome, #f0f0f0); border: 1px solid var(--line, #e4e4e4); color: var(--muted, #666); }
.cmdk-list { overflow-y: auto; padding: 6px; }
.cmdk-head { padding: 10px 12px 4px; font-size: 11px; font-weight: 700; letter-spacing: .4px; text-transform: uppercase; color: var(--muted, #666); }
.cmdk-it { display: flex; align-items: center; gap: 12px; width: 100%; height: 40px; padding: 0 12px; border: 0; border-radius: 10px; background: none; text-align: left; color: inherit; font: inherit; cursor: default; }
.cmdk-it i { width: 18px; height: 18px; flex: none; color: var(--muted, #666); }
.cmdk-it .dot { width: 18px; height: 18px; flex: none; display: grid; place-items: center; }
.cmdk-it .dot::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--line-strong, #ccc); }
.cmdk-it .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13.5px; }
.cmdk-it .nm b { font-weight: 700; color: var(--accent-dark, inherit); }
.cmdk-it .sec { font-size: 11px; color: var(--muted, #666); background: var(--chrome, #f0f0f0); padding: 3px 8px; border-radius: 999px; white-space: nowrap; }
.cmdk-it.on { background: var(--accent-soft2, #e6eef0); }
.cmdk-it.on i { color: var(--accent-dark, inherit); }
.cmdk-it.on .sec { background: var(--card, #fff); }
.cmdk-empty { padding: 26px; text-align: center; color: var(--muted, #666); }
.cmdk-foot { display: flex; gap: 16px; align-items: center; padding: 9px 16px; border-top: 1px solid var(--line, #e4e4e4); font-size: 11.5px; color: var(--muted, #666); }
.cmdk-foot span { display: inline-flex; align-items: center; gap: 6px; }

@media print { ${B} #app { display: block; } }
`;
}
