// Area: maps
import { describe, expect, it } from 'vitest';
import { sunPosition } from '../sun/astro';
import { DIRECTIONS, type Surroundings } from '../sun/shade';
import { lightAlong, lightPlaces } from './light';
import type { Sample } from './route';

/** A straight walk north and back, a sample every 20 m. */
const walk = (metres: number): Sample[] => {
  const n = metres / 20, out = Array.from({ length: n + 1 }, (_, i) => i);
  return [...out, ...out.slice(0, -1).reverse()].map((i, k) => ({ lng: -123.05, lat: 49.9 + (i * 20) / 111_320, d: k * 20, e: 1000 }) as Sample);
};
const around = (ground: number, forest: boolean): Surroundings => ({ skyline: { ground: new Array<number>(DIRECTIONS).fill(ground), buildings: new Array<number>(DIRECTIONS).fill(-90) }, forest });

describe('sun or shade along a walk', () => {
  it('looks at the way back once, and at no more places on a long walk', () => {
    const s = walk(2000), at = lightPlaces(s);
    expect(at.of).toHaveLength(s.length);
    expect(at.places.length).toBeGreaterThanOrEqual(10);
    expect(at.places.length).toBeLessThanOrEqual(12);
    expect(at.of[10]).toBe(at.of[s.length - 11]);
    expect(lightPlaces(walk(30_000)).places.length).toBeLessThanOrEqual(80);
  });

  it('gives each part of the walk its own light', () => {
    const s = walk(2000), at = lightPlaces(s), noon = new Date('2026-12-27T20:15:00Z');
    expect(sunPosition(noon, 49.9, -123.05).altitude).toBeGreaterThan(10);
    const light = lightAlong(at, at.places.map((_, k) => (k === 0 ? around(0, true) : k === at.places.length - 1 ? around(40, false) : around(0, false))));
    expect(light(0, noon)).toBe('trees');
    expect(light(50, noon)).toBe('sun');
    expect(light(100, noon)).toBe('mountain');
    expect(light(50, new Date('2026-12-28T08:00:00Z'))).toBe('down');
  });
});
