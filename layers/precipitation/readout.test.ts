// Area: weather
import { expect, it } from 'vitest';
import { precipColour } from '../../core/precip/colours';
import { rateTag } from './index';

it('names a rate by what falls, in the map\'s own colour, and calls next to nothing dry', () => {
  expect(rateTag(0.05, 1)).toEqual({ text: 'Dry' });
  expect(rateTag(2.4, 1)).toEqual({ text: '2.4 mm/h snow', color: precipColour('snow', 2.4) });
  expect(rateTag(2.4, 0)).toEqual({ text: '2.4 mm/h rain', color: precipColour('rain', 2.4) });
  expect(rateTag(2.4, 0.5).text).toBe('2.4 mm/h mixed');
});
