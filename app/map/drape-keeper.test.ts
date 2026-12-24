// Area: maps
import { describe, expect, it } from 'vitest';
import { DrapeKeeper, halveDrapes, overGround, paintsGround } from './drape-keeper';

const types: Record<string, string> = { 'route-line': 'line', roads: 'line', peaks: 'symbol' };
const typeOf = (id: string) => types[id];
const line = { a: { layerIds: ['route-line'] } }, label = { a: { layerIds: ['peaks'] } };

describe('what lets the painted ground go', () => {
  it('knows tiles that put nothing on the ground', () => {
    expect(paintsGround({ buckets: {} }, 'geojson', typeOf)).toBe(false);
    expect(paintsGround({ buckets: label }, 'vector', typeOf)).toBe(false);
    expect(paintsGround({ buckets: line }, 'geojson', typeOf)).toBe(true);
    expect(paintsGround({}, 'raster-dem', typeOf)).toBe(true);
  });

  it('leaves a new tile to the library, and passes on one that loads again with something painted', () => {
    const k = new DrapeKeeper(typeOf, 'terrain-3d');
    const tile: { buckets: Record<string, { layerIds: string[] }> } = { buckets: line };
    const e = { dataType: 'source', sourceId: 'route-line', source: { type: 'geojson' }, tile };
    expect(k.passes(e)).toBe(false);
    expect(k.passes(e)).toBe(true);
    // The line is taken away: the ground must be painted once more, and then no longer.
    tile.buckets = {};
    expect(k.passes(e)).toBe(true);
    expect(k.passes(e)).toBe(false);
  });

  it('passes on everything about the style, whole sources, pictures and the ground itself', () => {
    const k = new DrapeKeeper(typeOf, 'terrain-3d');
    expect(k.passes({ dataType: 'style' })).toBe(true);
    expect(k.passes({ dataType: 'source', sourceId: 'x' })).toBe(true);
    expect(k.passes({ dataType: 'source', sourceId: 'shadow', source: { type: 'image' }, tile: {} })).toBe(true);
    expect(k.passes({ dataType: 'source', sourceId: 'terrain-3d', source: { type: 'raster-dem' }, tile: {} })).toBe(true);
  });
});

describe('the pieces the ground is painted in', () => {
  const piece = (z: number) => ({ overscaledZ: z, scaledTo: (to: number) => ({ key: `z${to}` }) });
  const source = { minzoom: 0, maxzoom: 14 };

  it('are half as wide, as sharp, with their heights from where they were', () => {
    const loaded = new Set(['z12']);
    const tileManager = { tileSize: 1024, _getSourceZoom: (p: { overscaledZ: number }) => p.overscaledZ - 1, findTileInCaches: (k: string) => (loaded.has(k) ? { dem: {} } : undefined) };
    const map = { terrain: { meshSize: 128, qualityFactor: 2, tileManager }, painter: { renderToTexture: { rttSize: 2048 } } };
    halveDrapes(map as never);
    expect([tileManager.tileSize, map.terrain.meshSize, map.painter.renderToTexture.rttSize]).toEqual([512, 64, 1024]);
    const zoomOf = tileManager._getSourceZoom as unknown as (p: object, s: object) => number;
    expect(zoomOf(piece(14), source)).toBe(12);
    // Far ground, whose heights two zooms out were never asked for.
    expect(zoomOf(piece(11), source)).toBe(10);
  });

  it('stay the library\'s own where it works differently', () => {
    const map = { terrain: { meshSize: 128 }, painter: {} };
    halveDrapes(map as never);
    expect(map.terrain.meshSize).toBe(128);
  });

  it('have names over the layer the lines go under', () => {
    const map = { getLayersOrder: () => ['roads', 'rivers-names', 'towns'] } as never;
    expect(overGround(map, 'rivers-names')).toBe('towns');
    expect(overGround(map, 'towns')).toBeUndefined();
    expect(overGround(map, undefined)).toBeUndefined();
  });
});
