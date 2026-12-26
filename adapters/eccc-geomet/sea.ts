// Adapter: ECCC's forecasts of the sea, through GeoMet: how high it stands
// everywhere (GDSPS, tide and weather together, 15 km, 10 days) and how the
// water runs round Canada (CIOPS and CAPS, 500 m to 3 km, 2 days).
//
// Checked Dec 26, 2026 from the build machine:
// - GDSPS_15km_SeaSfcHeight (tide and weather) and GDSPS_15km_StormSurge (the
//   weather's part), metres from the middle level, hourly to 240 h, two runs a
//   day. Without its weather part it was 8 to 15 cm off the tide stations'
//   own predictions at Halifax, Victoria, Point Atkinson, Tofino, Prince
//   Rupert and Honolulu over three days, 28 cm at Newlyn.
// - CIOPS-SalishSea_500m_SeaWaterVelocityX_0.5m and …Y_0.5m, metres a second
//   towards the east and north at half a metre deep, hourly to 48 h, four runs
//   a day, 47 to 51° N and 126.2 to 121.1° W. Called experimental by ECCC.
// - CIOPS-West_2km_… (140 to 122° W, 44.3 to 60° N) and CIOPS-East_2km_… (77 to
//   37° W, 34.9 to 54.5° N) the same way. CAPS-Ocean_3km_… (the Arctic, Hudson
//   Bay and both oceans north of 44° N, experimental, two runs a day) keeps its
//   parts along its own turned grid, not east and north: its files name the
//   grid's north pole at 0° N, 83.875° E, and turned by it they agree in
//   direction with CIOPS East and West within 2° on average (before: 42° to
//   52° off).
// - WCS answers a GeoTIFF of 32-bit floats (geotiff.ts), CORS *; exactly 0
//   where there is no sea. One hour a request; GetFeatureInfo likewise takes
//   one layer and one hour.
// Online only: GeoMet asks not to be bulk-copied.
import { WORLD, type Area } from '../../core/sources/area';
import { readGeoTiff } from './geotiff';

const BASE = 'https://geo.weather.gc.ca/geomet';
const box = (w: number, s: number, e: number, n: number): Area['rings'][number] => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const CANADAS_SEAS: Area = { name: 'The seas round Canada', rings: [box(-140, 44.3, -121.11, 60), box(-77, 34.9, -37.1, 54.4), box(-180, 44, 180, 89.9)] };
const COMMON = { baseUrl: BASE, licence: 'Open Government Licence – Canada', offline: false } as const;

export const levelSource = {
  ...COMMON,
  id: 'eccc-gdsps',
  name: 'ECCC sea level forecast (GDSPS)',
  provides: 'The height of the sea on the map, and the weather’s part of it at the pin',
  attribution: 'Contains information from Environment and Climate Change Canada (Global Deterministic Storm Surge Prediction System)',
  link: 'https://eccc-msc.github.io/open-data/msc-data/nwp_gdsps/readme_gdsps_en/',
  kind: 'sea-model',
  variables: ['sea level', 'storm surge'],
  area: WORLD,
  time: { kind: 'forecast', reachHours: 240, stepMinutes: 60, perDay: 2 },
  gridKm: 15,
} as const;

export const currentSource = {
  ...COMMON,
  id: 'eccc-ciops',
  name: 'ECCC currents (CIOPS and CAPS)',
  provides: 'How fast and which way the water runs in the Pacific, the Arctic and the Atlantic round Canada',
  attribution: 'Contains information from Environment and Climate Change Canada (Coastal Ice Ocean Prediction System; Canadian Arctic Prediction System)',
  link: 'https://eccc-msc.github.io/open-data/msc-data/nwp_ciops/readme_ciops_en/',
  kind: 'sea-model',
  variables: ['surface current'],
  area: CANADAS_SEAS,
  time: { kind: 'forecast', reachHours: 48, stepMinutes: 60, perDay: 4 },
  gridKm: 0.5,
} as const;

