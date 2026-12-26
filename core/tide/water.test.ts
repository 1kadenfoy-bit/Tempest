// Area: weather
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heightsAt, pickMarks, planMap, sampleGrid, spread } from './map';
import { basinAt, onRiver } from './places';
import { readStations, stationNamed, stationTide } from './stations';
import { causesAt, levelAt, middleAbove, waterAt } from './water';

const file = readFileSync('public/tides/stations.bin');
const all = readStations(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const T = Date.UTC(2026, 11, 26, 18), known = { all, surge: null, rivers: new Map() };

describe('the water at the pin', () => {
  it('is the nearest station’s at sea, the gauge’s up the river, and its own in Pitt Lake', () => {
    expect(waterAt(all, 49.30, -123.23, 0).kind).toBe('sea');
    expect(waterAt(all, 49.17, -122.47, 2)).toMatchObject({ kind: 'river', name: 'Whonnock' });
    expect(waterAt(all, 49.42, -122.575, 0)).toMatchObject({ kind: 'lake', name: 'Pitt Lake' });
    expect(waterAt(all, 49.51, -123.765, 0)).toMatchObject({ kind: 'sea', name: 'Porpoise Bay' });
  });
  it('has no tide in Harrison Lake, on a mountain away from the sea or far inland', () => {
    expect(waterAt(all, 49.37, -121.80, 10)).toMatchObject({ kind: 'none', basin: 'Harrison Lake' });
    expect(waterAt(all, 50.06, -122.96, 2100).kind).toBe('none');
    expect(waterAt(all, 51.05, -114.07, 1045).kind).toBe('none');
  });
  it('the weather adds to the tide, and the moon, the sun and the season make it up', () => {
    const w = waterAt(all, 49.30, -123.23, 0), alone = levelAt(w, known, T), c = causesAt(all, w.station!, T);
    expect(levelAt(w, { ...known, surge: { from: T - 3.6e6, step: 3.6e6, values: [0.3, 0.3, 0.3] } }, T) - alone).toBeCloseTo(0.3, 6);
    expect(c.moon + c.sun + c.season).toBeCloseTo(alone, 6);
    expect(middleAbove(w, known)).toBeGreaterThan(2.9);
  });
  it('knows the places whose tide is their own', () => {
    expect(basinAt(-122.575, 49.42)).toBe('Pitt Lake');
    expect(basinAt(-123.23, 49.30)).toBeNull();
    const up = onRiver(-122.6, 49.17)!;
    expect(Object.values(up).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});

describe('the tide on the map', () => {
  const bbox = [-123.5, 49.1, -123, 49.5] as const, plan = planMap(all, bbox, 40, 40);
  it('without a forecast, shows a station’s own height at the station', () => {
    const g = heightsAt(all, plan, T, null, null, () => NaN), s = stationNamed(all, 'Point Atkinson', 49.33, -123.26)!;
    expect(Math.abs(sampleGrid(g, s.lon, s.lat) - stationTide(all, s, T))).toBeLessThan(0.1);
  });
  it('fills the squares by a shore from the sea beside them, and no further', () => {
    const got = spread({ bbox: [0, 0, 4, 1], nx: 4, ny: 1, values: Float32Array.of(1, NaN, NaN, NaN) }, 2).values;
    expect([...got]).toEqual([1, 1, 1, NaN]);
  });
  it('tags no station there is no room for', () => {
    expect(pickMarks(all.list.slice(0, 50), { lat: 49, lon: -123 }, () => false)).toEqual([]);
  });
});
