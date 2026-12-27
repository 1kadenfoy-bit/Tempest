// Adapter: level and flow at BC's river gauges, from the same service as
// gauges.ts, as they are taken. The whole province's last readings come in one
// request; one gauge's past days in another.
//
// Checked Dec 26, 2026: PROV_TERR_STATE_LOC=BC and two and a half hours give
// about 9,000 readings of 430 gauges; most send once an hour, some two hours
// late. Flow is worked out by the Survey from the level; lakes have none.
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
export const provinceUrl = (now: Date): string => query('PROV_TERR_STATE_LOC=BC', quarter(new Date(now.getTime() - 2.25 * 3_600_000)));
export const gaugeUrl = (id: string, since: Date): string => query(`STATION_NUMBER=${id}`, quarter(since));

async function read(url: string, fetchFn: typeof fetch): Promise<Map<string, FlowReading[]>> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseFlows(await res.json());
}
/** Every gauge in BC, the past two hours or so. */
export const fetchProvince = (now: Date, fetchFn: typeof fetch = fetch) => read(provinceUrl(now), fetchFn);
/** One gauge's readings since a time. */
export const fetchGauge = async (id: string, since: Date, fetchFn: typeof fetch = fetch): Promise<FlowReading[]> => (await read(gaugeUrl(id, since), fetchFn)).get(id) ?? [];
