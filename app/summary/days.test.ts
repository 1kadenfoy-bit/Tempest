// Area: interface
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setTimeZone, timeZone } from '../../core/units/format';
import type { PointSeries } from '../../core/vocabulary';
import { DAYS, dayOf, daysCard, daysFrom, mainFall, skyAtStep, skyForm, weatherTiles, type DaysInput, type Falls } from './days';

let was = '';
beforeAll(() => { was = timeZone(); setTimeZone('Etc/GMT+8'); });
afterAll(() => { setTimeZone(was); });

const H = 3_600_000;
// Thursday Dec 10 2026, 2:20 PM, 8 hours behind UTC all year.
const NOW = new Date('2026-12-10T22:20:00Z');
const MIDNIGHT = new Date('2026-12-10T08:00:00Z');

describe('the sky of a day', () => {
  it('is what falls, whatever the clouds', () => {
    expect(skyForm(0, true, 'rain')).toBe('rain');
    expect(skyForm(null, false, 'snow')).toBe('snow');
  });
  it('is the sun by day and the moon by night, behind a cloud, or a cloud', () => {
    expect([0.1, 0.5, 0.95].map((c) => skyForm(c, true, null))).toEqual(['sun', 'sun-cloud', 'cloud']);
    expect([0.1, 0.5, 0.95].map((c) => skyForm(c, false, null))).toEqual(['moon', 'moon-cloud', 'cloud']);
  });
  it('is left out where the cover is not known', () => {
    expect(skyForm(null, true, null)).toBeNull();
  });
});

describe('the days', () => {
  it('start with today, from the hour it is now, and go to midnight', () => {
    const days = daysFrom(NOW);
    expect(days).toHaveLength(DAYS);
    expect(days[0]).toEqual({ start: MIDNIGHT, end: new Date(MIDNIGHT.getTime() + 24 * H), from: new Date('2026-12-10T22:00:00Z'), at: NOW });
    expect(days[3]!.at).toEqual(new Date('2026-12-13T20:00:00Z'));
  });
  it('keep to the place’s midnights when the clocks change', () => {
    // The clocks go back on Sunday Nov 1 2026 in Toronto: each day still starts where the last one ends.
    setTimeZone('America/Toronto');
    const days = daysFrom(new Date('2026-10-30T20:00:00Z'));
    setTimeZone('Etc/GMT+8');
    expect(new Set(days.map((d) => d.start.getTime())).size).toBe(DAYS);
    days.slice(1).forEach((d, k) => expect(d.start).toEqual(days[k]!.end));
  });
  it('a past day is a whole day', () => {
    const d = dayOf(new Date('2026-12-09T20:00:00Z'), NOW);
    expect(d.from).toEqual(d.start);
  });
});

describe('what falls in a day', () => {
  const of = (f: Partial<Falls>) => mainFall({ rainMm: 0, snowCm: 0, snowMm: 0, mixedMm: 0, ...f });
  it('is snow or rain, whichever is more water, and the other beside it', () => {
    expect(of({ snowCm: 11, snowMm: 12, rainMm: 8 })).toMatchObject({ kind: 'snow', text: '11 cm', other: 'and 8 mm rain' });
    expect(of({ snowCm: 3, snowMm: 3, rainMm: 20 })).toMatchObject({ kind: 'rain', text: '20 mm', other: 'and 3 cm snow' });
    expect(of({ snowCm: 0.2, snowMm: 0.2, rainMm: 0.3 })).toBeNull();
  });
});

/** Two days of hours: 2° falling a tenth an hour, the wind strongest at 6 PM, 1 cm of snow at 8 PM. */
function input(over: Partial<DaysInput> = {}): DaysInput {
  const times = Array.from({ length: 48 }, (_, k) => new Date(MIDNIGHT.getTime() + (k + 1) * H));
  const temp = times.map((_, k) => 2 - k / 10);
  const falls = (from: Date, to: Date): Falls => { const at = MIDNIGHT.getTime() + 20 * H, in_ = at > from.getTime() && at <= to.getTime(); return { rainMm: 0, snowCm: in_ ? 1 : 0, snowMm: in_ ? 1 : 0, mixedMm: 0 }; };
  return {
    series: { times, values: { precipitation: times.map(() => 0) } } as unknown as PointSeries,
    lat: 49.39, lng: -122.95, ground: 1316, modelGround: 900, now: NOW, cursor: NOW,
    air: { temp, feels: temp.map((t) => t - 8) },
    wind: { times, speed: times.map((_, k) => (k === 17 ? 78 : 20)), gust: times.map((_, k) => (k === 17 ? 116 : 30)), dir: times.map(() => 180) },
    falls,
    fallBars: (from, to, hours) => ({
      min: 0, max: 10, bins: Array.from({ length: Math.round((to.getTime() - from.getTime()) / (hours * H)) }, (_, k) => {
        const start = new Date(from.getTime() + k * hours * H), end = new Date(start.getTime() + hours * H), hi = falls(start, end).snowMm;
        return { start, end, lo: 0, hi, label: '', colorLo: '', colorHi: hi ? '#4B7DD6' : '' };
      }),
    }),
    temperatureColour: () => '#abcdef', windColour: () => '#123456',
    ...over,
  };
}

