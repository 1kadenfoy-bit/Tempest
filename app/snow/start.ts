// How deep the snow lies now, over a stretch of country: the Snow layer's
// starting point. In Canada ECCC's analysis (adapters/eccc-geomet/caldas.ts),
// in the US the National Weather Service's (adapters/nohrsc-snow/snow.ts),
// elsewhere the forecast's own depth, each with the ground's average height
// per square and the snow stations around (core/snow/ground-depth.ts).
import * as caldas from '../../adapters/eccc-geomet/caldas';
import type { SnowAnalysis } from '../../adapters/eccc-geomet/caldas';
import * as snodas from '../../adapters/nohrsc-snow/snow';
import { touches } from '../../core/sources/area';
import { depthField, STATION_KM, type DepthField, type SnowStation } from '../../core/snow/ground-depth';
import type { GridRequest } from '../../core/geo/grid-request';
import { elevationMosaic } from '../map/elevation';
import { stationRows } from '../map/snow-stations';
import { UNSURE_SNOW } from '../../adapters/station-relay/relay';
import { heightsOn, snowDepths } from '../weather/snow-depth';

export interface SnowStart { field: DepthField; at: Date; source: string; bbox: Box }
type Box = readonly [number, number, number, number];

/** Squares about 2.5 km a side in southern Canada, the analysis's own. */
const CELL_LAT = 0.0225, CELL_LON = 0.036, CELL_KM = 2.5;
/** Terrain for the squares' average height: about 400 m a pixel. */
const GROUND_ZOOM = 7;
/** Boxes start and end on these lines (degrees), and reach this much further than asked, for the change with height. */
const LINES = 0.5, BEYOND = 0.2;
/** The analysis's hour is asked for again after this: a new one comes every 3 hours. */
const TIME_MS = 30 * 60_000;
/** A station's reading counts when it is this near the start's hour. */
const NEAR_MS = 6 * 3_600_000;
const KEPT = 6;

let hour: { asked: number; time: Promise<Date> } | null = null;
function analysisTime(): Promise<Date> {
  if (!hour || Date.now() - hour.asked > TIME_MS) {
    hour = { asked: Date.now(), time: caldas.fetchTime() };
    hour.time.catch(() => { hour = null; });
  }
  return hour.time;
}

let usHour: { asked: number; index: ReturnType<typeof snodas.fetchIndex> } | null = null;
function usIndex(): ReturnType<typeof snodas.fetchIndex> {
  if (!usHour || Date.now() - usHour.asked > TIME_MS) {
    usHour = { asked: Date.now(), index: snodas.fetchIndex() };
    usHour.index.catch(() => { usHour = null; });
  }
  return usHour.index;
}

/** The analyses that reach a box, the one of its middle's own country first. */
function analysesOf(bbox: Box, nx: number, ny: number): { source: string; read(): Promise<SnowAnalysis> }[] {
  const canada = { source: 'ECCC’s analysis', read: async () => caldas.fetchSnow(bbox, nx, ny, await analysisTime()) };
  const us = { source: 'the US analysis (SNODAS)', read: async () => snodas.fetchSnow(bbox, nx, ny, await usIndex()) };
  const own = snodas.isUs((bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2);
  return [...(own ? [us] : []), ...(touches(caldas.source.area, [...bbox]) ? [canada] : [])];
}

async function stationsAt(bbox: Box, at: Date): Promise<SnowStation[]> {
  const more = STATION_KM / 111, wide = more / Math.cos((((bbox[1] + bbox[3]) / 2) * Math.PI) / 180);
  const rows = await stationRows([bbox[0] - wide, bbox[1] - more, bbox[2] + wide, bbox[3] + more]);
  return rows.flatMap(({ station: s, observations }) => {
    if (s.elevation === null || UNSURE_SNOW.test(s.id)) return [];
    const cm = observations.filter((o) => o.snowDepth !== null && o.snowDepth >= 0 && Math.abs(o.time.getTime() - at.getTime()) <= NEAR_MS).map((o) => o.snowDepth!).sort((a, b) => a - b);
    return cm.length ? [{ lat: s.lat, lon: s.lon, elevation: s.elevation, cm: cm[Math.floor(cm.length / 2)]! }] : [];
  });
}

async function read(bbox: Box): Promise<SnowStart> {
  const nx = Math.round((bbox[2] - bbox[0]) / CELL_LON), ny = Math.round((bbox[3] - bbox[1]) / CELL_LAT);
  const ground = elevationMosaic([...bbox], GROUND_ZOOM);
  let got: { bbox: Box; nx: number; ny: number; depths: Float32Array; at: Date; source: string } | null = null;
  for (const analysis of analysesOf(bbox, nx, ny)) {
    try {
      const a = await analysis.read();
      if (a.depths.filter(Number.isFinite).length > a.depths.length / 2) { got = { ...a, at: a.time, source: analysis.source }; break; }
    } catch (err) { console.warn(`no snow on the ground from ${analysis.source}`, err); }
  }
  const req: GridRequest = { bbox: [...bbox], nx, ny, key: `snow-start|${bbox.join(',')}`, shift: 0, spacing: CELL_LAT };
  if (!got) {
    const own = await snowDepths(new Date(), req);
    if (own) got = { bbox, nx, ny, depths: own.depths, at: own.at, source: `${own.model}’s own depth` };
  }
  if (!got) throw new Error('no source gave the snow on the ground');
  const heights = heightsOn(await ground, { ...req, bbox: [...got.bbox], nx: got.nx, ny: got.ny }, CELL_KM);
  const stations = await stationsAt(bbox, got.at).catch(() => []);
  return { field: depthField({ bbox: got.bbox, nx: got.nx, ny: got.ny, depths: got.depths, heights }, stations), at: got.at, source: got.source, bbox };
}

const kept = new Map<string, { asked: number; start: Promise<SnowStart> }>();

/** The snow lying over a box now. Boxes asked for lately are kept; one already held that covers it is used. */
export function snowStart(box: Box): Promise<SnowStart> {
  const now = Date.now();
  const w = Math.floor((box[0] - BEYOND) / LINES) * LINES, s = Math.floor((box[1] - BEYOND) / LINES) * LINES;
  const e = Math.ceil((box[2] + BEYOND) / LINES) * LINES, n = Math.ceil((box[3] + BEYOND) / LINES) * LINES;
  const key = [w, s, e, n].join(',');
  let had = kept.get(key);
  if (had && now - had.asked > TIME_MS) { kept.delete(key); had = undefined; }
  if (!had) {
    had = { asked: now, start: read([w, s, e, n]) };
    kept.set(key, had);
    had.start.catch(() => kept.delete(key));
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  }
  return had.start;
}
