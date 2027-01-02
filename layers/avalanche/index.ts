// The avalanche layer: forecast regions coloured by the danger rating for the
// cursor's day, as issued. Fills its template slots from what the app holds
// (core/avalanche); never sees a provider. Ratings, words and colours are the
// issuer's: nothing here re-scores, recolours or summarises them. There is no
// v8 design for this layer; it is built from the template's existing parts.
import {
  BANDS, DANGER_COLOURS, archivedAt, bandName, LEVELS, avalancheData, inkOn, avalancheFailed, avalancheOutside, avalanchePin, bulletinAt, dayAt, historyAt, localDate, warnedAt, plainName, ratingLabel, shownAt, titleParts,
  type Band, type BandChoice, type Bulletin, type BulletinDay, type DangerValue, type Rating,
} from '../../core/avalanche/danger';
import { bandAtHeight, bandHeightsFor, bandHeightsSource } from '../../core/avalanche/slopes';
import { pinFacingAt } from '../../core/avalanche/treeline';
import { ATES_COLOURS, ATES_CLASSES, ATES_ORDER, atesRatingAt, type AtesRating } from '../../core/avalanche/ates';
import type { RouteInUse } from '../../core/routes/weather';
import { stretches } from '../../core/routes/along';
import type { AlongChart } from '../contract';
import { dtf, formatDateTime, formatElevation, formatIssuedWeekday, formatWhen } from '../../core/units/format';
import type { Card, DetailContext, Fact, Hero, LayerSlots, PinData, Readout, Setting, WindowSummary } from '../contract';
import { stepGradient } from '../../core/color/ramp';
import { method, sources } from './method';

export const id = 'avalanche';
export const title = 'Avalanche';

/** The layer's settings (plainest form): which band colours the map, field reports and their age. */
export const SETTINGS: Setting[] = [
  {
    // By height (Kaden, Dec 15 2026): each slope in its band's colour, the region outlined in its highest.
    key: 'band', title: 'Map colour from', kind: 'segmented', default: 'slopes',
    options: [{ value: 'slopes', label: 'By height' }, { value: 'highest', label: 'Highest' }, { value: 'alp', label: 'Alpine' }, { value: 'tln', label: 'Treeline' }, { value: 'btl', label: 'Below' }],
  },
  { key: 'reports', title: 'Field reports (Mountain Information Network)', kind: 'toggle', default: true },
  // Guides' and avalanche professionals' reports, as on Avalanche Canada's map (Kaden, Dec 18 2026).
  { key: 'mcr', title: 'Conditions reports (mountain guides)', kind: 'toggle', default: true },
  // This season's fatal avalanche incidents, as on Avalanche Canada's map (Kaden, Dec 18 2026).
  { key: 'incidents', title: 'Fatal incidents (this season)', kind: 'toggle', default: true },
  {
    key: 'age', title: 'Reports from the last', kind: 'segmented', default: '7',
    options: [{ value: '7', label: '7 days' }, { value: '14', label: '14 days' }, { value: '30', label: '30 days' }],
  },
  // Avalanche Canada's ATES areas (also the round button beside the map while this layer is shown).
  { key: 'ates', title: 'Terrain complexity (ATES)', kind: 'toggle', default: false },
];

export const bandChoice = (s: Record<string, string | boolean>): BandChoice => {
  const v = s.band;
  return v === 'alp' || v === 'tln' || v === 'btl' ? v : 'highest';
};

