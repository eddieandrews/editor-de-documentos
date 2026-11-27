// Claude no modo PDF (estilo "Assistente de IA" do Acrobat): lê, resume e pesquisa o PDF, realça trechos,
// comenta, escreve texto, carimba e preenche formulários. Toda edição entra no histórico do editor
// (ctx.commit) e pode ser desfeita de uma vez pelo botão "Desfazer tudo" do painel.
import { createClaudePanel } from './panel.js';
import { newObj, isAnnot } from '../pdf/model.js';

const MAX_READ = 60000; // caracteres por chamada de read_pages
const COLORS = {
  amarelo: '#ffd400', yellow: '#ffd400', verde: '#5fd068', green: '#5fd068', azul: '#4aa8ff', blue: '#4aa8ff',
  rosa: '#ff7ab8', pink: '#ff7ab8', laranja: '#ff9f2e', orange: '#ff9f2e', vermelho: '#e5383b', red: '#e5383b',
  roxo: '#a06cd5', purple: '#a06cd5', preto: '#000000', black: '#000000', branco: '#ffffff', white: '#ffffff', cinza: '#808080', gray: '#808080', grey: '#808080',
};
const STAMP_COLORS = { APROVADO: '#2a9d4a', REJEITADO: '#c1121f', CONFIDENCIAL: '#c1121f', RASCUNHO: '#6c757d', REVISADO: '#1d6fb8', URGENTE: '#e76f00', 'PARA REVISÃO': '#e76f00' };
const TYPE_NAME = { note: 'nota', comment: 'caixa de comentário', highlight: 'realce', underline: 'sublinhado', strike: 'tachado', squiggly: 'ondulado', ink: 'desenho', rect: 'retângulo', ellipse: 'elipse', line: 'linha', arrow: 'seta', stamp: 'carimbo', text: 'texto', link: 'link', image: 'imagem', signature: 'assinatura', whiteout: 'corretivo', redact: 'tarja', check: 'marca' };

let styled = false;
function injectStyle() {
  if (styled) return;
  styled = true;
  const st = document.createElement('style');
  st.textContent = `
body.pdfmode { --cl-accent: #A4133C; --cl-accent-soft: #FFE3E8; --cl-bg: #fff; }
body.pdfmode #claudePane { margin: 0; border: 0; border-radius: 12px; background: #fff; box-shadow: 0 1px 2px rgba(60,10,25,.1), 0 0 0 1px rgba(60,10,25,.05); overflow: hidden; width: 400px; max-width: 46vw; }
body.pdfmode #claudePane .cl-resize { left: 0; }
body.pdfmode #claudePane .cl-head { border-bottom-color: #f0dde2; background: linear-gradient(#fff, #fff8f9); }
body.pdfmode #claudePane .cl-logo { color: #A4133C; }
body.pdfmode #claudePane .cl-model { border-color: #ecd3d9; }
body.pdfmode #claudePane .cl-model:hover { background: #FFE3E8; }
body.pdfmode #claudePane .cl-hero { background: #FFE3E8; color: #A4133C; }
body.pdfmode #claudePane .cl-sugg button:hover { background: #fff5f7; border-color: #A4133C; }
body.pdfmode #claudePane .cl-chips button { border-color: #ecd3d9; color: #800F2F; }
body.pdfmode #claudePane .cl-chips button:hover { background: #FFE3E8; border-color: #C9184A; }
body.pdfmode #claudePane .cl-undo { background: #FFE3E8; color: #800F2F; }
body.pdfmode #claudePane .cl-send:not(.stop) { background: #A4133C; }
body.pdfmode #claudePane .cl-send:not(.stop):hover { background: #C9184A; }
body.pdfmode #claudePane .cl-input:focus-within { border-color: #A4133C; box-shadow: 0 0 0 3px rgba(164,19,60,.14); }
body.pdfmode.claude-open #right { display: none; }
body.pdfmode .tb-claude.on { background: #FFE3E8; border-color: #A4133C; color: #800F2F; }
body.pdfmode .tb-claude i { color: #A4133C; }
`;
  document.head.appendChild(st);
}

