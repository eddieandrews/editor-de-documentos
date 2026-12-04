// "Visão geral": painel de entrada da Biblioteca (projetos, continuar lendo, adicionados recentemente, estatísticas).
import { S, api, getItem } from './state.js';
import { esc, ic, typeInfo, authorsShort, yearOf, venueOf, progressOf, plural, ago, fmtMin, initials, hasFile, debounce, fmtDate } from './util.js';
import { projectCard } from './projects.js';
import { openItem } from './actions.js';
import { openAdd } from './addDialog.js';
import { hydrateCovers } from './covers.js';

let host = null;

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };
function cover(it, size = '') {
  const t = typeInfo(it.type);
  return `<span class="bcover ${size}" data-cover="${it.id}" style="--tc:${t.color}"><b>${esc(initials(it))}</b><i>${yearOf(it) || ''}</i></span>`;
}

function readingCards() {
  const list = S.all.filter((i) => i.readingProgress && i.readingProgress.lastOpened && i.readStatus !== 'lido').sort((a, b) => b.readingProgress.lastOpened - a.readingProgress.lastOpened).slice(0, 4);
  if (!list.length) {
    const next = S.all.filter((i) => i.readStatus === 'não lido' && hasFile(i)).slice(0, 4);
    if (!next.length) return `<div class="empty small"><p>Abra um PDF no leitor e ele aparece aqui, com a página em que você parou.</p></div>`;
    return `<div class="rgrid">${next.map((i) => rcard(i, true)).join('')}</div>`;
  }
  return `<div class="rgrid">${list.map((i) => rcard(i)).join('')}</div>`;
}
function rcard(it, fresh) {
  const p = progressOf(it); const pr = it.readingProgress || {};
  return `<article class="rcard" data-read="${it.id}" tabindex="0" role="button" aria-label="Continuar lendo ${esc(it.title)}">${cover(it)}<div class="rtx"><b>${esc(it.title)}</b><small>${esc([authorsShort(it), yearOf(it) || ''].filter(Boolean).join(' · '))}</small><div class="pbar thin"><i class="rdg" style="width:${Math.round(p * 100)}%"></i></div><small class="rmeta">${fresh ? 'Ainda não aberto' : `${pr.pages ? `p. ${pr.page || 1} de ${pr.pages} · ` : ''}${esc(ago(pr.lastOpened))}`}</small></div><span class="rgo">${ic('lbPlay')}</span></article>`;
}
function recentList() {
  const list = [...S.all].sort((a, b) => b.addedAt - a.addedAt).slice(0, 7);
  if (!list.length) return '';
  return `<div class="rlist compact">${list.map((it) => `<div class="ritem" data-reveal="${it.id}" tabindex="0">${cover(it, 'xs')}<div class="rtx"><b>${esc(it.title)}</b><small>${esc([authorsShort(it), venueOf(it), yearOf(it) || ''].filter(Boolean).join(' · '))}</small></div><span class="muted tiny">${esc(ago(it.addedAt))}</span></div>`).join('')}</div>`;
}
function statsHtml() {
  const a = S.all;
  const lido = a.filter((i) => i.readStatus === 'lido').length; const lendo = a.filter((i) => i.readStatus === 'lendo').length; const nao = a.length - lido - lendo;
  const mins = a.reduce((n, i) => n + ((i.readingProgress && i.readingProgress.minutes) || 0), 0);
  const week = Date.now() - 7 * 864e5;
  const openedWeek = a.filter((i) => i.readingProgress && i.readingProgress.lastOpened > week).length;
  const pct = (n) => (a.length ? (n / a.length) * 100 : 0);
  const days = Array.from({ length: 7 }, (_, k) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (6 - k)); return d.getTime(); });
  const perDay = days.map((d) => a.filter((i) => i.readingProgress && i.readingProgress.lastOpened >= d && i.readingProgress.lastOpened < d + 864e5).length);
  const mx = Math.max(1, ...perDay);
  return `<div class="stack" role="img" aria-label="${lido} lidas, ${lendo} em leitura, ${nao} por ler"><i class="s-done" style="width:${pct(lido)}%"></i><i class="s-rd" style="width:${pct(lendo)}%"></i><i class="s-un" style="width:${pct(nao)}%"></i></div>
    <div class="legend"><span><i class="s-done"></i>${lido} lidas</span><span><i class="s-rd"></i>${lendo} lendo</span><span><i class="s-un"></i>${nao} por ler</span></div>
    <div class="kpis"><div><b>${S.stats.annotations}</b><span>anotações</span></div><div><b>${fmtMin(mins)}</b><span>de leitura</span></div><div><b>${openedWeek}</b><span>abertas na semana</span></div></div>
    <div class="spark" aria-hidden="true">${perDay.map((n, i) => `<span title="${fmtDate(days[i])}: ${plural(n, 'leitura', 'leituras')}"><i style="height:${Math.max(6, (n / mx) * 100)}%"></i></span>`).join('')}</div><div class="spark-l"><span>há 7 dias</span><span>hoje</span></div>`;
}

