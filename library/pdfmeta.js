// Metadados de PDFs na importação: info do documento (pdf-lib) e DOI/arXiv/ISBN/título nas primeiras páginas.
// Texto: pdf.js (se disponível) com fallback próprio (inflate dos streams + operadores Tj/TJ).
'use strict';
const fs = require('fs');
const zlib = require('zlib');
const ids = require('../src/library-core/identifiers');

async function pdfInfo(buf) {
  try {
    const { PDFDocument } = require('pdf-lib');
    const doc = await PDFDocument.load(buf, { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: false });
    const clean = (s) => (s || '').replace(/\0/g, '').trim();
    return { title: clean(doc.getTitle()), author: clean(doc.getAuthor()), subject: clean(doc.getSubject()), keywords: clean(doc.getKeywords()), creationDate: doc.getCreationDate() || null, pages: doc.getPageCount() };
  } catch { return { title: '', author: '', subject: '', keywords: '', creationDate: null, pages: 0 }; }
}

function unescapePdfString(s) {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_m, c) => ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' }[c] || String.fromCharCode(parseInt(c, 8))));
}
// extração mínima: funciona para PDFs com fontes simples (suficiente para achar DOI/arXiv/título)
function fallbackText(buf, maxChars = 60000) {
  const raw = buf.toString('latin1');
  const parts = [];
  let total = 0;
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    let data = buf.subarray(start, end);
    let text;
    try { text = zlib.inflateSync(data).toString('latin1'); } catch { text = data.toString('latin1'); }
    if (!/\b(?:Tj|TJ)\b/.test(text)) continue;
    let out = '';
    for (const t of text.matchAll(/\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*Tj/g)) {
      if (t[1] != null) out += [...t[1].matchAll(/\(((?:[^()\\]|\\.)*)\)|(-?\d+(?:\.\d+)?)/g)].map((x) => (x[1] != null ? unescapePdfString(x[1]) : Number(x[2]) < -200 ? ' ' : '')).join('');
      else if (t[2] != null) out += unescapePdfString(t[2]);
      else out += Buffer.from(t[3].replace(/\s+/g, ''), 'hex').toString('latin1');
      out += '\n';
    }
    parts.push(out);
    total += out.length;
    if (total > maxChars) break;
  }
  return parts.join('\n');
}

// pdf.js para o processo principal: no app empacotado o node_modules de desenvolvimento não existe; scripts/build.js copia
// legacy/build/pdf.mjs + pdf.worker.mjs para pdfjs/lib/ (descompactados do asar: asarUnpack em package.json).
let pdfjsPromise = null;
function loadPdfjs() {
  if (pdfjsPromise) return pdfjsPromise;
  const { pathToFileURL } = require('url');
  const path = require('path');
  const local = path.join(__dirname, '..', 'pdfjs', 'lib', 'pdf.mjs').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  pdfjsPromise = (fs.existsSync(local) ? import(pathToFileURL(local).href) : import('pdfjs-dist/legacy/build/pdf.mjs'))
    .catch(() => import('pdfjs-dist/legacy/build/pdf.mjs'));
  return pdfjsPromise;
}

async function pdfjsText(buf, pages) {
  const pdfjs = await loadPdfjs();
  const loading = pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, isEvalSupported: false, verbosity: 0, disableFontFace: true });
  const doc = await loading.promise;
  const out = [];
  try {
    for (let p = 1; p <= Math.min(pages, doc.numPages); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      let line = '', y = null;
      const pageLines = [];
      for (const it of tc.items) {
        if (it.str == null) continue;
        const iy = it.transform ? Math.round(it.transform[5]) : 0;
        if (y !== null && Math.abs(iy - y) > 2) { pageLines.push({ text: line.trim() }); line = ''; }
        y = iy;
        line += it.str + (it.hasEOL ? '\n' : '');
      }
      if (line.trim()) pageLines.push({ text: line.trim() });
      out.push(pageLines.map((l) => l.text).join('\n'));
    }
  } finally { try { await doc.destroy(); } catch { /* ignora */ } }
  return { text: out.join('\n\n'), pages: doc.numPages };
}

async function extractText(buf, pages = 3) {
  try {
    const r = await Promise.race([pdfjsText(buf, pages), new Promise((_res, rej) => setTimeout(() => rej(new Error('timeout')), 15000))]);
    if (r.text && r.text.trim().length > 20) return r;
  } catch { /* cai no fallback */ }
  return { text: fallbackText(buf), pages: 0 };
}

// Retorna { doi, arxiv, isbn, title, author, pages, info } a partir do caminho ou dos bytes do PDF.
async function extractPdfIdentifiers(fileOrBuf, opts = {}) {
  const buf = Buffer.isBuffer(fileOrBuf) ? fileOrBuf : fs.readFileSync(fileOrBuf);
  const info = await pdfInfo(buf);
  const { text, pages } = await extractText(buf, opts.pages || 3);
  const res = { doi: '', arxiv: '', isbn: '', title: '', author: '', pages: info.pages || pages || 0, info, text: text.slice(0, 20000) };
  // metadados do documento primeiro (alguns editores gravam o DOI em Subject/Keywords)
  for (const s of [info.subject, info.keywords, info.title]) { const d = ids.normalizeDoi(s); if (d && !res.doi) res.doi = d; }
  const flat = text.replace(/-\n(?=[a-z0-9])/g, '').replace(/\s*\n\s*(?=[^\n]*\/)/g, ' ');
  if (!res.doi) { const found = ids.detect(text.replace(/doi\s*:\s*\n?\s*/gi, 'doi:')).find((x) => x.type === 'doi') || ids.detect(flat).find((x) => x.type === 'doi'); if (found) res.doi = found.value; }
  const ax = /arXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)/i.exec(text);
  if (ax) res.arxiv = ax[1];
  const isb = /ISBN[-: ]*(?:1[03])?[-: ]*([0-9Xx][0-9Xx -]{8,16}[0-9Xx])/i.exec(text);
  if (isb) res.isbn = ids.normalizeIsbn(isb[1]);
  // título: metadados (se plausível) ou primeira linha longa da primeira página
  const plausible = (t) => t && t.length > 6 && !/^(microsoft word|untitled|document|slide|\w+\.(?:pdf|docx?|tex)$)/i.test(t);
  if (plausible(info.title)) res.title = info.title;
  else { const l = text.split(/\n/).map((x) => x.trim()).find((x) => x.length > 15 && x.length < 220 && !/^(https?:|doi|arxiv|www\.)/i.test(x)); if (l) res.title = l; }
  res.author = info.author;
  return res;
}

module.exports = { extractPdfIdentifiers, fallbackText, pdfInfo, extractText };
