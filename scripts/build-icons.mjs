// Render every icon from the welcome page's low-poly infinity sign, with no image dependencies.
//   node scripts/build-icons.mjs
// Outputs:
//   apps/extension/public/icons/icon-{16,32,48,128}.png   extension and toolbar icons
//   assets/infinity-128.png                               the same 128 px image, for listings
//   apps/extension/src/inpage/wallet-icon.ts              the SVG dapps show (EIP-6963)
// All are transparent apart from the sign.
//
// Uses the welcome page's geometry (src/popup/screens/infinity.ts; Node strips the TypeScript
// types). Smaller sizes use fewer, larger facets, a thicker ribbon and brighter colours, so
// the shape still reads, including on a dark toolbar.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { infinityFacets } from '../apps/extension/src/popup/screens/infinity.ts';

const ROOT = resolve(import.meta.dirname, '..');
const ICONS = resolve(ROOT, 'apps', 'extension', 'public', 'icons');
const SS = 8; // supersamples per axis

/** Light theme accent (lit faces) and facet shadow. */
const DEEP = { lit: [0x2f, 0x5b, 0xea], shadow: [0x1c, 0x2a, 0x8c] };
/** Brighter pair for the small sizes. */
const BRIGHT = { lit: [0x5c, 0x84, 0xff], shadow: [0x2b, 0x46, 0xc8] };
const SEAM = [0xdc, 0xe4, 0xff];

/** pad and seam are in output pixels; seam is the half-width of the line between facets. */
const SIZES = [
  { size: 16, segments: 12, thickness: 2, pad: 0, seam: 0, strength: 0, colours: BRIGHT },
  { size: 32, segments: 14, thickness: 1.85, pad: 0, seam: 0.25, strength: 0.35, colours: BRIGHT },
  { size: 48, segments: 18, thickness: 1.65, pad: 1, seam: 0.25, strength: 0.45, colours: BRIGHT },
  { size: 128, segments: 22, thickness: 1.45, pad: 3, seam: 0.3, strength: 0.6, colours: DEEP },
];

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Facets (back to front) fitted into a size×size square: full width, centred vertically. */
function fitted({ size, segments, thickness, pad, colours }) {
  const facets = infinityFacets(segments, thickness).map((f) => ({
    pts: f.points.split(' ').map((p) => p.split(',').map(Number)),
    colour: mix(colours.shadow, colours.lit, f.light),
  }));
  const xs = facets.flatMap((f) => f.pts.map((p) => p[0]));
  const ys = facets.flatMap((f) => f.pts.map((p) => p[1]));
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((size - 2 * pad) / (maxX - minX), (size - 2 * pad) / (maxY - minY));
  const offX = (size - (maxX - minX) * scale) / 2 - minX * scale;
  const offY = (size - (maxY - minY) * scale) / 2 - minY * scale;
  for (const f of facets) f.pts = f.pts.map(([x, y]) => [x * scale + offX, y * scale + offY]);
  return facets;
}

const edge = ([ax, ay], [bx, by], x, y) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
function inside([a, b, c], x, y) {
  const s1 = edge(a, b, x, y);
  const s2 = edge(b, c, x, y);
  const s3 = edge(c, a, x, y);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
}
function distanceToSegment([ax, ay], [bx, by], x, y) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

function render(spec) {
  const { size, seam, strength } = spec;
  const facets = fitted(spec);
  /** Colour of one sample point, or null where the icon is transparent. */
  const sample = (x, y) => {
    for (let i = facets.length - 1; i >= 0; i--) {
      const { pts, colour } = facets[i];
      if (!inside(pts, x, y)) continue;
      if (!seam) return colour;
      const d = Math.min(
        distanceToSegment(pts[0], pts[1], x, y),
        distanceToSegment(pts[1], pts[2], x, y),
        distanceToSegment(pts[2], pts[0], x, y),
      );
      return d < seam ? mix(colour, SEAM, strength) : colour;
    }
    return null;
  };

  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      let hits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = sample(px + (sx + 0.5) / SS, py + (sy + 0.5) / SS);
          if (!c) continue;
          hits++;
          for (let k = 0; k < 3; k++) sum[k] += c[k];
        }
      }
      const i = (py * size + px) * 4;
      for (let k = 0; k < 3; k++) rgba[i + k] = hits ? Math.round(sum[k] / hits) : 0;
      rgba[i + 3] = Math.round((hits / (SS * SS)) * 255);
    }
  }
  return rgba;
}

function png(size, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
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

/** A square SVG of the sign. Kept small: it is part of inpage.js, injected into every page. */
function svg() {
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const spec = { size: 96, segments: 16, thickness: 1.65, pad: 2, colours: BRIGHT };
  const polygons = fitted(spec).map((f) => {
    const points = f.pts.map(([x, y]) => `${+x.toFixed(1)},${+y.toFixed(1)}`).join(' ');
    const colour = hex(f.colour);
    // The thin same-colour stroke hides hairline gaps between neighbouring triangles.
    return `<polygon points="${points}" fill="${colour}" stroke="${colour}" stroke-width=".3"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${polygons.join('')}</svg>`;
}

async function save(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
  console.log(`wrote ${path} (${data.length} bytes)`);
}

for (const spec of SIZES) {
  const image = png(spec.size, render(spec));
  await save(resolve(ICONS, `icon-${spec.size}.png`), image);
  if (spec.size === 128) await save(resolve(ROOT, 'assets', 'infinity-128.png'), image);
}

const dataUri = `data:image/svg+xml;base64,${Buffer.from(svg()).toString('base64')}`;
await save(
  resolve(ROOT, 'apps', 'extension', 'src', 'inpage', 'wallet-icon.ts'),
  `// Generated by scripts/build-icons.mjs. Do not edit by hand.
/** The icon dapps show for this wallet (EIP-6963): the low-poly infinity sign, as SVG. */
export const WALLET_ICON =
  '${dataUri}';
`,
);
