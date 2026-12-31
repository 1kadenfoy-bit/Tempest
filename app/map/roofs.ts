// Roofs on the 3D buildings (Maps section; Kaden, Dec 27 2026: "would adding a roof texture to the 3d buildings make
// them look nicer? Like a snowy room dry roof or dry roof"). Close in, a roof wears a small repeating picture, like the
// walls: shingles on houses, gravel with seams and vents on larger ones. Where the map draws the ground white, the
// roofs are white too.
//
// One amount of snow goes for all the roofs in view, from the same snow line as the ground (app/map/snow.ts): the
// base map does not know how high a building stands. It is that of the lowest ground around the middle of the map,
// where towns are, so a town under a white mountain keeps its dry roofs.
//
// The pictures are three of 64 by 64 pixels for each theme, the same for every building. Snow is painted into them,
// so the map swaps a picture and never builds its pieces again.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Theme } from '../theme/tokens';
import { WALL_FROM } from './windows';

type Rgb = readonly [number, number, number];
type Kind = 'house' | 'block' | 'tower';
const KINDS: readonly Kind[] = ['house', 'block', 'tower'];
const THEMES: readonly Theme[] = ['light', 'dark'];
/** The taller the lighter, as the buildings are further out. */
const DRY: Record<Kind, Record<Theme, Rgb>> = {
  house: { light: [190, 183, 173], dark: [98, 103, 107] },
  block: { light: [212, 208, 200], dark: [116, 122, 127] },
  tower: { light: [226, 225, 220], dark: [134, 141, 146] },
};
const SIZE = 64;
const NAME = (kind: Kind, theme: Theme) => `roof-${kind}-${theme}`;
/** The snow comes in this many steps, so a small move of the map changes nothing. */
const STEPS = 4;

/** Waves that meet at the picture's edges, 0 to 1: drifts, and where the first snow lies. */
function drift(x: number, y: number): number {
  const a = (2 * Math.PI) / SIZE;
  return 0.5 + (Math.sin(a * (x + 2 * y)) + Math.sin(a * (3 * x - y) + 1) + Math.sin(a * (2 * x + 5 * y) + 2)) / 6;
}
/** A grain that looks like no pattern at this size, the same on every device: -1 to 1. */
function grain(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

/** How much lighter or darker than its own colour a dry roof is at a pixel. */
function dryShade(kind: Kind, x: number, y: number): number {
  if (kind === 'house') {
    const row = Math.floor(y / 4);
    return (y % 4 === 0 ? -16 : 0) + ((x + (row % 2) * 4) % 8 === 0 ? -8 : 0) + 4 * grain(Math.floor((x + (row % 2) * 4) / 8) % 8, row);
  }
  // Two vents, each with its shadow, on every stretch of flat roof.
  for (const [vx, vy, w, h] of [[8, 10, 7, 5], [42, 38, 5, 8]] as const) {
    if (x >= vx && x < vx + w && y >= vy && y < vy + h) return 14;
    if (x >= vx + 2 && x < vx + w + 2 && y >= vy + 2 && y < vy + h + 2) return -24;
  }
  return (x % 32 === 0 || y % 32 === 0 ? -12 : 0) + 4 * grain(x, y);
}

/** The picture of one kind of roof, with `snow` from none (0) to all white (1). */
export function roofPixels(kind: Kind, theme: Theme, snow: number, white: Rgb): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4), dry = DRY[kind][theme];
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const d = drift(x, y), shade = dryShade(kind, x, y);
    // The first snow lies in patches; full snow hides the roof but for a trace of its shapes.
    const cover = snow <= 0 ? 0 : Math.min(1, Math.max(0, (snow * 1.6 - d) / 0.6));
    const at = (y * SIZE + x) * 4;
    for (let c = 0; c < 3; c++) out[at + c] = (dry[c]! + shade) * (1 - cover) + (white[c]! - 10 * d + shade * 0.25) * cover;
    out[at + 3] = 255;
  }
  return out;
}

/** Which picture a building of this height wears: the same kinds as its walls. */
export const roofPattern = (height: unknown, theme: Theme) => ['step', height, NAME('house', theme), WALL_FROM.block, NAME('block', theme), WALL_FROM.tower, NAME('tower', theme)] as never;

/** Gives the map the pictures, or new ones with this much snow. */
export function drawRoofImages(map: MapLibreMap, snow: number, white: Record<Theme, Rgb>): void {
  for (const kind of KINDS) for (const theme of THEMES) {
    const image = new ImageData(roofPixels(kind, theme, snow, white[theme]), SIZE, SIZE);
    if (map.hasImage(NAME(kind, theme))) map.updateImage(NAME(kind, theme), image);
    else map.addImage(NAME(kind, theme), image, { pixelRatio: 2 });
  }
}

/** Snow on the roofs from none (0) to full (1): the ground's own soft edge, `edge` metres either side of its line. */
export function roofSnow(line: number | null, ground: number | null, edge: number): number {
  if (line === null || ground === null) return 0;
  return Math.round(Math.min(1, Math.max(0, (ground - line + edge) / (2 * edge))) * STEPS) / STEPS;
}

/** The lowest ground in the middle half of the screen's width (m), or null before the terrain is there. */
export function groundInView(map: MapLibreMap): number | null {
  const { lng, lat } = map.getCenter();
  const dx = (map.getContainer().clientWidth / 4) * (360 / (512 * 2 ** map.getZoom())), dy = dx * Math.cos((lat * Math.PI) / 180);
  const heights = ([[0, 0], [dx, 0], [-dx, 0], [0, dy], [0, -dy]] as const).flatMap(([x, y]) => map.queryTerrainElevation([lng + x, lat + y]) ?? []);
  return heights.length ? Math.min(...heights) : null;
}
