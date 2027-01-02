// The map draws at most about 60 pictures a second (Kaden, Jan 2 2027, asked
// whether to limit it for the battery: "Yes, limit it to 60"). Each picture is
// the whole 3D map, and over 90% of them in Kaden's recording were drawn while
// the map was being moved, up to 120 a second on a 120 Hz screen.
//
// MapLibre asks for a picture, and draws it at the screen's next refresh. A
// refresh that comes too soon after the last picture is let go, and the picture
// asked for again: on a 120 Hz screen every second one is drawn, evenly. A
// screen of 60 or 90 Hz keeps its own rate, and a picture that took long to draw
// is never followed by a wait.
import type { Map as MapLibreMap } from 'maplibre-gl';

/** The least time between two pictures (ms): longer than a refresh at 120 Hz, shorter than one at 90. */
export const LEAST_MS = 10;

/** When each map last drew, by the screen's own clock. */
const drawnAt = new WeakMap<object, number>();

/**
 * Sets the limit on MapLibre's own frame function (`_render`; its one argument
 * is the refresh's time, 0 when a picture is drawn at once on demand). Were it
 * renamed in a later version, the map would draw as before. Called again by
 * the frame timings, which wrap the same function, so that a refresh let go
 * is not counted as a picture.
 */
export function capFrames(map: Pick<MapLibreMap, 'triggerRepaint'>): void {
  const m = map as unknown as { _render?: (at: number) => unknown };
  const draw = m._render?.bind(map);
  if (!draw) return;
  m._render = (at) => {
    const last = drawnAt.get(map) ?? -Infinity;
    // The same time again is this same picture, on its way through a limit set before.
    if (at > last && at - last < LEAST_MS) { map.triggerRepaint(); return map; }
    if (at > 0) drawnAt.set(map, at);
    return draw(at);
  };
}
