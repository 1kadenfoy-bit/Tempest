// Area: weather
import { describe, expect, it } from 'vitest';
import { parseSpawAreas, spawAreasUrl, spawProductsUrl, spawTimes } from './spaw';

describe('Special Public Avalanche Warnings', () => {
  it('asks Avalanche Canada’s warning areas and products', () => {
    expect(spawAreasUrl()).toBe('https://api.avalanche.ca/spaw/en/areas');
    expect(spawProductsUrl()).toBe('https://api.avalanche.ca/spaw/en/products');
  });

  it('reads the areas (empty while none is in effect, as on Dec 18, 2026)', () => {
    expect(parseSpawAreas({ features: [], type: 'FeatureCollection' })).toEqual([]);
    const square = { type: 'Polygon', coordinates: [[[-123, 49], [-122, 49], [-122, 50], [-123, 50], [-123, 49]]] };
    expect(parseSpawAreas({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: square, properties: {} }, { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] } }] }))
      .toEqual([{ id: 'spaw-0', geometry: square }]);
  });

  it('reads when the warning was issued and expires (the product of Jan 2, 2027), and nothing from null', () => {
    expect(spawTimes(null)).toEqual({ issued: null, expiry: null });
    expect(spawTimes({ issueDateTime: '2026-12-23T21:00:00.000Z', expiryDateTime: '2027-01-04T23:00:00.000Z' }))
      .toEqual({ issued: new Date('2026-12-23T21:00:00Z'), expiry: new Date('2027-01-04T23:00:00Z') });
    expect(spawTimes([{ expiryDateTime: 1797728400000 }])).toEqual({ issued: null, expiry: new Date(1797728400000) });
    expect(spawTimes({ title: 'x' })).toEqual({ issued: null, expiry: null });
  });
});
