// Traceability: every number on the temperature cards comes from the pin's
// series, read at the pin's height (M5 "done when").
import { describe, expect, it } from 'vitest';
import { PROFILE_LEVELS, type PointSeries } from '../../core/vocabulary';
import type { DetailContext } from '../contract';
import { temperature } from './index';

const H = 3_600_000;
const t0 = Date.parse('2026-11-16T08:00:00Z'); // midnight in BC (PST) — any hour works

/** 24 hours; 0 °C at 1,000 m plus a daily swing; lapse 6.5 °C/km; light wind. */
function series(): PointSeries {
  const times = Array.from({ length: 24 }, (_, i) => new Date(t0 + i * H));
  const swing = (i: number) => 4 * Math.sin(((i - 9) / 24) * 2 * Math.PI);
  const values: PointSeries['values'] = { temperature_2m: [], relative_humidity_2m: [], wind_speed_10m: [] };
  PROFILE_LEVELS.forEach((l, k) => {
    const z = k * 350;
    values[`geopotential_height_${l}hPa`] = times.map(() => z);
    values[`temperature_${l}hPa`] = times.map((_, i) => -0.0065 * (z - 1000) + swing(i));
    values[`relative_humidity_${l}hPa`] = times.map(() => 80);
  });
  times.forEach(() => { values.temperature_2m!.push(5); values.relative_humidity_2m!.push(80); values.wind_speed_10m!.push(2); });
  return { label: {} as PointSeries['label'], lat: 49.39, lon: -122.95, times, stepHours: 1, values };
}

describe('temperature details trace to the series', () => {
  const s = series();
  const ctx: DetailContext = {
    pin: { series: s, elevation: 1180 }, index: 12, cursor: s.times[12]!,
    start: new Date(t0 - 12 * H), end: new Date(t0 + 36 * H), now: s.times[12]!,
    bands: { valleyTop: 600, alpineBottom: 1400, approximate: true, region: 'South Coast' }, settings: {},
  };
  const cards = temperature.details(ctx);
  const atPin = (i: number) => -0.0065 * (1180 - 1000) + 4 * Math.sin(((i - 9) / 24) * 2 * Math.PI);

  // Round 5 (Kaden, Dec 15 2026): the headline, TODAY stats and BY ELEVATION
  // cards were replaced by the hero number, the feels-like sum and the
  // height × time grid. These checks trace those to the series instead.
  it('the hero is the temperature at the pin’s height at the cursor', () => {
    const h = temperature.hero!(ctx.pin, 12, {})!;
    expect(h.value).toBe(`${Math.round(atPin(12)) < 0 ? '−' : ''}${Math.abs(Math.round(atPin(12))) || 0}`);
    expect(h.unit).toBe('°C');
  });

  it('the feels-like sum adds up: air plus each factor is the total', () => {
    const sum = cards.find((c) => c.kind === 'sum');
    if (!sum || sum.kind !== 'sum') throw new Error('no sum');
    const n = (x: string) => Number(x.replace('−', '-').replace('°', '').replace('+', ''));
    // Kaden, Dec 20 2026: the sum's parts became optional (a model outside its range shows a message instead).
    expect(n(sum.base!.text)).toBe(Math.round(atPin(12)) || 0);
    expect(n(sum.base!.text) + sum.factors!.reduce((a, f) => a + n(f.text), 0)).toBe(n(sum.total!.text));
  });

  // Kaden, Dec 20 2026: four feels-like models, each as Air + Wind + Humidity + Sky.
  it('every feels-like model adds up, and the hero chip follows the picked model', () => {
    const n = (x: string) => (x === '–' ? 0 : Number(x.replace('−', '-').replace('°', '').replace('+', '')));
    for (const feels of ['simple', 'utci', 'ireq']) {
      const c = temperature.details({ ...ctx, settings: { feels } }).find((x) => x.kind === 'sum');
      if (!c || c.kind !== 'sum') throw new Error('no sum');
      expect(c.factors!.map((f) => f.label)).toEqual(['Wind', 'Humidity', 'Sky']);
      expect(n(c.base!.text) + c.factors!.reduce((a, f) => a + n(f.text), 0)).toBe(n(c.total!.text));
      expect(temperature.hero!(ctx.pin, 12, { feels })!.chip!.text).toBe(`Feels like ${c.total!.text}`);
    }
    // IREQ: clothing per activity; HSDA does not reach a cold day and says so.
    const ireq = temperature.details({ ...ctx, settings: { feels: 'ireq' } }).find((x) => x.kind === 'sum');
    if (!ireq || ireq.kind !== 'sum') throw new Error('no sum');
    expect(ireq.activity!.cells.map((x) => x.label)).toEqual(['Standing', 'Walking', 'Active']);
    expect(ireq.activity!.cells.every((x) => x.unit === 'clo')).toBe(true);
    const hsda = temperature.details({ ...ctx, settings: { feels: 'hsda' } }).find((x) => x.kind === 'sum');
    if (!hsda || hsda.kind !== 'sum') throw new Error('no sum');
    expect(hsda.message).toMatch(/from 10 to 50/);
    expect(temperature.hero!(ctx.pin, 12, { feels: 'hsda' })!.chip).toBeUndefined();
  });

  it('the height × time grid outlines the pin’s row, and its freezing line is where the profile crosses 0 °C', () => {
    const g = cards.find((c) => c.kind === 'height-time');
    if (!g || g.kind !== 'height-time') throw new Error('no grid');
    expect(Math.abs(g.heights[g.pinRow]! - 1180)).toBeLessThanOrEqual(200);
    const col = g.times.findIndex((t, k) => t <= s.times[12]! && (g.times[k + 1] ?? new Date(8.64e15)) > s.times[12]!);
    expect(col).toBeGreaterThanOrEqual(0);
    // The line is the bar's average freezing level: between the lowest and highest of its hours.
    const fl = g.lines![0]!.heights[col]!;
    const hours = [-2, -1, 0, 1, 2].map((d) => 1000 + atPin(12 + d) / 0.0065 + 180);
    expect(fl).toBeGreaterThan(Math.min(...hours) - 60);
    expect(fl).toBeLessThan(Math.max(...hours) + 60);
  });
});

