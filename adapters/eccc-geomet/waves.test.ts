// Area: weather
import { describe, expect, it } from 'vitest';
import { geoTiff } from '../../e2e/geo-tiff';
import { fetchWaveGrid, fetchWaveNumber } from './waves';

const T = new Date('2026-12-26T12:00:00Z'), BOX = [-127, 48, -125, 50] as const;
/** GeoMet with one value for each layer whose name holds a word. */
const geomet = (values: Record<string, number>, asked: string[] = []): typeof fetch => async (url) => {
  const u = decodeURIComponent(String(url)), name = Object.keys(values).find((k) => u.includes(k));
  asked.push(u);
  if (!name) return new Response('', { status: 404 });
  const b = geoTiff(...BOX, 4, 4, values[name]!);
  return new Response(new Uint8Array(b));
};

describe('ECCC’s wave forecasts', () => {
  it('turn "comes from" into the way the waves run', async () => {
    const g = await fetchWaveGrid('coastal', 'all', BOX, 4, 4, T, geomet({ SignificantWaveHeight: 3, PeakWavePeriod: 12, PeakWaveDir: 270 }));
    expect(g.nx * g.ny).toBe(16);
    expect(g.h[5]).toBeCloseTo(3); expect(g.t[5]).toBeCloseTo(12);
    expect(g.e[5]).toBeCloseTo(1); expect(g.n[5]).toBeCloseTo(0);
  });
  it('have no waves where the height is exactly 0: there is no sea', async () => {
    const g = await fetchWaveGrid('global', 'all', BOX, 4, 4, T, geomet({ HTSGW: 0, PWPER: 0, PWAVEDIR: 0 }));
    expect([...g.h].every(Number.isNaN)).toBe(true);
  });
  it('add the second swell to the first by energy', async () => {
    const g = await fetchWaveGrid('coastal', 'swell', BOX, 4, 4, T, geomet({ FirstSwellSignificant: 3, FirstSwellPeak: 14, FirstSwellMean: 180, SecondSwell: 4, '2.5km_SignificantWaveHeight': 6 }));
    expect(g.h[0]).toBeCloseTo(5); expect(g.n[0]).toBeCloseTo(1);
  });
  it('fail aloud, and a refusal at a place is no number', async () => {
    await expect(fetchWaveGrid('coastal', 'all', BOX, 4, 4, T, async () => new Response('', { status: 503 }))).rejects.toThrow('HTTP 503');
    expect(await fetchWaveNumber('x', 49, -126, T, async () => new Response('<ServiceException/>'))).toBeNaN();
    expect(await fetchWaveNumber('x', 49, -126, T, async () => new Response('{"features":[{"properties":{"value":2.5}}]}'))).toBe(2.5);
  });
});
