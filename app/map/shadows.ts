// Mountain shadows on the map (Maps section): with the sun switch on and the sun up, the
// ground that the mountains hide from the sun is darkened, in the direction the sun is.
//
// The shadows are worked out from the same terrain heights the hillshade uses
// (app/map/elevation.ts, app/map/shadow-mask.ts), for the area on screen plus a margin,
// and drawn as one picture under the weather fills, so weather colours are never darkened.
// They are worked out again when the sun moves a little or the map moves out of the area
// they cover, never while the map is at rest.
//
// Off the main thread since Dec 11 (Performance task 3): the shadows are worked out in a
// worker (app/map/shadow-worker.ts), which keeps the grid, so a moving sun sends only the
// sun; the picture comes back as pixels and goes to the map as they are, with no PNG file
// made and read back. With no worker (it could not start), they are worked out here.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { elevationMosaic, type Mosaic } from './elevation';
import { answerShadowAsk, shrinkMax, type ShadowAnswer, type ShadowAsk, type ShadowOptions } from './shadow-mask';
import { tuning } from './tuning';
import { stopwatch } from '../../core/perf/stopwatch';

const SOURCE = 'sun-cast';
const LAYER = 'sun-cast';
/** Below this map zoom the shadows are too small to see (and the area too big to work out). */
const MIN_ZOOM = 9;
/** The grid the shadows are worked out on: at most this many cells across. */
const MAX_CELLS = 560;
/** How dark the darkest shadow is before the tuning slider. */
const BASE_OPACITY = 0.55;

const lngOf = (x: number) => x * 360 - 180;
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
const TRANSPARENT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

interface Sun { azimuth: number; altitude: number }

class CastShadows {
  private map: MapLibreMap | null = null;
  private sun: Sun | null = null;
  private done: { key: string; sun: Sun } | null = null;
  private mosaic: Mosaic | null = null;
  private timer = 0;
  private busy = false;
  private again = false;

  attach(map: MapLibreMap, before: string | undefined): void {
    this.map = map;
    if (!map.getSource(SOURCE)) {
      map.addSource(SOURCE, { type: 'image', url: TRANSPARENT, coordinates: [[-180, 85], [180, 85], [180, -85], [-180, -85]] });
      map.addLayer({ id: LAYER, type: 'raster', source: SOURCE, layout: { visibility: 'none' }, paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, before);
    }
    map.on('moveend', () => this.schedule());
    tuning.onChange(() => this.opacity());
  }

  /** The sun to cast shadows for, or null for none (sun switch off, or the sun is down). Cheap to call again. */
  set(sun: Sun | null): void {
    this.sun = sun;
    this.opacity();
    if (!sun) return;
    const d = this.done;
    // Work again only if the sun moved by about half a degree, or this is the first time.
    if (!d || Math.abs(d.sun.azimuth - sun.azimuth) > 0.5 || Math.abs(d.sun.altitude - sun.altitude) > 0.3) this.schedule();
  }

  /** The layer's strength: the sun's height (shadows blend into the dusk below 8 degrees), the zoom, and the tuning slider. */
  private opacity(): void {
    const map = this.map;
    if (!map || !map.getLayer(LAYER)) return;
    const on = this.sun !== null;
    map.setLayoutProperty(LAYER, 'visibility', on ? 'visible' : 'none');
    const h = this.sun ? Math.min(1, Math.max(0, this.sun.altitude / 8)) : 0;
    map.setPaintProperty(LAYER, 'raster-opacity', ['interpolate', ['linear'], ['zoom'], MIN_ZOOM - 1, 0, MIN_ZOOM, BASE_OPACITY * h * tuning.get().cast] as never);
  }

  private schedule(): void {
    if (!this.sun || !this.map || this.map.getZoom() < MIN_ZOOM - 0.5) return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.run(), 250);
  }

