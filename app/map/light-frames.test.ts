// Area: maps
import { describe, expect, it } from 'vitest';
import { holdsNothing, lightFrames } from './light-frames';

const shapes = (n: number, loaded = true) => ({ type: 'geojson', loaded: () => loaded, _data: { geojson: { type: 'FeatureCollection', features: Array(n).fill({}) } } });

describe('holdsNothing', () => {
  it('is true only for a loaded, empty collection of shapes', () => {
    expect(holdsNothing(shapes(0))).toBe(true);
    expect(holdsNothing(shapes(0, false))).toBe(false);
    expect(holdsNothing(shapes(2))).toBe(false);
    expect(holdsNothing({ type: 'geojson', loaded: () => true, _data: { updateable: new Map() } })).toBe(true);
    expect(holdsNothing({ type: 'geojson', loaded: () => true, _data: { updateable: new Map([[1, {}]]) } })).toBe(false);
    // One shape on its own, an address, and other kinds of source.
    expect(holdsNothing({ type: 'geojson', loaded: () => true, _data: { geojson: { type: 'Feature' } } })).toBe(false);
    expect(holdsNothing({ type: 'geojson', loaded: () => true, _data: {} })).toBe(false);
    expect(holdsNothing({ type: 'vector', loaded: () => true })).toBe(false);
    expect(holdsNothing(undefined)).toBe(false);
  });
});

describe('lightFrames', () => {
  const setUp = () => {
    let looked = 0;
    const seen: Record<string, boolean | undefined> = {};
    class Ground { getMinMaxElevation(piece: { key: string }) { looked++; return { minElevation: 0, maxElevation: piece.key.length }; } }
    const terrain = new Ground();
    const empty = { used: true, getSource: () => shapes(0) }, full = { used: true, getSource: () => shapes(1) }, off = { used: false, getSource: () => shapes(0) };
    const tileManagers: Record<string, { used: boolean }> = { empty, full, off };
    const style = {
      tileManagers,
      _updateSources() {
        for (const [id, p] of Object.entries(tileManagers)) {
          seen[id] = p.used;
          expect(terrain.getMinMaxElevation({ key: 'abc' })).toEqual({ minElevation: 0, maxElevation: 3 });
        }
      },
    };
    lightFrames({ terrain, style } as never);
    return { style, terrain, tileManagers, seen, looked: () => looked };
  };

  it('gives an empty source no pieces, and leaves its use as it was', () => {
    const { style, tileManagers, seen } = setUp();
    style._updateSources();
    expect(seen).toEqual({ empty: false, full: true, off: false });
    expect(Object.values(tileManagers).map((p) => p.used)).toEqual([true, true, false]);
  });

  it('looks up a piece of ground once a frame, afresh in the next', () => {
    const { style, terrain, looked } = setUp();
    style._updateSources();
    expect(looked()).toBe(1);
    style._updateSources();
    expect(looked()).toBe(2);
    expect(Object.hasOwn(terrain, 'getMinMaxElevation')).toBe(false);
  });
});
