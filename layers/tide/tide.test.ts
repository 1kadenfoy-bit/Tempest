// Area: weather
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { setTideState } from '../../core/tide/state';
import { readStations } from '../../core/tide/stations';
import { waterAt } from '../../core/tide/water';
import type { Card, DetailContext, PinData } from '../contract';
import { stationTag, tide } from './index';

const file = readFileSync('public/tides/stations.bin');
const all = readStations(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const H = 3_600_000, now = new Date('2026-12-26T18:00:00Z'), hours = (n: number) => new Date(now.getTime() + n * H);
const surge = { from: now.getTime() - 72 * H, step: H, values: new Array<number>(300).fill(0.25) };
const pin: PinData = { series: null, elevation: 0 }, set = { shown: 'height' };
const ctx: DetailContext = { pin, index: -1, cursor: now, start: hours(-3), end: hours(13), now, bands: { treeline: null, alpine: null } as never, settings: set, binHours: 1 };
const card = <K extends Card['kind']>(kind: K) => tide.details(ctx).find((c) => c.kind === kind) as Extract<Card, { kind: K }> | undefined;
const at = (lat: number, lon: number, elevation = 0) => setTideState({ all, water: waterAt(all, lat, lon, elevation), surge, waiting: false, rivers: new Map(), read: null, flow: null, problem: null, cursor: now, shown: 'height' });
const number = (t: string) => Number(t.replace('−', '-'));

beforeEach(() => at(49.30, -123.23));

describe('the Tides card', () => {
  it('says how high the water stands and which way it goes', () => {
    const h = tide.hero!(pin, -1, set)!;
    expect(h.value).toMatch(/^\d\.\d$/);
    expect(h.unit).toBe('m');
    expect(h.chip!.text).toMatch(/^((Rising|Falling) \d+ cm an hour|High water|Low water)$/);
    expect(tide.facts!(pin, -1, now, now, set).map((f) => f.label.split(' ')[0]).sort()).toEqual(['High', 'Low']);
  });
  it('waits for the weather’s part, then says the tide alone if it does not come', () => {
    setTideState({ surge: null, waiting: true });
    expect(tide.hero!(pin, -1, set)).toBeNull();
    setTideState({ waiting: false, problem: 'Tide only' });
    expect(tide.hero!(pin, -1, set)!.value).toMatch(/^\d\.\d$/);
    expect(tide.footer(ctx)).toContain('Tide only');
    expect(card('sum')!.factors!.find((f) => f.label === 'Weather')!.text).toBe('–');
  });
  it('labels the bars only at the turns', () => {
    const b = tide.bars!(pin, hours(-6), hours(18), 1, set)!, said = b.bins.filter((x) => x.label);
    expect(b.guide).toBeCloseTo(3.13, 0);
    expect(said.length).toBeGreaterThanOrEqual(3);
    expect(said.length).toBeLessThanOrEqual(5);
  });
  it('the parts add up to the height, to the centimetre', () => {
    const c = card('sum')!;
    const parts = c.factors!;
    expect(parts.map((f) => f.label)).toEqual(['Moon', 'Sun', 'Season', 'Weather']);
    expect(number(c.base!.text) + parts.reduce((a, f) => a + number(f.text), 0)).toBeCloseTo(number(c.total!.text), 6);
  });
  it('lists five days of highs and lows, and thirty of the month with its moons', () => {
    expect(card('turns')!.days).toHaveLength(5);
    const m = card('month')!;
    expect(m.days).toHaveLength(30);
    expect(m.days.some((d) => d.moon === 'full')).toBe(true);
    expect(m.days.some((d) => d.moon === 'new')).toBe(true);
    expect(m.days.filter((d) => d.text)).toHaveLength(1);
  });
  it('says there is no tide in Harrison Lake, and why', () => {
    at(49.37, -121.80, 10);
    expect(tide.hero!(pin, -1, set)!.value).toBe('No tide');
    expect(card('rows')!.title).toBe('Why there is no tide');
    expect(tide.bars!(pin, hours(0), hours(16), 1, set)).toBeNull();
  });
  it('explains the small tide behind Skookumchuck', () => {
    at(49.51, -123.765);
    expect(tide.details(ctx).some((c) => c.kind === 'rows' && c.title === 'A slow, small tide')).toBe(true);
  });
  it('is never for navigation', () => expect(tide.footer(ctx).join(' ')).toContain('Not for navigation'));
});

describe('the flow', () => {
  it('says how fast and which way, and nothing past its forecast', () => {
    const wave = (k: number) => Array.from({ length: 49 }, (_, i) => k * Math.sin((i / 12.4) * 2 * Math.PI));
    setTideState({ shown: 'flow', flow: { east: { from: now.getTime() - H, step: H, values: wave(0) }, north: { from: now.getTime() - H, step: H, values: wave(1) }, of: { first: { name: 'ECCC CIOPS West', short: 'CIOPS', km: 2, run: now }, then: null } } });
    const h = tide.hero!(pin, -1, set)!;
    expect(h.unit).toBe('kn');
    expect(h.chip!.text).toBe('Running north');
    expect(card('rows')!.title).toBe('Turns of the stream');
    setTideState({ cursor: hours(80) });
    expect(tide.hero!(pin, -1, set)!.chip!.text).toBe('Past the forecast');
  });
  it('says where it has no forecast', () => {
    setTideState({ shown: 'flow', flow: 'none' });
    expect(tide.hero!(pin, -1, set)!.chip!.text).toBe('No current forecast here');
  });
});

it('a station’s tag has its height and its way', () => expect(stationTag(1.2, 3.1, true).text).toBe('▲ 4.3'));
