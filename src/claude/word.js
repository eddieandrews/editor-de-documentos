// Claude no modo Documentos: ferramentas que leem e editam o documento do TipTap.
import { DOMSerializer } from '@tiptap/pm/model';
import { createClaudePanel, markdown } from './panel.js';

const STYLE_NAMES = { title: 'Título', subtitle: 'Subtítulo', quote: 'Citação', intenseQuote: 'Citação Intensa', noSpacing: 'Sem Espaçamento' };

export function initClaudeWord({ app, mount }) {
  const ed = () => app.editor;
  let saved = null; // seleção no momento do pedido: { from, to, text, doc }

  // ---------- blocos ----------
  function blocks() {
    const out = [];
    ed().state.doc.forEach((node, offset) => out.push({ node, from: offset, to: offset + node.nodeSize }));
    return out;
  }
  function label(node) {
    const t = node.type.name;
    if (t === 'heading') return `Título ${node.attrs.level}`;
    if (t === 'paragraph') return STYLE_NAMES[node.attrs.pstyle] || 'Normal';
    return { bulletList: 'Lista com marcadores', orderedList: 'Lista numerada', taskList: 'Lista de tarefas', table: 'Tabela', blockquote: 'Citação', codeBlock: 'Código', horizontalRule: 'Linha horizontal', pageBreak: 'Quebra de página' }[t] || t;
  }
  function plain(node) {
    const t = node.type.name;
    if (t === 'bulletList' || t === 'orderedList' || t === 'taskList') {
      const items = [];
      node.forEach((li, _o, i) => items.push(`${t === 'orderedList' ? `${i + 1}.` : '•'} ${li.textContent}`));
      return items.join('\n    ');
    }
    if (t === 'table') {
      const rows = [];
      node.forEach((row) => { const cells = []; row.forEach((c) => cells.push(c.textContent)); rows.push(`| ${cells.join(' | ')} |`); });
      return rows.join('\n    ');
    }
    let img = 0;
    node.descendants((n) => { if (n.type.name === 'image') img++; });
    return node.textContent + (img ? ` [${img} imagem(ns)]` : '');
  }
  function html(node) {
    const div = document.createElement('div');
    div.appendChild(DOMSerializer.fromSchema(ed().schema).serializeNode(node));
    // imagens embutidas são enormes em base64: troca por um marcador
    div.querySelectorAll('img').forEach((im) => { if (/^data:/.test(im.getAttribute('src') || '')) im.setAttribute('src', '(imagem do documento)'); });
    return div.innerHTML;
  }
  const check = (list, n, name) => {
    if (n < 1 || n > list.length) throw new Error(`${name} = ${n} fora do intervalo (o documento tem ${list.length} blocos).`);
  };
  const cleanHtml = (h) => String(h).replace(/<img[^>]*src="\(imagem do documento\)"[^>]*>/g, '');
  const stats = () => `O documento agora tem ${blocks().length} blocos.`;
  const range = (a, b) => (a === b ? `bloco ${a}` : `blocos ${a}–${b}`);
  const preview = (h) => cleanHtml(h).replace(/<\/(p|h\d|li|tr|blockquote)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

  const tools = {
    read_document: {
      label: (i) => (i.from || i.to ? `Lendo ${range(i.from || 1, i.to || blocks().length)}` : 'Lendo o documento'),
      run: ({ from, to, html: asHtml }) => {
        const list = blocks();
        const a = Math.max(1, from || 1);
        const b = Math.min(list.length, to || list.length);
        const lines = [];
        let size = 0;
        for (let i = a; i <= b; i++) {
          const { node } = list[i - 1];
          const line = asHtml ? `[${i}] ${html(node)}` : `[${i}] (${label(node)}) ${plain(node)}`;
          size += line.length;
          if (size > 80000) { lines.push(`… (parou no bloco ${i - 1}; leia o resto com from=${i})`); break; }
          lines.push(line);
        }
        return { content: `Documento "${app.name}" — ${list.length} blocos.\n${lines.join('\n')}`, summary: `${b - a + 1} de ${list.length} blocos` };
      },
    },
    replace_blocks: {
      write: true,
      label: (i) => `Reescrevendo ${range(i.from, i.to)}`,
      preview: (i) => preview(i.html),
      run: ({ from, to, html: h }) => {
        const list = blocks();
        check(list, from, 'from'); check(list, to, 'to');
        if (to < from) throw new Error('to precisa ser maior ou igual a from.');
        ed().chain().insertContentAt({ from: list[from - 1].from, to: list[to - 1].to }, cleanHtml(h), { updateSelection: false }).run();
        return { content: `Blocos ${from}-${to} substituídos. ${stats()}`, summary: preview(h).slice(0, 140) };
      },
    },
    insert_blocks: {
      write: true,
      label: (i) => (i.after === 0 ? 'Inserindo no início' : `Inserindo depois do bloco ${i.after}`),
      preview: (i) => preview(i.html),
      run: ({ after, html: h }) => {
        const list = blocks();
        if (after !== 0) check(list, after, 'after');
        ed().chain().insertContentAt(after === 0 ? 0 : list[after - 1].to, cleanHtml(h), { updateSelection: false }).run();
        return { content: `Conteúdo inserido. ${stats()}`, summary: preview(h).slice(0, 140) };
      },
    },
    delete_blocks: {
      write: true,
      label: (i) => `Apagando ${range(i.from, i.to)}`,
      preview: (i) => blocks().slice(i.from - 1, i.to).map((b) => plain(b.node)).join('\n'),
      run: ({ from, to }) => {
        const list = blocks();
        check(list, from, 'from'); check(list, to, 'to');
        if (from === 1 && to === list.length) ed().commands.setContent('<p></p>', true);
        else ed().chain().deleteRange({ from: list[from - 1].from, to: list[to - 1].to }).run();
        return { content: `Blocos apagados. ${stats()}` };
      },
    },
    replace_selection: {
      write: true,
      label: () => (saved && saved.text ? 'Substituindo a seleção' : 'Inserindo no cursor'),
      preview: (i) => preview(i.html),
      run: ({ html: h }) => {
        const doc = ed().state.doc;
        let target = saved;
        if (!target) { const { from, to } = ed().state.selection; target = { from, to, text: doc.textBetween(from, to, '\n') }; }
        if (target.doc !== doc && target.text) {
          // o documento mudou desde o pedido: procura o trecho selecionado de novo
          const found = findAll(target.text, true)[0];
          if (!found) throw new Error('O trecho selecionado não foi encontrado (o documento mudou). Use replace_blocks.');
          target = { ...target, ...found };
        } else if (target.doc !== doc) target = { from: ed().state.selection.from, to: ed().state.selection.from };
        ed().chain().insertContentAt({ from: target.from, to: target.to }, cleanHtml(h), { updateSelection: true }).run();
        saved = null;
        return { content: `Seleção substituída. ${stats()}`, summary: preview(h).slice(0, 140) };
      },
    },
    find_replace: {
      write: true,
      label: (i) => `Trocando "${i.find}" por "${i.replace}"`,
      preview: (i) => `${findAll(i.find, i.match_case !== false).length} ocorrência(s)\n"${i.find}" → "${i.replace}"`,
      run: ({ find, replace, match_case: mc = true }) => {
        if (!find) throw new Error('find vazio.');
        const hits = findAll(find, mc);
        if (!hits.length) return { content: 'Nenhuma ocorrência encontrada.', summary: 'Nenhuma ocorrência' };
        const tr = ed().state.tr;
        for (const h of hits.reverse()) tr.insertText(replace, h.from, h.to);
        ed().view.dispatch(tr);
        return { content: `${hits.length} ocorrência(s) trocada(s).`, summary: `${hits.length} troca(s)` };
      },
    },
  };

  // procura texto dentro de cada parágrafo (atravessa trechos com formatações diferentes)
  function findAll(needle, matchCase) {
    const hits = [];
    const n = matchCase ? needle : needle.toLowerCase();
    ed().state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true;
      let text = '';
      const map = [];
      node.forEach((child, off) => {
        const start = pos + 1 + off;
        if (child.isText) { for (let k = 0; k < child.text.length; k++) map.push(start + k); text += child.text; }
        else { map.push(start); text += '￼'; }
      });
      const hay = matchCase ? text : text.toLowerCase();
      for (let i = hay.indexOf(n); i >= 0 && n; i = hay.indexOf(n, i + n.length)) hits.push({ from: map[i], to: map[i + n.length - 1] + 1 });
      return false;
    });
    return hits;
  }

  function context() {
    const { state } = ed();
    const { from, to, empty } = state.selection;
    const list = blocks();
    const idx = (pos) => list.findIndex((b) => pos >= b.from && pos <= b.to) + 1;
    const words = (state.doc.textContent.match(/\S+/g) || []).length;
    const lines = [`Documento: "${app.name}" — ${list.length} blocos, ${words} palavras.`];
    if (app.hfEdit) lines.push('O usuário está editando o cabeçalho/rodapé (as ferramentas editam só o corpo do documento).');
    if (!empty) {
      const text = state.doc.textBetween(from, to, '\n');
      saved = { from, to, text, doc: state.doc };
      lines.push(`Seleção do usuário (blocos ${idx(from)}–${idx(to)}):\n"""\n${text.slice(0, 12000)}${text.length > 12000 ? '\n…(seleção longa, cortada)' : ''}\n"""`);
      lines.push('Quando o pedido se referir a "isto", "o texto" ou "a seleção", trate a seleção acima e use replace_selection.');
    } else {
      saved = { from, to: from, text: '', doc: state.doc };
      lines.push(`Cursor no bloco ${idx(from)}${list[idx(from) - 1] ? ` (${label(list[idx(from) - 1].node)}: "${plain(list[idx(from) - 1].node).slice(0, 200)}")` : ''}.`);
    }
    return lines.join('\n');
  }

  const hasSelection = () => !ed().state.selection.empty;
  const panel = createClaudePanel({
    mode: 'word',
    mount,
    tools,
    context,
    hasSelection,
    checkpoint: () => {
      const snap = ed().getJSON();
      return () => ed().commands.setContent(snap, true);
    },
    insertReply: (raw) => ed().chain().focus().insertContent(markdown(raw)).run(),
    // motor Claude Code: o documento vai como HTML (imagens viram marcadores) e volta editado
    code: (() => {
      let snap = null;
      let images = [];
      return {
        before: () => {
          snap = ed().getJSON();
          images = [];
          const html = ed().getHTML().replace(/<img([^>]*?)src="([^"]+)"/g, (m, pre, src) => { images.push(src); return `<img${pre}src="img:${images.length - 1}"`; });
          return { html };
        },
        after: (r) => {
          if (!r.html || !r.changed?.length) return null;
          const html = r.html.replace(/src="img:(\d+)"/g, (m, i) => `src="${images[+i] || ''}"`);
          const keep = snap;
          ed().commands.setContent(html, true);
          return { restore: () => ed().commands.setContent(keep, true), edits: r.edits || 1 };
        },
      };
    })(),
    quick: [
      { label: 'Melhorar escrita', selection: true, prompt: 'Melhore a escrita do trecho selecionado: mais claro, fluido e correto, mantendo o sentido e o tom. Substitua a seleção.' },
      { label: 'Corrigir', selection: true, prompt: 'Corrija ortografia, gramática e pontuação do trecho selecionado, sem mudar o estilo. Substitua a seleção e liste as correções principais.' },
      { label: 'Resumir', selection: true, prompt: 'Resuma o trecho selecionado em poucas frases (só responda, não edite o documento).' },
      { label: 'Mais formal', selection: true, prompt: 'Reescreva o trecho selecionado num tom mais formal e acadêmico. Substitua a seleção.' },
      { label: 'Encurtar', selection: true, prompt: 'Deixe o trecho selecionado mais curto e direto, sem perder informação importante. Substitua a seleção.' },
      { label: 'Traduzir p/ inglês', selection: true, prompt: 'Traduza o trecho selecionado para o inglês. Substitua a seleção.' },
      { label: 'Revisar documento', prompt: 'Revise o documento inteiro: corrija erros de ortografia, gramática e concordância direto no texto, sem mudar o estilo. No fim, liste as correções feitas.' },
      { label: 'Continuar escrevendo', prompt: 'Continue escrevendo a partir do ponto onde está o cursor, no mesmo tom e estilo, com um ou dois parágrafos. Insira o texto no documento.' },
    ],
    welcome: [
      { title: 'Revisar o documento', text: 'Corrige ortografia e gramática direto no texto', prompt: 'Revise o documento inteiro: corrija erros de ortografia, gramática e concordância direto no texto, sem mudar o estilo. No fim, liste as correções feitas.' },
      { title: 'Escrever um rascunho', text: 'Diga o tema e o Claude escreve com títulos e parágrafos', prompt: 'Escreva no documento um rascunho bem estruturado (título, seções com Título 1/Título 2 e parágrafos) sobre: ' },
      { title: 'Formatar nas normas ABNT', text: 'Títulos, citações e estrutura no padrão acadêmico', prompt: 'Organize a estrutura do documento no padrão ABNT: títulos numerados com os estilos de título, citações longas com o estilo Citação, e me diga o que mais preciso ajustar (margens, fonte, referências).' },
      { title: 'Resumir em tópicos', text: 'Os pontos principais do documento numa lista', prompt: 'Leia o documento e me dê um resumo em tópicos com os pontos principais (não edite o documento).' },
    ],
  });
  app.on?.('selection', () => panel.isOpen && panel.refreshChips());
  return panel;
}
