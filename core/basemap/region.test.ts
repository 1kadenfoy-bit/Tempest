import { describe, expect, it } from 'vitest';
import { BC } from '../sources/areas';
import { featureInside, tilePlace, tilePointLngLat } from './region';

const tileOf = (lon: number, lat: number, z: number): [number, number, number] => {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return [z, x, y];
};

describe('tilePlace', () => {
  it('finds tiles wholly inside BC', () => {
    expect(tilePlace(BC, ...tileOf(-123.0, 49.4, 12))).toBe('inside'); // the North Shore
    expect(tilePlace(BC, ...tileOf(-117.6, 51.3, 10))).toBe('inside'); // Rogers Pass
  });
  it('finds tiles wholly outside BC', () => {
    expect(tilePlace(BC, ...tileOf(-115.57, 51.18, 12))).toBe('outside'); // Banff, Alberta
    expect(tilePlace(BC, ...tileOf(8.0, 46.5, 9))).toBe('outside'); // the Alps
    expect(tilePlace(BC, ...tileOf(-121.7, 46.85, 10))).toBe('outside'); // Mount Rainier
  });
  it('finds tiles across the border', () => {
    expect(tilePlace(BC, ...tileOf(-120.0, 56.0, 9))).toBe('edge'); // the 120th meridian
    expect(tilePlace(BC, ...tileOf(-120.0, 49.0, 8))).toBe('edge'); // the 49th parallel
    expect(tilePlace(BC, 0, 0, 0)).toBe('edge'); // the whole world holds BC's border
  });
});

describe('features', () => {
  it('reads a point of a tile back as longitude and latitude', () => {
    const [lon, lat] = tilePointLngLat(0, 0, 0, 0.5, 0.5);
    expect(lon).toBeCloseTo(0);
    expect(lat).toBeCloseTo(0);
  });
  it('tells a glacier in BC from one in Alberta in the same tile', () => {
    // A zoom-7 tile over the Rockies' divide holds both provinces.
    const [z, x, y] = tileOf(-117.5, 52.0, 7);
    const at = (lon: number, lat: number) => {
      const n = 2 ** z;
      const u = ((lon + 180) / 360) * n - x;
      const r = (lat * Math.PI) / 180;
      const v = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n - y;
      return featureInside(BC, z, x, y, u, v);
    };
    expect(at(-117.8, 51.6)).toBe(true); // Selkirks, BC
    expect(at(-116.4, 51.65)).toBe(false); // Wapta Icefield's Alberta side
  });
});