  private async run(): Promise<void> {
    const map = this.map, sun = this.sun;
    if (!map || !sun) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      const b = map.getBounds();
      const w = b.getEast() - b.getWest(), h = b.getNorth() - b.getSouth();
      const bbox: [number, number, number, number] = [b.getWest() - w * 0.25, b.getSouth() - h * 0.25, b.getEast() + w * 0.25, b.getNorth() + h * 0.25];
      const m = await elevationMosaic(bbox, map.getZoom(), this.mosaic);
      this.mosaic = m;
      const k = Math.max(1, Math.ceil(Math.max(m.width, m.height) / MAX_CELLS));
      // Metres per cell: the Web Mercator tile's ground size at the area's latitude, times the shrink.
      const [x0, y0, x1, y1] = m.merc;
      const latMid = latOf((y0 + y1) / 2);
      // The mosaic spans (x1 - x0) of the world across m.width pixels.
      const metresPerPixel = (40_075_016.686 * Math.cos((latMid * Math.PI) / 180) * (x1 - x0)) / m.width;
      const opts: ShadowOptions = { cellM: metresPerPixel * k, azimuth: sun.azimuth, altitude: sun.altitude };
      const pic = await this.picture(m, k, opts);
      const t0 = stopwatch.start();
      const src = map.getSource(SOURCE) as { updateImage?: (o: { image: ImageData; coordinates: number[][] }) => void } | undefined;
      src?.updateImage?.({ image: new ImageData(pic.rgba as Uint8ClampedArray<ArrayBuffer>, pic.width, pic.height), coordinates: [[lngOf(x0), latOf(y0)], [lngOf(x1), latOf(y0)], [lngOf(x1), latOf(y1)], [lngOf(x0), latOf(y1)]] });
      stopwatch.stop('Mountain shadows: show the picture', t0);
      this.done = { key: m.key, sun };
    } catch {
      // No terrain tiles (offline, not saved): no shadows here.
    } finally {
      this.busy = false;
      if (this.again) { this.again = false; this.schedule(); }
    }
  }

  /** The grid the worker holds (by mosaic), so the sun moving sends only the sun. */
  private sent: { key: string; id: number } | null = null;
  private gridIds = 0;
  private worker: Worker | null | undefined;
  private seq = 0;
  private waiting: { seq: number; resolve: (a: ShadowAnswer) => void } | null = null;

  /** The shrunk heights for the shadows (each block's highest cell; a copy when nothing is shrunk, so the mosaic stays the page's). */
  private grid(m: Mosaic, k: number): { data: Float32Array; width: number; height: number } {
    const g = shrinkMax(m.data, m.width, m.height, k);
    return g.data === m.data ? { ...g, data: m.data.slice() } : g;
  }

  /** The shadows' picture for this mosaic and sun: in the worker, or here when there is none. */
  private async picture(m: Mosaic, k: number, opts: ShadowOptions): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
    const worker = this.startWorker();
    if (worker) {
      for (let tries = 0; tries < 2; tries++) {
        const ask: ShadowAsk = { seq: ++this.seq, gridId: 0, opts };
        const t0 = stopwatch.start();
        if (this.sent?.key !== m.key) {
          const g = this.grid(m, k);
          this.sent = { key: m.key, id: ++this.gridIds };
          ask.grid = g;
        }
        ask.gridId = this.sent!.id;
        const answer = new Promise<ShadowAnswer>((resolve) => { this.waiting = { seq: ask.seq, resolve }; });
        worker.postMessage(ask, ask.grid ? [ask.grid.data.buffer] : []);
        stopwatch.stop('Mountain shadows: hand over', t0);
        const a = await stopwatch.wait('Mountain shadows: in a worker', answer);
        if (a.rgba) return { rgba: a.rgba, width: a.width!, height: a.height! };
        // The worker no longer held the grid (it restarted): send it again.
        this.sent = null;
        if (this.worker === null) break;
      }
    }
    return this.here(m, k, opts);
  }

  private here(m: Mosaic, k: number, opts: ShadowOptions): { rgba: Uint8ClampedArray; width: number; height: number } {
    const g = shrinkMax(m.data, m.width, m.height, k);
    const a = answerShadowAsk({ seq: 0, gridId: 1, grid: g, opts }, { current: null });
    return { rgba: a.rgba!, width: a.width!, height: a.height! };
  }

  private startWorker(): Worker | null {
    if (this.worker !== undefined) return this.worker;
    if (typeof Worker === 'undefined') return (this.worker = null);
    try {
      this.worker = new Worker(new URL('./shadow-worker.ts', import.meta.url), { type: 'module', name: 'mountain-shadows' });
    } catch {
      return (this.worker = null);
    }
    this.worker.onmessage = (e: MessageEvent<ShadowAnswer>) => {
      const w = this.waiting;
      if (!w || w.seq !== e.data.seq) return;
      this.waiting = null;
      w.resolve(e.data);
    };
    // The worker's file did not load (offline before it was ever kept) or it failed: from now on, worked out here.
    this.worker.onerror = (e) => {
      e.preventDefault?.();
      this.worker?.terminate();
      this.worker = null;
      this.sent = null;
      const w = this.waiting;
      this.waiting = null;
      w?.resolve({ seq: w.seq, missing: true });
    };
    return this.worker;
  }
}

export const castShadows = new CastShadows();
