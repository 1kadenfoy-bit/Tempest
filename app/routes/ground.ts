// A picked route's heights, as finely as the ground there has been measured
// (Kaden, Dec 23 2026: "Okay start to implement"): the detailed survey where
// one exists, and where only the satellite has been, its height with the trees
// taken out. Read after the route is on its card, which first shows the
// heights from the map's own terrain.
import { treeFreeHeights } from '../../adapters/gedtm30/heights';
import { pixelAt } from '../../core/geo/terrain';
import { shareOf, treesAlong, type Ground, type GroundShare } from '../../core/routes/ground';
import type { LngLat } from '../../core/routes/join';
import { resample, ROUTE_STEP_M, type Measured } from '../../core/routes/route';
import { closeHeights } from '../map/elevation';
import { COVERAGE_ZOOM, coverageTile, groundIn } from '../map/coverage';

type HeightAt = (lng: number, lat: number) => number;

/** About 3 m a pixel. */
const CLOSE_ZOOM = 14;
/** A route over more tiles than this reads one zoom out, a quarter of the tiles: each is 110 kB to download and 1 MB to hold. */
const MOST_TILES = 24;
/** The slope of the ground is read this far to each side of the route (core/routes/route.ts, slopeAt). */
const BESIDE_M = 30;

export interface FineHeights { heightAt: HeightAt; measured: Measured; ground: GroundShare }

/** `coarse` reads the map's own terrain. Rejects when what was measured there cannot be read (no signal). */
export async function fineHeights(line: readonly LngLat[], coarse: HeightAt): Promise<FineHeights> {
  const pts = resample(line, ROUTE_STEP_M);
  const kinds: Ground[] = await Promise.all(pts.map(async (p) => {
    const n = 2 ** COVERAGE_ZOOM;
    const t = pixelAt(p.lng, p.lat, COVERAGE_ZOOM, 4096);
    return groundIn(await coverageTile(((t.x % n) + n) % n, t.y), (t.px + 0.5) / 4096, (t.py + 0.5) / 4096);
  }));

  const tilesAt = (z: number) => {
    const tiles = new Map<string, { x: number; y: number }>();
    pts.forEach((p, i) => {
      if (kinds[i] !== 'scan') return;
      const dy = BESIDE_M / 111_320, dx = dy / Math.max(0.05, Math.cos((p.lat * Math.PI) / 180));
      for (const [ox, oy] of [[0, 0], [dx, 0], [-dx, 0], [0, dy], [0, -dy]] as const) {
        const t = pixelAt(p.lng + ox, p.lat + oy, z, 512);
        tiles.set(`${t.x}/${t.y}`, { x: t.x, y: t.y });
      }
    });
    return [...tiles.values()];
  };
  let z = CLOSE_ZOOM, tiles = tilesAt(z);
  if (tiles.length > MOST_TILES) tiles = tilesAt(--z);
  const close = tiles.length && tiles.length <= MOST_TILES ? await closeHeights(z, tiles) : () => null;

  const satellite = pts.filter((_, i) => kinds[i] === 'satellite');
  let trees = pts.map(() => 0), treesOut = false;
  if (satellite.length) {
    try {
      const free = await treeFreeHeights(satellite);
      let k = 0;
      const treeFree = kinds.map((g) => (g === 'satellite' ? free[k++]! : null));
      treesOut = free.some((h) => h !== null);
      trees = treesAlong(pts.map((p) => coarse(p.lng, p.lat)), treeFree, kinds, pts.length > 1 ? pts[1]!.d : ROUTE_STEP_M);
    } catch (err) {
      console.warn('no tree-free heights for this route', err);
    }
  }
  return { heightAt: (lng, lat) => close(lng, lat) ?? coarse(lng, lat), measured: { kinds, trees }, ground: { ...shareOf(kinds), treesOut } };
}
