// Area: weather
import { expect, it } from 'vitest';
import { precipColour } from '../../core/precip/colours';
import type { PointSeries } from '../../core/vocabulary';
import type { PinData } from '../contract';
import { facts, hero, precipitation, rateTag } from './index';

// Kaden, Dec 24 2026: snow in cm/h on the map ("They should be cm/hr"), rain and mixed in mm/h. Snow was in mm/h of water.
it('names a rate by what falls, in the map\'s own colour, and calls next to nothing dry', () => {
  expect(rateTag(0.05, 1, 10)).toEqual({ text: 'Dry' });
  expect(rateTag(9.5, 1, 8.4)).toEqual({ text: '8 cm/h snow', color: precipColour('snow', 9.5) });
  expect(rateTag(0.6, 1, 10).text).toBe('0.6 cm/h snow');
  expect(rateTag(2.4, 0, 10)).toEqual({ text: '2.4 mm/h rain', color: precipColour('rain', 2.4) });
  expect(rateTag(2.4, 0.5, 10).text).toBe('2.4 mm/h mixed');
});

it('says the same amount of snow on the pin, on a peak\'s tag and on the card, whatever the snow ratio chosen', () => {
  const s = { times: [new Date(0)], stepHours: 1, values: { precipitation: [9.5], snowfall_water_equivalent: [9.5] } } as unknown as PointSeries;
  const pin: PinData = { series: s, elevation: 948 };
  for (const [ratio, cm] of [['7:1', 7], ['10:1', 10]] as const) {
    const card = hero(pin, 0, ratio)!;
    expect(`${card.value} ${card.unit}`).toBe(`${cm} cm/h`);
    expect(precipitation.readout(pin, 0, { ratio }).value).toBe(`${cm} cm/h snow`);
    expect(precipitation.tag!({ value: 9.5, second: 9.5, kuchera: 12 }, { ratio }).text).toBe(`${cm} cm/h snow`);
  }
  expect(precipitation.tag!({ value: 9.5, second: 9.5, kuchera: 12 }, { ratio: 'kuchera' }).text).toBe('11 cm/h snow');
});

it('never calls the hours after a short forecast dry: it says how many it has', () => {
  // HRRR most hours of the day: 18 hours and no more (found Jan 1, 2027).
  const times = Array.from({ length: 17 }, (_, k) => new Date(k * 3_600_000)), none = times.map(() => 0);
  const pin = (n: number): PinData => ({ series: { times: times.slice(0, n), stepHours: 1, values: { precipitation: none.slice(0, n), snowfall_water_equivalent: none.slice(0, n) } } as unknown as PointSeries, elevation: 948 });
  expect(facts(pin(17), 0)[0]).toEqual({ label: 'Next 16 h', value: 'Dry' });
  expect(facts(pin(1), 0)[0]).toEqual({ label: 'Next 24 h', value: '–' });
});

it('reads a 3-hour step as three hours, in a forecast that begins hour by hour', () => {
  const s = { times: [0, 1, 4].map((h) => new Date(h * 3_600_000)), stepHours: 1, values: { precipitation: [6, 6, 6], snowfall_water_equivalent: [0, 0, 0] } } as unknown as PointSeries;
  const pin: PinData = { series: s, elevation: 10 };
  expect([1, 2].map((i) => precipitation.readout(pin, i, {}).value)).toEqual(['6.0 mm/h rain', '2.0 mm/h rain']);
  expect(hero(pin, 2)!.value).toBe('2.0');
});

it('gives a little snow as a little, never as dry under a card that says it is snowing', () => {
  // Whistler, Jan 1, 2027: "0.2 cm/h snow" now and "Next 24 h: Dry" beside it.
  const times = Array.from({ length: 30 }, (_, k) => new Date(k * 3_600_000)), water = times.map((_, k) => (k > 0 && k < 3 ? 0.15 : 0));
  const pin = { series: { times, stepHours: 1, values: { precipitation: water, snowfall_water_equivalent: water } } as unknown as PointSeries, elevation: 948 };
  expect(facts(pin, 0)[0]).toEqual({ label: 'Next 24 h', value: '0.3 cm' });
});
