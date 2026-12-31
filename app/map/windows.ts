// Windows on the 3D buildings (Maps section; Kaden, Dec 24 2026: "make the building look more real? Like give them
// windows"). Close in, a building is its walls, with a small repeating picture of windows on them, and its roof as a
// second, flat piece in the building's own colour. The picture is the same few pixels for every building of its kind,
// so it costs no more memory in a city than in a village. At night some of the windows are lit.
//
// The base map knows a building's outline and height, not its walls: the windows are drawn from a pattern and say
// nothing about the real ones.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Theme } from '../theme/tokens';

/** A kind of wall, by the building's height (m): how much of each window's square is glass, across and up, and how far apart the lit ones are at night. */
interface Wall { from: number; wide: number; tall: number; lit: number; wall: Record<Theme, readonly [number, number, number]> }
type Kind = 'house' | 'block' | 'tower';
const WALLS: Record<Kind, Wall> = {
  house: { from: 0, wide: 3, tall: 3, lit: 3, wall: { light: [226, 221, 210], dark: [104, 110, 114] } },
  block: { from: 10, wide: 4, tall: 5, lit: 4, wall: { light: [222, 217, 208], dark: [112, 119, 124] } },
  tower: { from: 30, wide: 6, tall: 6, lit: 5, wall: { light: [213, 219, 224], dark: [120, 129, 136] } },
};
/** The heights (m) from which a building is a block, and a tower. */
export const WALL_FROM = { block: WALLS.block.from, tower: WALLS.tower.from } as const;
const GLASS: Record<Theme, readonly [number, number, number]> = { light: [148, 176, 198], dark: [52, 62, 72] };
const LIT = [242, 208, 142] as const;

/** One window with the wall around it, in the picture's pixels, and how many of them the picture holds each way. */
const CELL = 8;
const CELLS = 8;
const SIZE = CELL * CELLS;
const NAME = (kind: Kind, theme: Theme) => `windows-${kind}-${theme}`;

/** The picture of one kind of wall. */
export function wallPixels(kind: Kind, theme: Theme): Uint8ClampedArray<ArrayBuffer> {
  const { wide, tall, lit, wall } = WALLS[kind];
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const col = Math.floor(x / CELL), row = Math.floor(y / CELL);
    const glass = x % CELL < wide && y % CELL < tall;
    // A scatter that looks like no pattern at this size, the same on every device.
    const on = theme === 'dark' && (col * 5 + row * 3 + ((col * row) % 7)) % lit === 0;
    const c = glass ? (on ? LIT : GLASS[theme]) : wall[theme];
    out.set([c[0], c[1], c[2], 255], (y * SIZE + x) * 4);
  }
  return out;
}

/** Which picture a building of this height wears. */
export const wallPattern = (height: unknown, theme: Theme) => ['step', height, NAME('house', theme), WALLS.block.from, NAME('block', theme), WALLS.tower.from, NAME('tower', theme)] as never;

/** Gives the map the pictures. They must be there before the first building that wears one: it is built without its walls otherwise. */
export function addWindowImages(map: MapLibreMap): void {
  for (const kind of ['house', 'block', 'tower'] as const) for (const theme of ['light', 'dark'] as const) {
    if (!map.hasImage(NAME(kind, theme))) map.addImage(NAME(kind, theme), new ImageData(wallPixels(kind, theme), SIZE, SIZE), { pixelRatio: 2 });
  }
}
