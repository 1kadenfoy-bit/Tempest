// Avalanche danger, as issued. The standard shapes for an avalanche bulletin
// and a field report, the danger scale's official colours, and which day of a
// bulletin applies at a time. Pure functions, no UI, no provider. Ratings,
// words and colours are never re-scored, recoloured or summarised here: this
// file only looks values up and picks which issued day applies.

import { inRing } from '../geo/ring';
import { dtf } from '../units/format';

/** The words Avalanche Canada's data uses for a rating (its own values). */
export type DangerValue =
  | 'low' | 'moderate' | 'considerable' | 'high' | 'extreme'
  | 'norating' | 'earlyseason' | 'spring' | 'offseason' | 'noforecast';

/** The three elevation bands, as Avalanche Canada names them in its data. */
export type Band = 'alp' | 'tln' | 'btl';
export const BANDS: readonly Band[] = ['alp', 'tln', 'btl'];
export const BAND_NAMES: Record<Band, string> = { alp: 'Alpine', tln: 'Treeline', btl: 'Below treeline' };

/** Which band colours the map: the highest of the three (Avalanche Canada's own map), or one band. */
export type BandChoice = 'highest' | Band;

/** The level number on the North American Public Avalanche Danger Scale. */
export const LEVELS: Partial<Record<DangerValue, number>> = { low: 1, moderate: 2, considerable: 3, high: 4, extreme: 5 };

/**
 * The danger scale's colours, as Avalanche Canada's own website draws them
 * (its map and forecast pages; the colour table in the site's JavaScript,
 * read Nov 17, 2026 from https://avalanche.ca/en/map). They are the North
 * American Public Avalanche Danger Scale's colours: green, yellow, orange,
 * red, black. Avalanche Canada draws "No rating" and "Off season" white,
 * "Early season" and "Spring" blue; its forecast metadata gives the same blue
 * (#0072C6) for early season and "white" for no forecast. These are the
 * issuer's data colours, not the app's palette.
 */
export const DANGER_COLOURS: Record<DangerValue, string> = {
  low: '#50B848',
  moderate: '#FFF200',
  considerable: '#F7941E',
  high: '#ED1C24',
  extreme: '#231F20',
  norating: '#FFFFFF',
  earlyseason: '#0072C6',
  spring: '#0072C6',
  offseason: '#FFFFFF',
  noforecast: '#FFFFFF',
};

/** The scale's names, for a value that arrives without its display words. */
const NAMES: Record<DangerValue, string> = {
  low: 'Low', moderate: 'Moderate', considerable: 'Considerable', high: 'High', extreme: 'Extreme',
  norating: 'No Rating', earlyseason: 'Early Season', spring: 'Spring', offseason: 'Off Season', noforecast: 'No Forecast',
};

export function isDangerValue(v: string): v is DangerValue {
  return v in DANGER_COLOURS;
}

/** One rating as issued: the value and the issuer's own words for it. */
export interface Rating { value: DangerValue; display: string }

export function rating(value: string, display?: string | null): Rating {
  const v = value.toLowerCase();
  const known: DangerValue = isDangerValue(v) ? v : 'norating';
  return { value: known, display: display?.trim() || NAMES[known] };
}

/** "Considerable (3)", or the issuer's words alone when it is not a level ("Early Season"). */
export function ratingLabel(r: Rating): string {
  const n = LEVELS[r.value];
  return n === undefined ? r.display : `${plainName(r)} (${n})`;
}

/** The rating's name as issued, without the number it can start with ("1 - Low" is shown as 1 and Low). */
export const plainName = (r: Rating): string => r.display.replace(/^\d\s*[-–]\s*/, '');

/** Black or white text that reads on the rating's own colour (legibility only; the colour is unchanged). */
export function inkOn(value: DangerValue): '#000000' | '#FFFFFF' {
  const hex = DANGER_COLOURS[value];
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum > 140 ? '#000000' : '#FFFFFF';
}

/** One issued day: the date in the bulletin's own time zone and the three bands. */
export interface BulletinDay {
  /** Calendar date in the bulletin's time zone, "2026-11-17". */
  date: string;
  /** The issuer's day name, "Tuesday". */
  label: string;
  ratings: Record<Band, Rating>;
}

