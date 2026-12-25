import { describe, expect, it } from 'vitest';
import { HeightGrid } from '../../render/effects/height-grid';
import { shapeWind, windClock, type WindShape } from './shape-wind';

const M = 2.6e7; // metres per mercator unit in BC
const CALM: WindShape = { terrain: 0, gusty: 0, gust: 0, gustSize: 1 };

describe('gusts', () => {
  const wind = (kmhOf: (x: number) => [number, number]) => {
    let now = 0;
    const clock = windClock(() => 30, () => 270, () => 10, () => now);
    const fn = shapeWind((x, _y, out) => { [out[0], out[1]] = kmhOf(x); }, () => ({ ...CALM, gust: 0.25 }), new HeightGrid(4), () => M, clock);
    const out = new Float32Array(2);
    return { at: (x: number, y: number): [number, number] => { fn(x, y, out); return [out[0]!, out[1]!]; }, pass: (s: number) => { now += s; }, clock };
  };

  // Kaden, Dec 24, 2026 ("all squiggly"): the gusts were found from each streak's own heading times its distance from
  // the edge of the world, so a hair's turn in the wind shuffled them.
  it('change gently from place to place, even where the wind is turning', () => {
    const w = wind((x) => { const a = (x - 0.16) * 4000; return [30 * Math.cos(a), 30 * Math.sin(a)]; });
    let before = w.at(0.16, 0.34);
    for (let i = 1; i < 400; i++) {
      const here = w.at(0.16 + (i * 20) / M, 0.34); // every 20 m
      expect(Math.hypot(here[0] - before[0], here[1] - before[1])).toBeLessThan(1.5);
      before = here;
    }
  });

  it('are carried by the distance gone, which only adds up', () => {
    const w = wind(() => [30, 0]);
    expect(w.clock.carriedM()).toBe(0);
    w.pass(0.1);
    expect(w.clock.carriedM()).toBeCloseTo(30);
    w.pass(60); // the page was hidden: no leap
    expect(w.clock.carriedM()).toBeLessThan(70);
    expect(w.clock.towards()[0]).toBeCloseTo(1); // from the west, so towards the east
  });
});

describe('hills', () => {
  it('turn the wind smoothly where it meets a slope head on', () => {
    const grid = new HeightGrid(8);
    grid.fill([0.16, 0.34, 0.161, 0.341], (x) => (x - 0.16) * M * 0.5); // rising to the east
    let v = 0;
    const fn = shapeWind((_x, _y, out) => { out[0] = 30; out[1] = v; }, () => ({ ...CALM, terrain: 0.2 }), grid, () => M, windClock(() => 30, () => 270, () => 1));
    const north = (n: number) => { v = n; const out = new Float32Array(2); fn(0.1605, 0.3405, out); return out[1]!; };
    expect(Math.abs(north(0.1) - north(-0.1))).toBeLessThan(0.5);
    expect(north(15)).toBeGreaterThan(15);
  });
});
