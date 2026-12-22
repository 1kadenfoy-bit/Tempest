// Satellite ground for the Routes layer: EOX's cloud-free Sentinel-2 picture of
// the whole world, read straight from EOX's tile service as the map needs it
// (Kaden, Dec 22 2026: it stopped at BC and was fuzzy). About 10 m a pixel
// everywhere, down to zoom 14; closer in the last picture is enlarged. Until
// then the app carried its own copy of BC, most of it at about 100 m a pixel.
//
// Picture: Contains modified Copernicus Sentinel data, Sentinel-2 cloudless by EOX
// (CC BY-NC-SA 4.0, non-commercial: fine for Kaden's personal app; their terms
// allow using the tile service directly, with the credit). One picture for the
// whole year, not a summer or winter one. It needs the network.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { satelliteLook } from './look';

export const SATELLITE_LAYER = 'satellite-ground';
const SOURCE = 'satellite';
/** The year of the picture. */
export const SATELLITE_YEAR = 2025;
const TILES = `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-${SATELLITE_YEAR}_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg`;
/** The deepest zoom with detail of its own (10 m a pixel). */
const MAXZOOM = 14;

/** Adds the satellite picture under the terrain colours, hidden until the ground setting is Satellite: no tile is asked for until then. */
export function addSatellite(map: MapLibreMap): void {
  if (map.getSource(SOURCE)) return;
  map.addSource(SOURCE, {
    type: 'raster', tiles: [TILES], tileSize: 256, minzoom: 0, maxzoom: MAXZOOM,
    attribution: `<a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless</a> by <a href="https://eox.at" target="_blank" rel="noopener">EOX</a> (contains modified Copernicus Sentinel data ${SATELLITE_YEAR})`,
  });
  // The game-style colour (app/map/look.ts); the sun look dims it at night.
  map.addLayer({ id: SATELLITE_LAYER, type: 'raster', source: SOURCE, layout: { visibility: 'none' }, paint: satelliteLook(0) as never }, map.getLayer('terrain_under') ? 'terrain_under' : undefined);
}
