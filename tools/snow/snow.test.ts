// Area: weather
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GRID, hourOf, TILE, tilesOf, untar } from './lib.mjs';
import { fetchIndex, fetchSnow, isUs } from '../../adapters/nohrsc-snow/snow';

const T = Date.UTC(2026, 11, 30, 6), NOW = new Date(T + 86_400_000);
/** A small analysis: 2° by 1° from 111 W, 41 N, bare in the west and a metre deep in the east, with a glacier's 27 m and one square without a value. */
const small = { nx: 240, ny: 120, west: -112, north: 41, step: 1 / 120, none: GRID.none };
const data = Buffer.alloc(small.nx * small.ny * 2);
for (let j = 0; j < small.ny; j++) for (let i = 0; i < small.nx; i++) data.writeInt16BE(i < 120 ? 0 : i >= 200 && j >= 100 ? 27_000 : i >= 160 && i < 164 && j < 3 ? GRID.none : 1000, (j * small.nx + i) * 2);
const tiles: Map<string, Buffer> = tilesOf(data, small, TILE);

const server = (time: number) => (async (url: string | URL | Request) => {
  const name = String(url).split('/snow/us/')[1]!.split('?')[0]!;
  if (name === 'index.json') return new Response(JSON.stringify({ time, tiles: [...tiles.keys()] }));
  const t = tiles.get(name.replace('.gz', ''));
  return t ? new Response(new Uint8Array(gzipSync(t))) : new Response('', { status: 404 });
}) as typeof fetch;

describe('the snow on the ground in the US (SNODAS)', () => {
  it('cuts the grid into tiles, and reads them back as metres, rows from the south', async () => {
    expect([...tiles.keys()].sort()).toEqual(['-115_40']);
    const index = await fetchIndex(NOW, server(T)), a = await fetchSnow([-112, 40, -110, 41], 20, 10, index, server(T));
    expect(a.time.getTime()).toBe(T);
    const at = (i: number, j: number) => a.depths[j * 20 + i]!;
    expect(at(2, 5)).toBe(0);
    expect(at(15, 5)).toBeCloseTo(1, 2);
    // The glacier's impossible depth, in the south-east corner, is not known.
    expect(at(19, 0)).toBeNaN();
    expect(at(19, 9)).toBeCloseTo(1, 2);
  });
  it('knows nothing outside its tiles, and refuses an old analysis', async () => {
    const a = await fetchSnow([-105, 42, -104, 43], 4, 4, await fetchIndex(NOW, server(T)), server(T));
    expect([...a.depths].every(Number.isNaN)).toBe(true);
    await expect(fetchIndex(NOW, server(T - 5 * 86_400_000))).rejects.toThrow();
  });
  it('is asked first in the US, and ECCC’s in Canada', () => {
    expect([isUs(-111.63, 40.58), isUs(-122.95, 50.1), isUs(-73.9, 44.1)]).toEqual([true, false, true]);
  });
  it('reads the hour from the file beside the grid, and refuses another shape', () => {
    const text = `Data units: Meters / 1000.000000\nNumber of columns: 6935      \nNumber of rows: 3351      \nStart year: 2026\nStart month: 12\nStart day: 30\nStart hour: 6 \n`;
    expect(hourOf(text)).toBe(T);
    expect(() => hourOf(text.replace('6935', '700'))).toThrow();
    expect(() => untar(Buffer.concat([Buffer.from('a.txt'.padEnd(124, '\0') + '00000001000 '.padEnd(388, '\0')), Buffer.alloc(100)]))).toThrow('cut short');
  });
});
