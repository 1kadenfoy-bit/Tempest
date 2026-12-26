// The shape of the water on screen, from the base map's own water, as a
// picture the tide's colours are cut to: the sea, the tidal part of the Fraser
// and the Pitt, and Pitt Lake. Other lakes and rivers have no tide and keep
// the map's blue. Drawn again once the map has settled and its pieces are in.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { BBox } from '../../core/geo/grid-request';
import { mercX, mercY } from '../../core/geo/mercator';
import { basinAt, onRiver } from '../../core/tide/places';
import type { ShapeField } from '../../render/grid-gl/typed-rate-layer';

/** The picture's longer side, px. */
const SIDE = 2048;
type Ring = [number, number][];

/** What the base map calls salt water. */
const SEA = new Set(['ocean', 'sea', 'bay', 'strait', 'fjord']);
/** Running water, by the base map's words. */
const RUNNING = new Set(['river', 'canal']);
/** The tidal part of the Fraser and the Pitt is west of here; further up, the river's own shape goes on without a tide. */
const RIVERS: BBox = [-123.3, 49.05, -122.2, 49.36];
/** The share of a river piece's corners that lie on the tidal river's line for it to count: a piece often holds a bend or a slough besides. */
const ON_RIVER = 0.15;

type Tidal = 'sea' | 'river' | null;
/** Whether a piece of water has a tide the layer knows, by its kind and its outline. */
export function tidal(kind: string, detail: string, outline: readonly (readonly number[])[]): Tidal {
  if (SEA.has(kind) || SEA.has(detail)) return 'sea';
  let lon = 0, lat = 0;
  for (const p of outline) { lon += p[0]! / outline.length; lat += p[1]! / outline.length; }
  const basin = basinAt(lon, lat);
  if (basin) return basin !== 'Harrison Lake' ? 'sea' : null;
  if (!RUNNING.has(kind) && !RUNNING.has(detail)) return null;
  // Up from New Westminster by the river's line; below it, all the arms.
  const on = outline.filter(([x = 0, y = 0]) => onRiver(x, y) || (y > 49.05 && y < 49.26 && x > -123.3 && x < -122.9)).length;
  return on >= ON_RIVER * outline.length ? 'river' : null;
}

let canvas: HTMLCanvasElement | null = null;

/** The water over a box (degrees): empty where the map shows none, so that land is never coloured; null before there is a map. */
export function waterShape(map: MapLibreMap, [w, s, e, n]: BBox): ShapeField | null {
  const merc: [number, number, number, number] = [mercX(w), mercY(n), mercX(e), mercY(s)], wide = merc[2] - merc[0], tall = merc[3] - merc[1];
  if (!(wide > 0) || !(tall > 0) || !map.getSource('protomaps')) return null;
  const k = SIDE / Math.max(wide, tall), width = Math.max(2, Math.round(wide * k)), height = Math.max(2, Math.round(tall * k));
  canvas ??= document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const features = map.querySourceFeatures('protomaps', { sourceLayer: 'water' });
  const middle = (w + e) / 2;
  const paths = { sea: new Path2D(), river: new Path2D() }, x = (lon: number) => (mercX(lon) - merc[0]) * k, y = (lat: number) => (mercY(lat) - merc[1]) * k;
  for (const f of features) {
    const g = f.geometry, polygons = g.type === 'Polygon' ? [g.coordinates as Ring[]] : g.type === 'MultiPolygon' ? (g.coordinates as Ring[][]) : [];
    const kind = String(f.properties.kind ?? ''), detail = String(f.properties.kind_detail ?? '');
    for (const rings of polygons) {
      const outer = rings[0];
      if (!outer?.length) continue;
      const has = tidal(kind, detail, outer);
      if (!has) continue;
      const path = paths[has];
      // Where the screen shows it: a view past the 180° line, or all the way round, has it a turn further on.
      const turn = 360 * Math.round((middle - outer[0]![0]) / 360);
      for (const by of wide > 0.6 ? [turn - 360, turn, turn + 360] : [turn]) for (const ring of rings) {
        ring.forEach((p, i) => { if (i) path.lineTo(x(p[0] + by), y(p[1])); else path.moveTo(x(p[0] + by), y(p[1])); });
        path.closePath();
      }
    }
  }
  ctx.fillStyle = 'white';
  // Pieces of the map overlap a little at their edges: holes stay holes, overlaps stay water.
  ctx.fill(paths.sea, 'nonzero');
  ctx.save();
  ctx.beginPath();
  ctx.rect(x(RIVERS[0]), y(RIVERS[3]), x(RIVERS[2]) - x(RIVERS[0]), y(RIVERS[1]) - y(RIVERS[3]));
  ctx.clip();
  ctx.fill(paths.river, 'nonzero');
  ctx.restore();
  const px = ctx.getImageData(0, 0, width, height).data, data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4 + 3]!;
  return { merc, width, height, data };
}
