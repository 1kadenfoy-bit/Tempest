// Adapter: the US Air Quality Index (AQI) by reporting area, measured and
// forecast, from AirNow (the US EPA with state, tribal and local agencies).
// Safety information: shown exactly as issued, in the AQI's own numbers and
// words, never turned into Canada's AQHI.
//
// Checked Dec 30, 2026:
// - AirNow's reportingarea.dat (open, CORS *, a new one about twice an hour)
//   is 1.7 MB, so the station helper cuts it to about 100 kB
//   (tools/air/relay.mjs, station-data/aqi/us.json).
// - For each area: the hour's AQI, category and main pollutant, and a
//   forecast by the day, some with a category only.
// - AirNow's map service on ArcGIS (services.arcgis.com) was a day old: not used.
// - AirNow calls its data preliminary, and asks to be named with the agencies.
import { kmBetween } from '../../core/air/fires';
import type { AqiNear } from '../../core/air/state';
import { US } from '../../core/sources/areas';
import { BASE } from '../station-relay/relay';
import { arr, obj, str } from '../read-json';

export const source = {
  id: 'airnow-aqi',
  name: 'US Air Quality Index (AirNow)',
  provides: 'Measured and forecast AQI for the reporting area nearest the pin in the US, as issued',
  baseUrl: `${BASE}/aqi/us.json`,
  licence: 'US government work; AirNow asks to be credited with the agencies that measure',
  attribution: 'Air quality data from AirNow (US Environmental Protection Agency with state, tribal and local agencies). Preliminary',
  link: 'https://www.airnow.gov',
  kind: 'air-index',
  variables: ['AQI'],
  area: US,
  time: { kind: 'issued', stepMinutes: 60 },
  gridKm: null,
  offline: false,
} as const;

/** Areas whose middle is farther than this from the pin are not named as its AQI. */
export const MAX_KM = 100;

const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The reporting area nearest a place, or null where none is near. Throws on a file of another shape. */
export function nearestArea(json: unknown, lat: number, lon: number): AqiNear | null {
  const list = obj(json).areas;
  if (!Array.isArray(list)) throw new Error('unexpected AQI file');
  let best: { km: number; a: Record<string, unknown> } | null = null;
  for (const x of list) {
    const a = obj(x), y = number(a.lat), z = number(a.lon);
    if (y === null || z === null) continue;
    const km = kmBetween({ lat, lon }, { lat: y, lon: z });
    if (km <= MAX_KM && (!best || km < best.km)) best = { km, a };
  }
  if (!best) return null;
  const { a, km } = best, now = arr(a.now), time = number(now[0]), value = number(now[1]);
  return {
    area: [str(a.name), str(a.state)].filter(Boolean).join(', '), agency: str(a.agency), km, zoneHours: number(a.zone) ?? 0,
    observed: time !== null && value !== null ? { time: new Date(time), value, category: str(now[2]), pollutant: str(now[3]) } : null,
    days: arr(a.days).map(arr).map((d) => ({ day: str(d[0]), value: number(d[1]), category: str(d[2]), pollutant: str(d[3]), actionDay: d[4] === true })).filter((d) => d.day && d.category),
  };
}
