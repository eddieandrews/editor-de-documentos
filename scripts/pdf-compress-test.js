// Teste de pdfedit/compress.js em Node puro (sem Electron): JPEG "grande" falso com recodificador simulado.
// Uso: node scripts/pdf-compress-test.js
const { PDFDocument } = require('pdf-lib');
const zlib = require('zlib');
const { compressPdf } = require('../pdfedit/compress');

const errors = [];
const check = (c, m) => { if (c) console.log(`PASS: ${m}`); else { errors.push(m); console.log(`FALHOU: ${m}`); } };

// JPEG sintético: SOI + SOF0 (dimensões) + dados aleatórios + EOI. O pdf-lib só lê as dimensões.
function fakeJpeg(w, h, bytes) {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  const body = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i++) body[i] = (i * 2654435761) >>> 24;
  return Buffer.concat([head, body, Buffer.from([0xff, 0xd9])]);
}

(async () => {
  const doc = await PDFDocument.create();
  const jpg = await doc.embedJpg(fakeJpeg(3000, 2000, 900000));
  const p = doc.addPage([595, 842]);
  p.drawImage(jpg, { x: 50, y: 400, width: 300, height: 200 }); // 3000 px em 300 pt = 720 dpi
  const small = doc.addPage([300, 300]);
  small.drawText('olá');
  doc.setTitle('Teste');
  const bytes = await doc.save({ useObjectStreams: false });

  let seen = null;
  const recode = async (img) => {
    seen = img;
    return { data: new Uint8Array(Math.round(img.targetWidth * img.targetHeight * 0.05)), width: img.targetWidth, height: img.targetHeight };
  };
  const r = await compressPdf(bytes, { quality: 'medium', recode });
  check(r.after < r.before * 0.5, `PDF menor (${r.before} -> ${r.after})`);
  check(r.recoded === 1 && r.images === 1, 'uma imagem recodificada');
  check(seen && seen.kind === 'jpeg' && seen.targetWidth === Math.ceil((300 / 72) * 150), `reamostrada para 150 dpi (alvo ${seen && seen.targetWidth} px)`);
  const re = await PDFDocument.load(r.bytes);
  check(re.getPageCount() === 2, 'PDF resultante é válido com 2 páginas');
  const info = [...re.context.enumerateIndirectObjects()].map(([, o]) => o).find((o) => o.dict && o.dict.get(require('pdf-lib').PDFName.of('Subtype'))?.toString() === '/Image');
  check(info && info.dict.get(require('pdf-lib').PDFName.of('Width')).asNumber() === seen.targetWidth, 'Width atualizado no XObject');

  const low = await compressPdf(bytes, { quality: 'low', recode });
  check(low.after <= r.after, 'qualidade baixa não é maior que a média');

  const none = await compressPdf(bytes, { quality: 'high', recode: async () => null });
  check(none.recoded === 0 && none.after <= none.before, 'sem recodificação nunca aumenta o arquivo');
  const dflt = zlib.deflateSync(Buffer.alloc(10)); // só garante zlib disponível
  check(dflt.length > 0, 'zlib ok');

  if (errors.length) { console.log(`\n${errors.length} falha(s)`); process.exit(1); }
  console.log('\nTudo certo.');
})().catch((e) => { console.error(e); process.exit(1); });
