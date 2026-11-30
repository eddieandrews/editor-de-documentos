// Sistema de design comum (paleta Cereja). Extraído do Editor de PDF (pdf.css), que é a referência visual:
//   - superfícies: fundo "chrome" levemente quente (#F3F0F1), cartões brancos com raio 12px e sombra vinho
//     muito suave (0 1px 2px rgba(60,10,25,.10) + anel 1px rgba(60,10,25,.05));
//   - neutros quentes (hover #EAE5E7, pressionado #E0D9DC, linhas #E4DEE0, bordas de campo #B9AEB2);
//   - texto #2B2326 / secundário #6A5D61 (contraste AA sobre o chrome e sobre os cartões);
//   - estados: hover = neutro quente; ativo/selecionado = accent-soft2 + anel accent-mid + texto accent-dark;
//   - foco visível: borda accent + halo accent-soft2 (3px); menus e diálogos com raio 10/12px e sombra funda vinho.
// Cada modo continua com o seu matiz de identidade (variáveis --accent*, vindas de theme.js): só as superfícies,
// as linhas e os estados são comuns. Tudo fica sob html[data-palette="cereja"]; a paleta Tradicional não recebe nada.
// Só estilo: nenhum ID/classe existente muda.

export const WARM = {
  chrome: '#F3F0F1', card: '#FFFFFF', text: '#2B2326', muted: '#6A5D61',
  line: '#E4DEE0', lineStrong: '#D6CDD0', ctl: '#B9AEB2',
  hover: '#EAE5E7', pressed: '#E0D9DC', canvas: '#E8E4E6', page: '#D3C9CD',
};

// variáveis comuns (entram em <html>, valem para todos os modos)
export function designTokens() {
  const W = WARM;
  return `
  --chrome:${W.chrome}; --card:${W.card}; --text:${W.text}; --muted:${W.muted};
  --line:${W.line}; --line-strong:${W.lineStrong}; --ctl-bd:${W.ctl};
  --canvas:${W.canvas}; --hover:${W.hover}; --pressed:${W.pressed}; --page-border:${W.page};
  --r-sm:6px; --r-md:8px; --r-lg:12px;
  --sh-card:0 1px 2px rgba(60,10,25,.10), 0 0 0 1px rgba(60,10,25,.05);
  --sh-pop:0 10px 30px rgba(60,10,25,.18);
  --sh-dlg:0 16px 48px rgba(60,10,25,.26);
  --ring:0 0 0 3px var(--accent-soft2);`;
}

