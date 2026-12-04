// The globe (Maps rule 25, Dec 3; turned on for everyone in task 5,
// docs/tasks/globe.md): the map is drawn as a globe that turns into the flat
// map when zoomed in. Zoomed out, the whole Earth shows as a ball, with areas
// at their true size.
//
// Where it turns flat: round up to zoom 10, as MapLibre's own globe, but flat
// from zoom 11 instead of 12. The app opens at zoom 11, which MapLibre's globe
// still bends towards the ball, and that blend draws every frame about 40%
// slower (the base map's shapes are cut finer to bend). At zoom 11 a phone's
// screen spans about 10 km, where the flat map's stretch cannot be seen.
//
// `?flat` on the address draws the flat map instead, with no other change: a
// hidden switch to compare the speed of the two (`?perf&flat`). `?globe`, the
// switch from task 3, is still accepted and changes nothing.
import type { StyleSpecification } from 'maplibre-gl';

type ProjectionSpecification = NonNullable<StyleSpecification['projection']>;

/** Whether the map is a globe: always, unless the address asks for the flat map. */
export function globeOn(search: string = typeof location === 'undefined' ? '' : location.search): boolean {
  return !new URLSearchParams(search).has('flat');
}

/** The last zoom where the globe is fully round, and the first where it is flat. */
export const ROUND_UNTIL = 10;
export const FLAT_FROM = 11;

/** The style's projection: the globe, or nothing (the flat map) with ?flat. */
export function globeProjection(search?: string): { projection?: ProjectionSpecification } {
  if (!globeOn(search)) return {};
  return { projection: { type: ['interpolate', ['linear'], ['zoom'], ROUND_UNTIL, 'vertical-perspective', FLAT_FROM, 'mercator'] } };
}

/**
 * The smallest zoom: 0, where the whole Earth fits on a phone's screen as a
 * ball (MapLibre draws the globe larger away from the equator, so zoom 1
 * would not fit across 390 pixels at BC's latitude). The flat map keeps its
 * old limit.
 */
export const minZoomFor = (search?: string): number => (globeOn(search) ? 0 : 4);
