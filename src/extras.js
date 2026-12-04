// Recursos extras das guias Inserir, Revisão e Ajuda: fórmula, sumário, comentários, idioma, leitura em voz alta,
// atalhos, novidades, feedback e "Sobre".
import { app, $, flash, markDirty } from './app.js';
import { ICONS } from './icons.js';
import { dialog, menu, esc } from './menu.js';
import { openFormulaDialog } from './formula/editor.js';
import { insertFootnote } from './footnotes.js';
import { insertFormula, editFormulaAt, selectedFormulaPos, insertToc, refreshToc } from './docExtras.js';
import pkg from '../package.json';

const ed = () => app.editor;
const S = (body, vb = 20) => `<svg viewBox="0 0 ${vb} ${vb}" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const BLUE = 'var(--ico-blue, #0E6B73)';
// ícones novos (o renderer chama hydrateIcons() depois deste módulo carregar)
Object.assign(ICONS, {
  formula32: S(`<path d="M24 7H12l7 9-7 9h12" stroke-width="1.6"/><path d="M5 22h4M7 20v4" stroke="${BLUE}" stroke-width="1.6"/>`, 32),
  formula: S(`<path d="M15 4H7l4.500 6L7 16h8"/><path d="M2.500 14h3M4 12.500v3" stroke="${BLUE}"/>`),
  toc: S(`<path d="M3 4.500h14M6 8h11M6 11.500h11M3 15h14"/><path d="M3 8h1.500M3 11.500h1.500" stroke="${BLUE}"/>`),
  toc32: S(`<path d="M5 7h22M9 12h18M9 17h18M5 23h22" stroke-width="1.5"/><path d="M5 12h2M5 17h2" stroke="${BLUE}" stroke-width="1.6"/>`, 32),
  comment: S(`<path d="M3 4h14v9H9l-3.500 3v-3H3Z"/><path d="M6 7.500h8M6 10h5" stroke="${BLUE}"/>`),
  comment32: S(`<path d="M4 6h24v15H14l-6 5v-5H4Z" stroke-width="1.4"/><path d="M9 11h14M9 15.500h9" stroke="${BLUE}" stroke-width="1.5"/>`, 32),
  commentList: S(`<path d="M3 4h14v9H9l-3.500 3v-3H3Z"/><path d="M6 6.500h8M6 8.800h8M6 11h5" stroke="${BLUE}"/>`),
  speak: S(`<path d="M3.500 8h3L10.500 4.500v11L6.500 12h-3Z"/><path d="M13 7.500c1.200 1.300 1.200 3.700 0 5M15.300 5.500c2.200 2.500 2.200 6.500 0 9" stroke="${BLUE}"/>`),
  speak32: S(`<path d="M5 13h5l7-6v18l-7-6H5Z" stroke-width="1.4"/><path d="M21 12c2 2.200 2 5.800 0 8M24.500 8.500c3.500 4 3.500 11 0 15" stroke="${BLUE}" stroke-width="1.5"/>`, 32),
  language: S(`<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c-2.500 2.200-2.500 11.800 0 14M10 3c2.500 2.200 2.500 11.800 0 14"/>`),
  language32: S(`<circle cx="16" cy="16" r="11" stroke-width="1.4"/><path d="M5 16h22M16 5c-4 3.500-4 18.500 0 22M16 5c4 3.500 4 18.500 0 22" stroke="${BLUE}"/>`, 32),
  news: S(`<path d="M10 2.500 12 7.500l5 .5-3.800 3.400L14.500 16.500 10 13.800 5.500 16.500l1.300-5.100L3 8l5-.5Z"/>`),
  news32: S(`<path d="m16 4 3.500 7.500 8 1-6 5.500 1.600 8L16 22l-7.100 3 1.600-8-6-5.500 8-1Z" stroke-width="1.3"/>`, 32),
  feedback: S(`<path d="M3 4h14v10H8l-4 3v-3H3Z"/><path d="M10 6.500v4M10 12v.2" stroke="${BLUE}"/>`),
  feedback32: S(`<path d="M4 6h24v16H12l-7 5v-5H4Z" stroke-width="1.4"/><path d="M16 11v6M16 19.500v.3" stroke="${BLUE}" stroke-width="1.6"/>`, 32),
  refresh: S(`<path d="M16 8.500A6.500 6.500 0 0 0 4.200 7M4 11.500A6.500 6.500 0 0 0 15.800 13"/><path d="M4 3.500V7h3.500M16 16.500V13h-3.500" stroke="${BLUE}"/>`),
});

