// Made-up answers in GeoMet's own form, for the layers no recorded set holds (snow, tides).

/** One band of 32-bit floats on a latitude and longitude grid, as GeoMet sends it. */
export function geoTiff(w: number, s: number, e: number, n: number, nx: number, ny: number, metres: number): Buffer {
  const tags: [number, number, number, number][] = [
    [256, 4, 1, nx], [257, 4, 1, ny], [258, 3, 1, 32], [259, 3, 1, 1], [273, 4, 1, 0], [277, 3, 1, 1], [278, 4, 1, ny], [279, 4, 1, nx * ny * 4], [339, 3, 1, 3],
    [33550, 12, 3, 0], [33922, 12, 6, 0],
  ];
  const places = 8 + 2 + tags.length * 12 + 4, data = places + 9 * 8;
  const b = Buffer.alloc(data + nx * ny * 4);
  b.write('II'); b.writeUInt16LE(42, 2); b.writeUInt32LE(8, 4); b.writeUInt16LE(tags.length, 8);
  tags.forEach(([tag, type, count, value], k) => {
    const o = 10 + k * 12;
    b.writeUInt16LE(tag, o); b.writeUInt16LE(type, o + 2); b.writeUInt32LE(count, o + 4);
    b.writeUInt32LE(tag === 273 ? data : tag === 33550 ? places : tag === 33922 ? places + 24 : value, o + 8);
  });
  [(e - w) / nx, (n - s) / ny, 0, 0, 0, 0, w, n, 0].forEach((v, k) => b.writeDoubleLE(v, places + k * 8));
  for (let i = 0; i < nx * ny; i++) b.writeFloatLE(metres, data + i * 4);
  return b;
}
