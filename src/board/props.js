// Barra de propriedades: opções da ferramenta atual ou dos itens selecionados.
import * as M from './model.js';
import { hydrateIcons } from '../icons.js';
import { esc } from '../menu.js';

const FS = [16, 20, 24, 28, 36, 48, 64, 96];
const SW = [1, 2, 3, 5, 8, 12];

export function installProps(B, bar) {
  let queued = false;
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; render(); }); } };
  for (const ev of ['sel', 'tool', 'frame', 'load']) B.on(ev, queue);
  B.on('change', queue);

  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
  const group = (label, ...nodes) => { const g = el(`<div class="pg"><span class="pl">${esc(label)}</span><span class="pc"></span></div>`); g.querySelector('.pc').append(...nodes.filter(Boolean)); return g; };
  const sep = () => el('<span class="psep"></span>');
  const btn = (html, title, on, fn, cls = '') => { const b = el(`<button class="pb ${cls}${on ? ' on' : ''}" title="${esc(title)}">${html}</button>`); b.addEventListener('click', fn); return b; };

  function swatches(list, cur, fn, { custom = true, none = false } = {}) {
    const wrap = el('<span class="sws"></span>');
    for (const c of list) {
      const b = el(`<button class="sw${c === cur ? ' on' : ''}${c === 'auto' ? ' auto' : ''}${c === 'none' ? ' none' : ''}" title="${c === 'auto' ? 'Automático (preto ou branco)' : c === 'none' ? 'Sem preenchimento' : c}" style="${c === 'auto' || c === 'none' ? '' : `background:${c}`}"></button>`);
      b.addEventListener('click', () => fn(c));
      wrap.append(b);
    }
    if (custom) {
      const isCustom = cur && !list.includes(cur);
      const c = el(`<label class="sw custom${isCustom ? ' on' : ''}" title="Outra cor"${isCustom ? ` style="background:${esc(cur)}"` : ''}><input type="color" value="${/^#[0-9a-f]{6}$/i.test(cur || '') ? cur : '#8e24aa'}"></label>`);
      c.querySelector('input').addEventListener('change', (e) => fn(e.target.value));
      wrap.append(c);
    }
    void none;
    return wrap;
  }
  const sizes = (list, cur, fn) => {
    const wrap = el('<span class="sizes"></span>');
    for (const s of list) {
      const d = Math.max(4, Math.min(22, s * (list[list.length - 1] > 20 ? 0.55 : 1.3)));
      const b = el(`<button class="sz${s === cur ? ' on' : ''}" title="${s}"><i style="width:${d}px;height:${d}px"></i></button>`);
      b.addEventListener('click', () => fn(s));
      wrap.append(b);
    }
    return wrap;
  };
  const select = (opts, cur, fn, title) => {
    const s = el(`<select class="psel" title="${esc(title)}">${opts.map((o) => `<option value="${o}"${o === cur ? ' selected' : ''}>${o}</option>`).join('')}</select>`);
    s.addEventListener('change', () => fn(Number(s.value)));
    return s;
  };
  const icoBtn = (icon, title, fn, on) => btn(`<i data-icon="${icon}"></i>`, title, on, fn);
  // lista de opções { id, nome } como menu suspenso
  const pick = (opts, cur, fn, title, disabled) => {
    const s = el(`<select class="psel" title="${esc(title)}"${disabled ? ' disabled' : ''}>${opts.map((o) => `<option value="${o.id}"${o.id === cur ? ' selected' : ''}>${esc(o.nome)}</option>`).join('')}</select>`);
    s.addEventListener('change', () => fn(s.value));
    return s;
  };
  // controle deslizante (0..100). Atualiza o rótulo sem refazer a barra, para o arrasto não se perder
  const slider = (cur, min, max, fn, title, unit = '%') => {
    const w = el(`<span class="prange"><input type="range" min="${min}" max="${max}" value="${cur}" title="${esc(title)}" aria-label="${esc(title)}"><b>${cur}${unit}</b></span>`);
    const i = w.querySelector('input'), b = w.querySelector('b');
    i.addEventListener('input', () => { b.textContent = `${i.value}${unit}`; fn(Number(i.value)); });
    return w;
  };
  // formato e moldura da tela
  const formatPick = (all) => pick(M.FORMATS.map((f) => ({ id: f.id, nome: f.w ? `${f.nome} (${f.w}×${f.h})` : f.nome })), B.frame().fmt?.id || 'free', (v) => { if (v === 'custom') B.customFormat?.(all); else B.setFormat(v, { all }); }, 'Formato da tela');
  const colorGroups = (cur, fn) => [
    group('Paleta', swatches(M.PALETTE, cur, fn, { custom: true })),
    B.recent.length ? group('Recentes', swatches(B.recent, cur, fn, { custom: false })) : null,
  ];

  function render() {
    bar.replaceChildren();
    const t = B.tool;
    const add = (...n) => bar.append(...n.filter(Boolean));
    if (t === 'hl') {
      const p = B.pen[t];
      add(el('<span class="ptitle">Marca-texto</span>'), sep(),
        group('Cor', swatches(M.COLORS, p.color, (c) => { p.color = c; render(); })), sep(),
        group('Espessura', sizes(M.PEN_SIZES[t], p.sw, (s) => { p.sw = s; render(); })),
        el('<span class="phint">Segure Shift para traçar linhas retas</span>'));
    } else if (M.PAINT_TOOLS.includes(t)) {
      const p = B.pen[t];
      const setC = (c) => { p.color = c; B.rememberColor(c); render(); };
      add(el(`<span class="ptitle">${esc(M.BRUSHES.find((b) => b.id === t).nome)}</span>`),
        group('Pincel', ...M.BRUSHES.map((b) => btn(esc(b.nome), `${b.nome} (${b.tecla})`, t === b.id, () => B.setTool(b.id), 'txt'))), sep(),
        ...(t === 'pen' || t === 'marker' ? [group('Cor', swatches(['auto', ...M.PALETTE], p.color, setC)), B.recent.length ? group('Recentes', swatches(B.recent, p.color, setC, { custom: false })) : null] : colorGroups(p.color, setC)), sep(),
        group('Espessura', sizes(M.PEN_SIZES[t], p.sw, (s) => { p.sw = s; render(); })),
        group('Opacidade', slider(Math.round((p.alpha ?? 1) * 100), 10, 100, (v) => { p.alpha = v / 100; }, 'Opacidade do pincel')),
        el('<span class="phint">Segure Shift para traçar linhas retas</span>'));
    } else if (t === 'fill') {
      const F = B.fill;
      const setC = (c) => { F.color = c; B.rememberColor(c); render(); };
      add(el('<span class="ptitle">Preencher com tinta</span>'), sep(), ...colorGroups(F.color, setC), sep(),
        group('Tolerância', slider(F.tol, 0, 100, (v) => { F.tol = v; }, 'Tolerância: quanto mais alta, mais a tinta atravessa linhas finas')),
        group('Opacidade', slider(Math.round((F.alpha ?? 1) * 100), 10, 100, (v) => { F.alpha = v / 100; }, 'Opacidade da tinta')),
        el('<span class="phint">Clique numa área fechada (Enter preenche sob o ponteiro) · Ctrl+Z desfaz</span>'));
    } else if (t === 'eraser') {
      add(el('<span class="ptitle">Borracha</span>'), sep(),
        group('Modo', btn('Por traço', 'Apaga o item inteiro tocado', B.eraser.mode === 'stroke', () => { B.eraser.mode = 'stroke'; render(); }, 'txt'), btn('Por área', 'Apaga só o pedaço do traço sob a borracha', B.eraser.mode === 'area', () => { B.eraser.mode = 'area'; render(); }, 'txt')),
        B.eraser.mode === 'area' ? group('Tamanho', sizes([8, 16, 26, 40], B.eraser.r, (s) => { B.eraser.r = s; render(); })) : null);
    } else if (t === 'laser') {
      add(el('<span class="ptitle">Laser</span>'), el('<span class="phint">Aponte com o mouse — o rastro some sozinho e não fica no quadro</span>'));
    } else if (t === 'note') {
      add(el('<span class="ptitle">Nota adesiva</span>'), sep(), group('Cor do papel', swatches(M.NOTE_COLORS, B.noteColor, (c) => { B.noteColor = c; render(); }, { custom: true })), el('<span class="phint">Clique no quadro para colocar a nota</span>'));
    } else if (t === 'text') {
      add(el('<span class="ptitle">Caixa de texto</span>'), sep(), group('Cor', swatches(M.COLORS, B.text.color, (c) => { B.text.color = c; render(); })), sep(), group('Tamanho', select(FS, B.text.fs, (v) => { B.text.fs = v; render(); }, 'Tamanho da fonte')), el('<span class="phint">Clique ou arraste para criar a caixa</span>'));
    } else if (t === 'shape') {
      const S = B.shape;
      add(el('<span class="ptitle">Forma</span>'), sep(),
        group('Forma', ...M.SHAPES.map((s) => icoBtn(s.icon, s.nome, () => { S.kind = s.id; B.emit('shapekind'); render(); }, S.kind === s.id))), sep(),
        group('Contorno', swatches(M.COLORS, S.color, (c) => { S.color = c; render(); })), sep(),
        S.kind === 'line' || S.kind === 'arrow' ? null : group('Preenchimento', swatches(M.FILLS, S.fill, (c) => { S.fill = c; render(); }, { custom: true })),
        group('Espessura', sizes(SW, S.sw, (s) => { S.sw = s; render(); })));
    } else if (t === 'connector') {
      const C = B.conn;
      add(el('<span class="ptitle">Conector</span>'), sep(), group('Cor', swatches(M.COLORS, C.color, (c) => { C.color = c; render(); })), sep(), group('Espessura', sizes(SW, C.sw, (s) => { C.sw = s; render(); })), sep(),
        group('Ponta', btn('Seta', 'Termina com seta', C.arrow, () => { C.arrow = !C.arrow; render(); }, 'txt')),
        el('<span class="phint">Arraste de um item até outro — o conector acompanha quando eles se movem</span>'));
    } else if (t === 'hand') {
      add(el('<span class="ptitle">Mão</span>'), el('<span class="phint">Arraste para mover a área · Espaço faz o mesmo com qualquer ferramenta · Ctrl + roda dá zoom</span>'));
    } else {
      selectionBar(add);
    }
    hydrateIcons(bar);
  }

  function selectionBar(add) {
    const sel = B.selItems();
    if (!sel.length) {
      const f = B.frame();
      const locked = f.items.filter((i) => i.lock && !i.paint).length;
      add(el('<span class="ptitle">Quadro</span>'), sep(),
        group('Fundo', ...M.BGS.map((b) => btn(`<i class="bgt ${b.id}"></i>`, b.nome, f.bg === b.id, () => B.setBg(b.id), 'bgb'))), sep(),
        group('Formato', formatPick(false)),
        group('Moldura', pick(M.MOLDS, f.mold || 'none', (v) => { if (!B.setMold(v)) B.toast('Escolha um formato de tela para usar uma moldura.'); render(); }, 'Moldura da tela', !f.fmt)),
        locked ? btn(`<i data-icon="bdUnlock"></i>Destravar ${locked} ${locked > 1 ? 'itens' : 'item'}`, 'Destravar os itens travados (como as páginas de PDF)', false, () => B.unlockAll(), 'txt') : null,
        el('<span class="phint">Selecione itens para editar cor, tamanho e ordem · P caneta · N nota · T texto · S forma</span>'));
      return;
    }
    const types = new Set(sel.map((i) => i.t));
    const colorable = sel.filter((i) => ['stroke', 'shape', 'text', 'conn', 'note'].includes(i.t));
    const allNotes = colorable.length && colorable.every((i) => i.t === 'note');
    const cur = (key) => { const v = new Set(sel.filter((i) => i[key] != null).map((i) => i[key])); return v.size === 1 ? [...v][0] : null; };
    add(el(`<span class="ptitle">${sel.length} ${sel.length > 1 ? 'itens' : esc({ stroke: 'Traço', shape: 'Forma', note: 'Nota', text: 'Texto', image: 'Imagem', conn: 'Conector' }[sel[0].t] || 'item')}</span>`), sep());
    if (colorable.length) add(group(allNotes ? 'Papel' : 'Cor', swatches(allNotes ? M.NOTE_COLORS : M.COLORS, cur('color'), (c) => B.setProp('color', c, { ids: colorable.map((i) => i.id), label: 'Cor' }))), sep());
    if (types.has('shape') && sel.some((i) => i.t === 'shape' && i.shape !== 'line' && i.shape !== 'arrow')) add(group('Preench.', swatches(M.FILLS, cur('fill'), (c) => B.setProp('fill', c, { label: 'Preenchimento' }))), sep());
    if (['stroke', 'shape', 'conn'].some((t) => types.has(t))) add(group('Espessura', select([1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 36], cur('sw'), (v) => B.setProp('sw', v, { label: 'Espessura' }), 'Espessura')), sep());
    if (types.has('note') || types.has('text')) {
      add(group('Fonte', select(FS, cur('fs'), (v) => B.setProp('fs', v, { label: 'Tamanho do texto' }), 'Tamanho da fonte')));
      if (types.has('text')) add(btn('<b>N</b>', 'Negrito', sel.some((i) => i.bold), () => B.setProp('bold', !sel.find((i) => i.t === 'text')?.bold, { label: 'Negrito' })));
      add(sep());
    }
    if (types.has('conn')) add(btn('Seta', 'Alternar seta no fim do conector', sel.some((i) => i.arrow), () => B.setProp('arrow', !sel.find((i) => i.t === 'conn')?.arrow, { label: 'Seta' }), 'txt'), sep());
    if (sel.some((i) => i.t !== 'stroke' && i.t !== 'conn')) add(group('Moldura', pick(M.MOLDS, cur('mold') || 'none', (v) => B.setItemMold(v), 'Moldura da seleção')), sep());
    const grouped = sel.some((i) => i.g);
    add(
      icoBtn('bdDuplicate', 'Duplicar (Ctrl+D)', () => B.dupSel()),
      icoBtn('bdFront', 'Trazer para frente', () => B.order('front')),
      icoBtn('bdBack', 'Enviar para trás', () => B.order('back')),
      sel.length > 1 && !grouped ? icoBtn('bdGroup', 'Agrupar (Ctrl+G)', () => B.group()) : null,
      grouped ? icoBtn('bdUngroup', 'Desagrupar (Ctrl+Shift+G)', () => B.ungroup()) : null,
      icoBtn('lock', 'Travar (Ctrl+L)', () => B.setLock(true)),
      icoBtn('trash', 'Excluir (Del)', () => B.deleteSel()),
    );
  }
  render();
  B.renderProps = render;
}
