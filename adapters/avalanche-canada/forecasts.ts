// Adapter: Avalanche Canada public forecasts (forecast areas and products).
//
// Checked Nov 17, 2026 (documented at https://avalanche.ca/api-docs):
// - The docs give the base https://avcan-services-api.prod.avalanche.ca. That
//   host is blocked from the cloud session this was built in, so its answers
//   were not seen. https://api.avalanche.ca answers the same documented paths
//   with the documented shapes and Access-Control-Allow-Origin: *, so the app
//   reads that host. No key, no stated rate limit.
// - GET /forecasts/en/areas: GeoJSON FeatureCollection of forecast areas
//   (MultiPolygon, bbox, properties.id). 140 kB for all of Canada.
// - GET /forecasts/en/products: every current product. Fields used: id, url,
//   area.id, owner.display, report.{title, forecaster, dateIssued,
//   validUntil, timezone, highlights (HTML), confidence.rating.display,
//   confidence.statements, summaries[].{type.display, content (HTML)},
//   problems[].{type.display, comment (HTML), data.elevations[].{value,
//   display}, data.aspects[].value, data.aspectElevations[] ("n_alp"),
//   data.likelihood.value (one value or a range, "likely_possible"),
//   data.expectedSize}. (Dec 18: aspectElevations and likelihood ranges seen;
//   aspect display words are full words except South, "s".)
//   terrainAndTravelAdvice[], dangerRatings[].{date.value, date.display,
//   ratings.{alp,tln,btl}.rating.{value, display}}}, notifications[].content.
//   33 kB on Nov 17 (8 products, all early season: one Avalanche Canada
//   product covers every BC region until regular forecasts start).
// - Rating values seen in the site's code: low, moderate, considerable, high,
//   extreme, norating, earlyseason, spring, offseason, noforecast.
// - A day's date.value is a time on that day in the product's time zone
//   (e.g. 2026-11-17T23:30:34Z for Tuesday in America/Vancouver).

import { BANDS, LIKELIHOODS, localDate, rating, type AvalancheProblem, type Band, type Bulletin, type BulletinDay, type ForecastRegion } from '../../core/avalanche/danger';
import { arr, date, obj, str, webLink } from '../read-json';
import { CANADA } from '../../core/sources/areas';
import { ISSUER_ZONE } from './min';

export const source = {
  id: 'avalanche-canada',
  name: 'Avalanche Canada forecasts',
  publisher: 'Avalanche Canada',
  provides: 'Avalanche forecast regions and danger ratings, shown as issued',
  baseUrl: 'https://api.avalanche.ca',
  licence: 'Public API (no licence stated); used for a personal, non-commercial app, politely (bulletins asked for at most every 30 minutes)',
  attribution: 'Avalanche forecasts by Avalanche Canada and its partners (Parks Canada, Kananaskis Country, Avalanche Québec)',
  link: 'https://avalanche.ca/api-docs',
  terms: 'A public API with no stated limits; the website’s Terms of Use (avalanche.ca/terms-of-use) say its material may not be reproduced without written consent. Shown as issued, online only.',
  kind: 'avalanche',
  variables: ['danger ratings', 'avalanche problems', 'forecast regions'],
  area: CANADA,
  time: { kind: 'issued', perDay: 1 },
  gridKm: null,
  offline: false,
} as const;

const at = (t?: Date) => (t ? `?date=${t.toISOString().replace(/\.\d{3}Z$/, 'Z')}` : '');
/** The forecast areas now, or (with a time) the areas as they were grouped then (checked Dec 18, 2026: the archive's area ids match that day's products). */
export const areasUrl = (lang = 'en', when?: Date) => `${source.baseUrl}/forecasts/${lang}/areas${at(when)}`;
/** The products valid now, or (with a time) the archived products that were valid then, as issued. */
export const productsUrl = (lang = 'en', when?: Date) => `${source.baseUrl}/forecasts/${lang}/products${at(when)}`;

const display = (v: unknown) => str(obj(v).display).trim();

/** Forecast area outlines. Features without an id or a polygon are skipped. */
export function parseAreas(json: unknown): ForecastRegion[] {
  const out: ForecastRegion[] = [];
  for (const f of arr(obj(json).features)) {
    const g = obj(obj(f).geometry);
    const id = str(obj(f).id) || str(obj(obj(f).properties).id);
    if (!id || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates)) continue;
    const geometry = g as unknown as ForecastRegion['geometry'];
    const bb = arr(obj(f).bbox).map(Number);
    out.push({ id, geometry, bbox: bb.length === 4 && bb.every(Number.isFinite) ? (bb as ForecastRegion['bbox']) : bboxOf(geometry) });
  }
  return out;
}

