// Render the extension icons (PNG) from the logo geometry, with no image dependencies.
//   node scripts/build-icons.mjs
// Output: apps/extension/public/icons/icon-{16,32,48,128}.png
//
// Logo (96×96 design units, same as the EIP-6963 SVG in src/inpage/provider.ts):
//   blue rounded square (radius 20) with a white "A" (outer outline + triangular counter).
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

const OUT = resolve(import.meta.dirname, '..', 'apps', 'extension', 'public', 'icons');
const SIZES = [16, 32, 48, 128];
const BG = [0x2f, 0x5b, 0xea];
const FG = [0xff, 0xff, 0xff];

const A_OUTER = [
  [48, 20],
  [26, 76],
  [37, 76],
  [41, 65],
  [55, 65],
  [59, 76],
  [70, 76],
];
const A_HOLE = [
  [44, 56],
  [48, 44],
  [52, 56],
];

function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inRoundedSquare(x, y, size = 96, r = 20) {
  if (x < 0 || y < 0 || x > size || y > size) return false;
  const cx = x < r ? r : x > size - r ? size - r : x;
  const cy = y < r ? r : y > size - r ? size - r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function render(size) {
  const ss = 8; // supersamples per axis
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let bg = 0;
      let fg = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = ((px + (sx + 0.5) / ss) / size) * 96;
          const y = ((py + (sy + 0.5) / ss) / size) * 96;
          if (!inRoundedSquare(x, y)) continue;
          if (inPolygon(x, y, A_OUTER) && !inPolygon(x, y, A_HOLE)) fg++;
          else bg++;
        }
      }
      const total = ss * ss;
      const cover = (bg + fg) / total;
      const i = (py * size + px) * 4;
      for (let c = 0; c < 3; c++) {
        rgba[i + c] = cover ? Math.round((BG[c] * bg + FG[c] * fg) / (bg + fg)) : 0;
      }
      rgba[i + 3] = Math.round(cover * 255);
    }
  }
  return rgba;
}

function png(size, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const rows = [];
  for (let y = 0; y < size; y++) {
    rows.push(Buffer.from([0]), rgba.subarray(y * size * 4, (y + 1) * size * 4)); // filter: none
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

await mkdir(OUT, { recursive: true });
for (const size of SIZES) {
  const file = resolve(OUT, `icon-${size}.png`);
  const data = png(size, render(size));
  await writeFile(file, data);
  console.log(`wrote ${file} (${data.length} bytes)`);
}
