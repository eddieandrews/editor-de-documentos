// Claude no modo Apresentações: lê a apresentação, cria e edita slides, textos, temas, transições,
// animações e anotações. Cada edição pode ser desfeita.
import { createClaudePanel } from './panel.js';
import { newSlide, layoutElements, applyTheme, THEMES, TRANSITIONS, ANIM_KIND, LAYOUTS, SHAPES, themeOf, uid, plainText, textEl } from '../slides/model.js';
import { textToHtml, paraCount } from '../slides/text.js';
import { makeAnims, insertAnims, dropAnims, isTextual } from '../slides/animui.js';
import { sortedAnims, normalizeOrder } from '../slides/model.js';

// S: { deck(), cur(), sel(), act(fn), goTo(i), name(), restore(json), snapshot(), stopEdit() }
export function initClaudeSlides(S, mount) {
  const D = () => S.deck();
  const slideAt = (n) => {
    const s = D().slides[(n | 0) - 1];
    if (!s) throw new Error(`Não existe o slide ${n}. A apresentação tem ${D().slides.length} slide(s).`);
    return s;
  };
  const elAt = (s, id) => {
    const e = s.elements.find((x) => x.id === id);
    if (!e) throw new Error(`Não existe o elemento "${id}" nesse slide. Use read_presentation para ver os ids.`);
    return e;
  };
  // texto vindo do Claude: HTML simples ou linhas com "- "
  const toHtml = (t, bullets) => (/<\/?(p|ul|ol|li|b|i|u|span|br)\b/i.test(String(t)) ? String(t) : textToHtml(t, { bullets }));
  const ph = (s, kind) => s.elements.filter((e) => e.placeholder === kind);
  const box = (e) => `${Math.round(e.x)},${Math.round(e.y)},${Math.round(e.w)},${Math.round(e.h)}`;
  function describe(s, i) {
    const lines = [`## Slide ${i + 1}${i === S.cur() ? ' (atual)' : ''} — layout ${s.layout || 'content'}${s.hidden ? ' — OCULTO' : ''}${s.transition ? ` — transição ${s.transition.type}` : ''}`];
    for (const e of s.elements) {
      const what = e.type === 'shape' ? `shape:${e.shape}` : e.type;
      const txt = e.type === 'table' ? `tabela ${e.table.rows.length}x${e.table.rows[0]?.length || 0}: ${e.table.rows.map((r) => r.map(plainText).join(' | ')).join(' / ')}` : e.type === 'image' ? '(imagem)' : e.type === 'line' ? '' : e.html || '(vazio)';
      lines.push(`- [${e.id}] ${what}${e.placeholder ? ` (${e.placeholder})` : ''} @${box(e)}${e.fontSize ? ` ${e.fontSize}pt` : ''}${e.anims?.length ? ` anim:[${sortedAnims({ elements: [e] }).map(({ a }) => `${a.type}/${a.trigger || 'click'}${a.para ? `/parágrafos ${a.para.map((p) => p + 1).join(',')}` : ''}`).join('; ')}]` : ''}${isTextual(e) ? ` parágrafos:${paraCount(e.html)}` : ''}: ${txt}`);
    }
    if (s.notes) lines.push(`Anotações: ${s.notes}`);
    return lines.join('\n');
  }
  const fill = (s, kind, html, idx = 0) => {
    const list = ph(s, kind);
    const target = list[idx] || (kind === 'body' ? ph(s, 'subtitle')[idx] : kind === 'subtitle' ? ph(s, 'body')[idx] : null);
    if (target) { target.html = toHtml(html, target.placeholder === 'body'); return true; }
    return false;
  };

  const tools = {
    read_presentation: {
      label: (i) => (i.from ? `Lendo os slides ${i.from}${i.to ? `–${i.to}` : ''}` : 'Lendo a apresentação'),
      run: ({ from, to }) => {
        const all = D().slides;
        const a = Math.max(1, from || 1); const b = Math.min(all.length, to || all.length);
        const head = `Apresentação "${S.name()}": ${all.length} slide(s), ${D().size.w}x${D().size.h} pt, tema ${themeOf(D()).name}. Slide atual: ${S.cur() + 1}.`;
        return { content: `${head}\n\n${all.slice(a - 1, b).map((s, k) => describe(s, a - 1 + k)).join('\n\n')}`, summary: `${b - a + 1} slide(s)` };
      },
    },
    add_slide: {
      write: true,
      label: (i) => `Criando slide${i.title ? `: ${plainText(i.title).slice(0, 40)}` : ''}`,
      run: ({ after, layout = 'content', title, body, body2, notes }) => {
        if (!LAYOUTS.some((l) => l.id === layout)) layout = 'content';
        const at = after === undefined ? S.cur() + 1 : Math.max(0, Math.min(D().slides.length, after | 0));
        let s;
        S.act(() => {
          s = newSlide(D(), layout);
          if (title) fill(s, 'title', title);
          if (body) fill(s, layout === 'title' || layout === 'section' ? 'subtitle' : 'body', body);
          if (body2) fill(s, 'body', body2, 1);
          if (notes) s.notes = String(notes);
          D().slides.splice(at, 0, s);
        });
        S.goTo(at);
        return { content: `Slide ${at + 1} criado.\n${describe(s, at)}`, summary: `slide ${at + 1}` };
      },
    },
    edit_slide: {
      write: true,
      label: (i) => `Editando o slide ${i.slide}`,
      run: ({ slide, title, body, notes, layout, hidden }) => {
        const s = slideAt(slide);
        S.act(() => {
          if (layout && LAYOUTS.some((l) => l.id === layout) && layout !== s.layout) {
            const keep = s.elements.filter((e) => !e.placeholder);
            const old = s.elements.filter((e) => e.placeholder);
            s.layout = layout;
            s.elements = [...layoutElements(layout, D()), ...keep];
            for (const o of old) if (o.html) fill(s, o.placeholder, o.html);
          }
          if (title !== undefined && !fill(s, 'title', title)) s.elements.unshift(textEl({ placeholder: 'title', x: 60, y: 30, w: D().size.w - 120, h: 90, fontSize: 40, html: toHtml(title), font: themeOf(D()).fontTitle, color: themeOf(D()).title }));
          if (body !== undefined && !fill(s, 'body', body)) s.elements.push(textEl({ placeholder: 'body', x: 60, y: 140, w: D().size.w - 120, h: D().size.h - 190, fontSize: 24, html: toHtml(body, true) }));
          if (notes !== undefined) s.notes = String(notes);
          if (hidden !== undefined) s.hidden = !!hidden;
        });
        S.goTo(slide - 1);
        return { content: `Slide ${slide} atualizado.\n${describe(s, slide - 1)}`, summary: `slide ${slide}` };
      },
    },
    edit_element: {
      write: true,
      label: (i) => `Editando ${i.id} no slide ${i.slide}`,
      run: ({ slide, id, html, x, y, w, h, font_size: fs, color, fill: fl, bold, align }) => {
        const s = slideAt(slide);
        const e = elAt(s, id);
        S.act(() => {
          if (html !== undefined) {
            if (e.type === 'table') e.table.rows = String(html).split('\n').map((r) => r.split('|').map((c) => c.trim()));
            else e.html = toHtml(html, e.placeholder === 'body');
          }
          for (const [k, v] of [['x', x], ['y', y], ['w', w], ['h', h]]) if (typeof v === 'number' && Number.isFinite(v)) e[k] = Math.round(v * 10) / 10;
          if (fs) e.fontSize = fs;
          if (color) e.color = color;
          if (fl) e.fill = fl;
          if (bold !== undefined) e.bold = !!bold;
          if (align) e.align = align;
        });
        S.goTo(slide - 1);
        return { content: `Elemento ${id} atualizado: ${box(e)} ${e.html || ''}`, summary: id };
      },
    },
    add_element: {
      write: true,
      label: (i) => `Inserindo ${i.type === 'table' ? 'tabela' : i.type === 'shape' ? 'forma' : 'caixa de texto'} no slide ${i.slide}`,
      run: ({ slide, type, shape, x, y, w, h, html, font_size: fs, color, fill: fl, rows }) => {
        const s = slideAt(slide);
        const t = themeOf(D());
        const W = w || (type === 'table' ? D().size.w - 120 : 300); const H = h || (type === 'table' ? (rows?.length || 2) * 34 : 80);
        const pos = { x: x ?? Math.round((D().size.w - W) / 2), y: y ?? Math.round((D().size.h - H) / 2), w: W, h: H };
        let e;
        if (type === 'table') {
          const r = Array.isArray(rows) && rows.length ? rows.map((row) => (Array.isArray(row) ? row : [row]).map((c) => String(c ?? ''))) : [['', ''], ['', '']];
          const cols = Math.max(...r.map((row) => row.length));
          e = { id: uid(), type: 'table', ...pos, rot: 0, fontSize: fs || 16, table: { rows: r.map((row) => [...row, ...Array(cols - row.length).fill('')]), header: true, band: true } };
        } else if (type === 'shape') {
          e = { id: uid(), type: 'shape', shape: SHAPES[shape] ? shape : 'rect', ...pos, rot: 0, fill: fl || t.accents[0], html: html ? toHtml(html) : '', fontSize: fs || 18, align: 'center', valign: 'middle', color: color || '#ffffff' };
        } else {
          e = textEl({ ...pos, html: toHtml(html || ''), fontSize: fs || 18, color: color || t.text, font: t.fontBody, ...(fl ? { fill: fl } : {}) });
        }
        S.act(() => s.elements.push(e));
        S.goTo(slide - 1);
        return { content: `Elemento ${e.id} criado no slide ${slide} em ${box(e)}.`, summary: e.id };
      },
    },
    delete_element: {
      write: true,
      label: (i) => `Apagando ${i.id} do slide ${i.slide}`,
      run: ({ slide, id }) => { const s = slideAt(slide); elAt(s, id); S.act(() => { s.elements = s.elements.filter((e) => e.id !== id); }); S.goTo(slide - 1); return { content: 'Elemento apagado.' }; },
    },
    delete_slide: {
      write: true,
      label: (i) => `Apagando o slide ${i.slide}`,
      run: ({ slide }) => {
        slideAt(slide);
        if (D().slides.length === 1) throw new Error('A apresentação precisa ter pelo menos um slide.');
        S.act(() => { D().slides.splice(slide - 1, 1); });
        S.goTo(Math.min(slide - 1, D().slides.length - 1));
        return { content: `Slide ${slide} apagado. Agora são ${D().slides.length} slide(s).` };
      },
    },
    move_slide: {
      write: true,
      label: (i) => `Movendo o slide ${i.slide} para a posição ${i.to}`,
      run: ({ slide, to }) => {
        const s = slideAt(slide);
        const t = Math.max(1, Math.min(D().slides.length, to | 0));
        S.act(() => { D().slides.splice(slide - 1, 1); D().slides.splice(t - 1, 0, s); });
        S.goTo(t - 1);
        return { content: `Slide movido para a posição ${t}.` };
      },
    },
    set_theme: {
      write: true,
      label: (i) => `Aplicando o tema ${i.theme}`,
      run: ({ theme }) => {
        const th = THEMES.find((x) => x.id === theme || x.name.toLowerCase() === String(theme).toLowerCase());
        if (!th) throw new Error(`Tema inválido. Temas: ${THEMES.map((x) => x.id).join(', ')}.`);
        S.act(() => applyTheme(D(), th.id));
        return { content: `Tema ${th.name} aplicado.` };
      },
    },
    set_effects: {
      write: true,
      label: (i) => (i.effects?.length || i.animation ? `Animando ${i.id || i.effects?.map((x) => x.id).join(', ')} (${i.animation || i.effects?.map((x) => x.animation).join(', ')})` : `Transição ${i.transition}${i.all ? ' em todos os slides' : ` no slide ${i.slide}`}`),
      run: ({ slide, all, transition, id, animation, trigger, dur, delay, paragraphs, add, effects }) => {
        const s = slideAt(slide);
        if (transition && !TRANSITIONS.some((t) => t.id === transition)) throw new Error(`Transição inválida. Use: ${TRANSITIONS.map((t) => t.id).join(', ')}.`);
        // um efeito por item: { id, animation, trigger, dur, delay, paragraphs, add } (ou os mesmos campos soltos na chamada)
        const list = Array.isArray(effects) && effects.length ? effects : animation ? [{ id, animation, trigger, dur, delay, paragraphs, add }] : [];
        const plan = list.map((f) => {
          if (!f.animation) throw new Error('Cada efeito precisa de "animation".');
          if (f.animation !== 'none' && !ANIM_KIND[f.animation]) throw new Error(`Animação inválida. Use: ${Object.keys(ANIM_KIND).join(', ')} ou none.`);
          if (!f.id) throw new Error('Para animar, informe o id do elemento.');
          const e = elAt(s, f.id);
          let mode = 'object'; let paras = null;
          const pr = f.paragraphs;
          if (Array.isArray(pr) && pr.length) {
            const n = isTextual(e) ? paraCount(e.html) : 0;
            paras = [...new Set(pr.map((x) => (x | 0) - 1))].sort((a, b) => a - b);
            if (!n || paras.some((p) => p < 0 || p >= n)) throw new Error(`Parágrafos inválidos para ${f.id}: o elemento tem ${n} parágrafo(s) (numere a partir de 1).`);
            mode = 'all';
          } else if (pr === 'all') mode = 'all';
          else if (pr === 'by_paragraph') mode = 'para';
          else if (pr === 'by_level') mode = 'level';
          else if (pr && pr !== 'object') throw new Error('paragraphs: use "object", "all", "by_paragraph", "by_level" ou uma lista de números de parágrafo.');
          if (mode !== 'object' && !isTextual(e) && f.animation !== 'none') throw new Error(`${f.id} não tem texto: não dá para animar por parágrafo.`);
          return { f, e, mode, paras, byPara: Array.isArray(pr) && pr.length };
        });
        S.act(() => {
          if (transition) for (const x of all ? D().slides : [s]) x.transition = transition === 'none' ? null : { type: transition, dur: x.transition?.dur || 700 };
          for (const { f, e, mode, paras, byPara } of plan) {
            let at = null;
            const before = sortedAnims(s).map((x) => x.a);
            if (!f.add && e.anims?.length) {
              if (paras) {
                for (const a of [...e.anims]) { if (!a.para) continue; const keep = a.para.filter((p) => !paras.includes(p)); if (keep.length === a.para.length) continue; if (at == null) at = before.indexOf(a); if (keep.length) a.para = keep; else dropAnims(e, [a]); }
              } else { at = Math.min(...e.anims.map((a) => before.indexOf(a))); dropAnims(e, [...e.anims]); }
            }
            if (f.animation === 'none') continue;
            const base = { trigger: ['click', 'with', 'after'].includes(f.trigger) ? f.trigger : 'click', dur: Math.max(50, Math.round((+f.dur || 0.5) * (+f.dur > 20 ? 1 : 1000))), delay: Math.max(0, Math.round((+f.delay || 0) * (+f.delay > 30 ? 1 : 1000))) };
            insertAnims(s, e, makeAnims(e, f.animation, base, byPara ? 'all' : mode, paras), at);
          }
          normalizeOrder(s);
        });
        S.goTo(slide - 1);
        return { content: 'Efeitos aplicados.' };
      },
    },
    go_to_slide: {
      label: (i) => `Mostrando o slide ${i.slide}`,
      run: ({ slide }) => { slideAt(slide); S.goTo(slide - 1); return { content: 'Mostrando.' }; },
    },
  };

  function context() {
    const d = D();
    const s = d.slides[S.cur()];
    const lines = [`Apresentação "${S.name()}": ${d.slides.length} slide(s), ${d.size.w}x${d.size.h} pt, tema ${themeOf(d).name}.`, `Slide atual: ${S.cur() + 1}.`];
    const titles = d.slides.slice(0, 60).map((x, i) => `${i + 1}. ${plainText(x.elements.find((e) => e.placeholder === 'title')?.html).split('\n')[0] || '(sem título)'}`);
    lines.push(`Slides: ${titles.join(' · ')}`);
    const sel = S.sel().map((id) => s?.elements.find((e) => e.id === id)).filter(Boolean);
    if (sel.length) {
      lines.push(`Seleção do usuário no slide ${S.cur() + 1}: ${sel.map((e) => `[${e.id}] ${e.type}: ${plainText(e.html).slice(0, 200)}`).join('; ')}`);
      lines.push('Quando o pedido falar de "isto" ou "a seleção", trate esses elementos.');
    }
    return lines.join('\n');
  }

  // motor Claude Code: a apresentação vai como apresentacao.json e volta editada
  let before = null;
  const code = {
    before: () => {
      S.stopEdit();
      const d = D();
      const data = {
        tamanho: d.size, tema: d.theme, temas: THEMES.map((t) => t.id),
        slides: d.slides.map((s) => ({
          id: s.id, layout: s.layout || 'content', oculto: !!s.hidden, notas: s.notes || '',
          elementos: s.elements.map((e) => ({ id: e.id, tipo: e.type, ...(e.placeholder ? { espaco: e.placeholder } : {}), x: Math.round(e.x), y: Math.round(e.y), w: Math.round(e.w), h: Math.round(e.h), ...(e.type === 'table' ? { linhas: e.table.rows } : e.type === 'image' || e.type === 'line' ? {} : { html: e.html || '' }) })),
        })),
      };
      before = { json: JSON.stringify(data), snap: S.snapshot() };
      return { json: JSON.stringify(data, null, 1) };
    },
    after: (r) => {
      if (!r.json || !before) return null;
      let next;
      try { next = JSON.parse(r.json); } catch { throw new Error('O Claude Code deixou o apresentacao.json inválido; nada foi aplicado.'); }
      if (JSON.stringify(next) === before.json || !Array.isArray(next.slides)) return null;
      const snap = before.snap;
      let edits = 0;
      S.act(() => {
        const d = D();
        const byId = new Map(d.slides.map((s) => [s.id, s]));
        const slides = [];
        for (const ns of next.slides) {
          let s = ns.id && byId.get(ns.id);
          if (!s) { s = newSlide(d, LAYOUTS.some((l) => l.id === ns.layout) ? ns.layout : 'content'); s.elements = s.elements.filter((e) => (ns.elementos || []).some((x) => !x.id && x.espaco === e.placeholder)); edits++; }
          if (ns.notas !== undefined && ns.notas !== (s.notes || '')) { s.notes = String(ns.notas); edits++; }
          if (ns.oculto !== undefined && !!ns.oculto !== !!s.hidden) { s.hidden = !!ns.oculto; edits++; }
          const old = new Map(s.elements.map((e) => [e.id, e]));
          const els = [];
          const usedPh = new Set();
          for (const ne of ns.elementos || []) {
            let e = ne.id && old.get(ne.id);
            if (!e && !ne.id && ne.espaco) { e = s.elements.find((x) => x.placeholder === ne.espaco && !usedPh.has(x)); if (e) usedPh.add(e); }
            if (!e) { e = ne.tipo === 'table' ? { id: uid(), type: 'table', x: 60, y: 140, w: 600, h: 100, rot: 0, fontSize: 16, table: { rows: [['']], header: true, band: true } } : textEl({ x: 60, y: 140, w: 400, h: 80, color: themeOf(d).text }); edits++; }
            for (const k of ['x', 'y', 'w', 'h']) if (typeof ne[k] === 'number' && Math.round(e[k]) !== ne[k]) { e[k] = ne[k]; edits++; }
            if (typeof ne.html === 'string' && ne.html !== (e.html || '') && e.type !== 'table' && e.type !== 'image') { e.html = ne.html; edits++; }
            if (Array.isArray(ne.linhas) && e.type === 'table' && JSON.stringify(ne.linhas) !== JSON.stringify(e.table.rows)) { e.table.rows = ne.linhas.map((row) => row.map(String)); edits++; }
            els.push(e);
          }
          if (els.length !== s.elements.length) edits++;
          s.elements = els;
          slides.push(s);
        }
        if (slides.length && (slides.length !== d.slides.length || slides.some((s, i) => s !== d.slides[i]))) edits++;
        if (slides.length) d.slides = slides;
        if (next.tema && next.tema !== d.theme && THEMES.some((t) => t.id === next.tema)) { applyTheme(d, next.tema); edits++; }
      });
      if (!edits) return null;
      return { edits, restore: () => S.restore(snap) };
    },
  };

  return createClaudePanel({
    mode: 'slides',
    mount,
    tools,
    context,
    hasSelection: () => S.sel().length > 0,
    checkpoint: () => { const snap = S.snapshot(); return () => S.restore(snap); },
    code,
    quick: [
      { label: 'Melhorar slide', prompt: 'Melhore o slide atual: título mais claro, tópicos curtos e diretos (no máximo 6) e português correto. Mantenha o assunto e não apague imagens.' },
      { label: 'Escrever anotações', prompt: 'Escreva as anotações do apresentador de cada slide (2 a 4 frases, em linguagem falada). Não mude o conteúdo dos slides.' },
      { label: 'Revisar textos', prompt: 'Revise a ortografia, a gramática e a pontuação de todos os textos da apresentação e corrija os erros. Não mude o sentido. No fim, liste o que foi corrigido.' },
      { label: 'Resumir em tópicos', selection: true, prompt: 'Reescreva o texto selecionado como tópicos curtos (no máximo 6), sem perder as ideias principais.' },
      { label: 'Animar', prompt: 'Coloque transições discretas (Esmaecer) em todos os slides e animações de entrada simples nos tópicos dos slides de conteúdo, uma por clique.' },
    ],
    welcome: [
      { title: 'Criar uma apresentação', text: 'Diga o assunto e quantos slides', prompt: 'Crie uma apresentação sobre: ' },
      { title: 'Melhorar o slide atual', text: 'Títulos claros e tópicos curtos', prompt: 'Melhore o slide atual: título mais claro, tópicos curtos e diretos (no máximo 6) e português correto. Mantenha o assunto e não apague imagens.' },
      { title: 'Escrever as anotações', text: 'O que dizer em cada slide', prompt: 'Escreva as anotações do apresentador de cada slide (2 a 4 frases, em linguagem falada). Não mude o conteúdo dos slides.' },
      { title: 'Resumir a apresentação', text: 'Os pontos principais em poucas linhas', prompt: 'Leia a apresentação e resuma os pontos principais em poucas linhas. Não edite nada.' },
    ],
  });
}
