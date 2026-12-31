// Adapter: level and flow at the United States' river gauges, from the US
// Geological Survey's Water Data for the Nation. One gauge at a time is asked
// for here, its past days and its past year; the readings of a whole state come
// from the station helper's copy (tools/rivers/relay-us.mjs), as BC's do.
//
// Checked Dec 31, 2026: open to web pages, no key. Most gauges read every 15
// minutes and send once an hour. Values come as text, in feet and cubic feet a
// second; levels stand on the gauge's own zero.
import type { DailyFlow } from '../../core/rivers/gauges';
import { US } from '../../core/sources/areas';
import type { FlowReading } from '../eccc-hydrometric/flows';
import { arr, obj } from '../read-json';

export const source = {
  id: 'usgs-river-gauges',
  name: 'River gauges (US Geological Survey)',
  provides: 'Level and flow at US river gauges, their record since 2014 and the past year, on the Rivers layer',
  baseUrl: 'https://api.waterdata.usgs.gov/ogcapi/v0/collections',
  licence: 'Public domain (US Government)',
  attribution: 'River gauges: US Geological Survey, Water Data for the Nation',
  link: 'https://waterdata.usgs.gov/',
  kind: 'river-gauges',
  variables: ['river level', 'river flow'],
  area: US,
  time: { kind: 'observed', stepMinutes: 15 },
  gridKm: null,
  offline: false,
  terms: 'Live readings are provisional and may be changed.',
} as const;

const DAY = 86_400_000, FOOT = 0.3048, CUBIC_FOOT = FOOT ** 3;
const number = (v: unknown): number => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN);
function features(json: unknown): Record<string, unknown>[] {
  if (!Array.isArray(obj(json).features)) throw new Error('unexpected river gauge answer');
  return arr(obj(json).features).map((f) => obj(obj(f).properties));
}

export function parseReadings(json: unknown): FlowReading[] {
  const at = new Map<number, FlowReading>();
  for (const p of features(json)) {
    const t = Date.parse(String(p.time)), v = number(p.value);
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    const r = at.get(t) ?? { t, level: null, flow: null };
    // Where tides push a river back its flow is below zero: the app has no word for that.
    if (p.parameter_code === '00065') r.level = v * FOOT; else if (p.parameter_code === '00060' && v >= 0) r.flow = v * CUBIC_FOOT;
    if (r.level !== null || r.flow !== null) at.set(t, r);
  }
  return [...at.values()].sort((a, b) => a.t - b.t);
}
export function parseDays(json: unknown): DailyFlow {
  const days = new Map<number, number>();
  for (const p of features(json)) { const day = Date.parse(`${String(p.time).slice(0, 10)}T00:00Z`) / DAY, v = number(p.value); if (Number.isInteger(day) && v >= 0) days.set(day, v * CUBIC_FOOT); }
  if (!days.size) throw new Error('no daily flows');
  const from = Math.min(...days.keys());
  return { from, flow: Array.from({ length: Math.max(...days.keys()) - from + 1 }, (_, i) => days.get(from + i) ?? null) };
}

async function read(what: string, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(`${source.baseUrl}/${what}&limit=10000&skipGeometry=true`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
/** Whole quarter hours, so the same request within one is the same address. */
const quarter = (t: Date) => new Date(Math.floor(t.getTime() / 900_000) * 900_000).toISOString().replace('.000', '');
/** One gauge's readings since a time. */
export const fetchUsGauge = async (id: string, since: Date, fetchFn: typeof fetch = fetch): Promise<FlowReading[]> =>
  parseReadings(await read(`continuous/items?f=json&monitoring_location_id=USGS-${id}&parameter_code=00060,00065&time=${quarter(since)}/..&properties=time,parameter_code,value`, fetchFn));
/** One gauge's daily flow over the past year. */
export const fetchUsYear = async (id: string, now: Date, fetchFn: typeof fetch = fetch): Promise<DailyFlow> =>
  parseDays(await read(`daily/items?f=json&monitoring_location_id=USGS-${id}&parameter_code=00060&statistic_id=00003&time=${new Date(now.getTime() - 366 * DAY).toISOString().slice(0, 10)}/..&properties=time,value`, fetchFn));
