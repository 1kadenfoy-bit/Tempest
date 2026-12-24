// The forest's grain (Maps section): small dark crowns scattered over the woods,
// so forest reads as forest under a weather colour, and as trees standing in the
// snow in winter. A still pattern laid over the forest shapes (the BC zones, and
// OpenStreetMap's woods elsewhere), the same picture at the same places for both,
// so nothing doubles where they meet.
import type { LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import type { Theme } from '../theme/tokens';

/** The pattern's side in pixels, drawn for a phone's double sharpness. It repeats without a seam. */
const SIZE = 256;
/** The crowns: the forest's own green, darker. */
const CROWN: Record<Theme, readonly [number, number, number]> = { dark: [24, 46, 36], light: [74, 116, 82] };
const PATTERN = (theme: Theme) => `trees-${theme}`;
/** The share of the forest the crowns cover, and how soft their edges are (both on the 0 to 1 noise). */
const COVER = 0.56;
const EDGE = 0.1;

/** A small seeded random generator, so the pattern is the same on every device. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** Smooth random heights, 0 to 1, that join up at the edges: `cells` lumps to a side. */
function lumps(cells: number, seed: number): (x: number, y: number) => number {
  const r = rng(seed);
  const at = Float32Array.from({ length: cells * cells }, r);
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const u = (x / SIZE) * cells, v = (y / SIZE) * cells;
    const i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
    const g = (p: number, q: number) => at[((q % cells) + cells) % cells * cells + (((p % cells) + cells) % cells)]!;
    return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
  };
}

function treeImage(theme: Theme): ImageData {
  const fine = lumps(44, 11), stands = lumps(8, 29);
  const [r, g, b] = CROWN[theme];
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    // Crowns, thicker in some stands and thinner in others.
    const h = 0.55 * fine(x, y) + 0.45 * stands(x, y);
    const a = Math.min(1, Math.max(0, (h - (1 - COVER) + EDGE) / (2 * EDGE)));
    data.set([r, g, b, 255 * a], (y * SIZE + x) * 4);
  }
  return new ImageData(data, SIZE, SIZE);
}

/** Draws the pattern when a layer first asks for it. */
export function registerTreeImages(map: MapLibreMap): void {
  map.on('styleimagemissing', (e) => {
    for (const t of ['light', 'dark'] as const) if (e.id === PATTERN(t) && !map.hasImage(e.id)) map.addImage(e.id, treeImage(t), { pixelRatio: 2 });
  });
}

/** How strongly the crowns show, by zoom: none over a region, where they would only be noise. */
const SHOWS = ['interpolate', ['linear'], ['zoom'], 8.5, 0, 10.5, 0.8, 14, 0.6];

/** The grain over a forest shape. */
export const treeLayer = (id: string, source: string, sourceLayer: string, filter: unknown, theme: Theme): LayerSpecification => ({
  id, type: 'fill', source, 'source-layer': sourceLayer, minzoom: 8.5, filter,
  paint: { 'fill-pattern': PATTERN(theme), 'fill-opacity': SHOWS },
} as LayerSpecification);