// ---------- Fórmula ----------
export async function formulaInsert() {
  const sel = ed().state.selection;
  // em parágrafo vazio vira fórmula exibida; no meio do texto, em linha
  const emptyPara = sel.empty && sel.$from.parent.type.name === 'paragraph' && sel.$from.parent.content.size === 0;
  const r = await openFormulaDialog({ latex: '', display: emptyPara, size: 18 });
  if (r) insertFormula(ed(), r);
}
export function formulaEdit() {
  const pos = selectedFormulaPos(ed());
  if (pos == null) { flash('Selecione uma fórmula (clique nela) para editar'); return; }
  editFormulaAt(ed(), pos);
}

// ---------- Sumário ----------
export function tocMenu(anchor) {
  const has = (() => { let f = false; ed().state.doc.descendants((n) => { if (n.type.name === 'toc') f = true; return !f; }); return f; })();
  menu(anchor, [
    { label: 'Inserir Sumário', icon: 'toc', sub: 'Lista os títulos (Título 1 a 3) com links para cada um.', run: () => insertToc(ed()) },
    { label: 'Inserir Nota de Rodapé', sub: 'Nota numerada automaticamente, listada no fim do documento.', run: () => insertFootnote(ed()) },
    { label: 'Atualizar Sumário', icon: 'refresh', disabled: !has, run: () => flash(refreshToc(ed()) ? 'Sumário atualizado' : 'Não há sumário no documento') },
    { label: 'Remover Sumário', disabled: !has, run: removeToc },
  ]);
}
function removeToc() {
  const tr = ed().state.tr;
  const hits = [];
  ed().state.doc.descendants((n, pos) => { if (n.type.name === 'toc') hits.push([pos, n.nodeSize]); });
  hits.reverse().forEach(([pos, size]) => tr.delete(pos, pos + size));
  if (hits.length) ed().view.dispatch(tr);
}

// ---------- Comentários ----------
const comments = () => app.page.comments || (app.page.comments = []);
function commentRanges(id) {
  const out = [];
  ed().state.doc.descendants((node, pos) => {
    if (node.isText && node.marks.some((m) => m.type.name === 'comment' && String(m.attrs.id) === String(id))) out.push({ from: pos, to: pos + node.nodeSize, text: node.text });
  });
  return out;
}
const fmtDate = (d) => { try { return new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); } catch { return ''; } };
const author = () => { try { return localStorage.getItem('editor-author') || 'Autor'; } catch { return 'Autor'; } };

