// Gera build/linux/editor-de-documentos.xml (tipos MIME próprios: .quadro e .ris) a partir de integration/linux.js.
// O .deb instala o arquivo em /usr/share/mime/packages (package.json > build.deb.fpm); o AppImage gera o mesmo XML em
// ~/.local/share/mime/packages ao "Integrar ao sistema". Roda em "npm run dist:linux" e em scripts/build-linux.ps1.
const fs = require('fs');
const path = require('path');
const { mimeXml } = require('../integration/linux');
const dir = path.join(__dirname, '..', 'build', 'linux');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'editor-de-documentos.xml'), mimeXml());
console.log('build/linux/editor-de-documentos.xml');
