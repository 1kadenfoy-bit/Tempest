// The height ruler on the map: which heights it spans, its marks, and the
// height under a finger. Pure numbers (m); the picture is
// app/map/height-rail.ts.

export interface Rail { low: number; high: number }

/** The least the ruler spans (m), so a flat place still offers other heights. */
const LEAST = 500;

/** From the lowest to the highest ground around the pin, in whole hundreds; the pin's own ground is always on it. */
export function railFor(ground: number, lowest: number, highest: number): Rail {
  const low = Math.max(0, Math.floor(Math.min(ground, lowest) / 100) * 100);
  const high = Math.ceil(Math.max(ground, highest) / 100) * 100;
  return { low, high: Math.max(high, low + LEAST) };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** How far up the ruler a height stands, 0 at the bottom to 1 at the top. */
export const railShare = (r: Rail, height: number): number => clamp((height - r.low) / (r.high - r.low), 0, 1);

/** The height that far up the ruler, in whole steps. */
export const railHeight = (r: Rail, share: number, step: number): number =>
  clamp(Math.round((r.low + clamp(share, 0, 1) * (r.high - r.low)) / step) * step, r.low, r.high);

/** The ruler's marks: every 100, 250, 500 or 1,000 m, as many as read well. */
export function railMarks(r: Rail): number[] {
  const step = [100, 250, 500, 1000].find((s) => (r.high - r.low) / s <= 6) ?? 2000;
  const out: number[] = [];
  for (let h = Math.ceil((r.low + 1) / step) * step; h < r.high; h += step) out.push(h);
  return out;
}

/** The lowest and highest of the heights in a box of a grid (rows north to south); null where the box holds none. */
export function lowestHighest(grid: { width: number; height: number; data: ArrayLike<number> }, box: { x0: number; y0: number; x1: number; y1: number }): [number, number] | null {
  let lo = Infinity, hi = -Infinity;
  const at = (v: number, most: number) => clamp(Math.round(v), 0, most);
  for (let y = at(box.y0, grid.height - 1); y <= at(box.y1, grid.height - 1); y++) {
    for (let x = at(box.x0, grid.width - 1); x <= at(box.x1, grid.width - 1); x++) {
      const v = grid.data[y * grid.width + x]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  return lo <= hi ? [lo, hi] : null;
}
