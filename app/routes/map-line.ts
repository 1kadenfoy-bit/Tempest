// The open trip on the map: an orange line with a white edge so it stands out
// from the other trails, its stops as small white dots with their names, and a
// dot where the walker is. While a route is drawn or edited its points are
// bigger and numbered, to take hold of.
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { colorToken, type Theme } from '../theme/tokens';

const LINE = 'route-line';
const POINTS = 'route-points';
const CURSOR = 'route-cursor';
const NAMES = 'route-point-names';

const DRAWING: ExpressionSpecification = ['boolean', ['get', 'drawing'], false];
const colours = (theme: Theme) => ({ line: colorToken('accent', theme), edge: colorToken('on-fill', theme), ink: colorToken('ink', theme), surface: colorToken('surface', theme) });
/** A point's inside and rim: a white dot with an orange rim for a stop, an ink disc for a drawn point, turned round for the picked one. */
const fill = (c: ReturnType<typeof colours>): ExpressionSpecification => ['case', ['!', DRAWING], c.edge, ['boolean', ['get', 'picked'], false], c.surface, c.ink];
const rim = (c: ReturnType<typeof colours>): ExpressionSpecification => ['case', ['!', DRAWING], c.line, ['boolean', ['get', 'picked'], false], c.ink, c.surface];

const empty = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [] });

export interface RouteMap {
  /** Adds the layers on top of everything but `before` (the labels). */
  addLayers(before: string | undefined, theme: Theme): void;
  show(line: [number, number][] | null, points: { lng: number; lat: number; n: string; /** Picked while editing: drawn the other way round. */ picked?: boolean }[], drawing: boolean): void;
  cursor(at: { lng: number; lat: number } | null): void;
  /** The stops' names, which the Map tab leaves to its own tags. */
  names(on: boolean): void;
  recolour(theme: Theme): void;
}

export function routeMap(map: MapLibreMap): RouteMap {
  const set = (id: string, data: GeoJSON.FeatureCollection) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  return {
    addLayers(before, theme) {
      if (map.getSource(LINE)) return;
      const c = colours(theme);
      map.addSource(LINE, { type: 'geojson', data: empty() });
      map.addSource(POINTS, { type: 'geojson', data: empty() });
      map.addSource(CURSOR, { type: 'geojson', data: empty() });
      const line = { type: 'line', source: LINE, layout: { 'line-cap': 'round', 'line-join': 'round' } } as const;
      map.addLayer({ ...line, id: 'route-casing', paint: { 'line-color': c.edge, 'line-width': 8 } }, before);
      map.addLayer({ ...line, id: LINE, paint: { 'line-color': c.line, 'line-width': 4.5 } }, before);
      // Stops and the walker's dot sit over the labels.
      map.addLayer({ id: 'route-point-dots', type: 'circle', source: POINTS, paint: { 'circle-radius': ['case', DRAWING, 11, 5], 'circle-color': fill(c), 'circle-stroke-color': rim(c), 'circle-stroke-width': 2.5 } });
      map.addLayer({
        id: 'route-point-numbers', type: 'symbol', source: POINTS, filter: DRAWING,
        layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'text-color': rim(c) },
      });
      map.addLayer({
        id: NAMES, type: 'symbol', source: POINTS, filter: ['!', DRAWING],
        layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.9, 'text-max-width': 9 },
        paint: { 'text-color': c.ink, 'text-halo-color': c.surface, 'text-halo-width': 1.6 },
      });
      map.addLayer({ id: 'route-cursor-dot', type: 'circle', source: CURSOR, paint: { 'circle-radius': 8, 'circle-color': c.line, 'circle-stroke-color': c.edge, 'circle-stroke-width': 3 } });
    },
    show(line, points, drawing) {
      set(LINE, line ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }] } : empty());
      set(POINTS, { type: 'FeatureCollection', features: points.map((p) => ({ type: 'Feature', properties: { n: p.n, picked: p.picked ?? false, drawing }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) });
      set(CURSOR, empty());
    },
    cursor(at) {
      set(CURSOR, at ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [at.lng, at.lat] } }] } : empty());
    },
    names(v) {
      if (map.getLayer(NAMES)) map.setLayoutProperty(NAMES, 'visibility', v ? 'visible' : 'none');
    },
    recolour(theme) {
      const c = colours(theme);
      if (!map.getLayer(LINE)) return;
      map.setPaintProperty('route-casing', 'line-color', c.edge);
      map.setPaintProperty(LINE, 'line-color', c.line);
      map.setPaintProperty('route-point-dots', 'circle-color', fill(c));
      map.setPaintProperty('route-point-dots', 'circle-stroke-color', rim(c));
      map.setPaintProperty('route-point-numbers', 'text-color', rim(c));
      map.setPaintProperty(NAMES, 'text-color', c.ink);
      map.setPaintProperty(NAMES, 'text-halo-color', c.surface);
      map.setPaintProperty('route-cursor-dot', 'circle-color', c.line);
      map.setPaintProperty('route-cursor-dot', 'circle-stroke-color', c.edge);
    },
  };
}
