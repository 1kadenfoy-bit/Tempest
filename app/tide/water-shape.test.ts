// Area: weather
import { describe, expect, it } from 'vitest';
import { tidal } from './water-shape';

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
