// The labelled border where a layer's source changes on screen (Kaden, Dec 5:
// "model borders"). A neutral dashed line (colour is for data, so the ink
// tokens, as the freezing line), with a label on each side naming that side's
// source ("HRDPS 2.5 km" | "GDPS 15 km"), repeated along long lines like the
// freezing line's labels. No v8 design: the plainest version from the
// freezing line's parts.
//
// Every layer hands its border here: the weather models (app/weather/fills.ts),
// air quality (app/air/air.ts), radar's coverage, the avalanche forecast
// regions and the satellite picture's edge. It only draws over the map: safety
// data underneath is never recoloured or changed.
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { BorderPiece } from '../../core/sources/plan';
import { colorToken, type Theme } from '../theme/tokens';

const ID = 'source-border';

type LineFeature = { type: 'Feature'; properties: Record<string, never>; geometry: { type: 'LineString'; coordinates: [number, number][] } };
type LabelFeature = { type: 'Feature'; properties: { label: string; anchor: string; offset: [number, number] }; geometry: { type: 'Point'; coordinates: [number, number] } };

/** What the border shows now, for tests (`data-border` on the body): each side's labels, sorted. */
let shownLabels: string[] = [];
export const borderLabels = (): string[] => shownLabels;

const paint = (t: Theme) => ({ line: colorToken('ink-2', t), text: colorToken('ink', t), halo: colorToken('surface', t) });

/** The border's line and label layers, added once over the weather and under the map's labels. */
export function addBorderLayers(map: MapLibreMap, theme: Theme, beforeId?: string): void {
  const c = paint(theme);
  map.addSource(ID, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addSource(`${ID}-labels`, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({ id: ID, type: 'line', source: ID, paint: { 'line-color': c.line, 'line-width': 1.5, 'line-opacity': 0.9, 'line-dasharray': [5, 3] } }, beforeId);
  map.addLayer({
    id: `${ID}-label`, type: 'symbol', source: `${ID}-labels`,
    layout: {
      'text-field': ['get', 'label'], 'text-size': 12, 'text-font': ['Noto Sans Regular'],
      'text-anchor': ['get', 'anchor'] as never, 'text-offset': ['get', 'offset'] as never,
      'text-allow-overlap': false, 'text-padding': 4,
    },
    paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 },
  });
}

export function recolourBorder(map: MapLibreMap, t: Theme): void {
  const c = paint(t);
  if (map.getLayer(ID)) map.setPaintProperty(ID, 'line-color', c.line);
  if (map.getLayer(`${ID}-label`)) { map.setPaintProperty(`${ID}-label`, 'text-color', c.text); map.setPaintProperty(`${ID}-label`, 'text-halo-color', c.halo); }
}

/** Pixels between one pair of labels and the next along a line (the freezing line's spacing). */
const SPACING = 260;

/**
 * Show these border pieces, each side labelled by `labelOf` (null: that side
 * gets no label; a source picked by hand labels only its own side and the
 * side where it ends). Labels sit just off the line on their own side, placed
 * along the line on screen every SPACING pixels.
 */
export function setBorder(map: MapLibreMap, pieces: readonly BorderPiece[], labelOf: (id: string | null, other: string | null) => string | null): void {
  const lines: LineFeature[] = pieces.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: p.coords } }));
  const labels: LabelFeature[] = [];
  const seen = new Set<string>();
  const canvas = map.getCanvas();
  const w = canvas.clientWidth, h = canvas.clientHeight;
  for (const p of pieces) {
    const left = labelOf(p.left, p.right), right = labelOf(p.right, p.left);
    if (left) seen.add(left);
    if (right) seen.add(right);
    const pts = p.coords.map(([lon, lat]) => map.project([lon, lat]));
    // Distance walked along the line on screen, and where the next pair of labels goes.
    let walked = 0, next = SPACING / 3;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1]!, b = pts[k]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (!len || !Number.isFinite(len)) continue;
      while (next <= walked + len) {
        const at = next - walked;
        const x = a.x + (dx * at) / len, y = a.y + (dy * at) / len;
        if (x > 8 && y > 8 && x < w - 8 && y < h - 8) {
          const ll = map.unproject([x, y]);
          // The left side on screen (y grows downwards): the walking direction turned a quarter left.
          const nx = dy / len, ny = -dx / len;
          for (const [text, sign] of [[left, 1], [right, -1]] as const) {
            if (!text) continue;
            const ox = nx * sign, oy = ny * sign;
            const anchor = Math.abs(ox) > Math.abs(oy) ? (ox > 0 ? 'left' : 'right') : oy > 0 ? 'top' : 'bottom';
            labels.push({ type: 'Feature', properties: { label: text, anchor, offset: [ox * 0.6, oy * 0.6] }, geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] } });
          }
        }
        next += SPACING;
      }
      walked += len;
    }
  }
  (map.getSource(ID) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: lines });
  (map.getSource(`${ID}-labels`) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: labels });
  shownLabels = [...seen].sort();
  // For tests: the labels of the border in and around the view, and those placed on screen.
  document.body.dataset.border = shownLabels.join('|');
  document.body.dataset.borderOnScreen = [...new Set(labels.map((l) => l.properties.label))].sort().join('|');
}

/** No border (one source fills the screen, or the layer has none). */
export function clearBorder(map: MapLibreMap): void {
  setBorder(map, [], () => null);
}
