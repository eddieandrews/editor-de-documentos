// Gera build/icon.png (256x256): folha branca com linhas sobre um quadrado azul arredondado.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const N = 256;
const SS = 4; // supersampling para bordas suaves
const px = Buffer.alloc(N * N * 4);
const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const shade = (x, y) => {
  // folha com canto dobrado
  const inSheet = inRound(x, y, 70, 40, 186, 216, 10) && !(x > 150 && y < 40 + (x - 150));
  const fold = x > 150 && x < 186 && y > 40 && y < 76 && y >= 40 + (x - 150) - 0 && x <= 186;
  if (fold && y <= 76 && x >= 150 && y >= 40 + (x - 150)) return [200, 214, 236, 255];
  if (inSheet) {
    for (const [ly, w] of [[104, 82], [130, 82], [156, 82], [182, 56]]) if (y >= ly && y < ly + 9 && x >= 88 && x < 88 + w) return [24, 90, 189, 255];
    return [255, 255, 255, 255];
  }
  if (inRound(x, y, 16, 16, 240, 240, 44)) {
    const t = (x + y) / 512; // degradê azul
    return [Math.round(30 - 10 * t), Math.round(110 - 30 * t), Math.round(220 - 40 * t), 255];
  }
  return [0, 0, 0, 0];
};
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    const acc = [0, 0, 0, 0];
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = shade(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
      acc[0] += c[0] * c[3]; acc[1] += c[1] * c[3]; acc[2] += c[2] * c[3]; acc[3] += c[3];
    }
    const a = acc[3] / (SS * SS);
    const i = (y * N + x) * 4;
    px[i] = acc[3] ? acc[0] / acc[3] : 0;
    px[i + 1] = acc[3] ? acc[1] / acc[3] : 0;
    px[i + 2] = acc[3] ? acc[2] / acc[3] : 0;
    px[i + 3] = a;
  }
}
const chunk = (t, d) => {
  const b = Buffer.alloc(12 + d.length);
  b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8);
  b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)) >>> 0, 8 + d.length);
  return b;
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4);
const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(out);