export function commentNew() {
  if (ed().state.selection.empty) { flash('Selecione o trecho que deseja comentar'); return; }
  dialog({
    title: 'Novo Comentário',
    width: 420,
    body: '<textarea id="cmText" rows="5" style="width:100%;box-sizing:border-box;resize:vertical" placeholder="Digite o comentário..."></textarea>',
    buttons: [
      { label: 'Adicionar', primary: true, run: (d) => {
        const text = d.$('#cmText').value.trim();
        if (!text) return false;
        const id = String(Math.max(0, ...comments().map((c) => +c.id || 0)) + 1);
        comments().push({ id, author: author(), date: new Date().toISOString(), text });
        ed().chain().focus().setMark('comment', { id }).run();
        markDirty();
        flash('Comentário adicionado');
        return true;
      } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
function commentDelete(id) {
  const tr = ed().state.tr;
  const mark = ed().schema.marks.comment;
  for (const r of commentRanges(id)) tr.removeMark(r.from, r.to, mark.create({ id }));
  if (tr.steps.length) ed().view.dispatch(tr);
  app.page.comments = comments().filter((c) => String(c.id) !== String(id));
  markDirty();
}
function commentEdit(c, done) {
  dialog({
    title: 'Editar Comentário',
    width: 420,
    body: `<textarea id="cmText" rows="5" style="width:100%;box-sizing:border-box;resize:vertical">${esc(c.text)}</textarea>`,
    buttons: [
      { label: 'Salvar', primary: true, run: (d) => { const t = d.$('#cmText').value.trim(); if (!t) return false; c.text = t; markDirty(); done(); return true; } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}
export function commentsDialog() {
  const dlg = dialog({
    title: 'Comentários',
    width: 520,
    body: '<div id="cmList" style="max-height:60vh;overflow:auto;min-width:440px"></div>',
    buttons: [{ label: 'Novo Comentário...', run: () => { dlg.close(); commentNew(); } }, { label: 'Fechar', primary: true, cancel: true }],
  });
  const render = () => {
    const list = comments().map((c) => ({ c, ranges: commentRanges(c.id) })).filter((x) => x.ranges.length);
    // comentários sem trecho (texto apagado) saem da lista
    app.page.comments = list.map((x) => x.c);
    const host = dlg.$('#cmList');
    host.innerHTML = list.length ? list.map(({ c, ranges }) => `<div class="cm-item" data-id="${esc(c.id)}">
        <div class="cm-q">${esc(ranges.map((r) => r.text).join('').slice(0, 90))}</div>
        <div class="cm-m">${esc(c.author)} · ${esc(fmtDate(c.date))}</div>
        <div class="cm-t">${esc(c.text)}</div>
        <div class="cm-b"><button class="btn" data-do="go">Ir para</button><button class="btn" data-do="edit">Editar</button><button class="btn" data-do="del">Excluir</button></div>
      </div>`).join('') : '<div style="padding:12px;color:#666">Nenhum comentário neste documento. Selecione um trecho e use Novo Comentário.</div>';
  };
  render();
  dlg.$('#cmList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const id = b.closest('.cm-item').dataset.id;
    const c = comments().find((x) => String(x.id) === id);
    if (b.dataset.do === 'del') { commentDelete(id); render(); } else if (b.dataset.do === 'edit' && c) commentEdit(c, render);
    else if (b.dataset.do === 'go') {
      const r = commentRanges(id)[0];
      if (!r) return;
      dlg.close();
      ed().chain().focus().setTextSelection({ from: r.from, to: r.to }).run();
      ed().view.nodeDOM?.(r.from);
      ed().view.dom.querySelector(`[data-comment="${id}"]`)?.scrollIntoView({ block: 'center' });
    }
  });
}

// ---------- Idioma da revisão e leitura em voz alta ----------
const LANGS = [['pt-BR', 'Português (Brasil)'], ['pt-PT', 'Português (Portugal)'], ['en-US', 'Inglês (Estados Unidos)'], ['en-GB', 'Inglês (Reino Unido)'], ['es-ES', 'Espanhol'], ['fr-FR', 'Francês'], ['de-DE', 'Alemão'], ['it-IT', 'Italiano']];
export const reviewLang = () => { try { return localStorage.getItem('editor-lang') || 'pt-BR'; } catch { return 'pt-BR'; } };
export function setReviewLang(code) {
  const name = (LANGS.find(([c]) => c === code) || [0, code])[1];
  ed().view.dom.setAttribute('lang', code);
  $('sbLang').textContent = name;
  try { localStorage.setItem('editor-lang', code); } catch { /* indisponível */ }
  window.api.setSpellLang?.(code);
}
export function languageMenu(anchor) {
  menu(anchor, [{ head: 'Idioma de revisão e leitura' }, ...LANGS.map(([code, label]) => ({ label, checked: reviewLang() === code, run: () => { setReviewLang(code); flash(`Idioma: ${label}`); } }))]);
}

let reading = false;
const setReading = (v) => { reading = v; document.querySelectorAll('[data-act="readAloud"]').forEach((b) => b.classList.toggle('on', v)); };
export function readAloud() {
  const synth = window.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === 'undefined') { flash('Leitura em voz alta indisponível neste sistema'); return; }
  if (reading) { synth.cancel(); setReading(false); flash('Leitura interrompida'); return; }
  const { state } = ed();
  const { from, to, empty } = state.selection;
  const text = empty ? state.doc.textBetween(0, state.doc.content.size, '\n', ' ') : state.doc.textBetween(from, to, '\n', ' ');
  if (!text.trim()) { flash('Não há texto para ler'); return; }
  // pedaços curtos: o Chromium interrompe falas muito longas
  const chunks = (text.match(/[^.!?\n]+[.!?]*\s*|\n+/g) || [text]).reduce((acc, s) => {
    if (!s.trim()) return acc;
    if (acc.length && acc[acc.length - 1].length + s.length < 220) acc[acc.length - 1] += s; else acc.push(s);
    return acc;
  }, []);
  const lang = reviewLang();
  const voice = synth.getVoices().find((v) => v.lang === lang) || synth.getVoices().find((v) => v.lang.startsWith(lang.slice(0, 2)));
  synth.cancel();
  setReading(true);
  chunks.forEach((c, i) => {
    const u = new SpeechSynthesisUtterance(c.trim());
    u.lang = lang;
    if (voice) u.voice = voice;
    if (i === chunks.length - 1) u.onend = () => setReading(false);
    u.onerror = () => { if (reading) setReading(false); };
    synth.speak(u);
  });
  flash(empty ? 'Lendo o documento (clique em Ler em Voz Alta para parar)' : 'Lendo a seleção');
}
window.addEventListener('beforeunload', () => window.speechSynthesis?.cancel());

// ---------- Ajuda ----------
const REPO = 'https://github.com/eddieandrews/editor-de-documentos';
export function aboutDialog() {
  dialog({
    title: 'Sobre',
    width: 440,
    body: `<div style="line-height:1.55;max-width:400px"><div style="font-size:18px;font-weight:600">Editor de Documentos</div>
      <div style="color:#666;margin-bottom:8px">Versão ${esc(pkg.version)}</div>
      Editor compatível com .docx: abre e salva arquivos do Word, com fórmulas (LaTeX), sumário, comentários, exportação para PDF e impressão.</div>`,
    buttons: [{ label: 'Novidades', run: () => { newsDialog(); } }, { label: 'OK', primary: true, cancel: true }],
  });
}
const NEWS = [
  ['Fórmulas (LaTeX)', 'Inserir > Fórmula: renderização ao vivo no documento, duplo clique para editar. No .docx vira equação do Word (OMML) e reabre editável.'],
  ['Sumário automático', 'Inserir > Sumário: gera a lista de títulos com links e números de página; Atualizar refaz a lista.'],
  ['Comentários', 'Revisão > Novo Comentário e painel de comentários; salvos no .docx.'],
  ['Idioma e voz', 'Revisão > Idioma troca o dicionário de ortografia; Ler em Voz Alta lê a seleção ou o documento.'],
  ['Ajuda', 'Atalhos de teclado, Novidades e Enviar Feedback.'],
];
export function newsDialog() {
  dialog({
    title: `Novidades da versão ${pkg.version}`,
    width: 520,
    body: `<div style="line-height:1.5;max-width:480px">${NEWS.map(([t, d]) => `<div style="margin-bottom:8px"><b>${esc(t)}</b><br><span style="color:#444">${esc(d)}</span></div>`).join('')}</div>`,
    buttons: [{ label: 'Fechar', primary: true, cancel: true }],
  });
}
export function feedbackDialog() {
  dialog({
    title: 'Enviar Feedback',
    width: 460,
    body: `<div style="line-height:1.5;margin-bottom:6px">Descreva o problema ou a sugestão. O texto abre como uma nova issue no GitHub do projeto (requer acesso ao repositório); nada é enviado antes de você confirmar lá.</div>
      <input id="fbTitle" placeholder="Título" style="width:100%;box-sizing:border-box;margin-bottom:6px">
      <textarea id="fbBody" rows="6" style="width:100%;box-sizing:border-box;resize:vertical" placeholder="O que aconteceu? O que você esperava?"></textarea>`,
    buttons: [
      { label: 'Abrir no GitHub', primary: true, run: (d) => {
        const title = d.$('#fbTitle').value.trim() || 'Feedback';
        const body = `${d.$('#fbBody').value.trim()}\n\n---\nVersão: ${pkg.version}`;
        window.api.openExternal(`${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`);
      } },
      { label: 'Ver issues', run: () => { window.api.openExternal(`${REPO}/issues`); return false; } },
      { label: 'Cancelar', cancel: true },
    ],
  });
}

export const extraActions = {
  formula: formulaInsert,
  formulaEdit,
  commentNew,
  commentList: commentsDialog,
  readAloud,
  about: aboutDialog,
  news: newsDialog,
  feedback: feedbackDialog,
};
export const extraMenus = { toc: tocMenu, language: languageMenu };

export function initExtras() {
  setReviewLang(reviewLang());
}
