// What stands around the pin and can shade it: the skyline of the mountains
// from the map's heights, the buildings close by, and whether it stands in
// forest (core/sun/shade.ts works out the times). Read once for a place: the
// ground close to it finely, the far mountains in a few coarse pieces.
import { DIRECTIONS, FARTHEST_M, buildingSkyline, groundSkyline, placeAt, type Surroundings } from '../../core/sun/shade';
import { pixelAt } from '../../core/geo/terrain';
import { closeHeights, elevationAt } from '../map/elevation';
import { groundReader } from '../map/ground-at';

/** Which map zoom the ground is read at, out to this far (m): a pixel is about 12 m, 50 m, then 200 m in BC. */
const RINGS: readonly [until: number, zoom: number][] = [[3000, 12], [12_000, 10], [FARTHEST_M, 8]];
const TILE = 512;

export const surroundingsOf = async (lng: number, lat: number): Promise<Surroundings> => (await surroundingsAlong([{ lng, lat }]))[0]!;

/** The same for places near each other, such as a route's: the ground they share is read once. The app gets a turn after each. */
export async function surroundingsAlong(places: readonly { lng: number; lat: number }[]): Promise<Surroundings[]> {
  const rings = await Promise.all(RINGS.map(([until, z]) => {
    const tiles = new Map<string, { x: number; y: number }>();
    // The pieces under the ring: its edge, half way to it, and the middle.
    for (const { lng, lat } of places) for (const d of [0, until / 2, until]) for (let a = 0; a < 360; a += 15) {
      const p = placeAt(lng, lat, a, d), t = pixelAt(p.lng, p.lat, z, TILE);
      tiles.set(`${t.x}/${t.y}`, { x: t.x, y: t.y });
    }
    return closeHeights(z, [...tiles.values()]);
  }));
  const ground = groundReader(), out: Surroundings[] = [];
  for (const { lng, lat } of places) {
    const [here, on] = await Promise.all([elevationAt(lng, lat), ground(lng, lat)]);
    // The ground right around the place has to be known; a missing far piece only leaves its mountains out.
    if (rings[0]!(lng, lat) === null) throw new Error('no heights around the place');
    const line = groundSkyline(lng, lat, here, (x, y, d) => rings[RINGS.findIndex(([until]) => d <= until)]?.(x, y) ?? null);
    out.push({ skyline: { ground: line, buildings: on.blocks.length ? buildingSkyline(on.blocks) : new Array<number>(DIRECTIONS).fill(-90) }, forest: on.forest });
    if (places.length > 1) await new Promise((go) => setTimeout(go));
  }
  return out;
}
