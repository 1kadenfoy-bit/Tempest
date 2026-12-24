// Area: routes
import { describe, expect, it } from 'vitest';
import { heightOn, hikePicture, type Ground, type Palette, type Scene } from './picture';

/** A cone 900 m high in the middle of flat ground, 25 m to a cell. */
const N = 240, CELL = 25;
const cone = (top = 900): Ground => ({
  width: N, height: N, cell: CELL,
  data: Float32Array.from({ length: N * N }, (_, k) => Math.max(0, top - Math.hypot((k % N) - 120, Math.floor(k / N) - 120) * 18)),
});
const palette: Palette = { forest: [40, 90, 60], treeline: [100, 120, 70], alpine: [140, 135, 130], snow: [245, 248, 250], water: [180, 205, 225], town: [200, 200, 200], sky: [210, 225, 240], haze: [240, 244, 248] };
const upFromSouth = Array.from({ length: 41 }, (_, i) => ({ x: 120, y: 160 - i }));
const scene = (over: Partial<Scene> = {}): Scene => ({ ground: cone(), route: upFromSouth, forestTop: 500, alpineFrom: 700, snowFrom: null, town: null, water: null, palette, ...over });
const at = (p: { pixels: Uint8ClampedArray }, w: number, x: number, y: number) => [...p.pixels.slice((y * w + x) * 4, (y * w + x) * 4 + 3)];

describe('the picture of a hike', () => {
  it('reads heights between the cells of the grid', () => {
    const g: Ground = { width: 2, height: 2, cell: 10, data: [0, 10, 20, 30] };
    expect(heightOn(g, 0.5, 0.5)).toBe(15);
    expect(heightOn(g, 5, 5)).toBe(30);
  });

  it('puts the sky over the mountain and paints every pixel', () => {
    const p = hikePicture(scene(), 60, 70);
    expect(at(p, 60, 30, 0)).toEqual([210, 225, 240]);
    for (let k = 3; k < p.pixels.length; k += 4) expect(p.pixels[k]).toBe(255);
  });

  it('looks up the route: the start low in the picture, the high point above it, in sight and inside', () => {
    const { route } = hikePicture(scene(), 118, 136);
    const first = route[0]!, last = route.at(-1)!;
    expect(last.y).toBeLessThan(first.y - 20);
    for (const p of route) {
      expect(p.seen).toBe(true);
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(118);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(136);
    }
  });

  it('hides what lies behind the mountain', () => {
    // From the foot over the top and part of the way down the far side: seen from the foot.
    const over = Array.from({ length: 91 }, (_, i) => ({ x: 120, y: 165 - i }));
    const { route } = hikePicture(scene({ route: over }), 118, 136);
    expect(route.slice(0, 50).every((p) => p.seen)).toBe(true);
    expect(route.at(-10)!.seen).toBe(false);
  });

  it('is white above the snow line only', () => {
    const w = 60, top = (s: number | null) => {
      const p = hikePicture(scene({ snowFrom: s }), w, 70);
      const peak = p.route.at(-1)!;
      return at(p, w, Math.round(peak.x), Math.round(peak.y) + 2);
    };
    expect(Math.min(...top(600))).toBeGreaterThan(Math.min(...top(null)) + 30);
    expect(top(5000)).toEqual(top(null));
  });

  it('paints a town in its own colour, not as forest', () => {
    const w = 60, foot = (town: Scene['town']) => { const p = hikePicture(scene({ town }), w, 70); return at(p, w, 30, 66); };
    const [r, g, b] = foot(new Uint8Array(N * N).fill(255)), wild = foot(null);
    expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThan(12);
    expect(wild[1]! - wild[0]!).toBeGreaterThan(15);
  });

  it('paints water where the map has it, though the heights there are not level', () => {
    const w = 60, p = hikePicture(scene({ water: new Uint8Array(N * N).fill(255) }), w, 70);
    const [r, , b] = at(p, w, 30, 66);
    expect(b! - r!).toBeGreaterThan(20);
  });

  it('draws a flat loop without a high point', () => {
    const loop = Array.from({ length: 30 }, (_, i) => ({ x: 30 + 8 * Math.cos(i / 4.6), y: 30 + 8 * Math.sin(i / 4.6) }));
    const { route } = hikePicture(scene({ route: loop }), 60, 70);
    expect(route.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
  });
});
