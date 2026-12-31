// The area on screen (Maps section), in one place for everything that loads
// what the map shows: the weather, stations, cameras, reports, trails.
//
// Looking down, it is the map library's own answer. Looking along the
// mountains, it is the ground up to a sensible distance (core/geo/leaning-view.ts).
import type { LngLatBounds, Map as MapLibreMap } from 'maplibre-gl';
import { cameraOf, groundInView, LEANING, placeAt } from '../../core/geo/leaning-view';
import type { BBox } from '../../core/geo/grid-request';
import { groundUnder } from '../../render/ground-under';
import { maplibregl } from './maplibre';

/** Whether the map looks along the mountains rather than down on them. */
export const leansOver = (map: MapLibreMap): boolean => map.getPitch() >= LEANING;

/** The box of ground between two lines across a leaning screen, in points from its top; the whole screen without them. */
export const groundBetween = (map: MapLibreMap, top?: number, bottom?: number): BBox => groundInView(cameraOf(map), top, bottom);

/** The area on screen. */
export function onScreen(map: MapLibreMap): LngLatBounds {
  if (!leansOver(map)) return map.getBounds();
  const [w, s, e, n] = groundBetween(map);
  return new maplibregl.LngLatBounds([w, s], [e, n]);
}

/** The place under each point of the screen, for going over many of them; null in the sky. */
export function placesUnder(map: MapLibreMap): (x: number, y: number) => { lng: number; lat: number } | null {
  if (!leansOver(map)) return groundUnder(map);
  const camera = cameraOf(map);
  return (x, y) => placeAt(camera, x, y);
}
