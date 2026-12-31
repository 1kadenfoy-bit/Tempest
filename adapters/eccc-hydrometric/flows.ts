// Adapter: level and flow at Canada's river gauges, from the same service as
// gauges.ts, as they are taken. A whole province's last readings come in one
// request; one gauge's past days in another.
//
// Checked Dec 26, 2026: PROV_TERR_STATE_LOC=BC and two and a half hours give
// about 9,000 readings of 430 gauges; most send once an hour, some two hours
// late. Dec 31, 2026: Ontario, the largest, gives 9,400 for the same time, close
// to the 10,000 an answer holds, so it is asked for a little less. Flow is worked out by the Survey from the level; lakes have none.
import { arr, obj } from '../read-json';
import { source } from './gauges';

export interface FlowReading { t: number; level: number | null; flow: number | null }

const number = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseFlows(json: unknown): Map<string, FlowReading[]> {
  if (!Array.isArray(obj(json).features)) throw new Error('unexpected river gauge answer');
  const out = new Map<string, FlowReading[]>();
  for (const f of arr(obj(json).features)) {
    const p = obj(obj(f).properties), t = Date.parse(String(p.DATETIME)), id = String(p.STATION_NUMBER), level = number(p.LEVEL), flow = number(p.DISCHARGE);
    if (!Number.isFinite(t) || (level === null && flow === null)) continue;
    const list = out.get(id) ?? [];
    list.push({ t, level, flow: flow !== null && flow >= 0 ? flow : null });
    out.set(id, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.t - b.t);
  return out;
}

const query = (what: string, from: Date): string => `${source.baseUrl}?f=json&${what}&datetime=${from.toISOString().slice(0, 16)}:00Z/..&limit=10000&properties=STATION_NUMBER,DATETIME,LEVEL,DISCHARGE&skipGeometry=true`;
/** Whole quarter hours, so the same request within one is the same address. */
const quarter = (t: Date) => new Date(Math.floor(t.getTime() / 900_000) * 900_000);
/** How far back a province's readings are asked for (hours). */
const BACK = 2.25, BACK_MANY: Record<string, number> = { ON: 1.75 };
export const provinceUrl = (prov: string, now: Date): string => query(`PROV_TERR_STATE_LOC=${prov}`, quarter(new Date(now.getTime() - (BACK_MANY[prov] ?? BACK) * 3_600_000)));
export const gaugeUrl = (id: string, since: Date): string => query(`STATION_NUMBER=${id}`, quarter(since));

async function read(url: string, fetchFn: typeof fetch): Promise<Map<string, FlowReading[]>> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseFlows(await res.json());
}
/** Every gauge in a province or territory (its two letters), the past two hours or so. */
export const fetchProvince = (prov: string, now: Date, fetchFn: typeof fetch = fetch) => read(provinceUrl(prov, now), fetchFn);
/** One gauge's readings since a time. */
export const fetchGauge = async (id: string, since: Date, fetchFn: typeof fetch = fetch): Promise<FlowReading[]> => (await read(gaugeUrl(id, since), fetchFn)).get(id) ?? [];
