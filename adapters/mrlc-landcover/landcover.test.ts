// Area: maps
import { expect, it } from 'vitest';
import { COVER } from '../../core/landscape/plants';
import { classesIn, classOf, pictureUrl, productAt, zoomFor } from './landcover';

it('reads each map by its own legend, and nothing where it is clear', () => {
  const at = (hex: string, solid = 255) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(solid);
  expect([...classesIn(new Uint8ClampedArray([...at('1c6330'), ...at('aa7028'), ...at('1c6330', 0), ...at('123456')]), productAt(-119.5, 37.7))]).toEqual([42, 82, 0, 0]);
  expect([...classesIn(new Uint8ClampedArray([...at('236b3d'), ...at('b0973d')]), productAt(-150, 63))]).toEqual([42, 51]);
  expect(productAt(-156.3, 20.8).layer).toContain('_HI');
  // Juneau stands in the panhandle, Seattle does not.
  expect(productAt(-134.4, 58.3).layer).toContain('_AK');
  expect(productAt(-122.3, 47.6).layer).toContain('_L48');
});
it('speaks in Canada’s classes: wooded wetland is bog in Maine and forest in Louisiana', () => {
  expect(classOf(42, 40)).toBe(COVER.needle);
  expect(classOf(90, 45)).toBe(COVER.wetland);
  expect(classOf(90, 30)).toBe(COVER.leaf);
  expect(classOf(0, 40)).toBe(0);
});
it('asks for a picture as fine as needed and no finer than the database', () => {
  expect(zoomFor(25, 37)).toBe(12);
  expect(zoomFor(5, 37)).toBe(12);
  expect(zoomFor(400, 37)).toBeLessThan(9);
  expect(pictureUrl(productAt(-100, 40), 1, 0, 0)).toContain('bbox=-20037508.343,0.000,0.000,20037508.343&width=512');
});
