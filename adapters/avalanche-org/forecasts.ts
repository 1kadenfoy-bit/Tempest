// Adapter: the US avalanche centres' forecasts, through avalanche.org (the
// National Avalanche Center's public API, which every US centre publishes to).
//
// Checked Dec 18, 2026, against live answers (saved in fixtures/):
// - Base https://api.avalanche.org/v2/public. No key, Access-Control-Allow-Origin: *,
//   Cache-Control max-age 2 to 10 s. No documented rate limit or licence. Kaden
//   has the centres' permission to use it for a personal, non-commercial app.
// - GET /products/map-layer: GeoJSON of every US forecast zone (93 on Dec 18,
//   29 centres), MultiPolygon, feature id = zone id. Properties: name, center,
//   center_id, center_link, timezone, state, off_season, travel_advice,
//   danger ("considerable", "no rating"), danger_level (-1 to 5), link (the
//   zone's forecast page), start_date and end_date (UTC without a zone),
//   warning.product. 350 kB.
// - GET /products?avalanche_center_id=X&date_start=YYYY-MM-DD&date_end=YYYY-MM-DD:
//   the centre's products published in that window (forecast, weather,
//   summary). Per forecast: id, published_time, expires_time, author,
//   bottom_line (HTML), forecast_zone[].{id, name, url}, and danger[]: one
//   entry per day, valid_day "current" or "tomorrow", with upper, middle and
//   lower levels 1 to 5 (null, 0 or -1 when not rated). Some centres send
//   only "current"; some (Utah) send no danger at all and rate on their own site.
// - GET /product?type=forecast&center_id=X&zone_id=<zone id>: the zone's
//   current forecast in full: the above plus hazard_discussion,
//   weather_discussion, announcement (HTML), media, and
//   forecast_avalanche_problems[].{name, rank, likelihood, size ["1","2"],
//   location ["north upper", "east middle", ...], discussion (HTML)}.
// - GET /avalanche-center/X: the centre, with zones[].config.elevation_band_names
//   ("Upper Elevations <br> 7500-5500ft"), the centre's own names for its
//   bands and their heights.
// - Which day "current" is: the API gives no date. Centres publish either in
//   the morning for that day (Utah, Montana, Idaho...) or in the evening for
//   the next (NWAC 6 PM, Colorado 4:30 PM, Central Oregon 7:30 PM). The day is
//   the local date 12 hours after publishing; on Dec 17 that matched the day
//   named in every bulletin that names one ("today", "Friday").

import { BANDS, localDate, rating, type AvalancheProblem, type Band, type Bulletin, type BulletinDay, type ForecastRegion, type Rating } from '../../core/avalanche/danger';
import { arr, date, obj, str, webLink, type Obj } from '../read-json';
import { US } from '../../core/sources/areas';
import { dtf } from '../../core/units/format';

export const source = {
  id: 'avalanche-org',
  name: 'US avalanche centre forecasts',
  publisher: 'avalanche.org',
  provides: 'Forecast zones, danger ratings and avalanche problems from the US avalanche centres, shown as issued',
  baseUrl: 'https://api.avalanche.org/v2/public',
  licence: 'Public API (no licence stated); used with the centres’ permission for a personal, non-commercial app, politely (bulletins asked for at most every 30 minutes)',
  attribution: 'Avalanche forecasts by the US avalanche centres, through the National Avalanche Center (avalanche.org)',
  link: 'https://avalanche.org',
  terms: 'Personal, non-commercial use only (the permission Kaden was given). Shown as issued, with each centre’s name and a link to its forecast.',
  kind: 'avalanche',
  variables: ['danger ratings', 'avalanche problems', 'forecast regions'],
  area: US,
  time: { kind: 'issued', perDay: 1 },
  gridKm: null,
  offline: false,
} as const;

/** Region ids carry a prefix so they never meet Avalanche Canada's. */
export const US_PREFIX = 'us-';
export const regionId = (zoneId: string | number) => `${US_PREFIX}${zoneId}`;

export const mapLayerUrl = () => `${source.baseUrl}/products/map-layer`;
/** A centre's products published between two dates (UTC calendar dates). */
export const productsUrl = (center: string, from: string, to: string) =>
  `${source.baseUrl}/products?avalanche_center_id=${encodeURIComponent(center)}&date_start=${from}&date_end=${to}`;
export const productUrl = (center: string, zoneId: string | number) =>
  `${source.baseUrl}/product?type=forecast&center_id=${encodeURIComponent(center)}&zone_id=${encodeURIComponent(String(zoneId))}`;
export const centerUrl = (center: string) => `${source.baseUrl}/avalanche-center/${encodeURIComponent(center)}`;

