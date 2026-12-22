// The picked route on the map (Routes layer): the line with a soft glow and a
// casing so it stands out from the other trails, the numbered key points the
// card gives arrival times for, and a dot where the finger is on the graph.
// Ink and surface colours, as in concept E: controls' colours, not data's.
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { colorToken, type Theme } from '../theme/tokens';

const LINE = 'route-line';
const POINTS = 'route-points';
const CURSOR = 'route-cursor';
const IDS = ['route-glow', 'route-casing', LINE, 'route-point-dots', 'route-point-numbers', 'route-cursor-dot'];

const picked = (yes: string, no: string): ExpressionSpecification => ['case', ['boolean', ['get', 'picked'], false], yes, no];

const empty = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [] });

export interface RouteMap {
  /** Adds the layers on top of everything but `before` (the labels). */
  addLayers(before: string | undefined, theme: Theme): void;
  show(line: [number, number][] | null, points: { lng: number; lat: number; n: string; /** Picked while editing: drawn the other way round. */ picked?: boolean }[]): void;
  cursor(at: { lng: number; lat: number } | null): void;
  visible(on: boolean): void;
  recolour(theme: Theme): void;
}

export function routeMap(map: MapLibreMap): RouteMap {
  let on = false;
  const vis = () => (on ? 'visible' : 'none');
  const set = (id: string, data: GeoJSON.FeatureCollection) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  return {
    addLayers(before, theme) {
      if (map.getSource(LINE)) return;
      const ink = colorToken('ink', theme), edge = colorToken('surface', theme);
      map.addSource(LINE, { type: 'geojson', data: empty() });
      map.addSource(POINTS, { type: 'geojson', data: empty() });
      map.addSource(CURSOR, { type: 'geojson', data: empty() });
      const line = { type: 'line', source: LINE, layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis() } } as const;
      map.addLayer({ ...line, id: 'route-glow', paint: { 'line-color': ink, 'line-opacity': 0.22, 'line-width': 14, 'line-blur': 4 } }, before);
      map.addLayer({ ...line, id: 'route-casing', paint: { 'line-color': edge, 'line-width': 7 } }, before);
      map.addLayer({ ...line, id: LINE, paint: { 'line-color': ink, 'line-width': 3.5 } }, before);
      // Key points and the graph's dot sit over the labels.
      map.addLayer({ id: 'route-point-dots', type: 'circle', source: POINTS, layout: { visibility: vis() }, paint: { 'circle-radius': 11, 'circle-color': picked(edge, ink), 'circle-stroke-color': picked(ink, edge), 'circle-stroke-width': 2 } });
      map.addLayer({
        id: 'route-point-numbers', type: 'symbol', source: POINTS,
        layout: { visibility: vis(), 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'text-color': picked(ink, edge) },
      });
      map.addLayer({ id: 'route-cursor-dot', type: 'circle', source: CURSOR, layout: { visibility: vis() }, paint: { 'circle-radius': 6, 'circle-color': ink, 'circle-stroke-color': edge, 'circle-stroke-width': 2 } });
    },
    show(line, points) {
      set(LINE, line ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }] } : empty());
      set(POINTS, { type: 'FeatureCollection', features: points.map((p) => ({ type: 'Feature', properties: { n: p.n, picked: p.picked ?? false }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) });
      set(CURSOR, empty());
    },
    cursor(at) {
      set(CURSOR, at ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [at.lng, at.lat] } }] } : empty());
    },
    visible(v) {
      on = v;
      for (const id of IDS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis());
    },
    recolour(theme) {
      const ink = colorToken('ink', theme), edge = colorToken('surface', theme);
      if (!map.getLayer(LINE)) return;
      map.setPaintProperty('route-glow', 'line-color', ink);
      map.setPaintProperty('route-casing', 'line-color', edge);
      map.setPaintProperty(LINE, 'line-color', ink);
      map.setPaintProperty('route-point-dots', 'circle-color', picked(edge, ink));
      map.setPaintProperty('route-point-dots', 'circle-stroke-color', picked(ink, edge));
      map.setPaintProperty('route-point-numbers', 'text-color', picked(ink, edge));
      map.setPaintProperty('route-cursor-dot', 'circle-color', ink);
      map.setPaintProperty('route-cursor-dot', 'circle-stroke-color', edge);
    },
  };
}