// Kaden, Dec 27 2026: −10° with 40 km/h of wind said no wind chill, because the feels-like
// read the model's calm 10 m wind instead of the wind at the pin's height.
describe('the feels-like uses the wind the wind layer shows', () => {
  /** −10 °C everywhere; 2 km/h over the model's ground, 40 km/h on every level above. */
  const windy = (levels = true): PointSeries => {
    const s = series(), all = (x: number) => s.times.map(() => x);
    PROFILE_LEVELS.forEach((l) => {
      s.values[`temperature_${l}hPa`] = all(-10);
      if (levels) { s.values[`wind_speed_${l}hPa`] = all(40); s.values[`wind_direction_${l}hPa`] = all(270); }
    });
    if (levels) s.values.wind_direction_10m = all(270);
    return { ...s, label: { model: 'hrdps' } as PointSeries['label'] };
  };
  const feels = (s: PointSeries, ground: number) => temperature.hero!({ series: s, elevation: 1800, ground: { hrdps: ground } }, 12, {})!.chip!.text;

  it('has the ridge wind’s chill where the pin stands above the model’s ground', () => {
    // Environment Canada's table: −10 °C at 40 km/h feels like −21.
    expect(feels(windy(), 1000)).toContain('−21');
  });
  it('has none where the pin is at the model’s calm ground, or where only the 10 m wind was saved', () => {
    expect(feels(windy(), 1800)).toContain('−10');
    expect(feels(windy(false), 1000)).toContain('−10');
  });
  it('follows the model’s ground when it comes in after the forecast', () => {
    const s = windy();
    expect(feels(s, 1800)).toContain('−10');
    expect(feels(s, 1000)).toContain('−21');
  });
});
