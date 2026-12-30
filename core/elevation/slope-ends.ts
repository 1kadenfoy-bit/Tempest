// The top and the foot of the slope a place stands on, read from the ground itself
// (Kaden, Dec 26 2026: the made-up route went to a higher mountain from a peak, to a lower
// valley from a valley, and across country to ones that made no sense).
//
// The top: uphill from the place to the first real summit, over the small bumps and dips on the
// way. The foot: where water from the place runs down to, up to the first real stream, river or lake.
// Pure: the app gives it a square of heights with the place in the middle.

/** Heights on a square grid, rows north to south; the place is the middle cell. `side` is odd. */
export interface GroundSquare { side: number; cellM: number; data: Float32Array }
export interface SlopeEnd { x: number; y: number; e: number }
/** Where the top and the foot are, in cells. `here`: the place itself stands on it. No top (null): no mountain stands over it. */
export interface SlopeEnds { top: SlopeEnd | 'here' | null; foot: SlopeEnd | 'here' }

/** Past a top the ground drops at least this much before any higher ground: less is a bump on the slope. */
export const DIP_M = 25;
/** For a peak with a name, this much is enough. */
export const NAMED_DIP_M = 15;
/** A mountain rises at least this much over the lowest ground within AROUND_M. */
export const RISE_M = 100;
export const AROUND_M = 1500;
/** And it stands over the place: at least this much of a climb for the way there. On flatter ground there is no peak to speak of. */
export const LEAST_CLIMB = 0.05;
/** Ground that drains into a spot, for it to be a valley: a stream, not a gully (km²). */
export const STREAM_KM2 = 3;
/**
 * A stream that still falls this steeply over the next AHEAD_M is leaving the foot of a bowl, not in the
 * valley yet: the foot is further down (Kaden, Dec 27 2026: "I find it stops like at the base of bowls").
 */
export const STEEP_STREAM = 0.1;
export const AHEAD_M = 600;
/** Where this much ground drains in, it is a valley however steep the stream (km²). */
export const VALLEY_KM2 = 10;
/** This close to the top, and no further under it, the place stands on it. */
export const ON_TOP_M = 250;
export const ON_TOP_CLIMB_M = 50;
/** This little above the foot, the place stands on it. */
export const ON_FOOT_M = 20;
/** The foot is looked for this far from the place, in a straight line: on a plain that slopes gently it is as far as it goes. */
export const FOOT_MOST_M = 3500;

/** Cells by height, the lowest out first. */
class Heap {
  private keys: number[] = [];
  private cells: number[] = [];
  get size(): number { return this.cells.length; }
  push(key: number, cell: number): void {
    const { keys, cells } = this;
    let i = cells.length;
    for (; i > 0;) {
      const up = (i - 1) >> 1;
      if (keys[up]! <= key) break;
      keys[i] = keys[up]!; cells[i] = cells[up]!; i = up;
    }
    keys[i] = key; cells[i] = cell;
  }
  pop(): number {
    const { keys, cells } = this, out = cells[0]!, key = keys.pop()!, cell = cells.pop()!, n = cells.length;
    if (!n) return out;
    let i = 0;
    for (;;) {
      let k = 2 * i + 1;
      if (k >= n) break;
      if (k + 1 < n && keys[k + 1]! < keys[k]!) k++;
      if (keys[k]! >= key) break;
      keys[i] = keys[k]!; cells[i] = cells[k]!; i = k;
    }
    keys[i] = key; cells[i] = cell;
    return out;
  }
}

const NEXT = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

/** The cells beside one, inside the square. */
function around(cell: number, side: number, each: (cell: number) => void): void {
  const x = cell % side, y = (cell - x) / side;
  for (const [dx, dy] of NEXT) {
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < side && ny < side) each(ny * side + nx);
  }
}

/** How far a cell stands over the lowest ground round it. */
function rise({ side, cellM, data }: GroundSquare, cell: number): number {
  const r = Math.round(AROUND_M / cellM), cx = cell % side, cy = (cell - cx) / side;
  let low = Infinity;
  for (let y = Math.max(0, cy - r); y <= Math.min(side - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r); x <= Math.min(side - 1, cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) low = Math.min(low, data[y * side + x]!);
  }
  return data[cell]! - low;
}

/**
 * Uphill: always on from the highest ground reached so far, until all that is left lies a clear dip
 * under the highest spot. `named`: whether a peak with a name stands there.
 */
