// The Routes layer's part of the app (Dec 12 2026). The card opens on the list
// (concept D): search every named trail, filter, and pick one; or tap a trail on
// the map; or draw your own with the pencil beside the search. A picked route's heights are read
// from the map's terrain, and the route card (concept E) and the line on the map
// show it. The start time is the app's one time cursor: the card's − and + step
// it, as the time bar would.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { TimeCursor } from '../../core/time/cursor';
import { mercX, mercY } from '../../core/geo/mercator';
import { lineLength, wayAlong, type LngLat } from '../../core/routes/join';
import { listTrails, parseTrails, tripMetres, type ActivityFilter, type GainFilter, type LengthFilter, type TrailEntry, type TrailsFile } from '../../core/routes/list';
import { hoursAlong, keyPoints, routeSamples, totals, type Pace, type Place } from '../../core/routes/route';
import { formatDistance, formatDuration, formatElevation } from '../../core/units/format';
import { elevationMosaic, type Mosaic } from '../map/elevation';
import type { Theme } from '../theme/tokens';
import { drawCard, SHAPE_LABEL, type CardRoute, type CardView, type FilterId, type ListItem } from './card';
import { routeMap } from './map-line';
import { followTrail, placesIn, trailUnder } from './pick';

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

/** A line's heights from the terrain (zoom 12, one value about every 20 m). */
async function heightsFor(line: readonly LngLat[]) {
  return heightsFrom(await elevationMosaic(boxOf(line, 0.002), 12));
}

/** Heights are read for this many of the closest trails in the list. */
const MEASURED = 30;
const FIT = { top: 130, bottom: 32, left: 40, right: 40 };

export interface Routes {
  /** A tap on the map while the layer shows: true when the layer used it (the pin stays). */
  tapped(point: { x: number; y: number }): boolean;
  addLayers(before: string | undefined, theme: Theme): void;
  recolour(theme: Theme): void;
  /** The layer shown or hidden. */
  shown(on: boolean): void;
  /** Draw the card again (time zone, units, the cursor moved). */
  redraw(): void;
}

interface Measured { up: number; hours: number; profile: number[] }

