// Claude no modo LaTeX: ferramentas que leem/editam arquivos do projeto, compilam e leem o log.
import { S, call, projectFiles } from '../latex/state.js';
import { openFile, flushSave, compile, refreshTree, renderTree } from '../latex/project.js';
import { createClaudePanel } from './panel.js';

export function initClaudeLatex({ mount }) {
  let journal = null; // conteúdo original de cada arquivo antes da primeira edição da resposta

  const need = () => { if (!S.root) throw new Error('Nenhum projeto aberto.'); };
  const norm = (p) => String(p).replace(/\\/g, '/').replace(/^\.?\//, '');
  const exists = (p) => S.tree.some((f) => f.type === 'file' && f.path === p);

  async function readText(path) {
    need();
    if (path === S.editor.file) return S.editor.text();
    if (!exists(path)) throw new Error(`Arquivo "${path}" não existe. Use list_files para ver os arquivos.`);
    await flushSave();
    const r = await call('latex:read', { root: S.root, file: path });
    if (r.binary) throw new Error(`"${path}" não é um arquivo de texto.`);
    return r.text;
  }

  // grava um arquivo; se for o aberto no editor, edita pelo editor (mantém o desfazer)
  async function writeText(path, text, range, record = true) {
    need();
    const isNew = !exists(path);
    if (record && journal && !journal.has(path)) journal.set(path, isNew ? null : await readText(path));
    if (path === S.editor.file) {
      const v = S.editor.view;
      const ch = range || { from: 0, to: v.state.doc.length, insert: text };
      v.dispatch({ changes: ch, scrollIntoView: true });
      await flushSave();
    } else {
      await flushSave();
      await call('latex:write', { root: S.root, file: path, text });
      S.editor.replaceIfOpen(path, text);
      if (isNew) await refreshTree();
    }
    document.body.classList.add('pdf-stale');
  }

  // arquivos mudados por fora (Claude Code): atualiza árvore, editor aberto e compila
  async function reloadChanged(paths) {
    await refreshTree();
    for (const p of paths) {
      if (!exists(p)) { S.editor.forget(p); continue; }
      try { const r = await call('latex:read', { root: S.root, file: p }); if (!r.binary) S.editor.replaceIfOpen(p, r.text); } catch { /* ignora */ }
    }
    await flushSave();
    document.body.classList.add('pdf-stale');
    compile();
  }

  const waitCompile = async () => { while (S.compiling) await new Promise((r) => setTimeout(r, 150)); };
  const summarize = () => {
    const errs = S.problems.filter((p) => p.type === 'error');
    const warns = S.problems.filter((p) => p.type === 'warning');
    const fmt = (p) => `- ${p.file || 'documento'}${p.line ? `:${p.line}` : ''}: ${p.message}${p.context ? ` [${p.context}]` : ''}`;
    return `${S.lastCompile?.pdfData ? 'PDF gerado.' : 'PDF NÃO foi gerado.'} ${errs.length} erro(s), ${warns.length} aviso(s).\n${[...errs.slice(0, 25), ...warns.slice(0, 15)].map(fmt).join('\n')}`;
  };

  const tools = {
    list_files: {
      label: () => 'Listando arquivos',
      run: () => { need(); return { content: `Projeto "${S.name}" (principal: ${S.settings.main || 'nenhum'})\n${S.tree.map((f) => (f.type === 'dir' ? `${f.path}/` : f.path)).join('\n')}`, summary: `${projectFiles().length} arquivos` }; },
    },
    read_file: {
      label: (i) => `Lendo ${norm(i.path)}`,
      run: async ({ path }) => {
        const p = norm(path);
        const text = await readText(p);
        const lines = text.split('\n');
        const body = lines.map((l, i) => `${String(i + 1).padStart(4)}| ${l}`).join('\n');
        return { content: body.length > 120000 ? `${body.slice(0, 120000)}\n… (arquivo cortado)` : body || '(arquivo vazio)', summary: `${lines.length} linhas` };
      },
    },
    edit_file: {
      write: true,
      label: (i) => `Editando ${norm(i.path)}`,
      preview: (i) => `- ${i.old_string}\n+ ${i.new_string}`,
      run: async ({ path, old_string: a, new_string: b }) => {
        const p = norm(path);
        const text = await readText(p);
        if (!a) throw new Error('old_string vazio. Para criar um arquivo use write_file.');
        const at = text.indexOf(a);
        if (at < 0) throw new Error('old_string não foi encontrado. Leia o arquivo de novo e copie o trecho exato.');
        if (text.indexOf(a, at + 1) >= 0) throw new Error('old_string aparece mais de uma vez. Inclua linhas vizinhas para torná-lo único.');
        await writeText(p, text.slice(0, at) + b + text.slice(at + a.length), { from: at, to: at + a.length, insert: b });
        const line = text.slice(0, at).split('\n').length;
        return { content: `Editado (linha ${line}).`, summary: `linha ${line}` };
      },
    },
    write_file: {
      write: true,
      label: (i) => `${exists(norm(i.path)) ? 'Reescrevendo' : 'Criando'} ${norm(i.path)}`,
      preview: (i) => i.content,
      run: async ({ path, content }) => {
        const p = norm(path);
        await writeText(p, content);
        return { content: `Gravado (${content.split('\n').length} linhas).`, summary: `${content.split('\n').length} linhas` };
      },
    },
    compile: {
      label: () => 'Compilando',
      run: async () => {
        need();
        await waitCompile();
        await compile();
        await waitCompile();
        const errs = S.problems.filter((p) => p.type === 'error').length;
        return { content: summarize(), summary: errs ? `${errs} erro(s)` : 'Compilou sem erros' };
      },
    },
    get_compile_log: {
      label: () => 'Lendo o log',
      run: () => { const log = S.lastCompile?.log || ''; return { content: log ? log.slice(-12000) : 'Ainda não houve compilação.' }; },
    },
    open_file: {
      label: (i) => `Abrindo ${norm(i.path)}`,
      run: async ({ path, line }) => { need(); await openFile(norm(path), line); renderTree(); return { content: 'Aberto.' }; },
    },
  };

  function context() {
    if (!S.root) return 'Nenhum projeto LaTeX aberto.';
    const v = S.editor.view;
    const { from, to } = v.state.selection.main;
    const lines = [`Projeto: "${S.name}" — principal: ${S.settings.main || 'nenhum'}, compilador: ${S.settings.engine}.`];
    if (S.editor.file) lines.push(`Arquivo aberto: ${S.editor.file}, cursor na linha ${v.state.doc.lineAt(from).number}.`);
    if (from !== to) {
      const sel = v.state.sliceDoc(from, to);
      lines.push(`Seleção do usuário (linhas ${v.state.doc.lineAt(from).number}–${v.state.doc.lineAt(to).number} de ${S.editor.file}):\n"""\n${sel.slice(0, 12000)}\n"""`);
      lines.push('Quando o pedido se referir a "isto" ou "a seleção", trate a seleção acima (edite com edit_file).');
    }
    const errs = S.problems.filter((p) => p.type === 'error');
    if (errs.length) lines.push(`Última compilação: ${errs.length} erro(s), o primeiro: ${errs[0].file || ''}${errs[0].line ? `:${errs[0].line}` : ''} ${errs[0].message}`);
    return lines.join('\n');
  }

  const hasSelection = () => { const s = S.editor.view.state.selection.main; return s.from !== s.to; };
  const hasErrors = () => S.problems.some((p) => p.type === 'error');
  const panel = createClaudePanel({
    mode: 'latex',
    mount,
    tools,
    context,
    hasSelection,
    checkpoint: () => {
      const j = new Map();
      journal = j;
      return async () => {
        for (const [p, old] of [...j].reverse()) {
          if (old === null) { await call('latex:delete', { root: S.root, file: p }); S.editor.forget(p); }
          else await writeText(p, old, null, false);
        }
        await refreshTree();
      };
    },
    codeActions: [{ id: 'insert', label: 'Inserir no cursor', when: () => !!S.editor.file, run: (code) => S.editor.insert(code) }],
    // motor Claude Code: ele edita os arquivos do projeto direto; o editor recarrega e compila
    code: {
      before: async () => { need(); await flushSave(); return { root: S.root }; },
      after: async (r) => {
        if (!r.changed?.length) return null;
        await reloadChanged(r.changed.map((c) => c.path));
        return {
          edits: r.changed.length,
          restore: async () => { const paths = await call('claude:cc-restore', { turn: r.turn }); await reloadChanged(paths); },
        };
      },
    },
    quick: [
      { label: 'Corrigir erros', prompt: 'Compile o projeto, encontre a causa dos erros, corrija nos arquivos e compile de novo até não haver erros. Explique em poucas palavras o que estava errado.' },
      { label: 'Explicar', selection: true, prompt: 'Explique o que o trecho LaTeX selecionado faz (só responda, não edite).' },
      { label: 'Melhorar texto', selection: true, prompt: 'Melhore a redação do texto selecionado (clareza, gramática), sem alterar comandos LaTeX. Edite o arquivo.' },
      { label: 'Converter em tabela', selection: true, prompt: 'Transforme os dados selecionados numa tabela LaTeX bem formatada (booktabs, com legenda e label). Edite o arquivo.' },
      { label: 'Revisar o projeto', prompt: 'Revise o texto do documento principal: corrija ortografia e gramática direto nos arquivos, sem mudar o LaTeX. No fim, liste as correções.' },
    ],
    welcome: [
      { title: 'Corrigir os erros de compilação', text: 'O Claude lê o log, corrige e compila de novo', prompt: 'Compile o projeto, encontre a causa dos erros, corrija nos arquivos e compile de novo até não haver erros. Explique em poucas palavras o que estava errado.' },
      { title: 'Criar uma tabela ou figura', text: 'Descreva e o Claude escreve o código', prompt: 'Insira no arquivo aberto, na posição do cursor, o seguinte (com legenda e label): ' },
      { title: 'Escrever uma seção', text: 'Diga o tema e o Claude escreve em LaTeX', prompt: 'Escreva uma nova seção no documento sobre: ' },
      { title: 'Configurar a bibliografia', text: 'biblatex/BibTeX, estilo ABNT, arquivo .bib', prompt: 'Configure a bibliografia do projeto (biblatex com estilo ABNT se disponível, senão natbib), crie o arquivo .bib se faltar e mostre como citar.' },
    ],
  });
  return { panel, hasErrors };
}
