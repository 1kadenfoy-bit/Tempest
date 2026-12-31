// The rivers on the map: one line a piece of river, coloured on the phone from
// its five gauges' values, and the rapids on record as small waves once the
// map is close. Hidden while another layer is shown.
import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl';
import tokens from '../../design/tokens.json';
import { TILES } from '../../adapters/river-lines/lines';
import { changeStops, placeStops } from '../../core/rivers/colours';
import { colorToken, type Theme } from '../theme/tokens';
import { ensureRiversProtocol, GAUGES_A_REACH, RIVERS_PROTOCOL } from './river-tiles';

const SOURCE = 'rivers', LINE = 'rivers-line', EDGE = 'rivers-edge', RAPIDS = 'rivers-rapids', ICON = 'rapids-mark';
const RAPIDS_FROM = 10.2;
const look = tokens.data.rivers;
/** Stands for a gauge nothing is known of: below any place or change. */
const NOTHING = -999;

/** Wider for a river that drains more, and closer in; `add` is the edge's part. */
function width(add: number): ExpressionSpecification {
  const size = ['log10', ['max', 4, ['get', 'a']]], at = (k: number, from: number, extra: number) => ['+', extra, ['max', 0.7, ['*', k, ['-', size, from]]]];
  return ['interpolate', ['linear'], ['zoom'], 4, at(0.9, 2.8, add * 0.5), 6, at(1.3, 2.4, add * 0.6), 8, at(1.5, 0.9, add * 0.8), 11, at(2.3, 0.45, add), 14, at(3.4, 0.45, add * 1.2)] as unknown as ExpressionSpecification;
}

/** The colour of each piece from its gauges' values, by gauge number. */
export function lineColour(values: readonly number[], shown: 'level' | 'change'): ExpressionSpecification | string {
  if (!values.some(Number.isFinite)) return look.unknown;
  // A gauge nothing is known of has no say; a river with no other is drawn as unknown.
  // One more at the end stands for a gauge whose list has not come yet.
  const list = [...values.map((v) => (Number.isFinite(v) ? Number(v.toFixed(2)) : NOTHING)), NOTHING];
  const parts = Array.from({ length: GAUGES_A_REACH }, (_, k) => k), at = (k: number) => ['at', ['min', values.length, ['coalesce', ['get', `g${k}`], 0]], ['var', 'values']], share = (k: number) => ['coalesce', ['get', `w${k}`], 0];
  const known = (k: number, then: unknown) => ['case', ['==', at(k), NOTHING], 0, then];
  const sum = ['+', ...parts.map((k) => known(k, ['*', at(k), share(k)]))], shares = ['+', ...parts.map((k) => known(k, share(k)))];
  return ['let', 'values', ['literal', list], ['let', 'shares', shares, ['case', ['==', ['var', 'shares'], 0], look.unknown,
    ['interpolate', ['linear'], ['/', sum, ['var', 'shares']], ...(shown === 'change' ? changeStops() : placeStops()).flat()]]]] as unknown as ExpressionSpecification;
}

/** The waves' picture in the theme's colours, twice the size it is shown at. */
function mark(theme: Theme): ImageData {
  const c = document.createElement('canvas');
  c.width = 48; c.height = 44;
  const x = c.getContext('2d')!;
  x.fillStyle = colorToken('surface', theme);
  x.beginPath(); x.roundRect(1, 1, 46, 42, 15); x.fill();
  x.strokeStyle = colorToken('ink', theme); x.lineWidth = 4; x.lineCap = 'round'; x.lineJoin = 'round';
  for (const y of [18, 30]) { x.beginPath(); x.moveTo(11, y); x.lineTo(18, y - 6); x.lineTo(25, y); x.lineTo(32, y - 6); x.lineTo(38, y); x.stroke(); }
  return x.getImageData(0, 0, 48, 44);
}

/** New colours wait for the last ones to be on the map, but no longer than this (ms). */
const WAIT_MS = 500, LOOK_MS = 40;

export function setupLines(map: MapLibreMap) {
  let on = false, asked = '', since = 0, waiting = 0, latest: { values: readonly number[]; shown: 'level' | 'change' } | null = null;
  const layers = [EDGE, LINE, RAPIDS];
  /** Each new colouring goes through every river on screen again, so while time plays the ones that come too fast are passed over. */
  function paint(): void {
    waiting = 0;
    if (!latest || !map.getLayer(LINE)) return;
    if (!map.isSourceLoaded(SOURCE) && performance.now() - since < WAIT_MS) { waiting = window.setTimeout(paint, LOOK_MS); return; }
    const next = lineColour(latest.values, latest.shown), key = JSON.stringify(next);
    if (key === asked) return;
    asked = key; since = performance.now();
    map.setPaintProperty(LINE, 'line-color', next);
  }
  return {
    addLayers(before: string | undefined, theme: Theme): void {
      ensureRiversProtocol();
      map.addSource(SOURCE, { type: 'vector', tiles: [`${RIVERS_PROTOCOL}://{z}/{x}/{y}`], minzoom: TILES.minZoom, maxzoom: TILES.maxZoom });
      if (!map.hasImage(ICON)) map.addImage(ICON, mark(theme), { pixelRatio: 2 });
      const layout = { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' } as const;
      map.addLayer({ id: EDGE, type: 'line', source: SOURCE, 'source-layer': TILES.rivers, layout, paint: { 'line-color': look.edge, 'line-opacity': 0.55, 'line-width': width(2.2) } }, before);
      map.addLayer({ id: LINE, type: 'line', source: SOURCE, 'source-layer': TILES.rivers, layout: { ...layout, 'line-sort-key': ['get', 'a'] }, paint: { 'line-color': look.unknown, 'line-width': width(0) } }, before);
      map.addLayer({
        id: RAPIDS, type: 'symbol', source: SOURCE, 'source-layer': TILES.rapids, minzoom: RAPIDS_FROM,
        layout: { visibility: 'none', 'icon-image': ICON, 'icon-allow-overlap': false, 'icon-padding': 3, 'text-field': ['coalesce', ['get', 'name'], ''], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 1], 'text-optional': true, 'symbol-sort-key': ['case', ['has', 'name'], 0, 1] },
        paint: { 'text-color': colorToken('ink', theme), 'text-halo-color': colorToken('surface', theme), 'text-halo-width': 1.5 },
      });
    },
    show(next: boolean): void {
      if (on === next || !map.getLayer(LINE)) return;
      on = next;
      for (const id of layers) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    },
    colour(values: readonly number[], shown: 'level' | 'change'): void {
      latest = { values, shown };
      if (!waiting) paint();
    },
    recolour(theme: Theme): void {
      if (!map.getLayer(RAPIDS)) return;
      map.updateImage(ICON, mark(theme));
      map.setPaintProperty(RAPIDS, 'text-color', colorToken('ink', theme));
      map.setPaintProperty(RAPIDS, 'text-halo-color', colorToken('surface', theme));
    },
  };
}