describe('the strip of days', () => {
  it('gives each day its own hours, and none to a day the forecast does not reach', () => {
    const { days } = daysCard(input());
    expect(days.map((d) => d.name)).toEqual(['Today', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']);
    expect(days.map((d) => d.current)).toEqual([true, false, false, false, false, false, false]);
    // From 2 PM on: 0.7° down to −0.3°.
    expect(days[0]).toMatchObject({ hi: '1°', lo: '0°', sky: null, fall: { text: '1 cm', color: '#4B7DD6' } });
    expect(days[1]).toMatchObject({ fall: null, dry: '0' });
    expect(days[3]).toMatchObject({ hi: '–', lo: '', sky: null, fall: null, dry: '' });
  });
  it('says where the forecast ends within a day, and never calls the rest of it dry', () => {
    const x = input(), short = { ...x, cursor: new Date(MIDNIGHT.getTime() + 30 * H), series: { times: x.series.times.slice(0, 34), values: { precipitation: [] } } as unknown as PointSeries };
    expect(daysCard(short).days.slice(0, 3).map((d) => d.until)).toEqual(['', 'to 10 AM', '']);
    expect(daysCard(short).days[1]!.sky).toBeNull();
    expect(weatherTiles(short).find((t) => t.title === 'Rain and snow')).toMatchObject({ value: '0', note: 'Dry to 10 AM' });
  });
  it('draws nothing falling that fell before now', () => {
    // Snow until 2 PM, none after.
    const falls = (from: Date): Falls => { const wet = from < new Date('2026-12-10T22:00:00Z'); return { rainMm: 0, snowCm: wet ? 2 : 0, snowMm: wet ? 2 : 0, mixedMm: 0 }; };
    expect(daysCard(input({ falls })).days[0]).toMatchObject({ sky: null, fall: null });
  });
  it('has the day of the time looked at chosen', () => {
    expect(daysCard(input({ cursor: new Date('2026-12-11T20:00:00Z') })).days.map((d) => d.current).indexOf(true)).toBe(1);
  });
});

it('does not call the sky clear for a pin above the air it reads', () => {
  // Mt Rainier's top said "0 %, You are clear" inside a 5 km thick cloud (Jan 1, 2027).
  const levels = [1000, 850, 700, 600], heights = [100, 1450, 3000, 4200];
  const values = Object.fromEntries(levels.flatMap((l, k) => [[`temperature_${l}hPa`, [-k * 5]], [`geopotential_height_${l}hPa`, [heights[k]!]], [`relative_humidity_${l}hPa`, [30]]]));
  const s = { times: [MIDNIGHT], values } as unknown as PointSeries;
  expect(skyAtStep(s, 0, 2000, 900)).toMatchObject({ cover: 0, inside: false });
  expect(skyAtStep(s, 0, 4332, 900)).toBeNull();
});

it('calls a trace a trace, not dry', () => {
  const rain = (x: DaysInput) => weatherTiles(x).find((t) => t.title === 'Rain and snow');
  expect(rain(input({ falls: () => ({ rainMm: 0, snowCm: 0.3, snowMm: 0.3, mixedMm: 0 }) }))).toMatchObject({ value: '0', note: 'A trace of snow' });
  expect(rain(input({ falls: () => ({ rainMm: 0, snowCm: 0, snowMm: 0, mixedMm: 0 }) }))).toMatchObject({ value: '0', note: 'Dry' });
});

describe('the tiles', () => {
  const tile = (title: string, x = input()) => weatherTiles(x).find((t) => t.title === title)!;
  it('say the strongest hour with its gust, and when the snow starts', () => {
    expect(tile('Wind')).toMatchObject({ layer: 'wind', value: '78', unit: 'km/h', note: 'Gust 116, S' });
    expect(tile('Rain and snow')).toMatchObject({ value: '1', unit: 'cm', note: 'Snow from 6 PM' });
  });
  it('have a bar for every three hours, the past ones pale', () => {
    expect(tile('Temperature').strip.map((b) => b.past)).toEqual([true, true, true, true, false, false, false, false]);
    expect(tile('Rain and snow').strip.map((b) => b.color)).toEqual(['', '', '', '', '', '', '#4B7DD6', '']);
  });
  it('say when there is no forecast instead of a number', () => {
    const far = input({ cursor: new Date('2026-12-14T20:00:00Z') });
    for (const t of weatherTiles(far)) expect(t).toMatchObject({ value: '–', note: 'No forecast' });
    expect(tile('Clouds')).toMatchObject({ value: '–' });
  });
});
