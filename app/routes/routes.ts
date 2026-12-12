// The Routes layer's part of the app (Dec 12 2026): a tap on a trail picks it,
// its heights are read from the map's terrain, and the route card and the line
// on the map show it. The start time is the app's one time cursor: the card's
// − and + step it, as the time bar would.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { TimeCursor } from '../../core/time/cursor';
import { mercX, mercY } from '../../core/geo/mercator';
import { lineLength, type LngLat } from '../../core/routes/join';
import { hoursAlong, keyPoints, routeSamples, totals, type Pace } from '../../core/routes/route';
import { elevationMosaic, type Mosaic } from '../map/elevation';
import type { Theme } from '../theme/tokens';
import { drawCard, type CardRoute, type CardView } from './card';
import { routeMap } from './map-line';
import { followTrail, trailUnder } from './pick';

/** Trails show on the map from this zoom (app/map/places.ts). */
const TRAILS_FROM_ZOOM = 12;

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

export interface Routes {
  /** A tap on the map while the layer shows: true when it picked a trail (the pin stays). */
  tapped(point: { x: number; y: number }): boolean;
  addLayers(before: string | undefined, theme: Theme): void;
  recolour(theme: Theme): void;
  /** The layer shown or hidden. */
  shown(on: boolean): void;
  /** Draw the card again (time zone, units, the cursor moved). */
  redraw(): void;
}

export function setupRoutes(opts: { map: MapLibreMap; cursor: TimeCursor; card: HTMLElement; more: HTMLElement; active: () => boolean; onCardSize: () => void }): Routes {
  const { map, cursor, card, more } = opts;
  const line = routeMap(map);
  let route: (CardRoute & { line: LngLat[] }) | null = null;
  let view: 'empty' | 'busy' | 'failed' = 'empty';
  let busyName = '';
  let failedText = '';
  let pace: Pace = 'moderate';
  let scrubAt: number | null = null;
  let seq = 0;

  const steps = () => cursor.allSteps;
  const index = () => { const t = cursor.time?.getTime(); return t === undefined ? -1 : steps().findIndex((x) => x.getTime() === t); };

  const cardView = (): CardView => {
    if (route) {
      const i = index();
      return { kind: 'route', route, start: cursor.time ?? new Date(), pace, at: scrubAt, canEarlier: i > 0, canLater: i >= 0 && i < steps().length - 1 };
    }
    if (view === 'busy') return { kind: 'busy', name: busyName };
    if (view === 'failed') return { kind: 'failed', text: failedText };
    return { kind: 'empty', zoomIn: map.getZoom() < TRAILS_FROM_ZOOM };
  };

  const redraw = () => {
    if (!opts.active()) return;
    const h = card.offsetHeight;
    drawCard(card, more, cardView(), {
      close: () => { route = null; view = 'empty'; scrubAt = null; line.show(null, []); document.body.dataset.route = ''; redraw(); },
      earlier: () => { cursor.stepBy(-1); },
      later: () => { cursor.stepBy(1); },
      pace: (p) => { pace = p; if (route) route.hours = hoursAlong(route.samples, route.activity, pace); redraw(); },
      scrub: (i) => {
        scrubAt = i;
        const s = route && i !== null ? route.samples[i] : null;
        line.cursor(s ? { lng: s.lng, lat: s.lat } : null);
        redraw();
      },
    });
    if (card.offsetHeight !== h) opts.onCardSize();
  };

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

  async function pick(near: LngLat) {
    const mine = ++seq;
    busyName = 'Finding the trail';
    view = 'busy';
    route = null;
    scrubAt = null;
    line.show(null, []);
    redraw();
    try {
      const found = await followTrail(map, near, (n) => { if (mine === seq) { busyName = n; redraw(); } });
      if (mine !== seq) return;
      if (!found) { view = 'empty'; redraw(); return; }
      const { name, line: trail, places } = found;
      const box = boxOf(trail, 0.002);
      const heights = heightsFrom(await elevationMosaic(box, 12));
      if (mine !== seq) return;
      const { samples, shape, turn } = routeSamples(trail, heights);
      const keys = keyPoints(samples, shape, turn, places);
      route = { name, activity: 'hike', shape, samples, totals: totals(samples), keys, hours: hoursAlong(samples, 'hike', pace), line: trail };
      line.show(trail, mapPoints(route));
      document.body.dataset.route = `${name}|${Math.round(lineLength(trail))}`;
      redraw();
      const [w, s, e, n] = boxOf(trail);
      map.fitBounds([[w, s], [e, n]], { padding: { top: 130, bottom: 32, left: 40, right: 40 }, maxZoom: 15, duration: 600 });
    } catch {
      if (mine !== seq) return;
      view = 'failed';
      failedText = 'The heights for this trail could not be read. Try again with a connection, or on a saved area.';
      redraw();
    }
  }

  cursor.subscribe(() => { if (route) redraw(); });
  map.on('moveend', () => { if (!route && view === 'empty') redraw(); });

  return {
    tapped(point) {
      if (!opts.active()) return false;
      if (!trailUnder(map, point)) return false;
      const g = map.unproject([point.x, point.y]);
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