/**
 * Centres' field-report pages, checked by hand (Dec 18, 2026: nwac.us/observations
 * answers, and lists NWAC's public observations). avalanche.org's observations
 * service refuses other sites, so the app links to the page. A centre not
 * listed here is linked at its home page.
 */
export const REPORT_PAGES: Record<string, string> = { NWAC: 'https://nwac.us/observations' };

/** What the map layer says about one zone, besides its outline. */
export interface UsZone {
  regionId: string;
  zoneId: string;
  name: string;
  centerId: string;
  center: string;
  centerLink: string;
  timeZone: string;
  link: string;
  offSeason: boolean;
  travelAdvice: string;
  /** The highest rating today, as the map layer gives it. */
  danger: Rating;
  /** An avalanche warning in effect, as issued (HTML or text); empty when none. */
  warning: string;
}

const LEVEL_VALUES = ['low', 'moderate', 'considerable', 'high', 'extreme'] as const;

/** A level 1 to 5 as a rating; anything else (null, 0, -1) is "No Rating". */
export function levelRating(n: unknown): Rating {
  const v = typeof n === 'number' ? n : typeof n === 'string' && n.trim() ? Number(n) : NaN;
  return Number.isInteger(v) && v >= 1 && v <= 5 ? rating(LEVEL_VALUES[v - 1]!) : rating('norating');
}

function bboxOf(g: ForecastRegion['geometry']): ForecastRegion['bbox'] {
  const pts = (g.type === 'Polygon' ? g.coordinates.flat() : g.coordinates.flat(2)) as number[][];
  const xs = pts.map((p) => p[0]!), ys = pts.map((p) => p[1]!);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** The map layer: every zone's outline and what it says about the zone. */
export function parseMapLayer(json: unknown): { regions: ForecastRegion[]; zones: Map<string, UsZone> } {
  const regions: ForecastRegion[] = [];
  const zones = new Map<string, UsZone>();
  for (const f of arr(obj(json).features)) {
    const g = obj(obj(f).geometry);
    const p = obj(obj(f).properties);
    const zoneId = String(obj(f).id ?? '');
    const centerId = str(p.center_id);
    if (!zoneId || !centerId || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates)) continue;
    const geometry = g as unknown as ForecastRegion['geometry'];
    const id = regionId(zoneId);
    regions.push({ id, geometry, bbox: bboxOf(geometry) });
    const level = typeof p.danger_level === 'number' ? p.danger_level : NaN;
    const offSeason = p.off_season === true;
    zones.set(id, {
      regionId: id,
      zoneId,
      name: str(p.name),
      centerId,
      center: str(p.center),
      centerLink: webLink(p.center_link),
      timeZone: str(p.timezone) || 'America/Los_Angeles',
      link: webLink(p.link) || webLink(p.center_link) || 'https://avalanche.org',
      offSeason,
      travelAdvice: str(p.travel_advice).trim(),
      danger: offSeason ? rating('offseason') : levelRating(level),
      warning: str(obj(p.warning).product),
    });
  }
  return { regions, zones };
}

/** A centre's band names and heights for one zone, as it publishes them. */
export interface ZoneBands {
  /** The centre's names, "Upper Elevations". */
  names: Record<Band, string>;
  /** Each band's published range in metres [bottom, top]; null where the centre gives none. */
  heights: Record<Band, [number, number]> | null;
}

const KEY: Record<Band, 'upper' | 'middle' | 'lower'> = { alp: 'upper', tln: 'middle', btl: 'lower' };
/** The API's own words for the three bands, used when a centre names none. */
const PLAIN: Record<Band, string> = { alp: 'Upper elevations', tln: 'Middle elevations', btl: 'Lower elevations' };
const FT = 0.3048;

/** "Upper Elevations <br> 7500-5500ft" → the name and [1676, 2286] m. */
export function parseBandName(s: string): { name: string; range: [number, number] | null } {
  const [head, ...rest] = s.split(/<br\s*\/?>/i);
  const name = (head ?? '').replace(/<[^>]*>/g, '').trim();
  const m = /(\d[\d,]*)\s*[-–]\s*(\d[\d,]*)\s*(ft|feet|m)\b/i.exec(rest.join(' ') || s);
  if (!m) return { name, range: null };
  const k = m[3]!.toLowerCase() === 'm' ? 1 : FT;
  const a = Number(m[1]!.replace(/,/g, '')) * k, b = Number(m[2]!.replace(/,/g, '')) * k;
  return { name, range: [Math.round(Math.min(a, b)), Math.round(Math.max(a, b))] };
}

