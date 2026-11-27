// Fontes do motor de PDF: fontes padrão do PDF (Helvetica/Times/Courier) quando o texto cabe em WinAnsi,
// senão uma TTF do sistema (Windows e Linux) embutida com subconjunto.
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---------- WinAnsi ----------
const WIN_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'.split(''));
function isWinAnsi(s) {
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c === 10 || c === 13 || c === 9) continue;
    if (c < 32) return false;
    if (c <= 0x7e || (c >= 0xa0 && c <= 0xff)) continue;
    if (!WIN_EXTRA.has(ch)) return false;
  }
  return true;
}

// ---------- índice de arquivos de fonte ----------
function fontDirs() {
  const home = os.homedir();
  const dirs = [];
  if (process.platform === 'win32') {
    dirs.push(path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'));
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
  } else {
    dirs.push('/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.fonts'), path.join(home, '.local', 'share', 'fonts'));
    if (process.platform === 'darwin') dirs.push('/Library/Fonts', '/System/Library/Fonts', path.join(home, 'Library', 'Fonts'));
  }
  return dirs;
}
let INDEX = null;
function scan(dir, depth, out) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) scan(p, depth - 1, out); } else if (/\.(ttf|otf)$/i.test(e.name)) {
      const k = e.name.toLowerCase();
      if (!out.has(k)) out.set(k, p);
    }
  }
}
function fontIndex() {
  if (INDEX) return INDEX;
  INDEX = new Map();
  for (const d of fontDirs()) scan(d, 5, INDEX);
  return INDEX;
}
const findFile = (names) => { const ix = fontIndex(); for (const n of names) { const p = ix.get(n.toLowerCase()); if (p) return p; } return null; };

// família -> [regular, negrito, itálico, negrito itálico] (variantes de nome de arquivo, em ordem de preferência)
const FAMILY = {
  arial: [['arial.ttf', 'LiberationSans-Regular.ttf'], ['arialbd.ttf', 'LiberationSans-Bold.ttf'], ['ariali.ttf', 'LiberationSans-Italic.ttf'], ['arialbi.ttf', 'LiberationSans-BoldItalic.ttf']],
  times: [['times.ttf', 'LiberationSerif-Regular.ttf'], ['timesbd.ttf', 'LiberationSerif-Bold.ttf'], ['timesi.ttf', 'LiberationSerif-Italic.ttf'], ['timesbi.ttf', 'LiberationSerif-BoldItalic.ttf']],
  courier: [['cour.ttf', 'LiberationMono-Regular.ttf'], ['courbd.ttf', 'LiberationMono-Bold.ttf'], ['couri.ttf', 'LiberationMono-Italic.ttf'], ['courbi.ttf', 'LiberationMono-BoldItalic.ttf']],
  calibri: [['calibri.ttf', 'Carlito-Regular.ttf'], ['calibrib.ttf', 'Carlito-Bold.ttf'], ['calibrii.ttf', 'Carlito-Italic.ttf'], ['calibriz.ttf', 'Carlito-BoldItalic.ttf']],
  segoe: [['segoeui.ttf'], ['segoeuib.ttf'], ['segoeuii.ttf'], ['segoeuiz.ttf']],
  verdana: [['verdana.ttf', 'DejaVuSans.ttf'], ['verdanab.ttf', 'DejaVuSans-Bold.ttf'], ['verdanai.ttf', 'DejaVuSans-Oblique.ttf'], ['verdanaz.ttf', 'DejaVuSans-BoldOblique.ttf']],
  tahoma: [['tahoma.ttf'], ['tahomabd.ttf'], [], []],
  georgia: [['georgia.ttf', 'DejaVuSerif.ttf'], ['georgiab.ttf', 'DejaVuSerif-Bold.ttf'], ['georgiai.ttf', 'DejaVuSerif-Italic.ttf'], ['georgiaz.ttf', 'DejaVuSerif-BoldItalic.ttf']],
  trebuchet: [['trebuc.ttf'], ['trebucbd.ttf'], ['trebucit.ttf'], ['trebucbi.ttf']],
  comic: [['comic.ttf'], ['comicbd.ttf'], ['comici.ttf'], ['comicz.ttf']],
  consolas: [['consola.ttf', 'DejaVuSansMono.ttf'], ['consolab.ttf', 'DejaVuSansMono-Bold.ttf'], ['consolai.ttf', 'DejaVuSansMono-Oblique.ttf'], ['consolaz.ttf', 'DejaVuSansMono-BoldOblique.ttf']],
  dejavu: [['DejaVuSans.ttf'], ['DejaVuSans-Bold.ttf'], ['DejaVuSans-Oblique.ttf'], ['DejaVuSans-BoldOblique.ttf']],
  dejavuserif: [['DejaVuSerif.ttf'], ['DejaVuSerif-Bold.ttf'], ['DejaVuSerif-Italic.ttf'], ['DejaVuSerif-BoldItalic.ttf']],
  dejavumono: [['DejaVuSansMono.ttf'], ['DejaVuSansMono-Bold.ttf'], ['DejaVuSansMono-Oblique.ttf'], ['DejaVuSansMono-BoldOblique.ttf']],
};
const SERIF = /times|georgia|cambria|garamond|palatino|book antiqua|serif$|minion|baskerville|century/i;
const MONO = /courier|consolas|mono|lucida console|menlo|monaco/i;

