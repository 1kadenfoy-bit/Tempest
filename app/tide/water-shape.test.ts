// Area: weather
import { describe, expect, it } from 'vitest';
import { piecesFor, tidal } from './water-picture';

const square = (lon: number, lat: number, d = 0.005): [number, number][] => [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d]];

describe('which water has a tide', () => {
  it('the sea does, everywhere', () => expect(tidal('ocean', '', square(-9, 38))).toBe('sea'));
  it('Pitt Lake does; Harrison Lake and other lakes do not', () => {
    expect(tidal('water', 'lake', square(-122.56, 49.42))).toBe('sea');
    expect(tidal('water', 'lake', square(-121.8, 49.37))).toBeNull();
    expect(tidal('water', 'lake', square(-122.95, 50.1))).toBeNull();
  });
  it('the Fraser does up to Mission, in pieces that hold more than its own line; the river at Hope does not', () => {
    expect(tidal('water', 'river', square(-122.47, 49.171))).toBe('river');
    expect(tidal('water', 'river', square(-123.1, 49.12))).toBe('river');
    expect(tidal('water', 'river', [...square(-122.47, 49.171), ...square(-122.47, 49.25), ...square(-122.4, 49.25)])).toBe('river');
    expect(tidal('water', 'river', square(-121.45, 49.38))).toBeNull();
  });
  it('a pond by the river does not', () => expect(tidal('water', 'pond', square(-122.47, 49.171))).toBeNull());
});

describe('the pieces of the map a picture is made from', () => {
  it('are the ones the map draws, and cover the whole box', () => {
    const got = piecesFor([0.15, 0.34, 0.153, 0.345], 9.7);
    expect(got[0]!.z).toBe(9);
    expect(Math.min(...got.map((p) => p.x)) / 512).toBeLessThanOrEqual(0.15);
    expect((Math.max(...got.map((p) => p.x)) + 1) / 512).toBeGreaterThanOrEqual(0.153);
    expect((Math.max(...got.map((p) => p.y)) + 1) / 512).toBeGreaterThanOrEqual(0.345);
  });
  it('are larger ones for a wide box, never many', () => {
    const got = piecesFor([0.1, 0.3, 0.2, 0.4], 12);
    expect(got.length).toBeLessThanOrEqual(16);
    expect(got[0]!.z).toBe(5);
    expect(piecesFor([0, 0, 1, 1], 2)).toHaveLength(16);
  });
  it('run past the 180° line', () => expect(piecesFor([0.99, 0.3, 1.02, 0.33], 6).some((p) => p.x >= 64)).toBe(true));
});