/** Each zone's bands from a centre's answer, by region id. */
export function parseCenter(json: unknown): Map<string, ZoneBands> {
  const out = new Map<string, ZoneBands>();
  for (const z of arr(obj(json).zones)) {
    const id = String(obj(z).id ?? '');
    if (!id || str(obj(z).status) === 'disabled') continue;
    const names = obj(obj(obj(z).config).elevation_band_names);
    const parsed = Object.fromEntries(BANDS.map((b) => [b, parseBandName(str(names[KEY[b]]))])) as Record<Band, ReturnType<typeof parseBandName>>;
    const heights = BANDS.every((b) => parsed[b].range) ? (Object.fromEntries(BANDS.map((b) => [b, parsed[b].range!])) as Record<Band, [number, number]>) : null;
    out.set(regionId(id), { names: Object.fromEntries(BANDS.map((b) => [b, parsed[b].name || PLAIN[b]])) as Record<Band, string>, heights });
  }
  return out;
}

export const plainBandNames = (): Record<Band, string> => ({ ...PLAIN });

/** The calendar date a product's "current" day is: the local date 12 hours after publishing. */
export function currentDate(published: Date, timeZone: string): string {
  return localDate(new Date(published.getTime() + 12 * 3_600_000), timeZone);
}

const nextDate = (d: string) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
};
const weekday = (d: string) => dtf('en-CA', 'UTC', { weekday: 'long' }).format(new Date(`${d}T12:00:00Z`));

