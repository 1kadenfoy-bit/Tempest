// The trees around a mountain, as tools/build-trees.mjs writes them: one file
// for each zoom 14 map tile, its trees in 4 × 4 squares, three bytes to a tree.
// Also how many of a square's trees are worth drawing from a distance.

/** The squares along one side of a tile. */
export const SQUARES = 4;
/** Bytes to a tree: how far east and south in its square (0 to 255), and its height in quarter metres. */
export const TREE_BYTES = 3;

/**
 * One square of a tile: where its trees begin in the file, in bytes, and how many it has. Plants placed by the land
 * cover (core/landscape/plants.ts) have a run for each kind, and in distant tiles only the first of them: `total` is
 * how many there would be.
 */
export interface TreeSquare { column: number; row: number; start: number; count: number; kind?: number; total?: number }
export interface TreeTile { data: Uint8Array; squares: TreeSquare[]; count: number }

/** A tile's file, read; throws when its length is not what its counts say. */
export function readTreeTile(file: ArrayBuffer): TreeTile {
  const head = SQUARES * SQUARES * 4;
  if (file.byteLength < head) throw new Error('trees: file too short');
  const view = new DataView(file), squares: TreeSquare[] = [];
  let count = 0;
  for (let i = 0; i < SQUARES * SQUARES; i++) {
    const n = view.getUint32(i * 4, true);
    if (n) squares.push({ column: i % SQUARES, row: Math.floor(i / SQUARES), start: count * TREE_BYTES, count: n });
    count += n;
  }
  if (file.byteLength !== head + count * TREE_BYTES) throw new Error('trees: the counts do not match the file');
  return { data: new Uint8Array(file, head), squares, count };
}

/** The tree sizes on screen are told by: a tree this tall. */
export const TYPICAL_M = 20;
/**
 * Points tall on screen: all trees of an open forest are drawn from here, and none below the second: about 29 km off for
 * a tall one (Kaden, Dec 27 2026: "it would be nice to display 3d objects farther away"; it was half of that). Their
 * number to a piece of screen stays the same however far they are, so twice as far is about a third more trees.
 */
export const ALL_FROM = 11, NONE_BELOW = 0.6;
/** Trees in a square (about 15 ha here) up to which a forest counts as open. */
const OPEN = 3500;
/**
 * Points tall on screen from which all of a square's trees are drawn. A thick forest covers the ground with a part of
 * its trees, so it waits until they stand closer: twice the trees is not twice the drawing.
 */
export const allFrom = (count: number): number => ALL_FROM * Math.min(1.8, Math.max(1, Math.sqrt(count / OPEN)));

/**
 * The share of trees drawn where a typical tree is `points` tall on screen: as many to a piece of screen however far
 * off they are, since past a point more trees only make the same green.
 */
export const shareAt = (points: number, count = 0): number => shareFrom(points, allFrom(count), NONE_BELOW);
export const shareFrom = (points: number, all: number, none: number): number => (points <= none ? 0 : Math.min(1, (points / all) ** 1.6));
/** The same two marks for bushes, grass and rocks. */
export const SMALL_ALL_FROM = 7, SMALL_NONE_BELOW = 1.6;
/** Small things are drawn larger than life from further off, up to this many times, or they could not be told apart. */
export const SMALL_GROWN = 2.2;
/** How tall something is on screen, in points, as drawn: `real`, and larger while that is small. */
export const pointsDrawn = (real: number, small: boolean): number => (small ? real * Math.min(SMALL_GROWN, Math.max(1, SMALL_ALL_FROM / real)) : real);
