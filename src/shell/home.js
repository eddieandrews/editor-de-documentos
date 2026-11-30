// Logo do modo no topo do menu lateral: vira um botão que volta à tela inicial
// (usa a mesma ação do modo, que pergunta antes de descartar alterações).
export function homeButton(logo, go) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'rail-home';
  b.title = 'Voltar à tela inicial';
  b.setAttribute('aria-label', 'Voltar à tela inicial');
  b.appendChild(logo);
  b.addEventListener('click', go);
  return b;
}

export const homeCss = `
.rail-home { all: unset; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; cursor: pointer; transition: background .15s, transform .15s; }
.rail-home:hover { background: rgba(0,0,0,.06); transform: translateY(-1px); }
.rail-home:active { transform: scale(.96); }
.rail-home:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
`;