export function topOf(g: GroundSquare, named: (x: number, y: number) => boolean = () => false): SlopeEnds['top'] {
  const { side, cellM, data } = g, mid = (side * side - 1) / 2, half = (side - 1) / 2;
  const seen = new Uint8Array(side * side), heap = new Heap();
  // The highest spot so far, and what stands there: the smallest dip that makes it a top.
  let top = mid, asked = -1, enough = DIP_M;
  seen[mid] = 1;
  heap.push(-data[mid]!, mid);
  while (heap.size) {
    const cell = heap.pop(), dip = data[top]! - data[cell]!;
    if (dip < 0) top = cell;
    if (dip > NAMED_DIP_M) {
      const x = top % side, y = Math.floor(top / side), e = data[top]!;
      if (asked !== top) { asked = top; enough = rise(g, top) < RISE_M ? Infinity : named(x, y) ? NAMED_DIP_M : DIP_M; }
      if (dip > enough) {
        const far = Math.hypot(x - half, y - half) * cellM, climb = e - data[mid]!;
        if (far <= ON_TOP_M && climb <= ON_TOP_CLIMB_M) return 'here';
        return climb < LEAST_CLIMB * far ? null : { x, y, e };
      }
    }
    around(cell, side, (n) => { if (!seen[n]) { seen[n] = 1; heap.push(-data[n]!, n); } });
  }
  return null;
}

/** Downhill the way water runs, out of any hollow over its lowest edge, to the first stream past the bowls, or the first bigger one. */
export function footOf({ side, cellM, data }: GroundSquare): SlopeEnds['foot'] {
  const n = side * side, mid = (n - 1) / 2;
  // From the edges in, the lowest first: each cell then drains to the one it was reached from.
  const to = new Int32Array(n).fill(-1), seen = new Uint8Array(n), order = new Int32Array(n), heap = new Heap();
  const level = Float32Array.from(data);
  for (let k = 0; k < side; k++) for (const cell of [k, n - 1 - k, k * side, k * side + side - 1]) if (!seen[cell]) { seen[cell] = 1; heap.push(level[cell]!, cell); }
  for (let k = 0; heap.size; k++) {
    const cell = heap.pop();
    order[k] = cell;
    around(cell, side, (c) => {
      if (seen[c]) return;
      seen[c] = 1;
      to[c] = cell;
      level[c] = Math.max(level[c]!, level[cell]!);
      heap.push(level[c]!, c);
    });
  }
  // Water takes the steepest way down; the way it was reached only out of a hollow or over a lake.
  for (let cell = 0; cell < n; cell++) {
    if (to[cell]! < 0) continue;
    let steepest = 0;
    around(cell, side, (c) => {
      const gap = Math.abs(c - cell), fall = (level[cell]! - level[c]!) / (gap === 1 || gap === side ? 1 : Math.SQRT2);
      if (fall > steepest) { steepest = fall; to[cell] = c; }
    });
  }
  const drains = new Float32Array(n).fill((cellM / 1000) ** 2);
  for (let k = n - 1; k >= 0; k--) { const cell = order[k]!; if (to[cell]! >= 0) drains[to[cell]!]! += drains[cell]!; }
  let cell = mid;
  const half = (side - 1) / 2;
  const far = (c: number) => Math.hypot((c % side) - half, Math.floor(c / side) - half) * cellM;
  /** How steeply the water falls on from a cell, over the next AHEAD_M of its way. */
  const fallAhead = (from: number) => {
    let c = from, m = 0;
    while (m < AHEAD_M && to[c]! >= 0) {
      const gap = Math.abs(to[c]! - c);
      m += cellM * (gap === 1 || gap === side ? 1 : Math.SQRT2);
      c = to[c]!;
    }
    return m ? (level[from]! - level[c]!) / m : 0;
  };
  const inValley = (c: number) => drains[c]! >= VALLEY_KM2 || (drains[c]! >= STREAM_KM2 && fallAhead(c) <= STEEP_STREAM);
  while (!inValley(cell) && to[cell]! >= 0 && far(to[cell]!) <= FOOT_MOST_M) cell = to[cell]!;
  return data[mid]! - data[cell]! < ON_FOOT_M ? 'here' : { x: cell % side, y: Math.floor(cell / side), e: data[cell]! };
}
