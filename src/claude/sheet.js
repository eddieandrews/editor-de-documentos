// Claude no modo Planilhas: lê e escreve células (fórmulas em português), formata, classifica,
// insere linhas, cria gráficos e acha/corrige erros de fórmula. Cada edição pode ser desfeita.
import { createClaudePanel } from './panel.js';
import { parseRange, rangeText, addr, colIndex, editText, formatValue, errorText } from '../sheet/lang.js';

// S: { book, grid, act, changed, charts, switchSheet, restoreModel, name }
export function initClaudeSheet(S, mount) {
  const { book, grid } = S;
  const sheetIdx = (name) => {
    if (!name) return book.active;
    const i = book.sheets.findIndex((s) => s.name.toLowerCase() === String(name).toLowerCase());
    if (i < 0) throw new Error(`Não existe a planilha "${name}". Planilhas: ${book.sheets.map((s) => s.name).join(', ')}.`);
    return i;
  };
  const show = (i) => { if (i !== book.active) S.switchSheet(i); };
  const rng = (t) => { const g = parseRange(String(t || '').replace(/\$/g, '').replace(/^.*!/, '')); if (!g) throw new Error(`Intervalo inválido: "${t}". Use algo como A1:D10.`); return g; };
  const usedRange = (i) => { const u = book.used(i); return u.rows && u.cols ? { r1: 0, c1: 0, r2: u.rows - 1, c2: u.cols - 1 } : null; };
  const isErr = (v) => v && typeof v === 'object';
  const cellInfo = (r, c, i) => {
    const sh = book.sheets[i];
    const raw = book.raw(r, c, i);
    if (raw === null || raw === undefined || raw === '') return null;
    const v = book.value(r, c, i);
    const fmt = sh.styles.get(`${r},${c}`)?.fmt;
    const shown = isErr(v) ? errorText(v) : formatValue(v, fmt);
    const formula = typeof raw === 'string' && raw.startsWith('=') ? editText(raw) : null;
    return { a: addr(r, c), shown, formula };
  };
  const line = (x) => `${x.a} | ${x.shown}${x.formula ? ` | ${x.formula}` : ''}`;
  const sheetsSummary = () => book.sheets.map((s, i) => { const u = usedRange(i); return `${s.name}${i === book.active ? ' (ativa)' : ''}: ${u ? rangeText(u) : 'vazia'}`; }).join('; ');
  function errorsList(limit = 200) {
    const out = [];
    book.sheets.forEach((s, i) => {
      const u = usedRange(i);
      if (!u) return;
      for (let r = u.r1; r <= u.r2 && out.length < limit; r++) for (let c = u.c1; c <= u.c2 && out.length < limit; c++) {
        const v = book.value(r, c, i);
        if (isErr(v)) { const raw = book.raw(r, c, i); out.push({ sheet: s.name, a: addr(r, c), err: errorText(v), formula: typeof raw === 'string' && raw.startsWith('=') ? editText(raw) : '(valor)', why: v.message || '' }); }
      }
    });
    return out;
  }

  const tools = {
    read_sheet: {
      label: (i) => `Lendo ${i.range || 'a planilha'}${i.sheet ? ` de ${i.sheet}` : ''}`,
      run: ({ sheet, range }) => {
        const i = sheetIdx(sheet);
        const g = range ? rng(range) : usedRange(i);
        if (!g) return { content: `A planilha "${book.sheets[i].name}" está vazia. Planilhas: ${sheetsSummary()}.`, summary: 'vazia' };
        const lines = [];
        let n = 0;
        let cut = null;
        for (let r = g.r1; r <= g.r2 && !cut; r++) for (let c = g.c1; c <= g.c2; c++) {
          const x = cellInfo(r, c, i);
          if (!x) continue;
          if (++n > 3000) { cut = addr(r, c); break; }
          lines.push(line(x));
        }
        return {
          content: `Planilhas: ${sheetsSummary()}\nPlanilha "${book.sheets[i].name}", intervalo ${rangeText(g)} — formato: célula | valor exibido | fórmula\n${lines.join('\n') || '(sem conteúdo)'}${cut ? `\n… (parou em ${cut}; leia o resto com um range menor)` : ''}`,
          summary: `${Math.min(n, 3000)} células`,
        };
      },
    },
    find_errors: {
      label: () => 'Procurando erros de fórmula',
      run: () => {
        const list = errorsList();
        return { content: list.length ? list.map((e) => `${e.sheet}!${e.a} ${e.err} | ${e.formula}${e.why ? ` | (${e.why})` : ''}`).join('\n') : 'Nenhuma célula com erro.', summary: list.length ? `${list.length} erro(s)` : 'Nenhum erro' };
      },
    },
    write_cells: {
      write: true,
      label: (i) => `Escrevendo a partir de ${i.start}${i.sheet ? ` em ${i.sheet}` : ''}`,
      preview: (i) => (i.values || []).map((row) => row.join('\t')).join('\n'),
      run: ({ sheet, start, values }) => {
        const i = sheetIdx(sheet);
        const g = rng(start);
        show(i);
        S.act(() => values.forEach((row, dr) => row.forEach((v, dc) => book.input(g.r1 + dr, g.c1 + dc, String(v ?? '')))));
        // resultado das células escritas (para conferir se ainda há erro)
        const res = [];
        values.forEach((row, dr) => row.forEach((_, dc) => { const x = cellInfo(g.r1 + dr, g.c1 + dc, i); if (x && res.length < 60) res.push(line(x)); }));
        const errs = values.flatMap((row, dr) => row.map((_, dc) => book.value(g.r1 + dr, g.c1 + dc, i))).filter(isErr).length;
        const h = values.length; const w = Math.max(...values.map((r) => r.length));
        grid.select(g.r1, g.c1, g.r1 + h - 1, g.c1 + w - 1, g.r1, g.c1);
        return { content: `Escrito em ${rangeText({ r1: g.r1, c1: g.c1, r2: g.r1 + h - 1, c2: g.c1 + w - 1 })}.${errs ? ` Atenção: ${errs} célula(s) ainda com erro.` : ''}\n${res.join('\n')}`, summary: `${rangeText({ r1: g.r1, c1: g.c1, r2: g.r1 + h - 1, c2: g.c1 + w - 1 })}${errs ? ` · ${errs} erro(s)` : ''}` };
      },
    },
    format_cells: {
      write: true,
      label: (i) => `Formatando ${i.range}`,
      run: ({ sheet, range, bold, italic, fill, color, number_format: fmt, align, wrap }) => {
        const i = sheetIdx(sheet);
        const g = rng(range);
        show(i);
        const patch = {};
        if (bold !== undefined) patch.b = bold || undefined;
        if (italic !== undefined) patch.i = italic || undefined;
        if (fill) patch.fill = fill === 'none' ? undefined : fill;
        if (color) patch.color = color;
        if (fmt) patch.fmt = fmt === 'General' ? undefined : fmt;
        if (align) patch.h = ['left', 'center', 'right'].includes(align) ? align : undefined;
        if (wrap !== undefined) patch.wrap = wrap || undefined;
        S.act(() => { for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) book.setStyle(r, c, patch); });
        return { content: `Formatado ${rangeText(g)}.`, summary: rangeText(g) };
      },
    },
    sort_range: {
      write: true,
      label: (i) => `Classificando ${i.range} pela coluna ${i.column}`,
      run: ({ sheet, range, column, ascending = true, header = false }) => {
        const i = sheetIdx(sheet);
        const g = rng(range);
        const c = colIndex(String(column).replace(/[^A-Za-z]/g, ''));
        if (c < g.c1 || c > g.c2) throw new Error('A coluna de classificação precisa estar dentro do intervalo.');
        show(i);
        S.act(() => book.sort(g, c, ascending, header));
        return { content: `Classificado ${rangeText(g)} pela coluna ${column} (${ascending ? 'crescente' : 'decrescente'}).`, summary: ascending ? 'crescente' : 'decrescente' };
      },
    },
    insert_rows: {
      write: true,
      label: (i) => (i.count < 0 ? `Excluindo ${-i.count} linha(s) a partir da ${i.row}` : `Inserindo ${i.count} linha(s) antes da ${i.row}`),
      run: ({ sheet, row, count }) => {
        const i = sheetIdx(sheet);
        if (row < 1 || !count) throw new Error('Linha ou quantidade inválida.');
        show(i);
        S.act(() => (count > 0 ? book.insertRows(row - 1, count) : book.deleteRows(row - 1, -count)));
        return { content: count > 0 ? `${count} linha(s) inserida(s) antes da linha ${row}.` : `${-count} linha(s) excluída(s) a partir da linha ${row}.` };
      },
    },
    add_chart: {
      write: true,
      label: (i) => `Criando gráfico (${i.type}) de ${i.range}`,
      run: ({ sheet, range, type, title }) => {
        const i = sheetIdx(sheet);
        const g = rng(range);
        if (!['column', 'bar', 'line', 'pie', 'doughnut', 'area', 'scatter'].includes(type)) throw new Error('Tipo de gráfico inválido.');
        show(i);
        S.act(() => { const d = S.charts.add(type, rangeText(g)); if (title) d.title = title; });
        return { content: `Gráfico criado com os dados de ${rangeText(g)}.` };
      },
    },
    select_range: {
      label: (i) => `Mostrando ${i.range}`,
      run: ({ sheet, range }) => { const i = sheetIdx(sheet); const g = rng(range); show(i); grid.select(g.r1, g.c1, g.r2, g.c2, g.r1, g.c1); return { content: 'Selecionado.' }; },
    },
  };

  function context() {
    const s = grid.sel;
    const g = grid.selRange();
    const lines = [`Pasta de trabalho "${S.name()}" — planilhas: ${sheetsSummary()}.`];
    const errs = errorsList(500).length;
    if (errs) lines.push(`Há ${errs} célula(s) com erro de fórmula na pasta de trabalho.`);
    const a = cellInfo(s.ar, s.ac, book.active);
    lines.push(`Célula ativa: ${addr(s.ar, s.ac)}${a ? ` = ${a.shown}${a.formula ? ` (fórmula ${a.formula})` : ''}` : ' (vazia)'}.`);
    if (g.r1 !== g.r2 || g.c1 !== g.c2) {
      const cells = [];
      const r2 = Math.min(g.r2, g.r1 + 60); const c2 = Math.min(g.c2, g.c1 + 30);
      for (let r = g.r1; r <= r2 && cells.length < 120; r++) for (let c = g.c1; c <= c2 && cells.length < 120; c++) { const x = cellInfo(r, c, book.active); if (x) cells.push(line(x)); }
      lines.push(`Seleção do usuário: ${rangeText(g)}\n${cells.join('\n')}`);
      lines.push('Quando o pedido falar de "isto" ou "a seleção", trate essas células.');
    }
    return lines.join('\n');
  }

  // motor Claude Code: a pasta de trabalho vai como planilha.json e volta editada
  let before = null;
  const code = {
    before: () => {
      const data = { planilhas: {}, erros: errorsList(300).map((e) => `${e.sheet}!${e.a} ${e.err} ${e.formula}`) };
      let n = 0;
      book.sheets.forEach((s, i) => {
        const u = usedRange(i);
        const m = {};
        if (u) for (let r = u.r1; r <= u.r2 && n < 20000; r++) for (let c = u.c1; c <= u.c2 && n < 20000; c++) { const raw = book.raw(r, c, i); if (raw === null || raw === undefined || raw === '') continue; m[addr(r, c)] = editText(raw, s.styles.get(`${r},${c}`)?.fmt); n++; }
        data.planilhas[s.name] = m;
      });
      before = data;
      return { json: JSON.stringify(data, null, 1) };
    },
    after: (r) => {
      if (!r.json || !before) return null;
      let next;
      try { next = JSON.parse(r.json); } catch { throw new Error('O Claude Code deixou o planilha.json inválido; nada foi aplicado.'); }
      const snap = book.toModel();
      let edits = 0;
      const cur = book.active;
      S.act(() => {
        for (const [name, cells] of Object.entries(next.planilhas || {})) {
          const i = book.sheets.findIndex((s) => s.name === name);
          if (i < 0) continue;
          const old = before.planilhas[name] || {};
          book.active = i;
          for (const a of new Set([...Object.keys(old), ...Object.keys(cells)])) {
            const v = cells[a] ?? '';
            if (String(old[a] ?? '') === String(v)) continue;
            const g = parseRange(a);
            if (!g) continue;
            book.input(g.r1, g.c1, String(v));
            edits++;
          }
        }
        book.active = cur;
      });
      if (!edits) return null;
      return { edits, restore: () => S.restoreModel(snap) };
    },
  };

  const panel = createClaudePanel({
    mode: 'sheet',
    mount,
    tools,
    context,
    hasSelection: () => { const g = grid.selRange(); return g.r1 !== g.r2 || g.c1 !== g.c2; },
    checkpoint: () => { const snap = book.toModel(); return () => S.restoreModel(snap); },
    code,
    quick: [
      { label: 'Corrigir erros', prompt: 'Encontre todas as células com erro de fórmula nesta pasta de trabalho, descubra a causa de cada uma e corrija as fórmulas. No fim, liste o que estava errado e o que mudou.' },
      { label: 'Explicar fórmula', prompt: 'Explique em português simples o que faz a fórmula da célula ativa (ou das células selecionadas), passo a passo. Não edite nada.' },
      { label: 'Analisar dados', selection: true, prompt: 'Analise os dados selecionados: totais, médias, máximos/mínimos, tendências e algo que chame atenção. Não edite nada.' },
      { label: 'Criar gráfico', selection: true, prompt: 'Crie o gráfico mais adequado para os dados selecionados, com um título claro.' },
      { label: 'Formatar tabela', selection: true, prompt: 'Formate os dados selecionados como uma tabela bem legível: cabeçalho em negrito com fundo, formatos de número adequados em cada coluna (moeda, porcentagem, data) e alinhamentos.' },
    ],
    welcome: [
      { title: 'Corrigir os erros das fórmulas', text: '#DIV/0!, #NOME?, #REF!, #DESPEJAR! e outros', prompt: 'Encontre todas as células com erro de fórmula nesta pasta de trabalho, descubra a causa de cada uma e corrija as fórmulas. No fim, liste o que estava errado e o que mudou.' },
      { title: 'Criar uma fórmula', text: 'Descreva o que quer calcular e o Claude escreve', prompt: 'Crie na célula ativa uma fórmula que: ' },
      { title: 'Explicar a planilha', text: 'O que cada parte calcula e de onde vêm os números', prompt: 'Leia a planilha e explique de forma simples como ela está organizada e o que as fórmulas calculam. Não edite nada.' },
      { title: 'Resumir os dados', text: 'Totais, médias e destaques', prompt: 'Leia os dados da planilha ativa e faça um resumo com totais, médias e os destaques mais importantes. Não edite nada.' },
    ],
  });
  return panel;
}
