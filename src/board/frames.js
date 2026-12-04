// Painel de quadros: miniaturas para navegar, adicionar, duplicar, reordenar e excluir.
import { menu } from '../menu.js';
import { drawFrame, fitView } from './render.js';
import { BGS } from './model.js';

const TW = 168, TH = 94;

export function installFrames(B, { list }) {
  let sig = '';
  let timer = 0;
  let dragFrom = -1;
  const dpr = () => window.devicePixelRatio || 1;

  function paintThumb(cv, f) {
    const d = dpr();
    cv.width = TW * d; cv.height = TH * d;
    const c = cv.getContext('2d');
    c.setTransform(d, 0, 0, d, 0, 0);
    drawFrame(c, f, B.doc, fitView(f, TW, TH, 8, 1.2), TW, TH, { flat: true, clip: true });
  }
  function build() {
    list.replaceChildren();
    B.doc.frames.forEach((f, i) => {
      const d = document.createElement('div');
      d.className = `fr${i === B.fi ? ' cur' : ''}`;
      d.draggable = true;
      d.dataset.i = i;
      d.innerHTML = `<span class="fn">${i + 1}</span><canvas></canvas>`;
      d.addEventListener('click', () => B.gotoFrame(i));
      d.addEventListener('contextmenu', (e) => { e.preventDefault(); B.gotoFrame(i); frameMenu(e.clientX, e.clientY, i); });
      d.addEventListener('dragstart', (e) => { dragFrom = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-quadro-frame', String(i)); d.classList.add('dragging'); });
      d.addEventListener('dragend', () => { dragFrom = -1; list.querySelectorAll('.fr').forEach((x) => x.classList.remove('dragging', 'over-b', 'over-a')); });
      d.addEventListener('dragover', (e) => {
        if (dragFrom < 0) return;
        e.preventDefault();
        const r = d.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
        d.classList.toggle('over-a', after); d.classList.toggle('over-b', !after);
      });
      d.addEventListener('dragleave', () => d.classList.remove('over-a', 'over-b'));
      d.addEventListener('drop', (e) => {
        if (dragFrom < 0) return;
        e.preventDefault(); e.stopPropagation();
        const r = d.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
        let to = i + (after ? 1 : 0);
        if (dragFrom < to) to--;
        const from = dragFrom;
        dragFrom = -1;
        B.moveFrame(from, to);
      });
      list.append(d);
      paintThumb(d.querySelector('canvas'), f);
    });
    sig = B.doc.frames.map((f) => f.id).join() + '|' + B.fi;
  }
  function refresh(all) {
    const nsig = B.doc.frames.map((f) => f.id).join() + '|' + B.fi;
    if (nsig !== sig) { build(); list.querySelector('.fr.cur')?.scrollIntoView({ block: 'nearest' }); return; }
    const cards = list.querySelectorAll('.fr');
    B.doc.frames.forEach((f, i) => { if (all || i === B.fi) paintThumb(cards[i].querySelector('canvas'), f); });
  }
  const later = (all) => { clearTimeout(timer); timer = setTimeout(() => refresh(all), 220); };
  B.on('change', () => later(false));
  B.on('frame', () => { refresh(false); });
  B.on('load', () => { build(); });
  B.on('thumbs', () => later(true));

  function frameMenu(x, y, i) {
    const n = B.doc.frames.length;
    menu(null, [
      { label: 'Novo quadro depois deste', icon: 'bdFrameAdd', run: () => B.addFrame(i + 1) },
      { label: 'Duplicar quadro', icon: 'bdDuplicate', run: () => B.dupFrame(i) },
      '-',
      { label: 'Mover para cima', disabled: i === 0, run: () => B.moveFrame(i, i - 1) },
      { label: 'Mover para baixo', disabled: i === n - 1, run: () => B.moveFrame(i, i + 1) },
      '-',
      { head: 'Fundo' },
      ...BGS.map((b) => ({ label: b.nome, checked: B.doc.frames[i].bg === b.id, run: () => { B.gotoFrame(i); B.setBg(b.id); } })),
      '-',
      { label: 'Excluir quadro', icon: 'trash', run: () => B.deleteFrame(i) },
    ], { x, y });
  }
  B.frameMenu = frameMenu;
  build();
}
