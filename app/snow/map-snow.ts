// The snow over the map, zoomed in: the squares' heights and slopes from the
// terrain, the snow lying there now (start.ts), and the weather at a few
// places around, sent to the worker that runs the hours (snow-worker.ts).
//
// The weather is asked of the forecast service in one request for the places
// not held yet, past two days included. Where it does not answer, the pin's
// own weather stands for a view around the pin.
import type { PointSeries, VariableName } from '../../core/vocabulary';
import { depthAt } from '../../core/snow/ground-depth';
import type { SnowMap, SnowMapJob } from '../../core/snow/map';
import type { Sunshine } from '../../core/snow/terms';
import type { GridRequest } from '../../core/geo/grid-request';
import { fetchApiSeries } from '../../adapters/openmeteo-api/point-series';
import { cachedFetch, MAP_MAX_WAIT } from '../data/api-cache';
import { failureReason } from '../data/kept-fetch';
import { elevationMosaic } from '../map/elevation';
import { heightsOn } from '../weather/snow-depth';
import { snowStart } from './start';
import type { SnowAnswer, SnowAsk } from './snow-worker';

type Box = readonly [number, number, number, number];

const H = 3_600_000;
/** Four levels give the column of air up to about 3,000 m; with the 2 m and 10 m values and sunshine, 24 numbers a place. */
const LEVELS = [1000, 925, 850, 700] as const;
const WIND_AT = [925, 850, 700] as const;
const NEEDS = [
  'precipitation', 'temperature_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_direction_10m', 'shortwave_radiation',
  ...LEVELS.flatMap((l) => [`temperature_${l}hPa`, `relative_humidity_${l}hPa`, `geopotential_height_${l}hPa`]),
  ...WIND_AT.flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`]),
] as VariableName[];
/** How far apart the places are (degrees of latitude; half as much again of longitude), by the box's height. */
const spacingFor = (tall: number) => (tall <= 0.5 ? 0.2 : tall <= 0.9 ? 0.3 : 0.5);
/** A square's side (degrees of latitude), by the box's height: up to about 150 rows. */
const CELLS = [0.002, 0.0025, 0.005, 0.01, 0.015, 0.02];
const MOST_ROWS = 150;
/** The pin's weather stands for a view whose middle is this near (degrees of latitude). */
const PIN_REACH = 0.7;
/** Places kept, a few views' worth. */
const KEPT = 80;
/** After the service said no, it is not asked again before this. */
const AGAIN_MS = 60_000;

/** Which weather: the service's name for the model (or its own blend of a maker's models), the run it is kept for, and the hours. */
export interface Weather { model: string; run: Date; from: Date; to: Date }

const places = new Map<string, PointSeries>();
let refused = 0;

async function weatherAt(w: Weather, spots: { lat: number; lon: number }[]): Promise<PointSeries[] | null> {
  const keyOf = (p: { lat: number; lon: number }) => `${w.model}|${w.run.toISOString()}|${w.from.toISOString()}|${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
  const missing = spots.filter((p) => !places.has(keyOf(p)));
  if (missing.length) {
    if (Date.now() < refused) return null;
    const times: Date[] = [];
    for (let t = w.from.getTime(); t <= w.to.getTime(); t += H) times.push(new Date(t));
    try {
      const got = await fetchApiSeries(w.model, w.run, NEEDS, missing, times, cachedFetch(w.run, MAP_MAX_WAIT), [w.from, w.to]);
      got.forEach((s, i) => places.set(keyOf(missing[i]!), s));
      while (places.size > Math.max(KEPT, spots.length)) places.delete(places.keys().next().value!);
    } catch (err) {
      refused = Date.now() + AGAIN_MS;
      console.warn('no weather around the map for the snow', failureReason(err));
      return null;
    }
  }
  return spots.map((p) => places.get(keyOf(p))!);
}

let worker: Worker | null = null;
let asked = 0;
const waiting = new Map<number, { done: (m: SnowMap) => void; failed: (e: Error) => void }>();
function run(job: SnowMapJob): Promise<SnowMap> {
  if (!worker) {
    worker = new Worker(new URL('./snow-worker.ts', import.meta.url), { type: 'module', name: 'snow' });
    worker.onmessage = (e: MessageEvent<SnowAnswer>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.map) w?.done(e.data.map); else w?.failed(new Error(e.data.error ?? 'no snow worked out'));
    };
  }
  const id = ++asked;
  return new Promise((done, failed) => { waiting.set(id, { done, failed }); worker!.postMessage({ id, job } satisfies SnowAsk); });
}

