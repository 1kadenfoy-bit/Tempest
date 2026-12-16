import { describe, expect, it } from 'vitest';
import { mercX, mercY } from '../geo/mercator';
import { bandAtHeight, bandHeightsAt, rasterRegions, slopePicture, thin, type RegionPaint } from './slopes';

describe('slope bands', () => {
  it('spans the treeline band 200 m either side of the typical treeline', () => {
    // Sea to Sky: treeline about 1,650 m (core/elevation/bands.ts).
    const h = bandHeightsAt(50.0, -123.0);
    expect(h).toEqual({ treeline: 1450, alpine: 1850 });
    expect(bandAtHeight(h, 900)).toBe('btl');
    expect(bandAtHeight(h, 1450)).toBe('tln');
    expect(bandAtHeight(h, 1849)).toBe('tln');
    expect(bandAtHeight(h, 2100)).toBe('alp');
  });

  it('fills a region and leaves its hole and the outside empty', () => {
    const square = (w: number, s: number, e: number, n: number) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
    const merc: [number, number, number, number] = [mercX(-124), mercY(51), mercX(-122), mercY(49)];
    const r = rasterRegions([[[square(-123.5, 49.5, -122.5, 50.5), square(-123.2, 49.8, -122.8, 50.2)]]], merc, 20, 20);
    const at = (lon: number, lat: number) => r[Math.floor(((mercY(lat) - merc[1]) / (merc[3] - merc[1])) * 20) * 20 + Math.floor(((mercX(lon) - merc[0]) / (merc[2] - merc[0])) * 20)];
    expect(at(-123.35, 50.0)).toBe(0);
    expect(at(-123.0, 50.0)).toBe(255);
    expect(at(-123.9, 50.0)).toBe(255);
  });

  // Kaden, Dec 15 2026 (Round 6 comment): no white pixel line where bands meet; bands meet edge to edge.
  it('colours each pixel by its band, with no line where bands meet', () => {
    const paint: RegionPaint[] = [{ heights: { treeline: 1000, alpine: 2000 }, colours: { btl: [1, 1, 1], tln: [2, 2, 2], alp: [3, 3, 3] } }];
    const heights = new Float32Array([500, 500, 1500, 2500]);
    const regionOf = new Uint8Array([0, 0, 0, 255]);
    const px = slopePicture(heights, regionOf, 2, 2, paint);
    expect([...px.slice(0, 4)]).toEqual([1, 1, 1, 255]);
    expect([...px.slice(4, 8)]).toEqual([1, 1, 1, 255]);
    expect([...px.slice(8, 12)]).toEqual([2, 2, 2, 255]);
    expect(px[15]).toBe(0);
  });

  it('thins a big grid to at most the size asked', () => {
    const t = thin(new Float32Array(100 * 50), 100, 50, 30);
    expect(t.width).toBeLessThanOrEqual(30);
    expect(t.height).toBe(Math.floor(50 / 4));
  });
});
