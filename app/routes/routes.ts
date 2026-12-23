// The Routes layer's part of the app (Dec 12 2026). The card opens on the list
// (concept D): search every named trail, filter, and pick one; or tap a trail on
// the map; or draw your own with the pencil beside the search. A picked route's heights are read
// from the map's terrain, and the route card (concept E) and the line on the map
// show it. The start time is the app's one time cursor: the card's − and + step
// it, as the time bar would.
import type { Map as MapLibreMap, MapMouseEvent, MapTouchEvent } from 'maplibre-gl';
import type { TimeCursor } from '../../core/time/cursor';
import { mercX, mercY } from '../../core/geo/mercator';
import { addedAtEnd, cutTo, insertedAt, isClosed, lineOf, moved, removed, spotOn, stopsAlong, type Join, type Stops } from '../../core/routes/edit';
import { closestOn, lineLength, metres, wayAlong, wayBack, type LngLat } from '../../core/routes/join';
import { ANY, isAny, listTrails, nameMatches, parsePlaces, parseStarts, parseTrails, tripMetres, type ActivityFilter, type Range, type TrailEntry, type TrailsFile } from '../../core/routes/list';
import { hoursAlong, keyPoints, LAKE_NEAR_M, POINT_KINDS, POINTS_ON, ROUTE_STEP_M, routeSamples, shapeOf, LOOP_M, streamCrossings, totals, type Pace, type Place, type PointKind, type Shape } from '../../core/routes/route';
import { formatCalendarDay, formatDistance, formatDuration, formatElevation, formatIsoDay } from '../../core/units/format';
import { elevationMosaic, type Mosaic } from '../map/elevation';
import type { Theme } from '../theme/tokens';
import { doneOnes, emptyBook, hikeNumbers, isDay, MAX_FILE_BYTES, MAX_HIKES, MAX_NAME, MAX_NOTE, bookText, merged, NotKept, readBook, savedOnes, walked, withHike, withoutHike, type HikeBook, type SavedHike } from '../../core/routes/saved';
import { drawCard, SHAPE_LABEL, type CardRoute, type CardView, type FilterId, type ListItem, type ListTab, type MineView } from './card';
import { changeHikes, handOver, loadHikes, Unreadable } from './hike-store';
import { fineHeights } from './ground';
import { routeMap } from './map-line';
import { followTrail, placesIn, streamsIn, trailUnder } from './pick';
import { pointWeather, setRouteInUse, type PointWeather, type WatchContext } from '../../core/routes/weather';
import type { PointSeries } from '../../core/vocabulary';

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

/** What a hike to a place is called in the list. */
const PLACE_HIKE: Record<NonNullable<TrailEntry['place']>, string> = { peak: 'Hike to a peak', lake: 'Hike to a lake', hut: 'Hike to a hut', camp: 'Hike, camping' };

/** A hike's trails, the first two by name: "Via A, B and 3 more". */
function viaText(via: readonly string[]): string {
  if (!via.length) return '';
  const shown = via.slice(0, 2).join(', ');
  return via.length > 2 ? `Via ${shown} and ${via.length - 2} more` : `Via ${shown}`;
}

/**
 * Heights are read for this many of the closest trails in the list, one at a
 * time. It was 30 at zoom 12 until Dec 13: with the hikes (long, so many
 * terrain pieces each) that held hundreds of megabytes at once, more than an
 * iPhone gives a web app, and it stopped the app from opening (Kaden, Dec 13).
 */
const MEASURED = 12;
const LIST_ZOOM = 11;
/** Room round a route on the map. On the right, clear of the map's buttons, so no point to drag sits under them (Dec 22 2026). */
const FIT = { top: 130, bottom: 32, left: 40, right: 90 };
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

export interface Routes {
  /** A tap on the map while the layer shows: true when the layer used it (the pin stays). */
  tapped(point: { x: number; y: number }): boolean;
  addLayers(before: string | undefined, theme: Theme): void;
  recolour(theme: Theme): void;
  /** The layer shown or hidden. */
  shown(on: boolean): void;
  /** Draw the card again (time zone, units, the cursor moved). */
  redraw(): void;
  /** Data arrived that the card may show. */
  dataCame(): void;
}

