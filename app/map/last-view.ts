// Where the map was when the app ended without being closed (Maps section).
//
// Kaden, Dec 24 2026: "if the app crashes it opens where you were last looking
// ... It should open on you when you open the app". A phone's browser that runs
// out of memory loads the page again and says nothing. So the view is noted
// each time the map comes to rest, and the note is taken away whenever the
// app is left the usual way: put in the background, closed, or loaded again by
// hand. A note still there at the start is a crash.
//
// The app also loads itself again when the phone has taken the map's drawing
// away (app/map/lost-graphics.ts). It then leaves the view, and the time it
// showed, for its own next start, and comes back as it was.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { PinState } from '../shell/pin';

const KEY = 'tempest.open-view.v1';
/** A crash is loaded again at once, or opened again soon after; an older note says nothing about today. */
const FRESH_MS = 30 * 60_000;
/** Ending again this soon after being put back: that view may be what ends it, so the app opens on you. */
const TOO_SOON_MS = 60_000;

type Pin = Pick<PinState, 'lng' | 'lat' | 'kind' | 'name'>;
export interface OpenView {
  center: [number, number]; zoom: number; pitch: number; bearing: number;
  pin: Pin | null;
  /** When it was noted, and when the app was last put back after a crash (0 for not). */
  at: number; back: number;
}

/** The view to go back to, from what was noted; null for a normal opening. */
export function viewAfterCrash(noted: string | null, now: number): OpenView | null {
  let v: OpenView;
  try { v = JSON.parse(noted ?? 'null') as OpenView; } catch { return null; }
  if (!v || !Array.isArray(v.center) || ![...v.center, v.zoom, v.pitch, v.bearing, v.at].every(Number.isFinite)) return null;
  if (now - v.at > FRESH_MS || (v.back && now - v.back < TOO_SOON_MS)) return null;
  return v;
}

const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const write = (v: OpenView | null) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* not allowed: it opens on you */ } };

/** The view and time left by the app for itself, taken once. */
const LEFT = 'tempest.left-view.v1';
function takeLeft(): (OpenView & { time: number | null }) | null {
  try {
    const left = sessionStorage.getItem(LEFT);
    sessionStorage.removeItem(LEFT);
    return viewAfterCrash(left, Date.now()) as (OpenView & { time: number | null }) | null;
  } catch { return null; }
}
const left = takeLeft();

/** Read before anything is noted: the view the app ended at, if it crashed or loaded itself again. */
export const crashedAt: OpenView | null = left ?? viewAfterCrash(read(), Date.now());
/** The time the map showed then, when that is still to come: an hour gone by starts at now, as always. */
export const leftTime: Date | null = left?.time && left.time > Date.now() ? new Date(left.time) : null;

const viewNow = (map: MapLibreMap, p: Pin | null, back: number): OpenView => {
  const c = map.getCenter().wrap();
  return {
    center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(),
    pin: p && { lng: p.lng, lat: p.lat, kind: p.kind, name: p.name }, at: Date.now(), back,
  };
};

/** Leaves the view and the time for the app's next start in this window, just before it loads itself again. */
export function leaveView(map: MapLibreMap, pin: Pin | null, time: Date | null): void {
  try { sessionStorage.setItem(LEFT, JSON.stringify({ ...viewNow(map, pin, 0), time: time?.getTime() ?? null })); } catch { /* not allowed: it opens on you */ }
}

/** Notes the view from now on, while the app is on screen. */
export function noteView(map: MapLibreMap, pin: () => Pin | null): void {
  const back = crashedAt ? Date.now() : 0;
  const note = () => {
    if (document.hidden) return;
    write(viewNow(map, pin(), back));
  };
  map.on('moveend', note);
  document.addEventListener('visibilitychange', () => { if (document.hidden) write(null); else note(); });
  window.addEventListener('pagehide', () => write(null));
  note();
}
