// Area: maps
import { afterEach, describe, expect, it } from 'vitest';
import Point from '@mapbox/point-geometry';
import { VectorTile } from '@mapbox/vector-tile';
import { fromVectorTileJs, type VectorTileFeatureLike } from '@maplibre/vt-pbf';
import { PbfReader } from 'pbf';
import { clearPiece, cutLine, setClearing } from './clearing';
import { latOf, lonOf } from '../../core/geo/mercator';

const SQUARE = [[10, 10], [20, 10], [20, 20], [10, 20], [10, 10]] as const;
const line = (...p: [number, number][]) => p.map(([x, y]) => ({ x, y }));

describe('cutting a trail at a resort', () => {
  it('splits it where it goes in and comes out', () => {
    const { outside, inside } = cutLine(line([0, 15], [30, 15]), [SQUARE]);
    expect(outside).toEqual([line([0, 15], [10, 15]), line([20, 15], [30, 15])]);
    expect(inside).toEqual([line([10, 15], [20, 15])]);
  });
  it('leaves a trail wholly in or out in one part', () => {
    expect(cutLine(line([11, 11], [12, 15], [19, 19]), [SQUARE])).toEqual({ outside: [], inside: [line([11, 11], [12, 15], [19, 19])] });
    expect(cutLine(line([0, 0], [5, 30]), [SQUARE])).toEqual({ outside: [line([0, 0], [5, 30])], inside: [] });
  });
  it('counts two resorts that overlap as one ground', () => {
    const other = SQUARE.map(([x, y]) => [x + 5, y] as const);
    const { outside, inside } = cutLine(line([0, 15], [30, 15]), [SQUARE, other]);
    expect(outside).toHaveLength(2);
    expect(inside[0]![0]).toEqual({ x: 10, y: 15 });
    expect(inside.at(-1)!.at(-1)).toEqual({ x: 25, y: 15 });
  });
});

describe('a piece of the base map', () => {
  afterEach(() => setClearing([]));
  const Z = 13, X = 1300, Y = 2800;
  const feature = (kind: string, pts: [number, number][]): VectorTileFeatureLike => ({ type: 2, id: 1, properties: { kind }, extent: 4096, loadGeometry: () => [pts.map(([x, y]) => new Point(x, y))] });
  const piece = () => {
    const roads = [feature('path', [[0, 2000], [4000, 2000]]), feature('highway', [[0, 2100], [4000, 2100]])];
    const water = [feature('river', [[0, 0], [4000, 4000]])];
    const layer = (name: string, f: VectorTileFeatureLike[]) => ({ version: 2 as const, name, extent: 4096, length: f.length, feature: (i: number) => f[i]! });
    const b = fromVectorTileJs({ layers: { roads: layer('roads', roads), water: layer('water', water) } });
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  };
  const at = (x: number, y: number): [number, number] => [lonOf((X + x / 4096) / 2 ** Z), latOf((Y + y / 4096) / 2 ** Z)];
  const resort = [at(1000, 1000), at(3000, 1000), at(3000, 3000), at(1000, 3000), at(1000, 1000)];

  it('marks the trail inside the resort, and leaves the highway and the water alone', () => {
    setClearing([resort]);
    const tile = new VectorTile(new PbfReader(new Uint8Array(clearPiece(piece(), Z, X, Y))));
    const read = (name: string) => Array.from({ length: tile.layers[name]!.length }, (_, i) => tile.layers[name]!.feature(i)).map((f) => ({ p: f.properties, g: f.loadGeometry().map((l) => l.map((q) => [q.x, q.y])) }));
    expect(read('roads')).toEqual([
      { p: { kind: 'path' }, g: [[[0, 2000], [1000, 2000]], [[3000, 2000], [4000, 2000]]] },
      { p: { kind: 'path', resort: true }, g: [[[1000, 2000], [3000, 2000]]] },
      { p: { kind: 'highway' }, g: [[[0, 2100], [4000, 2100]]] },
    ]);
    expect(read('water')).toEqual([{ p: { kind: 'river' }, g: [[[0, 0], [4000, 4000]]] }]);
  });
  it('hands back the same piece where there is no resort, or far out', () => {
    const data = piece();
    expect(clearPiece(data, Z, X, Y)).toBe(data);
    setClearing([resort]);
    expect(clearPiece(data, Z, X + 5, Y)).toBe(data);
    expect(clearPiece(data, 10, X >> 3, Y >> 3)).toBe(data);
  });
});
