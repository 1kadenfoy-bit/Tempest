// When the phone takes the map's drawing away (Maps section).
//
// Kaden, Dec 24 2026: "Clouds don't seem to really work. I can't see them",
// then "The cloud seems back now that it reloaded". A phone short of graphics
// memory, most often while the app is in the background, throws away all a page
// has given its graphics chip. The map library then draws its own layers
// again, but it cannot do so for the app's: every weather colour, the clouds,
// the wind and the 3D trees were gone for good, with nothing to say so.
//
// So the app loads itself again and comes back where it was, with the same
// layer, place and time (last-view.ts). Loading again starts with the memory
// empty, which the phone was short of. It waits while the app is out of sight,
// while an area is being saved, and while a trip or Find is open, where a
// route may be half drawn and the map shows no weather.
import type { Map as MapLibreMap } from 'maplibre-gl';

/** Loading again this often within this long does not help: the map stays as the library restored it. */
const MOST = 3, WITHIN_MS = 10 * 60_000;
/** Some phones never give the drawing back: an empty map is not kept longer than this. */
const EMPTY_MS = 3000;
const LOOK_MS = 500;
const TRIES = 'tempest.drawing-lost.v1';

export interface Lost {
  hidden: boolean;
  /** An area is being saved for offline. */
  saving: boolean;
  /** Find or a trip is open. */
  away: boolean;
  /** The library has its own layers back, or how long it has been without (ms). */
  restored: boolean;
  emptyFor: number;
  /** When the app loaded itself again before, and the time now (ms). */
  before: readonly number[];
  now: number;
}

/** Whether to load the app again now. */
export function loadsAgain(s: Lost): boolean {
  if (s.hidden || s.saving || recent(s.before, s.now).length >= MOST) return false;
  return !s.away || (!s.restored && s.emptyFor > EMPTY_MS);
}
const recent = (before: readonly number[], now: number) => before.filter((t) => now - t < WITHIN_MS);

const tries = (): number[] => { try { return JSON.parse(sessionStorage.getItem(TRIES) ?? '[]') as number[]; } catch { return []; } };

export function watchDrawing(map: MapLibreMap, opts: { saving(): boolean; away(): boolean; /** Just before the app loads again. */ leave(): void }): void {
  let timer = 0, seen = 0, restored = false;
  const look = () => {
    const now = Date.now(), before = tries();
    if (document.hidden) { seen = 0; return; }
    seen ||= now;
    if (!loadsAgain({ hidden: false, saving: opts.saving(), away: opts.away(), restored, emptyFor: now - seen, before, now })) return;
    window.clearInterval(timer);
    // Where this cannot be counted the app could load again without end, so it stays as it is.
    try { sessionStorage.setItem(TRIES, JSON.stringify([...recent(before, now), now])); } catch { return; }
    opts.leave();
    location.reload();
  };
  map.on('webglcontextlost', () => {
    restored = false;
    document.body.dataset.drawing = 'lost';
    if (!timer) { timer = window.setInterval(look, LOOK_MS); document.addEventListener('visibilitychange', look); }
    look();
  });
  map.on('webglcontextrestored', () => {
    restored = true;
    // The raised ground comes back with the library's own, four times larger, pictures: it is let go, and raised the
    // app's way when the map next moves (three-d.ts).
    map.once('style.load', () => map.setTerrain(null));
  });
}
