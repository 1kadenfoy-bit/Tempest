// Area: maps
import { describe, expect, it } from 'vitest';
import { mapAlone, setMapLayer, weatherCover } from './map-layer';

// The map keeps its own colours under every layer (Kaden, Dec 23 2026: "make the map like the mock up"), so the tests of
// its greying went with it (Dec 3 to Dec 23). What stays is which layer is on the map, and whether anything covers the ground.
describe('the layer on the map', () => {
  it('says when the ground is uncovered, and tells the caller only when that changes', () => {
    expect(mapAlone()).toBe(true);
    expect(setMapLayer('precipitation', false)).toBe(true);
    expect(mapAlone()).toBe(false);
    expect(setMapLayer('temperature', false)).toBe(false);
    expect(setMapLayer('routes', true)).toBe(true);
    expect(mapAlone()).toBe(true);
  });

  it('keeps how much of the map a layer colours, for the glow', () => {
    expect(weatherCover('temperature')).toBe(1);
    expect(weatherCover('precipitation')).toBeLessThan(1);
    expect(weatherCover('routes')).toBe(0);
  });
});
