// Reads SNODAS, the US National Weather Service's daily analysis of the snow
// on the ground (1 km, the lower 48 states and a little beyond), and cuts it
// into tiles a phone can ask for. Format: the .txt file beside each grid.

/** The grid: whole numbers of two bytes, the high one first, millimetres, from the north-west corner; -9999 where there is none. */
export const GRID = { nx: 6935, ny: 3351, west: -124.733333, north: 52.875, step: 1 / 120, none: -9999 };
/** The tiles: 5° a side, in squares of about 2.5 km, whole centimetres of two bytes, the low one first, rows from the south; NONE where there is none. */
export const TILE = { size: 5, nx: 150, ny: 200, none: 65535 };

/** The files of a tar archive by name. */
export function untar(buf) {
  const files = new Map();
  for (let at = 0; at + 512 <= buf.length && buf[at]; ) {
    const text = (from, n) => buf.toString('latin1', at + from, at + from + n).replace(/\0.*$/s, '').trim(), size = parseInt(text(124, 12), 8);
    if (!(size >= 0) || at + 512 + size > buf.length) throw new Error('the archive is cut short');
    files.set(text(0, 100), buf.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

/** The hour a grid stands for, from its .txt file. */
export function hourOf(text) {
  const n = (what) => Number(new RegExp(`^Start ${what}: *(\\d+)`, 'm').exec(text)?.[1] ?? NaN), t = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'));
  if (!/^Data units: Meters \/ 1000/m.test(text) || !new RegExp(`^Number of columns: ${GRID.nx}\\b`, 'm').test(text) || !new RegExp(`^Number of rows: ${GRID.ny}\\b`, 'm').test(text) || Number.isNaN(t)) throw new Error('the snow analysis has another shape');
  return t;
}

/** The tiles that hold any snow, or bare ground, by "west_south": each square the mean depth of the grid's squares in it, where half of them say. */
export function tilesOf(data, grid = GRID, tile = TILE) {
  if (data.length < grid.nx * grid.ny * 2) throw new Error('the snow analysis is cut short');
  const sums = new Map(), dx = tile.size / tile.nx, dy = tile.size / tile.ny, full = Math.round(dx / grid.step) * Math.round(dy / grid.step);
  for (let j = 0; j < grid.ny; j++) {
    const lat = grid.north - (j + 0.5) * grid.step, s = Math.floor(lat / tile.size) * tile.size, row = Math.floor((lat - s) / dy);
    for (let i = 0; i < grid.nx; i++) {
      const v = data.readInt16BE((j * grid.nx + i) * 2);
      if (v === grid.none || v < 0) continue;
      const lon = grid.west + (i + 0.5) * grid.step, w = Math.floor(lon / tile.size) * tile.size, key = `${w}_${s}`;
      let t = sums.get(key);
      if (!t) sums.set(key, t = { mm: new Float64Array(tile.nx * tile.ny), n: new Uint16Array(tile.nx * tile.ny) });
      const k = row * tile.nx + Math.floor((lon - w) / dx);
      t.mm[k] += v; t.n[k]++;
    }
  }
  return new Map([...sums].map(([key, { mm, n }]) => {
    const out = Buffer.alloc(mm.length * 2);
    mm.forEach((v, k) => out.writeUInt16LE(n[k] * 2 >= full ? Math.min(tile.none - 1, Math.round(v / n[k] / 10)) : tile.none, k * 2));
    return [key, out];
  }));
}
