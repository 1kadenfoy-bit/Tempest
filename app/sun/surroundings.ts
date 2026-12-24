// What stands around the pin and can shade it: the skyline of the mountains
// from the map's heights, the buildings close by, and whether it stands in
// forest (core/sun/shade.ts works out the times). Read once for a place: the
// ground close to it finely, the far mountains in a few coarse pieces.
import { DIRECTIONS, FARTHEST_M, buildingSkyline, groundSkyline, placeAt, type Surroundings } from '../../core/sun/shade';
import { pixelAt } from '../../core/geo/terrain';
import { closeHeights, elevationAt } from '../map/elevation';
import { groundAt } from '../map/ground-at';

/** Which map zoom the ground is read at, out to this far (m): a pixel is about 12 m, 50 m, then 200 m in BC. */
const RINGS: readonly [until: number, zoom: number][] = [[3000, 12], [12_000, 10], [FARTHEST_M, 8]];
const TILE = 512;

export async function surroundingsOf(lng: number, lat: number): Promise<Surroundings> {
  const here = elevationAt(lng, lat);
  const [ground, rings] = await Promise.all([
    groundAt(lng, lat),
    Promise.all(RINGS.map(([until, z]) => {
      const tiles = new Map<string, { x: number; y: number }>();
      // The pieces under the ring: its edge, half way to it, and the middle.
      for (const d of [0, until / 2, until]) for (let a = 0; a < 360; a += 15) {
        const p = placeAt(lng, lat, a, d), t = pixelAt(p.lng, p.lat, z, TILE);
        tiles.set(`${t.x}/${t.y}`, { x: t.x, y: t.y });
      }
      return closeHeights(z, [...tiles.values()]);
    })),
  ]);
  // The ground right around the place has to be known; a missing far piece only leaves its mountains out.
  if (rings[0]!(lng, lat) === null) throw new Error('no heights around the pin');
  const line = groundSkyline(lng, lat, await here, (x, y, d) => rings[RINGS.findIndex(([until]) => d <= until)]?.(x, y) ?? null);
  return { skyline: { ground: line, buildings: ground.blocks.length ? buildingSkyline(ground.blocks) : new Array<number>(DIRECTIONS).fill(-90) }, forest: ground.forest };
}