export function designCss(P) {
  return `
/* ===== sistema de design Cereja: superfícies, estados e foco comuns a todos os modos ===== */
${P} body { color: var(--text); background: var(--chrome); }
${P} #titlebar { background: linear-gradient(90deg, var(--accent-soft2) 0, var(--chrome) 46%); }
${P} .app-icon { width: 26px !important; height: 26px !important; margin-right: 10px; filter: drop-shadow(0 1px 2px rgba(60,10,25,.25)); }
${P} .tb-title, ${P} .autosave { color: var(--muted); }
${P} .tb-search { border-radius: 18px; background: #fff; border-color: #ddd4d7; }
${P} .tb-search:focus-within { border-color: var(--accent); box-shadow: var(--ring); }
${P} .qat { border-radius: var(--r-sm); }
${P} .qat:hover { background: var(--hover); }
${P} .toggle { border-color: #7d6e73; }
${P} .toggle span { background: #7d6e73; }
${P} .toggle[aria-checked="true"] span { background: #fff; }

/* guias */
/* guia ativa: pílula tingida com a cor da ferramenta (sem o sublinhado reto) */
${P} .tab { color: #3a3235; border-radius: 999px; transition: background .12s; height: 30px; margin: 3px 1px; padding: 0 14px; }
${P} .tab:hover { background: var(--hover); }
${P} .tab.active { color: var(--accent-dark); background: var(--accent-soft2); box-shadow: inset 0 0 0 1px var(--accent-mid); }
${P} .tab.ctx { color: var(--accent); }
${P} .tab.active::after, ${P} body.slidesmode .tab.active::after { display: none; }

/* faixa de opções = cartão */
${P} #ribbon { margin: 2px 12px 0; border-radius: var(--r-lg); background: var(--card); box-shadow: var(--sh-card); }
${P} .group + .group::before { background: var(--line); }
${P} .glabel { color: var(--muted); font-size: 11.5px; }
${P} .launcher { color: var(--muted); border-radius: var(--r-sm); }
${P} .sm, ${P} .big, ${P} .tbtn { border-radius: var(--r-sm); transition: background .12s, box-shadow .12s; }
${P} .sm:hover, ${P} .big:hover, ${P} .dd:hover, ${P} .bigsplit:hover button { background: var(--hover); }
${P} .sm:active, ${P} .big:active, ${P} .dd:active { background: var(--pressed); }
${P} .sm.on, ${P} .big.on, ${P} body.slidesmode .sm.on, ${P} body.slidesmode .big.on { background: var(--accent-soft2); border-color: transparent; box-shadow: inset 0 0 0 1px var(--accent-mid); color: var(--accent-dark); }
${P} .split, ${P} .bigsplit { border-radius: var(--r-sm); }
${P} .split:hover, ${P} .bigsplit:hover { box-shadow: inset 0 0 0 1px var(--line-strong); }
${P} .sep { background: var(--line); }
${P} .combo, ${P} .namebox { border-color: var(--ctl-bd); border-radius: var(--r-sm); }
${P} .combo:focus-within, ${P} .namebox:focus-within { border-color: var(--accent); box-shadow: var(--ring); }
${P} .spin input, ${P} .fields select, ${P} .ck select, ${P} .ck input[type=number], ${P} .bs-print .settings select, ${P} .bs-print .settings input { border-color: var(--ctl-bd); border-radius: var(--r-sm); }
${P} .gallery-wrap { border-color: var(--line-strong); border-radius: var(--r-md); }
${P} .gallery button:hover { border-color: var(--line-strong); background: var(--accent-soft0, #fafafa); }
${P} .gallery button.on { border-color: var(--accent); }
${P} .gallery-nav { border-left-color: var(--line); }
${P} .fields .fhead { color: var(--muted); }
${P} input[type=range] { accent-color: var(--accent); }
${P} #zoom { accent-color: var(--accent); }
${P} button:focus-visible, ${P} select:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
${P} input:not([type=range]):not([type=checkbox]):not([type=radio]):focus, ${P} textarea:focus, ${P} select:focus { border-color: var(--accent); }
${P} input[type=checkbox], ${P} input[type=radio] { accent-color: var(--accent); }

/* área de trabalho */
${P} #navpane { background: var(--card); border-right: 0; margin-left: 12px; border-radius: var(--r-lg) var(--r-lg) 0 0; box-shadow: var(--sh-card); }
${P} .np-head { font-size: 16px; font-weight: 600; }
${P} .np-search { border-color: var(--ctl-bd); border-radius: var(--r-sm); }
${P} .np-search:focus-within { border-color: var(--accent); box-shadow: var(--ring); }
${P} .np-item { border-radius: var(--r-sm); }
${P} .np-item:hover { background: var(--accent-soft); }
${P} .np-tabs button.active { border-bottom-color: var(--accent); }
${P} #sidebar, ${P} #editorPane, ${P} #pdfPane { box-shadow: var(--sh-card); border-radius: var(--r-lg) var(--r-lg) 0 0; }
${P} #fileBar, ${P} #pdfBar { border-bottom-color: var(--line); color: var(--text); }
${P} .sb-split, ${P} .view-head { border-color: var(--line); }
${P} #pdfView, ${P} #preview { background: var(--canvas); }
${P} .ti:hover, ${P} .sr-hit:hover, ${P} .hv-commit:hover { background: var(--hover); }
${P} .log-card { border-color: var(--line); border-radius: var(--r-md); }
${P} .log-card:hover { border-color: var(--line-strong); box-shadow: 0 1px 4px rgba(60,10,25,.10); }
${P} #logView { background: var(--chrome); }
${P} .gh-list, ${P} .changes, ${P} .diff, ${P} #rawLog { border-color: var(--line); }
${P} .gh-item, ${P} .hv-file { border-bottom-color: var(--line); }
${P} .hv-list { border-right-color: var(--line); }

/* planilhas */
${P} #fbar { background: var(--chrome); }
${P} .fb-btns { border-right-color: var(--line-strong); }
${P} #formulaInput { border-color: var(--ctl-bd); border-radius: var(--r-sm); }
${P} #formulaInput:focus { border-color: var(--accent); box-shadow: var(--ring); }
${P} #gridwrap { border-top-color: var(--line-strong); }
${P} #sheetbar { background: var(--chrome); border-top-color: var(--line-strong); }
${P} #sheetTabs button { color: var(--text); border-right-color: var(--line); }
${P} #sheetTabs button.active { background: #fff; color: var(--accent-dark); }
${P} .chart-box { border-color: var(--line-strong); border-radius: var(--r-sm); box-shadow: var(--sh-card); }
${P} .ac-list { border-color: var(--line-strong); border-radius: var(--r-md); box-shadow: var(--sh-pop); }
${P} .dlg-tabs { border-bottom-color: var(--line); }
${P} .dlg-tabs button.on { border-color: var(--line); border-bottom-color: #fff; color: var(--accent-dark); }
${P} .fmt-list, ${P} .fn-dlg-list, ${P} .filter-pop .vals { border-color: var(--line-strong); border-radius: var(--r-sm); }
${P} .fmt-sample { border-color: var(--line-strong); background: var(--chrome); }
${P} .filter-pop input[type=search] { border-color: var(--ctl-bd); border-radius: var(--r-sm); }

/* apresentações */
${P} #stage { background: var(--canvas); }
${P} #sorter { background: var(--chrome); }
${P} #notesWrap { border-top-color: var(--line-strong); }
${P} #animPaneEl { border-left-color: var(--line-strong); }
${P} .ap-head, ${P} .ap-foot { border-color: var(--line); }
${P} #animDetail { border-top-color: var(--line); }
${P} .ap-foot { color: var(--muted); }
${P} .ap-item { border-radius: var(--r-sm); }
${P} .ap-item:hover { background: var(--hover); }
${P} .ap-item.near { background: var(--accent-soft0, var(--accent-soft)); }
${P} .ap-item.on { border-color: var(--accent-mid); }
${P} .th .box { box-shadow: 0 0 0 1px var(--line-strong); border-radius: var(--r-sm); }
${P} .th.sel .box { box-shadow: 0 0 0 1px var(--accent); }
${P} .table-pick button { border-color: var(--line-strong) !important; }
${P} .theme-gallery button { border-color: var(--line-strong) !important; border-radius: var(--r-sm); }
${P} .fx-gallery .sep { background: var(--line); }
${P} .fx-gallery button.on, ${P} .layout-grid button.on { box-shadow: inset 0 0 0 1px var(--accent-mid); }
${P} .shape-grid button:hover, ${P} .symbol-grid button:hover, ${P} .layout-grid button:hover, ${P} .fx-gallery button:hover { background: var(--hover); }

/* barra de status */
${P} #statusbar { color: var(--muted); background: var(--chrome); }
${P} #statusbar > button, ${P} #statusbar > span:not(.grow):not(.zoom), ${P} .zoom button { border-radius: var(--r-sm); }
${P} .view-btn.on { background: var(--accent-soft2); box-shadow: inset 0 0 0 1px var(--accent-mid); color: var(--accent-dark); }

/* menus suspensos */
${P} .menu { background: #fff; border: 1px solid #d9d1d4; border-radius: 10px; box-shadow: var(--sh-pop); padding: 5px; }
${P} .mi { border-radius: var(--r-sm); }
${P} .mi:hover, ${P} .mi.hot { background: var(--accent-soft); }
${P} .mi .sub { color: var(--muted); }
${P} .msep { background: var(--line); }
${P} .mhead { background: var(--chrome); color: var(--text); border-radius: 10px 10px 0 0; }
${P} .palette .plabel, ${P} .tgrid .tg-head { color: var(--muted); }
${P} .swatch { border-color: rgba(60,10,25,.22); border-radius: 3px; }
${P} .swatch:hover { outline-color: var(--accent); }
${P} .tgrid .cells span { border-color: var(--ctl-bd); border-radius: 2px; }
${P} .tgrid .cells span.on { border-color: var(--accent); background: var(--accent-soft2); }
${P} .symgrid button { border-color: var(--line); border-radius: var(--r-sm); }
${P} .symgrid button:hover { background: var(--accent-soft); border-color: var(--accent-mid); }

/* diálogos */
${P} .overlay { background: rgba(43,35,38,.22); }
${P} .dialog { border: 1px solid #d9d1d4; border-radius: var(--r-lg); box-shadow: var(--sh-dlg); }
${P} .dlg-title { font-weight: 600; font-size: 14px; padding: 12px 12px 6px 18px; }
${P} .dlg-title button { border-radius: 50%; }
${P} .dlg-title button:hover { background: #c42b1c; color: #fff; }
${P} .dlg-body { padding: 6px 18px 12px; }
${P} .dlg-body fieldset { border-color: var(--line); border-radius: var(--r-md); }
${P} .dlg-body legend { color: var(--accent); font-weight: 600; font-size: 12px; }
${P} .dlg-body input[type=text], ${P} .dlg-body input[type=number], ${P} .dlg-body input[type=password], ${P} .dlg-body input[type=search], ${P} .dlg-body select, ${P} .dlg-body textarea { height: 28px; border: 1px solid var(--ctl-bd); border-radius: var(--r-sm); padding: 0 8px; }
${P} .dlg-body textarea { height: auto; padding: 6px 8px; }
${P} .dlg-body input:focus, ${P} .dlg-body select:focus, ${P} .dlg-body textarea:focus { outline: none; border-color: var(--accent); box-shadow: var(--ring); }
${P} .dlg-body .preview { border-color: var(--line); border-radius: var(--r-sm); }
${P} .dlg-body .tabsrow { border-bottom-color: var(--line); }
${P} .dlg-body .tabsrow button { border-radius: var(--r-sm) var(--r-sm) 0 0; }
${P} .dlg-body .tabsrow button.active { border-color: var(--line); border-bottom-color: #fff; color: var(--accent-dark); font-weight: 600; }
${P} .dlg-body .keys kbd { background: var(--chrome); border-color: var(--line-strong); border-radius: var(--r-sm); }
${P} .dlg-foot { padding: 10px 18px 16px; }
${P} .btn { border-color: #d6cdd0; border-radius: var(--r-md); background: #fff; transition: background .12s, box-shadow .12s; }
${P} .btn:hover { background: #f7f3f4; }
${P} .btn:active { background: var(--pressed); }
${P} .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; box-shadow: 0 1px 2px rgba(60,10,25,.18); }
${P} .btn.primary:hover { background: var(--accent-dark); border-color: var(--accent-dark); }
${P} .btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
${P} .btn:disabled { opacity: .45; }

/* Arquivo (Backstage) */
${P} #backstage { background: var(--chrome); }
${P} .bs-nav button.active { background: rgba(0,0,0,.2); }
${P} .bs-content { background: var(--chrome); color: var(--text); }
${P} .bs-content h1 { color: var(--text); }
${P} .bs-tile .thumb { border-color: var(--line-strong); border-radius: var(--r-md); box-shadow: var(--sh-card); }
${P} .bs-tile:hover .thumb { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent), 0 6px 18px rgba(var(--accent-rgb),.14); }
${P} .bs-big { background: #fff; border: 0; border-radius: var(--r-lg); box-shadow: var(--sh-card); }
${P} .bs-big:hover { background: var(--accent-soft); box-shadow: 0 0 0 1px var(--accent-mid), var(--sh-card); }
${P} .printbtn { background: #fff; border: 0; border-radius: var(--r-lg); box-shadow: var(--sh-card); }
${P} .printbtn:hover { background: var(--accent-soft); }
${P} .bs-print .preview { background: var(--canvas); border-radius: var(--r-md); }
${P} .bs-props div:nth-child(odd) { color: var(--muted); }
${P} .bs-card { border-radius: var(--r-lg); }

/* painel do Claude nos modos de documento */
${P} #claudePane { border-left: 0; border-radius: var(--r-lg) 0 0 0; box-shadow: var(--sh-card); }
${P} .cl-head { border-bottom-color: var(--line); }

/* tela inicial */
${P} .st-main { background: var(--chrome); color: var(--text); }
${P} .st-main .sub, ${P} .rec small, ${P} .rec .empty { color: var(--muted); }
${P} .mode { background: #fff; border: 0; border-radius: var(--r-lg); box-shadow: var(--sh-card); transition: box-shadow .15s; }
${P} .mode p { color: #4a3f43; }
${P} .rec button { border-radius: var(--r-md); }
${P} .rec button:hover { background: var(--hover); }
${P} .rec .pdfs-h { color: var(--muted); }

/* avisos */
${P} .toast { background: #2d2428; color: #fff; border-radius: 22px; box-shadow: 0 6px 20px rgba(60,10,25,.3); }
`;
}
