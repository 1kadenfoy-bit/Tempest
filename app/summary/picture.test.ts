// Area: interface
import { describe, expect, it } from 'vitest';
import type { PointSeries } from '../../core/vocabulary';
import { pictureCard, skyForm } from './picture';

describe('the sky over a bar', () => {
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

describe('the Summary as one picture', () => {
  const start = new Date(2026, 5, 21, 12);
  const times = Array.from({ length: 6 }, (_, k) => new Date(start.getTime() + k * 3_600_000));
  const card = pictureCard({
    series: { times, values: { precipitation: [0, 0, 0, 0, 2, 0] } } as unknown as PointSeries,
    lat: 49.39, lng: -122.95, ground: 1316, modelGround: 900,
    start, end: new Date(start.getTime() + 6 * 3_600_000), cursor: start, now: start, binHours: 3,
    temperature: null, precipitation: null, wind: null,
    fallsAt: (i) => (i === 4 ? 'rain' : null), danger: null,
    units: { temperature: '°C', precipitation: 'mm', wind: 'km/h' },
  });
  it('shows what falls in the wettest hour of a bar, in the middle of the bar', () => {
    expect(card.sky).toEqual([{ at: new Date(start.getTime() + 4.5 * 3_600_000), form: 'rain' }]);
  });
  it('leaves a gap in the freezing level where the model has none', () => {
    expect(card.freezing.map((f) => f.height)).toEqual([null, null]);
  });
});