export function setupRoutes(opts: { map: MapLibreMap; cursor: TimeCursor; card: HTMLElement; more: HTMLElement; active: () => boolean; onCardSize: () => void }): Routes {
  const { map, cursor, card, more } = opts;
  const line = routeMap(map);
  let mode: 'browse' | 'busy' | 'failed' | 'route' | 'draw' = 'browse';
  let route: (CardRoute & { line: LngLat[] }) | null = null;
  let busyName = '';
  let failedText = '';
  let pace: Pace = 'moderate';
  let scrubAt: number | null = null;
  let seq = 0;

  // The list (concept D).
  let trails: TrailEntry[] | null = null;
  let trailsFailed = false;
  const browse = { query: '', activity: 'any' as ActivityFilter, length: 'any' as LengthFilter, gain: 'any' as GainFilter, menu: null as FilterId | null };
  const measured = new Map<number, Measured>();
  const queue: TrailEntry[] = [];
  let measuring = false;

  // Drawing.
  const draw = { follow: true, points: [] as LngLat[], legs: [] as LngLat[][], note: '' };


  const steps = () => cursor.allSteps;
  const index = () => { const t = cursor.time?.getTime(); return t === undefined ? -1 : steps().findIndex((x) => x.getTime() === t); };

  async function loadTrails() {
    if (trails || trailsFailed) return;
    try {
      const r = await fetch(new URL('places/trails.json', document.baseURI).href);
      if (!r.ok) throw new Error(String(r.status));
      trails = parseTrails(await r.json() as TrailsFile);
    } catch {
      trailsFailed = true;
    }
    redraw();
  }

  /** Read the heights of the closest trails, one at a time, and redraw as each arrives. */
  async function measure() {
    if (measuring) return;
    measuring = true;
    while (queue.length) {
      const t = queue.shift()!;
      if (measured.has(t.id)) continue;
      try {
        const { samples } = routeSamples(t.line, await heightsFor(t.line), 25);
        const hrs = hoursAlong(samples, 'hike', 'moderate');
        const step = Math.max(1, Math.floor(samples.length / 40));
        measured.set(t.id, { up: totals(samples).up, hours: hrs[hrs.length - 1]!, profile: samples.filter((_, i) => i % step === 0).map((x) => x.e) });
      } catch {
        measured.set(t.id, { up: NaN, hours: NaN, profile: [] });
      }
      if (opts.active() && mode === 'browse') redraw();
    }
    measuring = false;
  }

  const listView = (): CardView => {
    if (!trails) {
      if (!trailsFailed) void loadTrails();
      return { kind: 'browse', ...browse, items: [], count: trailsFailed ? 'No list' : 'Reading the trails…', empty: trailsFailed ? 'The list of trails could not be read. You can still tap a trail on the map.' : '' };
    }
    const b = map.getBounds();
    const c = map.getCenter();
    const ask = { ...browse, view: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] as [number, number, number, number], centre: [c.lng, c.lat] as LngLat, climbOf: (t: TrailEntry) => measured.get(t.id)?.up };
    const items = listTrails(trails, ask);
    // Heights for the closest ones, whatever the climb filter, so it can sort them.
    for (const t of listTrails(trails, { ...ask, gain: 'any' }, MEASURED)) if (!measured.has(t.id) && !queue.includes(t)) queue.push(t);
    void measure();
    const typed = browse.query.trim().length > 0;
    const anyFilter = browse.activity !== 'any' || browse.length !== 'any' || browse.gain !== 'any';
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
        meta: `${t.camp ? 'Hike, camping' : 'Hike'} · ${SHAPE_LABEL[t.shape]} · ${here(t)}`,
        line: known ? `${dist} · ${formatElevation(m.up)} up · ${formatDuration(m.hours)}` : `${dist} · reading heights…`,
        shape: t.line,
        profile: known ? m.profile : null,
      };
    });
    return { kind: 'browse', ...browse, items: list, count, empty };
  };

  const drawView = (): CardView => {
    const all = draw.legs.flat();
    const text = draw.points.length >= 2 ? `${formatDistance(lineLength(all) / 1000)} so far` : draw.points.length ? 'Tap the next point' : 'Tap the map to start your route';
    return { kind: 'draw', follow: draw.follow, points: draw.points.length, line: text, note: draw.note };
  };

  const cardView = (): CardView => {
    if (mode === 'route' && route) {
      const i = index();
      return { kind: 'route', route, start: cursor.time ?? new Date(), pace, at: scrubAt, canEarlier: i > 0, canLater: i >= 0 && i < steps().length - 1 };
    }
    if (mode === 'busy') return { kind: 'busy', name: busyName };
    if (mode === 'failed') return { kind: 'failed', text: failedText };
    if (mode === 'draw') return drawView();
    return listView();
  };

  const showDrawing = () => {
    const all = draw.legs.flat();
    line.show(all.length > 1 ? all : null, draw.points.map(([lng, lat]) => ({ lng, lat, n: '' })));
  };

  const back = () => { ++seq; route = null; mode = 'browse'; scrubAt = null; line.show(null, []); document.body.dataset.route = ''; redraw(); };

  function redraw() {
    if (!opts.active()) return;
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
        redraw();
      },
      query: (text) => { browse.query = text; redraw(); },
      menu: (id) => { browse.menu = id; redraw(); },
      filter: (id, value) => {
        if (id === 'activity') browse.activity = value as ActivityFilter;
        if (id === 'length') browse.length = value as LengthFilter;
        if (id === 'gain') browse.gain = value as GainFilter;
        browse.menu = null;
        redraw();
      },
      reset: () => { browse.activity = 'any'; browse.length = 'any'; browse.gain = 'any'; browse.menu = null; redraw(); },
      pick: (id) => { const t = trails?.[id]; if (t) void pickEntry(t); },
      draw: () => startDrawing(),
      drawFollow: (on) => { draw.follow = on; redraw(); },
      drawUndo: () => { draw.points.pop(); draw.legs.pop(); draw.note = ''; showDrawing(); redraw(); },
      drawDone: () => {
        const all = draw.legs.flat();
        const mine = ++seq;
        mode = 'busy';
        busyName = 'Your route';
        redraw();
        void show('Your route', all, placesIn(map), true, mine);
      },
      drawCancel: () => { draw.points = []; draw.legs = []; draw.note = ''; back(); },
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

  /** A line becomes the route card and the route on the map. */
  async function show(name: string, trail: LngLat[], places: Place[], asDrawn: boolean, mine: number) {
    try {
      const heights = await heightsFor(trail);
      if (mine !== seq) return;
      const { samples, shape, turn } = routeSamples(trail, heights, 20, asDrawn);
      const keys = keyPoints(samples, shape, turn, places);
      route = { name, activity: 'hike', shape, samples, totals: totals(samples), keys, hours: hoursAlong(samples, 'hike', pace), line: trail };
      mode = 'route';
      line.show(trail, mapPoints(route));
      document.body.dataset.route = `${name}|${Math.round(lineLength(trail))}`;
      redraw();
      const [w, s, e, n] = boxOf(trail);
      map.fitBounds([[w, s], [e, n]], { padding: FIT, maxZoom: 15, duration: 600 });
    } catch {
      if (mine !== seq) return;
      mode = 'failed';
      failedText = 'The heights for this route could not be read. Try again with a connection, or on a saved area.';
      redraw();
    }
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
    await show(t.name, t.line, placesIn(map), false, mine);
  }

  /** A tap while drawing: the next point, joined along the trails when asked and where they join. */
  function addPoint(p: LngLat) {
    const prev = draw.points[draw.points.length - 1];
    draw.note = '';
    let leg: LngLat[] = [p];
    if (prev) {
      leg = [prev, p];
      if (draw.follow) {
        const lines = map.querySourceFeatures('protomaps', { sourceLayer: 'roads', filter: ['==', ['get', 'kind'], 'path'] })
          .flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates as LngLat[]] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates as LngLat[][] : []));
        const way = wayAlong(lines, prev, p);
        if (way) leg = way; else draw.note = 'No trail joins those two points on the map here, so that stretch is a straight line.';
      }
    }
    draw.points.push(p);
    draw.legs.push(prev ? leg.slice(1) : leg);
    showDrawing();
    redraw();
  }

  function startDrawing() {
    ++seq;
    route = null;
    scrubAt = null;
    draw.points = [];
    draw.legs = [];
    draw.note = '';
    mode = 'draw';
    line.show(null, []);
    document.body.dataset.route = '';
    redraw();
  }

  cursor.subscribe(() => { if (mode === 'route') redraw(); });
  map.on('moveend', () => { if (mode === 'browse') redraw(); });

  return {
    tapped(point) {
      if (!opts.active()) return false;
      const g = map.unproject([point.x, point.y]);
      if (mode === 'draw') { addPoint([g.lng, g.lat]); return true; }
      if (!trailUnder(map, point)) return false;
      void pick([g.lng, g.lat]);
      return true;
    },
    addLayers: (before, theme) => line.addLayers(before, theme),
    recolour: (theme) => line.recolour(theme),
    shown(on) {
      line.visible(on);
      if (on) redraw();
    },
    redraw,
  };
}
