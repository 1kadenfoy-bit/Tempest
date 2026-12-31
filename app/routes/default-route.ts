// The route every "Along the route" chart reads when none is picked (Kaden,
// Dec 15 2026, Round 9): the peak over the pin ← the pin → the valley floor
// (core/routes/default-route.ts). Worked out again when the pin moves;
// its arrival times follow the time cursor.
import { peakPinValley, REACH_M, slopeOf, type Peak } from '../../core/routes/default-route';
import { setFallbackRoute, type RouteInUse } from '../../core/routes/weather';
import { mercX, mercY } from '../../core/geo/mercator';
import { stopwatch } from '../../core/perf/stopwatch';
import { elevationMosaic, type Mosaic } from '../map/elevation';

let peaks: Promise<Peak[]> | null = null;
function loadPeaks(): Promise<Peak[]> {
  peaks ??= fetch(new URL('places/places.json', document.baseURI).href)
    .then((r) => (r.ok ? r.json() : { peaks: [] }))
    .then((f: { peaks?: [string, number | null, number, number][] }) => (f.peaks ?? []).flatMap(([name, height, lng, lat]) => (height === null ? [] : [{ name, height, lng, lat }])))
    .catch(() => { peaks = null; return []; });
  return peaks;
}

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

let made: { key: string; route: RouteInUse | null; start: number } | null = null;
let seq = 0;

/** The pin moved, or the cursor did: the fallback route for there, timed from the cursor. */
export async function updateFallbackRoute(pin: { lng: number; lat: number; elevation: number | null } | null, start: Date, onChange: () => void): Promise<void> {
  if (!pin) { setFallbackRoute(null); return; }
  if (pin.elevation === null) return;
  const key = `${pin.lat.toFixed(4)},${pin.lng.toFixed(4)}`;
  if (made?.key === key) {
    // Same place: only the times move with the cursor.
    if (made.route && made.start !== start.getTime()) {
      const shift = start.getTime() - made.start;
      made = { ...made, start: start.getTime(), route: { ...made.route, points: made.route.points.map((p) => ({ ...p, t: new Date(p.t.getTime() + shift) })) } };
      setFallbackRoute(made.route);
      onChange();
    }
    return;
  }
  const mine = ++seq;
  try {
    const all = await loadPeaks();
    if (mine !== seq) return;
    // The ground round the pin, at zoom 10 (a height about every 50 m): one to four pieces, most of them on the map already.
    const dLat = (REACH_M + 200) / 111_320, dLng = dLat / Math.max(0.05, Math.cos((pin.lat * Math.PI) / 180));
    const near = all.filter((p) => Math.abs(p.lat - pin.lat) < dLat && Math.abs(p.lng - pin.lng) < dLng);
    const wide = await elevationMosaic([pin.lng - dLng, pin.lat - dLat, pin.lng + dLng, pin.lat + dLat], 10);
    if (mine !== seq) return;
    const slope = stopwatch.time('Made-up line: find its peak and valley', () => slopeOf(pin, near, heightsFrom(wide)));
    let route: RouteInUse | null = null;
    if (slope) {
      // The heights along the line itself, closer (zoom 11: about every 25 m).
      const ends = [pin, ...(slope.peak === 'here' ? [] : [slope.peak]), ...(slope.valley === 'here' ? [] : [slope.valley])];
      const lats = ends.map((p) => p.lat), lngs = ends.map((p) => p.lng);
      const close = await elevationMosaic([Math.min(...lngs) - 0.005, Math.min(...lats) - 0.005, Math.max(...lngs) + 0.005, Math.max(...lats) + 0.005], 11);
      if (mine !== seq) return;
      route = peakPinValley(pin, slope, heightsFrom(close), start);
    }
    made = { key, route, start: start.getTime() };
    setFallbackRoute(route);
    onChange();
  } catch (err) {
    console.warn('no route from the pin to a peak', err);
  }
}