const isHex = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
const colorOf = (c, fallback) => { const k = String(c || '').trim().toLowerCase(); return COLORS[k] || (isHex(k) ? k : /^#[0-9a-f]{3}$/i.test(k) ? `#${k[1]}${k[1]}${k[2]}${k[2]}${k[3]}${k[3]}` : fallback); };
const fold = (c, cs) => (cs ? c : c.normalize('NFD')[0].toLowerCase());

// ctx: o ctx do modo PDF (src/pdf/core.js). mount: elemento onde o painel entra.
export function initClaudePdf(ctx, mount) {
  injectStyle();
  const D = () => ctx.doc;
  const total = () => D().pages.length;
  const need = () => { if (!ctx.S.loaded || !total()) throw new Error('Nenhum PDF aberto no editor.'); };
  const pageIdx = (n) => {
    need();
    const i = (n | 0) - 1;
    if (!(i >= 0 && i < total())) throw new Error(`Não existe a página ${n}. O documento tem ${total()} página(s).`);
    return i;
  };
  const range = (from, to) => {
    need();
    const a = Math.max(1, from || 1); const b = Math.min(total(), to || (from ? from : total()));
    if (a > total()) throw new Error(`O documento tem só ${total()} página(s).`);
    return [a, Math.max(a, b)];
  };
  const r1 = (n) => Math.round(n * 10) / 10;

  // ---------- texto das páginas ----------
  async function pageLines(i) {
    const items = await ctx.pageText(i);
    const lines = [];
    let cur = null;
    let prev = null;
    for (const it of items) {
      if (!it.str) continue;
      if (cur && Math.abs(it.baseline - cur.baseline) <= it.size * 0.4) {
        const gap = it.x - (prev.x + prev.w);
        if (gap > it.size * 0.15 && !/\s$/.test(cur.s) && !/^\s/.test(it.str)) cur.s += ' ';
        cur.s += it.str;
      } else { cur = { s: it.str, baseline: it.baseline }; lines.push(cur); }
      prev = it;
    }
    return lines.map((l) => l.s.replace(/\s+$/, '')).filter((s) => s.trim());
  }
  const pageText = async (i) => (await pageLines(i)).join('\n');

  // índice de busca de uma página: texto corrido + de onde veio cada trecho (para achar os retângulos)
  async function pageIndex(i) {
    const items = await ctx.pageText(i);
    let s = '';
    const segs = [];
    let prev = null;
    for (const it of items) {
      if (prev) {
        const newLine = Math.abs(it.baseline - prev.baseline) > it.size * 0.4;
        const gap = it.x - (prev.x + prev.w);
        if (newLine || gap > it.size * 0.15) { if (!/\s$/.test(s) && !/^\s/.test(it.str)) s += ' '; }
      }
      segs.push({ start: s.length, end: s.length + it.str.length, it });
      s += it.str;
      prev = it;
    }
    return { s, segs };
  }
  function normalize(s, cs) {
    let h = '';
    const map = [];
    let sp = false;
    for (let k = 0; k < s.length; k++) {
      let c = s[k];
      if (/\s/.test(c)) { if (sp) continue; c = ' '; sp = true; } else sp = false;
      h += fold(c, cs);
      map.push(k);
    }
    return { h, map };
  }
  // une retângulos da mesma linha
  function mergeRects(rects) {
    const out = [];
    for (const r of rects) {
      const l = out[out.length - 1];
      if (l && Math.abs(l.y - r.y) < 2 && Math.abs(l.h - r.h) < 3 && r.x <= l.x + l.w + 4) { const x1 = Math.max(l.x + l.w, r.x + r.w); l.x = Math.min(l.x, r.x); l.w = x1 - l.x; } else out.push({ ...r });
    }
    return out.map((r) => ({ x: r1(r.x), y: r1(r.y), w: r1(r.w), h: r1(r.h) }));
  }
  // todas as ocorrências de `query` na página i
  async function findOn(i, query, cs = false) {
    const { s, segs } = await pageIndex(i);
    const hay = normalize(s, cs);
    const q = normalize(String(query).trim(), cs).h;
    const found = [];
    if (!q) return found;
    let from = 0;
    while (true) {
      const at = hay.h.indexOf(q, from);
      if (at < 0) break;
      from = at + q.length;
      const a = hay.map[at]; const b = hay.map[at + q.length - 1] + 1;
      const rects = [];
      for (const sg of segs) {
        if (sg.end <= a || sg.start >= b) continue;
        const len = Math.max(1, sg.end - sg.start);
        const x0 = Math.max(a, sg.start) - sg.start; const x1 = Math.min(b, sg.end) - sg.start;
        rects.push({ x: sg.it.x + (sg.it.w * x0) / len, y: sg.it.y, w: (sg.it.w * (x1 - x0)) / len, h: sg.it.h });
      }
      if (!rects.length) continue;
      const sn0 = Math.max(0, a - 45); const sn1 = Math.min(s.length, b + 45);
      found.push({ page: i, text: s.slice(a, b).replace(/\s+/g, ' '), snippet: `${sn0 > 0 ? '…' : ''}${s.slice(sn0, sn1).replace(/\s+/g, ' ')}${sn1 < s.length ? '…' : ''}`, rects: mergeRects(rects) });
    }
    return found;
  }

  // ---------- campos, marcadores, anotações ----------
  async function fieldList() {
    const byName = new Map();
    for (let i = 0; i < total(); i++) {
      const pg = D().pages[i];
      if (pg.src !== 'main' || !ctx.pdfDoc('main')) continue;
      let list = [];
      try { list = await ctx.annotsOf('main', pg.index); } catch { list = []; }
      for (const a of list) {
        if (a.annotationType !== 20 || !a.fieldName) continue; // 20 = widget
        const type = a.checkBox ? 'checkbox' : a.radioButton ? 'radiobutton' : a.pushButton ? 'button' : a.fieldType === 'Ch' ? (a.combo ? 'combobox' : 'listbox') : a.fieldType === 'Sig' ? 'signature' : 'text';
        let f = byName.get(a.fieldName);
        if (!f) { f = { name: a.fieldName, type, value: a.fieldValue ?? '', options: [], readOnly: !!a.readOnly || type === 'button' || type === 'signature', page: i + 1 }; byName.set(a.fieldName, f); }
        if (type === 'radiobutton' && (a.buttonValue || a.exportValue)) f.options.push(a.buttonValue || a.exportValue);
        if (a.options?.length && !f.options.length) f.options = a.options.map((o) => o.exportValue ?? o.displayValue);
        if (type === 'checkbox') f.value = a.fieldValue === (a.exportValue || 'Yes') || a.fieldValue === 'Yes' || a.fieldValue === true;
      }
    }
    const out = [...byName.values()];
    for (const f of out) if (f.name in D().fields) f.value = D().fields[f.name];
    return out;
  }
  async function outline() {
    const pdf = ctx.pdfDoc('main');
    let out = null;
    try { out = pdf ? await pdf.getOutline() : null; } catch { out = null; }
    const res = [];
    const walk = async (items, depth) => {
      for (const it of items || []) {
        if (res.length >= 150) return;
        let page = null;
        try {
          let d = it.dest;
          if (typeof d === 'string') d = await pdf.getDestination(d);
          if (Array.isArray(d)) {
            const idx = d[0] && typeof d[0] === 'object' ? await pdf.getPageIndex(d[0]) : d[0];
            page = D().pages.findIndex((p) => p.src === 'main' && p.index === idx) + 1 || null;
          }
        } catch { /* destino inválido */ }
        res.push({ title: it.title, page, depth });
        await walk(it.items, depth + 1);
      }
    };
    await walk(out, 0);
    return res;
  }
  async function annotLines(from, to) {
    const lines = [];
    for (let i = from - 1; i < to; i++) {
      await ctx.ensureImported(i);
      for (const o of D().pages[i].objs) {
        if (!isAnnot(o) && !['text', 'link'].includes(o.type)) continue;
        const txt = (o.comment || o.text || o.label || '').replace(/\s+/g, ' ').slice(0, 160);
        const pos = o.rects?.[0] ? `@${r1(o.rects[0].x)},${r1(o.rects[0].y)}` : o.x !== undefined ? `@${r1(o.x)},${r1(o.y)}` : '';
        const marked = o.type === 'highlight' || o.type === 'underline' || o.type === 'strike' || o.type === 'squiggly' ? ` trecho "${String(o.text || '').slice(0, 80)}"` : '';
        lines.push(`p. ${i + 1} [${o.id}] ${TYPE_NAME[o.type] || o.type} ${pos}${o.author ? ` (${o.author})` : ''}${marked}${txt && !marked ? `: ${txt}` : txt && o.comment ? ` — comentário: ${txt}` : ''}`);
      }
    }
    return lines;
  }
  const fieldLine = (f) => `- ${f.name} [${f.type}${f.page ? `, p. ${f.page}` : ''}${f.readOnly ? ', somente leitura' : ''}] = ${JSON.stringify(f.value)}${f.options.length ? ` (opções: ${f.options.join(' | ')})` : ''}`;

  async function describe() {
    const d = D();
    const lines = [`Documento "${d.name}": ${total()} página(s). Página atual: ${ctx.S.cur + 1}.`];
    const m = d.meta || {};
    const meta = [m.title && `título "${m.title}"`, m.author && `autor "${m.author}"`, m.subject && `assunto "${m.subject}"`, m.keywords && `palavras-chave "${m.keywords}"`].filter(Boolean);
    if (meta.length) lines.push(`Metadados: ${meta.join(', ')}.`);
    const sz = ctx.pageSize(0);
    lines.push(`Tamanho da página 1: ${r1(sz.w)} x ${r1(sz.h)} pt (x vai da esquerda para a direita, y de cima para baixo).`);
    const ol = await outline();
    if (ol.length) lines.push(`Marcadores:\n${ol.map((o) => `${'  '.repeat(o.depth)}- ${o.title}${o.page ? ` (p. ${o.page})` : ''}`).join('\n')}`);
    else lines.push('Marcadores: nenhum.');
    const fl = await fieldList();
    lines.push(fl.length ? `Campos de formulário (${fl.length}):\n${fl.map(fieldLine).join('\n')}` : 'Campos de formulário: nenhum.');
    const an = await annotLines(1, total());
    lines.push(`Anotações existentes: ${an.length}${an.length ? ' (use list_annotations para os detalhes)' : ''}.`);
    const empty = [];
    for (let i = 0; i < Math.min(total(), 80); i++) { if (!(await ctx.pageText(i)).length) empty.push(i + 1); }
    if (empty.length) lines.push(`Páginas sem texto selecionável (provavelmente imagens/escaneadas): ${empty.join(', ')}${total() > 80 ? ' (só as 80 primeiras foram verificadas)' : ''}.`);
    return lines.join('\n');
  }

  // ---------- ferramentas ----------
  const place = (i, x, y, w = 0, h = 0) => {
    const s = ctx.pageSize(i);
    return [Math.max(0, Math.min(s.w - Math.max(w, 1), x)), Math.max(0, Math.min(s.h - Math.max(h, 1), y))];
  };
  async function markup({ page, text, occurrence = 1, color, comment, style = 'highlight', case_sensitive }) {
    const i = pageIdx(page);
    if (!String(text || '').trim()) throw new Error('Informe o texto exato do trecho (text).');
    const all = await findOn(i, text, !!case_sensitive);
    if (!all.length) throw new Error(`O texto "${String(text).slice(0, 60)}" não aparece na página ${page}. Use read_pages ou search_text para copiar o trecho exatamente como está no PDF.`);
    const m = all[Math.max(0, Math.min(all.length - 1, (occurrence | 0) - 1))];
    const type = ['highlight', 'underline', 'strike', 'squiggly'].includes(style) ? style : 'highlight';
    const st = ctx.annot?.styleOf?.(type) || {};
    const o = newObj(type, { rects: m.rects, color: colorOf(color, st.color || (type === 'highlight' ? '#ffd400' : '#e5383b')), opacity: st.opacity ?? 1, text: m.text });
    if (comment) o.comment = String(comment);
    ctx.addObj(i, o, { label: comment ? 'Claude: realce com comentário' : `Claude: ${TYPE_NAME[type]}`, select: false });
    return { content: `${type === 'highlight' ? 'Realce' : TYPE_NAME[type]} criado na p. ${page} (id ${o.id}) sobre "${m.text.slice(0, 80)}"${all.length > 1 ? `. Atenção: o texto aparece ${all.length} vezes nessa página; marquei a ocorrência ${Math.max(1, Math.min(all.length, occurrence | 0))}` : ''}.`, summary: `p. ${page}: ${m.text.slice(0, 50)}` };
  }
  const tools = {
    read_document: {
      label: () => 'Lendo a estrutura do PDF',
      run: async () => { need(); return { content: await describe(), summary: `${total()} página(s)` }; },
    },
    read_pages: {
      label: (i) => (i.from ? `Lendo a p. ${i.from}${i.to && i.to !== i.from ? `–${i.to}` : ''}` : 'Lendo o PDF'),
      run: async ({ from, to }) => {
        const [a, b] = range(from, to);
        const parts = [];
        let used = 0;
        let last = a - 1;
        for (let n = a; n <= b; n++) {
          const t = await pageText(n - 1);
          const block = `=== Página ${n} ===\n${t || '(sem texto selecionável)'}`;
          if (used + block.length > MAX_READ && parts.length) { parts.push(`[Truncado: o limite desta leitura foi atingido na página ${n - 1}. Continue com read_pages from=${n}${to ? ` to=${b}` : ''}.]`); break; }
          parts.push(used + block.length > MAX_READ ? `${block.slice(0, MAX_READ)}\n[…página truncada]` : block);
          used += block.length;
          last = n;
        }
        return { content: parts.join('\n\n'), summary: `p. ${a}${last > a ? `–${last}` : ''}` };
      },
    },
    search_text: {
      label: (i) => `Procurando "${String(i.query || '').slice(0, 40)}"`,
      run: async ({ query, case_sensitive, max_results = 40 }) => {
        need();
        if (!String(query || '').trim()) throw new Error('Informe o texto a procurar (query).');
        const lim = Math.max(1, Math.min(100, max_results | 0 || 40));
        const hits = [];
        let count = 0;
        for (let i = 0; i < total(); i++) {
          const f = await findOn(i, query, !!case_sensitive);
          count += f.length;
          for (const m of f) if (hits.length < lim) hits.push(`p. ${i + 1}: "${m.snippet}" rects=${JSON.stringify(m.rects.map((r) => [r.x, r.y, r.w, r.h]))}`);
        }
        if (!count) return { content: `Nenhum resultado para "${query}".`, summary: 'nenhum resultado' };
        return { content: `${count} resultado(s) para "${query}"${count > hits.length ? ` (mostrando ${hits.length})` : ''}. Os rects são [x, y, largura, altura] em pontos:\n${hits.join('\n')}`, summary: `${count} resultado(s)` };
      },
    },
    list_annotations: {
      label: (i) => (i.page ? `Listando anotações da p. ${i.page}` : 'Listando as anotações'),
      run: async ({ page }) => {
        const [a, b] = page ? (pageIdx(page), [page, page]) : range();
        const lines = await annotLines(a, b);
        return { content: lines.length ? `${lines.length} anotação(ões):\n${lines.slice(0, 250).join('\n')}${lines.length > 250 ? '\n…' : ''}` : 'Nenhuma anotação.', summary: `${lines.length} anotação(ões)` };
      },
    },
    add_highlight: {
      write: true,
      label: (i) => `${{ underline: 'Sublinhando', strike: 'Riscando', squiggly: 'Marcando' }[i.style] || 'Realçando'} na p. ${i.page}: "${String(i.text || '').slice(0, 36)}"`,
      run: markup,
    },
    add_note: {
      write: true,
      label: (i) => `Adicionando nota na p. ${i.page}`,
      run: async ({ page, text, x, y, near_text, color }) => {
        const i = pageIdx(page);
        if (!String(text || '').trim()) throw new Error('Informe o texto da nota (text).');
        let nx = x; let ny = y;
        if (near_text) {
          const m = (await findOn(i, near_text))[0];
          if (!m) throw new Error(`O texto "${String(near_text).slice(0, 60)}" não aparece na página ${page}.`);
          const r = m.rects[0];
          nx = r.x + r.w + 3; ny = r.y;
        }
        if (typeof nx !== 'number' || typeof ny !== 'number') { nx = nx ?? ctx.pageSize(i).w - 40; ny = ny ?? 40; }
        [nx, ny] = place(i, nx, ny, 20, 20);
        const o = newObj('note', { x: r1(nx), y: r1(ny), text: String(text), color: colorOf(color, ctx.annot?.styleOf?.('note')?.color || '#ffd400') });
        ctx.addObj(i, o, { label: 'Claude: nota', select: false });
        return { content: `Nota criada na p. ${page} (id ${o.id}).`, summary: String(text).slice(0, 60) };
      },
    },
    add_text: {
      write: true,
      label: (i) => `Escrevendo texto na p. ${i.page}`,
      run: async ({ page, text, x, y, near_text, size = 12, color, width, bold }) => {
        const i = pageIdx(page);
        if (!String(text || '').trim()) throw new Error('Informe o texto (text).');
        const sz = Math.max(6, Math.min(72, +size || 12));
        let nx = x; let ny = y;
        if (near_text) {
          const m = (await findOn(i, near_text))[0];
          if (!m) throw new Error(`O texto "${String(near_text).slice(0, 60)}" não aparece na página ${page}.`);
          const r = m.rects[m.rects.length - 1];
          nx = r.x + r.w + 6; ny = r.y;
        }
        if (typeof nx !== 'number' || typeof ny !== 'number') throw new Error('Informe a posição (x, y em pontos) ou near_text.');
        const ps = ctx.pageSize(i);
        const longest = Math.max(...String(text).split('\n').map((l) => l.length));
        const w = Math.max(20, Math.min(ps.w - nx - 8, +width || Math.max(40, longest * sz * 0.55 + 8), 480));
        const lines = String(text).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * sz * 0.55) / Math.max(20, w - 4))), 0);
        const h = lines * sz * 1.2 + 4;
        [nx, ny] = place(i, nx, ny, w, h);
        const o = newObj('text', { x: r1(nx), y: r1(ny), w: r1(w), h: r1(h), text: String(text), font: 'Helvetica', size: sz, color: colorOf(color, '#000000'), bold: !!bold, italic: false, underline: false, align: 'left', lineHeight: 1.2, bg: null });
        ctx.addObj(i, o, { label: 'Claude: texto', select: false });
        return { content: `Texto adicionado na p. ${page} em (${r1(nx)}, ${r1(ny)}) (id ${o.id}).`, summary: String(text).slice(0, 60) };
      },
    },
    fill_form_field: {
      write: true,
      label: (i) => `Preenchendo o campo "${String(i.name || '').slice(0, 40)}"`,
      run: async ({ name, value }) => {
        need();
        const list = await fieldList();
        if (!list.length) throw new Error('Este PDF não tem campos de formulário. Use add_text para escrever sobre o documento.');
        const q = String(name || '').trim().toLowerCase();
        let f = list.find((x) => x.name === name) || list.find((x) => x.name.toLowerCase() === q);
        if (!f) { const part = list.filter((x) => x.name.toLowerCase().includes(q)); if (part.length === 1) [f] = part; else if (part.length > 1) throw new Error(`O nome "${name}" é ambíguo: ${part.map((x) => x.name).join(', ')}.`); }
        if (!f) throw new Error(`Não existe o campo "${name}". Campos: ${list.map((x) => x.name).join(', ')}.`);
        if (f.readOnly) throw new Error(`O campo "${f.name}" é somente leitura (${f.type}).`);
        let v;
        if (f.type === 'checkbox') v = typeof value === 'boolean' ? value : /^(true|sim|s|1|on|yes|x|marcado)$/i.test(String(value).trim());
        else if (f.type === 'radiobutton') {
          v = f.options.find((o) => String(o).toLowerCase() === String(value).toLowerCase());
          if (v === undefined) throw new Error(`Opção inválida para "${f.name}". Opções: ${f.options.join(', ') || '(desconhecidas)'}.`);
        } else if (f.type === 'combobox' || f.type === 'listbox') {
          const wanted = (Array.isArray(value) ? value : [value]).map(String);
          v = wanted.map((w) => f.options.find((o) => String(o).toLowerCase() === w.toLowerCase()) ?? w);
          if (f.options.length && f.type === 'listbox' && v.some((w) => !f.options.includes(w))) throw new Error(`Opção inválida para "${f.name}". Opções: ${f.options.join(', ')}.`);
        } else v = String(value ?? '');
        await Promise.all(D().pages.map((_, i) => ctx.ensureImported(i)));
        D().fields[f.name] = v;
        await ctx.applyFields();
        ctx.emit('fields-restored', {});
        ctx.emit('change', { kind: 'fields' });
        ctx.commit(`Claude: preencher "${f.name}"`);
        return { content: `Campo "${f.name}" = ${JSON.stringify(v)}.`, summary: `${f.name} = ${Array.isArray(v) ? v.join(', ') : v}` };
      },
    },
    add_stamp: {
      write: true,
      label: (i) => `Carimbando "${i.label}" na p. ${i.page}`,
      run: async ({ page, label, x, y, color, sub }) => {
        const i = pageIdx(page);
        const lab = String(label || '').trim().toUpperCase();
        if (!lab) throw new Error('Informe o texto do carimbo (label), ex.: APROVADO.');
        const ps = ctx.pageSize(i);
        const w = Math.max(110, Math.min(ps.w - 20, lab.length * 15 + 36)); const h = sub ? 52 : 40;
        const [nx, ny] = place(i, typeof x === 'number' ? x : ps.w - w - 24, typeof y === 'number' ? y : 24, w, h);
        const o = newObj('stamp', { x: r1(nx), y: r1(ny), w: w, h, label: lab, color: colorOf(color, STAMP_COLORS[lab] || '#A4133C'), ...(sub ? { sub: String(sub) } : {}) });
        ctx.addObj(i, o, { label: 'Claude: carimbo', select: false });
        return { content: `Carimbo "${lab}" na p. ${page} (id ${o.id}).`, summary: lab };
      },
    },
    go_to_page: {
      label: (i) => `Mostrando a p. ${i.page}`,
      run: ({ page }) => { const i = pageIdx(page); ctx.goTo(i); return { content: `Mostrando a página ${page}.` }; },
    },
  };

  function context() {
    if (!ctx.S.loaded || !total()) return 'Nenhum PDF aberto.';
    const lines = [`PDF "${D().name}": ${total()} página(s). Página atual: p. ${ctx.S.cur + 1}.`];
    let ts = null;
    try { ts = ctx.getTextSelection(); } catch { ts = null; }
    if (ts?.length) {
      const txt = ts.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
      if (txt) lines.push(`Seleção do usuário (p. ${ts[0].page + 1}): "${txt.slice(0, 600)}"`, 'Quando o pedido falar de "isto" ou "a seleção", trate esse trecho.');
    }
    const sel = ctx.selection?.();
    if (sel?.objs?.length) lines.push(`Objeto selecionado na p. ${sel.page + 1}: ${sel.objs.map((o) => `[${o.id}] ${TYPE_NAME[o.type] || o.type}`).join(', ')}`);
    return lines.join('\n');
  }

  // ---------- Claude Code: documento.json -> edicoes.json ----------
  let before = null;
  const code = {
    before: async () => {
      need();
      ctx.endEdit?.();
      const pages = [];
      let used = 0;
      let cut = null;
      for (let i = 0; i < total(); i++) {
        const t = await pageText(i);
        if (used + t.length > 300000) { cut = i; break; }
        used += t.length;
        pages.push({ pagina: i + 1, texto: t });
      }
      const fl = await fieldList();
      const ann = await annotLines(1, total());
      const data = {
        nome: D().name, paginas_total: total(), pagina_atual: ctx.S.cur + 1, metadados: D().meta || {},
        tamanho_pagina_pt: (() => { const s = ctx.pageSize(0); return { largura: r1(s.w), altura: r1(s.h) }; })(),
        marcadores: (await outline()).map((o) => ({ titulo: o.title, pagina: o.page })),
        ...(cut !== null ? { aviso: `Texto incluído só até a página ${cut}; as demais foram omitidas por tamanho.` } : {}),
        paginas: pages,
        anotacoes: ann,
        campos: fl.map((f) => ({ nome: f.name, tipo: f.type, valor: f.value, opcoes: f.options, somente_leitura: f.readOnly })),
      };
      before = { undo: ctx.history().undo.length };
      return { json: JSON.stringify(data, null, 1) };
    },
    after: async (r) => {
      if (!r.edicoes || !before) return null;
      let next;
      try { next = JSON.parse(r.edicoes); } catch { throw new Error('O Claude Code deixou o edicoes.json inválido; nada foi aplicado.'); }
      const list = Array.isArray(next) ? next : next?.edicoes;
      if (!Array.isArray(list) || !list.length) return null;
      const mark = before.undo;
      let edits = 0;
      const fails = [];
      for (const e of list) {
        const t = tools[e?.acao || e?.action];
        if (!t || !t.write) { fails.push(`ação desconhecida: ${e?.acao || e?.action}`); continue; }
        try { const res = await t.run(e); if (!res.error) edits++; } catch (x) { fails.push(x.message); }
      }
      if (fails.length) ctx.toast(`${fails.length} edição(ões) do Claude não puderam ser aplicadas: ${fails[0]}`);
      if (!edits) return null;
      return { edits, restore: () => { while (ctx.history().undo.length > mark && ctx.undo()); } };
    },
  };

  const SUM = 'Leia o PDF inteiro e faça um resumo em tópicos curtos, citando as páginas, por exemplo (p. 3). Não edite nada.';
  const panel = createClaudePanel({
    mode: 'pdf',
    mount,
    tools,
    context,
    hasSelection: () => { try { return !!ctx.getTextSelection(); } catch { return false; } },
    checkpoint: () => { const n = ctx.history().undo.length; return () => { while (ctx.history().undo.length > n && ctx.undo()); }; },
    code,
    quick: [
      { label: 'Resumir este PDF', prompt: SUM },
      { label: 'Prazos e valores', prompt: 'Quais são os prazos e valores citados neste PDF? Liste cada um com a página, por exemplo (p. 3). Não edite nada.' },
      { label: 'Realçar o importante', prompt: 'Leia o PDF e realce em amarelo os trechos mais importantes (cláusulas, prazos, valores, obrigações). No fim, liste o que foi realçado, com as páginas.' },
      { label: 'Explicar a seleção', selection: true, prompt: 'Explique em linguagem simples o trecho que selecionei e diga em que página ele está.' },
      { label: 'Preencher formulário', prompt: 'Preencha o formulário com: ' },
    ],
    welcome: [
      { title: 'Resumir este PDF', text: 'Os pontos principais, com as páginas', prompt: SUM },
      { title: 'Prazos e valores', text: 'Datas, quantias e obrigações do documento', prompt: 'Quais são os prazos e valores citados neste PDF? Liste cada um com a página, por exemplo (p. 3). Não edite nada.' },
      { title: 'Realçar as cláusulas importantes', text: 'Marca os trechos-chave direto no PDF', prompt: 'Leia o PDF e realce em amarelo as cláusulas e os trechos mais importantes. No fim, liste o que foi realçado, com as páginas.' },
      { title: 'Preencher o formulário', text: 'Diga os dados e eu preencho os campos', prompt: 'Preencha o formulário com: ' },
    ],
  });
  return panel;
}
