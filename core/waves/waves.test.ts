// Area: weather
import { describe, expect, it } from 'vitest';
import { crestsOver, levelsAt } from './crests';
import { blurred, drawnSea, wavelength } from './drawn';
import { carryIn, compose, measure, modelShare, type Lakes, type WaveGrid } from './field';
import { along, grown, joined, madeByWind, nearestWet, openWater, WAYS, type WaterGrid } from './growth';
import { blendSeas, meanFrom, seaOf, surfHeight, swellHeight } from './sea';

describe('a sea and its parts', () => {
  it('holds the parts that count, highest first, and their energy adds up', () => {
    const s = seaOf({ h: 5, t: 12, from: 240, swell: { h: 3, t: 14, from: 250 }, wind: { h: 4, t: 8, from: -160 }, second: { h: 0.01, t: 9, from: 0 } })!;
    expect(s.trains.map((x) => x.kind)).toEqual(['wind', 'swell']);
    expect(s.trains[0]!.from).toBe(200);
    expect(swellHeight(s)).toBeCloseTo(3);
    expect(Math.hypot(...s.trains.map((x) => x.h))).toBeCloseTo(s.h);
  });
  it('has none where the model has none', () => expect(seaOf({ h: NaN, t: 8, from: 0 })).toBeNull());
  it('means directions across north', () => expect(meanFrom([{ from: 350, weight: 1 }, { from: 10, weight: 1 }]) % 360).toBeCloseTo(0));
  it('blends two seas by energy', () => {
    const a = seaOf({ h: 4, t: 10, from: 270 })!, b = seaOf({ h: 0, t: 2, from: 270 })!;
    expect(blendSeas(a, b, 0.25)!.h).toBeCloseTo(2);
    expect(blendSeas(a, null, 0)).toBe(a);
  });
  it('breaks higher at a beach that faces the swell, and not at one that faces away', () => {
    const s = seaOf({ h: 2, t: 14, from: 230, swell: { h: 2, t: 14, from: 230 } })!;
    expect(surfHeight(s, 230)).toBeGreaterThan(2);
    expect(surfHeight(s, 230)).toBeGreaterThan(surfHeight(s, 290));
    expect(surfHeight(s, 50)).toBe(0);
  });
});

describe('waves the wind makes', () => {
  // A lake 40 squares long (north to south) and 6 wide, half a kilometre a square.
  const lake: WaterGrid = { width: 20, height: 50, km: 0.5, data: new Uint8Array(1000).map((_, k) => (k % 20 >= 7 && k % 20 < 13 && k >= 100 && k < 900 ? 255 : 0)) };
  it('grow with the wind, the water crossed and the hours', () => {
    const base = grown(11, 20, 6);
    expect(grown(17, 20, 6).h).toBeGreaterThan(base.h);
    expect(grown(11, 60, 6).h).toBeGreaterThan(base.h);
    expect(grown(11, 20, 0.5).h).toBeLessThan(base.h);
    // 11 m/s (40 km/h) over 20 km: about 0.6 m and 3 s by the manual's own curves.
    expect(base.h).toBeGreaterThan(0.4); expect(base.h).toBeLessThan(0.9);
    expect(base.t).toBeGreaterThan(2); expect(base.t).toBeLessThan(4);
  });
  it('come highest from a wind down the lake', () => {
    const south = openWater(lake, 10, 11), from = (u: number, v: number) => madeByWind(Array.from({ length: 10 }, () => ({ u, v })), south)!;
    expect(south).toHaveLength(WAYS);
    // At the north end: a wind from the south crosses the lake, one from the north does not.
    expect(from(0, 40).h).toBeGreaterThan(from(0, -40).h);
    expect(Math.abs(((from(0, 40).from - 180 + 540) % 360) - 180)).toBeLessThan(25);
  });
  it('finds the lake, its nearest water and places down it', () => {
    expect(joined(lake, 10, 20)!.count).toBe(240);
    expect(nearestWet(lake, 4, 20, 6)).toEqual([7, 20]);
    const down = along(lake, joined(lake, 10, 20)!.data, 5);
    expect(down).toHaveLength(5);
    expect(down[0]!.y).toBeLessThan(down[4]!.y);
  });
});

