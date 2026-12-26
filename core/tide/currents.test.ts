// Area: weather
import { describe, expect, it } from 'vitest';
import { gridLean, layOver, toEarth, turnToEarth, type Currents } from './currents';

const flat = (bbox: Currents['bbox'], n: number, east: number, north = 0): Currents => ({ bbox, nx: n, ny: n, east: new Float32Array(n * n).fill(east), north: new Float32Array(n * n).fill(north) });
const CAPS = { lat: 0, lon: 83.875 };

describe('currents from several forecasts', () => {
  it('takes the first with water at a square, and the next where it has none', () => {
    const fine = flat([0, 0, 1, 1], 4, 2), wide = flat([0, 0, 2, 1], 4, 1);
    fine.east.fill(NaN, 0, 8);
    const got = layOver([0, 0, 2, 1], 8, 4, [fine, wide]);
    expect(got.east[0]).toBe(1);
    expect(got.east[3 * 8]).toBe(2);
    expect(got.east[3 * 8 + 7]).toBe(1);
  });
  it('leaves a square empty where none has water', () => expect(layOver([5, 5, 6, 6], 2, 2, [flat([0, 0, 1, 1], 2, 1)]).east.every(Number.isNaN)).toBe(true));
});

describe('the Arctic forecast’s turned grid', () => {
  it('stands straight below its pole’s own meridian, and leans the way it does off Labrador and BC', () => {
    expect(gridLean(-20, 83.875, CAPS)).toBeCloseTo(0, 6);
    // Against CIOPS East and West, December 26 2026: about 47° at 55° W, and −42° at 127 to 136° W.
    expect((gridLean(50, -55, CAPS) * 180) / Math.PI).toBeCloseTo(48, -1);
    expect((gridLean(52, -132, CAPS) * 180) / Math.PI).toBeCloseTo(-42, -1);
  });
  it('keeps the speed and turns the way', () => {
    const v = toEarth(1, 0, Math.PI / 2);
    expect(v.east).toBeCloseTo(0, 6);
    expect(v.north).toBeCloseTo(-1, 6);
    const f = turnToEarth(flat([-60, 50, -50, 60], 3, 0.3, 0.4), CAPS);
    for (let k = 0; k < 9; k++) expect(Math.hypot(f.east[k]!, f.north[k]!)).toBeCloseTo(0.5, 5);
  });
});
