// The waves from Open-Meteo's map files: Météo-France's global wave model
// (Copernicus Marine), 8 km, every 3 hours to 10 days. One file holds the
// whole sea and its parts for one hour, so a place's days come quickly.
//
// Checked Dec 26, 2026 at eight places round the world, against ECCC's RDWPS
// and ECMWF's WAM in the same map files:
// - The directions in these files are where the waves go, not where they come
//   from (WAM's file keeps the usual way round). Turned here.
// - The periods are mean periods. The peak period the other sources give was
//   1.15 to 1.25 times longer at seven of the eight (1.4 in a mixed sea off
//   Maine), so they are multiplied by 1.2 to read alike.
// - Lakes and the inner inlets are not a number.
import type { GridRequest } from '../../core/geo/grid-request';
import { WORLD } from '../../core/sources/area';
import type { WaveGrid } from '../../core/waves/field';
import { seaOf, type SeaHour } from '../../core/waves/sea';
import { coveringRanges } from '../../render/openmeteo-starter';
import { cellCentres, readBoxFast, readPointFast } from '../../render/openmeteo-starter/om-reader';
import { regridAsync } from '../../render/openmeteo-starter/regrid';
import { fetchRunMetadata, source as mapSource, stepFileUrl, type RunMetadata } from './run-metadata';

export const WAVE_MAP_MODEL = 'meteofrance_wave';
/** Peak period over mean period. */
const PEAK = 1.2;
const RAD = Math.PI / 180;

export const source = {
  id: 'openmeteo-maps-waves',
  name: 'Wave forecast (Météo-France via Open-Meteo)',
  short: 'MFWAM',
  label: 'Météo-France MFWAM via Open-Meteo',
  provides: 'The waves of every ocean, 10 days ahead',
  licence: `Copernicus Marine Service licence, free with attribution; Open-Meteo’s files ${mapSource.licence}`,
  attribution: 'Generated using E.U. Copernicus Marine Service Information (Météo-France MFWAM), through Open-Meteo.com (CC BY 4.0)',
  link: 'https://open-meteo.com/en/docs/marine-weather-api',
  kind: 'wave-model',
  variables: ['wave height', 'wave period', 'wave direction', 'swell', 'wind waves'],
  area: WORLD,
  time: { kind: 'forecast', reachHours: 240, stepMinutes: 180, perDay: 2 },
  gridKm: 8,
  offline: false,
} as const;

export const fetchWaveFiles = (fetchFn: typeof fetch = fetch): Promise<RunMetadata> => fetchRunMetadata(WAVE_MAP_MODEL, fetchFn);

/** The waves over a box at one of the run's hours: all of them, or the swell alone. */
export async function fetchWaveField(run: RunMetadata, time: Date, part: 'all' | 'swell', req: Pick<GridRequest, 'bbox' | 'nx' | 'ny'>): Promise<WaveGrid> {
  const [vh, vt, vd, v2] = part === 'all' ? ['wave_height', 'wave_period', 'wave_direction'] : ['swell_wave_height', 'swell_wave_period', 'swell_wave_direction', 'secondary_swell_wave_height'];
  const box = await readBoxFast(run.model, stepFileUrl(run.model, run.referenceTime, time), [vh!, vt!, vd!, ...(v2 ? [v2] : [])], coveringRanges(run.model, req.bbox));
  const h = box.values[vh!]!, d = box.values[vd!]!, second = v2 ? box.values[v2] : undefined;
  const values = {
    h: second ? h.map((x, i) => Math.hypot(x, Number.isFinite(second[i]!) ? second[i]! : 0)) : h,
    t: box.values[vt!]!.map((x) => x * PEAK), e: d.map((x) => Math.sin(x * RAD)), n: d.map((x) => Math.cos(x * RAD)),
  };
  const out = await regridAsync({ ...box, values }, Object.keys(values), req.bbox, req.nx, req.ny, false, NaN, true);
  return { bbox: req.bbox, nx: req.nx, ny: req.ny, h: out.h!, t: out.t!, e: out.e!, n: out.n! };
}

const PARTS = ['wave_height', 'wave_period', 'wave_direction', 'swell_wave_height', 'swell_wave_period', 'swell_wave_direction', 'secondary_swell_wave_height', 'secondary_swell_wave_period', 'secondary_swell_wave_direction', 'wind_wave_height', 'wind_wave_period', 'wind_wave_direction'];

/** The model's own water nearest to a place, and how far it is (km); null when there is none within `most` km. */
export async function nearestWaves(run: RunMetadata, time: Date, lat: number, lon: number, most: number): Promise<{ lat: number; lon: number; km: number } | null> {
  const s = most / 111.2, w = s / Math.max(0.1, Math.cos(lat * RAD)), ranges = coveringRanges(run.model, [lon - w, lat - s, lon + w, lat + s]);
  const box = await readBoxFast(run.model, stepFileUrl(run.model, run.referenceTime, time), ['wave_height'], ranges);
  let best: { lat: number; lon: number; km: number } | null = null;
  cellCentres(run.model, ranges).forEach((c, i) => {
    if (!Number.isFinite(box.values.wave_height![i]!)) return;
    const km = Math.hypot(c.lat - lat, (((c.lon - lon + 540) % 360) - 180) * Math.cos(lat * RAD)) * 111.2;
    if (km <= most && km < (best?.km ?? Infinity)) best = { ...c, km };
  });
  return best;
}

/** The sea at a place at some of the run's hours. */
export async function fetchWavePoint(run: RunMetadata, times: readonly Date[], lat: number, lon: number): Promise<SeaHour[]> {
  const got = await readPointFast(run.model, times.map((t) => stepFileUrl(run.model, run.referenceTime, t)), PARTS, lat, lon);
  return times.flatMap((time, i) => {
    const part = (name: string) => ({ h: got[`${name}_height`]![i]!, t: got[`${name}_period`]![i]! * PEAK, from: got[`${name}_direction`]![i]! + 180 });
    const sea = seaOf({ ...part('wave'), swell: part('swell_wave'), second: part('secondary_swell_wave'), wind: part('wind_wave') });
    return sea ? [{ ...sea, time: time.getTime() }] : [];
  });
}
