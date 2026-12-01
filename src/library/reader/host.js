// Página de teste do leitor e do Estudo (library-reader.html): carrega os mesmos módulos que a Biblioteca usa, sem a interface dela.
import '../../theme.js';
import { openReader, closeReader } from './index.js';
import { renderStudy } from './study.js';

window.__libStudy = { renderStudy };
window.__libHost = { openReader, closeReader, renderStudy };
document.body.classList.add('librarymode');
