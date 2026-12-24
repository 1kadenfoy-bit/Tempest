// The trees around a mountain, as tools/build-trees.mjs writes them: one file
// for each zoom 14 map tile, its trees in 4 × 4 squares, three bytes to a tree.
// Also how many of a square's trees are worth drawing from a distance.

/** The squares along one side of a tile. */
export const SQUARES = 4;
/** Bytes to a tree: how far east and south in its square (0 to 255), and its height in quarter metres. */
export const TREE_BYTES = 3;

/** One square of a tile: where its trees begin in the file, in bytes, and how many it has. */
export interface TreeSquare { column: number; row: number; start: number; count: number }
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
/** Points tall on screen: all trees are drawn from here, and none below the second. */
export const ALL_FROM = 11, NONE_BELOW = 3;

/**
 * The share of trees drawn where a typical tree is `points` tall on screen: as many to a piece of screen however far
 * off they are, since past a point more trees only make the same green.
 */
export const shareAt = (points: number): number => (points <= NONE_BELOW ? 0 : Math.min(1, (points / ALL_FROM) ** 1.6));
