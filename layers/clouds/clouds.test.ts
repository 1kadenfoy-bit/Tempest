import { afterEach, describe, expect, it } from 'vitest';
import type { AirLevel } from '../../core/clouds/clouds';
import { setCloudState } from '../../core/clouds/state';
import type { RouteInUse } from '../../core/routes/weather';
import type { DetailContext, PinData } from '../contract';
import { clouds } from './index';

const T0 = Date.UTC(2026, 11, 25, 6), H = 3_600_000;
/** A column every 500 m, damp between two heights. */
const column = (from: number, to: number): AirLevel[] => Array.from({ length: 21 }, (_, i) => ({ z: i * 500, t: 5 - i * 3, rh: i * 500 >= from && i * 500 <= to ? 99 : 30 }));
/** 16 km at a height, 4 km an hour. */
const route = (e: number): RouteInUse => ({
  name: 'Test', fallback: false, keys: [],
  points: Array.from({ length: 161 }, (_, k) => ({ lng: 0, lat: 0, d: k * 100, e, t: new Date(T0 + (k / 40) * H) })),
});
/** Two hours of low cloud, an hour of high cloud, then no forecast. */
const air = { times: [0, 1, 2].map((h) => new Date(T0 + h * H)), stepHours: [1, 1, 1], columns: [column(1000, 2000), column(1000, 2000), column(7000, 8000)] };
const along = (e: number) => clouds.along!({} as PinData, route(e), {})!;

afterEach(() => setCloudState({ pin: null, cursor: null, air: null, slice: null }));

describe('clouds along the route', () => {
  it('stand at their heights for the hour the walker is at each place, and stop where the forecast does', () => {
    setCloudState({ air });
    const { sky } = along(1500);
    const at = (d: number, z: number) => sky!.columns.find((c) => c.d >= d)!.cover?.[Math.floor((z / sky!.top) * 50)];
    expect(at(1000, 1500)).toBeGreaterThan(0.8);
    expect(at(1000, 7500)).toBe(0);
    expect(at(9000, 1500)).toBe(0);
    expect(at(9000, 7500)).toBeGreaterThan(0.9);
    expect(at(14_000, 1500)).toBeUndefined();
  });
  it('mark the ground where the walker is inside a cloud', () => {
    setCloudState({ air });
    const inside = along(1500), under = along(300);
    expect(inside.bars.filter((b) => b.color).map((b) => b.from)).toEqual(Array.from({ length: 16 }, (_, k) => k * 500));
    expect(inside.value).toContain('In cloud for');
    expect(under.bars.some((b) => b.color)).toBe(false);
    expect(under.value).toBe('Below or between the clouds');
  });
  it('are named once where they run on', () => {
    setCloudState({ air });
    const labels = along(300).sky!.labels;
    expect(labels.length).toBeGreaterThan(1);
    labels.forEach((l, i) => expect(labels.slice(i + 1).some((o) => o.name === l.name && Math.abs(o.d - l.d) < 3000)).toBe(false));
  });
});

describe('the side view', () => {
  it('names the ends of the direction drawn, and offers the four', () => {
    const cursor = new Date(T0);
    setCloudState({ air, cursor, pin: { lat: 0, lon: 0, elevation: 500 }, slice: { side: 'ns', time: cursor, halfKm: 22, columns: [column(1000, 2000), column(1000, 2000)], ground: null } });
    const cards = clouds.details({ start: cursor, end: new Date(T0 + 24 * H), cursor, settings: { side: 'ns' } } as unknown as DetailContext);
    const side = cards.find((c) => c.kind === 'cloud-side')!;
    expect(side.ends[0]).toMatch(/^North, 22/);
    expect(side.ends[2]).toMatch(/^South, 22/);
    expect(side.picker.label).toBe('North–south');
    expect(side.picker.options).toHaveLength(4);
  });
  it('says so while the picture is still an earlier hour’s', () => {
    const cursor = new Date(T0), title = (waiting: boolean) => {
      setCloudState({ air, cursor, pin: { lat: 0, lon: 0, elevation: 500 }, slice: { side: 'ew', time: cursor, halfKm: 22, columns: [column(1000, 2000)], ground: null, waiting } });
      return clouds.details({ start: cursor, end: new Date(T0 + 24 * H), cursor, settings: { side: 'ew' } } as unknown as DetailContext).find((c) => c.kind === 'cloud-side')!.title;
    };
    expect(title(true)).toBe('Side view · loading this hour…');
    expect(title(false)).toBe('Side view');
  });
});
