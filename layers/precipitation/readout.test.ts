// Area: weather
import { expect, it } from 'vitest';
import { precipColour } from '../../core/precip/colours';
import type { PointSeries } from '../../core/vocabulary';
import type { PinData } from '../contract';
import { hero, precipitation, rateTag } from './index';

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