export const LEVEL = 'GDSPS_15km_SeaSfcHeight', SURGE = 'GDSPS_15km_StormSurge';
export const EASTWARD = 'CIOPS-SalishSea_500m_SeaWaterVelocityX_0.5m', NORTHWARD = 'CIOPS-SalishSea_500m_SeaWaterVelocityY_0.5m';
/** A forecast of the currents: its two layers, the box it covers, its squares (degrees), and where its grid's north pole lies if its parts follow the grid. */
export interface CurrentModel {
  id: 'salish' | 'west' | 'east' | 'arctic';
  name: string; short: string; km: number;
  x: string; y: string;
  box: readonly [number, number, number, number];
  step: readonly [number, number];
  pole?: { lat: number; lon: number };
}
/** The finest first. */
export const CURRENT_MODELS: readonly CurrentModel[] = [
  { id: 'salish', name: 'ECCC CIOPS Salish Sea', short: 'CIOPS', km: 0.5, x: EASTWARD, y: NORTHWARD, box: [-126.2, 47, -121.11, 50.99], step: [0.0069, 0.0045] },
  { id: 'west', name: 'ECCC CIOPS West', short: 'CIOPS', km: 2, x: 'CIOPS-West_2km_SeaWaterVelocityX_0.5m', y: 'CIOPS-West_2km_SeaWaterVelocityY_0.5m', box: [-140, 44.3, -122.02, 59.98], step: [0.03, 0.02] },
  { id: 'east', name: 'ECCC CIOPS East', short: 'CIOPS', km: 2, x: 'CIOPS-East_2km_SeaWaterVelocityX_0.5m', y: 'CIOPS-East_2km_SeaWaterVelocityY_0.5m', box: [-77, 34.88, -37.03, 54.46], step: [0.03, 0.02] },
  { id: 'arctic', name: 'ECCC CAPS', short: 'CAPS', km: 3, x: 'CAPS-Ocean_3km_SeaWaterVelocityX_0.5m', y: 'CAPS-Ocean_3km_SeaWaterVelocityY_0.5m', box: [-180, 44, 180, 89.9], step: [0.05, 0.027], pole: { lat: 0, lon: 83.875 } },
];

type Box = readonly [number, number, number, number];
export interface SeaRun { run: Date; from: Date; to: Date }
/** Metres (or metres a second) over a box, rows south to north; not a number where there is no sea. */
export interface SeaGrid { bbox: [number, number, number, number]; nx: number; ny: number; values: Float32Array }

const iso = (t: Date) => t.toISOString().replace('.000Z', 'Z');
const TIMEOUT = 20_000;

export function parseRun(xml: string, layer: string): SeaRun {
  const at = xml.indexOf(`<Name>${layer}</Name>`), part = at < 0 ? '' : xml.slice(at);
  const [from, to] = (/<Dimension name="time"[^>]*>([^<]+)</.exec(part)?.[1] ?? '').split('/').map((x) => new Date(x));
  const run = new Date(/<Dimension name="reference_time"[^>]*default="([^"]+)"/.exec(part)?.[1] ?? NaN);
  if (!from || !to || [run, from, to].some((d) => Number.isNaN(d.getTime()))) throw new Error(`GeoMet names no hours for ${layer}`);
  return { run, from, to };
}

/** The newest run of a layer and the hours it has. */
export async function fetchSeaRun(layer: string, fetchFn: typeof fetch = fetch): Promise<SeaRun> {
  const res = await fetchFn(`${BASE}?service=WMS&version=1.3.0&request=GetCapabilities&layer=${layer}`, { signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseRun(await res.text(), layer);
}

export function gridUrl(layer: string, [w, s, e, n]: Box, nx: number, ny: number, time: Date): string {
  return `${BASE}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${layer}&subset=lat(${s},${n})&subset=long(${w},${e})&scalesize=long(${nx}),lat(${ny})&format=image/tiff&time=${iso(time)}`;
}

export function parseGrid(buf: ArrayBuffer): SeaGrid {
  const r = readGeoTiff(buf), values = new Float32Array(r.width * r.height);
  for (let j = 0; j < r.height; j++) for (let i = 0; i < r.width; i++) {
    const v = r.data[(r.height - 1 - j) * r.width + i]!;
    values[j * r.width + i] = v !== 0 && Math.abs(v) < 30 ? v : NaN;
  }
  return { bbox: [r.west, r.north - r.height * r.dy, r.west + r.width * r.dx, r.north], nx: r.width, ny: r.height, values };
}

export async function fetchSeaGrid(layer: string, bbox: Box, nx: number, ny: number, time: Date, fetchFn: typeof fetch = fetch): Promise<SeaGrid> {
  const res = await fetchFn(gridUrl(layer, bbox, nx, ny, time), { signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseGrid(await res.arrayBuffer());
}

export function pointUrl(layer: string, lat: number, lon: number, time: Date): string {
  const d = 0.001;
  return `${BASE}?service=WMS&version=1.3.0&request=GetFeatureInfo&layers=${layer}&query_layers=${layer}&crs=EPSG:4326&bbox=${(lat - d).toFixed(4)},${(lon - d).toFixed(4)},${(lat + d).toFixed(4)},${(lon + d).toFixed(4)}&width=3&height=3&i=1&j=1&info_format=application/json&time=${iso(time)}`;
}

/** One layer's value at a place and hour; not a number where there is no sea. */
export async function fetchSeaPoint(layer: string, lat: number, lon: number, time: Date, fetchFn: typeof fetch = fetch): Promise<number> {
  const res = await fetchFn(pointUrl(layer, lat, lon, time), { signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  let v: unknown = null;
  try { v = (JSON.parse(text) as { features?: { properties?: { value?: unknown } }[] }).features?.[0]?.properties?.value; } catch { /* GeoMet refuses with a page of XML */ }
  return typeof v === 'number' && v !== 0 && Math.abs(v) < 30 ? v : NaN;
}