/** The compass aspects, clockwise from north, as the cards draw them. */
export const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/**
 * Avalanche Canada's likelihood scale, most likely first (its values, read
 * Dec 18, 2026 from its forecast pages' code), with the words its pages show.
 * A problem may give a range ("likely_possible").
 */
export const LIKELIHOODS = ['certain', 'veryLikely', 'likely', 'possible', 'unlikely'] as const;
export const LIKELIHOOD_WORDS: Record<(typeof LIKELIHOODS)[number], string> = {
  certain: 'Certain', veryLikely: 'Very Likely', likely: 'Likely', possible: 'Possible', unlikely: 'Unlikely',
};

/**
 * Avalanche Canada's words for the size scale, as its forecast pages place
 * them beside sizes 1 to 5: Small at 1, Large over 2 to 3, Very Large over
 * 3.5 to 5 (read Dec 18, 2026).
 */
export const SIZE_WORDS: { word: string; low: number; high: number }[] = [
  { word: 'Very Large', low: 3.5, high: 5 }, { word: 'Large', low: 2, high: 3 }, { word: 'Small', low: 1, high: 1 },
];

export interface AvalancheProblem {
  /** "Wind Slab" (the issuer's words). */
  name: string;
  elevations: string[];
  /** Compass codes ("N", "NE" …). */
  aspects: string[];
  /**
   * Where it applies, aspect by band ("N_alp", "S_tln" …): the issuer's own
   * list where it gives one, else every aspect in every band it names.
   */
  slopes: string[];
  /** The likelihood as issued: one value, or the two ends of a range (LIKELIHOODS). */
  likelihood: string[];
  size: { min: string; max: string } | null;
  /** The issuer's comment, as HTML. */
  html: string;
  /** The issuer's likelihood scale, most likely first, where it is not Avalanche Canada's (the US centres). */
  likelihoodScale?: { value: string; word: string }[];
  /** The issuer's size scale, largest first, where it is not Avalanche Canada's (the US centres: 1 Small to 4 Historic). */
  sizeScale?: { n: number; word: string }[];
}

/** A forecast product, in the app's standard shape. Text fields are the issuer's own (HTML where it sends HTML). */
export interface Bulletin {
  id: string;
  areaId: string;
  title: string;
  /** Who issues it: "Avalanche Canada", "Parks Canada", "Kananaskis". */
  owner: string;
  forecaster: string;
  issued: Date;
  validUntil: Date;
  timeZone: string;
  url: string;
  highlights: string;
  confidence: { display: string; statements: string[] } | null;
  summaries: { title: string; html: string }[];
  problems: AvalancheProblem[];
  travelAdvice: string[];
  notifications: string[];
  days: BulletinDay[];
  /** The issuer's own names for the three bands, where they differ from Avalanche Canada's ("Upper Elevations"). */
  bandNames?: Record<Band, string>;
  /** Each band's published height range in metres [bottom, top], where the issuer gives one (US centres). */
  bandHeights?: Record<Band, [number, number]> | null;
  /** False while only the summary has been read (no problems or discussions yet; US centres). */
  detailed?: boolean;
  /** The issuer's own page of field reports for this region, where it has one. */
  reportsUrl?: string;
}

/** A band's name as the bulletin's issuer gives it. */
export function bandName(b: Bulletin | null | undefined, band: Band): string {
  return b?.bandNames?.[band] ?? BAND_NAMES[band];
}

/** A forecast region's outline, joined to its bulletin by area id. */
export interface ForecastRegion {
  id: string;
  bbox: [number, number, number, number];
  geometry: { type: 'Polygon'; coordinates: number[][][] } | { type: 'MultiPolygon'; coordinates: number[][][][] };
}

