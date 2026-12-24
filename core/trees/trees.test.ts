// Area: maps
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_FROM, NONE_BELOW, readTreeTile, shareAt, SQUARES, TREE_BYTES } from './trees';

const file = (counts: Record<number, number[][]>) => {
  const trees = Object.values(counts).flat();
  const out = new ArrayBuffer(SQUARES * SQUARES * 4 + trees.length * TREE_BYTES);
  for (const [i, list] of Object.entries(counts)) new DataView(out).setUint32(Number(i) * 4, list.length, true);
  new Uint8Array(out, SQUARES * SQUARES * 4).set(trees.flat());
  return out;
};

describe('trees', () => {
  it('reads each square of a tile, and leaves out the empty ones', () => {
    const t = readTreeTile(file({ 1: [[1, 2, 80]], 6: [[3, 4, 40], [5, 6, 20]] }));
    expect(t.count).toBe(3);
    expect(t.squares).toEqual([{ column: 1, row: 0, start: 0, count: 1 }, { column: 2, row: 1, start: 3, count: 2 }]);
    expect([...t.data.subarray(3, 6)]).toEqual([3, 4, 40]);
  });

  it('refuses a file cut short', () => {
    expect(() => readTreeTile(file({ 0: [[1, 2, 3]] }).slice(0, -1))).toThrow('do not match');
    expect(() => readTreeTile(new ArrayBuffer(3))).toThrow('too short');
  });

  it('draws every tree close by, fewer further off, none in the distance', () => {
    expect(shareAt(100)).toBe(1);
    expect(shareAt(ALL_FROM)).toBe(1);
    expect(shareAt(6)).toBeLessThan(shareAt(8));
    expect(shareAt(NONE_BELOW)).toBe(0);
  });

  it('draws a smaller part of a thick forest from a distance, and all of it close by', () => {
    expect(shareAt(8, 9000)).toBeLessThan(shareAt(8, 3000));
    expect(9000 * shareAt(8, 9000)).toBeGreaterThan(3000 * shareAt(8, 3000));
    expect(shareAt(20, 9000)).toBe(1);
  });

  it('every built file is whole and listed, with trees of a believable height', () => {
    const { tiles } = JSON.parse(readFileSync('public/trees/index.json', 'utf8')) as { tiles: string[] };
    expect(readdirSync('public/trees').filter((f) => f.endsWith('.bin')).sort()).toEqual(tiles.map((t) => `${t}.bin`).sort());
    for (const t of tiles) {
      const b = readFileSync(`public/trees/${t}.bin`);
      const { data, count } = readTreeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
      let low = Infinity;
      for (let i = 0; i < count; i++) low = Math.min(low, data[i * TREE_BYTES + 2]!);
      expect(low / 4, t).toBeGreaterThanOrEqual(1.5);
    }
  });
});