describe('the picture of a view', () => {
  const grid = (h: (i: number) => number): WaveGrid => { const n = 10, all = (f: (i: number) => number) => Float32Array.from({ length: n * n }, (_, k) => f(k % n)); return { bbox: [-130, 48, -129, 49], nx: n, ny: n, h: all(h), t: all((i) => (Number.isFinite(h(i)) ? 9 : NaN)), e: all(() => 1), n: all(() => 0) }; };
  const model = grid((i) => (i < 5 ? 3 : NaN));
  it('carries the sea a little way in over the coast, no further', () => {
    const f = carryIn(model, 2);
    expect(f.h[4]).toBe(3); expect(f.h[6]).toBeCloseTo(3); expect(f.off[6]).toBe(2); expect(f.h[8]).toBeNaN();
  });
  it('gives way from the model to the wind with distance', () => {
    expect(modelShare(1, 2.5)).toBe(1); expect(modelShare(7, 2.5)).toBeCloseTo(0.5, 1); expect(modelShare(20, 2.5)).toBe(0);
  });
  it('keeps a coarse model out of the inlets of one that stands alone', () => {
    const fine = { ...carryIn(model, 1), alone: [[-131, 47, -128, 50]] as const }, coarse = carryIn(grid(() => 6), 0), at = (p: { h: Float32Array }, i: number) => p.h[50 + i]!;
    const p = compose([-130, 48, -129, 49], 10, 10, [fine, coarse], null);
    expect(at(p, 2)).toBeCloseTo(3); expect(at(p, 8)).toBeNaN();
    expect(at(compose([-130, 48, -129, 49], 10, 10, [carryIn(model, 1), coarse], null), 8)).toBeCloseTo(6);
  });
  it('works a lake out from the wind, never from a sea model', () => {
    const merc = [(-130 + 180) / 360, 0, (-129 + 180) / 360, 1] as const, y = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
    const lakes: Lakes = { merc: [merc[0], y(49), merc[2], y(48)], water: { width: 64, height: 64, km: 1.2, data: new Uint8Array(4096).fill(255) }, fresh: new Uint8Array(4096).fill(255) }, box = [-130, 48, -129, 49] as const;
    const work = measure(lakes, box, 10, 10, () => true);
    let step = work.next();
    while (!step.done) step = work.next();
    const p = compose(box, 10, 10, [carryIn(grid(() => 6), 0)], { openings: step.value, winds: () => Array.from({ length: 10 }, () => ({ u: 30, v: 0 })) });
    expect(p.h[55]).toBeGreaterThan(0.1); expect(p.h[55]).toBeLessThan(3);
    expect(p.e[55]).toBeGreaterThan(0.8);
  });
  // Kaden, Jan 1 2027: "The waves also are buggy when zooming in and out".
  it('lets a grid held from before stand in, and give way towards its edge to the next', () => {
    const old = { ...carryIn(grid(() => 2), 0), standIn: true }, world = { ...carryIn(grid(() => 6), 0), bbox: [-140, 40, -120, 60] as const };
    const p = compose([-131, 47, -128, 50], 30, 30, [old, world], null), at = (i: number) => p.h[15 * 30 + i]!;
    expect(at(15)).toBeCloseTo(2); expect(at(2)).toBeCloseTo(6);
    for (let i = 1; i < 30; i++) expect(Math.abs(at(i) - at(i - 1)), `no edge at ${i}`).toBeLessThan(3.2);
    expect(at(10)).toBeGreaterThan(2); expect(at(10)).toBeLessThan(6);
  });
  // Kaden, Dec 27 2026: "waves and tides shore lines don’t match to the land very well".
  it('carries the waves over the shore, for the map’s own shoreline to cut', () => {
    const half = Uint8Array.from({ length: 4096 }, (_, k) => (k % 64 < 32 ? 255 : 0)), y = (lat: number) => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2, box = [-130, 48, -129, 49] as const;
    const work = measure({ merc: [50 / 360, y(49), 51 / 360, y(48)], water: { width: 64, height: 64, km: 1.2, data: half }, fresh: half }, box, 10, 10, () => true);
    let step = work.next();
    while (!step.done) step = work.next();
    const p = compose(box, 10, 10, [], { openings: step.value, winds: () => Array.from({ length: 10 }, () => ({ u: 30, v: 0 })) });
    expect(p.h[54]).toBeGreaterThan(0.1);
    expect(p.cover[55]).toBe(1); expect(p.h[55]).toBeGreaterThan(0.1);
    expect(p.cover[59], 'only a little way').toBe(0);
  });
  // Kaden, Dec 27 2026: "panning and zooming causes them to loose that color and go the base blue again".
  it('keeps the last picture’s waves on lakes while the next box’s are worked out', () => {
    const sea = carryIn(grid((i) => (i < 2 ? 6 : NaN)), 0), lake = { ...grid(() => 0.4), cover: new Float32Array(100).fill(1) };
    const p = compose([-129.8, 48.2, -128.8, 49.2], 10, 10, [sea], null, lake);
    expect(p.h[25]).toBeCloseTo(0.4);
    expect(p.cover[99], 'nothing made up beyond what was known').toBe(0);
    expect(compose([-130, 48, -129, 49], 10, 10, [sea], null, lake).h[50], 'the forecast’s own sea wins').toBeCloseTo(6);
    expect(compose([-130, 48, -129, 49], 10, 10, [sea], null).cover[55]).toBe(0);
  });
});

