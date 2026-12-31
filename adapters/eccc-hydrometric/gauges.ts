// Adapter: the Water Survey of Canada's river gauges, read as they are taken,
// from ECCC's open data service.
//
// Checked Dec 26, 2026: collection hydrometric-realtime, a reading every 5
// minutes, 30 days kept, CORS *; ten days of one gauge is about 27 kB sent.
// Levels are metres on the gauge's own zero. Provisional: not yet checked by
// the Survey.
import { CANADA } from '../../core/sources/areas';

export const source = {
  id: 'eccc-hydrometric',
  name: 'River gauges (Water Survey of Canada)',
  provides: 'The level and flow of Canada’s rivers on the Rivers layer, and the Fraser’s and Pitt River’s levels on the Tides layer',
  baseUrl: 'https://api.weather.gc.ca/collections/hydrometric-realtime/items',
  licence: 'Open Government Licence – Canada',
  attribution: 'Contains information from Environment and Climate Change Canada (Water Survey of Canada), provisional readings',
  link: 'https://wateroffice.ec.gc.ca/',
  kind: 'river-gauges',
  variables: ['river level', 'river flow'],
  area: CANADA,
  time: { kind: 'observed', pastHours: 720, stepMinutes: 5 },
  gridKm: null,
  offline: false,
} as const;

export interface Reading { t: number; v: number }

/** Levels don't move this much (m) between two readings: a lone jump is a fault. */
const JUMP = 0.5;

export function parseReadings(json: unknown): Reading[] {
  const list = (json as { features?: { properties?: { DATETIME?: unknown; LEVEL?: unknown } }[] } | null)?.features;
  if (!Array.isArray(list)) throw new Error('unexpected river gauge answer');
  const all = list.flatMap((f): Reading[] => {
    const v = f.properties?.LEVEL, t = Date.parse(String(f.properties?.DATETIME));
    return typeof v === 'number' && Number.isFinite(v) && Number.isFinite(t) ? [{ t, v }] : [];
  }).sort((a, b) => a.t - b.t);
  return all.filter((r, k) => {
    const a = all[k - 1], b = all[k + 1];
    return !a || !b || Math.abs(r.v - a.v) < JUMP || Math.abs(r.v - b.v) < JUMP;
  });
}

export function gaugeUrl(id: string, since: Date): string {
  return `${source.baseUrl}?f=json&STATION_NUMBER=${id}&limit=10000&properties=DATETIME,LEVEL&skipGeometry=true&datetime=${since.toISOString().slice(0, 13)}:00:00Z/..`;
}

export async function fetchReadings(id: string, since: Date, fetchFn: typeof fetch = fetch): Promise<Reading[]> {
  const res = await fetchFn(gaugeUrl(id, since), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseReadings(await res.json());
}
