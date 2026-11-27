// Menu "Apresentar" (barra de título) e arrastar um PDF para apresentar. Usado nos dois modos e na tela inicial.
import { menu, alertBox } from './menu.js';

export async function presentPath(file) {
  const r = await window.api.presentOpen({ source: 'path', data: file });
  if (r && !r.ok) alertBox('Apresentação', r.error);
}

// start/here: apresentar o arquivo aberto (do começo / da página atual). null na tela inicial.
export function presentMenu(anchor, { start, here, label = 'documento' } = {}) {
  Promise.all([window.api.presentRecent(), window.api.presentScreens()]).then(([recent, scr]) => {
    const items = [];
    if (start) items.push({ label: `Apresentar o ${label} do começo`, sub: 'F5', icon: 'presentPdf', run: start }, { label: 'Da página atual', sub: 'Shift+F5', run: here });
    if (scr.count > 1) items.push('-', { label: 'Apresentar nesta tela', checked: scr.monitor !== 'other', run: () => window.api.presentSetMonitor('same') }, { label: 'Apresentar no outro monitor / projetor', checked: scr.monitor === 'other', run: () => window.api.presentSetMonitor('other') });
    if (items.length) items.push('-');
    items.push({ label: 'Apresentar um PDF do computador...', icon: 'open', run: () => window.api.presentOpen({ source: 'file' }) });
    if (recent.length) {
      items.push('-', { head: 'PDFs recentes' });
      for (const r of recent) items.push({ label: r.name, sub: r.path, run: () => presentPath(r.path) });
    }
    items.push('-', { label: 'Dica: arraste um PDF para a janela para apresentar', disabled: true });
    menu(anchor, items);
  });
}

// arrastar um .pdf para a janela (ou para a área indicada) inicia a apresentação
export function enablePdfDrop(target = document.body) {
  const isPdf = (e) => [...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file' && (i.type === 'application/pdf' || i.type === ''));
  let depth = 0;
  target.addEventListener('dragenter', (e) => { if (isPdf(e)) { depth++; document.body.classList.add('drop-pdf'); } });
  target.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('drop-pdf'); } });
  target.addEventListener('dragover', (e) => { if (document.body.classList.contains('drop-pdf')) e.preventDefault(); });
  target.addEventListener('drop', (e) => {
    depth = 0;
    document.body.classList.remove('drop-pdf');
    const f = [...(e.dataTransfer?.files || [])].find((x) => /\.pdf$/i.test(x.name));
    if (!f) return;
    e.preventDefault();
    e.stopPropagation();
    presentPath(window.api.pathForFile(f));
  }, true);
}
