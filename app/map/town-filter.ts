// Built-up land (Maps section): which part of a base map piece is town, and
// what lies inside it.
//
// BC's zones are drawn for the whole province, cities included, so Vancouver
// was forest with streets through it (Kaden, Dec 24 2026: "cities need to be
// improved"). Two things in the base map know the built-up land: the world
// land cover, whole but rough (pieces down to zoom 7), and the blocks
// OpenStreetMap maps (homes, shops, industry), exact but with gaps for the
// streets. Together they are drawn as town ground over the zones, and what
// lies inside or right beside them (parks, woods, fields) is drawn on top.
// Away from towns nothing changes, so a provincial park is not turned into a
// lawn.
import { VectorTile, type VectorTileLayer } from '@mapbox/vector-tile';
import { fromVectorTileJs, type VectorTileFeatureLike } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';
import { TERRAIN } from './terrain-colours';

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

/** The blocks, the greens and the water of a piece, as outlines 0 to 1 across it. */
export function townOutlines(data: ArrayBuffer): { blocks: Outlines[]; greens: Outlines[]; water: Outlines[] } {
  const of = (name: string, keep: (kind: string) => boolean): Outlines[] => {
    const layer = layerOf(data, name);
    return !layer ? [] : pick(layer, (kind) => keep(String(kind))).map((f) => f.loadGeometry().map((ring) => ring.map((p) => ({ x: p.x / layer.extent, y: p.y / layer.extent }))));
  };
  return { blocks: of('landuse', (k) => TERRAIN.urban.kinds.includes(k)), greens: of('landuse', (k) => GREENS.includes(k)), water: of('water', () => true) };
}
const GREENS = ['park', 'garden', 'cemetery', 'nature_reserve', 'golf_course', ...TERRAIN.forest.kinds];

/** A park this close to a block is a town's park (m). */
const BESIDE_M = 250;
const EARTH_M = 40_075_017;

/** Cells to a side of a piece's town mask. */
export const CELLS = 32;

/** Which cells of a piece the land cover calls town, row by row from its north-west corner. */
export function coverMask(outlines: Outlines, z: number, x: number, y: number): Uint8Array {
  const pieces = 2 ** (z - LAND_COVER_ZOOM);
  const left = (x % pieces) / pieces, top = (y % pieces) / pieces;
  const mask = new Uint8Array(CELLS * CELLS);
  for (let row = 0; row < CELLS; row++) {
    const v = top + (row + 0.5) / CELLS / pieces;
    const crossings: number[] = [];
    for (const ring of outlines) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!, b = ring[j]!;
      if (a.y > v !== b.y > v) crossings.push(a.x + ((v - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    for (let col = 0; col < CELLS; col++) {
      const u = left + (col + 0.5) / CELLS / pieces;
      if (crossings.reduce((n, c) => n + (c > u ? 1 : 0), 0) % 2) mask[row * CELLS + col] = 1;
    }
  }
  return mask;
}

/** Marks the cells of a piece's built-up blocks, and those within `reach` cells of one. */
export function markBlocks(mask: Uint8Array, blocks: Point[][], extent: number, reach: number): void {
  for (const ring of blocks) {
    const xs = ring.map((p) => (p.x / extent) * CELLS), ys = ring.map((p) => (p.y / extent) * CELLS);
    // The box around a block: blocks are small, and a cell too many at a corner is still beside it.
    const from = (v: number[]) => Math.max(0, Math.floor(Math.min(...v)) - reach), to = (v: number[]) => Math.min(CELLS - 1, Math.floor(Math.max(...v)) + reach);
    for (let j = from(ys); j <= to(ys); j++) mask.fill(1, j * CELLS + from(xs), Math.max(j * CELLS + from(xs), j * CELLS + to(xs) + 1));
  }
}

/** The land use of a piece that is in or beside a town, by where its middle lies; `mask` comes with the land cover's part and gains the blocks'. */
export function townLand(data: ArrayBuffer, mask: Uint8Array, z: number, y: number): ArrayBuffer {
  const layer = layerOf(data, 'landuse');
  if (!layer) return EMPTY();
  const metres = EARTH_M / 2 ** z / Math.cosh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z)) / CELLS;
  const blocks = pick(layer, (kind) => TERRAIN.urban.kinds.includes(String(kind))).flatMap((f) => f.loadGeometry().slice(0, 1));
  markBlocks(mask, blocks, layer.extent, Math.round(BESIDE_M / metres));
  if (!mask.includes(1)) return EMPTY();
  const cell = (v: number) => Math.min(CELLS - 1, Math.max(0, Math.floor((v / layer.extent) * CELLS)));
  return piece('landuse', layer.extent, pick(layer, (_kind, rings) => {
    const outer = rings[0];
    if (!outer?.length) return false;
    let sx = 0, sy = 0;
    for (const p of outer) { sx += p.x; sy += p.y; }
    return mask[cell(sy / outer.length) * CELLS + cell(sx / outer.length)] === 1;
  }));
}
