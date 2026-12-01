// Logo do modo no topo do menu lateral: vira um botão que volta à tela inicial
// (usa a mesma ação do modo, que pergunta antes de descartar alterações).
export function homeButton(logo, go) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'rail-home';
  b.title = 'Voltar à página inicial';
  b.setAttribute('aria-label', 'Voltar à página inicial');
  b.appendChild(logo);
  b.addEventListener('click', go);
  return b;
}

// Item "Início" do menu lateral (casa + rótulo): UM por modo, sempre o primeiro do grupo de baixo, acima de Arquivo.
// Faz o mesmo que o logo (o modo decide se pergunta antes de descartar alterações).
export function homeItem(go) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'rail-item rail-start';
  b.dataset.railHome = '1';
  b.title = 'Voltar à página inicial';
  b.setAttribute('aria-label', 'Voltar à página inicial');
  b.innerHTML = '<i data-icon="home"></i><span class="rl">Início</span>';
  b.addEventListener('click', go);
  return b;
}

// Setas do teclado no menu lateral: cima/baixo (e Home/End) movem o foco entre os itens visíveis; Enter/Espaço ativam (botões nativos).
export function railKeys(nav) {
  nav.addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || e.ctrlKey || e.altKey || e.metaKey) return;
    const items = [...nav.querySelectorAll('.rail-item, .rail-home')].filter((x) => !x.hidden && x.getClientRects().length);
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    let n = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1);
    e.preventDefault();
    items[n].focus();
    items[n].scrollIntoView?.({ block: 'nearest' });
  });
}

export const homeCss = `
.rail-home { all: unset; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; cursor: pointer; transition: background .15s, transform .15s; }
.rail-home:hover { background: rgba(0,0,0,.06); transform: translateY(-1px); }
.rail-home:active { transform: scale(.96); }
.rail-home:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
`;
