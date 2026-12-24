// Area: maps
import { VectorTile } from '@mapbox/vector-tile';
import { fromVectorTileJs, type VectorTileFeatureLike } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';
import { describe, expect, it } from 'vitest';
import { CELLS, builtUp, coverMask, townLand, townOutlines } from './town-filter';

const EXTENT = 4096;
type Shape = [kind: string, west: number, north: number, east: number, south: number];
/** A map piece with square shapes in one layer; places are shares of the piece. */
function piece(name: string, shapes: Shape[]): ArrayBuffer {
  const features = shapes.map(([kind, w, n, e, s], i): VectorTileFeatureLike => {
    const ring = [[w, n], [e, n], [e, s], [w, s], [w, n]].map(([x, y]) => ({ x: x! * EXTENT, y: y! * EXTENT }));
    return { type: 3, properties: { kind }, id: i + 1, extent: EXTENT, loadGeometry: () => [ring] as never };
  });
  const out = fromVectorTileJs({ layers: { [name]: { version: 2, name, extent: EXTENT, length: features.length, feature: (i) => features[i]! } } });
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}
function kinds(data: ArrayBuffer, name: string): string[] {
  if (!data.byteLength) return [];
  const l = new VectorTile(new PbfReader(new Uint8Array(data))).layers[name];
  return l ? Array.from({ length: l.length }, (_, i) => String(l.feature(i).properties.kind)) : [];
}
const none = () => new Uint8Array(CELLS * CELLS);

// Kaden, Dec 24 2026: "cities need to be improved": Vancouver was drawn as forest with streets through it.
describe('towns on the map', () => {
  it('keeps only the built-up land of the land cover, and knows which part of a closer piece it covers', () => {
    // Zoom 7: the west half is town.
    const { data, outlines } = builtUp(piece('landcover', [['urban_area', 0, 0, 0.5, 1], ['forest', 0.5, 0, 1, 1]]));
    expect(kinds(data, 'landcover')).toEqual(['urban_area']);
    // Two zooms closer, the second piece of four from the west is all town, the third has none.
    expect(coverMask(outlines, 9, 20 * 4 + 1, 40 * 4).every((v) => v === 1)).toBe(true);
    expect(coverMask(outlines, 9, 20 * 4 + 2, 40 * 4).includes(1)).toBe(false);
  });

  it('a park among or beside blocks is the town\u2019s; a park far from any is left to the country', () => {
    // Zoom 13: a piece is about 3 km across in BC.
    const land = piece('landuse', [['residential', 0.1, 0.1, 0.3, 0.3], ['park', 0.31, 0.15, 0.36, 0.25], ['park', 0.7, 0.7, 0.9, 0.9]]);
    expect(kinds(townLand(land, none(), 13, 2803), 'landuse')).toEqual(['residential', 'park']);
  });

  it('tells the blocks from the greens for the pictures of the hikes', () => {
    const { blocks, greens } = townOutlines(piece('landuse', [['residential', 0, 0, 0.5, 0.5], ['park', 0.1, 0.1, 0.2, 0.2], ['farmland', 0.6, 0.6, 1, 1]]));
    expect([blocks.length, greens.length]).toEqual([1, 1]);
    expect(townOutlines(piece('water', [['ocean', 0, 0, 1, 1]])).water.length).toBe(1);
    expect(blocks[0]![0]!.some((p) => p.x === 0.5 && p.y === 0.5)).toBe(true);
  });

  it('a piece with no town in it gives nothing', () => {
    expect(townLand(piece('landuse', [['park', 0, 0, 1, 1], ['wood', 0.2, 0.2, 0.4, 0.4]]), none(), 13, 2803).byteLength).toBe(0);
    expect(townLand(new ArrayBuffer(0), none(), 13, 2803).byteLength).toBe(0);
  });
});