function emptyHome() {
  return `<div class="ov-hero empty-lib"><svg class="art" viewBox="0 0 240 150" aria-hidden="true"><rect x="22" y="124" width="196" height="7" rx="3.500" fill="currentColor" opacity=".2"/><rect x="38" y="46" width="28" height="78" rx="6" fill="var(--accent)" opacity=".9"/><rect x="70" y="30" width="28" height="94" rx="6" fill="var(--accent)" opacity=".6"/><rect x="102" y="52" width="28" height="72" rx="6" fill="var(--accent)" opacity=".38"/><g transform="rotate(13 150 124)"><rect x="140" y="38" width="28" height="86" rx="6" fill="var(--accent)" opacity=".75"/></g><circle cx="196" cy="62" r="20" fill="var(--accent-soft2)" stroke="var(--accent)" stroke-width="3.500"/><path d="M196 52v20M186 62h20" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/></svg>
    <div><h1>${greet()}! Vamos montar sua biblioteca.</h1><p>Guarde artigos, livros e PDFs num só lugar, leia e anote, organize por projeto e cite em ABNT, APA e outros estilos.</p>
    <div class="steps"><button class="step" data-ov="add"><b>1</b><span><strong>Adicione uma referência</strong><small>Cole um DOI, ISBN, link ou título</small></span></button><button class="step" data-ov="import"><b>2</b><span><strong>Importe arquivos</strong><small>PDFs, BibTeX, RIS ou uma pasta</small></span></button><button class="step" data-ov="proj"><b>3</b><span><strong>Crie um projeto</strong><small>Para acompanhar um trabalho</small></span></button></div></div></div>`;
}

function render() {
  if (!host) return;
  const a = S.all;
  const projs = S.projects.slice().sort((x, y) => (y.modifiedAt || 0) - (x.modifiedAt || 0));
  host.innerHTML = `<div class="ov">
    <header class="ov-top"><div><span class="ov-date">${esc(new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))}</span><h1>${greet()}</h1></div>
      <div class="qa"><label class="qa-box">${ic('lbSearchPlus')}<input id="qaIn" type="text" placeholder="Cole um DOI, ISBN, arXiv, link ou título…" spellcheck="false" autocomplete="off" aria-label="Adicionar referência rapidamente"><button class="btn primary" data-ov="qa">Adicionar</button></label><div class="qa-detect" id="qaDet" aria-live="polite"></div></div></header>
    ${a.length || projs.length ? `
    <div class="ov-grid">
      <section class="ov-proj"><div class="sec-h"><h2>Projetos</h2><span class="grow"></span><button class="lnk" data-ov="projects">Ver todos</button><button class="btn sm" data-ov="proj">${ic('plus')}Novo</button></div>${projs.length ? `<div class="pgrid compact">${projs.slice(0, 3).map((p) => projectCard(p)).join('')}${projs.length < 3 ? `<button class="pcard new" data-ov="proj">${ic('plus')}<b>Novo projeto</b><small>Reúna referências e documentos</small></button>` : ''}</div>` : `<div class="empty small"><p>Projetos mostram o progresso de leitura e ligam seus documentos às referências.</p><button class="btn primary" data-ov="proj">Criar o primeiro projeto</button></div>`}</section>
      <section class="ov-read"><div class="sec-h"><h2>Continuar lendo</h2><span class="grow"></span><button class="lnk" data-ov="reading">Acompanhamento</button></div>${readingCards()}</section>
      <section class="ov-recent"><div class="sec-h"><h2>Adicionados recentemente</h2><span class="grow"></span><button class="lnk" data-ov="library">Ver tudo</button></div>${recentList()}</section>
      <section class="ov-stats"><div class="sec-h"><h2>Sua leitura</h2></div>${statsHtml()}</section>
    </div>` : emptyHome()}
  </div>`;
  hydrateCovers(host);
}

