// Area: maps
import { describe, expect, it } from 'vitest';
import { metres, type LngLat } from './join';
import { routeSamples, hoursAlong } from './route';
import { courseFile, courseFileName, coursePoints, type Course } from './garmin';

// A made-up walk, not a real track.
const course: Course = {
  name: 'Lac à l’Épée & back',
  activity: 'hike',
  shape: 'loop',
  line: [[-123.1, 49.9], [-123.09, 49.91], [-123.1, 49.9]],
  samples: [
    { lng: -123.1, lat: 49.9, d: 0, e: 600, s: 0 },
    { lng: -123.09, lat: 49.91, d: 1325.5, e: 812.4, s: 10 },
    { lng: -123.1, lat: 49.9, d: 2651, e: 600, s: 0 },
  ],
  hours: [0, 0.5, 0.9],
  keys: [
    { n: 1, i: 0, name: 'Start', kind: 'start' },
    { n: 2, i: 1, name: 'A made-up peak whose name goes on and on', kind: 'peak' },
    { n: 3, i: 2, name: 'Back at the start', kind: 'end' },
  ],
};
const now = new Date('2026-12-25T18:00:00Z');

/** Reads a FIT file by Garmin's rules, written apart from the maker: messages as [number, { field: value }]. */
function readFit(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.length);
  const crc = (to: number) => {
    let c = 0;
    for (let i = 0; i < to; i++) { c ^= b[i]!; for (let k = 0; k < 8; k++) c = c & 1 ? (c >> 1) ^ 0xa001 : c >> 1; }
    return c;
  };
  expect(b[0]).toBe(14);
  expect(new TextDecoder().decode(b.subarray(8, 12))).toBe('.FIT');
  expect(v.getUint32(4, true)).toBe(b.length - 16);
  expect(v.getUint16(12, true)).toBe(crc(12));
  expect(v.getUint16(b.length - 2, true)).toBe(crc(b.length - 2));
  const kinds = new Map<number, { id: number; fields: number[][] }>(), out: [number, Record<number, number | string>][] = [];
  for (let p = 14; p < b.length - 2;) {
    const h = b[p++]!;
    if (h & 0x40) {
      const n = b[p + 4]!;
      kinds.set(h & 15, { id: v.getUint16(p + 2, true), fields: Array.from({ length: n }, (_, k) => [...b.subarray(p + 5 + k * 3, p + 8 + k * 3)]) });
      p += 5 + n * 3;
      continue;
    }
    const m = kinds.get(h & 15)!, values: Record<number, number | string> = {};
    for (const [n, size, type] of m.fields) {
      values[n!] = type === 7 ? new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(p, p + size!)).replace(/\0+$/, '')
        : size === 1 ? b[p]! : size === 2 ? v.getUint16(p, true) : type === 0x85 ? v.getInt32(p, true) : v.getUint32(p, true);
      p += size!;
    }
    out.push([m.id, values]);
  }
  return out;
}

describe('a route as a Garmin course', () => {
  const all = readFit(courseFile(course, { up: 212, down: 212 }, now));
  const of = (id: number) => all.filter(([n]) => n === id).map(([, x]) => x);
  const t0 = (now.getTime() - Date.UTC(1989, 11, 31)) / 1000;
  const degrees = (x: number | string | undefined) => (Number(x) * 180) / 2 ** 31;

  it('is a course for a hike, with its name', () => {
    expect(of(0)).toEqual([expect.objectContaining({ 0: 6, 4: t0 })]);
    expect(of(31)).toEqual([{ 4: 17, 7: 0, 5: 'Lac à l’Épée & back' }]);
  });

  it('holds every point of the walk, with height, distance and time', () => {
    const r = of(20);
    expect(r).toHaveLength(3);
    expect(degrees(r[1]![0])).toBeCloseTo(49.91, 6);
    expect(degrees(r[1]![1])).toBeCloseTo(-123.09, 6);
    expect(Number(r[1]![2]) / 5 - 500).toBeCloseTo(812.4, 1);
    expect(r[1]![5]).toBe(132550);
    expect(r.map((x) => Number(x[253]) - t0)).toEqual([0, 1800, 3240]);
  });

  it('goes through every bend of the line, there and back, always forwards', () => {
    // Made-up switchbacks 20 m wide, with bends that fall between the 10 m samples.
    const line = Array.from({ length: 40 }, (_, k) => [-123 + (k % 2 ? 0.000283 : 0), 49.9 + k * 0.000071] as LngLat);
    for (const shape of ['one-way', 'out-and-back'] as const) {
      const { samples } = routeSamples(line, (_, lat) => (lat - 49.9) * 1e5, 10, true, true, shape);
      const hours = hoursAlong(samples, 'hike', 'moderate');
      const p = coursePoints({ ...course, shape, line, samples, hours });
      const walk = shape === 'one-way' ? line : [...line, ...line.slice(0, -1).reverse()];
      let from = 0;
      for (const bend of walk) {
        const n = p.findIndex((x, i) => i >= from && metres([x.lng, x.lat], bend) < 0.1);
        expect(n).toBeGreaterThanOrEqual(from);
        from = n;
      }
      expect(p.every((x, i) => !i || (x.d > p[i - 1]!.d && x.h >= p[i - 1]!.h))).toBe(true);
      // The spacing between points is the distance walked: nothing is out of order.
      expect(p.slice(1).every((x, i) => Math.abs(metres([p[i]!.lng, p[i]!.lat], [x.lng, x.lat]) - (x.d - p[i]!.d)) < 0.5)).toBe(true);
      expect(p[p.length - 1]!.d).toBeCloseTo(samples[samples.length - 1]!.d, 3);
      expect(p[p.length - 1]!.h).toBeCloseTo(hours[hours.length - 1]!, 6);
    }
  });

  it('has the totals, and starts and stops', () => {
    expect(of(19)[0]).toMatchObject({ 2: t0, 7: 3_240_000, 9: 265100, 21: 212, 22: 212 });
    expect(of(21).map((x) => x[1])).toEqual([0, 9]);
  });

  it('keeps the stops, with long names cut', () => {
    const stops = of(32);
    expect(stops.map((x) => [x[254], x[5], x[4]])).toEqual([[0, 0, 0], [1, 1, 132550], [2, 0, 265100]]);
    expect(stops[1]![6]).toBe('A made-up peak whose name goes ');
  });

  it('is a back-country ski tour for skis', () => {
    const ski = readFit(courseFile({ ...course, activity: 'ski' }, { up: 1, down: 1 }, now)).find(([n]) => n === 31)!;
    expect(ski[1]).toMatchObject({ 4: 13, 7: 37 });
  });

  it('is not made from a single point', () => {
    expect(() => courseFile({ ...course, samples: course.samples.slice(0, 1) }, { up: 0, down: 0 }, now)).toThrow();
  });

  it('has a file name any phone takes', () => {
    expect(courseFileName('Lac à l’Épée / back')).toBe('Lac-a-l-Epee-back.fit');
    expect(courseFileName('???')).toBe('Tempest-route.fit');
  });
});
