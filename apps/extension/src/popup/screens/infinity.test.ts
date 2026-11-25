import { describe, expect, it } from 'vitest';
import { INFINITY_VIEWBOX, infinityFacets } from './infinity';

describe('infinityFacets', () => {
  const facets = infinityFacets(36);

  it('cuts the ribbon into 4 triangles per segment', () => {
    expect(facets).toHaveLength(36 * 4);
    for (const f of facets) expect(f.points.split(' ')).toHaveLength(3);
  });

  it('keeps every vertex inside the view box', () => {
    for (const f of facets) {
      for (const pair of f.points.split(' ')) {
        const [x, y] = pair.split(',').map(Number) as [number, number];
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(INFINITY_VIEWBOX.width);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(INFINITY_VIEWBOX.height);
      }
    }
  });

  it('shades faces differently (so it reads as facets) within 0..1', () => {
    const lights = facets.map((f) => f.light);
    expect(Math.min(...lights)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...lights)).toBeLessThanOrEqual(1);
    expect(new Set(lights.map((l) => l.toFixed(2))).size).toBeGreaterThan(4);
  });

  it('draws far facets before near ones, so the upper strand covers the lower', () => {
    const depths = facets.map((f) => f.depth);
    expect(depths).toEqual([...depths].sort((a, b) => a - b));
  });
});
