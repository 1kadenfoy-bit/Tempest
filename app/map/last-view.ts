// Where the map was when the app ended without being closed (Maps section).
//
// Kaden, Dec 24 2026: "if the app crashes it opens where you were last looking
// ... It should open on you when you open the app". A phone's browser that runs
// out of memory loads the page again and says nothing. So the view is noted
// each time the map comes to rest, and the note is taken away whenever the
// app is left the usual way: put in the background, closed, or loaded again by
// hand. A note still there at the start is a crash.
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

/** Read before anything is noted: the view the app ended at, if it crashed. */
export const crashedAt = viewAfterCrash(read(), Date.now());

/** Notes the view from now on, while the app is on screen. */
export function noteView(map: MapLibreMap, pin: () => Pin | null): void {
  const back = crashedAt ? Date.now() : 0;
  const note = () => {
    if (document.hidden) return;
    const c = map.getCenter().wrap(), p = pin();
    write({
      center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(),
      pin: p && { lng: p.lng, lat: p.lat, kind: p.kind, name: p.name }, at: Date.now(), back,
    });
  };
  map.on('moveend', note);
  document.addEventListener('visibilitychange', () => { if (document.hidden) write(null); else note(); });
  window.addEventListener('pagehide', () => write(null));
  note();
}