interface Measured { up: number; hours: number; profile: number[] }

export function setupRoutes(opts: {
  map: MapLibreMap; cursor: TimeCursor; card: HTMLElement; more: HTMLElement; active: () => boolean; onCardSize: () => void;
  points: () => Record<string, string | boolean>; setPoints: (on: Record<string, boolean>) => void;
  /** The pin's model column for the key points' weather (null until it is in), and the model's ground there. */
  weather?: () => { series: PointSeries; ground: number } | null;
  /** What makes a watch line at a point: dark, avalanche danger, snow lying. */
  watch?: (lng: number, lat: number, z: number, t: Date) => WatchContext;
}): Routes {
  const { map, cursor, card, more } = opts;
  const line = routeMap(map);
  let mode: 'browse' | 'busy' | 'failed' | 'route' | 'draw' = 'browse';
  /** What a route was made from, so its shape can be changed (Kaden, Dec 13): the way out, as picked or drawn. */
  interface Base { name: string; line: LngLat[]; places: Place[]; asDrawn: boolean; via: string; fromStart: boolean; /** The points it was drawn or edited with. */ stops?: Stops; edited?: boolean; /** The saved hike it came from. */ hike?: string }
  type Route = CardRoute & { line: LngLat[]; places: Place[]; turn: number; base: Base; /** Changed since it was saved. */ changed: boolean };
  let route: Route | null = null;
  /** Why the shape asked for could not be made, shown on the card until the next route. */
  let shapeNote = '';
  let busyName = '';
  let failedText = '';
  let pace: Pace = 'moderate';
  let scrubAt: number | null = null;
  let seq = 0;
  /** The kinds of point the card marks: each kind's saved choice, or its default. */
  const shownPoints = (): Set<PointKind> => {
    const saved = opts.points();
    return new Set(POINT_KINDS.filter((k) => (typeof saved[k] === 'boolean' ? saved[k] : POINTS_ON.includes(k))));
  };

  // The list (concept D).
  let trails: TrailEntry[] | null = null;
  /** Named places from the trails file: key points are named even where the map has not loaded its places. */
  let filePlaces: Place[] = [];
  /** Logical starts from the trails file (car parks, trailheads, lodges, ski areas, campsites, trail ends at roads). */
  let fileStarts: LngLat[] = [];
  let trailsFailed = false;
  const browse = { query: '', activity: 'any' as ActivityFilter, length: ANY as Range, gain: ANY as Range, menu: null as FilterId | null };
  const measured = new Map<number, Measured>();
  const queue: TrailEntry[] = [];
  let measuring = false;

  // My hikes (Kaden, Dec 22 2026): saved for later, and done. Kept on this phone only (hike-store.ts).
  let book: HikeBook = emptyBook();
  /** Hikes in the file that could not be read. */
  let skipped = 0;
  let bookState: 'no' | 'reading' | 'ready' | 'failed' = 'no';
  let tab: ListTab = 'find';
  const my = { busy: false, message: '', removed: null as SavedHike | null, problem: '' };
  const numbers = new Map<string, { at: number; n: ReturnType<typeof hikeNumbers> }>();

  // Drawing, and editing a route already made (Kaden, Dec 22 2026): the same points and card, but its points can
  // also be dragged, picked and taken away. `edit` is the route being changed, with its line as it was.
  const none = (): Stops => ({ points: [], legs: [] });
  const draw = { follow: true, stops: none(), past: [] as Stops[], picked: null as number | null, edit: null as { route: Route; line: LngLat[] } | null, note: '', stats: null as Measured & { m: number; down: number } | null, reading: false };
  let drawSeq = 0;


  const steps = () => cursor.allSteps;
  const index = () => { const t = cursor.time?.getTime(); return t === undefined ? -1 : steps().findIndex((x) => x.getTime() === t); };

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
        const step = Math.max(1, Math.floor(samples.length / 40));
        measured.set(t.id, { up: totals(samples).up, hours: hrs[hrs.length - 1]!, profile: samples.filter((_, i) => i % step === 0).map((x) => x.e) });
      } catch {
        measured.set(t.id, { up: NaN, hours: NaN, profile: [] });
      }
      if (opts.active() && mode === 'browse') redrawSoon();
    }
    measuring = false;
  }

  /** One redraw for a few heights arriving close together, never while the map moves. */
  let soon = 0;
  function redrawSoon() {
    if (soon) return;
    soon = window.setTimeout(() => {
      soon = 0;
      if (opts.active() && mode === 'browse' && !map.isMoving()) redraw();
    }, 400);
  }

  const counts = () => ({ saved: savedOnes(book).length, done: doneOnes(book).length });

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

  /** The saved or the completed hikes. */
  const myView = (): CardView => {
    void readHikes();
    const all = tab === 'done' ? doneOnes(book) : savedOnes(book);
    const shown = all.filter((h) => nameMatches(browse.query, h.name));
    const word = tab === 'done' ? 'completed' : 'saved';
    const items: ListItem[] = shown.map((h) => {
      const n = numbersOf(h);
      return {
        id: h.id, name: h.name, via: h.note, shape: h.line, profile: n.profile,
        meta: `${SHAPE_LABEL[h.shape]} · ${h.done ? dayText(h.done) : `Saved ${dayText(formatIsoDay(new Date(h.savedAt)))}`}`,
        line: `${formatDistance(n.m / 1000)} · ${formatElevation(n.up)} up · ${formatDuration(n.hours)}`,
      };
    });
    const empty = bookState === 'failed' ? 'Your hikes could not be read from this phone. Close the app and open it again, or restore a backup.'
      : all.length ? 'None of these match. Try another name.'
      : tab === 'done' ? 'Nothing here yet. Open a route, pull the card up and tap Mark as done.' : 'Nothing here yet. Open a route and tap the bookmark to keep it for later.';
    const since = book.changes ? `, ${book.changes} ${book.changes === 1 ? 'change' : 'changes'} since` : '';
    const backup = book.backedUpAt ? `Last backup ${dayText(formatIsoDay(new Date(book.backedUpAt)))}${since}.`
      : book.hikes.length ? 'Not backed up yet. Your hikes are only on this phone.' : 'Moving from another phone? Restore the backup made there.';
    return {
      kind: 'browse', tab, counts: counts(), ...browse, items, empty,
      count: bookState === 'reading' ? 'Reading your hikes…' : `${shown.length} ${word} ${shown.length === 1 ? 'hike' : 'hikes'}`,
      mine: { backup, any: book.hikes.length > 0, busy: my.busy, message: my.message || (skipped ? `${skipped} ${skipped === 1 ? 'hike' : 'hikes'} could not be read. The others are here.` : ''), canUndo: my.removed !== null },
    };
  };

  /** The route on the card, among my hikes. */
  const mineView = (r: Route): MineView => {
    const h = r.base.hike ? book.hikes.find((x) => x.id === r.base.hike) : undefined;
    const today = formatIsoDay(new Date());
    return { state: !h ? 'none' : h.done ? 'done' : 'saved', changed: r.changed, name: h?.name ?? r.name, done: h?.done ?? '', today, note: h?.note ?? '', problem: my.problem };
  };

  const listView = (): CardView => {
    if (tab !== 'find') return myView();
    void readHikes();
    const find = { tab, counts: counts(), mine: null };
    if (!trails) {
      if (!trailsFailed) void loadTrails();
      return { kind: 'browse', ...find, ...browse, items: [], count: trailsFailed ? 'No list' : 'Reading the trails…', empty: trailsFailed ? 'The list of trails could not be read. You can still tap a trail on the map.' : '' };
    }
    const b = map.getBounds();
    const c = map.getCenter();
    const ask = { ...browse, view: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] as [number, number, number, number], centre: [c.lng, c.lat] as LngLat, climbOf: (t: TrailEntry) => measured.get(t.id)?.up };
    const items = listTrails(trails, ask);
    // Heights for the closest ones, whatever the climb filter, so it can sort them.
    // Only what is closest now: trails from earlier views are dropped.
    queue.length = 0;
    for (const t of listTrails(trails, { ...ask, gain: ANY }, MEASURED)) if (!measured.has(t.id)) queue.push(t);
    void measure();
    const typed = browse.query.trim().length > 0;
    const anyFilter = browse.activity !== 'any' || !isAny(browse.length) || !isAny(browse.gain);
    const n = items.length;
    const count = `${n >= 50 ? '50+' : n} ${n === 1 ? 'route' : 'routes'}${typed ? '' : ' in view'}`;
    const empty = typed || anyFilter ? 'No routes match. Clear a filter, try another name, or draw your own with the pencil.'
      : 'No trails listed here. The list covers the map’s detail areas (Sea to Sky, the North Shore and Kootenay Pass). Tap a trail on the map, or draw your own with the pencil.';
    const kx = 111_320 * Math.cos((c.lat * Math.PI) / 180);
    const here = (t: TrailEntry) => {
      let away = Infinity;
      for (const [x, y] of t.line) away = Math.min(away, Math.hypot((x - c.lng) * kx, (y - c.lat) * 111_320));
      return away < 200 ? 'here' : `${formatDistance(away / 1000)} away`;
    };
    const list: ListItem[] = items.map((t) => {
      const m = measured.get(t.id);
      const dist = formatDistance(tripMetres(t) / 1000);
      const known = m !== undefined && Number.isFinite(m.up);
      return {
        id: t.id,
        name: t.name,
        meta: `${t.place ? PLACE_HIKE[t.place] : t.camp ? 'Hike, camping' : 'Hike'} · ${SHAPE_LABEL[t.shape]} · ${here(t)}`,
        via: viaText(t.via),
        line: known ? `${dist} · ${formatElevation(m.up)} up · ${formatDuration(m.hours)}` : `${dist} · reading heights…`,
        shape: t.line,
        profile: known ? m.profile : null,
      };
    });
    return { kind: 'browse', ...find, ...browse, items: list, count, empty };
  };

  /** The shape an edited route will have: the one it had, unless its ends now meet or a loop was opened. */
  function editedShape(was: Shape, all: readonly LngLat[]): Shape {
    if (shapeOf(all) === 'loop' && lineLength(all) > 2 * LOOP_M) return 'loop';
    return was === 'loop' ? 'one-way' : was;
  }

  const drawView = (): CardView => {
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
      const hrs = hoursAlong(samples, 'hike', pace);
      draw.stats = { m: t.m, up: t.up, down: t.down, hours: hrs[hrs.length - 1]!, profile: [] };
    } catch {
      if (mine !== drawSeq) return;
      draw.stats = null;
    }
    draw.reading = false;
    if (mode === 'draw') redraw();
  }

  /** The route's points with their arrival times, for every layer's "Along the route" chart (core/routes/weather.ts). */
  const publish = () => {
    if (!route) { setRouteInUse(null); return; }
    const start = (cursor.time ?? new Date()).getTime();
    const r = route;
    setRouteInUse({
      name: r.name, fallback: false,
      points: r.samples.map((x, k) => ({ lng: x.lng, lat: x.lat, d: x.d, e: x.e, t: new Date(start + r.hours[k]! * 3_600_000) })),
      keys: r.keys.map((k) => ({ i: k.i, n: k.n, name: k.name })),
    });
  };

  /** Each key point's weather at its height and arrival time (Round 5 tiles), or null until the pin's column is in. */
  const keyWeather = (r: CardRoute): (PointWeather | null)[] | null => {
    const w = opts.weather?.();
    if (!w) return null;
    const start = (cursor.time ?? new Date()).getTime();
    return r.keys.map((k) => {
      const x = r.samples[k.i]!;
      const t = new Date(start + r.hours[k.i]! * 3_600_000);
      return pointWeather(w.series, x.e, t, w.ground, opts.watch?.(x.lng, x.lat, x.e, t) ?? { dark: false, danger: null, snowLying: false });
    });
  };

  const cardView = (): CardView => {
    if (mode === 'route' && route) {
      publish();
      route.weather = keyWeather(route);
      const i = index();
      return { kind: 'route', route, start: cursor.time ?? new Date(), pace, at: scrubAt, canEarlier: i > 0, canLater: i >= 0 && i < steps().length - 1, points: shownPoints(), shapes: shapesFor(route.base), shapeNote, mine: mineView(route) };
    }
    if (mode === 'busy') return { kind: 'busy', name: busyName };
    if (mode === 'failed') return { kind: 'failed', text: failedText };
    if (mode === 'draw') return drawView();
    return listView();
  };

  const showDrawing = (stops = draw.stops) => {
    const all = lineOf(stops);
    // A loop's first point is also its last: one mark. An edited route's points are numbered, as the card names the picked one.
    const marks = isClosed(stops) ? stops.points.slice(0, -1) : stops.points;
    line.show(all.length > 1 ? all : null, marks.map(([lng, lat], i) => ({ lng, lat, n: draw.edit ? String(i + 1) : '', picked: i === draw.picked })));
  };

  const back = () => { ++seq; route = null; setRouteInUse(null); mode = 'browse'; scrubAt = null; line.show(null, []); document.body.dataset.route = ''; redraw(); };

  /** What the route card on screen says that can change as data comes in. */
  const saysNow = (r: CardRoute) => {
    const i = index();
    return JSON.stringify([seq, keyWeather(r), cursor.time, i > 0, i >= 0 && i < steps().length - 1]);
  };
  let said = '';
  /** A field of the card is being typed in: drawing the card again would take it from under the keyboard. */
  const typing = () => document.activeElement?.classList.contains('route-field-input') ?? false;
  /**
   * New data somewhere in the app: the route card is drawn again only when it
   * changes what the card says. Drawing it anew swaps the graph from under a
   * finger, and many answers (air quality, the sun, observed rain) change nothing here.
   */
  function dataCame() {
    if (!opts.active() || typing()) return;
    if (mode === 'route' && route && saysNow(route) === said) { publish(); return; }
    redraw();
  }

  function redraw() {
    if (!opts.active()) return;
    said = mode === 'route' && route ? saysNow(route) : '';
    document.body.dataset.routes = mode;
    const h = card.offsetHeight;
    drawCard(card, more, cardView(), {
      close: back,
      earlier: () => { cursor.stepBy(-1); },
      later: () => { cursor.stepBy(1); },
      pace: (p) => { pace = p; if (route) route.hours = hoursAlong(route.samples, route.activity, pace); redraw(); },
      scrub: (i) => {
        scrubAt = i;
        const s = route && i !== null ? route.samples[i] : null;
        line.cursor(s ? { lng: s.lng, lat: s.lat } : null);
      },
      shape: (to) => reshape(to),
      reverse: () => reverse(),
      point: (kind) => {
        const on = !shownPoints().has(kind);
        opts.setPoints({ [kind]: on });
        if (route) {
          route.keys = keyPoints(route.samples, route.shape, route.turn, route.places, shownPoints());
          line.show(route.line, mapPoints(route));
        }
        redraw();
      },
      query: (text) => { browse.query = text; redraw(); },
      menu: (id) => { browse.menu = id; redraw(); },
      filter: (id, value) => {
        if (id === 'activity') browse.activity = value as ActivityFilter;
        browse.menu = null;
        redraw();
      },
      range: (id, value) => { browse[id] = value; redraw(); },
      reset: () => { browse.activity = 'any'; browse.length = ANY; browse.gain = ANY; browse.menu = null; redraw(); },
      pick: (id) => {
        if (typeof id === 'string') { const h = book.hikes.find((x) => x.id === id); if (h) openHike(h); return; }
        const t = trails?.[id];
        if (t) void pickEntry(t);
      },
      tab: (to) => { tab = to; browse.query = ''; browse.menu = null; my.message = ''; my.removed = null; redraw(); },
      save: () => void keepRoute(),
      markDone: () => void keepRoute(formatIsoDay(new Date())),
      removeHike: () => void removeHike(),
      again: () => void hikeAgain(),
      field: (id, value) => void changeField(id, value),
      undoRemove: () => {
        const h = my.removed;
        my.removed = null;
        my.message = '';
        if (h) void keep((b) => withHike(b, h)).then(redraw);
      },
      backup: () => void makeBackup(),
      restore: (file) => void restore(file),
      draw: () => startDrawing(),
      drawFollow: (on) => { draw.follow = on; redraw(); },
      drawUndo: () => { const before = draw.past.pop(); if (before) { draw.note = ''; useStops(before); } },
      drawRemove: () => { if (draw.picked !== null) changeStops(removed(draw.stops, draw.picked, joinPoints)); },
      drawDone: () => finishDrawing(),
      drawCancel: () => { if (draw.edit) stopEditing(); else { ++drawSeq; back(); } },
      edit: () => startEditing(),
    });
    if (card.offsetHeight !== h) opts.onCardSize();
  }

  const mapPoints = (r: CardRoute) => {
    // Points at the same spot (the start and the return) share one mark: "1 · 5".
    const marks: { lng: number; lat: number; n: string }[] = [];
    for (const k of r.keys) {
      const s = r.samples[k.i]!;
      const same = marks.find((m) => Math.abs(m.lng - s.lng) < 1e-5 && Math.abs(m.lat - s.lat) < 1e-5);
      if (same) same.n += ` · ${k.n}`; else marks.push({ lng: s.lng, lat: s.lat, n: String(k.n) });
    }
    return marks;
  };

  const nameOnPage = (r: Route) => { document.body.dataset.route = `${r.name}|${Math.round(lineLength(r.line))}`; };

  /** What is kept of the route on the card. */
  function hikeFrom(r: Route, id: string, was: SavedHike | undefined, done: string | null): SavedHike {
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
      places: [...near.values()].map((x) => x.p), savedAt: was?.savedAt ?? now, changedAt: now, done: done ?? was?.done ?? null, note: was?.note ?? '',
    };
  }

  /** The route on the card saved, its changes kept, or marked as done. */
  async function keepRoute(done: string | null = null) {
    const r = route;
    if (!r) return;
    const id = r.base.hike ?? crypto.randomUUID();
    // Made from the list as it is when its turn comes: a note typed a moment before is still being kept.
    if (await keep((b) => withHike(b, hikeFrom(r, id, b.hikes.find((x) => x.id === id), done)))) {
      r.base.hike = id;
      r.changed = false;
      r.name = r.base.name = book.hikes.find((x) => x.id === id)!.name;
      if (route === r) nameOnPage(r);
    }
    redraw();
  }

  async function removeHike() {
    const r = route, id = r?.base.hike;
    if (!r || !id) return;
    let h: SavedHike | undefined;
    if (!(await keep((b) => { h = b.hikes.find((x) => x.id === id); return withoutHike(b, id); }))) { redraw(); return; }
    if (!h) return;
    delete r.base.hike;
    r.changed = false;
    my.removed = h;
    my.message = `Removed ${h.name}.`;
    // From its list, the card goes back there, where Undo is; otherwise the route stays, unsaved.
    if (route === r && tab !== 'find') back(); else redraw();
  }

  /** A completed hike put on the saved list as well, as a hike of its own. */
  async function hikeAgain() {
    const id = route?.base.hike, now = Date.now();
    let h: SavedHike | undefined;
    if (!(await keep((b) => { h = b.hikes.find((x) => x.id === id); return h ? withHike(b, { ...h, id: crypto.randomUUID(), done: null, note: '', savedAt: now, changedAt: now }) : b; }))) { redraw(); return; }
    if (!h) return;
    tab = 'saved';
    my.removed = null;
    my.message = `${h.name} is on your saved list again.`;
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

  /** A saved or completed hike on its card, with the heights kept with it. */
  function openHike(h: SavedHike) {
    ++seq;
    scrubAt = null;
    shapeNote = '';
    my.message = my.problem = '';
    my.removed = null;
    const { samples, turn } = walked(h);
    const base: Base = { name: h.name, line: h.out ?? h.line, places: h.places, asDrawn: h.asDrawn, via: h.via, fromStart: h.fromStart, edited: h.edited, hike: h.id, ...(h.stops ? { stops: h.stops } : {}) };
    const all = [...h.places, ...filePlaces];
    route = { name: h.name, activity: h.activity, shape: h.shape, edited: h.edited, samples, totals: totals(samples), keys: keyPoints(samples, h.shape, turn, all, shownPoints()), hours: hoursAlong(samples, h.activity, pace), line: h.line, places: all, turn, via: h.via, base, changed: false, ground: h.ground, refining: h.ground === null };
    mode = 'route';
    line.show(h.line, mapPoints(route));
    nameOnPage(route);
    redraw();
    const [w, s, e, n] = boxOf(h.line);
    map.fitBounds([[w, s], [e, n]], { padding: FIT, maxZoom: 15, duration: 600 });
    // Kept before the finest heights were read, or without a signal: read now, and kept with it.
    if (!h.ground) void refine(route);
  }

  async function makeBackup() {
    my.message = '';
    my.removed = null;
    my.busy = true;
    redraw();
    try {
      ({ book } = await loadHikes());
      if (await handOver(`tempest-hikes-${formatIsoDay(new Date())}.json`, bookText(book))) {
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

  /** A line becomes the route card and the route on the map. */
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
      const { samples, shape, turn } = routeSamples(trail, heights, ROUTE_STEP_M, asDrawn, fromStart, force);
      const all = [...places, ...filePlaces, ...streamCrossings(trail, streamsIn(map))];
      const keys = keyPoints(samples, shape, turn, all, shownPoints());
      const b = base ?? { name, line: trail, places, asDrawn, via, fromStart };
      route = { name, activity: 'hike', shape, edited: base?.edited ?? false, samples, totals: totals(samples), keys, hours: hoursAlong(samples, 'hike', pace), line: trail, places: all, turn, via, base: b, changed: b.hike !== undefined, ground: null, refining: true };
      my.problem = '';
      if (!base) shapeNote = '';
      mode = 'route';
      line.show(trail, mapPoints(route));
      nameOnPage(route);
      redraw();
      const [w, s, e, n] = boxOf(trail);
      map.fitBounds([[w, s], [e, n]], { padding: FIT, maxZoom: 15, duration: 600 });
      void refine(route, heights);
    } catch {
      if (mine !== seq) return;
      mode = 'failed';
      failedText = 'The heights for this route could not be read. Try again with a connection, or on a saved area.';
      redraw();
    }
  }

  /**
   * The route on the card measured again on the finest ground there is
   * (ground.ts), the way it is walked now. Without a signal its heights stay
   * as they are.
   */
  async function refine(r: Route, coarse?: (lng: number, lat: number) => number) {
    // The line runs the way the samples do: a trail may have been turned round to start at its lower end.
    const from: LngLat = [r.samples[0]!.lng, r.samples[0]!.lat], end = r.line[r.line.length - 1]!;
    const way = metres(from, r.line[0]!) <= metres(from, end) ? r.line : [...r.line].reverse();
    try {
      const fine = await fineHeights(way, coarse ?? await heightsFor(way));
      if (route !== r) return;
      const { samples, turn } = routeSamples(way, fine.heightAt, ROUTE_STEP_M, true, true, r.shape, fine.measured);
      // A finger's place on the graph is a sample's number.
      if (samples.length !== r.samples.length) scrubAt = null;
      Object.assign(r, { samples, turn, ground: fine.ground, totals: totals(samples), keys: keyPoints(samples, r.shape, turn, r.places, shownPoints()), hours: hoursAlong(samples, r.activity, pace) });
      line.show(r.line, mapPoints(r));
      // Saved already, and not changed since: its heights are kept with it.
      const id = r.base.hike;
      if (id && !r.changed) void keep((b) => { const h = b.hikes.find((x) => x.id === id); return h ? withHike(b, hikeFrom(r, id, h, null)) : b; });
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
    const outEnd = r.shape === 'out-and-back' ? r.turn : r.samples.length - 1;
    const walked: LngLat[] = r.samples.slice(0, outEnd + 1).map((x) => [x.lng, x.lat] as LngLat).reverse();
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

  const startBusy = (name: string) => {
    const mine = ++seq;
    busyName = name;
    mode = 'busy';
    route = null;
    scrubAt = null;
    line.show(null, []);
    redraw();
    return mine;
  };

  /** A trail tapped on the map: followed and joined, then shown. */
  async function pick(near: LngLat) {
    const mine = startBusy('Finding the trail');
    const found = await followTrail(map, near, (n) => { if (mine === seq) { busyName = n; redraw(); } });
    if (mine !== seq) return;
    if (!found) { mode = 'browse'; redraw(); return; }
    await show(found.name, found.line, found.places, false, mine);
  }

  /** A trail picked from the list: the map goes there (so its places are read), then it is shown. */
  async function pickEntry(t: TrailEntry) {
    const mine = startBusy(t.name);
    const [w, s, e, n] = t.bbox;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 6000);
      map.once('moveend', () => map.once('idle', () => { clearTimeout(timer); resolve(); }));
      map.fitBounds([[w, s], [e, n]], { padding: FIT, maxZoom: 15, duration: 600 });
    });
    if (mine !== seq) return;
    // A hike ends at its place: it names the turnaround.
    const end = t.line[t.line.length - 1]!;
    const own: Place[] = t.place ? [{ name: t.name, kind: t.place, lng: end[0], lat: end[1] }] : [];
    await show(t.name, t.line, [...own, ...placesIn(map)], false, mine, t.via.length ? `Via ${t.via.join(', ')}` : '', t.place !== null);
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
    const perPixel = (40_075_016 * Math.cos((at[1] * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
    return Math.max(25, 30 * perPixel);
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
    ++seq;
    route = null;
    scrubAt = null;
    draw.edit = edit;
    // A picked route runs on trails: editing starts by following them, whatever the last drawing did.
    if (edit) draw.follow = true;
    draw.past = [];
    draw.note = '';
    draw.stats = null;
    mode = 'draw';
    document.body.dataset.route = '';
    useStops(stops);
  }

  /** The route card's pencil: the way out (or the whole of a loop) with points to change it by. */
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
    route = draw.edit.route;
    mode = 'route';
    line.show(route.line, mapPoints(route));
    nameOnPage(route);
    redraw();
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

  cursor.subscribe(() => { if (mode === 'route' && !typing()) redraw(); });
  map.on('moveend', () => { if (mode === 'browse' && !typing()) redraw(); });

  return {
    tapped(point) {
      if (!opts.active()) return false;
      const g = map.unproject([point.x, point.y]);
      if (mode === 'draw') {
        // A short drag also ends in a tap: it has moved its point already.
        if (performance.now() - droppedAt < 400) return true;
        if (draw.edit) tapEditing(point, [g.lng, g.lat]); else addPoint([g.lng, g.lat]);
        return true;
      }
      if (!trailUnder(map, point)) return false;
      void pick([g.lng, g.lat]);
      return true;
    },
    addLayers: (before, theme) => line.addLayers(before, theme),
    recolour: (theme) => { line.recolour(theme); redraw(); },
    shown(on) {
      line.visible(on);
      if (on) redraw();
    },
    redraw,
    dataCame,
  };
}
