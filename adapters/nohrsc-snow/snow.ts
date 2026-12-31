// Adapter: the US National Weather Service's analysis of the snow on the ground
// (SNODAS, of its National Operational Hydrologic Remote Sensing Center): a snow
// model corrected by people with satellites, flights and stations.
//
// Checked Dec 31, 2026:
// - One file a day, for 06:00 UTC, out about 14:00: whole numbers of
//   millimetres on 1 km squares over the lower 48 states and a little beyond.
//   Not Alaska or Hawaii. 17 MB with no CORS header, so the station helper cuts
//   the depth into tiles of 5° in squares of about 2.5 km (tools/snow/), some
//   210 kB for the whole country.
// - The map service that shows the same (mapservices.weather.noaa.gov) gives
//   pictures in a few wide classes only: not used.
// - On glaciers the model never melts last year's snow: 27 m on Mount Rainier.
//   Depths past MOST are taken as not known.
import type { SnowAnalysis } from '../eccc-geomet/caldas';
import { areaContains, type Area } from '../../core/sources/area';
import { CANADA, US } from '../../core/sources/areas';
import { arr, obj } from '../read-json';
import { BASE } from '../station-relay/relay';

export const source = {
  id: 'nohrsc-snodas',
  name: 'US snow on the ground (SNODAS)',
  provides: 'How deep the snow lies, the Snow layer’s starting point in the lower 48 states, 1 km, once a day',
  baseUrl: `${BASE}/snow/us`,
  licence: 'Public domain (US Government)',
  attribution: 'Snow on the ground in the US: SNODAS, National Operational Hydrologic Remote Sensing Center, at the National Snow and Ice Data Center',
  link: 'https://nsidc.org/data/g02158',
  kind: 'snow-analysis',
  variables: ['snow_depth'],
  area: US as Area,
  time: { kind: 'observed', pastHours: 0, stepMinutes: 1440, perDay: 1 },
  gridKm: 1,
  offline: false,
} as const;

/** As tools/snow/lib.mjs writes the tiles: 5° a side, centimetres, rows from the south. */
const SIZE = 5, NX = 150, NY = 200;
/** Centimetres past which a depth is a glacier's or none at all. */
const MOST = 1200;
/** An analysis older than this does not stand for the snow lying now. */
const OLD_MS = 3 * 86_400_000;

/** Whether a place is this analysis's before ECCC's, which reaches a little into the US. */
export const isUs = (lon: number, lat: number): boolean => areaContains(US, lon, lat) && !areaContains(CANADA, lon, lat);

interface Index { time: Date; tiles: Set<string> }
export async function fetchIndex(now = new Date(), fetchFn: typeof fetch = fetch): Promise<Index> {
  const res = await fetchFn(`${source.baseUrl}/index.json`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = obj(await res.json() as unknown), time = new Date(typeof j.time === 'number' ? j.time : NaN), tiles = arr(j.tiles).filter((k): k is string => typeof k === 'string');
  if (!(now.getTime() - time.getTime() < OLD_MS) || !tiles.length) throw new Error('no recent US analysis of the snow');
  return { time, tiles: new Set(tiles) };
}

async function fetchTile(key: string, time: Date, fetchFn: typeof fetch): Promise<Uint16Array> {
  // The day in the address: a tile kept by the browser is not taken for the next day's.
  const res = await fetchFn(`${source.baseUrl}/${key}.gz?t=${time.getTime()}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if (buf.byteLength !== NX * NY * 2) throw new Error('unexpected tile of snow');
  const view = new DataView(buf);
  return Uint16Array.from({ length: NX * NY }, (_, k) => view.getUint16(k * 2, true));
}

/** The snow on the ground over a box, blended between the squares about each point; NaN where it is not known. */
export async function fetchSnow(bbox: readonly [number, number, number, number], nx: number, ny: number, { time, tiles }: Index, fetchFn: typeof fetch = fetch): Promise<SnowAnalysis> {
  const [w, s, e, n] = bbox, dx = SIZE / NX, dy = SIZE / NY, wanted: string[] = [];
  for (let x = Math.floor((w - dx) / SIZE); x <= (e + dx) / SIZE; x++) for (let y = Math.floor((s - dy) / SIZE); y <= (n + dy) / SIZE; y++) wanted.push(`${x * SIZE}_${y * SIZE}`);
  const read = new Map(await Promise.all(wanted.filter((k) => tiles.has(k)).map(async (k) => [k, await fetchTile(k, time, fetchFn)] as const)));
  /** The depth (cm) in the square numbered from the world's corner. */
  const cm = (i: number, j: number): number => {
    const x = Math.floor(i / NX), y = Math.floor(j / NY), v = read.get(`${x * SIZE}_${y * SIZE}`)?.[(j - y * NY) * NX + (i - x * NX)];
    return v === undefined || v > MOST ? NaN : v;
  };
  const depths = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (w + ((i + 0.5) * (e - w)) / nx) / dx - 0.5, y = (s + ((j + 0.5) * (n - s)) / ny) / dy - 0.5, x0 = Math.floor(x), y0 = Math.floor(y);
    let sum = 0, share = 0;
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const v = cm(x0 + a, y0 + b), by = (a ? x - x0 : 1 - x + x0) * (b ? y - y0 : 1 - y + y0);
      if (Number.isFinite(v)) { sum += v * by; share += by; }
    }
    depths[j * nx + i] = share >= 0.5 ? sum / share / 100 : NaN;
  }
  return { time, bbox: [w, s, e, n], nx, ny, depths };
}
