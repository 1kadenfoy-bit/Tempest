// Avalanche danger on the slopes (Kaden, Dec 15 2026): from zoom 8, inside
// each forecast region, the ground below treeline, at treeline and in the
// alpine is painted in that band's issued colour, with a thin light line where
// two bands meet. The heights of the bands are approximate (core/avalanche/slopes.ts).
//
// Worked out on the phone from the terrain heights the hillshade uses, for the
// screen plus a margin, as one picture under the hillshade; again when the map
// comes to rest outside what it covers or the day changes, never while moving.
// Where the issuer publishes no band heights (Avalanche Canada), each pixel's
// heights come from where the trees stop, for the way it faces
// (core/avalanche/treeline.ts), once that file has loaded.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { onScreen } from '../map/on-screen';
import { elevationMosaic, type Mosaic } from '../map/elevation';
import { latOf, lonOf } from '../../core/geo/mercator';
import { DANGER_COLOURS, dayAt, type Band, type Bulletin, type ForecastRegion } from '../../core/avalanche/danger';
import { bandHeightsFor, hexRgb, rasterRegions, slopePicture, thin, treelineRows, type Polygons, type RegionPaint } from '../../core/avalanche/slopes';
import { treeline, type TreelineGrid } from '../../core/avalanche/treeline';

const SOURCE = 'avy-slopes';
export const SLOPES_LAYER = 'avy-slopes';
/** Below this zoom the regions are filled whole, as on Avalanche Canada's map. */
export const SLOPES_FROM_ZOOM = 8;
/** The picture's size: at most this many pixels across. */
const MAX_PIXELS = 900;
const OPACITY = 0.55;
const TRANSPARENT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

export interface SlopesInput {
  regions: readonly ForecastRegion[];
  bulletinOf(id: string): Bulletin | null | undefined;
  cursor: Date;
}

const polygons = (r: ForecastRegion): Polygons => (r.geometry.type === 'Polygon' ? [r.geometry.coordinates] : r.geometry.coordinates);

/** The bands' colours for a bulletin on the cursor's day, or null where it has none. */
function coloursFor(b: Bulletin | null | undefined, t: Date): Record<Band, [number, number, number]> | null {
  if (!b) return null;
  // The bulletins are the set for the cursor's day (an archived day's own, before the current ones).
  const d = dayAt(b, t);
  if (d.kind === 'none') return null;
  const of = (band: Band) => hexRgb(DANGER_COLOURS[d.kind === 'day' ? d.day.ratings[band].value : d.rating.value]);
  return { alp: of('alp'), tln: of('tln'), btl: of('btl') };
}

/** In from zoom 8; with terrain ratings on, faded from zoom 8.5 to 10, where the zones appear, so they read clearly. */
const opacity = (atesShown: boolean): unknown[] =>
  ['interpolate', ['linear'], ['zoom'], SLOPES_FROM_ZOOM - 0.5, 0, SLOPES_FROM_ZOOM + 0.5, OPACITY, 10, atesShown ? 0.12 : OPACITY];

/** Work on the page stops this often to let it draw (ms): the whole picture is a quarter of a second of it. */
const SLICE_MS = 6;
/** The last picture's treelines: another day has the same trees. */
let lastTrees: { key: string; picture: Float32Array } | null = null;
async function treesOver(key: string, grid: TreelineGrid, g: { data: Float32Array; width: number; height: number }, merc: [number, number, number, number]): Promise<Float32Array> {
  if (lastTrees?.key === key) return lastTrees.picture;
  const rows = treelineRows(grid, g.data, merc, g.width, g.height);
  for (let since = performance.now(); ;) {
    const r = rows.next();
    if (r.done) { lastTrees = { key, picture: r.value }; return r.value; }
    if (performance.now() - since > SLICE_MS) { await new Promise((next) => setTimeout(next)); since = performance.now(); }
  }
}

