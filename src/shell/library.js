// Item "Biblioteca" do menu lateral (todos os modos) + painel lateral de referências (src/library-panel/panel.js).
// Cada modo informa o que sabe fazer em initShell({ library: {...} }) / initLiteShell({ library: {...} }); ver panel.js.
import { initLibraryPanel, toggle } from '../library-panel/panel.js';
import { hydrateIcons } from '../icons.js';

let libCfg = null;
export function libraryRailItem() {
  const b = document.createElement('button');
  b.className = 'rail-item rail-lib';
  b.type = 'button';
  b.dataset.libToggle = '1';
  b.title = 'Referências: painel da Biblioteca (buscar, citar, inserir referência)';
  b.setAttribute('aria-label', 'Referências da Biblioteca');
  b.innerHTML = '<i data-icon="shLibrary"></i><span class="rl">Biblioteca</span>';
  b.addEventListener('click', () => { ensure(); toggle(); });
  hydrateIcons(b);
  return b;
}
function ensure() { initLibraryPanel(libCfg || {}); }
export function setupLibrary(cfg, modeId) {
  libCfg = { mode: modeId || 'app', ...(cfg || {}) };
  ensure();
  return libCfg;
}
// comandos extras da paleta (Ctrl+K)
export const libraryCommands = () => [{ id: 'biblioteca|painel', label: 'Painel da Biblioteca (referências)', section: 'Referências', icon: 'shLibrary', run: () => { ensure(); toggle(); } }];
