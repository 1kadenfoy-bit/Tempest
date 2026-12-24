// Area: sun
import { describe, expect, it } from 'vitest';
import { DIRECTIONS, buildingSkyline, groundSkyline, lightAt, lightSpans, placeAt, type Surroundings } from './shade';

const flat = new Array<number>(DIRECTIONS).fill(-90);
const open: Surroundings = { skyline: { ground: flat, buildings: flat }, forest: false };
// Vancouver on the summer solstice, midday sun time.
const NOON = new Date('2026-06-21T20:13:00Z'), LAT = 49.28, LNG = -123.12;

describe('the skyline', () => {
  it('sees a ridge where it stands, and nothing over flat ground', () => {
    // A 1,000 m wall 5 km to the north, 2 km wide.
    const line = groundSkyline(LNG, LAT, 0, (lng, lat) => {
      const north = (lat - LAT) * 111_320, east = (lng - LNG) * 111_320 * Math.cos((LAT * Math.PI) / 180);
      return north > 5000 && north < 5300 && Math.abs(east) < 1000 ? 1000 : 0;
    });
    expect(line[0]).toBeCloseTo(11.2, 0);
    expect(line[DIRECTIONS / 2]).toBeLessThan(0);
    expect(line[DIRECTIONS / 4]).toBeLessThan(0);
  });

  it('puts a building where its walls are, and leaves out the one the place is in', () => {
    const square = (x0: number, y0: number, x1: number, y1: number) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][];
    // 21.6 m high, 20 m to the east: 45 degrees.
    const line = buildingSkyline([{ ring: square(20, -10, 40, 10), height: 21.6 }]);
    expect(line[DIRECTIONS / 4]).toBeCloseTo(45, 0);
    expect(line[0]).toBe(-90);
    expect(line[(DIRECTIONS * 3) / 4]).toBe(-90);
    expect(Math.max(...buildingSkyline([{ ring: square(-10, -10, 10, 10), height: 50 }]))).toBe(-90);
  });

  it('finds places by direction and distance', () => {
    const p = placeAt(LNG, LAT, 90, 1000);
    expect(p.lat).toBeCloseTo(LAT, 6);
    expect((p.lng - LNG) * 111_320 * Math.cos((LAT * Math.PI) / 180)).toBeCloseTo(1000, 3);
  });
});

describe('sun or shade', () => {
  it('names what stands in the way, the mountain before the trees', () => {
    expect(lightAt(NOON, LAT, LNG, open)).toBe('sun');
    expect(lightAt(NOON, LAT, LNG, { ...open, forest: true })).toBe('trees');
    expect(lightAt(NOON, LAT, LNG, { ...open, forest: null })).toBe('sun');
    const high = new Array<number>(DIRECTIONS).fill(80);
    expect(lightAt(NOON, LAT, LNG, { skyline: { ground: high, buildings: flat }, forest: true })).toBe('mountain');
    expect(lightAt(NOON, LAT, LNG, { skyline: { ground: flat, buildings: high }, forest: false })).toBe('building');
    expect(lightAt(new Date('2026-06-21T08:00:00Z'), LAT, LNG, open)).toBe('down');
  });

  it('splits a day where the light changes', () => {
    // A ridge 20 degrees high all along the east.
    const ground = flat.map((v, k) => (k > DIRECTIONS / 8 && k < (DIRECTIONS * 3) / 8 ? 20 : v));
    const spans = lightSpans(new Date('2026-06-21T07:00:00Z'), new Date('2026-06-22T07:00:00Z'), LAT, LNG, { skyline: { ground, buildings: flat }, forest: false });
    expect(spans.map((s) => s.light)).toEqual(['down', 'mountain', 'sun', 'down']);
    expect(spans[0]!.to).toEqual(spans[1]!.from);
  });
});
