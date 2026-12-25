// The routes part of the app: the Find page's hikes on the map, a trip's page,
// the Trips page, and drawing a route of one's own. Find lists every named hike
// near the middle of the map; a hike opens its page, where its heights are read
// from the map's terrain and its day is worked out from the forecast over its
// high point. A trip keeps its own day, start and pace; the app's one time
// cursor follows the dot on the trip's day.
import type { Map as MapLibreMap, MapMouseEvent, MapTouchEvent } from 'maplibre-gl';
import './routes.css';
import { onScreen } from '../map/on-screen';
import type { TimeCursor } from '../../core/time/cursor';
import { dayStart } from '../../core/time/window';
import { sunDay } from '../../core/sun/astro';
import { mercX, mercY, metresPerPoint } from '../../core/geo/mercator';
import { directionTo, type Spot } from '../../core/geo/route-view';
import { addedAtEnd, cutTo, insertedAt, isClosed, lineOf, moved, removed, spotOn, stopsAlong, type Join, type Stops } from '../../core/routes/edit';
import { closestOn, lineLength, metres, wayAlong, wayBack, type LngLat } from '../../core/routes/join';
import { ACTIVITIES, ANY, isAny, listTrails, parsePlaces, parseStarts, parseTrails, tripMetres, type ActivityFilter, type Range, type TrailEntry, type TrailsFile } from '../../core/routes/list';
import { hoursAlong, keyPoints, LAKE_NEAR_M, POINT_KINDS, POINTS_ON, ROUTE_STEP_M, routeSamples, shapeOf, LOOP_M, streamCrossings, totals, type Place, type PointKind, type Sample, type Shape } from '../../core/routes/route';
import { lightAlong, lightPlaces, type LightAlong } from '../../core/routes/light';
import { checksFor } from '../../core/routes/checks';
import { highPoint, lightLeft, sampleAt, tripDay, type Walk } from '../../core/routes/day';
import { formatCalendarDay, formatDegrees, formatDistance, formatDuration, formatElevation, formatIsoDay, formatSpeed } from '../../core/units/format';
import { elevationMosaic, type Mosaic } from '../map/elevation';
import type { Theme } from '../theme/tokens';
import { doneOnes, emptyBook, hikeNumbers, isDay, MAX_FILE_BYTES, MAX_HIKES, MAX_NAME, MAX_NOTE, bookText, merged, nextTrip, NotKept, readBook, savedOnes, walked, withHike, withoutHike, type HikeBook, type SavedHike, type TripPlan } from '../../core/routes/saved';
import { setRouteInUse, stepAt } from '../../core/routes/weather';
import type { PointSeries } from '../../core/vocabulary';
import { surroundingsAlong } from '../sun/surroundings';
import { el } from '../shell/dom';
import { openMethod } from '../shell/method';
import type { SheetState } from '../shell/sheet';
import { routes as routesLayer } from '../../layers/routes';
import { tempColour, windColour } from './day-chart';
import { drawDrawing } from './draw-view';
import { hikePins, type PinHike } from './find-map';
import { drawFind } from './find-view';
import { openFilters, rangeText, SLIDERS, type FilterWindow } from './filter-window';
import { courseFile, courseFileName } from '../../core/routes/garmin';
import { changeHikes, download, handOver, loadHikes, Unreadable } from './hike-store';
import { fineHeights } from './ground';
import { routeMap } from './map-line';
import { button, SHAPE_LABEL } from './parts';
import { followTrail, placesIn, streamsIn, trailUnder } from './pick';
import { say } from './said';
import { drawTrip } from './trip-page';
import { drawTrips } from './trips-view';
import type { DangerAt, DayView, DrawView, FilterView, FindView, HikeCard, HikeId, MineView, PageCalls, PageView, TripRoute, TripRow, TripsView, TripView, ValueTag } from './views';

/** "How it's calculated", the same page from Find, Trips and a trip. */
const HOW = { ...routesLayer, title: 'Hikes and trips' };

/** Ground height at a point from a terrain mosaic (rows north to south, Web Mercator), read between its pixels. */
function heightsFrom(m: Mosaic): (lng: number, lat: number) => number {
  const [x0, y0, x1, y1] = m.merc;
  return (lng, lat) => {
    const fx = ((mercX(lng) - x0) / (x1 - x0)) * m.width - 0.5;
    const fy = ((mercY(lat) - y0) / (y1 - y0)) * m.height - 0.5;
    const ix = Math.max(0, Math.min(m.width - 2, Math.floor(fx))), iy = Math.max(0, Math.min(m.height - 2, Math.floor(fy)));
    const u = Math.max(0, Math.min(1, fx - ix)), v = Math.max(0, Math.min(1, fy - iy));
    const at = (x: number, y: number) => m.data[y * m.width + x]!;
    return (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v;
  };
}

function boxOf(line: readonly LngLat[], padDeg = 0): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of line) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return [w - padDeg, s - padDeg, e + padDeg, n + padDeg];
}

/**
 * A line's heights from the terrain: zoom 12 (a height about every 12 m) for a
 * route on its card, until its finest ones are in (ground.ts), and zoom 11 for the list's estimates, which needs a
 * quarter of the terrain for each trail.
 */
async function heightsFor(line: readonly LngLat[], zoom = 12) {
  return heightsFrom(await elevationMosaic(boxOf(line, 0.002), zoom));
}

/** What a hike to a place is called. */
const PLACE_HIKE: Record<NonNullable<TrailEntry['place']>, string> = { peak: 'Hike to a peak', lake: 'Hike to a lake', hut: 'Hike to a hut', camp: 'Hike to a camp' };

/**
 * Heights are read for this many of the closest trails in the list, one at a
 * time. It was 30 at zoom 12 until Dec 13: with the hikes (long, so many
 * terrain pieces each) that held hundreds of megabytes at once, more than an
 * iPhone gives a web app, and it stopped the app from opening (Kaden, Dec 13).
 */
const MEASURED = 12;
const LIST_ZOOM = 11;
/** A trail's end this close to a logical start is one. */
const START_M = 250;
/** What a drawn route is called. */
const OWN_NAME = 'Your route';
/** A finger this close to a route's point takes hold of it, in screen pixels: half the smallest touch target. */
const GRAB_PX = 22;
/** A tap this close to the route's line is on it, in screen pixels. */
const ON_LINE_PX = 16;
/** A finger that moved less than this was a tap (the map's own limit for a click). */
const DRAG_PX = 3;
/** An end put this close to the route's own line is on it: a listed trail's line is simplified to 3 m (8 m until Dec 23 2026, and in hikes saved before). */
const ON_ROUTE_M = 15;

const HOUR = 3_600_000;
/** A trip leaves at 8 in the morning until another time is set; − and + move it by a quarter of an hour. */
const LEAVE = 8 * 60;
const LEAVE_STEP = 15;
/** Day cards shown while no forecast has come to say how many days it reaches. */
const DAYS_WAITING = 7;
/** Room round a route or a set of hikes in the free part of the map, in points: labels and pins stand above their places. */
const AROUND = { x: 44, top: 46, bottom: 26 };
/** Find opens no closer than this, so more than one valley's hikes are in view. */
const FIND_ZOOM = 10.6;
/** The map shows a pin per trip from this zoom out. */
const TRIPS_FROM = 9.5;

export type Tab = 'find' | 'trips';
/** What the routes part shows: Find or Trips, a trip's page, the drawing card, or nothing on the map. */
export type Page = 'map' | Tab | 'trip' | 'draw';

/** Looks at places from a direction: into the free part of the screen, leaning by this share of the zoom's own lean. */
export type LookAt = (points: Spot[], look: { bearing: number; lean: number; around: typeof AROUND; from: number; to: number }) => void;

export interface Routes {
  /** A tap on the map: true when a hike, a trail or a drawn point took it (the pin stays). */
  tapped(point: { x: number; y: number }, target: EventTarget | null): boolean;
  addLayers(before: string | undefined, theme: Theme): void;
  recolour(theme: Theme): void;
  /** Opens Find or Trips; asked again while it is showing, back to its list. */
  open(tab: Tab): void;
  /** The map shows: the open trip's line stays under the weather. */
  leave(): void;
  /** Draw the page again (time zone, units). */
  redraw(): void;
  /** Data arrived that the page may show. */
  dataCame(): void;
}

interface Measured { up: number; hours: number }

