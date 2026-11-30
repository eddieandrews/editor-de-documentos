// Gera build/icon.png (e build/icon-256.png) a partir do logotipo do aplicativo (src/logos.js).
// A renderização é feita pelo Electron (scripts/render-icon.js); o electron-builder converte o PNG em .ico/.icns.
const { spawnSync } = require('child_process');
const path = require('path');
const electron = require('electron');
const r = spawnSync(electron, [path.join(__dirname, 'render-icon.js')], { stdio: 'inherit' });
process.exit(r.status ?? 1);
