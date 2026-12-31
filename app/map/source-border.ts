// The labelled border where a layer's source changes on screen (Kaden, Dec 5:
// "model borders"). A neutral dashed line (colour is for data, so the ink
// tokens, as the freezing line), with a label on each side naming that side's
// source ("HRDPS 2.5 km" | "GDPS 15 km"), repeated along long lines like the
// freezing line's labels. No v8 design: the plainest version from the
// freezing line's parts.
//
// Every layer hands its border here: the weather models (app/weather/fills.ts),
// air quality (app/air/air.ts), radar's coverage and the avalanche forecast
// regions. It only draws over the map: safety
// data underneath is never recoloured or changed.
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { onScreen } from './on-screen';
import { borderLines, holds, type BorderPiece } from '../../core/sources/plan';
import type { Area, Box } from '../../core/sources/area';
import { colorToken, type Theme } from '../theme/tokens';

const ID = 'source-border';

type LineFeature = { type: 'Feature'; properties: Record<string, never>; geometry: { type: 'LineString'; coordinates: [number, number][] } };
type LabelFeature = { type: 'Feature'; properties: { label: string; anchor: string; offset: [number, number] }; geometry: { type: 'Point'; coordinates: [number, number] } };

/** What the border shows now, for tests (`data-border` on the body): each side's labels, sorted. */
let shownLabels: string[] = [];
/** The sources on either side of a stretch of the line labelled on screen (the top bar names only these). */
let sidesShown = new Set<string>();
export const sidesOnScreen = (): ReadonlySet<string> => sidesShown;

/**
 * The pieces the map holds now. The line lies on the ground, so handing it over again makes
 * the map paint the 3D ground under it again: only a line that changed is handed over.
 */
let drawn: readonly BorderPiece[] = [];

const paint = (t: Theme) => ({ line: colorToken('ink-2', t), text: colorToken('ink', t), halo: colorToken('surface', t) });

/** The border's line and label layers, added once over the weather and under the map's labels. */
export function addBorderLayers(map: MapLibreMap, theme: Theme, beforeId?: string): void {
  const c = paint(theme);
  drawn = [];
  kept = null;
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
/** The same label no closer than this to itself, in pixels. */
const NEAR = 180;

/**
 * Show these border pieces, each side labelled by `labelOf` (null: that side
 * gets no label; a source picked by hand labels only its own side and the
 * side where it ends). Labels sit just off the line on their own side, placed
 * along the line on screen every SPACING pixels.
 */
export function setBorder(map: MapLibreMap, pieces: readonly BorderPiece[], labelOf: (id: string | null, other: string | null) => string | null): void {
  coverageKey = '';
  const labels: LabelFeature[] = [];
  const seen = new Set<string>();
  const sides = new Set<string>();
  const canvas = map.getCanvas();
  const w = canvas.clientWidth;
  // Labels only where the map shows: below the top bar, above the bottom sheet (the map's padding)
  const top = Math.max(8, (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0) - canvas.getBoundingClientRect().top + 8);
  // The map's credits, folded to their button at the left edge, take no room; open, they lie over the map for a moment.
  const h = canvas.clientHeight - (map.getPadding().bottom ?? 0);
  // Where each label already sits on screen: the same words are not repeated closer than NEAR pixels (many short pieces, e.g. the avalanche regions' edge).
  const placed = new Map<string, { x: number; y: number }[]>();
  const room = (text: string, x: number, y: number) => !(placed.get(text) ?? []).some((q) => Math.hypot(q.x - x, q.y - y) < NEAR);
  for (const p of pieces) {
    const left = labelOf(p.left, p.right), right = labelOf(p.right, p.left);
    if (left) seen.add(left);
    if (right) seen.add(right);
    const pts = p.coords.map(([lon, lat]) => map.project([lon, lat]));
    const shown = (q: { x: number; y: number }) => q.x > 48 && q.y > top && q.x < w - 48 && q.y < h - 8;
    // The stretches of the line where the map shows, each labelled: a short one once in its middle, a long one every SPACING pixels.
    const runs: { x: number; y: number }[][] = [];
    let run: { x: number; y: number }[] = [];
    for (const q of pts) {
      if (Number.isFinite(q.x) && Number.isFinite(q.y) && shown(q)) run.push(q);
      else { if (run.length > 1) runs.push(run); run = []; }
    }
    if (run.length > 1) runs.push(run);
    for (const r of runs) {
      let total = 0;
      for (let k = 1; k < r.length; k++) total += Math.hypot(r[k]!.x - r[k - 1]!.x, r[k]!.y - r[k - 1]!.y);
      if (total < 24) continue;
      // Distance walked along the stretch, and where the next pair of labels goes.
      let walked = 0, next = Math.min(SPACING / 3, total / 2);
      for (let k = 1; k < r.length; k++) {
        const a = r[k - 1]!, b = r[k]!;
        const dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (!len) continue;
        while (next <= walked + len) {
          const at = next - walked;
          const sx = a.x + (dx * at) / len, sy = a.y + (dy * at) / len;
          const ll = map.unproject([sx, sy]);
          // The left side on screen (y grows downwards): the walking direction turned a quarter left.
          const nx = dy / len, ny = -dx / len;
          for (const [text, sign] of [[left, 1], [right, -1]] as const) {
            if (!text || !room(text, sx, sy)) continue;
            placed.set(text, [...(placed.get(text) ?? []), { x: sx, y: sy }]);
            for (const id of [p.left, p.right]) if (id) sides.add(id);
            const ox = nx * sign, oy = ny * sign;
            const anchor = Math.abs(ox) > Math.abs(oy) ? (ox > 0 ? 'left' : 'right') : oy > 0 ? 'top' : 'bottom';
            labels.push({ type: 'Feature', properties: { label: text, anchor, offset: [ox * 0.6, oy * 0.6] }, geometry: { type: 'Point', coordinates: [ll.lng, ll.lat] } });
          }
          next += SPACING;
        }
        walked += len;
      }
    }
  }
  const line = map.getSource(ID) as GeoJSONSource | undefined;
  if (line && pieces !== drawn && (pieces.length || drawn.length)) {
    const lines: LineFeature[] = pieces.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: p.coords } }));
    line.setData({ type: 'FeatureCollection', features: lines });
    drawn = pieces;
  }
  (map.getSource(`${ID}-labels`) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: labels });
  shownLabels = [...seen].sort();
  sidesShown = sides;
  // For tests: the labels of the border in and around the view, and those placed on screen.
  document.body.dataset.border = shownLabels.join('|');
  document.body.dataset.borderOnScreen = [...new Set(labels.map((l) => l.properties.label))].sort().join('|');
}