/** The issued days of a product (only those with at least one band rated). */
export function productDays(p: Obj, timeZone: string): BulletinDay[] {
  const published = date(p.published_time);
  if (!published) return [];
  const first = currentDate(published, timeZone);
  const days: BulletinDay[] = [];
  for (const d of arr(p.danger)) {
    const x = obj(d);
    const which = str(x.valid_day);
    const day = which === 'current' ? first : which === 'tomorrow' ? nextDate(first) : '';
    if (!day) continue;
    const ratings = { alp: levelRating(x.upper), tln: levelRating(x.middle), btl: levelRating(x.lower) };
    if (BANDS.every((b) => ratings[b].value === 'norating')) continue;
    days.push({ date: day, label: weekday(day), ratings });
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The US centres' likelihood scale, most likely first: the values avalanche.org
 * sends and the words the centres show (from the NWAC app's types,
 * github.com/NWACus/avy, types/nationalAvalancheCenter/schemas.ts, read Dec 18, 2026).
 */
export const US_LIKELIHOODS: { value: string; word: string }[] = [
  { value: 'certain', word: 'Certain' }, { value: 'almost certain', word: 'Almost Certain' }, { value: 'very likely', word: 'Very Likely' },
  { value: 'likely', word: 'Likely' }, { value: 'possible', word: 'Possible' }, { value: 'unlikely', word: 'Unlikely' },
];
/** The US centres' size scale, largest first (same source): 1 Small to 4 Historic. */
export const US_SIZES: { n: number; word: string }[] = [{ n: 4, word: 'Historic' }, { n: 3, word: 'Very Large' }, { n: 2, word: 'Large' }, { n: 1, word: 'Small' }];

const ASPECT: Record<string, string> = { north: 'N', northeast: 'NE', east: 'E', southeast: 'SE', south: 'S', southwest: 'SW', west: 'W', northwest: 'NW' };
const BAND_OF: Record<string, Band> = { upper: 'alp', middle: 'tln', lower: 'btl' };

/** "north upper" → { aspect: "N", band: "alp" }; null for anything else. */
export function slopeOf(s: string): { aspect: string; band: Band } | null {
  const [a, e] = s.trim().toLowerCase().split(/\s+/);
  const aspect = ASPECT[a ?? ''], band = BAND_OF[e ?? ''];
  return aspect && band ? { aspect, band } : null;
}

/** One problem as issued: the aspect and band pairs, likelihood, sizes and the centre's discussion. */
export function parseProblem(p: unknown, names: Record<Band, string>): AvalancheProblem {
  const x = obj(p);
  const slopes = arr(x.location).map((l) => slopeOf(str(l))).filter((s): s is NonNullable<typeof s> => !!s);
  const sizes = arr(x.size).map((s) => str(s) || (typeof s === 'number' ? String(s) : '')).filter(Boolean);
  const likelihood = str(x.likelihood).trim();
  return {
    name: str(x.name).trim(),
    elevations: BANDS.filter((b) => slopes.some((s) => s.band === b)).map((b) => names[b]),
    aspects: [...new Set(slopes.map((s) => s.aspect))],
    slopes: slopes.map((s) => `${s.aspect}_${s.band}`),
    likelihood: likelihood ? [likelihood.toLowerCase()] : [],
    size: sizes.length ? { min: sizes[0]!, max: sizes[sizes.length - 1]! } : null,
    html: str(x.discussion),
    likelihoodScale: US_LIKELIHOODS,
    sizeScale: US_SIZES,
  };
}

/**
 * A forecast product as a bulletin for one zone. `full` is the zone's
 * /product answer when it has been asked; without it the bulletin carries the
 * list's fields (ratings and the bottom line) and no problems.
 */
export function parseForecast(p: unknown, zone: UsZone, bands: ZoneBands | undefined, full = false): Bulletin | null {
  const x = obj(p);
  if (str(x.product_type) && str(x.product_type) !== 'forecast') return null;
  if (str(x.status) && str(x.status) !== 'published') return null;
  const issued = date(x.published_time);
  const validUntil = date(x.expires_time);
  if (!issued || !validUntil) return null;
  const names = bands?.names ?? plainBandNames();
  const fz = arr(x.forecast_zone).map(obj).find((z) => String(z.id ?? '') === zone.zoneId);
  const summaries = full ? [
    { title: 'Hazard discussion', html: str(x.hazard_discussion) },
    { title: 'Weather discussion', html: str(x.weather_discussion) },
  ].filter((s) => s.html.trim()) : [];
  const problems = full ? arr(x.forecast_avalanche_problems)
    .slice().sort((a, b) => Number(obj(a).rank ?? 0) - Number(obj(b).rank ?? 0))
    .map((q) => parseProblem(q, names)) : [];
  return {
    id: String(x.id ?? ''),
    areaId: zone.regionId,
    title: str(fz?.name) || zone.name,
    owner: str(obj(x.avalanche_center).name) || zone.center,
    forecaster: str(x.author),
    issued,
    validUntil,
    timeZone: zone.timeZone,
    url: webLink(fz?.url) || zone.link,
    highlights: str(x.bottom_line),
    confidence: null,
    summaries,
    problems,
    travelAdvice: [],
    notifications: [str(x.announcement), zone.warning].filter((n) => n.trim()),
    days: productDays(x, zone.timeZone),
    bandNames: names,
    bandHeights: bands?.heights ?? null,
    detailed: full,
    reportsUrl: REPORT_PAGES[zone.centerId] ?? (zone.centerLink || zone.link),
  };
}

/**
 * A centre's product list as bulletins: for each zone the newest forecast,
 * and the older ones (each as it was issued then, its own bottom line and
 * ratings) whose first day comes before the newest one's, oldest first.
 */
export function parseProducts(json: unknown, zones: Map<string, UsZone>, bands: Map<string, ZoneBands>): { bulletins: Map<string, Bulletin>; past: Map<string, Bulletin[]> } {
  const byZone = new Map<string, Obj[]>();
  for (const p of arr(json)) {
    const x = obj(p);
    if (str(x.product_type) !== 'forecast' || str(x.status) !== 'published' || !date(x.published_time)) continue;
    for (const z of arr(x.forecast_zone)) {
      const id = regionId(String(obj(z).id ?? ''));
      if (!zones.has(id)) continue;
      byZone.set(id, [...(byZone.get(id) ?? []), x]);
    }
  }
  const bulletins = new Map<string, Bulletin>();
  const past = new Map<string, Bulletin[]>();
  for (const [id, list] of byZone) {
    const zone = zones.get(id)!;
    list.sort((a, b) => date(b.published_time)!.getTime() - date(a.published_time)!.getTime());
    const latest = parseForecast(list[0], zone, bands.get(id));
    if (!latest) continue;
    // The map layer's travel advice is for the zone's current forecast.
    if (zone.travelAdvice) latest.travelAdvice = [zone.travelAdvice];
    bulletins.set(id, latest);
    const first = latest.days[0]?.date ?? '9999';
    const older = new Map<string, Bulletin>();
    for (const o of list.slice(1)) {
      // Each older forecast, keyed by its own first day; the newest issue for a day wins.
      const b = parseForecast(o, zone, bands.get(id));
      const d = b?.days[0]?.date;
      if (b && d && d < first && !older.has(d)) older.set(d, b);
    }
    if (older.size) past.set(id, [...older.values()].sort((a, b) => a.days[0]!.date.localeCompare(b.days[0]!.date)));
  }
  return { bulletins, past };
}

/** A zone's full forecast (problems, discussions) over the list's bulletin. */
export function parseProduct(json: unknown, zone: UsZone, bands: ZoneBands | undefined): Bulletin | null {
  const b = parseForecast(json, zone, bands, true);
  if (b && zone.travelAdvice) b.travelAdvice = [zone.travelAdvice];
  return b;
}

/** The UTC dates to ask a centre's list for: four days back (past days) to tomorrow. */
export function listWindow(now: Date): { from: string; to: string } {
  const day = 86_400_000;
  return { from: new Date(now.getTime() - 4 * day).toISOString().slice(0, 10), to: new Date(now.getTime() + day).toISOString().slice(0, 10) };
}