/** The legend: the scale's five levels in their colours, then the seasonal and empty states. */
export function legend(doc: Document): HTMLElement {
  const el = doc.createElement('div');
  el.className = 'legend legend-danger';
  el.setAttribute('aria-label', 'Avalanche danger: 1 Low, 2 Moderate, 3 Considerable, 4 High, 5 Extreme; Early season or Spring; No rating; no forecast');
  const item = (value: DangerValue | 'none', text: string, name: string) => {
    const s = doc.createElement('span');
    s.className = 'legend-item';
    s.title = name;
    const sw = doc.createElement('span');
    sw.className = 'danger-swatch';
    if (value === 'none') sw.dataset.none = 'true';
    else sw.style.background = DANGER_COLOURS[value];
    const t = doc.createElement('span');
    t.textContent = text;
    s.append(sw, t);
    return s;
  };
  // The five levels side by side, each with its number on its colour.
  const levels = doc.createElement('span');
  levels.className = 'danger-levels';
  for (const v of Object.keys(LEVELS) as DangerValue[]) {
    const s = doc.createElement('span');
    s.title = v;
    s.textContent = String(LEVELS[v]);
    s.style.background = DANGER_COLOURS[v];
    s.style.color = inkOn(v);
    levels.append(s);
  }
  el.append(levels, item('earlyseason', 'Early season', 'Early season or Spring'), item('norating', 'No rating', 'No rating'), item('none', 'None', 'No forecast'));
  return el;
}

/** The region and bulletin at the pin: the current ones, or with a time before them, that day's as archived. */
const at = (t?: Date | null) => {
  const p = avalanchePin();
  return p ? bulletinAt(p.lon, p.lat, undefined, t) : null;
};
/** The past days at the pin, as issued then (each from the forecast area that held the pin that day). */
const pastHere = (b: Bulletin): BulletinDay[] => {
  const p = avalanchePin();
  return p ? historyAt(p.lon, p.lat, b) : [];
};

/**
 * The bulletin a day's ratings come from: a past day's is the one issued for
 * it, not the newest (in the evening today's ratings are yesterday's bulletin,
 * the newest one starts tomorrow).
 */
function issuedFor(b: Bulletin, t: Date): Bulletin {
  const p = avalanchePin(), d = dayAt(b, t, pastHere(b));
  return (p && d.kind === 'day' && d.index < 0 && archivedAt(p.lon, p.lat, d.day.date)) || b;
}

/** The readout at the pin: the region's rating for the cursor's day, with the band it comes from. */
export function readout(t: Date | null, s: Record<string, string | boolean>): Readout {
  const data = avalancheData();
  if (!data) return { value: avalancheOutside() ? 'No avalanche forecast here' : avalancheFailed() ? 'Avalanche Canada unavailable' : '…' };
  const here = at();
  if (!here) return { value: 'No avalanche forecast here' };
  if (!here.bulletin || !t) return { value: 'No forecast', note: 'for this region' };
  const shown = shownAt(here.bulletin, t, bandChoice(s), pastHere(here.bulletin));
  if (!shown) return { value: 'No forecast', note: 'for this day' };
  // A band named only when the rating belongs to one (a seasonal bulletin covers all three).
  return { value: ratingLabel(shown.rating), short: plainName(shown.rating), note: shown.band ? bandName(here.bulletin, shown.band) : undefined, color: DANGER_COLOURS[shown.rating.value] };
}

