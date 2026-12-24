// The night side of the globe (Maps section, rule 27; globe task 7, Dec 4): zoomed
// out, the night darkens each place by its own sun, so the Earth shows its real
// line between day and night, with the dusk band along it.
//
// Close in (from zoom 8) the night is as before: one even wash for the screen, from
// the sun at its middle (app/map/sun.ts). A screen at zoom 8 spans about 150 km,
// where the sun's height changes too little to see, so the hand-over does not show.
//
// The night is one small picture of the whole flat world (app/map/solar.ts,
// `nightGrid`), drawn by MapLibre, which bends it around the globe. It has the
// night wash's colour and strength, and sits where the wash sits: under the
// weather fills, so data colours are never darkened, and over the plain map
// (rule 26). It is worked out again only when the time moves by a minute or the
// theme changes, never while the map is at rest.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { MERCATOR_LAT, nightGrid } from './solar';
import { stopwatch } from '../../core/perf/stopwatch';

const SOURCE = 'sun-night-globe';
export const NIGHT_GLOBE_LAYER = 'sun-night-globe';
/** The zoom from which the screen-wide wash takes over from the picture. */
export const NIGHT_PICTURE_UNTIL = 8;
/** The picture's cells: 256 across the world is about 150 km a cell, much finer than the dusk band (about 2000 km). */
const SIZE = 256;
/** The time steps it follows: the line between day and night moves a quarter of a degree a minute. */
const STEP_MS = 60_000;
const WORLD: [[number, number], [number, number], [number, number], [number, number]] = [[-180, MERCATOR_LAT], [180, MERCATOR_LAT], [180, -MERCATOR_LAT], [-180, -MERCATOR_LAT]];

const rgbOf = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

class NightGlobe {
  private map: MapLibreMap | null = null;
  private drawn = '';
  private want: { time: Date; colour: string } | null = null;
  private frame = 0;
  private canvas: HTMLCanvasElement | null = null;

  /** Adds the picture's layer just under `before` (with the night wash, under the weather fills). Hidden until `set`. */
  attach(map: MapLibreMap, before: string | undefined): void {
    this.map = map;
    if (!map.getSource(SOURCE)) {
      // No picture until the first is worked out: MapLibre draws nothing for an image source without one.
      map.addSource(SOURCE, { type: 'image', coordinates: WORLD });
      map.addLayer({ id: NIGHT_GLOBE_LAYER, type: 'raster', source: SOURCE, maxzoom: NIGHT_PICTURE_UNTIL, layout: { visibility: 'none' }, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, before);
    }
    // Zooming out past zoom 8 shows the picture: work it out then if the time moved while it was hidden.
    map.on('zoomend', () => this.schedule());
  }

  /** The night to show (its time, colour as #rrggbb and strongest opacity), or null for none (sun switch off). Cheap to call again. */
  set(night: { time: Date; colour: string; opacity: number } | null): void {
    const map = this.map;
    if (!map || !map.getLayer(NIGHT_GLOBE_LAYER)) return;
    map.setLayoutProperty(NIGHT_GLOBE_LAYER, 'visibility', night ? 'visible' : 'none');
    if (!night) { this.want = null; return; }
    map.setPaintProperty(NIGHT_GLOBE_LAYER, 'raster-opacity', night.opacity);
    this.want = { time: night.time, colour: night.colour };
    this.schedule();
  }

  /** Works the picture out at the next frame, once however often the time moves before it (dragging the scrubber). */
  private schedule(): void {
    if (this.frame || !this.want || !this.map || this.map.getZoom() >= NIGHT_PICTURE_UNTIL) return;
    const key = `${Math.round(this.want.time.getTime() / STEP_MS)}|${this.want.colour}`;
    if (key === this.drawn) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
  }

  private draw(): void {
    const map = this.map, want = this.want;
    if (!map || !want) return;
    const key = `${Math.round(want.time.getTime() / STEP_MS)}|${want.colour}`;
    if (key === this.drawn) return;
    const grid = nightGrid(new Date(Math.round(want.time.getTime() / STEP_MS) * STEP_MS), SIZE, SIZE);
    const t0 = stopwatch.start();
    const [r, g, b] = rgbOf(want.colour);
    const canvas = this.canvas ??= Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(SIZE, SIZE);
    for (let i = 0; i < grid.length; i++) {
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = grid[i]!;
    }
    ctx.putImageData(img, 0, 0);
    // Handed over as it is: MapLibre copies the canvas into its texture, with no picture file encoded and read back.
    const src = map.getSource(SOURCE) as { updateImage?: (o: { image: HTMLCanvasElement }) => void } | undefined;
    src?.updateImage?.({ image: canvas });
    stopwatch.stop('Night side: make the picture', t0);
    this.drawn = key;
  }
}

/** The one night picture for the globe; app/map/sun.ts drives it. */
export const nightGlobe = new NightGlobe();
