// Genera el icono base (1024×1024) de la app: un mapa de agentes en grises neutros.
// Después: pnpm --filter @ai-office/desktop tauri icon src-tauri/icons/icon-source.png
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const N = 1024;
const SS = 3; // supermuestreo para suavizar bordes
const px = Buffer.alloc(N * N * 4);

const rounded = (x, y, r, m) => {
  const dx = Math.max(Math.abs(x - N / 2) - (N / 2 - m - r), 0);
  const dy = Math.max(Math.abs(y - N / 2) - (N / 2 - m - r), 0);
  return Math.hypot(dx, dy) - r;
};
const segment = (x, y, ax, ay, bx, by) => {
  const vx = bx - ax,
    vy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - ax - t * vx, y - ay - t * vy);
};
const nodes = [
  [512, 300, 92, 250],
  [300, 700, 78, 215],
  [724, 700, 78, 215],
];
const color = (x, y) => {
  if (rounded(x, y, 200, 48) > 0) return null;
  let c = [38, 38, 38];
  const line = Math.min(
    segment(x, y, 512, 300, 300, 700),
    segment(x, y, 512, 300, 724, 700),
    segment(x, y, 300, 700, 724, 700),
  );
  if (line < 16) c = [140, 140, 140];
  for (const [cx, cy, r, g] of nodes) if (Math.hypot(x - cx, y - cy) < r) c = [g, g, g];
  if (Math.hypot(x - 512, y - 300) < 34) c = [38, 38, 38];
  return c;
};

for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    let r = 0,
      g = 0,
      b = 0,
      a = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const c = color(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS);
        if (c) {
          r += c[0];
          g += c[1];
          b += c[2];
          a++;
        }
      }
    }
    const i = (y * N + x) * 4;
    if (a) {
      px[i] = r / a;
      px[i + 1] = g / a;
      px[i + 2] = b / a;
      px[i + 3] = (255 * a) / (SS * SS);
    }
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0);
ihdr.writeUInt32BE(N, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const raw = Buffer.alloc(N * (N * 4 + 1));
for (let y = 0; y < N; y++) px.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4);
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(process.argv[2] ?? 'src-tauri/icons/icon-source.png', png);
