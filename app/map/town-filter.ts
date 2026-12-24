// Built-up land (Maps section): which part of a base map piece is town, and
// what lies inside it.
//
// BC's zones are drawn for the whole province, cities included, so Vancouver
// was forest with streets through it (Kaden, Dec 24 2026: "cities need to be
// improved"). The base map's world land cover knows the built-up land, in
// pieces down to zoom 7. It is drawn as town ground over the zones, and what
// OpenStreetMap maps inside it (parks, woods, fields, shopping streets) is
// drawn on top. Outside towns nothing changes, so a provincial park is not
// turned into a lawn.
import { VectorTile, type VectorTileLayer } from '@mapbox/vector-tile';
import { fromVectorTileJs, type VectorTileFeatureLike } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';

/** The land cover's last zoom. */
export const LAND_COVER_ZOOM = 7;
/** The land use inside towns, piece by piece. */
export const TOWN_PROTOCOL = 'town';
/** The built-up land itself. */
export const TOWN_GROUND_PROTOCOL = 'town-ground';

type Point = { x: number; y: number };
/** The outlines of built-up land in a land cover piece, 0 to 1 across it. Holes are outlines too: inside counts by odd and even. */
export type Outlines = Point[][];

const EMPTY = () => new ArrayBuffer(0);
const layerOf = (data: ArrayBuffer, name: string): VectorTileLayer | undefined => (data.byteLength ? new VectorTile(new PbfReader(new Uint8Array(data))).layers[name] : undefined);

/** A piece with one layer holding these features. */
function piece(name: string, extent: number, kept: VectorTileFeatureLike[]): ArrayBuffer {
  if (!kept.length) return EMPTY();
  const out = fromVectorTileJs({ layers: { [name]: { version: 2, name, extent, length: kept.length, feature: (i) => kept[i]! } } });
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

const pick = (layer: VectorTileLayer, keep: (kind: unknown, rings: Point[][]) => boolean): VectorTileFeatureLike[] => {
  const kept: VectorTileFeatureLike[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== 3) continue;
    const rings = f.loadGeometry();
    if (keep(f.properties.kind, rings)) kept.push({ type: f.type, properties: f.properties as Record<string, number | string | boolean>, id: f.id, extent: layer.extent, loadGeometry: () => rings });
  }
  return kept;
};

/** Only the built-up land of a land cover piece. */
export function builtUp(data: ArrayBuffer): { data: ArrayBuffer; outlines: Outlines } {
  const layer = layerOf(data, 'landcover');
  if (!layer) return { data: EMPTY(), outlines: [] };
  const kept = pick(layer, (kind) => kind === 'urban_area');
  const outlines = kept.flatMap((f) => f.loadGeometry().map((ring) => ring.map((p) => ({ x: p.x / layer.extent, y: p.y / layer.extent }))));
  return { data: piece('landcover', layer.extent, kept), outlines };
}

/** Cells to a side of a piece's town mask. */
export const CELLS = 32;

/** Which cells of a piece are town, row by row from its north-west corner; null when none is. */
export function townMask(outlines: Outlines, z: number, x: number, y: number): Uint8Array | null {
  const pieces = 2 ** (z - LAND_COVER_ZOOM);
  const left = (x % pieces) / pieces, top = (y % pieces) / pieces;
  const mask = new Uint8Array(CELLS * CELLS);
  let any = false;
  for (let row = 0; row < CELLS; row++) {
    const v = top + (row + 0.5) / CELLS / pieces;
    const crossings: number[] = [];
    for (const ring of outlines) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!, b = ring[j]!;
      if (a.y > v !== b.y > v) crossings.push(a.x + ((v - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    for (let col = 0; col < CELLS; col++) {
      const u = left + (col + 0.5) / CELLS / pieces;
      if (crossings.reduce((n, c) => n + (c > u ? 1 : 0), 0) % 2) { mask[row * CELLS + col] = 1; any = true; }
    }
  }
  return any ? mask : null;
}

/** The land use of a piece whose middle is in town. */
export function townLand(data: ArrayBuffer, mask: Uint8Array): ArrayBuffer {
  const layer = layerOf(data, 'landuse');
  if (!layer) return EMPTY();
  const cell = (v: number) => Math.min(CELLS - 1, Math.max(0, Math.floor((v / layer.extent) * CELLS)));
  return piece('landuse', layer.extent, pick(layer, (_kind, rings) => {
    const outer = rings[0];
    if (!outer?.length) return false;
    let sx = 0, sy = 0;
    for (const p of outer) { sx += p.x; sy += p.y; }
    return mask[cell(sy / outer.length) * CELLS + cell(sx / outer.length)] === 1;
  }));
}
