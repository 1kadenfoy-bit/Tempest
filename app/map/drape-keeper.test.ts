// Area: maps
import { describe, expect, it } from 'vitest';
import { DrapeKeeper, paintsGround } from './drape-keeper';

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
