// What the map shows at one place: forest or not, and the buildings close by
// (Maps section), read from the same pieces the map is drawn from, whether or
// not the place is on screen. For the Sun layer's sun or shade.
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { Block } from '../../core/sun/shade';
import { TERRAIN } from './terrain-colours';
import { LAND_COVER_ZOOM, builtUp } from './town-filter';
import { mapPiece } from './town-tiles';
import { terrainPiece } from './terrain-tiles';
import { ZONES_MAXZOOM } from './style';

/** The woods and the buildings are whole at this zoom. */
const LAND_ZOOM = 14;
/** Buildings further away than this do not shade a place for long (m). */
const NEAR_M = 250;
/** Footprints with no stored height: about two storeys, as the map draws them. */
const DEFAULT_HEIGHT_M = 6;
const EARTH_M = 40_075_017;

type Ring = { x: number; y: number }[];
interface Shape { kind: string; height: number; rings: Ring[] }

type Shapes = ReturnType<typeof shapes>;

/** A layer's shapes, or none where the piece has no such layer. */
function shapes(data: ArrayBuffer | null, name: string): { extent: number; list: Shape[] } {
  const layer = data?.byteLength ? new VectorTile(new PbfReader(new Uint8Array(data))).layers[name] : undefined;
  if (!layer) return { extent: 1, list: [] };
  const list: Shape[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type === 3) list.push({ kind: String(f.properties.kind ?? f.properties.z ?? ''), height: Number(f.properties.height) || DEFAULT_HEIGHT_M, rings: f.loadGeometry() });
  }
  return { extent: layer.extent, list };
}

/** Inside a shape, its holes left out. */
export function inside(rings: readonly Ring[], x: number, y: number): boolean {
  let odd = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}

const pieceOf = (lng: number, lat: number, z: number) => {
  const n = 2 ** z, x = ((lng + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
  return { x: Math.floor(x), y: Math.floor(y), u: x - Math.floor(x), v: y - Math.floor(y) };
};

export interface GroundAt { forest: boolean | null; blocks: Block[] }

/**
 * Forest as the map paints it: woods from OpenStreetMap, else BC's forest zone, unless something open or built is
 * mapped there. A reader is for places close together, such as a route's: it unpacks each piece of the map once.
 */
export function groundReader(): (lng: number, lat: number) => Promise<GroundAt> {
  const unpacked = new WeakMap<ArrayBuffer, Map<string, Shapes>>();
  const outlines = new WeakMap<ArrayBuffer, ReturnType<typeof builtUp>['outlines']>();
  const read = new Map<string, Promise<ArrayBuffer | null>>();
  const once = (key: string, get: () => Promise<ArrayBuffer | null>) => {
    let p = read.get(key);
    if (!p) read.set(key, p = get().catch(() => null));
    return p;
  };
  const shapesOf = (data: ArrayBuffer | null, name: string): Shapes => {
    if (!data) return shapes(data, name);
    let known = unpacked.get(data);
    if (!known) unpacked.set(data, known = new Map());
    let s = known.get(name);
    if (!s) known.set(name, s = shapes(data, name));
    return s;
  };
  const townsOf = (cover: ArrayBuffer) => {
    let o = outlines.get(cover);
    if (!o) outlines.set(cover, o = builtUp(cover).outlines);
    return o;
  };
  return async (lng, lat) => {
    const at = pieceOf(lng, lat, LAND_ZOOM), zoneAt = pieceOf(lng, lat, ZONES_MAXZOOM), coverAt = pieceOf(lng, lat, LAND_COVER_ZOOM);
    const [land, zones, cover] = await Promise.all([
      once(`land/${at.x}/${at.y}`, () => mapPiece(LAND_ZOOM, at.x, at.y)), once(`zones/${zoneAt.x}/${zoneAt.y}`, () => terrainPiece(ZONES_MAXZOOM, zoneAt.x, zoneAt.y)),
      once(`cover/${coverAt.x}/${coverAt.y}`, () => mapPiece(LAND_COVER_ZOOM, coverAt.x, coverAt.y)),
    ]);
    if (!land) return { forest: null, blocks: [] };
    const kinds = (name: string, data: ArrayBuffer | null, p: { u: number; v: number }) => {
      const s = shapesOf(data, name);
      return s.list.filter((x) => inside(x.rings, p.u * s.extent, p.v * s.extent)).map((x) => x.kind);
    };
    const use = kinds('landuse', land, at), water = kinds('water', land, at).length > 0;
    const zone = kinds('zones', zones, zoneAt), ice = kinds('glaciers', zones, zoneAt).length > 0;
    const town = cover ? inside(townsOf(cover), coverAt.u, coverAt.v) : false;
    const woods = use.some((k) => TERRAIN.forest.kinds.includes(k));
    const other = use.some((k) => !TERRAIN.forest.kinds.includes(k) && Object.values(TERRAIN).some((c) => c.kinds.includes(k)));
    const forest = !water && !ice && (woods || (zone.includes('forest') && !town && !other));

    const b = shapesOf(land, 'buildings'), metres = EARTH_M / 2 ** LAND_ZOOM * Math.cos((lat * Math.PI) / 180) / b.extent;
    const blocks = b.list.flatMap((s): Block[] => {
      const ring = (s.rings[0] ?? []).map((q) => [(q.x - at.u * b.extent) * metres, (at.v * b.extent - q.y) * metres] as [number, number]);
      return ring.some(([x, y]) => Math.hypot(x, y) < NEAR_M) ? [{ ring, height: s.height }] : [];
    });
    return { forest, blocks };
  };
}
