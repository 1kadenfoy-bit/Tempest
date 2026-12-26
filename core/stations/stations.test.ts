import { afterEach, describe, expect, it } from 'vitest';
import { cellsFor, distanceKm, hourly, inBox, isStale, markerLabel, newest, NOT_AT_SEA, readingFor, spread, timeline, type StationLatest, type StationObservation } from './stations';
import { formatAgo, setUnitSystem } from '../units/format';

const obs = (time: string, o: Partial<StationObservation> = {}): StationObservation => ({
  time: new Date(time), airTemp: null, windSpeed: null, windDir: null, gust: null, precip1h: null, snowDepth: null, humidity: null, visibility: null, ...NOT_AT_SEA, ...o,
});

afterEach(() => setUnitSystem('metric'));

describe('station marker labels', () => {
  const o = obs('2026-11-17T13:00:00Z', { airTemp: -0.9, windSpeed: 9.4, windDir: 79, gust: 13.3, precip1h: 0.4 });

  it('temperature: air temperature, whole degrees with a real minus', () => {
    expect(markerLabel(o, 'air')).toEqual({ text: '−1°', arrow: null, spoken: 'air −1°' });
    setUnitSystem('imperial');
    expect(markerLabel(o, 'air')!.text).toBe('30°');
  });

  it('wind: speed, and an arrow pointing where the wind goes', () => {
    expect(markerLabel(o, 'wind')).toEqual({ text: '9', arrow: 259, spoken: 'wind 9 km/h from E' });
    setUnitSystem('imperial');
    expect(markerLabel(o, 'wind')!.text).toBe('6');
    // Calm: no arrow.
    expect(markerLabel(obs('2026-11-17T13:00:00Z', { windSpeed: 0, windDir: 274 }), 'wind')!.arrow).toBeNull();
  });

  it('precipitation: the past hour, in the unit setting', () => {
    expect(markerLabel(o, 'precip')!.text).toBe('0.4 mm');
    setUnitSystem('imperial');
    expect(markerLabel(o, 'precip')!.text).toBe('0.02 in');
  });

  it('nothing when the station did not measure it', () => {
    const bare = obs('2026-11-17T13:00:00Z', { airTemp: 4 });
    expect(markerLabel(bare, 'wind')).toBeNull();
    expect(markerLabel(bare, 'precip')).toBeNull();
    expect(markerLabel(null, 'air')).toBeNull();
  });
});

// Kaden, Dec 26 2026: "on precip layer. Every weather station that has precip is visible on the map. Same for tides or wind".
describe('which stations a layer shows', () => {
  const at = (latest: StationObservation | null, ...before: StationObservation[]): StationLatest => ({
    station: { id: 's:1', name: 'S', provider: 'P', sourceId: 's', lat: 50, lon: -123, elevation: 900, attribution: '', link: '' },
    latest, observations: latest ? [...before, latest] : before,
  });
  const bare = obs('2026-12-26T18:00:00Z', { airTemp: -3 });

  it('only those that measure what it shows; dry and calm are readings too', () => {
    expect(readingFor(at(bare), 'air')).toBe(bare);
    expect(readingFor(at(bare), 'precip')).toBeNull();
    expect(readingFor(at(bare), 'wind')).toBeNull();
    expect(readingFor(at(bare), 'snow')).toBeNull();
    const calm = obs('2026-12-26T18:00:00Z', { windSpeed: 0, precip1h: 0, snowDepth: 0 });
    for (const r of ['wind', 'precip', 'snow'] as const) expect(readingFor(at(calm), r)).toBe(calm);
    expect(markerLabel(calm, 'snow')!.spoken).toBe('0 cm of snow on the ground');
  });

  it('every station on the map alone, none where stations measure nothing of the layer', () => {
    expect(readingFor(at(bare), 'any')).toBe(bare);
    expect(markerLabel(bare, 'any')).toBeNull();
    expect(readingFor(at(bare), null)).toBeNull();
    expect(readingFor(at(null), 'any')).toBeNull();
  });

  it('a value sent with some reports only comes from the last report that had it, not from long before', () => {
    const rain = obs('2026-12-26T17:00:00Z', { precip1h: 1.2 }), old = obs('2026-12-26T12:00:00Z', { precip1h: 5, snowDepth: 80 });
    expect(readingFor(at(bare, old, rain), 'precip')).toBe(rain);
    expect(readingFor(at(bare, old), 'precip')).toBeNull();
    expect(readingFor(at(bare, old), 'snow')).toBe(old);
  });
});

