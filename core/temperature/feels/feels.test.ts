// Area: weather
// The feels-like models against the research code they were built from
// (Dec 20, 2026: pythermalcomfort 4.9.1 for UTCI and IREQ; the HSDA port that
// matched the Army's 14 worked cases in T21-05 Table 5).
import { describe, expect, it } from 'vitest';
import { utci } from './utci';
import { cloNeeded } from './ireq';
import { hsda } from './hsda';
import { meanRadiant } from './radiant';
import { BODY, cloFor, feelsParts, feelsValue, heatFor, outfitFor, type FeelsInput } from './models';

const body = (kmh: number) => Math.min(18, Math.max(0.4, (kmh / 3.6) * BODY));
const at = (t: number, rh: number, wind: number, d: number): FeelsInput => ({ t, rh, wind, tr: t + d });

describe('UTCI', () => {
  it('matches pythermalcomfort', () => {
    expect(utci(-10, 70, 30 / 3.6, -5)).toBeCloseTo(-35.2515, 3);
    expect(utci(30, 40, 10 / 3.6, 55)).toBeCloseTo(34.3837, 3);
    expect(utci(5, 90, 15 / 3.6, 2)).toBeCloseTo(-5.3631, 3);
  });
});

describe('IREQ', () => {
  it('clothing for comfort matches pythermalcomfort (neutral, garment clo)', () => {
    const rows: [number, number, number, number, number[]][] = [
      [-12, 75, 40, 5, [6.0913, 3.6271, 1.5341]],
      [-2, 80, 10, 10, [3.1544, 1.8949, 0.6183]],
      [5, 95, 10, 0, [2.6174, 1.4948, 0.4088]],
    ];
    const acts: [number, number][] = [[80, 0], [135, 1.1], [260, 0.8]];
    for (const [t, rh, kmh, d, want] of rows) {
      acts.forEach(([met, walk], k) => expect(cloNeeded({ t, tr: t + d, v: body(kmh), rh, met, walk, p: 1 })).toBeCloseTo(want[k]!, 2));
    }
  });
  it('feels-like: the calm-shade temperature needing the same clothing', () => {
    expect(feelsValue('ireq', at(-12, 75, 40, 5))).toBeCloseTo(-29.82, 1);
    expect(feelsValue('ireq', at(-2, 80, 10, 10))).toBeCloseTo(-3.28, 1);
    expect(feelsValue('ireq', at(5, 95, 10, 0))).toBeCloseTo(2.81, 1);
    expect(feelsValue('ireq', at(-5, 50, 0, 0))).toBeCloseTo(-5, 1);
  });
  it('covers 10 °C and colder only', () => {
    expect(feelsValue('ireq', at(11, 50, 10, 0))).toBeNaN();
    expect(feelsParts('ireq', at(11, 50, 10, 0))).toBeNull();
  });
});

describe('HSDA', () => {
  it('core temperature and sweat match the research port', () => {
    const r = heatFor(at(30, 40, 10, 25), 'walk');
    expect(r.core).toBeCloseTo(37.9255, 3);
    expect(r.sweat).toBeCloseTo(0.3564, 3);
    expect(hsda({ t: 35, rh: 20, v: (40 / 3.6) * BODY, tr: 60, met: 260 }).core).toBeCloseTo(38.8772, 3);
  });
  it('feels-like: the calm-shade temperature with the same core temperature', () => {
    expect(feelsValue('hsda', at(30, 40, 10, 25))).toBeCloseTo(34.5, 1);
    expect(feelsValue('hsda', at(35, 20, 40, 25))).toBeCloseTo(35.2, 1);
    expect(feelsValue('hsda', at(22, 65, 10, 28))).toBeCloseTo(30.1, 1);
    expect(feelsValue('hsda', at(25, 50, 0, 0))).toBeCloseTo(25, 1);
  });
  it('covers 10 to 50 °C only', () => {
    expect(feelsValue('hsda', at(5, 50, 10, 0))).toBeNaN();
    expect(feelsValue('hsda', at(51, 20, 10, 0))).toBeNaN();
  });
});

describe('the parts add up', () => {
  it('Air + Wind + Humidity + Sky = Feels like, every model', () => {
    for (const m of ['simple', 'utci', 'ireq', 'hsda'] as const) {
      for (const x of [at(-2, 80, 10, 10), at(-15, 70, 50, 5), at(30, 40, 10, 25), at(8, 90, 20, -6)]) {
        const p = feelsParts(m, x);
        if (!p) continue;
        expect(p.air + p.wind + p.humidity + (p.sky ?? 0)).toBeCloseTo(p.total, 6);
        expect(p.total).toBeCloseTo(feelsValue(m, x), 6);
      }
    }
  });
  it('simple: wind chill is the wind, the sky adds nothing', () => {
    const p = feelsParts('simple', at(-10, 70, 30, 10))!;
    expect(p.humidity).toBe(0);
    expect(p.sky).toBe(0);
    expect(p.wind).toBeLessThan(-5);
  });
  it('an unknown sky shows no sky part', () => {
    expect(feelsParts('utci', { t: -2, rh: 80, wind: 10, tr: null })!.sky).toBeNull();
  });
});

describe('sky', () => {
  it('a clear night sky cools, full sun warms', () => {
    expect(meanRadiant({ t: -20, rh: 80, shortwave: 0, cloud: 0, sunElevation: -20 })).toBeLessThan(-28);
    expect(meanRadiant({ t: -20, rh: 80, shortwave: 0, cloud: 1, sunElevation: -20 })).toBeCloseTo(-20.5, 0);
    const noon = meanRadiant({ t: 30, rh: 40, shortwave: 900, cloud: 0, sunElevation: 60 });
    expect(noon - 30).toBeGreaterThan(18);
    expect(noon - 30).toBeLessThan(32);
  });
});

describe('clothing', () => {
  it('names the lightest outfit warm enough', () => {
    expect(outfitFor(0.3)).toBe('t-shirt, shorts');
    expect(outfitFor(1.9)).toBe('down jacket, ski pants');
    expect(outfitFor(3.2)).toBe('down jacket, ski pants, toque, gloves');
    expect(outfitFor(5)).toBe('more than a full ski outfit');
    expect(cloFor(at(-2, 80, 10, 10), 'stand')).toBeCloseTo(3.15, 1);
  });
});
