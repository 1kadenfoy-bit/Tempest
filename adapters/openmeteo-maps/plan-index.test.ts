// Task 18 (Dec 11): the banded containment test in core/sources/plan.ts gives the same
// answer as the test it replaced. `inRingBefore` is plan.ts's inRing exactly
// as it was on main before (at ec18e0f, box check included).
import { describe, expect, it } from 'vitest';
import { modelEntries } from './catalogue';
import { holds } from '../../core/sources/plan';
import type { Area, Ring } from '../../core/sources/area';

function inRingBefore(ring: Ring, x: number, y: number): boolean {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [px, py] of ring) { if (px < w) w = px; if (px > e) e = px; if (py < s) s = py; if (py > n) n = py; }
  if (x < w || x > e || y < s || y > n) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const holdsBefore = (area: Area, lon: number, lat: number) =>
  !!area.world || area.rings.some((r) => inRingBefore(r, lon, lat) || inRingBefore(r, lon + 360, lat) || inRingBefore(r, lon - 360, lat));

function random(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

describe('Auto by area: the same picks, faster (task 18)', () => {
  const areas = modelEntries().map((m) => ({ id: m.id, area: m.area }));

  it('every model’s outline: inside and outside as before, at random spots and on its own corners and edges', () => {
    const rnd = random(5);
    for (const { id, area } of areas) {
      const spots: [number, number][] = [];
      for (let k = 0; k < 4000; k++) spots.push([-200 + rnd() * 400, -90 + rnd() * 180]);
      for (const r of area.rings) {
        for (let i = 0; i < r.length; i += Math.max(1, Math.floor(r.length / 400))) {
          const [x, y] = r[i]!;
          const [x2, y2] = r[(i + 1) % r.length]!;
          spots.push([x, y], [(x + x2) / 2, (y + y2) / 2], [x + 1e-9, y], [x, y - 1e-9], [x - 0.01, y + 0.01]);
        }
      }
      spots.push([NaN, 50], [-123, NaN], [Infinity, 0], [-123, 90], [-123, -90]);
      for (const [x, y] of spots) expect(holds(area, x, y), `${id} at ${x},${y}`).toBe(holdsBefore(area, x, y));
    }
  });

  it('a small hand-made ring, with spots on its edges, corners and band limits', () => {
    const ring: Ring = [[0, 0], [4, 0], [4, 3], [2, 1], [0, 3], [0, 0]];
    const area: Area = { name: 'test', rings: [ring] };
    for (let x = -1; x <= 5; x += 0.25) for (let y = -1; y <= 4; y += 3 / 256) expect(holds(area, x, y)).toBe(holdsBefore(area, x, y));
  });
});
