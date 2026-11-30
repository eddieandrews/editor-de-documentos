// Estado compartilhado do modo LaTeX.
export const $ = (id) => document.getElementById(id);

export const S = {
  root: null,          // pasta do projeto
  name: '',
  settings: { engine: 'pdflatex', main: null, autoCompile: true, haltOnError: false, links: 'hidelinks' },
  tree: [],            // [{ path, type, text }]
  expanded: new Set(), // pastas abertas na árvore
  symbols: { labels: [], cites: [] },
  problems: [],
  lastCompile: null,   // resultado da última compilação
  compiling: false,
  git: null,           // status do git
  editor: null,        // editor de código
  pdf: null,           // visualizador de PDF
  file: null,          // arquivo aberto
  tabs: [],            // abas de arquivos: [{ file, preview }] (a aba de pré-visualização é reaproveitada)
};

// Chama o processo principal e transforma { ok, error } em exceção.
export async function call(channel, arg) {
  const r = await window.api.call(channel, arg);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const listeners = {};
export const on = (evt, fn) => { (listeners[evt] ||= []).push(fn); };
export const emit = (evt, data) => (listeners[evt] || []).forEach((fn) => fn(data));

export function flash(msg, ms = 4000) {
  const el = $('sbMsg');
  el.textContent = msg;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => (el.textContent = ''), ms);
}

export const ENGINE_NAMES = { pdflatex: 'pdfLaTeX', xelatex: 'XeLaTeX', lualatex: 'LuaLaTeX' };
export const projectFiles = () => S.tree.filter((f) => f.type === 'file').map((f) => f.path);