/** A Mountain Information Network field report, as published. */
export interface FieldReport {
  id: string;
  title: string;
  /** The day observed, "2026-11-15". */
  date: string;
  submitted: Date;
  author: string | null;
  lat: number;
  lon: number;
  region: string | null;
  activities: string[];
  /** The observations, as written. */
  text: string;
  sawAvalanche: string | null;
  instability: string[];
  images: { url: string; width: number; height: number }[];
  link: string;
  /** Which network it is from: a Mountain Information Network report (the default) or a professional's Mountain Conditions Report. */
  kind?: 'min' | 'mcr' | 'incident' | undefined;
  /** An incident's time of day as written, "12:30". */
  time?: string | undefined;
  /** An incident's number of fatalities. */
  fatalities?: number | undefined;
  /** An incident's details as Avalanche Canada lists them (label and value). */
  facts?: { label: string; value: string }[] | undefined;
  /** The report as its author's HTML (Mountain Conditions Reports), shown as written. */
  html?: string | undefined;
  /** The author's certifications and associations, as given ("ACMG Ski Guide · ACMG"). */
  credentials?: string | undefined;
}

/**
 * The issuer's title for a bulletin covering many regions is the list of their
 * names joined by hyphens: shown as the first two and a count, with the full
 * list kept. A title of up to three parts stays as issued.
 */
export function titleParts(title: string): { short: string; names: string[] } {
  const names = title.split('-').map((n) => n.trim()).filter(Boolean);
  if (names.length <= 3) return { short: title, names: [] };
  return { short: `${names[0]}, ${names[1]} and ${names.length - 2} more regions`, names };
}