export function setupRoutes(opts: {
  map: MapLibreMap; cursor: TimeCursor; card: HTMLElement; more: HTMLElement;
  /** On while Find or Trips is shown. */
  active: () => boolean;
  /** The page changed: how the card stands on it. */
  onPage: (page: Page, sheet: SheetState | null) => void;
  sheet: () => SheetState;
  onCardSize: () => void;
  lookAt: LookAt;
  /** Goes to the map, Find or Trips. */
  goTo: (tab: 'map' | Tab) => void;
  /** To the map with its weather, under the open trip. */
  toWeather: () => void;
  points: () => Record<string, string | boolean>; setPoints: (on: Record<string, boolean>) => void;
  /** Puts the app's pin on the trip's high point, where its forecast is read. */
  pinTo: (at: { lng: number; lat: number; name: string }) => void;
  /** The forecast at the pin (null until it is in), the model's ground there, and why there is none. */
  weather: () => { series: PointSeries; ground: number } | null;
  waiting: () => string;
  /** The forecast at another place, for the next trip's picture; null when it does not come. */
  weatherAt: (lng: number, lat: number, height: number) => Promise<{ series: PointSeries; ground: number } | null>;
  /** Avalanche danger at a place as issued, by height and time; null where nobody rates it. */
  danger: (lng: number, lat: number) => { at: DangerAt; note: (height: number) => string } | null;
  /** The UV index on the trip: asks for it, and reads what is in. */
  uv: { read: () => void; at: (t: Date, height: number) => number | null };
  /** Weather alerts in force at the pin, in words; null for none. */
  alerts: () => string | null;
}): Routes {
  const { map, cursor, card, more } = opts;
  const line = routeMap(map);
  const pins = hikePins(map);
  let mode: 'browse' | 'busy' | 'failed' | 'route' | 'draw' = 'browse';
  /** The page a trip was opened from, and goes back to. */
  let home: Tab = 'find';
  /** What a route was made from, so its shape can be changed (Kaden, Dec 13): the way out, as picked or drawn. */
  interface Base { name: string; line: LngLat[]; places: Place[]; asDrawn: boolean; via: string; fromStart: boolean; /** The points it was drawn or edited with. */ stops?: Stops; edited?: boolean; /** The saved hike it came from. */ hike?: string }
  type Route = TripRoute & { line: LngLat[]; places: Place[]; turn: number; base: Base; /** Changed since it was saved. */ changed: boolean };
  let route: Route | null = null;
  /** When the open trip is walked, and where the dot is on it (hours from the start; null for its high point). */
  let plan: TripPlan = { day: '', start: LEAVE, pace: 'moderate' };
  let dot: number | null = null;
  /** The open trip stays on the map until it is taken off there. */
  let onMap = false;
  /** Where Find was before a hike was opened, to come back to. */
  let before: { center: [number, number]; zoom: number; bearing: number; pitch: number; sheet: SheetState } | null = null;
  /** Why the shape asked for could not be made, shown on the card until the next route. */
  let shapeNote = '';
  let busyName = '';
  let failedText = '';
  let seq = 0;
  /** The kinds of point the card marks: each kind's saved choice, or its default. */
  const shownPoints = (): Set<PointKind> => {
    const saved = opts.points();
    return new Set(POINT_KINDS.filter((k) => (typeof saved[k] === 'boolean' ? saved[k] : POINTS_ON.includes(k))));
  };

  let trails: TrailEntry[] | null = null;
  /** Named places from the trails file: key points are named even where the map has not loaded its places. */
  let filePlaces: Place[] = [];
  /** Logical starts from the trails file (car parks, trailheads, lodges, ski areas, campsites, trail ends at roads). */
  let fileStarts: LngLat[] = [];
  let trailsFailed = false;
  const browse = { query: '', activity: 'any' as ActivityFilter, length: ANY as Range, gain: ANY as Range };
  let chosen: number | null = null;
  let filters: FilterWindow | null = null;
  const measured = new Map<number, Measured>();
  const queue: TrailEntry[] = [];
  let measuring = false;

  // My hikes (Kaden, Dec 22 2026): saved for later, and done. Kept on this phone only (hike-store.ts).
  let book: HikeBook = emptyBook();
  /** Hikes in the file that could not be read. */
  let skipped = 0;
  let bookState: 'no' | 'reading' | 'ready' | 'failed' = 'no';
  /** What came of the last file for Garmin, on the trip page. */
  let garminSaid = '';
  const my = { busy: false, message: '', removed: null as SavedHike | null, problem: '' };
  const numbers = new Map<string, { at: number; n: ReturnType<typeof hikeNumbers> }>();

  // Drawing, and editing a route already made (Kaden, Dec 22 2026): the same points and card, but its points can
  // also be dragged, picked and taken away. `edit` is the route being changed, with its line as it was.
  const none = (): Stops => ({ points: [], legs: [] });
  const draw = { follow: true, stops: none(), past: [] as Stops[], picked: null as number | null, edit: null as { route: Route; line: LngLat[] } | null, note: '', stats: null as Measured & { m: number; down: number } | null, reading: false };
  let drawSeq = 0;

  /**
   * Reads the list of trails once. Every redraw asks for it until it arrives;
   * before Dec 13 each ask started another read of the whole file, so a phone
   * busy drawing the map read and parsed it many times over (Kaden, Dec 13:
   * the app stuck on "Reading the trails…"). A read that takes over 30 s gives up.
   */
  let reading: Promise<void> | null = null;
  function loadTrails() {
    reading ??= readTrails();
    return reading;
  }
  async function readTrails() {
    try {
      const r = await fetch(new URL('places/trails.json', document.baseURI).href, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error(String(r.status));
      const file = await r.json() as TrailsFile;
      trails = parseTrails(file);
      filePlaces = parsePlaces(file);
      fileStarts = parseStarts(file);
    } catch {
      trailsFailed = true;
    }
    // A name typed before the list came in is looked up now.
    filters?.update(filterView());
    redraw();
  }

  /**
   * Read the heights of the closest trails, one at a time, while the map is
   * still. A move stops it; the list asks again for what is closest once the
   * map stops. Before Dec 13 every pan added trails to the queue and they were
   * all read, with the list rebuilt after each one, even while the map was
   * moving: fast panning on a phone piled up terrain reads and froze the app
   * (Kaden, Dec 13).
   */
  async function measure() {
    if (measuring) return;
    measuring = true;
    while (queue.length && !map.isMoving()) {
      const t = queue.shift()!;
      if (measured.has(t.id)) continue;
      try {
        const { samples } = routeSamples(t.line, await heightsFor(t.line, LIST_ZOOM), 25, false, t.place !== null);
        const hrs = hoursAlong(samples, 'hike', 'moderate');
        measured.set(t.id, { up: totals(samples).up, hours: hrs[hrs.length - 1]! });
      } catch {
        measured.set(t.id, { up: NaN, hours: NaN });
      }
      if (finding()) redrawSoon();
    }
    measuring = false;
  }

  /** One redraw for a few heights arriving close together, never while the map moves. */
  let soon = 0;
  function redrawSoon() {
    if (soon) return;
    soon = window.setTimeout(() => {
      soon = 0;
      if (finding() && !map.isMoving()) redraw();
    }, 400);
  }

  const finding = () => opts.active() && mode === 'browse' && home === 'find';

  async function readHikes() {
    if (bookState !== 'no') return;
    bookState = 'reading';
    try {
      const got = await loadHikes();
      book = got.book;
      bookState = 'ready';
      skipped = got.skipped;
    } catch { bookState = 'failed'; }
    redraw();
  }

  /** A change to my hikes, kept on the phone first and then shown. False when it could not be kept. */
  async function keep(change: (b: HikeBook) => HikeBook, restoring = false): Promise<boolean> {
    try {
      book = await changeHikes(change, restoring);
      skipped = 0;
      bookState = 'ready';
      my.problem = '';
      return true;
    } catch (e) {
      if (e instanceof Unreadable) bookState = 'failed';
      my.problem = my.message = e instanceof Unreadable ? 'Your hikes could not be read from this phone, so nothing was changed.'
        : e instanceof NotKept && e.why === 'full' ? `That is more than the app can keep (${MAX_HIKES.toLocaleString('en-CA')} hikes), so nothing was changed.`
          : e instanceof NotKept ? 'This route could not be kept. It may be too long.'
            : 'This could not be saved on your phone. Its storage may be full.';
      return false;
    }
  }

  const dayText = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return formatCalendarDay(new Date(Date.UTC(y!, m! - 1, d))); };
  const numbersOf = (h: SavedHike) => {
    const have = numbers.get(h.id);
    if (have?.at === h.changedAt) return have.n;
    const n = hikeNumbers(h);
    numbers.set(h.id, { at: h.changedAt, n });
    return n;
  };

  /**
   * The saved hike on a listed line: the same two ends, and the same length but for how finely the line was drawn when it was
   * saved (up to 2% shorter before Dec 25 2026).
   */
  const endsOf = (l: readonly LngLat[]) => [l[0]!, l[l.length - 1]!].map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).sort().join('|');
  const savedLike = (l: readonly LngLat[]): SavedHike | undefined => {
    const ends = endsOf(l);
    return savedOnes(book).find((h) => { const o = h.out ?? h.line; return endsOf(o) === ends && Math.abs(lineLength(o) / lineLength(l) - 1) < 0.03; });
  };
  const numbersLine = (m: number, up: number, hours: number) => `${formatDistance(m / 1000)}, ${formatElevation(up)} up, ${formatDuration(hours)}`;

  // ── Find ──

  /** The hikes for what is asked, closest to the middle of the map first. */
  function askNow(query = '') {
    const b = onScreen(map), c = map.getCenter();
    return { ...browse, query, view: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] as [number, number, number, number], centre: [c.lng, c.lat] as LngLat, climbOf: (t: TrailEntry) => measured.get(t.id)?.up };
  }
  const cardOf = (t: TrailEntry): HikeCard => {
    const m = measured.get(t.id);
    return {
      id: t.id, name: t.name, line: t.line, saved: savedLike(t.line) !== undefined,
      meta: `${t.place ? PLACE_HIKE[t.place] : t.camp ? 'Hike with a camp' : 'Hike'}, ${SHAPE_LABEL[t.shape].toLowerCase()}`,
      numbers: m && Number.isFinite(m.up) ? numbersLine(tripMetres(t), m.up, m.hours) : formatDistance(tripMetres(t) / 1000),
    };
  };
  const inWords = (n: number, one: string) => `${n >= 50 ? '50+' : n} ${n === 1 ? one : `${one}s`}`;

  /** The hikes in view, and the closest ones queued for their heights whatever the climb filter, so it can sort them. */
  function hikesInView(): TrailEntry[] {
    if (!trails) { if (!trailsFailed) void loadTrails(); return []; }
    const ask = askNow();
    const found = listTrails(trails, ask);
    queue.length = 0;
    for (const t of listTrails(trails, { ...ask, gain: ANY }, MEASURED)) if (!measured.has(t.id)) queue.push(t);
    const now = trails.find((t) => t.id === chosen);
    if (now && !measured.has(now.id) && !queue.includes(now)) queue.unshift(now);
    void measure();
    return found;
  }

  function findView(): FindView {
    void readHikes();
    const found = hikesInView();
    // The one picked stays while it is in view; otherwise the closest.
    if (!found.some((t) => t.id === chosen)) chosen = found[0]?.id ?? null;
    const lake = ACTIVITIES.find(([id]) => id === browse.activity)![1].toLowerCase();
    const parts = [browse.activity === 'any' ? '' : `To ${lake}`, ...SLIDERS.map((s) => (isAny(browse[s.id]) ? '' : `${rangeText(browse[s.id], s.any, s.fmt)}${s.id === 'gain' ? ' up' : ''}`))].filter(Boolean);
    const count = trailsFailed ? 'The list could not be read' : !trails ? 'Reading the hikes…' : found.length ? `${inWords(found.length, 'hike')} in view, closest first` : 'None in view';
    const empty = trailsFailed ? 'The list of hikes could not be read. You can still tap a trail on the map, or draw your own.'
      : !trails ? '' : parts.length ? 'No hike in view fits. Move the map, or loosen the filters.'
        : 'No named hikes here. They cover the Sea to Sky, the North Shore and Kootenay Pass. Tap a trail on the map, or draw your own.';
    return { kind: 'find', hikes: found.map(cardOf), chosen, title: parts.join(', ') || 'All hikes', count, empty };
  }

  function filterView(): FilterView {
    const n = trails ? listTrails(trails, askNow()).length : 0;
    const typed = browse.query.trim().length > 0;
    return { ...browse, // A name finds its hike whatever the filters say.
      found: typed && trails ? listTrails(trails, { ...askNow(browse.query), activity: 'any', length: ANY, gain: ANY }, 20).map(cardOf) : null, show: n ? `Show ${inWords(n, 'hike')}` : 'Nothing fits here' };
  }

  const pill = document.getElementById('find-button')!;
  pill.addEventListener('click', () => {
    const again = () => { if (filters) filters.update(filterView()); redraw(); };
    filters = openFilters(pill, pill, filterView(), {
      query: (text) => { browse.query = text; filters?.update(filterView()); },
      activity: (a) => { browse.activity = a; again(); },
      range: (id, value) => { browse[id] = value; again(); },
      reset: () => { browse.activity = 'any'; browse.length = ANY; browse.gain = ANY; again(); },
      open: (id) => open(id),
      draw: () => startDrawing(),
      method: (o) => void openMethod(o, HOW),
      closed: () => { filters = null; browse.query = ''; },
    });
  });

  // ── Trips ──

  const today = () => formatIsoDay(new Date());
  /** The place's midnight that starts a day written "2026-12-27". */
  function midnightOf(day: string): Date {
    const [y, m, d] = day.split('-').map(Number);
    // Noon in UTC is the same calendar day over nearly all the world; the place's own midnight comes before it.
    let t = dayStart(new Date(Date.UTC(y!, m! - 1, d, 12)));
    if (formatIsoDay(t) < day) t = dayStart(new Date(t.getTime() + 36 * HOUR));
    return t;
  }
  const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }) + ` ${Number(day.slice(8))}`;
  const daysUntil = (day: string) => Math.round((Date.parse(day) - Date.parse(today())) / (24 * HOUR));
  function whenText(h: SavedHike): string {
    if (!h.plan) return 'Saved, no day yet';
    const n = daysUntil(h.plan.day);
    return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n < 0 ? `Planned for ${shortDay(h.plan.day)}` : `${shortDay(h.plan.day)}, in ${n} days`;
  }
  const rowOf = (h: SavedHike): TripRow => {
    const n = numbersOf(h);
    return { id: h.id, name: h.name, line: h.line, saved: true, meta: SHAPE_LABEL[h.shape], numbers: numbersLine(n.m, n.up, n.hours), day: h.done ? dayText(h.done) : h.plan ? shortDay(h.plan.day) : '' };
  };

  /** The next trip's weather, asked for once for each hike and place. */
  const ahead = { id: '', got: null as Awaited<ReturnType<typeof opts.weatherAt>> };
  function weatherOf(h: SavedHike): ValueTag[] {
    if (!h.plan) return [];
    const { samples } = walked(h), hi = samples[highPoint(samples)]!;
    const id = `${h.id}|${h.changedAt}`;
    if (ahead.id !== id) {
      ahead.id = id;
      ahead.got = null;
      void opts.weatherAt(hi.lng, hi.lat, hi.e).then((w) => { if (ahead.id === id && w) { ahead.got = w; if (opts.active() && mode === 'browse' && home === 'trips') redraw(); } else if (!w && ahead.id === id) ahead.id = ''; });
    }
    if (!ahead.got) return [];
    const walk: Walk = { samples, hours: hoursAlong(samples, h.activity, h.plan.pace), start: new Date(midnightOf(h.plan.day).getTime() + h.plan.start * 60_000) };
    const d = tripDay(ahead.got.series, walk, ahead.got.ground);
    if (!d) return [];
    return [
      { text: formatDegrees(d.at.feels, false), colour: tempColour(d.at.feels), label: 'Feels like at the high point' },
      { text: formatSpeed(d.at.wind), colour: windColour(d.at.wind), label: 'Wind at the high point' },
      ...(d.at.inCloud === null ? [] : [{ text: d.at.inCloud ? 'In cloud' : 'Clear', colour: null, label: 'High up' }]),
    ];
  }

  function tripsView(): TripsView {
    void readHikes();
    const saved = savedOnes(book);
    const next = nextTrip(book, today()) ?? saved[0] ?? null;
    const since = book.changes ? `, ${book.changes} ${book.changes === 1 ? 'change' : 'changes'} since` : '';
    return {
      kind: 'trips',
      next: next && { ...rowOf(next), when: whenText(next), weather: weatherOf(next) },
      saved: saved.filter((h) => h !== next).map(rowOf), done: doneOnes(book).map(rowOf),
      state: bookState === 'reading' ? 'Reading your trips…' : bookState === 'failed' ? 'Your trips could not be read from this phone. Close the app and open it again, or restore a backup.' : '',
      backup: book.backedUpAt ? `Last backup ${dayText(formatIsoDay(new Date(book.backedUpAt)))}${since}.` : book.hikes.length ? 'Not backed up yet. Your trips are only on this phone.' : 'Moving from another phone? Restore the backup made there.',
      any: book.hikes.length > 0, busy: my.busy,
      message: my.message || (skipped ? `${skipped} ${skipped === 1 ? 'hike' : 'hikes'} could not be read. The others are here.` : ''), canUndo: my.removed !== null,
    };
  }

  // ── A trip's page ──

  const hoursOf = (r: Route) => r.hours[r.hours.length - 1]!;
  const startOn = (day: string) => new Date(midnightOf(day).getTime() + plan.start * 60_000);
  const walkOf = (r: Route): Walk => ({ samples: r.samples, hours: r.hours, start: startOn(plan.day) });
  const dotOf = (r: Route) => Math.min(hoursOf(r), dot ?? r.hours[highPoint(r.samples)]!);

  /** A trip's day when nothing says otherwise: today while there is still time to leave, else tomorrow. */
  function firstDay(start: number): string {
    const now = new Date();
    return now.getTime() < dayStart(now).getTime() + start * 60_000 ? formatIsoDay(now) : formatIsoDay(new Date(dayStart(now).getTime() + 36 * HOUR));
  }

  /** The trip among my hikes. */
  function mineView(r: Route): MineView {
    const h = r.base.hike ? book.hikes.find((x) => x.id === r.base.hike) : undefined;
    const p = h?.plan, now = today();
    const moved = Boolean(p && !h?.done && p.day === plan.day && (p.start !== plan.start || p.pace !== plan.pace));
    return { state: !h ? 'none' : h.done ? 'done' : 'saved', changed: r.changed || moved, name: h?.name ?? r.name, done: h?.done ?? '', today: now, note: h?.note ?? '', problem: my.problem, planned: p?.day ?? '', past: Boolean(p && p.day < now) };
  }

  /** The days to compare: from today, or tomorrow once today's walk would be over, to the last one the forecast reaches. */
  function daysOf(r: Route, w: ReturnType<typeof opts.weather>, danger: DangerAt): DayView[] {
    const now = new Date(), last = w?.series.times[w.series.times.length - 1];
    const ids: string[] = [];
    let t = dayStart(now);
    for (let k = 0; k < 16; k++) {
      const start = t.getTime() + plan.start * 60_000;
      const over = start + hoursOf(r) * HOUR < now.getTime();
      if (last ? start + r.hours[highPoint(r.samples)]! * HOUR > last.getTime() : k >= DAYS_WAITING) break;
      if (!over) ids.push(formatIsoDay(t));
      t = dayStart(new Date(t.getTime() + 36 * HOUR));
    }
    if (!ids.includes(plan.day)) { ids.push(plan.day); ids.sort(); }
    const hi = r.samples[highPoint(r.samples)]!;
    return ids.map((id) => {
      const start = startOn(id), walk: Walk = { samples: r.samples, hours: r.hours, start };
      return { id, name: shortDay(id), start, day: w && tripDay(w.series, walk, w.ground), danger: danger(hi.e, new Date(start.getTime() + r.hours[highPoint(r.samples)]! * HOUR)) };
    });
  }

  function tripView(r: Route): TripView {
    const w = opts.weather();
    const hi = r.samples[highPoint(r.samples)]!;
    const rating = opts.danger(hi.lng, hi.lat);
    const danger: DangerAt = rating?.at ?? (() => null);
    const days = daysOf(r, w, danger), walk = walkOf(r), day = days.find((d) => d.id === plan.day)!;
    const { lastLight } = sunDay(midnightOf(plan.day), hi.lat, hi.lng);
    const top = new Date(walk.start.getTime() + r.hours[highPoint(r.samples)]! * HOUR);
    const i = w ? stepAt(w.series, top) : -1, depth = w && i >= 0 ? w.series.values.snow_depth?.[i] : undefined;
    return {
      kind: 'trip', route: r, days, day: plan.day, start: walk.start, pace: plan.pace,
      canEarlier: plan.start >= LEAVE_STEP, canLater: plan.start < 24 * 60 - LEAVE_STEP,
      dot: dotOf(r), weather: w, waiting: w ? '' : opts.waiting(), rated: rating !== null, danger, uv: opts.uv.at,
      checks: checksFor({
        light: lightLeft(walk, lastLight), lastLight, gust: day.day?.gust ?? null, rainMm: day.day?.rainMm ?? NaN, snowLying: (depth ?? 0) >= 0.05,
        avalanche: day.danger && rating ? { rating: `${day.danger.words} avalanche danger`, note: rating.note(hi.e), colour: day.danger.colour } : null,
        alerts: opts.alerts(),
      }),
      points: shownPoints(), shapes: shapesFor(r.base), shapeNote, mine: mineView(r), garmin: garminSaid,
    };
  }

  /** The shape an edited route will have: the one it had, unless its ends now meet or a loop was opened. */
  function editedShape(was: Shape, all: readonly LngLat[]): Shape {
    if (shapeOf(all) === 'loop' && lineLength(all) > 2 * LOOP_M) return 'loop';
    return was === 'loop' ? 'one-way' : was;
  }

  const drawView = (): DrawView => {
    const all = lineOf(draw.stops);
    const n = draw.stops.points.length;
    const shape = draw.edit ? editedShape(draw.edit.route.shape, all) : null;
    const text = n ? 'Tap the next point' : 'Tap the map to start your route';
    const st = draw.stats;
    const wait = '…';
    const stats = n < 2 ? null : {
      distance: formatDistance((lineLength(all) * (shape === 'out-and-back' ? 2 : 1)) / 1000),
      up: st && !draw.reading ? formatElevation(st.up) : wait,
      down: st && !draw.reading ? formatElevation(st.down) : wait,
      time: st && !draw.reading ? formatDuration(st.hours) : wait,
    };
    const edit = draw.edit && shape ? { name: draw.edit.route.name, shape, picked: draw.picked === null ? null : draw.picked + 1, of: n - (isClosed(draw.stops) ? 1 : 0) } : null;
    return { kind: 'draw', follow: draw.follow, points: n, canUndo: draw.past.length > 0, line: text, stats, note: draw.note, edit };
  };

  /** The drawn route's climb, descent and time, read again after each change (shown live while drawing). */
  async function measureDrawing() {
    const mine = ++drawSeq;
    const all = lineOf(draw.stops);
    if (draw.stops.points.length < 2 || all.length < 2) { draw.stats = null; draw.reading = false; return; }
    draw.reading = true;
    const shape = draw.edit ? editedShape(draw.edit.route.shape, all) : undefined;
    try {
      const { samples } = routeSamples(all, await heightsFor(all), ROUTE_STEP_M, true, true, shape);
      if (mine !== drawSeq) return;
      const t = totals(samples);
      const hrs = hoursAlong(samples, 'hike', plan.pace);
      draw.stats = { m: t.m, up: t.up, down: t.down, hours: hrs[hrs.length - 1]! };
    } catch {
      if (mine !== drawSeq) return;
      draw.stats = null;
    }
    draw.reading = false;
    if (mode === 'draw') redraw();
  }

  /** The route's points with their arrival times, for every layer's "Along the route" chart (core/routes/weather.ts). */
  const publish = () => {
    if (!route || !plan.day) { setRouteInUse(null); return; }
    const r = route, start = startOn(plan.day).getTime();
    setRouteInUse({
      name: r.name, fallback: false,
      points: r.samples.map((x, k) => ({ lng: x.lng, lat: x.lat, d: x.d, e: x.e, t: new Date(start + r.hours[k]! * HOUR) })),
      keys: r.keys.map((k) => ({ i: k.i, n: k.n, name: k.name })),
    });
  };

  const page = (): Page => (!opts.active() ? 'map' : mode === 'browse' ? home : mode === 'draw' ? 'draw' : 'trip');
  let shownPage: Page = 'map';
  /** Tells the shell the page changed; `sheet` puts the card somewhere other than the page's own place. */
  function turn(sheet: SheetState | null = null) {
    const p = page();
    document.body.dataset.routes = mode;
    document.getElementById('trip-back')!.setAttribute('aria-label', mode === 'browse' ? 'Back to the map' : 'Close the route');
    if (p === shownPage && !sheet) return;
    shownPage = p;
    document.body.dataset.page = p;
    opts.onPage(p, sheet);
  }

  const view = (): PageView => {
    if (mode === 'route' && route) return tripView(route);
    if (mode === 'busy') return { kind: 'busy', name: busyName };
    if (mode === 'failed') return { kind: 'failed', text: failedText };
    if (mode === 'draw') return drawView();
    return home === 'trips' ? tripsView() : findView();
  };

  const showDrawing = (stops = draw.stops) => {
    const all = lineOf(stops);
    // A loop's first point is also its last: one mark. An edited route's points are numbered, as the card names the picked one.
    const marks = isClosed(stops) ? stops.points.slice(0, -1) : stops.points;
    line.show(all.length > 1 ? all : null, marks.map(([lng, lat], i) => ({ lng, lat, n: draw.edit ? String(i + 1) : '', picked: i === draw.picked })), true);
  };

  /** The open trip put away, its line with it. */
  function putAway() {
    ++seq;
    route = null;
    onMap = false;
    dot = null;
    setRouteInUse(null);
    line.show(null, [], false);
    document.body.dataset.route = '';
    chipOnMap();
  }
  /** Back from a trip or a drawing to its page, where it was left. */
  function back() {
    putAway();
    mode = 'browse';
    const was = home === 'find' ? before : null;
    before = null;
    turn(was?.sheet ?? null);
    if (was) map.easeTo({ center: was.center, zoom: was.zoom, bearing: was.bearing, pitch: was.pitch, duration: 700 });
    else if (home === 'trips') lookAtTrips();
    redraw();
  }

  // ── What the map shows ──

  const pinOf = (h: HikeCard, activity: PinHike['icon'], badge: PinHike['badge'] = null): PinHike => ({ id: h.id, name: h.name, line: h.line, icon: activity, badge });
  const tripPins = () => [...savedOnes(book), ...doneOnes(book)].map((h) => pinOf(rowOf(h), h.activity === 'ski' ? 'ski' : 'hike', h.done ? 'done' : null));
  /** The hikes' pins and lines for the page shown: the closest ones on Find, my trips on Trips and on the map far out. */
  function drawPins(found?: FindView) {
    const p = page();
    if (p === 'find' && found) pins.show(pins.apart(found.hikes, found.chosen, MEASURED).map((h) => pinOf(h, trails?.[h.id as number]?.camp ? 'tent' : 'hike', h.saved ? 'saved' : null)), found.chosen, true);
    else if (p === 'trips') pins.show(tripPins(), null, true);
    else if (p === 'map' && map.getZoom() < TRIPS_FROM && book.hikes.length) pins.show(tripPins(), null, false);
    else pins.show([], null, false);
  }

  const spots = (l: readonly { lng: number; lat: number; e?: number }[], most = 60): Spot[] => { const step = Math.max(1, Math.floor(l.length / most)); return l.filter((_, i) => i % step === 0 || i === l.length - 1); };
  /** The whole route from its start, looking to its high point; a drawing or a loop with no clear way, from the south. */
  function lookAtRoute(r: Route, lean = 1) {
    const hi = r.samples[highPoint(r.samples)]!, from = r.samples[0]!;
    const far = metres([from.lng, from.lat], [hi.lng, hi.lat]) > 300;
    opts.lookAt(spots(r.samples), { bearing: far ? directionTo(from, hi) : 0, lean, around: AROUND, from: 8, to: 14 });
  }
  function lookAtTrips() {
    const tops = book.hikes.map((h) => h.samples[highPoint(h.samples)]!);
    if (tops.length) opts.lookAt(tops, { bearing: 0, lean: 0.6, around: AROUND, from: 5, to: 10.5 });
  }

  /** The trip's name over the map while its line lies under the weather: a tap opens it again, the cross takes the line off. */
  const chip = document.getElementById('trip-chip')!;
  function chipOnMap() {
    chip.hidden = opts.active() || !route || !onMap;
    if (chip.hidden) { chip.replaceChildren(); return; }
    const off = button('trip-chip-off', '', () => { putAway(); mode = 'browse'; }, 'Take the route off the map');
    off.append(el('span', '', '×'));
    chip.replaceChildren(button('trip-chip-name', route!.name, () => opts.goTo(home)), off);
  }

  /** Each forecast that came, numbered, so a new one is told from the one on the page. */
  const came = new WeakMap<PointSeries, number>();
  let arrivals = 0;
  const numberOf = (s: PointSeries) => { if (!came.has(s)) came.set(s, ++arrivals); return came.get(s); };
  /** What the trip's page says that can change as data comes in. */
  const saysNow = () => { const w = opts.weather(); return JSON.stringify([seq, w ? [numberOf(w.series), w.ground] : opts.waiting(), opts.alerts(), route && opts.danger(route.samples[0]!.lng, route.samples[0]!.lat) !== null, today()]); };
  let said = '';
  /** Fills in the numbers under the open trip's chart again. */
  let refreshDay = () => {};
  /** A field of the page is being typed in: drawing the page again would take it from under the keyboard. */
  const typing = () => document.activeElement?.classList.contains('route-field-input') ?? false;
  /**
   * New data somewhere in the app: a trip's page is drawn again only when it changes what the page says. Drawing it
   * anew swaps the chart from under a finger, and many answers (air quality, the sun) change nothing here.
   */
  function dataCame() {
    if (!opts.active() || typing()) return;
    if (mode === 'route' && saysNow() === said) { refreshDay(); return; }
    if (mode !== 'route' && (mode !== 'browse' || home !== 'trips')) return;
    redraw();
  }

  /** The app's one time cursor, and the dot on the map's route, go where the dot is on the trip's day. */
  function followDot(done: boolean) {
    if (!route || !opts.active()) return;
    const w = walkOf(route), t = new Date(w.start.getTime() + dotOf(route) * HOUR), s = route.samples[sampleAt(w, t)]!;
    line.cursor({ lng: s.lng, lat: s.lat });
    if (done) cursor.setTime(t);
  }

  function replan(to: Partial<TripPlan>) {
    if (!route) return;
    const share = dot === null ? null : dot / hoursOf(route);
    plan = { ...plan, ...to };
    if (to.pace) { route.hours = hoursAlong(route.samples, route.activity, plan.pace); if (share !== null) dot = share * hoursOf(route); }
    publish();
    followDot(true);
    redraw();
  }

  /** Where the sun reaches along each walk, by its samples: read once, and asked again when it could not be. */
  const lights = new WeakMap<Sample[], Promise<LightAlong | null>>();
  function lightOf(r: Route): Promise<LightAlong | null> {
    const samples = r.samples, known = lights.get(samples);
    if (known) return known;
    const at = lightPlaces(samples);
    const p = surroundingsAlong(at.places).then((around) => lightAlong(at, around), (err: unknown) => {
      console.warn('no skyline along the route', err);
      lights.delete(samples);
      return null;
    });
    lights.set(samples, p);
    return p;
  }

  const calls: PageCalls = {
    close: () => back(),
    choose: (id) => { chosen = id as number; redraw(); },
    open: (id) => open(id),
    mark: (id) => void markListed(id as number),
    filter: () => pill.click(),
    draw: () => startDrawing(),
    findTab: () => opts.goTo('find'),
    undoRemove: () => {
      const h = my.removed;
      my.removed = null;
      my.message = '';
      if (h) void keep((b) => withHike(b, h)).then(redraw);
    },
    backup: () => void makeBackup(),
    restore: (file) => void restore(file),
    day: (id) => replan({ day: id }),
    earlier: () => { if (plan.start >= LEAVE_STEP) replan({ start: plan.start - LEAVE_STEP }); },
    later: () => { if (plan.start < 24 * 60 - LEAVE_STEP) replan({ start: plan.start + LEAVE_STEP }); },
    pace: (p) => replan({ pace: p }),
    dot: (h, done) => { dot = h; followDot(done); },
    light: () => { opts.uv.read(); return route ? lightOf(route) : Promise.resolve(null); },
    seeOnMap: () => { onMap = true; opts.toWeather(); if (route) lookAtRoute(route); },
    shape: (to) => reshape(to),
    reverse: () => reverse(),
    point: (kind) => {
      opts.setPoints({ [kind]: !shownPoints().has(kind) });
      if (route) {
        route.keys = keyPoints(route.samples, route.shape, route.turn, route.places, shownPoints());
        showLine(route);
      }
      redraw();
    },
    save: () => void keepRoute(),
    markDone: (day) => void keepRoute(day ?? today()),
    remove: () => void removeHike(),
    again: () => void hikeAgain(),
    field: (id, value) => void changeField(id, value),
    method: (o) => void openMethod(o, HOW),
    edit: () => startEditing(),
    garmin: () => { if (route) toGarmin(route); },
    drawFollow: (on) => { draw.follow = on; redraw(); },
    drawUndo: () => { const last = draw.past.pop(); if (last) { draw.note = ''; useStops(last); } },
    drawRemove: () => { if (draw.picked !== null) changeStops(removed(draw.stops, draw.picked, joinPoints)); },
    drawDone: () => finishDrawing(),
    drawCancel: () => { if (draw.edit) stopEditing(); else { ++drawSeq; back(); } },
  };

  function redraw() {
    turn();
    if (!opts.active()) { chipOnMap(); drawPins(); return; }
    said = mode === 'route' && route ? saysNow() : '';
    const h = card.offsetHeight, v = view();
    if (v.kind === 'find') {
      document.getElementById('find-title')!.textContent = v.title;
      document.getElementById('find-count')!.textContent = v.count;
      drawFind(card, more, v, calls);
      drawPins(v);
    } else {
      drawPins();
      if (v.kind === 'trips') drawTrips(card, more, v, calls);
      else if (v.kind === 'trip') { refreshDay = drawTrip(card, more, v, calls); publish(); }
      else {
        if (v.kind === 'draw') drawDrawing(card, v, calls);
        else card.replaceChildren(...(v.kind === 'busy' ? [el('div', 'route-name', v.name), el('p', 'route-hint', 'Reading the heights…')] : [el('p', 'route-hint', v.text), button('secondary-button', 'Back', () => back())]));
        more.replaceChildren();
      }
    }
    if (card.offsetHeight !== h) opts.onCardSize();
  }

  /** The route's stops, each place once: the start and the return share one mark. */
  const mapPoints = (r: TripRoute) => {
    const marks: { lng: number; lat: number; n: string }[] = [];
    for (const k of r.keys) {
      const s = r.samples[k.i]!;
      if (!marks.some((m) => Math.abs(m.lng - s.lng) < 1e-5 && Math.abs(m.lat - s.lat) < 1e-5)) marks.push({ lng: s.lng, lat: s.lat, n: k.name });
    }
    return marks;
  };
  const showLine = (r: Route) => { line.show(r.line, mapPoints(r), false); followDot(false); };

  const nameOnPage = (r: Route) => { document.getElementById('trip-title')!.textContent = r.name; document.body.dataset.route = `${r.name}|${Math.round(lineLength(r.line))}`; };

  /** What is kept of a route. */
  function hikeFrom(r: Route, id: string, was: SavedHike | undefined, done: string | null, when: TripPlan | null): SavedHike {
    const now = Date.now();
    // The named places near it, each name once, at its nearest: enough for its key points.
    const kx = 111_320 * Math.cos((r.samples[0]!.lat * Math.PI) / 180);
    const near = new Map<string, { p: Place; d: number }>();
    for (const p of r.places) {
      let d = Infinity;
      for (const s of r.samples) d = Math.min(d, Math.hypot((s.lng - p.lng) * kx, (s.lat - p.lat) * 111_320));
      const key = `${p.kind}|${p.name}`;
      if (d <= LAKE_NEAR_M && d < (near.get(key)?.d ?? Infinity)) near.set(key, { p, d });
    }
    const name = was?.name ?? (r.name === OWN_NAME ? `${OWN_NAME}, ${dayText(formatIsoDay(new Date()))}` : r.name);
    return {
      id, name: name.slice(0, MAX_NAME), activity: r.activity, shape: r.shape, via: r.via, edited: r.edited,
      line: r.line, out: r.base.line === r.line ? null : r.base.line, stops: r.base.stops ?? null, asDrawn: r.base.asDrawn,
      // The numbers as measured, so it opens the same with no connection.
      samples: r.shape === 'out-and-back' ? r.samples.slice(0, r.turn + 1) : r.samples, ground: r.ground, fromStart: r.base.fromStart,
      places: [...near.values()].map((x) => x.p), savedAt: was?.savedAt ?? now, changedAt: now, done: done ?? was?.done ?? null, note: was?.note ?? '', plan: when,
    };
  }

  /** The open trip saved for its day, its changes kept, or marked as done. */
  async function keepRoute(done: string | null = null) {
    const r = route;
    if (!r) return;
    const id = r.base.hike ?? crypto.randomUUID(), when = { ...plan }, was = book.hikes.find((x) => x.id === id);
    // Made from the list as it is when its turn comes: a note typed a moment before is still being kept.
    if (await keep((b) => withHike(b, hikeFrom(r, id, b.hikes.find((x) => x.id === id), done, when)))) {
      r.base.hike = id;
      r.changed = false;
      r.name = r.base.name = book.hikes.find((x) => x.id === id)!.name;
      if (route === r) nameOnPage(r);
      const day = new Date(`${when.day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
      say(done && !was?.done ? 'Marked as done' : was?.done ? 'Changes saved' : was?.plan && was.plan.day !== when.day ? `Moved to ${day}` : was?.plan ? 'Changes saved' : when.day ? `Saved to Trips for ${day}` : 'Saved to Trips');
    } else say(my.problem, false);
    redraw();
  }

  /** A listed hike's bookmark on Find: saved with no day yet, or taken off again. */
  async function markListed(id: number) {
    const t = trails?.[id];
    if (!t) return;
    const have = savedLike(t.line);
    if (have) { const off = await keep((b) => withoutHike(b, have.id)); say(off ? 'Removed from Trips' : my.problem, off); redraw(); return; }
    try {
      const r = routeFrom(t.name, await heightsFor(t.line), ownBase(t), undefined);
      const on = await keep((b) => withHike(b, hikeFrom(r, crypto.randomUUID(), undefined, null, null)));
      say(on ? 'Saved to Trips' : my.problem, on);
    } catch { say('Not saved: its heights could not be read. Try again with a connection.', false); }
    redraw();
  }

  async function removeHike() {
    const r = route, id = r?.base.hike;
    if (!r || !id) return;
    let h: SavedHike | undefined;
    if (!(await keep((b) => { h = b.hikes.find((x) => x.id === id); return withoutHike(b, id); }))) { say(my.problem, false); redraw(); return; }
    if (!h) return;
    delete r.base.hike;
    r.changed = false;
    my.removed = h;
    my.message = `Removed ${h.name}.`;
    // From Trips, the page goes back there, where Undo is; otherwise the route stays open, unsaved.
    if (route === r && home === 'trips') back(); else { say('Removed from Trips'); redraw(); }
  }

  /** A completed hike put on the saved list as well, as a trip of its own. */
  async function hikeAgain() {
    const id = route?.base.hike, now = Date.now();
    let h: SavedHike | undefined;
    if (!(await keep((b) => { h = b.hikes.find((x) => x.id === id); return h ? withHike(b, { ...h, id: crypto.randomUUID(), done: null, note: '', plan: null, savedAt: now, changedAt: now }) : b; }))) { redraw(); return; }
    if (!h) return;
    my.removed = null;
    my.message = `${h.name} is among your saved trips again.`;
    home = 'trips';
    back();
  }

  async function changeField(id: 'name' | 'note' | 'done', value: string) {
    const r = route, h = book.hikes.find((x) => x.id === r?.base.hike);
    if (!r || !h) return;
    const v = value.trim();
    if (id === 'done' && !isDay(v)) return;
    if (id === 'name') { if (!v) return; r.name = r.base.name = v.slice(0, MAX_NAME); nameOnPage(r); }
    await keep((b) => {
      const now = b.hikes.find((x) => x.id === h.id);
      return now ? withHike(b, { ...now, [id]: v.slice(0, id === 'note' ? MAX_NOTE : MAX_NAME), changedAt: Date.now() }) : b;
    });
    // Not drawn again unless it failed: the finger may be on its way to a button.
    if (my.problem) redraw();
  }

  /** A hike opened from a card, a list or its pin: a saved one with its own day, a listed one as it is in the list. */
  function open(id: HikeId) {
    if (typeof id === 'string') { const h = book.hikes.find((x) => x.id === id); if (h) openHike(h); return; }
    const t = trails?.[id];
    if (!t) return;
    chosen = id;
    const have = savedLike(t.line);
    if (have) openHike(have); else void openEntry(t);
  }

  /** Leaves the list for a trip's page, remembering where Find was. */
  function leaveList() {
    if (mode !== 'browse' || home !== 'find' || !opts.active()) return;
    const c = map.getCenter();
    before = { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), sheet: opts.sheet() };
  }

  /** The page turned to a route: its line, its place on the screen, and the pin at its high point. */
  function openRoute(r: Route, look: boolean) {
    const waited = mode === 'busy';
    route = r;
    garminSaid = '';
    mode = 'route';
    showLine(r);
    nameOnPage(r);
    const hi = r.samples[highPoint(r.samples)]!;
    opts.pinTo({ lng: hi.lng, lat: hi.lat, name: r.name });
    // Waiting for its heights, the page was open already: it stays where a finger has moved it since.
    turn(waited ? null : 'up');
    if (look) lookAtRoute(r);
    redraw();
    followDot(true);
  }

  /** A saved or completed hike with the heights kept with it, on the day it is planned for. */
  function openHike(h: SavedHike) {
    leaveList();
    ++seq;
    shapeNote = '';
    my.message = my.problem = '';
    my.removed = null;
    const p = h.plan;
    plan = { start: p?.start ?? LEAVE, pace: p?.pace ?? 'moderate', day: p && p.day >= today() ? p.day : firstDay(p?.start ?? LEAVE) };
    dot = null;
    const { samples, turn: turnAt } = walked(h);
    const base: Base = { name: h.name, line: h.out ?? h.line, places: h.places, asDrawn: h.asDrawn, via: h.via, fromStart: h.fromStart, edited: h.edited, hike: h.id, ...(h.stops ? { stops: h.stops } : {}) };
    const all = [...h.places, ...filePlaces];
    const r: Route = { name: h.name, activity: h.activity, shape: h.shape, edited: h.edited, samples, totals: totals(samples), keys: keyPoints(samples, h.shape, turnAt, all, shownPoints()), hours: hoursAlong(samples, h.activity, plan.pace), line: h.line, places: all, turn: turnAt, via: h.via, base, changed: false, ground: h.ground, refining: h.ground === null };
    openRoute(r, true);
    // Kept before the finest heights were read, or without a signal: read now, and kept with it.
    if (!h.ground) void refine(r);
  }

  /**
   * The route as a course file for Garmin Connect, as a download and never through the share sheet: the iPhone leaves
   * Garmin Connect out of the list for a file a web page shares (Kaden, Dec 24 2026: "Connect isn't in the share list"),
   * because WebKit puts an empty stand-in there until an app is picked (WKShareSheet.mm). A downloaded file is a real one.
   */
  function toGarmin(r: Route) {
    try {
      const { name } = mineView(r);
      // No type of its own, so the phone goes by the .fit in the name.
      download(new File([courseFile({ ...r, name, line: wayOf(r) }, r.totals, new Date())], courseFileName(name), { type: 'application/octet-stream' }));
      garminSaid = 'The file is made. Find it in Files under Downloads, tap share and pick Connect. Save the course there, then choose Send to Device.';
    } catch (e) {
      console.warn('no course file', e);
      garminSaid = 'The file for Garmin could not be made. Try again.';
    }
    if (!typing()) redraw();
  }

  async function makeBackup() {
    my.message = '';
    my.removed = null;
    my.busy = true;
    redraw();
    try {
      ({ book } = await loadHikes());
      if (await handOver(`tempest-hikes-${formatIsoDay(new Date())}.json`, bookText(book), 'application/json')) {
        await keep((b) => ({ ...b, backedUpAt: Date.now(), changes: 0 }));
        my.message = 'Backup made. Keep the file somewhere other than this phone.';
      }
    } catch {
      my.message = 'The backup could not be made. Try again.';
    }
    my.busy = false;
    redraw();
  }

  async function restore(file: File) {
    my.message = '';
    my.removed = null;
    if (file.size > MAX_FILE_BYTES) my.message = 'That file is too large to be a Tempest backup.';
    else await putBack(await file.text().catch(() => ''));
    redraw();
  }

  async function putBack(text: string) {
    const got = readBook(text);
    if (!got) { my.message = 'That file is not a Tempest backup.'; return; }
    let n = { added: 0, updated: 0 };
    if (!(await keep((b) => { const m = merged(b, got.book.hikes); n = m; return m.book; }, true))) return;
    const parts = [`${n.added} ${n.added === 1 ? 'hike' : 'hikes'} added`];
    if (n.updated) parts.push(`${n.updated} updated`);
    if (got.skipped) parts.push(`${got.skipped} could not be read`);
    my.message = `${parts.join(', ')}.`;
  }

  /** A route's line the way its samples run (the way out of an out-and-back): a trail may have been turned round to start at its lower end. */
  function wayOf(r: Route): LngLat[] {
    const from: LngLat = [r.samples[0]!.lng, r.samples[0]!.lat], end = r.line[r.line.length - 1]!;
    return metres(from, r.line[0]!) <= metres(from, end) ? r.line : [...r.line].reverse();
  }

  /** A route with its heights, stops and times, at the plan's pace. */
  function routeFrom(name: string, heights: (lng: number, lat: number) => number, b: Base, force?: Shape, trail = b.line): Route {
    const { samples, shape, turn: turnAt } = routeSamples(trail, heights, ROUTE_STEP_M, b.asDrawn, b.fromStart, force);
    const all = [...b.places, ...filePlaces, ...streamCrossings(trail, streamsIn(map))];
    return {
      name, activity: 'hike', shape, edited: b.edited ?? false, samples, totals: totals(samples), keys: keyPoints(samples, shape, turnAt, all, shownPoints()),
      hours: hoursAlong(samples, 'hike', plan.pace), line: trail, places: all, turn: turnAt, via: b.via, base: b, changed: b.hike !== undefined, ground: null, refining: true,
    };
  }

  /** A line becomes the open trip. A `base` is given when the open trip itself changed shape or direction, or was edited. */
  async function show(name: string, trail: LngLat[], places: Place[], asDrawn: boolean, mine: number, via = '', fromStart = false, force?: Shape, base?: Base) {
    // A trail starts at the end that is a logical place to start (Kaden, Dec 15 2026: parking and roads,
    // lodges and ski areas, campsites); with neither or both ends at one, at its lower end as before.
    if (!asDrawn && !fromStart && trail.length > 1 && fileStarts.length) {
      const near = (p: LngLat) => fileStarts.reduce((m, s) => (Math.abs(s[1] - p[1]) > 0.01 ? m : Math.min(m, metres(s, p))), Infinity);
      const a = near(trail[0]!) <= START_M, b = near(trail[trail.length - 1]!) <= START_M;
      if (a !== b) { trail = a ? trail : [...trail].reverse(); fromStart = true; }
    }
    try {
      const heights = await heightsFor(trail);
      if (mine !== seq) return;
      const r = routeFrom(name, heights, base ? { ...base, asDrawn, fromStart } : { name, line: trail, places, asDrawn, via, fromStart }, force, trail);
      if (base) r.base = base;
      my.problem = '';
      if (!base) shapeNote = '';
      dot = null;
      openRoute(r, true);
      void refine(r, heights);
      nameMore(r);
    } catch (err) {
      if (mine !== seq) return;
      console.warn('no heights for the route', err);
      mode = 'failed';
      failedText = 'The heights for this route could not be read. Try again with a connection, or on a saved area.';
      redraw();
    }
  }

  /** The places and streams the map holds round the route are read once it has arrived there, and join its stops. */
  function nameMore(r: Route) {
    map.once('idle', () => {
      if (route !== r) return;
      const more = [...placesIn(map), ...streamCrossings(r.line, streamsIn(map))].filter((p) => !r.places.some((q) => q.kind === p.kind && q.name === p.name && metres([q.lng, q.lat], [p.lng, p.lat]) < LAKE_NEAR_M));
      if (!more.length) return;
      r.places = [...r.places, ...more];
      const was = r.keys.length;
      r.keys = keyPoints(r.samples, r.shape, r.turn, r.places, shownPoints());
      if (r.keys.length === was || typing()) return;
      showLine(r);
      if (mode === 'route') redraw();
    });
  }

  /**
   * The open trip measured again on the finest ground there is
   * (ground.ts), the way it is walked now. Without a signal its heights stay
   * as they are.
   */
  async function refine(r: Route, coarse?: (lng: number, lat: number) => number) {
    const way = wayOf(r);
    try {
      const fine = await fineHeights(way, coarse ?? await heightsFor(way));
      if (route !== r) return;
      const { samples, turn } = routeSamples(way, fine.heightAt, ROUTE_STEP_M, true, true, r.shape, fine.measured);
      Object.assign(r, { samples, turn, ground: fine.ground, totals: totals(samples), keys: keyPoints(samples, r.shape, turn, r.places, shownPoints()), hours: hoursAlong(samples, r.activity, plan.pace) });
      showLine(r);
      // Saved already, and not changed since: its heights are kept with it.
      const id = r.base.hike;
      if (id && !r.changed) void keep((b) => { const h = b.hikes.find((x) => x.id === id); return h ? withHike(b, hikeFrom(r, id, h, null, h.plan)) : b; });
    } catch (err) {
      console.warn('the finest heights for this route could not be read', err);
    }
    r.refining = false;
    if (route === r && mode === 'route' && !typing()) redraw();
  }

  /**
   * The same trip walked the other way (Kaden, Dec 15 2026, Round 6): the start
   * becomes the far end of the way out (the end of a one-way trip; a loop goes
   * round the other way). The shape stays.
   */
  function reverse() {
    if (!route) return;
    const r = route;
    // The line itself, not the points its heights were read at: those are 10 m apart and cut the tips off switchbacks.
    const walked: LngLat[] = [...wayOf(r)].reverse();
    const b: Base = { ...r.base, line: walked, fromStart: true, asDrawn: false };
    delete b.stops;
    void show(r.name, walked, r.base.places, false, ++seq, r.via, true, r.shape, b);
  }

  /** The shapes a route can take: a trail that is a loop already stays one; any other can go out and back, one way, or round a loop. */
  const shapesFor = (b: Base): Shape[] => (shapeOf(b.line) === 'loop' ? [] : ['out-and-back', 'one-way', 'loop']);

  /** The route made into another shape. A loop comes back along other trails; where none leads back, the shape stays and the card says why. */
  function reshape(to: Shape) {
    if (!route || to === route.shape) return;
    const b = route.base;
    shapeNote = '';
    if (to !== 'loop') { void show(b.name, b.line, b.places, b.asDrawn, ++seq, b.via, b.fromStart, to, b); return; }
    const [w, s, e, n] = boxOf(b.line);
    const lines = followable([w, s], [e, n]);
    const back = wayBack([...lines.map, ...lines.listed], b.line);
    // A loop needs a real stretch of new trail on the way back; a lollipop (back down the same lower trail) is one.
    if (!back || back.newM < Math.max(500, 0.2 * lineLength(b.line))) {
      shapeNote = 'No other trail the map has here leads back to the start, so this route can’t be a loop.';
      redraw();
      return;
    }
    void show(b.name, [...b.line, ...back.way.slice(1)], b.places, b.asDrawn, ++seq, b.via, b.fromStart, 'loop', b);
  }

  /** The day and start a trip opens with until others are chosen. */
  const freshPlan = (): TripPlan => ({ start: LEAVE, pace: 'moderate', day: firstDay(LEAVE) });

  const startBusy = (name: string) => {
    leaveList();
    putAway();
    plan = freshPlan();
    busyName = name;
    mode = 'busy';
    turn('up');
    redraw();
    return seq;
  };

  /** A trail tapped on the map: followed and joined, then shown. */
  async function pick(near: LngLat) {
    const mine = startBusy('Finding the trail');
    const found = await followTrail(map, near, (n) => { if (mine === seq) { busyName = n; redraw(); } });
    if (mine !== seq) return;
    if (!found) { back(); return; }
    await show(found.name, found.line, found.places, false, mine);
  }

  /** What a listed hike is made from: it ends at its place, which names the turnaround. */
  function ownBase(t: TrailEntry): Base {
    const end = t.line[t.line.length - 1]!;
    return { name: t.name, line: t.line, places: t.place ? [{ name: t.name, kind: t.place, lng: end[0], lat: end[1] }] : [], asDrawn: false, via: t.via.length ? `Via ${t.via.join(', ')}` : '', fromStart: t.place !== null };
  }
  async function openEntry(t: TrailEntry) {
    const mine = startBusy(t.name), b = ownBase(t);
    opts.lookAt(spots(t.line.map(([lng, lat]) => ({ lng, lat }))), { bearing: 0, lean: 0.6, around: AROUND, from: 8, to: 13 });
    await show(t.name, t.line, b.places, false, mine, b.via, b.fromStart);
  }

  /** Lines a drawn route can follow near two points: the paths and roads the map has loaded, and the listed trails (whole, so a way can leave the screen). */
  function followable(a: LngLat, b: LngLat): { map: LngLat[][]; listed: LngLat[][] } {
    const WALKABLE = ['path', 'minor_road', 'major_road', 'other'];
    const lines = map.querySourceFeatures('protomaps', { sourceLayer: 'roads', filter: ['in', ['get', 'kind'], ['literal', WALKABLE]] })
      .flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates as LngLat[]] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates as LngLat[][] : []));
    // Only lines near the two points: a way rarely strays far beyond them, and fewer lines keep the search quick.
    const pad = Math.max(0.015, Math.abs(a[0] - b[0]) * 0.6, Math.abs(a[1] - b[1]) * 0.6);
    const w = Math.min(a[0], b[0]) - pad, e = Math.max(a[0], b[0]) + pad, so = Math.min(a[1], b[1]) - pad, n = Math.max(a[1], b[1]) + pad;
    const near = (l: readonly LngLat[]) => l.some(([x, y]) => x > w && x < e && y > so && y < n);
    const listed: LngLat[][] = [];
    for (const t of trails ?? []) if (t.bbox[0] < e && t.bbox[2] > w && t.bbox[1] < n && t.bbox[3] > so) listed.push(t.line);
    return { map: lines.filter(near), listed };
  }

  /** How far a tap may land from a trail and still be put on it: about 30 screen pixels, at least 25 m. */
  function snapMetres(at: LngLat): number {
    return Math.max(25, 30 * metresPerPoint(map.getZoom(), at[1]));
  }

  /**
   * Where a tap puts a point. With "follow trails" that is on the closest trail
   * (Kaden, Dec 12: no short pieces off the trail); `near` is the point it will
   * be joined to.
   */
  function snapped(tap: LngLat, near: LngLat): LngLat {
    if (!draw.follow) return tap;
    // The map's own lines first (exact); the listed trails (simplified, but whole) only where the map has none near or
    // no way over them, so the two never make small detours between each other.
    const lines = followable(near, tap);
    const snapM = snapMetres(tap);
    const onMap = closestOn(lines.map, tap);
    const spot = onMap && onMap.m <= snapM ? onMap : closestOn(draw.edit ? [draw.edit.line, ...lines.listed] : lines.listed, tap);
    if (spot && spot.m <= snapM) return spot.at;
    draw.note = 'That point is off the trails, so it joins with a straight line.';
    return tap;
  }

  /** The line between two points: the shortest way along the trails with "follow trails", or straight. */
  const joinPoints: Join = (a, b) => {
    if (!draw.follow) return [a, b];
    const lines = followable(a, b);
    const onMap = wayAlong(lines.map, a, b, 5);
    if (onMap && !draw.edit) return onMap;
    // While editing, the route as it was is a way too: the map may not have loaded all of it, and would lead round by other trails.
    const over = wayAlong([...(draw.edit ? [draw.edit.line] : []), ...lines.map, ...lines.listed], a, b, 5);
    const way = onMap && over ? (lineLength(over) * 1.3 < lineLength(onMap) ? over : onMap) : onMap ?? over;
    if (way) return way;
    draw.note ||= 'No trail the map has loaded joins those two points, so that stretch is a straight line. Zoom out a little and try again.';
    return [a, b];
  };

  function useStops(stops: Stops, picked: number | null = null) {
    draw.stops = stops;
    draw.picked = picked;
    showDrawing();
    void measureDrawing();
    redraw();
  }
  /** One step of drawing or editing, kept for Undo. */
  function changeStops(stops: Stops, picked: number | null = null) {
    draw.past.push(draw.stops);
    useStops(stops, picked);
  }

  /** A tap while drawing: the next point. */
  function addPoint(tap: LngLat) {
    draw.note = '';
    const { points } = draw.stops;
    changeStops(addedAtEnd(draw.stops, snapped(tap, points[points.length - 1] ?? tap), joinPoints));
  }

  const pixelsTo = (c: LngLat, p: { x: number; y: number }) => { const q = map.project(c); return Math.hypot(q.x - p.x, q.y - p.y); };
  /** The route's point under a finger, or null. */
  function pointAt(p: { x: number; y: number }, except = -1): number | null {
    let best: number | null = null, bd = GRAB_PX;
    draw.stops.points.forEach((c, i) => { const d = pixelsTo(c, p); if (i !== except && d < bd) { bd = d; best = i; } });
    return best;
  }

  /** A point of the edited route put somewhere else. */
  function movePoint(i: number, tap: LngLat) {
    draw.note = '';
    const s = draw.stops, end = s.points.length - 1;
    if (!isClosed(s) && (i === 0 || i === end)) {
      // One end put on the other makes a loop.
      const other = i === 0 ? end : 0;
      if (end > 1 && pointAt(map.project(tap), i) === other) { changeStops(moved(s, i, s.points[other]!, joinPoints)); return; }
      const p = snapped(tap, s.points[i === 0 ? Math.min(1, end) : end - 1] ?? tap);
      // An end put back on the route shortens it to there.
      const spot = draw.follow ? spotOn(s, p, i === end) : null;
      if (spot && spot.m <= ON_ROUTE_M) {
        const cut = cutTo(s, spot, i === 0 ? 'start' : 'end');
        if (lineLength(lineOf(cut)) > ON_ROUTE_M) changeStops(cut); else useStops(s);
        return;
      }
      changeStops(moved(s, i, p, joinPoints));
      return;
    }
    changeStops(moved(s, i, snapped(tap, s.points[Math.max(0, i - 1)]!), joinPoints));
  }

  /** A tap while editing: picks a point, puts the picked one there, adds one on the line, or takes the route further. */
  function tapEditing(point: { x: number; y: number }, tap: LngLat) {
    const s = draw.stops;
    const hit = pointAt(point);
    if (hit !== null) { draw.note = ''; draw.picked = draw.picked === hit ? null : hit; showDrawing(); redraw(); return; }
    if (draw.picked !== null) { movePoint(draw.picked, tap); return; }
    const spot = spotOn(s, tap);
    if (spot && pixelsTo(spot.at, point) <= ON_LINE_PX) { draw.note = ''; changeStops(insertedAt(s, spot), spot.leg); return; }
    if (!spot || !isClosed(s)) { addPoint(tap); return; }
    // A loop has no end to go on from: its closest stretch goes by the new point.
    draw.note = '';
    changeStops(moved(insertedAt(s, spot), spot.leg, snapped(tap, spot.at), joinPoints));
  }

  function startDrawing(edit: typeof draw.edit = null, stops = none()) {
    leaveList();
    putAway();
    draw.edit = edit;
    // A picked route runs on trails: editing starts by following them, whatever the last drawing did.
    if (edit) draw.follow = true;
    draw.past = [];
    draw.note = '';
    draw.stats = null;
    mode = 'draw';
    turn('collapsed');
    // From nearly overhead: a point put on a slope lands where the finger is.
    if (!edit) map.easeTo({ pitch: Math.min(map.getPitch(), 35), duration: 600 });
    useStops(stops);
    // Once the card has its height: the route goes above it.
    if (edit) lookAtRoute(edit.route, 0.45);
  }

  /** A trip's Edit: the way out (or the whole of a loop) with points to change it by. */
  function startEditing() {
    if (!route) return;
    const r = route;
    // The line as it is walked: a trail starts at its lower end, whichever way its line runs.
    const first: LngLat = [r.samples[0]!.lng, r.samples[0]!.lat];
    let out = metres(first, r.line[0]!) <= metres(first, r.line[r.line.length - 1]!) ? r.line : [...r.line].reverse();
    const a = out[0]!, b = out[out.length - 1]!;
    if (r.shape === 'loop' && (a[0] !== b[0] || a[1] !== b[1])) out = [...out, a];
    // A route drawn or edited before keeps the points it was made with.
    const made = r.base.stops && r.line === r.base.line ? r.base.stops : null;
    startDrawing({ route: r, line: out }, made ?? stopsAlong(out));
  }

  /** Editing stopped: the route as it was. */
  function stopEditing() {
    if (!draw.edit) return;
    ++seq;
    ++drawSeq;
    openRoute(draw.edit.route, true);
  }

  /** Done: the points become the route on the card. */
  function finishDrawing() {
    const { edit, stops } = draw;
    if (edit && !draw.past.length) { stopEditing(); return; }
    const all = lineOf(stops);
    const was = edit?.route.base;
    const name = edit?.route.name ?? OWN_NAME;
    const base: Base = { name, line: all, places: [...(was?.places ?? []), ...placesIn(map)], asDrawn: !edit, via: '', fromStart: edit !== null, stops, edited: edit !== null && name !== OWN_NAME, ...(was?.hike ? { hike: was.hike } : {}) };
    const mine = ++seq;
    if (!edit) plan = freshPlan();
    mode = 'busy';
    busyName = name;
    shapeNote = '';
    redraw();
    void show(name, all, base.places, base.asDrawn, mine, '', base.fromStart, edit ? editedShape(edit.route.shape, all) : undefined, base).then(() => {
      // No heights: the points are still there to try again with.
      if (mine !== seq || mode !== 'failed') return;
      mode = 'draw';
      draw.note = failedText;
      redraw();
    });
  }

  // A point of the edited route dragged: the map stays still under it, the stretches beside it are straight
  // until it is let go, and then they are made again.
  let held: { i: number; from: { x: number; y: number }; to: LngLat; dragged: boolean } | null = null;
  let droppedAt = -Infinity;
  const straight: Join = (a, b) => [a, b];
  const grab = (e: MapMouseEvent | MapTouchEvent) => {
    if (!opts.active() || mode !== 'draw' || !draw.edit) return;
    // A second finger: the map is being zoomed, not a point moved.
    if ('points' in e && e.points.length > 1) { letGo(false); return; }
    const i = pointAt(e.point);
    if (i === null) return;
    e.preventDefault();
    held = { i, from: e.point, to: [e.lngLat.lng, e.lngLat.lat], dragged: false };
  };
  const drag = (e: MapMouseEvent | MapTouchEvent) => {
    if (!held) return;
    if (!held.dragged && Math.hypot(e.point.x - held.from.x, e.point.y - held.from.y) <= DRAG_PX) return;
    held.dragged = true;
    held.to = [e.lngLat.lng, e.lngLat.lat];
    draw.picked = held.i;
    showDrawing(moved(draw.stops, held.i, held.to, straight));
  };
  function letGo(keep: boolean) {
    const h = held;
    held = null;
    if (!h?.dragged) return;
    draw.picked = null;
    if (!opts.active() || mode !== 'draw' || !draw.edit) return;
    droppedAt = performance.now();
    if (keep) movePoint(h.i, h.to); else showDrawing();
  }
  map.on('mousedown', grab);
  map.on('touchstart', grab);
  map.on('mousemove', drag);
  map.on('touchmove', drag);
  map.on('touchcancel', () => letGo(false));
  // On the window: a mouse can be let go outside the map.
  window.addEventListener('mouseup', () => letGo(true));
  window.addEventListener('touchend', () => letGo(true));

  map.on('moveend', () => { if (typing()) return; if (finding()) redraw(); else drawPins(); });
  document.getElementById('trip-back')!.addEventListener('click', () => { if (mode === 'browse') opts.goTo('map'); else back(); });

  return {
    tapped(point, target) {
      const pin = pins.hit(target);
      if (pin !== null) {
        if (page() === 'find' && pin !== chosen) { chosen = pin as number; redraw(); }
        else if (page() === 'map') { opts.goTo('trips'); open(pin); }
        else open(pin);
        return true;
      }
      if (!opts.active()) return false;
      const g = map.unproject([point.x, point.y]);
      if (mode === 'draw') {
        // A short drag also ends in a tap: it has moved its point already.
        if (performance.now() - droppedAt < 400) return true;
        if (draw.edit) tapEditing(point, [g.lng, g.lat]); else addPoint([g.lng, g.lat]);
        return true;
      }
      // The pin stays at the trip or the place the map was left at.
      if (page() === 'find' && trailUnder(map, point)) void pick([g.lng, g.lat]);
      return true;
    },
    addLayers: (under, theme) => { pins.addLayers(under, theme); line.addLayers(under, theme); },
    recolour: (theme) => { line.recolour(theme); pins.recolour(theme); redraw(); },
    open(to) {
      const kept = mode === 'route' && route && shownPage === 'map';
      line.names(true);
      // Back from the map, an open trip is where it was; asked for again, the page is at its list.
      if (kept && onMap && to === home) {
        const r = route!;
        onMap = false;
        chipOnMap();
        openRoute(r, true);
        return;
      }
      if (mode !== 'browse') { ++drawSeq; putAway(); mode = 'browse'; }
      before = null;
      home = to;
      my.message = '';
      my.removed = null;
      void readHikes().then(() => { if (home === 'trips' && page() === 'trips') lookAtTrips(); });
      turn(to === 'find' ? 'collapsed' : 'up');
      if (to === 'find') {
        const zoom = Math.min(map.getZoom(), FIND_ZOOM), c = map.getCenter();
        opts.lookAt([{ lng: c.lng, lat: c.lat }], { bearing: 0, lean: 0.6, around: AROUND, from: Math.max(zoom, 9), to: Math.max(zoom, 9) });
      } else lookAtTrips();
      redraw();
    },
    leave() {
      // A drawing or a read in hand ends with its page; an open trip goes on under the weather.
      if (mode === 'draw' || mode === 'busy' || mode === 'failed') { ++drawSeq; putAway(); mode = 'browse'; }
      onMap = route !== null;
      line.cursor(null);
      line.names(false);
      redraw();
    },
    redraw,
    dataCame,
  };
}
