// The hidden globe switch (docs/tasks/globe.md, task 3): `?globe` on the
// address draws the map as MapLibre's globe, which turns into the flat map by
// itself when zoomed in. It is for testing the weather drawing on the globe
// until task 5 turns the globe on for everyone. Without it nothing changes.
import type { StyleSpecification } from 'maplibre-gl';

type ProjectionSpecification = NonNullable<StyleSpecification['projection']>;

/** Whether the address asks for the globe. */
export function globeOn(search: string = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).has('globe');
}

/** The style's projection with ?globe, or nothing (the flat map, as before). */
export function globeProjection(search?: string): { projection?: ProjectionSpecification } {
  return globeOn(search) ? { projection: { type: 'globe' } } : {};
}

/**
 * The smallest zoom. With ?globe the map may zoom out until the Earth is a
 * ball, so the weather's drawing can be checked there; the bounds stay BC's
 * until task 5.
 */
export const minZoomFor = (search?: string): number => (globeOn(search) ? 1 : 4);
