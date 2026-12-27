// The rain, snow and melt over the land that drains to a river gauge, from
// Open-Meteo's point service: a few places stand for that land, each with its
// share. The service sets the temperature to each place's own height.
//
// Checked Dec 26, 2026: gem_seamless (ECCC's HRDPS, then RDPS, then GDPS) gives
// precipitation, snowfall, temperature and snow depth, three days back and ten
// ahead, for five places in one request (counted as five calls or so).
import { source } from './point-series';

/** Millimetres a day that melt for each degree over 0 °C: a usual middle value for snow in the mountains (3 to 4 in the open). */
export const MELT_PER_DEGREE = 3.5;
/** Water in a metre of old snow (mm). */
const WATER_IN_SNOW = 300;
/** Open-Meteo's snowfall is 7 cm for 10 mm of water. */
const WATER_PER_CM = 10 / 7;

export interface BasinWater { from: number; rain: number[]; melt: number[]; snow: number[] }
interface Place { hourly?: { time: number[]; precipitation: (number | null)[]; snowfall: (number | null)[]; temperature_2m: (number | null)[]; snow_depth: (number | null)[] } }

export function basinUrl(points: readonly (readonly number[])[]): string {
  const list = (k: number) => points.map((p) => p[k]).join(',');
  return `${source.baseUrl}/v1/forecast?latitude=${list(0)}&longitude=${list(1)}&hourly=precipitation,snowfall,temperature_2m,snow_depth&models=gem_seamless&past_days=3&forecast_days=10&timeformat=unixtime&timezone=UTC`;
}

export function parseBasin(json: unknown, points: readonly (readonly number[])[]): BasinWater {
  const places = (Array.isArray(json) ? json : [json]) as Place[], first = places[0]?.hourly;
  if (!first || places.length !== points.length || places.some((p) => !p.hourly)) throw new Error('unexpected answer for the basin');
  // Only the hours every place has.
  const n = Math.min(...places.map((p) => { const k = p.hourly!.precipitation.findIndex((v) => v === null); return k < 0 ? p.hourly!.time.length : k; }));
  const out: BasinWater = { from: first.time[0]! / 3600, rain: new Array<number>(n).fill(0), melt: new Array<number>(n).fill(0), snow: new Array<number>(n).fill(0) };
  const whole = points.reduce((s, p) => s + p[2]!, 0);
  places.forEach((p, k) => {
    const h = p.hourly!, share = points[k]![2]! / whole;
    for (let i = 0; i < n; i++) {
      const water = h.precipitation[i]!, snow = Math.min(water, (h.snowfall[i] ?? 0) * WATER_PER_CM), t = h.temperature_2m[i] ?? 0;
      out.snow[i]! += share * snow;
      out.rain[i]! += share * (water - snow);
      out.melt[i]! += share * Math.min((h.snow_depth[i] ?? 0) * WATER_IN_SNOW, (Math.max(0, t) * MELT_PER_DEGREE) / 24);
    }
  });
  return out;
}

export async function fetchBasin(points: readonly (readonly number[])[], fetchFn: typeof fetch = fetch): Promise<BasinWater> {
  const res = await fetchFn(basinUrl(points), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseBasin(await res.json(), points);
}