export interface MapSnow { map: SnowMap; /** Whether the weather is the pin's alone. */ pinOnly: boolean }

/** The snow over a box through the hours of the weather; null where there is no weather for it. */
export async function mapSnow(box: Box, zoom: number, weather: Weather | null, pin: { series: PointSeries; sky: Sunshine | undefined; ground: number } | null): Promise<MapSnow | null> {
  const tall = box[3] - box[1], lat = (box[1] + box[3]) / 2, lon = (box[0] + box[2]) / 2;
  const size = CELLS.find((c) => tall / c <= MOST_ROWS) ?? CELLS.at(-1)!, wide = size / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const nx = Math.max(2, Math.round((box[2] - box[0]) / wide)), ny = Math.max(2, Math.round(tall / size));
  const req: GridRequest = { bbox: [...box], nx, ny, key: '', shift: 0, spacing: size };
  const dLat = spacingFor(tall), dLon = dLat * 1.5;
  const axis = (a: number, b: number, d: number) => { const out: number[] = []; for (let k = Math.floor(a / d); k * d < b + d; k++) out.push(Number((k * d).toFixed(4))); return out; };
  const lats = axis(box[1], box[3], dLat), lons = axis(box[0], box[2], dLon);
  const spots = lats.flatMap((la) => lons.map((lo) => ({ lat: la, lon: lo })));
  const [mosaic, start, series] = await Promise.all([elevationMosaic([...box], zoom), snowStart(box), weather ? weatherAt(weather, spots) : null]);
  const nearPin = pin && Math.abs(pin.series.lat - lat) < PIN_REACH && Math.abs(pin.series.lon - lon) < PIN_REACH * 1.5 ? pin : null;
  if (!series && !nearPin) return null;

  const km = size * 111.32, count = nx * ny;
  const heights = heightsOn(mosaic, req, km), east = new Float32Array(count), north = new Float32Array(count), known = new Float32Array(count);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, w = Math.max(0, i - 1), e = Math.min(nx - 1, i + 1), s = Math.max(0, j - 1), n = Math.min(ny - 1, j + 1);
    east[k] = (heights[j * nx + e]! - heights[j * nx + w]!) / ((e - w) * km * 1000);
    north[k] = (heights[n * nx + i]! - heights[s * nx + i]!) / ((n - s) * km * 1000);
    // The sea and the shore at its height hold none.
    known[k] = heights[k]! > 0.5 ? depthAt(start.field, box[0] + ((i + 0.5) / nx) * (box[2] - box[0]), box[1] + ((j + 0.5) / ny) * (box[3] - box[1]), heights[k]!) ?? NaN : NaN;
  }
  // The model's own ground at each place: the terrain averaged around it, where the box reaches.
  const smooth = (la: number, lo: number) => {
    const i = Math.min(nx - 1, Math.max(0, Math.round(((lo - box[0]) / (box[2] - box[0])) * nx))), j = Math.min(ny - 1, Math.max(0, Math.round(((la - box[1]) / tall) * ny)));
    const r = Math.max(1, Math.round(5 / km));
    let sum = 0, n = 0;
    for (let y = Math.max(0, j - r); y <= Math.min(ny - 1, j + r); y++) for (let x = Math.max(0, i - r); x <= Math.min(nx - 1, i + r); x++) { sum += heights[y * nx + x]!; n++; }
    return n ? sum / n : 0;
  };
  const squares = { bbox: box, nx, ny, heights, east, north, known, at: start.at };
  const job: SnowMapJob = series
    ? { ...squares, lats, lons, series, sky: series.map((s) => ({ times: s.times, shortwave: s.values.shortwave_radiation ?? [] })), ground: spots.map((p) => smooth(p.lat, p.lon)) }
    : { ...squares, lats: [nearPin!.series.lat], lons: [nearPin!.series.lon], series: [nearPin!.series], sky: [nearPin!.sky], ground: [nearPin!.ground] };
  return { map: await run(job), pinOnly: !series };
}