/** No border (one source fills the screen, or the layer has none). */
export function clearBorder(map: MapLibreMap): void {
  setBorder(map, [], () => null);
}

/**
 * The edge of one source's area on screen, for a layer with a single source
 * (radar's network, the avalanche forecast regions):
 * the inside labelled with the source, the outside with where it ends. No
 * line when the area holds the whole view or does not reach it.
 */
let coverageKey = '';
/**
 * The line as last worked out, with the box round the view it reaches. It serves while the
 * view stays inside that box: the line is the same line, cut off further out than anyone sees.
 */
let kept: { area: string; box: Box; pieces: BorderPiece[] } | null = null;
/** Zoomed in until the view is less than this much of the box, the line is worked out more finely. */
const KEPT_SHARE = 0.5;
export function setCoverageBorder(map: MapLibreMap, area: Area, inside: string, outside: string): void {
  const b = onScreen(map);
  const w = b.getWest(), s = b.getSouth(), e = b.getEast(), n = b.getNorth();
  // Asked at every frame and cursor step: worked out again only when the view or the area changes.
  const key = `${area.name}|${area.rings.length}|${[w, s, e, n].map((x) => x.toFixed(4)).join()}|${inside}|${outside}`;
  if (key === coverageKey) return;
  const name = `${area.name}|${area.rings.length}`;
  const k = kept;
  const fits = !!k && k.area === name && w >= k.box[0] && s >= k.box[1] && e <= k.box[2] && n <= k.box[3] && e - w >= (k.box[2] - k.box[0]) * KEPT_SHARE;
  let pieces: BorderPiece[];
  if (fits) pieces = k.pieces;
  else {
    const dx = (e - w) * 0.25, dy = (n - s) * 0.25;
    const box: Box = [w - dx, Math.max(-85, s - dy), e + dx, Math.min(85, n + dy)];
    const choose = (lon: number, lat: number) => (holds(area, lon, lat) ? 'in' : null);
    pieces = borderLines(area.rings, choose, box, Math.max(1e-3, (box[2] - box[0]) / 240));
    kept = { area: name, box, pieces };
  }
  if (!pieces.length) clearBorder(map);
  else setBorder(map, pieces, (id, other) => (id === 'in' ? inside : other === 'in' ? outside : null));
  coverageKey = key;
}
