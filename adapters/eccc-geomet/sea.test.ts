// Area: weather
import { describe, expect, it } from 'vitest';
import { EASTWARD, fetchSeaPoint, fetchSeaRun, gridUrl, LEVEL, parseGrid, parseRun, pointUrl } from './sea';

const T = new Date('2026-12-26T18:00:00Z');
const caps = `<Layer><Name>${LEVEL}</Name><Dimension name="time" units="ISO8601" default="2026-12-26T18:00:00Z">2026-12-26T00:00:00Z/2027-01-05T00:00:00Z/PT1H</Dimension><Dimension name="reference_time" units="ISO8601" default="2026-12-26T00:00:00Z" multipleValues="1">2026-12-25T00:00:00Z/2026-12-26T00:00:00Z/PT12H</Dimension></Layer>`;

/** A two by two GeoTIFF of 32-bit floats, north row first, as GeoMet sends it. */
function tiff(values: number[]): ArrayBuffer {
  const b = new DataView(new ArrayBuffer(8 + 2 + 11 * 12 + 4 + 72 + 16)), data = 146 + 72;
  b.setUint16(0, 0x4949, true); b.setUint16(2, 42, true); b.setUint32(4, 8, true); b.setUint16(8, 11, true);
  ([[256, 4, 1, 2], [257, 4, 1, 2], [258, 3, 1, 32], [259, 3, 1, 1], [273, 4, 1, data], [277, 3, 1, 1], [278, 4, 1, 2], [279, 4, 1, 16], [339, 3, 1, 3], [33550, 12, 3, 146], [33922, 12, 6, 170]] as const)
    .forEach(([tag, type, count, value], k) => { const o = 10 + k * 12; b.setUint16(o, tag, true); b.setUint16(o + 2, type, true); b.setUint32(o + 4, count, true); b.setUint32(o + 8, value, true); });
  [0.5, 0.5, 0, 0, 0, 0, -124, 50, 0].forEach((v, k) => b.setFloat64(146 + k * 8, v, true));
  values.forEach((v, k) => b.setFloat32(data + k * 4, v, true));
  return b.buffer;
}

describe('the sea forecasts', () => {
  it('reads the newest run and its hours', () => {
    const r = parseRun(caps, LEVEL);
    expect(r.run.toISOString()).toBe('2026-12-26T00:00:00.000Z');
    expect((r.to.getTime() - r.from.getTime()) / 3_600_000).toBe(240);
  });
  it('says so when the layer or its hours are missing, or the service refuses', async () => {
    expect(() => parseRun(caps, EASTWARD)).toThrow(/names no hours/);
    await expect(fetchSeaRun(LEVEL, async () => new Response('', { status: 503 }))).rejects.toThrow('HTTP 503');
  });
  it('turns the picture the right way up; exactly 0 is no sea', () => {
    const g = parseGrid(tiff([1, 2, 0, -0.5]));
    expect([...g.values]).toEqual([NaN, -0.5, 1, 2]);
    expect(g.bbox).toEqual([-124, 49, -123, 50]);
  });
  it('asks for one layer and one hour, as GeoMet takes them', () => {
    const grid = decodeURIComponent(gridUrl(LEVEL, [-124, 49, -123, 50], 8, 9, T));
    expect(grid).toContain('scalesize=long(8),lat(9)');
    expect(grid).toContain('time=2026-12-26T18:00:00Z');
    expect(new URL(pointUrl(LEVEL, 49, -123, T)).searchParams.get('query_layers')).toBe(LEVEL);
  });
  it('reads a point; land, and a refusal in XML, are no value', async () => {
    const say = (body: string) => async () => new Response(body);
    expect(await fetchSeaPoint(LEVEL, 49, -123, T, say('{"features":[{"properties":{"value":0.42}}]}'))).toBe(0.42);
    expect(await fetchSeaPoint(LEVEL, 49, -123, T, say('{"features":[{"properties":{"value":0}}]}'))).toBeNaN();
    expect(await fetchSeaPoint(LEVEL, 49, -123, T, say('<ServiceException/>'))).toBeNaN();
  });
});
