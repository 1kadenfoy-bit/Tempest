import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readLayout, unpack } from './heights';

/** A square block packed as the file packs it: each pixel as the difference of its bits from the one to its left. */
function packed(size: number, h: (r: number, c: number) => number): Uint8Array<ArrayBuffer> {
  const f = new Float32Array(size * size);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) f[r * size + c] = h(r, c);
  const bits = new Int32Array(f.buffer);
  for (let r = 0; r < size; r++) for (let c = size - 1; c > 0; c--) bits[r * size + c] = bits[r * size + c]! - bits[r * size + c - 1]!;
  return new Uint8Array(deflateSync(new Uint8Array(f.buffer)));
}

describe('the tree-free ground model', () => {
  it('unpacks the part of a block asked for, last row and column included', async () => {
    const size = 64, h = (r: number, c: number) => 1200.25 + r * 10 - c * 0.5;
    const got = await unpack(packed(size, h), size, { r0: 5, r1: 63, c0: 40, c1: 63 });
    expect(got).toHaveLength(59 * 24);
    expect(got[0]).toBe(h(5, 40));
    expect(got[got.length - 1]).toBe(h(63, 63));
  });

  it('says so when a block is cut short', async () => {
    const whole = packed(64, (r, c) => Math.sin(r * 97 + c * 31) * 1000);
    await expect(unpack(whole.slice(0, whole.length / 2), 64, { r0: 0, r1: 63, c0: 0, c1: 63 })).rejects.toThrow();
  });

  /** The real file's first image as read on Dec 23, 2026: its tags, with the tables they point to put close by. */
  function file(change: Partial<Record<number, number>> = {}): ArrayBuffer {
    const tags: [number, number, number, number][] = [
      [256, 4, 1, 1296009], [257, 4, 1, 540009], [258, 3, 1, 32], [259, 3, 1, 8], [317, 3, 1, 2], [322, 3, 1, 2048], [323, 3, 1, 2048],
      [324, 16, 167112, 5000], [325, 4, 167112, 6000], [339, 3, 1, 3], [33550, 12, 3, 700], [33922, 12, 6, 800],
    ];
    const v = new DataView(new ArrayBuffer(1000));
    v.setUint16(0, 0x4949, true); v.setUint16(2, 43, true); v.setUint16(4, 8, true); v.setBigUint64(8, 64n, true);
    v.setBigUint64(64, BigInt(tags.length), true);
    tags.forEach(([id, type, n, value], i) => {
      const p = 72 + i * 20;
      v.setUint16(p, id, true); v.setUint16(p + 2, type, true); v.setBigUint64(p + 4, BigInt(n), true); v.setBigUint64(p + 12, BigInt(change[id] ?? value), true);
    });
    [1 / 3600, 1 / 3600, 0].forEach((x, i) => v.setFloat64(700 + 8 * i, x, true));
    [0, 0, 0, -180.00125, 85.00125, 0].forEach((x, i) => v.setFloat64(800 + 8 * i, x, true));
    return v.buffer;
  }
  const from = (f: ArrayBuffer) => async (at: number, n: number) => f.slice(at, at + n);

  it('finds the block tables and the map corner in the file’s own tags', async () => {
    const l = await readLayout(from(file()));
    expect(l).toMatchObject({ width: 1296009, height: 540009, block: 2048, offsets: 5000, counts: 6000 });
    expect(l.origin[0]).toBeCloseTo(-180.00125, 6);
    expect(l.res[0]).toBeCloseTo(1 / 3600, 9);
  });

  it('refuses a file packed another way rather than read wrong heights', async () => {
    await expect(readLayout(from(file({ 259: 5 })))).rejects.toThrow('another way');
  });
});
