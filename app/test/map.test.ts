import { expect, test } from 'bun:test';
import { area, layout, type P } from '../web/plot.ts';

const names = ['Drupal', 'WordPress', 'Webflow and custom', 'Personal and tools'], make = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, district: i < n / 2 ? 0 : i < n * 0.8 ? 1 : i % 2 ? 2 : 3, weight: 1.75 + (i % 7) * 0.6 }));
const inside = (p: P[], w: number, h: number) => p.every(([x, y]) => x >= -0.5 && y >= -0.5 && x <= w + 0.5 && y <= h + 0.5);
test('60 projects each get one plot, inside the map, sized by their share, quickly', () => {
  for (const [w, h] of [[1100, 850], [700, 600], [380, 800]]) {
    const items = make(60), t = performance.now(), { plots } = layout(items, names, w, h); expect(performance.now() - t).toBeLessThan(1000);
    expect(new Set(plots.map(p => p.id)).size).toBe(60); expect(plots.every(p => inside(p.shape, w, h))).toBe(true);
    const big = items.filter(i => i.district === 0), of = (id: string) => area(plots.find(p => p.id === id)!.shape), heavy = big.filter(i => i.weight > 5).map(i => of(i.id)), light = big.filter(i => i.weight < 2).map(i => of(i.id));
    expect(Math.min(...heavy)).toBeGreaterThan(Math.max(...light));
  }
});
test('few projects, one project and none all work', () => { for (const n of [0, 1, 2, 5]) expect(layout(make(n), names, 900, 700).plots).toHaveLength(n); });
