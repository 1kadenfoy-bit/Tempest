// The route the "Along the route" charts read when no trip is picked (the peak over the pin,
// the pin, the valley floor: default-route.ts), drawn on the map so it can be seen where the chart
// goes (Kaden, Dec 24 2026). A trip's own line is solid; this one is thin and dashed, because
// the app made it up and nobody walks it.
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { UNNAMED, VALLEY } from '../../core/routes/default-route';
import type { RouteInUse } from '../../core/routes/weather';
import { colorToken, type Theme } from '../theme/tokens';

const LINE = 'made-up-route';
const ENDS = 'made-up-route-ends';
const CASING = `${LINE}-casing`;
const DOTS = `${ENDS}-dots`;
const NAMES = `${ENDS}-names`;
/** From this zoom in, where the line is long enough to read as one. */
const FROM_ZOOM = 10;

const colours = (theme: Theme) => ({ line: colorToken('accent', theme), edge: colorToken('on-fill', theme), ink: colorToken('ink', theme), surface: colorToken('surface', theme) });
const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

/** Named peaks have their name on the map already: only the valley's end, and a top with no name, say what they are. */
const SAID: ExpressionSpecification = ['get', 'name'];

export interface MadeUpLine {
  addLayers(before: string, theme: Theme): void;
  /** Draws this route, or nothing. Cheap to call again with the same one. */
  show(route: RouteInUse | null): void;
  recolour(theme: Theme): void;
}

export function madeUpLine(map: MapLibreMap): MadeUpLine {
  let drawn = '';
  return {
    addLayers(before, theme) {
      const c = colours(theme);
      map.addSource(LINE, { type: 'geojson', data: collection([]) });
      map.addSource(ENDS, { type: 'geojson', data: collection([]) });
      const line = { type: 'line', source: LINE, minzoom: FROM_ZOOM, layout: { 'line-join': 'round', 'line-cap': 'round' } } as const;
      map.addLayer({ ...line, id: CASING, paint: { 'line-color': c.edge, 'line-width': 5, 'line-opacity': 0.75 } }, before);
      map.addLayer({ ...line, id: LINE, layout: { 'line-join': 'round' }, paint: { 'line-color': c.line, 'line-width': 2.5, 'line-dasharray': [2.4, 1.6] } }, before);
      map.addLayer({ id: DOTS, type: 'circle', source: ENDS, minzoom: FROM_ZOOM, paint: { 'circle-radius': 4, 'circle-color': c.edge, 'circle-stroke-color': c.line, 'circle-stroke-width': 2 } });
      map.addLayer({
        id: NAMES, type: 'symbol', source: ENDS, minzoom: FROM_ZOOM + 1,
        layout: { 'text-field': SAID, 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.8, 'text-max-width': 9 },
        paint: { 'text-color': c.ink, 'text-halo-color': c.surface, 'text-halo-width': 1.6 },
      });
    },
    show(route) {
      if (!map.getSource(LINE)) return;
      const line = route?.points.map((p) => [p.lng, p.lat]) ?? [];
      const key = line.length ? JSON.stringify([line[0], line.at(-1), line.length]) : '';
      if (key === drawn) return;
      drawn = key;
      const end = (at: number, name: string): GeoJSON.Feature => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: line[at]! } });
      (map.getSource(LINE) as GeoJSONSource).setData(collection(line.length ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } }] : []));
      // The pin marks its own place; the others get a dot, and a name where the map has none there.
      const ends = (route?.keys ?? []).filter((k) => k.i !== route!.startAt).map((k) => end(k.i, k.name === VALLEY || k.name === UNNAMED ? k.name : ''));
      (map.getSource(ENDS) as GeoJSONSource).setData(collection(ends));
    },
    recolour(theme) {
      if (!map.getLayer(LINE)) return;
      const c = colours(theme);
      map.setPaintProperty(CASING, 'line-color', c.edge);
      map.setPaintProperty(LINE, 'line-color', c.line);
      map.setPaintProperty(DOTS, 'circle-color', c.edge);
      map.setPaintProperty(DOTS, 'circle-stroke-color', c.line);
      map.setPaintProperty(NAMES, 'text-color', c.ink);
      map.setPaintProperty(NAMES, 'text-halo-color', c.surface);
    },
  };
}