/** Calendar date of an instant in a time zone, "2026-11-17". */
export function localDate(t: Date, timeZone: string): string {
  return dtf('en-CA', timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
}

/** True when the three days all carry the same non-level rating in every band (an early-season or spring bulletin). */
export function seasonal(b: Bulletin): Rating | null {
  const all = b.days.flatMap((d) => BANDS.map((k) => d.ratings[k]));
  const first = all[0];
  if (!first || LEVELS[first.value] !== undefined) return null;
  return all.every((r) => r.value === first.value) ? first : null;
}

/**
 * Past days for a region, each taken as issued from the bulletin that was
 * valid on that day (the archive's answer for that date). Kept only for days
 * before the current bulletin's first day, oldest first, at most `keep`.
 */
export function pastDays(current: Bulletin, archived: { date: string; bulletin: Bulletin | null | undefined }[], keep = 3): BulletinDay[] {
  const first = current.days[0]?.date ?? '9999';
  const byDate = new Map<string, BulletinDay>();
  for (const { date, bulletin } of archived) {
    const day = bulletin?.days.find((d) => d.date === date);
    if (day && day.date < first && !byDate.has(day.date)) byDate.set(day.date, day);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-keep);
}

/** What a bulletin says for the time t. */
export type DayAt =
  | { kind: 'day'; day: BulletinDay; index: number }
  /** A seasonal bulletin (early season, spring, no rating) that is still valid. */
  | { kind: 'seasonal'; rating: Rating }
  /** Outside the issued days: the app says "No forecast", never guesses. */
  | { kind: 'none' };

/**
 * The issued day whose date (in the bulletin's time zone) holds t. A seasonal
 * bulletin applies from its issue time to its expiry, as Avalanche Canada's
 * own map shows it. Anything else is "No forecast": there is no fourth day.
 */
export function dayAt(b: Bulletin, t: Date, past: readonly BulletinDay[] = []): DayAt {
  const date = localDate(t, b.timeZone);
  const index = b.days.findIndex((d) => d.date === date);
  if (index >= 0) return { kind: 'day', day: b.days[index]!, index };
  // A past day, as it was issued then (Kaden, Dec 15 2026: history in the card).
  const old = past.find((d) => d.date === date);
  if (old) return { kind: 'day', day: old, index: -1 };
  const s = seasonal(b);
  if (s && t >= b.issued && t <= b.validUntil) return { kind: 'seasonal', rating: s };
  return { kind: 'none' };
}

/** The highest level among the three bands; with no level at all, the alpine rating as issued. */
export function highest(r: Record<Band, Rating>): { rating: Rating; band: Band } {
  let best: { rating: Rating; band: Band } = { rating: r.alp, band: 'alp' };
  for (const band of BANDS) {
    const n = LEVELS[r[band].value] ?? 0;
    if (n > (LEVELS[best.rating.value] ?? 0)) best = { rating: r[band], band };
  }
  return best;
}

/** The rating that colours the map for a choice of band. */
export function ratingFor(r: Record<Band, Rating>, choice: BandChoice): { rating: Rating; band: Band } {
  return choice === 'highest' ? highest(r) : { rating: r[choice], band: choice };
}

/** What the map and readout show for a bulletin at t: a rating, or no forecast. */
export function shownAt(b: Bulletin, t: Date, choice: BandChoice, past: readonly BulletinDay[] = []): { rating: Rating; band: Band | null } | null {
  const d = dayAt(b, t, past);
  if (d.kind === 'none') return null;
  if (d.kind === 'seasonal') return { rating: d.rating, band: null };
  return ratingFor(d.day.ratings, choice);
}

/** The value the map's colour lookup reads for a region ("none" past the issued days). */
export function mapValue(b: Bulletin | undefined, t: Date, choice: BandChoice, past: readonly BulletinDay[] = []): DangerValue | 'none' {
  if (!b) return 'none';
  return shownAt(b, t, choice, past)?.rating.value ?? 'none';
}

// ---- Point in region ---------------------------------------------------------

function inPolygon(rings: number[][][], x: number, y: number): boolean {
  if (!rings[0] || !inRing(rings[0], x, y)) return false;
  return !rings.slice(1).some((hole) => inRing(hole, x, y));
}

export function regionContains(r: ForecastRegion, lon: number, lat: number): boolean {
  const [w, s, e, n] = r.bbox;
  if (lon < w || lon > e || lat < s || lat > n) return false;
  return r.geometry.type === 'Polygon'
    ? inPolygon(r.geometry.coordinates, lon, lat)
    : r.geometry.coordinates.some((p) => inPolygon(p, lon, lat));
}

/** The region holding a point, if any. */
export function regionAt(regions: ForecastRegion[], lon: number, lat: number): ForecastRegion | null {
  return regions.find((r) => regionContains(r, lon, lat)) ?? null;
}

// ---- What the app holds now ---------------------------------------------------

/** The bulletins and outlines the app holds, with when they were fetched. Set by the app, read by the layer. */
export interface AvalancheData {
  regions: ForecastRegion[];
  bulletins: Map<string, Bulletin>;
  fetchedAt: Date;
  /** Where they come from, for the footer ("Avalanche Canada"). */
  source: string;
  /**
   * Past days from Avalanche Canada's archive, by calendar date ("2026-12-16"):
   * that day's own forecast areas and the bulletins valid on it, as issued.
   * Avalanche Canada regroups its small regions into forecast areas day by
   * day, so a past day keeps its own outlines. Empty until the archive has
   * answered.
   */
  archive?: Map<string, BulletinSet> | undefined;
  /** Special Public Avalanche Warnings: the warned areas as issued, and when the warning was issued and expires where it says. */
  warnings?: { areas: ForecastRegion[]; issued: Date | null; expiry: Date | null } | undefined;
}

/** Whether the Special Public Avalanche Warning is in effect at a time: from its issue to its expiry, where it gives them. */
export function warningInEffect(t: Date, w = held?.warnings): boolean {
  return !!w?.areas.length && (!w.issued || t >= w.issued) && (!w.expiry || t < w.expiry);
}

/** Whether a point lies in an area under a Special Public Avalanche Warning at a time. */
export function warnedAt(lon: number, lat: number, t: Date, d: AvalancheData | null = held): boolean {
  return warningInEffect(t, d?.warnings) && !!d?.warnings?.areas.some((a) => regionContains(a, lon, lat));
}

/** One day's forecast areas and bulletins (by area id). */
export interface BulletinSet {
  regions: ForecastRegion[];
  bulletins: Map<string, Bulletin>;
}

let held: AvalancheData | null = null;
let failed = false;
export function setAvalancheData(d: AvalancheData | null, didFail = false): void { held = d; failed = didFail; }
export function avalancheData(): AvalancheData | null { return held; }
export function avalancheFailed(): boolean { return failed; }
/** True while neither the screen nor the pin is inside Avalanche Canada's area, so nothing is asked (globe task 10). */
let outside = false;
export function setAvalancheOutside(o: boolean): void { outside = o; }
export function avalancheOutside(): boolean { return outside; }

/** The pin's place, which the layer's slots do not carry (they get the pin's weather series). */
let pinAt: { lon: number; lat: number } | null = null;
export function setAvalanchePin(lon: number, lat: number): void { pinAt = { lon, lat }; }
export function avalanchePin(): { lon: number; lat: number } | null { return pinAt; }

/** The time zone the archive's dates are counted in: Avalanche Canada's own (most regions are in BC). */
export const ARCHIVE_ZONE = 'America/Vancouver';

/**
 * The first day of the current bulletins: the date most of them start on (in
 * their own time zones). BC bulletins come out in the afternoon for the next
 * day, so in the evening this is tomorrow, and today is a past day.
 */
export function firstForecastDay(d: AvalancheData | null = held): string | null {
  if (!d) return null;
  const count = new Map<string, number>();
  for (const b of d.bulletins.values()) {
    const first = b.days[0]?.date;
    if (first && b.timeZone === ARCHIVE_ZONE) count.set(first, (count.get(first) ?? 0) + 1);
  }
  if (!count.size) for (const b of d.bulletins.values()) { const f = b.days[0]?.date; if (f) count.set(f, (count.get(f) ?? 0) + 1); }
  let best: string | null = null, n = 0;
  for (const [date, k] of count) if (k > n || (k === n && best !== null && date > best)) { best = date; n = k; }
  return best;
}

/** The dates the archive is asked for: the `keep` days before the current bulletins' first day, oldest first. */
export function archiveDates(first: string, keep = 3): string[] {
  const t = new Date(`${first}T12:00:00Z`).getTime();
  return Array.from({ length: keep }, (_, k) => new Date(t - (keep - k) * 86_400_000).toISOString().slice(0, 10));
}

/**
 * The bulletins that apply at a time: that day's archived set for a day before
 * the current bulletins start (when the archive has it), else the current
 * ones. `date` is the archived day, or null for the current bulletins.
 */
export function setAt(t: Date | null | undefined, d: AvalancheData | null = held): (BulletinSet & { date: string | null }) | null {
  if (!d) return null;
  if (t && d.archive?.size) {
    const date = localDate(t, ARCHIVE_ZONE);
    const first = firstForecastDay(d);
    const old = first && date < first ? d.archive.get(date) : undefined;
    if (old) return { ...old, date };
  }
  return { regions: d.regions, bulletins: d.bulletins, date: null };
}

/**
 * The past days at a point, as issued: for each archived day before the
 * current bulletin's first day, the day from the bulletin of the forecast
 * area that held the point on that day (its outline then, not today's).
 */
export function historyAt(lon: number, lat: number, current: Bulletin, d: AvalancheData | null = held, keep = 3): BulletinDay[] {
  if (!d?.archive?.size) return [];
  const archived = [...d.archive.keys()].map((date) => ({ date, bulletin: archivedAt(lon, lat, date, d) }));
  return pastDays(current, archived, keep);
}

/** The archived bulletin that held for a point on a calendar date ("2026-12-16"), from the forecast area that held the point that day. */
export function archivedAt(lon: number, lat: number, date: string, d: AvalancheData | null = held): Bulletin | null {
  const set = d?.archive?.get(date), region = set && regionAt(set.regions, lon, lat);
  return (region && set.bulletins.get(region.id)) ?? null;
}

/**
 * The region and bulletin at a point, from what the app holds: at a time
 * before the current bulletins start, from that day's archived set.
 */
export function bulletinAt(lon: number, lat: number, d: AvalancheData | null = held, t?: Date | null): { region: ForecastRegion; bulletin: Bulletin | null; date: string | null } | null {
  const set = setAt(t, d);
  if (!set) return null;
  const region = regionAt(set.regions, lon, lat);
  return region ? { region, bulletin: set.bulletins.get(region.id) ?? null, date: set.date } : null;
}