function familyKey(name) {
  const n = String(name || '').toLowerCase().trim();
  if (/^(arial|helvetica|liberation sans|arimo)/.test(n)) return 'arial';
  if (/^times|liberation serif|tinos/.test(n)) return 'times';
  if (/^courier|liberation mono|cousine/.test(n)) return 'courier';
  if (/^calibri|carlito/.test(n)) return 'calibri';
  if (/^segoe/.test(n)) return 'segoe';
  if (/^verdana/.test(n)) return 'verdana';
  if (/^tahoma/.test(n)) return 'tahoma';
  if (/^georgia/.test(n)) return 'georgia';
  if (/^trebuchet/.test(n)) return 'trebuchet';
  if (/^comic/.test(n)) return 'comic';
  if (/^consolas/.test(n)) return 'consolas';
  if (/^dejavu sans mono/.test(n)) return 'dejavumono';
  if (/^dejavu serif/.test(n)) return 'dejavuserif';
  if (/^dejavu/.test(n)) return 'dejavu';
  return null;
}
const styleIdx = (bold, italic) => (bold ? 1 : 0) + (italic ? 2 : 0);

// Caminho de arquivo TTF para um nome de fonte (com fallback para equivalentes e DejaVu); null se não achar nada.
function resolveFontFile(name, bold, italic) {
  const si = styleIdx(bold, italic);
  const chain = [];
  const fk = familyKey(name);
  if (fk) chain.push(fk);
  const n = String(name || '');
  chain.push(MONO.test(n) ? 'courier' : SERIF.test(n) ? 'times' : 'arial');
  chain.push(MONO.test(n) ? 'dejavumono' : SERIF.test(n) ? 'dejavuserif' : 'dejavu', 'dejavu', 'arial');
  for (const k of chain) {
    const fam = FAMILY[k];
    for (const s of [si, bold ? 1 : 0, 0]) {
      const p = fam[s] && findFile(fam[s]);
      if (p) return p;
    }
  }
  // último recurso: qualquer Arial / DejaVu
  return findFile(['arial.ttf', 'DejaVuSans.ttf', 'LiberationSans-Regular.ttf']);
}
function fallbackFontFile(bold, italic) {
  const si = styleIdx(bold, italic);
  return findFile([...FAMILY.dejavu[si], ...FAMILY.arial[si], ...FAMILY.dejavu[0], ...FAMILY.arial[0]]);
}

const STD = {
  helvetica: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  times: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  courier: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
function stdFamily(name) {
  const n = String(name || 'Helvetica').toLowerCase().trim();
  if (n === 'helvetica' || n === '') return 'helvetica';
  if (n === 'times' || n === 'times-roman' || n === 'times roman') return 'times';
  if (n === 'courier') return 'courier';
  return null;
}

let kitCache = new Map(); // caminho -> { bytes, font }
function loadFontkit(file) {
  let e = kitCache.get(file);
  if (!e) {
    const fontkit = require('@pdf-lib/fontkit');
    const bytes = fs.readFileSync(file);
    e = { bytes, font: fontkit.create(bytes) };
    kitCache.set(file, e);
  }
  return e;
}
function covers(file, text) {
  try {
    const f = loadFontkit(file).font;
    for (const ch of String(text)) { const c = ch.codePointAt(0); if (c === 10 || c === 13 || c === 9) continue; if (!f.hasGlyphForCodePoint(c)) return false; }
    return true;
  } catch { return false; }
}

// Gerenciador por documento: guarda as fontes já embutidas.
function createFontManager(pdfDoc) {
  const { StandardFonts } = require('pdf-lib');
  const cache = new Map();
  let kitRegistered = false;
  const regKit = () => { if (!kitRegistered) { pdfDoc.registerFontkit(require('@pdf-lib/fontkit')); kitRegistered = true; } };

  async function embedFile(file) {
    const k = `f:${file}`;
    if (cache.has(k)) return cache.get(k);
    regKit();
    const f = await pdfDoc.embedFont(loadFontkit(file).bytes, { subset: true });
    cache.set(k, f);
    return f;
  }
  async function std(fam, bold, italic) {
    const k = `s:${fam}:${styleIdx(bold, italic)}`;
    if (!cache.has(k)) { const f = await pdfDoc.embedFont(StandardFonts[STD[fam][styleIdx(bold, italic)]]); f.__std = true; cache.set(k, f); }
    return cache.get(k);
  }

  // Devolve a fonte do pdf-lib que desenha `text` (um PDFFont: encodeText, widthOfTextAtSize, ref).
  async function get(name, bold, italic, text = '') {
    const sf = stdFamily(name);
    if (sf && isWinAnsi(text)) return std(sf, bold, italic);
    let file = resolveFontFile(sf ? (sf === 'times' ? 'Times New Roman' : sf === 'courier' ? 'Courier New' : 'Arial') : name, bold, italic);
    if (file && !covers(file, text)) {
      const fb = fallbackFontFile(bold, italic);
      if (fb && covers(fb, text)) file = fb;
    }
    if (!file) return std(sf || 'helvetica', bold, italic); // sem nenhuma TTF no sistema
    return embedFile(file);
  }
  // ao usar uma fonte padrão com texto que não cabe em WinAnsi e sem TTF, troca os caracteres por '?'
  const safe = (font, text) => {
    if (!font.__std) return text;
    return String(text).replace(/./gu, (c) => (isWinAnsi(c) ? c : '?'));
  };
  return { get, safe };
}

module.exports = { isWinAnsi, resolveFontFile, createFontManager, fontDirs };