export const overviewView = {
  id: 'overview',
  mount(h) {
    host = h;
    document.getElementById('ribbon').innerHTML = `<span class="bar-title">${ic('lbOverview')}Visão geral</span><span class="grow"></span><span class="muted tiny">${esc(plural(S.stats.items, 'referência', 'referências'))} · ${esc(plural(S.stats.projects, 'projeto', 'projetos'))}</span>`;
    h.addEventListener('click', (e) => {
      const t = e.target;
      const ov = t.closest('[data-ov]');
      if (ov) {
        const k = ov.dataset.ov;
        if (k === 'qa') { const v = h.querySelector('#qaIn').value.trim(); openAdd({ text: v }); }
        else if (k === 'add') openAdd({});
        else if (k === 'import') document.dispatchEvent(new CustomEvent('lib:import'));
        else if (k === 'proj') document.dispatchEvent(new CustomEvent('lib:newproject'));
        else document.dispatchEvent(new CustomEvent('lib:goto', { detail: k }));
        return;
      }
      const op = t.closest('[data-open-project]');
      if (op) { S.openProject = op.dataset.openProject; document.dispatchEvent(new CustomEvent('lib:goto', { detail: 'projects' })); return; }
      const rd = t.closest('[data-read]');
      if (rd) { openItem(rd.dataset.read); return; }
      const rv = t.closest('[data-reveal]');
      if (rv) document.dispatchEvent(new CustomEvent('lib:reveal', { detail: rv.dataset.reveal }));
    });
    h.addEventListener('keydown', (e) => {
      if (e.target.id === 'qaIn' && e.key === 'Enter') { e.preventDefault(); openAdd({ text: e.target.value.trim() }); }
      else if (e.key === 'Enter' && e.target.matches('[data-open-project], [data-read], [data-reveal]')) e.target.click();
    });
    h.addEventListener('input', debounce(async (e) => {
      if (e.target.id !== 'qaIn') return;
      const q = e.target.value.trim(); const box = h.querySelector('#qaDet');
      if (q.length < 4) { box.innerHTML = ''; return; }
      let f = []; try { f = await api.detectIdentifiers({ text: q }); } catch { /* sem detecção */ }
      const L = { doi: 'DOI', arxiv: 'arXiv', isbn: 'ISBN', pmid: 'PMID', url: 'Link' };
      box.innerHTML = f.length ? f.slice(0, 2).map((x) => `<span class="dchip ok">${L[x.type] || x.type} detectado<b>${esc(String(x.value).replace(/^https?:\/\//, '').slice(0, 44))}</b></span>`).join('') + '<span class="muted tiny">Enter para ver a prévia</span>' : '<span class="dchip">Parece um título<b>vou procurar online</b></span>';
    }, 220));
    render();
  },
  update() { const v = host && host.querySelector('#qaIn'); const keep = v ? v.value : ''; const had = v && document.activeElement === v; render(); if (keep) { const n = host.querySelector('#qaIn'); n.value = keep; if (had) n.focus(); } document.getElementById('ribbon').querySelector('.tiny') && (document.getElementById('ribbon').querySelector('.tiny').textContent = `${plural(S.stats.items, 'referência', 'referências')} · ${plural(S.stats.projects, 'projeto', 'projetos')}`); },
};
