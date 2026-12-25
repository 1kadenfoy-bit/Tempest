// Area: weather
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { coverageUrl, fetchSnow, parseCoverage, parseTime } from './caldas';

const fx = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const tiff = () => { const b = fx('wcs-CaLDAS-SnowDepth-seymour-2026-12-25T12.tif'); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const T = new Date('2026-12-25T12:00:00Z');

describe('the snow on the ground from ECCC (recorded GeoMet answers, Dec 25, 2026)', () => {
  it('reads the hour of the newest analysis', () => {
    expect(parseTime(fx('caps-CaLDAS-SnowDepth-2026-12-25.xml').toString('utf8'))).toEqual(T);
    expect(() => parseTime('<Layer><Name>Something else</Name></Layer>')).toThrow();
  });
  it('asks for a box at an hour', () => {
    const u = new URL(coverageUrl([-123.2, 49.3, -122.6, 49.7], 16, 16, T));
    expect(u.searchParams.get('time')).toBe('2026-12-25T12:00:00Z');
    expect(u.searchParams.getAll('subset')).toEqual(['lat(49.3,49.7)', 'long(-123.2,-122.6)']);
  });
  it('gives metres of snow, rows from the south: the mountains above the inlet hold the most', () => {
    const a = parseCoverage(tiff(), T), seen = [...a.depths].filter(Number.isFinite);
    expect([a.nx, a.ny]).toEqual([16, 16]);
    a.bbox.forEach((v, k) => expect(v).toBeCloseTo([-123.2, 49.3, -122.6, 49.7][k]!, 1));
    expect(Math.max(...seen)).toBeGreaterThan(0.5);
    expect(Math.max(...seen)).toBeLessThan(5);
    const row = (j: number) => { const r = [...a.depths.slice(j * 16, j * 16 + 16)].filter(Number.isFinite); return r.reduce((x, y) => x + y, 0) / r.length; };
    expect(row(13)).toBeGreaterThan(row(0));
  });
  it('does not take a refusal for an answer', async () => {
    const refusal = async () => new Response('<ServiceExceptionReport/>', { status: 200 });
    await expect(fetchSnow([-123, 49, -122, 50], 4, 4, T, refusal)).rejects.toThrow();
  });
});