/** Day blocks across the window: three rows (alpine on top), each day in its issued colour; days with no forecast left empty. */
export function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, start: Date, end: Date): void {
  ctx.clearRect(0, 0, w, h);
  const css = (n: string) => getComputedStyle(ctx.canvas).getPropertyValue(n).trim();
  const here = at();
  const b = here?.bulletin ?? null;
  const span = end.getTime() - start.getTime();
  const x = (t: number) => ((t - start.getTime()) / span) * w;
  const top = 4, gap = 2;
  const rowH = (h - top - gap * 2) / 3;
  let drawn = 0;
  if (b) {
    // Walk the window hour by hour; each run of hours on one issued day is one block.
    const H = 3_600_000;
    let from = start.getTime();
    let key = '';
    const flush = (until: number) => {
      if (!key) return;
      const d = dayAt(b, new Date(from), pastHere(b));
      if (d.kind === 'none') return;
      for (const [k, band] of BANDS.entries()) {
        const r: Rating = d.kind === 'day' ? d.day.ratings[band] : d.rating;
        ctx.fillStyle = DANGER_COLOURS[r.value];
        ctx.fillRect(x(from) + 1, top + k * (rowH + gap), Math.max(1, x(until) - x(from) - 2), rowH);
      }
      drawn++;
    };
    for (let t = start.getTime(); t <= end.getTime(); t += H) {
      const k = localDate(new Date(t), b.timeZone);
      if (k !== key) { flush(t); key = k; from = t; }
    }
    flush(end.getTime());
  }
  ctx.font = `500 11px ${getComputedStyle(ctx.canvas).fontFamily}`;
  ctx.textBaseline = 'middle';
  if (!drawn) {
    ctx.fillStyle = css('--ink-2');
    ctx.font = `500 12px ${getComputedStyle(ctx.canvas).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.fillText(!avalancheData() ? (avalancheOutside() ? 'No avalanche forecast here' : 'Loading the avalanche forecast…') : here ? 'No forecast for these days' : 'No avalanche forecast at the pin', w / 4, h / 2);
    return;
  }
  // Band names at the left edge, on a small plate so they read on any colour.
  ctx.textAlign = 'left';
  for (const [k, band] of BANDS.entries()) {
    const text = band === 'alp' ? 'ALP' : band === 'tln' ? 'TL' : 'BTL';
    const y = top + k * (rowH + gap) + rowH / 2;
    const tw = ctx.measureText(text).width + 8;
    ctx.fillStyle = css('--sheet');
    ctx.beginPath(); ctx.roundRect(4, y - 7, tw, 14, 3); ctx.fill();
    ctx.fillStyle = css('--ink-2');
    ctx.fillText(text, 8, y);
  }
}

/** Summary: the region and what applies at the cursor. */
export function summary(cursor: Date, s: Record<string, string | boolean>): WindowSummary {
  const data = avalancheData();
  if (!data) return { kind: 'whole', lines: [avalancheFailed() ? 'Avalanche Canada could not be reached' : '…'], label: '' };
  const here = at();
  if (!here) return { kind: 'whole', lines: ['No avalanche forecast at the pin'], label: 'Avalanche Canada' };
  const b = here.bulletin;
  if (!b) return { kind: 'whole', lines: ['No forecast for this region'], label: 'Avalanche Canada' };
  const shown = shownAt(b, cursor, bandChoice(s), pastHere(b));
  return {
    kind: 'whole',
    lines: [shown ? ratingLabel(shown.rating) : 'No forecast for this day', `Issued ${formatDateTime(issuedFor(b, cursor).issued, b.timeZone)}`],
    label: b.owner,
  };
}


/**
 * The danger table: a row per band, the past three days as issued then
 * (dimmed), then the bulletin's days, the cursor's day outlined (Kaden, Dec 15
 * 2026, Round 9). Colours and words as issued.
 */
function dangerTable(b: NonNullable<ReturnType<typeof bulletinAt>>['bulletin'], current: string | null): Card | null {
  if (!b || !b.days.length) return null;
  const cell = (r: Rating) => {
    const n = LEVELS[r.value];
    return { text: n === undefined ? '–' : String(n), name: plainName(r), color: DANGER_COLOURS[r.value], ink: inkOn(r.value) };
  };
  const past = pastHere(b);
  const all = [...past.map((x) => ({ day: x, past: true })), ...b.days.map((x) => ({ day: x, past: false }))];
  const firstForecast = past.length;
  return {
    kind: 'danger-table', title: 'Danger by elevation', meta: 'as issued',
    days: all.map((x, k) => ({ label: weekdayOf(x.day.date), current: current === null ? k === firstForecast : x.day.date === current, past: x.past, at: dayTime(x.day.date, b.timeZone), from: new Date(dayTime(x.day.date, b.timeZone, new Date(0)).getTime() - 12 * 3_600_000) })),
    rows: BANDS.map((k) => ({ band: bandName(b, k), cells: all.map((x) => cell(x.day.ratings[k])) })),
  };
}

/** Where a tap on a day moves the time: now for today, else midday of that day in the bulletin's time zone. */
function dayTime(date: string, timeZone: string, now = new Date()): Date {
  if (localDate(now, timeZone) === date) return now;
  // Midday UTC, moved by the zone's offset at that moment, is midday local (to within an hour across a clock change).
  const utcNoon = new Date(`${date}T12:00:00Z`);
  const clock = (zone: string) => new Date(dtf('en-US', zone, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).format(utcNoon));
  const local = clock(timeZone), asUtc = clock('UTC');
  return new Date(utcNoon.getTime() + (asUtc.getTime() - local.getTime()));
}

/** "Wed" for "2026-12-16" (the calendar date's own weekday). */
const weekdayOf = (date: string) => dtf('en-CA', 'UTC', { weekday: 'short' }).format(new Date(`${date}T12:00:00Z`)).replace('.', '');

/** The band the pin stands in, from its ground height and the band heights (the issuer's where published, else where the trees stop on a slope facing the pin's way); null until the height is known. */
function pinBand(pin: PinData): Band | null {
  const p = avalanchePin();
  if (!p || pin.elevation === null || !Number.isFinite(pin.elevation)) return null;
  return bandAtHeight(bandHeightsFor(at()?.bulletin, p.lat, p.lon, pinFacingAt(p.lon, p.lat)), pin.elevation);
}

/** The rating at the pin for the cursor's day: at its band when the pin's height is known, else as the map setting picks. */
function atPin(pin: PinData, t: Date | null, s: Record<string, string | boolean>): { rating: Rating; band: Band | null } | null {
  const here = at();
  if (!here?.bulletin || !t) return null;
  const d = dayAt(here.bulletin, t, pastHere(here.bulletin));
  if (d.kind === 'none') return null;
  const band = pinBand(pin);
  if (d.kind === 'seasonal') return { rating: d.rating, band };
  if (band) return { rating: d.day.ratings[band], band };
  return shownAt(here.bulletin, t, bandChoice(s), pastHere(here.bulletin));
}

/** The card's big number: the rating for the cursor's day at the pin's band, its name in the chip. */
export function hero(pin: PinData, t: Date | null, s: Record<string, string | boolean>): Hero | null {
  const shown = atPin(pin, t, s);
  if (!shown) return null;
  const n = LEVELS[shown.rating.value];
  const b = at()?.bulletin;
  const d = b && t ? dayAt(b, t, pastHere(b)) : null;
  const of = (r: Rating) => ({ text: LEVELS[r.value] === undefined ? '–' : String(LEVELS[r.value]), color: DANGER_COLOURS[r.value], ink: inkOn(r.value) });
  const mountain = d?.kind === 'day' ? BANDS.map((k) => of(d.day.ratings[k])) : d?.kind === 'seasonal' ? BANDS.map(() => of(d.rating)) : undefined;
  return { value: n === undefined ? plainName(shown.rating) : String(n), unit: '', chip: { text: plainName(shown.rating), color: DANGER_COLOURS[shown.rating.value] }, mountain };
}

/** Beside the big number: the band the pin is in, and the problems as issued. */
export function facts(pin: PinData): Fact[] {
  // The problems of the bulletin for the cursor's day (a past day's as issued then).
  const b = at(currentCursor())?.bulletin ?? at()?.bulletin;
  if (!b) return [];
  const band = pinBand(pin);
  return [
    { label: 'Your band', value: band ? bandName(b, band) : '–' },
    { label: 'Problems', value: b.problems.length ? b.problems.map((x) => x.name).join(', ') : b.detailed === false ? (at(currentCursor())?.date ? 'In the full bulletin' : '…') : 'None listed' },
  ];
}

/** Card down (Round 5): the mountain and the danger table, with who issued it and until when. */
export function peek(ctx: DetailContext): Card | null {
  const b = at()?.bulletin;
  if (!b) return null;
  const d = dayAt(b, ctx.cursor, pastHere(b));
  const table = dangerTable(b, d.kind === 'day' ? d.day.date : null);
  if (!table || table.kind !== 'danger-table') return null;
  const from = issuedFor(b, ctx.cursor);
  return { ...table, title: '', meta: undefined, hint: pastHere(b).length ? 'tap a day for its bulletin' : undefined, note: `${from.owner} · issued ${formatDateTime(from.issued, from.timeZone)} · valid to ${formatDateTime(from.validUntil, from.timeZone)}` };
}

/**
 * Card up (Round 5, Kaden, Dec 15 2026): below the danger table of card down,
 * the region's forecast as Avalanche Canada lays it out: highlights, each
 * problem's four questions, terrain and travel advice, confidence, the
 * summaries and the full bulletin. All as issued.
 */
export function details(ctx: DetailContext): Card[] {
  const data = avalancheData();
  if (!data && avalancheOutside()) return [{ kind: 'status', icon: 'info', text: 'No avalanche forecast here', note: 'Avalanche Canada forecasts the mountain regions of Canada, and the US avalanche centres those of the US.' }];
  if (!data) return [{ kind: 'status', icon: 'info', text: avalancheFailed() ? 'The avalanche forecasts could not be reached' : 'Loading the avalanche forecast…' }];
  const here = at();
  if (!here) return [{ kind: 'status', icon: 'info', text: 'No avalanche forecast at the pin', note: 'Avalanche Canada and its partners, and the US avalanche centres, forecast the mountain regions outlined on the map.' }];
  // A day before the current bulletins: that day's bulletin, as archived, for the whole report (Kaden, Dec 18 2026).
  const then = at(ctx.cursor);
  const archived = then?.date && then.bulletin ? then.bulletin : null;
  const b = archived ?? here.bulletin;
  if (!b) return [{ kind: 'status', icon: 'info', text: 'No forecast for this region' }];
  const d = dayAt(b, ctx.cursor, archived ? [] : pastHere(b));
  const cards: Card[] = [];
  const { short } = titleParts(b.title);
  if (d.kind === 'none') {
    cards.push({ kind: 'status', icon: 'info', text: `No rating for ${formatIssuedWeekday(localDate(ctx.cursor, b.timeZone))}`, note: `${b.owner}’s bulletin for ${short} covers ${b.days.map((x) => x.label).join(', ')}.` });
  }
  if (d.kind === 'seasonal') cards.push({ kind: 'status', icon: 'info', text: `${d.rating.display}: this rating applies while the bulletin is valid` });
  if (archived) cards.push({ kind: 'status', icon: 'info', text: `${formatIssuedWeekday(localDate(ctx.cursor, b.timeZone))}: the bulletin as issued ${formatDateTime(b.issued, b.timeZone)}`, note: `${isUs(b) ? `${b.owner}’s forecast for that day, through avalanche.org` : 'From Avalanche Canada’s archive'}. Drag the time forward for the current bulletin.` });
  else if (d.kind === 'day' && d.index < 0) cards.push({ kind: 'status', icon: 'info', text: `${formatIssuedWeekday(d.day.date)}: ratings as issued that day`, note: 'The problems and advice below are from the current bulletin.' });
  if (!archived && b.validUntil < ctx.now) cards.push({ kind: 'status', icon: 'info', text: `Expired ${formatDateTime(b.validUntil, b.timeZone)}`, note: `The newest bulletin ${b.owner} has published for this region.` });
  // A Special Public Avalanche Warning over the pin: said first, with Avalanche Canada's own page for its words (Dec 18, 2026).
  const pin = avalanchePin();
  if (pin && warnedAt(pin.lon, pin.lat, ctx.cursor)) {
    const until = avalancheData()?.warnings?.expiry;
    cards.unshift({ kind: 'link', text: 'Read the warning ↗', href: 'https://avalanche.ca/spaw', note: `Special Public Avalanche Warning in effect here${until ? ` until ${formatDateTime(until, b.timeZone)}` : ''} · Avalanche Canada` });
  }
  if (b.highlights.trim()) cards.push({ kind: 'issued', title: 'Highlights', meta: short, html: b.highlights });
  b.problems.forEach((p, k) => cards.push({ kind: 'avy-problem', number: k + 1, name: p.name, elevations: p.elevations, aspects: p.aspects, slopes: p.slopes, likelihood: p.likelihood, size: p.size, html: p.html, ...(p.likelihoodScale ? { likelihoodScale: p.likelihoodScale } : {}), ...(p.sizeScale ? { sizeScale: p.sizeScale } : {}) }));
  // A US bulletin read from the centre's list only: its problems come with the full forecast, or are on the centre's page.
  if (b.detailed === false) {
    cards.push(archived
      ? { kind: 'status', icon: 'info', text: 'This day’s avalanche problems are on the centre’s page', note: 'Open the full bulletin below' }
      : { kind: 'status', icon: 'info', text: 'Loading the avalanche problems…' });
  }
  if (b.travelAdvice.length) cards.push({ kind: 'issued', title: 'Terrain and travel advice', items: b.travelAdvice });
  if (b.confidence) cards.push({ kind: 'issued', title: 'Confidence', meta: b.confidence.display, items: b.confidence.statements });
  for (const x of b.summaries) cards.push({ kind: 'issued', title: x.title, html: x.html, folded: true });
  for (const n of b.notifications) cards.push({ kind: 'issued', title: 'Notice', html: n });
  // US field reports (Kaden, Dec 18 2026): avalanche.org's observations service refuses other sites, so the centre's own page is linked.
  if (b.reportsUrl) {
    const page = /observation/i.test(b.reportsUrl);
    cards.push({ kind: 'link', text: page ? `Field reports on ${hostOf(b.reportsUrl)} ↗` : `Field reports: ${hostOf(b.reportsUrl)} ↗`, href: b.reportsUrl, note: page ? `${b.owner}’s observations from the field` : `${b.owner}’s own site, where its observations from the field are posted` });
  }
  cards.push({ kind: 'link', text: 'Full bulletin ↗', href: b.url, note: `${b.owner}${b.forecaster && b.forecaster !== b.owner ? ` · ${b.forecaster}` : ''} · ${formatDateTime(b.issued, b.timeZone)}` });
  const p = avalanchePin();
  if (p && b.bandHeights) {
    const h = b.bandHeights;
    const ft = (m: number) => formatElevation(m);
    cards.push({ kind: 'status', icon: 'info', text: `Bands on the map, as ${b.owner} publishes them for ${short}: ${BANDS.slice().reverse().map((k) => `${bandName(b, k).toLowerCase()} ${ft(h[k][0])} to ${ft(h[k][1])}`).join(', ')}` });
  } else if (p) {
    const trees = bandHeightsSource(b, p.lat, p.lon) === 'trees';
    const h = bandHeightsFor(b, p.lat, p.lon, pinFacingAt(p.lon, p.lat));
    cards.push({
      kind: 'status', icon: 'info',
      text: `Bands ${trees ? 'here' : 'on the map'}: below treeline under ${formatElevation(Math.round(h.treeline / 10) * 10)}, alpine above ${formatElevation(Math.round(h.alpine / 10) * 10)}`,
      note: trees
        ? 'Estimated from where the trees stop here (satellite tree cover)'
        : 'Estimated from the usual treeline in this part of BC',
    });
  }
  return cards;
}

/** A US centre's bulletin (avalanche.org's zones carry the "us-" prefix). */
const isUs = (b: Bulletin) => b.areaId.startsWith('us-');
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

export function footer(): string[] {
  const data = avalancheData();
  if (!data) return [];
  return [`${data.source} · fetched ${formatWhen(data.fetchedAt, new Date())}`];
}

export function settingsNote(): string {
  return 'Ratings and words are the issuer’s, as issued: Avalanche Canada’s in Canada, and in the US each avalanche centre’s, through avalanche.org (the National Avalanche Center). Both use the North American danger scale, drawn in Avalanche Canada’s colours. US centres that publish heights for their bands (upper, middle, lower elevations) have those used there; where a centre publishes none, the bands come from the trees, as in Canada. "By height" paints each slope in the colour of its band (below treeline, treeline, alpine) from zoom 8 and outlines each region in the colour of its highest band; zoomed out, regions are filled whole. A dark dashed line labelled “Special avalanche warning” marks the area of a Special Public Avalanche Warning while one is in effect; it is not a danger rating. Avalanche Canada gives the bands no set heights: it defines them by trees. So in Canada the heights used (for the map and for the pin’s band) are where the forest thins out and where the trees stop, worked out ahead of time from satellite tree cover (ESA WorldCover) and the map’s ground heights, around each place and for each way a slope faces; they are approximate, and stay the same all winter. "Highest" colours each region by the highest of its three bands, as Avalanche Canada’s own map does. Online only. Terrain complexity shows Avalanche Canada’s ATES areas as published: simple (green), challenging (blue) and complex (black) terrain, access routes and points of interest, from zoom 10; an area seen once is kept on the phone. Ratings describe the terrain, not the day’s danger.';
}

/**
 * Along the route (Kaden, Dec 15 2026, Round 9): for each stretch, the rating
 * as issued for the band it lies in (from its height and the band heights
 * there) on the day the walker is there, and the ATES rating of the terrain
 * where Avalanche Canada publishes one. Nothing re-scored.
 */
function along(route: RouteInUse): AlongChart | null {
  const bars: AlongChart['bars'] = [];
  const levels: number[] = [];
  const spans: NonNullable<AlongChart['spans']> = [];
  const cells: NonNullable<AlongChart['row']>['cells'] = [];
  for (const x of stretches(route)) {
    const mid = x.points[Math.floor(x.points.length / 2)]!;
    const here = bulletinAt(mid.lng, mid.lat);
    const band = bandAtHeight(bandHeightsFor(here?.bulletin, mid.lat, mid.lng), mid.e);
    const d = here?.bulletin ? dayAt(here.bulletin, mid.t, pastHere(here.bulletin)) : null;
    const r: Rating | null = d?.kind === 'day' ? d.day.ratings[band] : d?.kind === 'seasonal' ? d.rating : null;
    const n = r ? LEVELS[r.value] : undefined;
    if (n !== undefined) levels.push(n);
    if (r) bars.push({ from: x.from, to: x.to, label: '', inside: n === undefined ? '–' : String(n), ink: inkOn(r.value), color: DANGER_COLOURS[r.value] });
    const last = spans.at(-1);
    const name = bandName(here?.bulletin, band);
    if (last && last.label === name) last.to = x.to; else spans.push({ from: x.from, to: x.to, label: name });
    let ates: AtesRating | null = null;
    for (const p of x.points) {
      const a = atesRatingAt(p.lng, p.lat);
      if (a && (!ates || ATES_ORDER.indexOf(a) > ATES_ORDER.indexOf(ates))) ates = a;
    }
    if (ates) cells.push({ from: x.from, to: x.to, color: ATES_COLOURS[ates], name: ATES_CLASSES[ates].name });
  }
  if (!bars.length) return null;
  return {
    value: levels.length ? `danger ${Math.min(...levels)} to ${Math.max(...levels)}` : 'no rating',
    bars, spans,
    row: { label: 'Terrain (ATES), as published', cells },
    caption: 'The rating as issued for its band, the day you are there',
  };
}

export const avalanche: LayerSlots = {
  method,
  methodSources: sources,
  id,
  ownData: true,
  // Back to the start of the third archived day, whatever the hour (Kaden, Dec 18 2026: past days can be picked).
  pastHours: 4 * 24,
  title,
  menu: { group: 'snow', place: 2 },
  swatches: (['low', 'moderate', 'considerable', 'high', 'extreme'] as DangerValue[]).map((v) => DANGER_COLOURS[v]),
  pinNeeds: [],
  // Online only until Avalanche Canada's terms on keeping bulletins are confirmed.
  saveNeeds: [],
  chartLabel: 'Avalanche danger for each issued day across the window: alpine, treeline and below treeline.',
  legend,
  scale: () => ({ bars: [stepGradient(Object.keys(LEVELS).map((v) => DANGER_COLOURS[v as DangerValue]))], low: 'Low', high: 'Extreme' }),
  readout: (_pin, _i, s) => readout(currentCursor(), s),
  hero: (pin, _i, s) => hero(pin, currentCursor(), s),
  facts: (pin) => facts(pin),
  peek,
  along: (_pin, route) => along(route),
  daily: true,
  summary: (_pin, _start, cursor, _end, s) => summary(cursor, s),
  drawChart: (ctx, w, h, _pin, start, end) => drawChart(ctx, w, h, start, end),
  details,
  inView: () => null,
  footer: () => footer(),
  settings: SETTINGS,
  get settingsNote() { return settingsNote(); },
};

/** The cursor's time, set by the app (the layer needs no weather series, so it does not wait for one). */
let cursorTime: Date | null = null;
export function setAvalancheCursor(t: Date | null): void { cursorTime = t; }
const currentCursor = () => cursorTime;

