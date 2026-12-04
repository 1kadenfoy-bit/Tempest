import { describe, expect, it } from 'vitest';
import { zoneAt } from './zone';

describe('the time zone at a position', () => {
  it('names the usual BC places Pacific time', () => {
    // Kaden's places: the North Shore, Squamish, Whistler, Vancouver.
    for (const [lat, lon] of [[49.3895, -122.948], [49.7, -123.15], [50.12, -122.95], [49.28, -123.12]] as const) {
      expect(zoneAt(lat, lon)).toBe('America/Vancouver');
    }
  });
  it('names places outside BC', () => {
    expect(zoneAt(46.02, 7.75)).toBe('Europe/Zurich'); // Zermatt
    expect(zoneAt(35.68, 139.69)).toBe('Asia/Tokyo');
    expect(zoneAt(39.74, -104.99)).toBe('America/Denver');
    expect(zoneAt(-36.85, 174.76)).toBe('Pacific/Auckland');
  });
  it('knows the parts of BC on Mountain time', () => {
    expect(zoneAt(56.25, -120.85)).toBe('America/Dawson_Creek'); // Fort St. John
    expect(zoneAt(49.5, -115.06)).toBe('America/Edmonton'); // Fernie
  });
  it('reads a longitude that wrapped past the 180° line', () => {
    expect(zoneAt(35.68, 139.69 + 360)).toBe('Asia/Tokyo');
    expect(zoneAt(35.68, 139.69 - 360)).toBe('Asia/Tokyo');
  });
  it('gives nothing for a position that is not on Earth', () => {
    expect(zoneAt(95, 10)).toBeNull();
    expect(zoneAt(Number.NaN, 10)).toBeNull();
  });
});
