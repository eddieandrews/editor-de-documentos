// Caixas de diálogo (Fonte, Parágrafo, Configurar Página, Link, Localizar e Substituir...).
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { app, CM, setPage, PAGE_SIZES } from './app.js';
import { dialog, esc, alertBox } from './menu.js';
import { currentFontSize, currentFontLabel, SIZES } from './ribbon.js';
import { setZoom, fitPage, fitWidth, fontNames, docStats, scrollToPage } from './panels.js';

const ed = () => app.editor;
const chain = () => ed().chain().focus();
const n = (v) => String(Math.round(v * 100) / 100).replace('.', ',');
const parse = (v) => parseFloat(String(v).replace(',', '.'));

// ---------- Fonte ----------
export function fontDialog() {
  const e = ed();
  const ts = e.getAttributes('textStyle');
  const style = (e.isActive('bold') ? 'b' : '') + (e.isActive('italic') ? 'i' : '');
  const fontList = fontNames().map((f) => `<option value="${esc(f)}">`).join('');
  dialog({
    title: 'Fonte',
    width: 520,
    body: `
      <div class="grid2" style="grid-template-columns: 1.6fr 1fr .7fr; gap: 4px 12px">
        <span>Fonte:</span><span>Estilo da fonte:</span><span>Tamanho:</span>
        <input type="text" id="f-font" list="f-fonts" value="${esc(currentFontLabel())}"><select id="f-style">
          <option value="">Normal</option><option value="i">Itálico</option><option value="b">Negrito</option><option value="bi">Negrito Itálico</option></select>
        <input type="text" id="f-size" list="f-sizes" value="${n(currentFontSize())}">
      </div>
      <datalist id="f-fonts">${fontList}</datalist><datalist id="f-sizes">${SIZES.map((s) => `<option value="${n(s)}">`).join('')}</datalist>
      <div class="grid2">
        <span>Cor da fonte:</span><span><input type="color" id="f-color" value="${/^#[0-9a-f]{6}$/i.test(ts.color || '') ? ts.color : '#000000'}"> <label style="display:inline-flex"><input type="checkbox" id="f-auto" ${ts.color ? '' : 'checked'}> Automático</label></span>
        <span>Estilo de sublinhado:</span><select id="f-under"><option value="">(nenhum)</option><option value="1" ${e.isActive('underline') ? 'selected' : ''}>Simples</option></select>
      </div>
      <fieldset><legend>Efeitos</legend>
        <label><input type="checkbox" id="f-strike" ${e.isActive('strike') ? 'checked' : ''}> Tachado</label>
        <label><input type="checkbox" id="f-sup" ${e.isActive('superscript') ? 'checked' : ''}> Sobrescrito</label>
        <label><input type="checkbox" id="f-sub" ${e.isActive('subscript') ? 'checked' : ''}> Subscrito</label>
      </fieldset>
      <div>Visualização</div>
      <div class="preview"><span id="f-prev">${esc(selText() || 'Aptos')}</span></div>`,
    onOpen: (d) => {
      d.$('#f-style').value = style;
      const upd = () => {
        const p = d.$('#f-prev');
        const font = d.$('#f-font').value.replace(/\s*\((Corpo|Títulos)\)$/, '');
        const st = d.$('#f-style').value;
        p.style.cssText = `font-family:"${font}";font-size:${Math.min(40, parse(d.$('#f-size').value) || 11)}pt;font-weight:${st.includes('b') ? 700 : 400};font-style:${st.includes('i') ? 'italic' : 'normal'};color:${d.$('#f-auto').checked ? '#000' : d.$('#f-color').value};text-decoration:${[d.$('#f-under').value ? 'underline' : '', d.$('#f-strike').checked ? 'line-through' : ''].join(' ') || 'none'}`;
      };
      d.$$('input, select').forEach((i) => i.addEventListener('input', upd));
      d.$('#f-color').addEventListener('input', () => (d.$('#f-auto').checked = false));
      upd();
    },
    buttons: [
      { label: 'OK', primary: true, run: (d) => {
        const font = d.$('#f-font').value.replace(/\s*\((Corpo|Títulos)\)$/, '').trim();
        const st = d.$('#f-style').value;
        const size = parse(d.$('#f-size').value);
        let c = chain();
        if (font && font !== currentFontLabel()) c = c.setFontFamily(font);
        if (size >= 1) c = c.setFontSize(`${size}pt`);
        c = st.includes('b') ? c.setBold() : c.unsetBold();
        c = st.includes('i') ? c.setItalic() : c.unsetItalic();
        c = d.$('#f-under').value ? c.setUnderline() : c.unsetUnderline();
        c = d.$('#f-strike').checked ? c.setStrike() : c.unsetStrike();
        c = d.$('#f-sup').checked ? c.setSuperscript() : c.unsetSuperscript();
        c = d.$('#f-sub').checked ? c.setSubscript() : c.unsetSubscript();
        c = d.$('#f-auto').checked ? c.unsetColor() : c.setColor(d.$('#f-color').value.toUpperCase());
        c.run();
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
const selText = () => {
  const { from, to } = ed().state.selection;
  return ed().state.doc.textBetween(from, to, ' ').slice(0, 40);
};

// ---------- Parágrafo ----------
export function paragraphDialog() {
  const e = ed();
  const type = e.isActive('heading') ? 'heading' : 'paragraph';
  const a = e.getAttributes(type);
  const dom = (() => { try { const d = e.view.domAtPos(e.state.selection.from).node; return (d.nodeType === 1 ? d : d.parentElement).closest('p,h1,h2,h3,h4,h5,h6'); } catch { return null; } })();
  const cs = dom ? getComputedStyle(dom) : null;
  const lh = a.lineHeight ? +a.lineHeight : 1.08;
  const preset = lh === 1 ? '1' : lh === 1.5 ? '1.5' : lh === 2 ? '2' : 'm';
  dialog({
    title: 'Parágrafo',
    width: 470,
    body: `
      <fieldset><legend>Geral</legend>
        <span>Alinhamento:</span><select id="p-align"><option value="left">Esquerda</option><option value="center">Centralizado</option><option value="right">Direita</option><option value="justify">Justificado</option></select>
      </fieldset>
      <fieldset><legend>Recuo</legend>
        <label>Esquerda: <input type="number" id="p-l" step="0.1" min="0" style="width:80px"> cm</label>
        <label>Direita: <input type="number" id="p-r" step="0.1" min="0" style="width:80px"> cm</label>
      </fieldset>
      <fieldset><legend>Espaçamento</legend>
        <label>Antes: <input type="number" id="p-b" step="6" min="0" style="width:80px"> pt</label>
        <label>Espaçamento entre linhas: <select id="p-lr"><option value="1">Simples</option><option value="1.5">1,5 linha</option><option value="2">Duplo</option><option value="m">Múltiplos</option></select></label>
        <label>Depois: <input type="number" id="p-a" step="6" min="0" style="width:80px"> pt</label>
        <label>Em: <input type="number" id="p-m" step="0.01" min="0.5" max="10" style="width:80px"></label>
      </fieldset>`,
    onOpen: (d) => {
      d.$('#p-align').value = a.textAlign || 'left';
      d.$('#p-l').value = cs ? Math.round((parseFloat(cs.marginLeft) / CM) * 100) / 100 : 0;
      d.$('#p-r').value = cs ? Math.round((parseFloat(cs.marginRight) / CM) * 100) / 100 : 0;
      d.$('#p-b').value = cs ? Math.round(parseFloat(cs.marginTop) * 0.75) : 0;
      d.$('#p-a').value = cs ? Math.round(parseFloat(cs.marginBottom) * 0.75) : 8;
      d.$('#p-lr').value = preset;
      d.$('#p-m').value = lh;
      d.$('#p-lr').addEventListener('change', () => { if (d.$('#p-lr').value !== 'm') d.$('#p-m').value = d.$('#p-lr').value; });
      d.$('#p-m').addEventListener('input', () => (d.$('#p-lr').value = 'm'));
    },
    buttons: [
      { label: 'OK', primary: true, run: (d) => {
        const lr = d.$('#p-lr').value === 'm' ? parse(d.$('#p-m').value) : +d.$('#p-lr').value;
        chain().setTextAlign(d.$('#p-align').value).setParagraphAttrs({
          indentLeft: parse(d.$('#p-l').value) || null,
          indentRight: parse(d.$('#p-r').value) || null,
          spaceBefore: parse(d.$('#p-b').value) || 0,
          spaceAfter: isNaN(parse(d.$('#p-a').value)) ? null : parse(d.$('#p-a').value),
          lineHeight: Math.abs(lr - 1.08) < 0.001 ? null : String(lr),
        }).run();
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

// ---------- Configurar Página ----------
export function pageDialog(tab = 'margins') {
  const p = app.page;
  const sizeOpts = Object.keys(PAGE_SIZES).map((k) => `<option>${k}</option>`).join('') + '<option>Personalizado</option>';
  dialog({
    title: 'Configurar Página',
    width: 460,
    body: `
      <div class="tabsrow"><button data-t="margins">Margens</button><button data-t="paper">Papel</button><button data-t="layout">Layout</button></div>
      <div data-pane="margins">
        <fieldset><legend>Margens</legend>
          <label>Superior: <input type="number" id="pg-t" step="0.1" min="0" style="width:80px"> cm</label>
          <label>Inferior: <input type="number" id="pg-b" step="0.1" min="0" style="width:80px"> cm</label>
          <label>Esquerda: <input type="number" id="pg-l" step="0.1" min="0" style="width:80px"> cm</label>
          <label>Direita: <input type="number" id="pg-r" step="0.1" min="0" style="width:80px"> cm</label>
        </fieldset>
        <fieldset style="margin-top:10px"><legend>Orientação</legend>
          <label><input type="radio" name="pg-o" value="portrait"> Retrato</label>
          <label><input type="radio" name="pg-o" value="landscape"> Paisagem</label>
        </fieldset>
      </div>
      <div data-pane="paper">
        <fieldset><legend>Tamanho do papel</legend>
          <span>Tamanho:</span><select id="pg-size">${sizeOpts}</select>
          <label>Largura: <input type="number" id="pg-w" step="0.1" min="1" style="width:80px"> cm</label>
          <label>Altura: <input type="number" id="pg-h" step="0.1" min="1" style="width:80px"> cm</label>
        </fieldset>
      </div>
      <div data-pane="layout">
        <fieldset><legend>Da borda</legend>
          <label>Cabeçalho: <input type="number" id="pg-hd" step="0.05" min="0" style="width:80px"> cm</label>
          <label>Rodapé: <input type="number" id="pg-fd" step="0.05" min="0" style="width:80px"> cm</label>
          <label style="grid-column: span 2"><input type="checkbox" id="pg-pn"> Número de página no rodapé</label>
        </fieldset>
      </div>`,
    onOpen: (d) => {
      const show = (t) => {
        d.$$('.tabsrow button').forEach((b) => b.classList.toggle('active', b.dataset.t === t));
        d.$$('[data-pane]').forEach((x) => (x.hidden = x.dataset.pane !== t));
      };
      d.$$('.tabsrow button').forEach((b) => b.addEventListener('click', () => show(b.dataset.t)));
      show(tab);
      d.$('#pg-t').value = p.margins.top; d.$('#pg-b').value = p.margins.bottom;
      d.$('#pg-l').value = p.margins.left; d.$('#pg-r').value = p.margins.right;
      d.$(`[name=pg-o][value=${p.orientation}]`).checked = true;
      d.$('#pg-size').value = PAGE_SIZES[p.size] ? p.size : 'Personalizado';
      d.$('#pg-w').value = p.width; d.$('#pg-h').value = p.height;
      d.$('#pg-hd').value = p.headerDist; d.$('#pg-fd').value = p.footerDist;
      d.$('#pg-pn').checked = !!p.pageNumbers;
      d.$('#pg-size').addEventListener('change', () => {
        const s = PAGE_SIZES[d.$('#pg-size').value];
        if (s) { d.$('#pg-w').value = s[0]; d.$('#pg-h').value = s[1]; }
      });
      const custom = () => (d.$('#pg-size').value = 'Personalizado');
      d.$('#pg-w').addEventListener('input', custom);
      d.$('#pg-h').addEventListener('input', custom);
    },
    buttons: [
      { label: 'OK', primary: true, run: (d) => {
        const v = (id) => Math.max(0, parse(d.$(id).value) || 0);
        let w = Math.max(2, v('#pg-w'));
        let h = Math.max(2, v('#pg-h'));
        if (w > h) [w, h] = [h, w];
        const m = { top: v('#pg-t'), bottom: v('#pg-b'), left: v('#pg-l'), right: v('#pg-r') };
        const land = d.$('[name=pg-o]:checked').value === 'landscape';
        const pw = land ? h : w;
        const ph = land ? w : h;
        if (m.left + m.right > pw - 1 || m.top + m.bottom > ph - 1) {
          alertBox('Configurar Página', 'As margens são grandes demais para o tamanho de papel escolhido.');
          return false;
        }
        setPage({ margins: m, orientation: land ? 'landscape' : 'portrait', size: d.$('#pg-size').value, width: w, height: h, headerDist: v('#pg-hd'), footerDist: v('#pg-fd'), pageNumbers: d.$('#pg-pn').checked });
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

// ---------- Link ----------
export function linkDialog() {
  const e = ed();
  e.commands.extendMarkRange('link');
  const href = e.getAttributes('link').href || '';
  const { from, to } = e.state.selection;
  const text = e.state.doc.textBetween(from, to, ' ');
  dialog({
    title: href ? 'Editar Hiperlink' : 'Inserir Hiperlink',
    width: 480,
    body: `<div class="grid2"><span>Texto para exibição:</span><input type="text" id="l-text" value="${esc(text)}"><span>Endereço:</span><input type="text" id="l-href" value="${esc(href)}" placeholder="https://"></div>`,
    onOpen: (d) => setTimeout(() => (text ? d.$('#l-href') : d.$('#l-text')).focus(), 0),
    buttons: [
      { label: 'OK', primary: true, run: (d) => {
        let url = d.$('#l-href').value.trim();
        const label = d.$('#l-text').value || url;
        if (!url) return;
        if (!/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith('#')) url = /@/.test(url) && !/\//.test(url) ? `mailto:${url}` : `https://${url}`;
        if (label !== text || from === to) {
          chain().insertContentAt({ from, to }, { type: 'text', text: label, marks: [{ type: 'link', attrs: { href: url } }] }).run();
        } else chain().setTextSelection({ from, to }).setLink({ href: url }).run();
      } },
      href && { label: 'Remover Link', run: () => chain().unsetLink().run() },
      { label: 'Cancelar', cancel: true },
    ].filter(Boolean),
  });
}

// ---------- Data e Hora ----------
export function dateTimeDialog() {
  const d = new Date();
  const L = 'pt-BR';
  const f = (o) => d.toLocaleString(L, o);
  const formats = [
    f({ day: '2-digit', month: '2-digit', year: 'numeric' }),
    f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    f({ day: 'numeric', month: 'long', year: 'numeric' }),
    f({ day: '2-digit', month: '2-digit', year: '2-digit' }),
    d.toISOString().slice(0, 10),
    `${f({ day: '2-digit' })}-${f({ month: 'short' }).replace('.', '')}-${f({ year: '2-digit' })}`,
    f({ day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.'),
    f({ month: 'long', year: 'numeric' }),
    `${f({ day: '2-digit', month: '2-digit', year: 'numeric' })} ${f({ hour: '2-digit', minute: '2-digit' })}`,
    f({ hour: '2-digit', minute: '2-digit' }),
    f({ hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  ];
  dialog({
    title: 'Data e Hora',
    width: 380,
    body: `<div>Formatos disponíveis:</div><select id="dt" size="11" style="height:auto;padding:4px">${formats.map((x, i) => `<option ${i ? '' : 'selected'}>${esc(x)}</option>`).join('')}</select><div>Idioma: Português (Brasil)</div>`,
    onOpen: (dd) => dd.$('#dt').addEventListener('dblclick', () => dd.el.querySelector('.btn.primary').click()),
    buttons: [
      { label: 'OK', primary: true, run: (dd) => chain().insertContent(dd.$('#dt').value).run() },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

// ---------- Contar Palavras ----------
export function wordCountDialog() {
  const s = docStats();
  dialog({
    title: 'Contar Palavras',
    body: `<div>Estatísticas:</div><table class="stats">
      <tr><td>Páginas</td><td>${s.pages}</td></tr>
      <tr><td>Palavras</td><td>${s.words.toLocaleString('pt-BR')}</td></tr>
      <tr><td>Caracteres (sem espaços)</td><td>${s.charsNoSpace.toLocaleString('pt-BR')}</td></tr>
      <tr><td>Caracteres (com espaços)</td><td>${s.chars.toLocaleString('pt-BR')}</td></tr>
      <tr><td>Parágrafos</td><td>${s.paragraphs.toLocaleString('pt-BR')}</td></tr>
      <tr><td>Linhas</td><td>${s.lines.toLocaleString('pt-BR')}</td></tr></table>`,
    buttons: [{ label: 'Fechar', primary: true, cancel: true }],
  });
}

// ---------- Zoom ----------
export function zoomDialog() {
  dialog({
    title: 'Zoom',
    width: 360,
    body: `<fieldset><legend>Zoom para</legend>
      <label><input type="radio" name="z" value="2"> 200%</label><label><input type="radio" name="z" value="width"> Largura da página</label>
      <label><input type="radio" name="z" value="1"> 100%</label><label><input type="radio" name="z" value="page"> Página inteira</label>
      <label><input type="radio" name="z" value=".75"> 75%</label><label>Porcentagem: <input type="number" id="z-p" min="10" max="500" style="width:70px"> %</label></fieldset>`,
    onOpen: (d) => {
      d.$('#z-p').value = Math.round(app.zoom * 100);
      const r = d.$(`[name=z][value="${app.zoom}"]`);
      if (r) r.checked = true;
      d.$$('[name=z]').forEach((x) => x.addEventListener('change', () => { if (!isNaN(+x.value)) d.$('#z-p').value = Math.round(+x.value * 100); }));
    },
    buttons: [
      { label: 'OK', primary: true, run: (d) => {
        const r = d.$('[name=z]:checked');
        if (r && r.value === 'width') return fitWidth();
        if (r && r.value === 'page') return fitPage();
        setZoom(Math.min(5, Math.max(0.1, (parse(d.$('#z-p').value) || 100) / 100)));
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

// ---------- Localizar e Substituir ----------
function findFrom(q, cs, fromPos, backwards = false) {
  const st = ed().storage.search;
  ed().commands.setSearch(q, cs);
  const res = st.results;
  if (!res.length) return null;
  if (backwards) return [...res].reverse().find((r) => r.to <= fromPos) || res[res.length - 1];
  return res.find((r) => r.from >= fromPos) || res[0];
}
export function selectMatch(m) {
  if (!m) return;
  const { view, state } = ed();
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, m.from, m.to)).scrollIntoView());
}
export function replaceDialog(tab = 'replace') {
  dialog({
    title: 'Localizar e substituir',
    width: 520,
    body: `
      <div class="tabsrow"><button data-t="find">Localizar</button><button data-t="replace">Substituir</button><button data-t="goto">Ir para</button></div>
      <div class="grid2" data-pane="find replace"><span>Localizar:</span><input type="text" id="r-find">
        <span class="rep">Substituir por:</span><input class="rep" type="text" id="r-repl">
        <span></span><label><input type="checkbox" id="r-case"> Diferenciar maiúsculas e minúsculas</label>
        <span></span><span id="r-info" style="color:#616161"></span></div>
      <div class="grid2" data-pane="goto"><span>Página:</span><input type="number" id="r-page" min="1" value="1"></div>`,
    onOpen: (d) => {
      const { from, to } = ed().state.selection;
      const sel = ed().state.doc.textBetween(from, to, ' ');
      d.$('#r-find').value = sel.length < 80 ? sel : ed().storage.search.query || '';
      const show = (t) => {
        d.$$('.tabsrow button').forEach((b) => b.classList.toggle('active', b.dataset.t === t));
        d.$$('[data-pane]').forEach((x) => (x.hidden = !x.dataset.pane.split(' ').includes(t)));
        d.$$('.rep').forEach((x) => (x.hidden = t !== 'replace'));
        d.$$('.dlg-foot .btn').forEach((b) => {
          const k = b.dataset.k;
          b.hidden = !(k === 'close' || (t === 'goto' ? k === 'goto' : k === 'next' || (t === 'replace' && (k === 'one' || k === 'all'))));
        });
        d.mode = t;
      };
      d.$$('.tabsrow button').forEach((b) => b.addEventListener('click', () => show(b.dataset.t)));
      const keys = ['one', 'all', 'next', 'goto', 'close'];
      d.$$('.dlg-foot .btn').forEach((b, i) => (b.dataset.k = keys[i]));
      show(tab);
    },
    buttons: [
      { label: 'Substituir', keepOpen: true, run: (d) => {
        const q = d.$('#r-find').value;
        const cs = d.$('#r-case').checked;
        const { from, to } = ed().state.selection;
        const cur = ed().state.doc.textBetween(from, to, ' ');
        if (q && (cs ? cur === q : cur.toLowerCase() === q.toLowerCase())) {
          ed().chain().insertContentAt({ from, to }, d.$('#r-repl').value).run();
        }
        const m = findFrom(q, cs, ed().state.selection.to);
        selectMatch(m);
        d.$('#r-info').textContent = m ? '' : 'O Editor concluiu a pesquisa do documento.';
        return false;
      } },
      { label: 'Substituir Tudo', keepOpen: true, run: (d) => {
        const q = d.$('#r-find').value;
        if (!q) return false;
        ed().commands.setSearch(q, d.$('#r-case').checked);
        const res = [...ed().storage.search.results].reverse();
        const repl = d.$('#r-repl').value;
        const tr = ed().state.tr;
        for (const r of res) {
          if (repl) tr.insertText(repl, r.from, r.to);
          else tr.delete(r.from, r.to);
        }
        ed().view.dispatch(tr);
        ed().commands.setSearch('');
        d.$('#r-info').textContent = `Tudo pronto. Fizemos ${res.length} substituições.`;
        return false;
      } },
      { label: 'Localizar Próxima', keepOpen: true, run: (d) => {
        const m = findFrom(d.$('#r-find').value, d.$('#r-case').checked, ed().state.selection.to);
        selectMatch(m);
        d.$('#r-info').textContent = m ? `${ed().storage.search.results.length} resultado(s)` : 'O item pesquisado não foi encontrado.';
        return false;
      } },
      { label: 'Ir para', primary: true, keepOpen: true, run: (d) => {
        if (d.mode !== 'goto') return d.el.querySelector('[data-k="next"]').click() && false;
        scrollToPage(parseInt(d.$('#r-page').value, 10) || 1);
        return false;
      } },
      { label: 'Fechar', cancel: true, run: () => ed().commands.setSearch('') },
    ],
  });
}

// ---------- Inserir Tabela ----------
export function insertTableDialog() {
  dialog({
    title: 'Inserir Tabela',
    width: 320,
    body: `<fieldset><legend>Tamanho da tabela</legend><span>Número de colunas:</span><input type="number" id="t-c" min="1" max="63" value="5"><span>Número de linhas:</span><input type="number" id="t-r" min="1" max="500" value="2"></fieldset>
      <label><input type="checkbox" id="t-h"> Primeira linha como cabeçalho</label>`,
    buttons: [
      { label: 'OK', primary: true, run: (d) => {
        const cols = Math.min(63, Math.max(1, parseInt(d.$('#t-c').value, 10) || 1));
        const rows = Math.min(500, Math.max(1, parseInt(d.$('#t-r').value, 10) || 1));
        chain().insertTable({ rows, cols, withHeaderRow: d.$('#t-h').checked }).run();
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

export function numberingStartDialog() {
  const start = ed().getAttributes('orderedList').start || 1;
  dialog({
    title: 'Definir Valor de Numeração',
    width: 320,
    body: `<div class="grid2"><span>Definir valor como:</span><input type="number" id="ns" min="0" value="${start}"></div>`,
    buttons: [
      { label: 'OK', primary: true, run: (d) => chain().updateAttributes('orderedList', { start: Math.max(0, parseInt(d.$('#ns').value, 10) || 1) }).run() },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

export function altTextDialog() {
  const sel = ed().state.selection;
  if (!(sel instanceof NodeSelection)) return;
  dialog({
    title: 'Texto Alternativo',
    width: 420,
    body: `<div>Como você descreveria este objeto e seu contexto para alguém que é cego ou tem baixa visão?</div><textarea id="alt" rows="4">${esc(sel.node.attrs.alt || '')}</textarea>`,
    buttons: [
      { label: 'OK', primary: true, run: (d) => ed().view.dispatch(ed().state.tr.setNodeMarkup(sel.from, undefined, { ...sel.node.attrs, alt: d.$('#alt').value })) },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

const KEYS = [
  ['Novo documento', 'Ctrl+O'], ['Abrir', 'Ctrl+A'], ['Salvar', 'Ctrl+B'], ['Salvar como', 'F12'], ['Imprimir', 'Ctrl+P'],
  ['Desfazer', 'Ctrl+Z'], ['Refazer', 'Ctrl+R'], ['Recortar', 'Ctrl+X'], ['Copiar', 'Ctrl+C'], ['Colar', 'Ctrl+V'], ['Selecionar tudo', 'Ctrl+T'],
  ['Negrito', 'Ctrl+N'], ['Itálico', 'Ctrl+I'], ['Sublinhado', 'Ctrl+S'], ['Subscrito', 'Ctrl+='], ['Sobrescrito', 'Ctrl+Shift++'],
  ['Aumentar fonte', 'Ctrl+Shift+>'], ['Diminuir fonte', 'Ctrl+Shift+<'], ['Fonte...', 'Ctrl+D'], ['Limpar formatação de caractere', 'Ctrl+Espaço'],
  ['Alinhar à esquerda', 'Ctrl+Q'], ['Centralizar', 'Ctrl+E'], ['Alinhar à direita', 'Ctrl+G'], ['Justificar', 'Ctrl+J'],
  ['Espaçamento simples', 'Ctrl+1'], ['Espaçamento 1,5', 'Ctrl+5'], ['Espaçamento duplo', 'Ctrl+2'],
  ['Localizar', 'Ctrl+L'], ['Substituir', 'Ctrl+U'], ['Buscar comandos', 'Ctrl+K'], ['Inserir hiperlink', 'Ctrl+Shift+K'], ['Quebra de página', 'Ctrl+Enter'], ['Quebra de linha', 'Shift+Enter'],
  ['Mostrar tudo (¶)', 'Ctrl+Shift+*'], ['Aumentar nível da lista', 'Tab'], ['Diminuir nível da lista', 'Shift+Tab'],
];
export function shortcutsDialog() {
  dialog({
    title: 'Atalhos de Teclado',
    width: 640,
    body: `<div class="keys">${KEYS.map(([a, k]) => `<div><span>${esc(a)}</span><kbd>${esc(k)}</kbd></div>`).join('')}</div>`,
    buttons: [{ label: 'Fechar', primary: true, cancel: true }],
  });
}
export function aboutDialog() {
  alertBox('Sobre', 'Editor de documentos compatível com .docx — implementação própria inspirada no layout do Word 2024. Abre e salva arquivos do Word, exporta PDF e imprime.');
}
