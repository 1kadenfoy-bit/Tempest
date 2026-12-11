// Task 18 (Dec 11): the banded containment test in core/sources/plan.ts gives the same
// answer as the test it replaced. `inRingBefore` is plan.ts's inRing exactly
// as it was on main before (at ec18e0f, box check included).
import { describe, expect, it } from 'vitest';
import { modelEntries } from './catalogue';
import { holds, NONE, regionBoxes, type SourceMask } from '../../core/sources/plan';
import { areaContains, boxPoints, coverage, touches, type Area, type Box, type Ring } from '../../core/sources/area';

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

// Task 15 (Dec 11): every area test in the app uses the quick test now (core/sources/area.ts).
// `areaContainsBefore` is area.ts's own test as it was on main before (at c262bc5: no box
// check); `regionBoxesBefore` is plan.ts's regionBoxes as it was.
function inRingPlain(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const areaContainsBefore = (area: Area, lon: number, lat: number) =>
  !!area.world || area.rings.some((r) => inRingPlain(r, lon, lat) || inRingPlain(r, lon + 360, lat) || inRingPlain(r, lon - 360, lat));
const coverageBefore = (area: Area, box: Box) => (area.world ? 1 : boxPoints(box).filter(([x, y]) => areaContainsBefore(area, x, y)).length / boxPoints(box).length);

const toLon = (x: number) => x * 360 - 180;
const toLat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
function regionBoxesBefore(m: SourceMask): Map<string, Box> {
  const [x0, y0, x1, y1] = m.merc;
  const out = new Map<string, Box>();
  for (let j = 0; j < m.height; j++) {
    for (let i = 0; i < m.width; i++) {
      const k = m.data[j * m.width + i]!;
      if (k === NONE) continue;
      const id = m.ids[k]!;
      const w = toLon(x0 + (i / m.width) * (x1 - x0)), e = toLon(x0 + ((i + 1) / m.width) * (x1 - x0));
      const n = toLat(y0 + (j / m.height) * (y1 - y0)), s = toLat(y0 + ((j + 1) / m.height) * (y1 - y0));
      const b = out.get(id);
      if (!b) out.set(id, [w, s, e, n]);
      else { if (w < b[0]) b[0] = w; if (s < b[1]) b[1] = s; if (e > b[2]) b[2] = e; if (n > b[3]) b[3] = n; }
    }
  }
  return out;
}

describe('every area test uses the quick test, with the same answers (task 15)', () => {
  const areas = modelEntries().map((m) => ({ id: m.id, area: m.area }));

  it('areaContains: inside and outside as before on every model’s outline, at random spots, corners and edges', () => {
    const rnd = random(15);
    for (const { id, area } of areas) {
      const spots: [number, number][] = [];
      for (let k = 0; k < 4000; k++) spots.push([-200 + rnd() * 400, -90 + rnd() * 180]);
      for (const r of area.rings) {
        for (let i = 0; i < r.length; i += Math.max(1, Math.floor(r.length / 400))) {
          const [x, y] = r[i]!;
          const [x2, y2] = r[(i + 1) % r.length]!;
          spots.push([x, y], [(x + x2) / 2, (y + y2) / 2], [x + 1e-9, y], [x, y - 1e-9], [x - 0.01, y + 0.01], [x - 1e-7, y], [x + 1e-7, y]);
        }
      }
      spots.push([NaN, 50], [-123, NaN], [Infinity, 0], [-123, 90], [-123, -90]);
      for (const [x, y] of spots) expect(areaContains(area, x, y), `${id} at ${x},${y}`).toBe(areaContainsBefore(area, x, y));
    }
  });

  it('coverage and touches: the same shares for views from close in to the whole globe', () => {
    const rnd = random(16);
    const boxes: Box[] = [[-123.2, 49.2, -122.8, 49.5], [-140, 40, -100, 65], [-180, -85, 180, 85], [170, -50, -170, -30], [5, 44, 12, 48], [-10, 30, 40, 70]];
    for (let k = 0; k < 60; k++) {
      const w = -180 + rnd() * 360, s = -80 + rnd() * 150, size = 0.2 + rnd() * 80;
      boxes.push([w, s, w + size > 180 ? w + size - 360 : w + size, Math.min(85, s + size * 0.6)]);
    }
    for (const { id, area } of areas) for (const b of boxes) {
      expect(coverage(area, b), `${id} over ${b}`).toBe(coverageBefore(area, b));
      expect(touches(area, b), `${id} touches ${b}`).toBe(coverageBefore(area, b) > 0 || area.rings.some((r) => r.some(([x, y]) => b[1] <= y && y <= b[3] && (b[2] >= b[0] ? ((x + 540) % 360) - 180 >= b[0] && ((x + 540) % 360) - 180 <= b[2] : ((x + 540) % 360) - 180 >= b[0] || ((x + 540) % 360) - 180 <= b[2]))));
    }
  });

  it('regionBoxes: the same boxes as before, square for square', () => {
    const rnd = random(17);
    for (let t = 0; t < 40; t++) {
      const width = 20 + Math.floor(rnd() * 200), height = 10 + Math.floor(rnd() * 300);
      const ids = ['a', 'b', 'c'];
      const data = Uint8Array.from({ length: width * height }, () => { const r = rnd(); return r < 0.1 ? NONE : Math.floor(r * 3); });
      const x0 = rnd() * 1.2 - 0.1, y0 = rnd() * 0.5;
      const m: SourceMask = { merc: [x0, y0, x0 + 0.01 + rnd() * 0.9, Math.min(1, y0 + 0.01 + rnd() * 0.5)], width, height, data, ids };
      expect([...regionBoxes(m)]).toEqual([...regionBoxesBefore(m)]);
    }
  });
});