function bboxOf(g: ForecastRegion['geometry']): ForecastRegion['bbox'] {
  const pts = (g.type === 'Polygon' ? g.coordinates.flat() : g.coordinates.flat(2)) as number[][];
  const xs = pts.map((p) => p[0]!), ys = pts.map((p) => p[1]!);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * An aspect as its compass code ("N", "NE" …), from the issued value ("ne").
 * The display words are not usable: they are full words ("Northeast") except
 * South, which comes as "s" (seen Dec 18, 2026 in every product).
 */
const ASPECT_WORDS: Record<string, string> = { north: 'N', northeast: 'NE', east: 'E', southeast: 'SE', south: 'S', southwest: 'SW', west: 'W', northwest: 'NW' };
const ASPECT_CODES = new Set(Object.values(ASPECT_WORDS));
function aspect(a: unknown): string {
  const code = str(obj(a).value).trim().toUpperCase();
  if (ASPECT_CODES.has(code)) return code;
  const shown = display(a).toLowerCase().replace(/[^a-z]/g, '');
  return ASPECT_WORDS[shown] ?? (ASPECT_CODES.has(shown.toUpperCase()) ? shown.toUpperCase() : '');
}

/** A band's code ("alp") from the issued value, or from its words ("Below Treeline"). */
const BAND_WORDS: Record<string, Band> = { alpine: 'alp', treeline: 'tln', belowtreeline: 'btl' };
function band(e: unknown): Band | null {
  const v = str(obj(e).value).trim().toLowerCase();
  if ((BANDS as readonly string[]).includes(v)) return v as Band;
  return BAND_WORDS[display(e).toLowerCase().replace(/[^a-z]/g, '')] ?? null;
}

/**
 * Where a problem applies, aspect by band ("N_alp"): Avalanche Canada's own
 * aspectElevations ("n_alp") where the product has it, as its pages draw it;
 * else every issued aspect in every issued band, as its pages do then.
 */
function slopes(d: Record<string, unknown>, aspects: string[]): string[] {
  const given = arr(d.aspectElevations).map((x) => {
    const [a, b] = str(x).trim().toLowerCase().split('_');
    const code = (a ?? '').toUpperCase();
    return ASPECT_CODES.has(code) && (BANDS as readonly string[]).includes(b ?? '') ? `${code}_${b}` : '';
  }).filter(Boolean);
  if (given.length) return given;
  const bands = arr(d.elevations).map(band).filter((x): x is Band => !!x);
  return aspects.flatMap((a) => bands.map((b) => `${a}_${b}`));
}

/** The likelihood's value split into its ends ("likely_possible" is a range); unknown words are dropped. */
function likelihood(v: unknown): string[] {
  const raw = str(obj(v).value) || str(obj(v).display);
  return raw.split('_').map((x) => x.trim()).filter((x) => (LIKELIHOODS as readonly string[]).includes(x));
}

function problem(p: unknown): AvalancheProblem {
  const d = obj(obj(p).data);
  const size = obj(d.expectedSize);
  const aspects = arr(d.aspects).map(aspect).filter(Boolean);
  return {
    name: display(obj(p).type),
    elevations: arr(d.elevations).map(display).filter(Boolean),
    aspects,
    slopes: slopes(d, aspects),
    likelihood: likelihood(d.likelihood),
    size: str(size.min) || str(size.max) ? { min: str(size.min), max: str(size.max) } : null,
    html: str(obj(p).comment),
  };
}

/** One product as a bulletin; null without the fields it cannot be shown without. */
export function parseProduct(json: unknown): Bulletin | null {
  const p = obj(json);
  const r = obj(p.report);
  const issued = date(r.dateIssued);
  const validUntil = date(r.validUntil);
  const areaId = str(obj(p.area).id);
  const timeZone = str(r.timezone) || ISSUER_ZONE;
  if (!issued || !validUntil || !areaId) return null;
  const days: BulletinDay[] = [];
  for (const d of arr(r.dangerRatings)) {
    const when = date(obj(obj(d).date).value);
    if (!when) continue;
    const rs = obj(obj(d).ratings);
    const ratings = Object.fromEntries(BANDS.map((b) => {
      const x = obj(obj(rs[b]).rating);
      return [b, rating(str(x.value) || 'norating', str(x.display))];
    })) as BulletinDay['ratings'];
    days.push({ date: localDate(when, timeZone), label: display(obj(d).date), ratings });
  }
  const conf = obj(r.confidence);
  return {
    id: str(p.id),
    areaId,
    title: str(r.title) || str(obj(p.area).name),
    owner: display(p.owner) || str(r.forecaster),
    forecaster: str(r.forecaster),
    issued,
    validUntil,
    timeZone,
    url: webLink(p.url) || 'https://avalanche.ca/map',
    highlights: str(r.highlights),
    confidence: display(conf.rating) ? { display: display(conf.rating), statements: arr(conf.statements).map(str).filter(Boolean) } : null,
    summaries: arr(r.summaries).map((s) => ({ title: display(obj(s).type), html: str(obj(s).content) })).filter((s) => s.html.trim()),
    problems: arr(r.problems).map(problem),
    travelAdvice: arr(r.terrainAndTravelAdvice).map(str).filter(Boolean),
    notifications: arr(p.notifications).map((n) => str(obj(n).content)).filter(Boolean),
    days,
  };
}

/** Every product in a products answer, by area id. */
export function parseProducts(json: unknown): Map<string, Bulletin> {
  const out = new Map<string, Bulletin>();
  for (const p of arr(json)) {
    const b = parseProduct(p);
    if (b) out.set(b.areaId, b);
  }
  return out;
}

/** Areas and products, read together. Throws when Avalanche Canada cannot be reached. */
export async function fetchForecasts(fetchFn: typeof fetch = fetch): Promise<{ regions: ForecastRegion[]; bulletins: Map<string, Bulletin> }> {
  const [a, p] = await Promise.all([fetchFn(areasUrl()), fetchFn(productsUrl())]);
  if (!a.ok) throw new Error(`Avalanche Canada areas: HTTP ${a.status}`);
  if (!p.ok) throw new Error(`Avalanche Canada products: HTTP ${p.status}`);
  return { regions: parseAreas(await a.json()), bulletins: parseProducts(await p.json()) };
}