describe('what is drawn', () => {
  it('stands crests only where there are waves, and in the same places when the map moves a little', () => {
    const sea = { h: 3, t: 10, e: 1, n: 0, km: 0 }, over = (dx: number) => crestsOver([0.15 + dx, 0.34, 0.16 + dx, 0.36], 7, (x) => (x < 0.155 ? sea : null));
    const a = over(0), b = over(0.0005);
    expect(a.length).toBeGreaterThan(3);
    expect(a.every((c) => c.x < 0.155)).toBe(true);
    const kept = a.filter((c) => b.some((k) => Math.abs(k.x - c.x) < 1e-9 && Math.abs(k.y - c.y) < 1e-9));
    expect(kept.length).toBeGreaterThan(a.length * 0.6);
  });
  it('gives the 3D sea the forecast’s height, period and way', () => {
    const s = drawnSea([{ h: 4, t: 14, from: 270 }], 20), [e, n, h, pace] = s.waves;
    // From the west: the first wave runs east, at its own pace and true length.
    expect(e).toBeGreaterThan(0); expect(Math.abs(n!)).toBeLessThan(1e-6);
    expect((2 * Math.PI) / pace!).toBeCloseTo(14); expect((2 * Math.PI) / e!).toBeCloseTo(wavelength(14), 0);
    expect(s.stretch).toBe(1); expect(s.larger).toBe(4); expect(h).toBeGreaterThan(0);
    // The parts together have the forecast's height: four times the spread of the surface.
    let spread = 0;
    for (let i = 0; i < s.waves.length; i += 4) spread += s.waves[i + 2]! ** 2 / 2;
    expect(4 * Math.sqrt(spread)).toBeCloseTo(4, 1);
  });
  it('draws a lake’s short waves longer, at their own pace, and a calm lake flatter', () => {
    const calm = drawnSea([{ h: 0.1, t: 1.5, from: 0 }], 50), rough = drawnSea([{ h: 0.8, t: 3, from: 0 }], 50), steep = (s: typeof calm, h: number, t: number) => (h * s.larger) / (wavelength(t) * s.stretch);
    expect(calm.stretch).toBeGreaterThan(5);
    expect((2 * Math.PI) / calm.waves[3]!).toBeCloseTo(1.5);
    expect(steep(calm, 0.1, 1.5)).toBeLessThan(steep(rough, 0.8, 3) / 2);
  });
  // Kaden, Jan 1 2027: "The waves also are buggy when zooming in and out".
  it('has the same short waves just before and just after any zoom, none of them stretched', () => {
    const lake = [{ h: 0.3, t: 2.5, from: 300 }], real = wavelength(2.5);
    let was = drawnSea(lake, real * 2);
    for (let z = 0.02; z < 3; z += 0.02) {
      const now = drawnSea(lake, real * 2 * 2 ** z);
      now.ids.forEach((id, i) => {
        const k = was.ids.indexOf(id), h = now.waves[i * 4 + 2]!;
        if (!id) return;
        if (k < 0) expect(h, 'a new length starts from nothing').toBeLessThan(0.01);
        else { expect(now.waves[i * 4]).toBe(was.waves[k * 4]); expect(Math.abs(h - was.waves[k * 4 + 2]!)).toBeLessThan(0.01); }
      });
      was = now;
    }
  });
  it('gives the lines along the waves the highest train’s own wave, at every length drawn', () => {
    const own = (s: ReturnType<typeof drawnSea>, i: number) => (Math.atan2(s.waves[i * 4]!, -s.waves[i * 4 + 1]!) * 180) / Math.PI;
    const sea = [{ h: 1, t: 5, from: 200 }, { h: 3, t: 12, from: 270 }];
    for (const least of [20, 300, 600]) {
      const s = drawnSea(sea, least), [a, much, b, rest] = s.lead;
      for (const i of rest ? [a, b] : [a]) { expect(own(s, i)).toBeCloseTo(90); expect((2 * Math.PI) / s.waves[i * 4 + 3]!).toBeCloseTo(12); }
      expect(Math.hypot(much, rest)).toBeCloseTo(1);
    }
  });
  it('lets one lattice of crests give way to the next, and never leaves a zoom without one', () => {
    expect(levelsAt(9.1)).toEqual([9]); expect(levelsAt(9.4)).toEqual([9, 9.5]); expect(levelsAt(9.5)).toEqual([9.5]);
    const sea = { h: 3, t: 10, e: 1, n: 0 }, ids = (z: number) => crestsOver([0.15, 0.34, 0.16, 0.36], z, () => sea).map((c) => c.id), before = new Set(ids(7.45)), after = ids(7.52);
    expect(after.length).toBeGreaterThan(20); expect(after.every((k) => before.has(k))).toBe(true);
  });
  it('blurs a shore evenly and keeps the middle', () => {
    const d = new Uint8Array(400).map((_, k) => (k % 20 < 10 ? 0 : 255)), b = blurred(d, 20, 20, 3);
    expect(b[200]).toBeLessThan(20); expect(b[219]).toBeGreaterThan(235); expect(Math.abs(b[210]! + b[209]! - 255)).toBeLessThan(12);
  });
});
