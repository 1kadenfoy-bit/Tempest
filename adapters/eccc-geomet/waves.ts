// Adapter: ECCC's wave forecasts through GeoMet: the regional ones (RDWPS,
// 2.5 km, the coasts of BC and the Atlantic and the Great Lakes, 2 days) and
// the global one (GDWPS, 25 km, 10 days).
//
// Checked Dec 26, 2026 from the build machine:
// - RDWPS_2.5km_SignificantWaveHeight, _PeakWavePeriod, _PeakWaveDir and the
//   swells' and the wind waves' own: hourly to 48 h, four runs a day. The
//   files on ECCC's data server name them otherwise (HTSGW and so on).
// - GDWPS_25km_HTSGW_PT3H, _PWPER_PT3H, _PWAVEDIR_PT3H and so on: every 3 h
//   to 240 h, two runs a day.
// - Metres, seconds between crests at the peak, degrees the waves come from.
//   Exactly 0 where there is no sea. One layer and one hour a request.
// - Against 13 buoys, Nov 28 to Dec 26, 24 to 45 h ahead: RDWPS typically 9 to
//   17% off on the open coast, 15 cm in the Strait of Georgia.
// Online only: GeoMet asks not to be bulk-copied.
import { WORLD, type Area } from '../../core/sources/area';
import type { WaveGrid } from '../../core/waves/field';
import { fetchSeaRun, gridUrl, pointUrl, type SeaRun } from './sea';
import { readGeoTiff } from './geotiff';

const box = (w: number, s: number, e: number, n: number): [number, number][] => [[w, s], [e, s], [e, n], [w, n], [w, s]];
/** The coasts RDWPS holds, as boxes: west, south, east, north. */
export const COASTS: readonly (readonly [number, number, number, number])[] = [[-150, 47, -116, 61], [-93, 41, -75, 49.5], [-75, 41, -45, 60]];
const COASTAL: Area = { name: 'Canada’s coasts and the Great Lakes', rings: COASTS.map((b) => box(...b)) };
const COMMON = { baseUrl: 'https://geo.weather.gc.ca/geomet', licence: 'Open Government Licence – Canada', offline: false, kind: 'wave-model', variables: ['wave height', 'wave period', 'wave direction', 'swell', 'wind waves'] } as const;

export const coastalSource = {
  ...COMMON,
  id: 'eccc-rdwps',
  name: 'ECCC coastal wave forecast (RDWPS)',
  provides: 'The waves off Canada’s coasts and on the Great Lakes, 2 days ahead',
  attribution: 'Contains information from Environment and Climate Change Canada (Regional Deterministic Wave Prediction System)',
  link: 'https://eccc-msc.github.io/open-data/msc-data/nwp_rdwps/readme_rdwps_en/',
  area: COASTAL,
  time: { kind: 'forecast', reachHours: 48, stepMinutes: 60, perDay: 4 },
  gridKm: 2.5,
} as const;

export const globalSource = {
  ...COMMON,
  id: 'eccc-gdwps',
  name: 'ECCC global wave forecast (GDWPS)',
  provides: 'The waves of every ocean, for the map zoomed out',
  attribution: 'Contains information from Environment and Climate Change Canada (Global Deterministic Wave Prediction System)',
  link: 'https://eccc-msc.github.io/open-data/msc-data/nwp_gdwps/readme_gdwps_en/',
  area: WORLD,
  time: { kind: 'forecast', reachHours: 240, stepMinutes: 180, perDay: 2 },
  gridKm: 25,
} as const;

