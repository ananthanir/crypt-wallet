/**
 * A low-poly infinity sign, built the way a 3D artist would: a lemniscate for the spine, a
 * ribbon along it, and every piece of the ribbon cut into flat triangles. Each triangle gets a
 * brightness from a light direction, so the faces read as folded facets.
 *
 * Pure geometry (no React), so it can be unit-tested and rendered as SVG polygons.
 */
export interface Facet {
  /** SVG `points` attribute: "x,y x,y x,y". */
  points: string;
  /** 0 (in shadow) to 1 (facing the light). */
  light: number;
  /** Larger is nearer the viewer; draw facets in ascending order. */
  depth: number;
}

export const INFINITY_VIEWBOX = { width: 600, height: 260 } as const;

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (a: V3): V3 => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

const LIGHT = normalize([-0.55, -0.65, 0.55]);

/**
 * @param segments how many pieces the ribbon is cut into along its length
 * @param thickness ribbon width multiplier (small renderings such as icons need it thicker)
 */
export function infinityFacets(segments = 36, thickness = 1): Facet[] {
  const { width: W, height: H } = INFINITY_VIEWBOX;
  const cx = W / 2;
  const cy = H / 2;
  const span = 255; // half-width of the sign
  const ridge = 16; // how far the ribbon's centre line is raised above its edges

  // Bernoulli lemniscate: x = cos t / (1 + sin² t), y = sin t cos t / (1 + sin² t).
  // The strands cross at t = π/2 and 3π/2.
  const spine = (t: number): [number, number] => {
    const d = 1 + Math.sin(t) ** 2;
    return [(span * Math.cos(t)) / d, (span * 1.05 * Math.sin(t) * Math.cos(t)) / d];
  };

  // Three vertices across the ribbon (left edge, raised centre, right edge) at each cut.
  const rows: V3[][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = (2 * Math.PI * i) / segments;
    const [x, y] = spine(t);
    const [x2, y2] = spine(t + 1e-3);
    const [tx, ty] = [x2 - x, y2 - y];
    const len = Math.hypot(tx, ty) || 1;
    const [nx, ny] = [-ty / len, tx / len];
    // Thinner where the strands cross, so the ribbon looks twisted.
    const half = thickness * 30 * (0.5 + 0.5 * Math.abs(Math.cos(t)));
    // The strand at t = π/2 passes over the one at 3π/2.
    const z = 40 * Math.sin(t);
    rows.push([
      [cx + x - nx * half, cy + y - ny * half, z],
      [cx + x, cy + y, z + ridge],
      [cx + x + nx * half, cy + y + ny * half, z],
    ]);
  }

  const facets: Facet[] = [];
  const add = (a: V3, b: V3, c: V3) => {
    let n = normalize(cross(sub(b, a), sub(c, a)));
    if (n[2] < 0) n = [-n[0], -n[1], -n[2]]; // always face the viewer
    const light = Math.max(0, Math.min(1, dot(n, LIGHT)));
    facets.push({
      points: [a, b, c].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
      light,
      depth: (a[2] + b[2] + c[2]) / 3,
    });
  };

  for (let i = 0; i < segments; i++) {
    const [l0, c0, r0] = rows[i] as [V3, V3, V3];
    const [l1, c1, r1] = rows[i + 1] as [V3, V3, V3];
    // Two quads (left half, right half), each split into two triangles.
    add(l0, c0, l1);
    add(c0, c1, l1);
    add(c0, r0, c1);
    add(r0, r1, c1);
  }
  return facets.sort((a, b) => a.depth - b.depth);
}