describe('station readings', () => {
  it('newest reading with a value; stale after two hours', () => {
    const list = [obs('2026-11-17T12:00:00Z', { airTemp: 1 }), obs('2026-11-17T14:00:00Z'), obs('2026-11-17T13:00:00Z', { airTemp: 2 })];
    expect(newest(list)!.airTemp).toBe(2);
    const now = new Date('2026-11-17T14:10:00Z');
    expect(isStale(newest(list), now)).toBe(false);
    expect(isStale(obs('2026-11-16T17:00:00Z', { airTemp: -1.8 }), now)).toBe(true);
    expect(isStale(null, now)).toBe(true);
  });

  it('timeline: oldest first, one per time', () => {
    const t = timeline([obs('2026-11-17T13:00:00Z', { airTemp: 2 }), obs('2026-11-17T12:00:00Z'), obs('2026-11-17T13:00:00Z', { airTemp: 3 })]);
    expect(t.map((o) => o.time.getUTCHours())).toEqual([12, 13]);
    expect(t[1]!.airTemp).toBe(3);
  });

  it('age text', () => {
    const now = new Date('2026-11-17T14:10:00Z');
    expect(formatAgo(new Date('2026-11-17T14:09:30Z'), now)).toBe('just now');
    expect(formatAgo(new Date('2026-11-17T13:45:00Z'), now)).toBe('25 min ago');
    expect(formatAgo(new Date('2026-11-17T13:00:00Z'), now)).toBe('1 h ago');
    expect(formatAgo(new Date('2026-11-16T17:00:00Z'), now)).toBe('21 h ago');
    expect(formatAgo(new Date('2026-11-14T14:00:00Z'), now)).toBe('3 d ago');
  });
});

describe('where to ask', () => {
  it('whole-degree cells covering the view', () => {
    expect(cellsFor([-123.4, 49.2, -122.8, 49.6])).toEqual([[-124, 49, -123, 50], [-123, 49, -122, 50]]);
    expect(cellsFor([-123.2, 49.9, -123.1, 50.1])).toEqual([[-124, 49, -123, 50], [-124, 50, -123, 51]]);
  });

  it('distance and box', () => {
    // Mt. Strachan to Mount Seymour: about 18 km.
    expect(distanceKm({ lat: 49.41003, lon: -123.19636 }, { lat: 49.3895, lon: -122.948 })).toBeCloseTo(18.1, 0);
    expect(inBox({ lat: 49.4, lon: -123.2 }, [-124, 49, -123, 50])).toBe(true);
    expect(inBox({ lat: 50.4, lon: -123.2 }, [-124, 49, -123, 50])).toBe(false);
  });
});

describe('many networks on one map', () => {
  it('one reading an hour: the last one, the highest gust, and hourly precipitation counted once', () => {
    const h = hourly([
      obs('2026-12-21T10:05:00Z', { airTemp: 1, gust: 30 }), obs('2026-12-21T10:53:00Z', { airTemp: 2, gust: 20, precip1h: 0.4 }),
      obs('2026-12-21T10:55:00Z', { airTemp: 3 }), obs('2026-12-21T10:58:00Z'), obs('2026-12-21T11:10:00Z', { airTemp: 4 }),
    ]);
    expect(h).toEqual([obs('2026-12-21T10:55:00Z', { airTemp: 3, gust: 30, precip1h: 0.4 }), obs('2026-12-21T11:10:00Z', { airTemp: 4 })]);
  });

  it('spreads markers out: highest first, none on another, no more than asked', () => {
    const s = (id: string, lon: number, elevation: number | null) => ({ id, lat: 50, lon, elevation });
    const px = (p: { lat: number; lon: number }) => ({ x: p.lon * 100, y: 0 });
    const list = [s('valley', 1, 400), s('peak', 1.2, 2300), s('unknown', 3, null), s('ridge', 2, 1900), s('taken', 5.1, 2900)];
    expect(spread(list, [{ lat: 50, lon: 5 }], px, 40, 9).map((x) => x.id)).toEqual(['peak', 'ridge', 'unknown']);
    expect(spread(list, [], px, 40, 2).map((x) => x.id)).toEqual(['taken', 'peak']);
    // Those on screen already come first, so a moved map keeps them.
    expect(spread(list, [], px, 40, 1, (x) => x.id === 'ridge').map((x) => x.id)).toEqual(['ridge']);
  });
});
