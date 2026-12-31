// Adapter: the US river forecast centres' precipitation estimates (NWS, "QPE"):
// what fell, from rain gauges, radar and satellites, checked by a forecaster,
// on a grid of about 4 km. The US's counterpart of ECCC's HRDPA.
//
// Checked Dec 31, 2026: NOAA's map service answers a point (identify, JSON)
// from any site. One question brings the total of the 24 hours that ended at
// 12 UTC, that of the 48 hours, the total since then, and each one's own end
// ("idp_issueddate", UTC). Inches; -10000 or "NoData" where there is none.
// The total since 12 UTC exists only where a centre works hour by hour (the
// East and the Plains, not the mountain West). Alaska has the daily totals;
// Hawaii has none. NOAA's radar-only totals (obs/mrms_qpe) come every hour
// everywhere, but a radar misses what falls behind a mountain, so they are not
// used.

import { US } from '../../core/sources/areas';

export const source = {
  id: 'nws-rfc-precip',
  name: 'US river forecast centers’ precipitation estimates',
  provides: 'Observed precipitation at the pin in the US, past two days',
  baseUrl: 'https://mapservices.weather.noaa.gov/raster/rest/services/obs/rfc_qpe/MapServer',
  licence: 'Public domain (US government work)',
  attribution: 'NOAA/National Weather Service, River Forecast Centers',
  link: 'https://mapservices.weather.noaa.gov/raster/rest/services/obs/rfc_qpe/MapServer',
  kind: 'observed-precipitation',
  variables: ['precipitation'],
  area: US,
  time: { kind: 'observed', pastHours: 48, stepMinutes: 1440, perDay: 1 },
  gridKm: 4,
  offline: false,
} as const;

const H = 3_600_000;
const MM_PER_INCH = 25.4;
/** The service's layers: each total's footprint (with its end) and its picture (with the value). */
const LAYERS = { since: [3, 4], day: [31, 32], twoDays: [35, 36] } as const;

export interface ObservedPeriod {
  end: Date;
  hours: number;
  mm: number;
  prelim: boolean;
}

export function identifyUrl(lat: number, lon: number): string {
  const d = 0.05;
  const params = new URLSearchParams({
    geometry: JSON.stringify({ x: lon, y: lat }), geometryType: 'esriGeometryPoint', sr: '4326',
    layers: `all:${Object.values(LAYERS).flat().join(',')}`, tolerance: '0',
    mapExtent: `${lon - d},${lat - d},${lon + d},${lat + d}`, imageDisplay: '400,400,96', returnGeometry: 'false', f: 'json',
  });
  return `${source.baseUrl}/identify?${params}`;
}

/** "12/30/2026 12:00:00 PM", in UTC, as a time; null when it is not one. */
export function parseServiceDate(s: unknown): Date | null {
  const m = typeof s === 'string' ? /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d\d):(\d\d) ([AP])M$/.exec(s) : null;
  if (!m) return null;
  const t = Date.UTC(+m[3]!, +m[1]! - 1, +m[2]!, (+m[4]! % 12) + (m[7] === 'P' ? 12 : 0), +m[5]!, +m[6]!);
  return Number.isFinite(t) ? new Date(t) : null;
}

interface Total { mm: number; end: Date }

function total(results: { layerId?: unknown; attributes?: Record<string, unknown> }[], [footprint, picture]: readonly [number, number]): Total | null {
  // The lower 48, Alaska and Puerto Rico are separate files whose outlines overlap: the date is read from the file the value came from.
  for (const r of results) {
    if (r.layerId !== picture) continue;
    const inches = Number(r.attributes?.['Service Pixel Value']);
    if (!Number.isFinite(inches) || inches < 0) continue;
    const at = results.find((x) => x.layerId === footprint && x.attributes?.name === r.attributes?.name);
    const end = parseServiceDate(at?.attributes?.idp_issueddate);
    if (end) return { mm: inches * MM_PER_INCH, end };
  }
  return null;
}

/** The periods in an answer, oldest first, none overlapping. */
export function parseIdentify(json: unknown): ObservedPeriod[] {
  const results = (json as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const day = total(results, LAYERS.day), two = total(results, LAYERS.twoDays), since = total(results, LAYERS.since);
  const out: ObservedPeriod[] = [];
  if (day) {
    // The two files are renewed minutes apart: the day before is their difference only while both end together.
    if (two && two.end.getTime() === day.end.getTime()) out.push({ end: new Date(day.end.getTime() - 24 * H), hours: 24, mm: Math.max(0, two.mm - day.mm), prelim: false });
    out.push({ end: day.end, hours: 24, mm: day.mm, prelim: false });
  }
  if (since) {
    // It starts over at 12 UTC. On the stroke of 12 it is not clear which day it holds: left out.
    const hours = ((since.end.getTime() / H - 12) % 24 + 24) % 24;
    const start = since.end.getTime() - hours * H;
    if (hours > 0 && Number.isInteger(hours) && (!day || start >= day.end.getTime())) out.push({ end: since.end, hours, mm: since.mm, prelim: true });
  }
  return out;
}

/** What was measured at a point between two times. No connection, or a refusal, throws: that is not "nothing measured". */
export async function fetchObserved(lat: number, lon: number, from: Date, to: Date, fetchFn: typeof fetch = fetch): Promise<ObservedPeriod[]> {
  const res = await fetchFn(identifyUrl(lat, lon));
  if (!res.ok) throw new Error(`US precipitation estimates answered ${res.status}`);
  return parseIdentify(await res.json()).filter((p) => p.end > from && p.end <= to);
}
