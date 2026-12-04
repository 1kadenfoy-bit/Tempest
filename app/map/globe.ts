// The globe (Maps rule 25, Dec 3; turned on for everyone in task 5,
// docs/tasks/globe.md): the map is drawn as MapLibre's globe, which turns into
// the flat map by itself when zoomed in (round up to zoom 11, flat from 12).
// Zoomed out, the whole Earth shows as a ball, with areas at their true size.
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

/** The style's projection: the globe, or nothing (the flat map) with ?flat. */
export function globeProjection(search?: string): { projection?: ProjectionSpecification } {
  return globeOn(search) ? { projection: { type: 'globe' } } : {};
}

/**
 * The smallest zoom: 0, where the whole Earth fits on a phone's screen as a
 * ball (MapLibre draws the globe larger away from the equator, so zoom 1
 * would not fit across 390 pixels at BC's latitude). The flat map keeps its
 * old limit.
 */
export const minZoomFor = (search?: string): number => (globeOn(search) ? 0 : 4);
