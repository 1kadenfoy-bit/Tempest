// Area: maps
import { describe, expect, it } from 'vitest';
import { readLayout, toAtlas, unpackLzw } from './landcover';

/** TIFF's LZW, as the file's makers pack it: codes of 9 to 12 bits, wider one code early. */
function pack(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let bits = 0, have = 0, width = 9, next = 258, known = new Map<string, number>();
  const put = (code: number) => { bits = ((bits << width) | code) >>> 0; have += width; while (have >= 8) { out.push((bits >>> (have - 8)) & 255); have -= 8; bits &= (1 << have) - 1; } };
  const codeOf = (s: string) => (s.length === 1 ? s.charCodeAt(0) : known.get(s)!);
  put(256);
  let had = '';
  for (const b of data) {
    const c = String.fromCharCode(b);
    if (!had || known.has(had + c)) { had += c; continue; }
    put(codeOf(had));
    known.set(had + c, next++);
    if (next === (1 << width) - 1 + 1 && width < 12) width++;
    if (next === 4095) { put(256); known = new Map(); next = 258; width = 9; }
    had = c;
  }
  put(codeOf(had));
  next++;
  if (next === 1 << width && width < 12) width++;
  put(257);
  if (have) out.push((bits << (8 - have)) & 255);
  return new Uint8Array(out);
}

/** The real file's shape, as read on Dec 24, 2026: the whole picture, a halved copy, and one that fits a block. */
function head(change: Partial<Record<number, number>> = {}): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(4000)), images = [[190001, 160001, 19386, 950874], [95000, 80000, 1416618, 1650234], [371, 312, 1885486, 14401]];
  v.setUint16(0, 0x4949, true); v.setUint16(2, 43, true); v.setBigUint64(8, 100n, true);
  images.forEach(([w, h, offsets, counts], i) => {
    const at = 100 + i * 400, tags: [number, number, number, number][] = [[256, 4, 1, w!], [257, 4, 1, h!], [258, 3, 1, 8], [259, 3, 1, 5], [317, 3, 1, 1], [322, 3, 1, 512], [323, 3, 1, 512], [324, 16, i < 2 ? 9 : 1, offsets!], [325, 4, i < 2 ? 9 : 1, counts!], [33550, 12, 3, 3000], [33922, 12, 6, 3100]];
    v.setBigUint64(at, BigInt(tags.length), true);
    tags.forEach(([id, type, n, value], k) => { const p = at + 8 + k * 20; v.setUint16(p, id, true); v.setUint16(p + 2, type, true); v.setBigUint64(p + 4, BigInt(n), true); v.setBigUint64(p + 12, BigInt(change[id] ?? value), true); });
    v.setBigUint64(at + 8 + tags.length * 20, i < 2 ? BigInt(at + 400) : 0n, true);
  });
  v.setFloat64(3000, 30, true); v.setFloat64(3124, -2600010, true); v.setFloat64(3132, 3914940, true);
  return v.buffer;
}

describe('the land cover of Canada', () => {
  it('unpacks a block, long runs and noise alike', () => {
    let s = 7;
    const noise = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24;
    for (const data of [new Uint8Array(40_000).fill(1), Uint8Array.from({ length: 40_000 }, noise), Uint8Array.from({ length: 40_000 }, (_, i) => (i % 97 < 40 ? 6 : noise() % 20))]) {
      expect(Buffer.from(unpackLzw(pack(data), data.length)).equals(Buffer.from(data))).toBe(true);
    }
  });

  it('says so when a block is cut short', () => {
    expect(() => unpackLzw(pack(new Uint8Array(5000).map((_, i) => i % 7)).slice(0, 60), 5000)).toThrow('early');
  });

  it('finds the pictures in the file’s own tags, and refuses one packed another way', () => {
    const l = readLayout(head());
    expect(l).toMatchObject({ block: 512, res: 30, origin: [-2600010, 3914940] });
    expect(l.levels).toEqual([{ width: 190001, height: 160001, offsets: 19386, counts: 950874, across: 372 }, { width: 95000, height: 80000, offsets: 1416618, counts: 1650234, across: 186 }]);
    expect(() => readLayout(head({ 259: 8 }))).toThrow('another way');
    expect(() => readLayout(new ArrayBuffer(100))).toThrow('not the file');
  });

  it('places the middle of its map, and keeps true scale on its two parallels', () => {
    toAtlas(-95, 49).forEach((v) => expect(v).toBeCloseTo(0, 3));
    for (const lat of [49, 77]) {
      const [x0, y0] = toAtlas(-120, lat), [x1, y1] = toAtlas(-119.99, lat), r = lat * (Math.PI / 180), e2 = 0.00669438002290;
      const real = ((6378137 * Math.cos(r)) / Math.sqrt(1 - e2 * Math.sin(r) ** 2)) * (0.01 * (Math.PI / 180));
      expect(Math.hypot(x1 - x0, y1 - y0) / real).toBeCloseTo(1, 5);
    }
  });
});
