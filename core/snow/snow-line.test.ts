// Area: maps
import { describe, expect, it } from 'vitest';
import { lineOn, readingFor, snowLineAt, splitHeight, type SnowCells, wideLines } from './snow-line';

/** Squares near 50° N, 123° W every 50 m up to 2,000 m, white from `from`. */
function cells(from: number, lat = 50): SnowCells {
  const heights = Array.from({ length: 41 }, (_, i) => i * 50);
  return { lat: heights.map(() => lat), lon: heights.map(() => -123), heights, depths: heights.map((h) => (h >= from ? 0.4 : 0)) };
}
const station = (elevation: number, cm: number, more = {}) => ({ lat: 50.05, lon: -123, elevation, cm, trust: 1, ...more });

describe('the snow line', () => {
  it('splits white ground from bare with the least on the wrong side', () => {
    const marks = [[100, false], [200, false], [300, true], [400, false], [500, true], [600, true]].map(([height, white]) => ({ height: height as number, white: white as boolean, weight: 1 }));
    expect(splitHeight(marks)).toBe(250);
    expect(splitHeight(marks.map((m) => ({ ...m, white: true })))).toBe(-Infinity);
    expect(splitHeight(marks.map((m) => ({ ...m, white: false })))).toBe(Infinity);
    expect(splitHeight([])).toBeNull();
  });

  it('is the forecast’s where no station measures', () => {
    expect(snowLineAt(50, -123, cells(600), [])).toBe(575);
    expect(snowLineAt(50, -123, cells(600, 51), [])).toBeNull();
  });

  it('moves to agree with stations nearby', () => {
    expect(snowLineAt(50, -123, cells(600), [station(900, 0), station(1000, 0)])).toBeGreaterThan(1000);
    expect(snowLineAt(50, -123, cells(600), [station(310, 20)])).toBeLessThan(310);
  });

  it('leaves far stations, traces of snow and one faulty high sensor out of it', () => {
    expect(snowLineAt(50, -123, cells(600), [station(900, 0, { lat: 51 })])).toBe(575);
    expect(snowLineAt(50, -123, cells(600), [station(900, 3)])).toBe(575);
    expect(snowLineAt(50, -123, cells(600), [station(1600, 0)])).toBe(575);
  });

  it('is a number even where all is white or bare, clear of the ground there', () => {
    expect(snowLineAt(50, -123, cells(0), [])).toBe(-250);
    expect(snowLineAt(50, -123, cells(9000), [])).toBe(2250);
  });

  it('is guessed from a few stations while the forecast is on its way, and not from one or two', () => {
    const at = (elevation: number, cm: number) => ({ lat: 50, lon: -123, elevation, cm, trust: 1 });
    expect(snowLineAt(50, -123, null, [at(200, 0), at(800, 0), at(1200, 60)])).toBe(1000);
    expect(snowLineAt(50, -123, null, [at(200, 0), at(1200, 60)])).toBeNull();
    expect(snowLineAt(50, -123, null, [])).toBeNull();
  });

  it('blends from place to place, and passes over places without one', () => {
    const g = { west: -124, south: 50, step: 1, nx: 2, ny: 2, lines: Float32Array.of(200, 400, 600, 800) };
    expect(lineOn(g, -123.5, 50.5)).toBe(500);
    expect(lineOn(g, -124, 51)).toBe(600);
    expect(lineOn({ ...g, lines: Float32Array.of(200, NaN, 200, NaN) }, -123.5, 50.5)).toBe(200);
    expect(lineOn({ ...g, lines: new Float32Array(4).fill(NaN) }, -123.5, 50.5)).toBeNaN();
  });

  it('takes a station’s day: the middle of its last readings, trusted less for days ahead', () => {
    const day = Date.UTC(2026, 11, 24, 8), hour = 3_600_000, now = day + 12 * hour;
    const rows = [10, 10, 250, 12, 11].map((snowDepth, i) => ({ time: new Date(now - i * hour), snowDepth }));
    expect(readingFor(rows, day, now)).toEqual({ cm: 11, trust: 1 });
    expect(readingFor(rows, day + 48 * hour, now)).toEqual({ cm: 11, trust: 0.25 });
    expect(readingFor(rows, day - 48 * hour, now)).toBeNull();
    expect(readingFor([{ time: new Date(now), snowDepth: null }], day, now)).toBeNull();
  });
});

describe('the lines over a whole country', () => {
  /** Ground rising to the east from 0 to 1900 m, white from 1000 m in the south half and everywhere in the north. */
  const nx = 20, ny = 20, step = 0.2;
  const heights = Float32Array.from({ length: nx * ny }, (_, k) => (k % nx) * 100);
  const depths = Float32Array.from({ length: nx * ny }, (_, k) => (Math.floor(k / nx) >= 10 || (k % nx) >= 10 ? 0.6 : 0));
  const g = wideLines({ west: -120, south: 50, step, nx, ny, heights, depths });

  it('split white ground from bare, in the middle of each square', () => {
    expect([g.nx, g.ny, g.step]).toEqual([10, 10, 0.4]);
    expect(g.west).toBeCloseTo(-119.9, 6);
    expect(lineOn(g, -117.9, 50.9)).toBeGreaterThan(700);
    expect(lineOn(g, -117.9, 50.9)).toBeLessThan(1200);
  });

  it('are under the ground where all of it is white, over it where none is, and unknown without a forecast', () => {
    expect(lineOn(g, -116.3, 53.5)).toBeLessThan(1700);
    expect(lineOn(g, -119.9, 50.1)).toBeGreaterThan(0);
    const none = wideLines({ west: -120, south: 50, step, nx, ny, heights, depths: new Float32Array(nx * ny).fill(NaN) });
    expect(none.lines.every(Number.isNaN)).toBe(true);
  });
});
