// Area: maps
import { expect, it } from 'vitest';
import { clearOnes } from './find-map';

it('draws a pin small when it would lie on one before it, and only then', () => {
  const at = [{ x: 100, y: 100 }, { x: 110, y: 100 }, { x: 150, y: 100 }, { x: 128, y: 100 }];
  // The second lies on the first; the third is clear of the first, and the small second does not count.
  expect(clearOnes(at, 46)).toEqual([true, false, true, false]);
  expect(clearOnes([])).toEqual([]);
});
