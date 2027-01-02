// Area: weather
import { readFileSync } from 'node:fs';
import { createTidePredictor } from '@neaps/tide-predictor';
import { describe, expect, it } from 'vitest';
import { shareOf, tideAt } from './predict';
import { carryAhead, lakeLevel, STEP } from './river';
import { at, evenly, finer, joined, turnsOf } from './series';
import { nearestStation, readStations, stationNamed, stationTide } from './stations';

const file = readFileSync('public/tides/stations.bin');
const all = readStations(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const H = 3_600_000, T0 = Date.UTC(2026, 11, 26);

describe('tide stations', () => {
  it('holds the stations of the world, Point Atkinson with its middle level about 3.1 m above the chart’s zero', () => {
    expect(all.list.length).toBeGreaterThan(5000);
    const got = nearestStation(all, 49.33, -123.26)!;
    expect(got.station.name).toBe('Point Atkinson');
    expect(got.station.middle).toBeCloseTo(3.13, 1);
    expect(got.km).toBeLessThan(2);
  });
  it('refuses a file that is not whole', () => {
    expect(() => readStations(new ArrayBuffer(4))).toThrow();
    expect(() => readStations(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength - 10))).toThrow('cut short');
  });
  it('has none on the Great Lakes, whose gauges show no tide, and keeps the St. Lawrence below Montréal', () => {
    // Toronto said "High 12:40 AM, 0.4 m" (Jan 1, 2027).
    expect(nearestStation(all, 43.64, -79.38)!.km).toBeGreaterThan(300);
    expect(nearestStation(all, 46.81, -71.2)!.km).toBeLessThan(20);
  });
  it('finds stations across the 180° line', () => {
    const near = nearestStation(all, -16.8, 179.99)!;
    expect(near.km).toBeLessThan(400);
  });
});

describe('the tide', () => {
  const s = stationNamed(all, 'Point Atkinson', 49.3, -123.2)!;
  it('is the tide library’s own prediction, within a centimetre, on any day', () => {
    const waves = [...s.waves.which].map((w, k) => ({ name: all.names[w]!, amplitude: s.waves.size[k]!, phase: s.waves.delay[k]! }));
    for (const start of [Date.UTC(2026, 11, 24), Date.UTC(2031, 5, 3)]) {
      const line = createTidePredictor(waves).getTimelinePrediction({ start: new Date(start), end: new Date(start + 48 * H), timeFidelity: 3600 });
      for (const p of line) expect(Math.abs(stationTide(all, s, p.time.getTime()) - p.level)).toBeLessThan(0.01);
    }
  });
  it('is the sum of the moon’s, the sun’s and the season’s parts', () => {
    const part = (c: 'moon' | 'sun' | 'season') => tideAt(s.waves, all.names, T0, shareOf(all.names, c));
    expect(part('moon') + part('sun') + part('season')).toBeCloseTo(stationTide(all, s, T0), 6);
    expect(Math.abs(part('moon'))).toBeGreaterThan(0.05);
  });
  it('turns about four times a day, high and low in turn', () => {
    const turns = turnsOf((t) => stationTide(all, s, t), T0, T0 + 4 * 24 * H);
    expect(turns.length).toBeGreaterThanOrEqual(14);
    expect(turns.length).toBeLessThanOrEqual(17);
    turns.forEach((x, k) => { if (k) expect(x.high).toBe(!turns[k - 1]!.high); });
  });
});

describe('series', () => {
  it('an hourly tide read closer keeps its hours and its turns', () => {
    const wave = (t: number) => 2 * Math.sin((t / (12.42 * 3.6e6)) * 2 * Math.PI), s = { from: 0, step: 3.6e6, values: Array.from({ length: 30 }, (_, k) => wave(k * 3.6e6)) }, f = finer(s, 6);
    expect(f.values).toHaveLength(29 * 6 + 1);
    expect(at(f, 5 * 3.6e6)).toBeCloseTo(s.values[5]!, 9);
    for (let t = 3.6e6; t < 28 * 3.6e6; t += 6e5) expect(Math.abs(at(f, t) - wave(t))).toBeLessThan(0.02);
  });
  it('two forecasts become one, the first where it has a value', () => {
    const j = joined({ from: 2, step: 1, values: [NaN, 5, 5] }, { from: 0, step: 1, values: [1, 1, 1, 1, 1, 1, 1] });
    expect(j).toMatchObject({ from: 0, values: [1, 1, 1, 5, 5, 1, 1] });
  });
  it('blends between steps and says nothing outside or across a long gap', () => {
    const s = evenly([{ t: 0, v: 0 }, { t: 2 * H, v: 2 }, { t: 9 * H, v: 9 }], 0, H, 10);
    expect(at(s, 1.5 * H)).toBeCloseTo(1.5);
    expect(at(s, 5 * H)).toBeNaN();
    expect(at(s, -1)).toBeNaN();
    expect(at(s, 9 * H)).toBe(9);
  });
  it('leaves ripples out of the turns', () => {
    const level = (t: number) => Math.sin((t / H / 12.42) * 2 * Math.PI) + 0.005 * Math.sin((t / H) * 2 * Math.PI);
    expect(turnsOf(level, 0, 24.8 * H)).toHaveLength(4);
  });
});

describe('up the river', () => {
  // A made-up river: the sea's tide 2 h later, half as big, on water that sinks slowly.
  const n = 48 * 13, sea = { from: T0, step: STEP, values: Float64Array.from({ length: n }, (_, k) => 1.3 * Math.sin((k / 24.84) * 2 * Math.PI) + 0.8 * Math.sin((k / 47.87) * 2 * Math.PI)) };
  const river = (k: number) => 2 + 0.5 * (sea.values[k - 4] ?? NaN) - k * 0.0002;
  const end = 48 * 10.5;
  const gauge = { from: T0, step: STEP, values: Float64Array.from({ length: n }, (_, k) => (k < end ? river(k) : NaN)) };
  it('learns how late and how small the tide comes, and carries it ahead', () => {
    const got = carryAhead(gauge, sea)!;
    expect(got.values[200]).toBe(gauge.values[200]);
    for (let k = end; k < n; k++) expect(Math.abs(got.values[k]! - river(k))).toBeLessThan(0.08);
  });
  it('says nothing from too few readings', () => {
    expect(carryAhead({ ...gauge, values: gauge.values.map((v, k) => (k > 150 ? NaN : v)) }, sea)).toBeNull();
  });
  it('gives the lake a smaller, later tide than its river', () => {
    const lake = lakeLevel(gauge), swing = (v: ArrayLike<number>, a: number, b: number) => { const x = Array.from({ length: b - a }, (_, k) => v[a + k]!); return Math.max(...x) - Math.min(...x); };
    const inRiver = swing(gauge.values, 200, 300), inLake = swing(lake.values, 200, 300);
    expect(inLake).toBeGreaterThan(0.3 * inRiver);
    expect(inLake).toBeLessThan(inRiver);
  });
});