export type WaveModel = 'coastal' | 'global';
interface Names { h: string; t: string; from: string }
interface ModelNames { all: Names; swell: Names; second: Names; wind: Names }
const R = 'RDWPS_2.5km_', g = (x: string) => `GDWPS_25km_${x}_PT3H`;
export const LAYERS: Record<WaveModel, ModelNames> = {
  coastal: {
    all: { h: `${R}SignificantWaveHeight`, t: `${R}PeakWavePeriod`, from: `${R}PeakWaveDir` },
    swell: { h: `${R}FirstSwellSignificantWaveHeight`, t: `${R}FirstSwellPeakWavePeriod`, from: `${R}FirstSwellMeanWaveDir` },
    second: { h: `${R}SecondSwellSignificantWaveHeight`, t: `${R}SecondSwellPeakWavePeriod`, from: `${R}SecondSwellMeanWaveDir` },
    wind: { h: `${R}WindWavesSignificantHeight`, t: `${R}WindWavesPeakPeriod`, from: `${R}WindWavesDir` },
  },
  global: {
    all: { h: g('HTSGW'), t: g('PWPER'), from: g('PWAVEDIR') },
    swell: { h: g('SWHFSWEL'), t: g('PWPFSWEL'), from: g('MWDFSWEL') },
    second: { h: g('SWHSSWEL'), t: g('PWPSSWEL'), from: g('MWDSSWEL') },
    wind: { h: g('WVHGT'), t: g('PPERWW'), from: g('WVDIR') },
  },
};

const TIMEOUT = 20_000, RAD = Math.PI / 180;
export const fetchWaveRun = (model: WaveModel, fetchFn: typeof fetch = fetch): Promise<SeaRun> => fetchSeaRun(LAYERS[model].all.h, fetchFn);

async function band(layer: string, bbox: WaveGrid['bbox'], nx: number, ny: number, time: Date, fetchFn: typeof fetch) {
  const res = await fetchFn(gridUrl(layer, bbox, nx, ny, time), { signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const r = readGeoTiff(await res.arrayBuffer()), values = new Float32Array(r.width * r.height);
  for (let j = 0; j < r.height; j++) for (let i = 0; i < r.width; i++) values[j * r.width + i] = r.data[(r.height - 1 - j) * r.width + i]!;
  return { bbox: [r.west, r.north - r.height * r.dy, r.west + r.width * r.dx, r.north] as const, nx: r.width, ny: r.height, values };
}

/** The waves over a box at one hour: all of them, or the swell alone (the first swell's period and way, the height of both). */
export async function fetchWaveGrid(model: WaveModel, part: 'all' | 'swell', bbox: WaveGrid['bbox'], nx: number, ny: number, time: Date, fetchFn: typeof fetch = fetch): Promise<WaveGrid> {
  const names = LAYERS[model][part], asked = [names.h, names.t, names.from, ...(part === 'swell' ? [LAYERS[model].second.h, LAYERS[model].all.h] : [])];
  const [h, t, from, second, all] = await Promise.all(asked.map((l) => band(l, bbox, nx, ny, time, fetchFn)));
  const size = h!.values.length, out: WaveGrid = { bbox: h!.bbox, nx: h!.nx, ny: h!.ny, h: new Float32Array(size), t: new Float32Array(size), e: new Float32Array(size), n: new Float32Array(size) };
  for (let k = 0; k < size; k++) {
    const a = h!.values[k]!, b = second?.values[k] ?? 0, sea = all ? all.values[k]! : a;
    if (!(sea > 0) || sea > 40) { out.h[k] = out.t[k] = out.e[k] = out.n[k] = NaN; continue; }
    const way = (from!.values[k]! + 180) * RAD;
    out.h[k] = Math.hypot(a, b); out.t[k] = t!.values[k]!; out.e[k] = Math.sin(way); out.n[k] = Math.cos(way);
  }
  return out;
}

/** One layer's number at a place and hour; not a number where there is none. */
export async function fetchWaveNumber(layer: string, lat: number, lon: number, time: Date, fetchFn: typeof fetch = fetch): Promise<number> {
  const res = await fetchFn(pointUrl(layer, lat, lon, time), { signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  let v: unknown = null;
  try { v = (JSON.parse(text) as { features?: { properties?: { value?: unknown } }[] }).features?.[0]?.properties?.value; } catch { /* GeoMet refuses with a page of XML */ }
  return typeof v === 'number' && v > 0 && v < 1000 ? v : NaN;
}
export type { SeaRun } from './sea';
