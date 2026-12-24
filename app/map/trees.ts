// The forest's grain (Maps section): small dark crowns scattered over the woods,
// so forest reads as forest under a weather colour, and as trees standing in the
// snow in winter. A still pattern laid over the forest shapes (the BC zones, and
// OpenStreetMap's woods elsewhere), the same picture at the same places for both,
// so nothing doubles where they meet.
import type { LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import type { Theme } from '../theme/tokens';
import { L } from './layer-ids';

/** The pattern's side in pixels, drawn for a phone's double sharpness. It repeats without a seam. */
const SIZE = 256;
/** The crowns: the forest's own green, darker. */
const CROWN: Record<Theme, readonly [number, number, number]> = { dark: [24, 46, 36], light: [74, 116, 82] };
const PATTERN = (theme: Theme) => `trees-${theme}`;
/** Crowns to a pattern, and their radius in its pixels, the smallest and the largest. */
const CROWNS = 1800;
const RADIUS = [2.2, 5.2] as const;
/** The pixels over which a crown's edge fades. */
const EDGE = 1.6;
/** Thicker stands to a pattern, and how far each reaches in pixels. */
const STANDS = 9;
const STAND_REACH = 46;

/** A small seeded random generator, so the pattern is the same on every device. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** The shorter way between two places on an axis that joins up with itself. */
const apart = (a: number, b: number) => { const d = Math.abs(a - b) % SIZE; return Math.min(d, SIZE - d); };

/** How much of each pixel a crown covers, 0 to 1: round crowns of several sizes, close together in the stands and loose between them. */
export function crownCover(): Float32Array {
  const r = rng(11);
  const stands = Array.from({ length: STANDS }, () => [r() * SIZE, r() * SIZE] as const);
  const cover = new Float32Array(SIZE * SIZE);
  for (let k = 0; k < CROWNS; k++) {
    const x = r() * SIZE, y = r() * SIZE, size = r(), keep = r();
    const thick = Math.max(...stands.map(([sx, sy]) => Math.exp(-((apart(x, sx) ** 2 + apart(y, sy) ** 2) / STAND_REACH ** 2))));
    if (keep > 0.3 + 0.7 * thick) continue;
    const radius = RADIUS[0] + (RADIUS[1] - RADIUS[0]) * size * size;
    const reach = Math.ceil(radius + EDGE);
    for (let j = Math.floor(y) - reach; j <= y + reach; j++) for (let i = Math.floor(x) - reach; i <= x + reach; i++) {
      const at = ((j + SIZE) % SIZE) * SIZE + ((i + SIZE) % SIZE);
      cover[at] = Math.max(cover[at]!, Math.min(1, Math.max(0, (radius + EDGE / 2 - Math.hypot(i - x, j - y)) / EDGE)));
    }
  }
  return cover;
}

function treeImage(theme: Theme): ImageData {
  const [r, g, b] = CROWN[theme];
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  crownCover().forEach((a, k) => data.set([r, g, b, 255 * a], k * 4));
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
/** And where 3D trees stand on it (app/map/trees-3d.ts): fading as they rise, or each tree would have a flat double. */
const SHOWS_UNDER_TREES = ['interpolate', ['linear'], ['zoom'], 8.5, 0, 10.5, 0.8, 12.5, 0.7, 14, 0.25, 15, 0];

/** The pattern steps back for the 3D trees in view, or comes back without them. */
export function crownsUnderTrees(map: MapLibreMap, standing: boolean): void {
  for (const id of L.trees) if (map.getLayer(id)) map.setPaintProperty(id, 'fill-opacity', (standing ? SHOWS_UNDER_TREES : SHOWS) as never);
}

/** The grain over a forest shape. */
export const treeLayer = (id: string, source: string, sourceLayer: string, filter: unknown, theme: Theme): LayerSpecification => ({
  id, type: 'fill', source, 'source-layer': sourceLayer, minzoom: 8.5, filter,
  paint: { 'fill-pattern': PATTERN(theme), 'fill-opacity': SHOWS },
} as LayerSpecification);