export function setupSlopes(map: MapLibreMap) {
  let shown = false;
  let input: SlopesInput | null = null;
  let done = '';
  let mosaic: Mosaic | null = null;
  let timer = 0;
  let busy = false;
  let again = false;

  function addLayer(before: string | undefined) {
    if (map.getSource(SOURCE)) return;
    map.addSource(SOURCE, { type: 'image', url: TRANSPARENT, coordinates: [[-180, 85], [180, 85], [180, -85], [-180, -85]] });
    map.addLayer({
      id: SLOPES_LAYER, type: 'raster', source: SOURCE, layout: { visibility: 'none' },
      paint: { 'raster-opacity': opacity(false) as never, 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
    }, before);
    map.on('moveend', () => schedule());
  }

  /** Show the slopes for these bulletins and this day, or hide them (null); faded under terrain ratings. */
  function set(next: SlopesInput | null, atesShown = false) {
    shown = !!next;
    if (map.getLayer(SLOPES_LAYER)) map.setPaintProperty(SLOPES_LAYER, 'raster-opacity', opacity(atesShown) as never);
    input = next;
    if (map.getLayer(SLOPES_LAYER)) map.setLayoutProperty(SLOPES_LAYER, 'visibility', shown ? 'visible' : 'none');
    if (shown) schedule();
  }

  function schedule() {
    if (!shown || map.getZoom() < SLOPES_FROM_ZOOM - 0.5) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void run(), 200);
  }

  /** The day's colours for every region, as one key: the picture is made again only when it changes. */
  const dayKey = (inp: SlopesInput) => (treeline()?.built ?? '') + inp.regions.map((r) => { const b = inp.bulletinOf(r.id); return JSON.stringify([coloursFor(b, inp.cursor), b?.bandHeights ?? null]); }).join('|');

  async function run() {
    const inp = input;
    if (!inp || !shown) return;
    if (busy) { again = true; return; }
    busy = true;
    try {
      const b = onScreen(map);
      const w = b.getEast() - b.getWest(), h = b.getNorth() - b.getSouth();
      const bbox: [number, number, number, number] = [b.getWest() - w * 0.15, b.getSouth() - h * 0.15, b.getEast() + w * 0.15, b.getNorth() + h * 0.15];
      const m = await elevationMosaic(bbox, map.getZoom(), mosaic);
      mosaic = m;
      const key = `${m.key}#${dayKey(inp)}`;
      if (key === done) return;
      const g = thin(m.data, m.width, m.height, MAX_PIXELS);
      const [x0, y0, x1, y1] = m.merc;
      // The thinned picture covers whole steps of the mosaic's pixels: its box ends where the last step does.
      const merc: [number, number, number, number] = [x0, y0, x0 + ((x1 - x0) * g.width * g.step) / m.width, y0 + ((y1 - y0) * g.height * g.step) / m.height];
      const near = inp.regions.filter((r) => r.bbox[0] <= bbox[2] && r.bbox[2] >= bbox[0] && r.bbox[1] <= bbox[3] && r.bbox[3] >= bbox[1]);
      const regionOf = rasterRegions(near.map(polygons), merc, g.width, g.height);
      const paint: RegionPaint[] = near.map((r) => {
        const b = inp.bulletinOf(r.id);
        return {
          // The issuer's own band heights where it publishes them (US centres), else where the trees stop (each pixel's own), else the typical treeline.
          heights: bandHeightsFor(b, (r.bbox[1] + r.bbox[3]) / 2, (r.bbox[0] + r.bbox[2]) / 2),
          colours: coloursFor(b, inp.cursor),
          fromTrees: !b?.bandHeights,
        };
      });
      const grid = treeline();
      const trees = grid && paint.some((p) => p.fromTrees && p.colours) ? await treesOver(`${m.key}#${grid.built}`, grid, g, merc) : undefined;
      if (!shown) return;
      const rgba = slopePicture(g.data, regionOf, g.width, g.height, paint, trees);
      const src = map.getSource(SOURCE) as { updateImage?: (o: { image: ImageData; coordinates: number[][] }) => void } | undefined;
      src?.updateImage?.({
        image: new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, g.width, g.height),
        coordinates: [[lonOf(merc[0]), latOf(merc[1])], [lonOf(merc[2]), latOf(merc[1])], [lonOf(merc[2]), latOf(merc[3])], [lonOf(merc[0]), latOf(merc[3])]],
      });
      done = key;
      document.body.dataset.avalancheSlopes = 'ready';
    } catch {
      // No terrain tiles here (no signal, nothing saved): the regions stay filled whole.
    } finally {
      busy = false;
      if (again) { again = false; schedule(); }
    }
  }

  return { addLayer, set };
}
