// Where a map tile lies against an area (task 5, docs/tasks/globe.md): wholly
// inside, wholly outside, or across its edge. The base map uses it to draw
// OpenStreetMap's glaciers only outside BC, where the BC government's outlines
// do not reach (Maps rule 15). Pure logic; no network.
import { areaContains, coverage, touches, type Area } from '../sources/area';
import { tileBounds } from './manifest';

export type TilePlace = 'inside' | 'outside' | 'edge';

/**
 * A tile's place against an area, measured on the area's own simplified
 * outline (within about 20 km of the real border, core/sources/areas.ts).
 */
export function tilePlace(area: Area, z: number, x: number, y: number): TilePlace {
  const box = tileBounds(z, x, y);
  if (!touches(area, box)) return 'outside';
  const cornerIn = area.rings.some((r) => r.some(([lon, lat]) => lon > box[0] && lon < box[2] && lat > box[1] && lat < box[3]));
  return !cornerIn && coverage(area, box) === 1 ? 'inside' : 'edge';
}

/** A point in a tile (0 to 1 across it, from its north-west corner) as longitude and latitude. */
export function tilePointLngLat(z: number, x: number, y: number, u: number, v: number): [number, number] {
  const n = 2 ** z;
  const lon = ((x + u) / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + v)) / n))) * 180) / Math.PI;
  return [lon, lat];
}

/** Whether a feature whose middle is at (u, v) in the tile lies inside the area. */
export function featureInside(area: Area, z: number, x: number, y: number, u: number, v: number): boolean {
  const [lon, lat] = tilePointLngLat(z, x, y, u, v);
  return areaContains(area, lon, lat);
}
