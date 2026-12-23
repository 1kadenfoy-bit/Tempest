// Hillshade and contours from Mapterhorn terrain tiles (Terrarium-encoded,
// 512 px WebP). Contours are drawn on the device with maplibre-contour, so they
// need no separate download.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { maplibregl } from './maplibre';
import mlcontour from 'maplibre-contour';
import { colorToken, type Theme } from '../theme/tokens';
import { plainHillshade } from './look';
import { addPlaces, applyPlacesTheme } from './places';
import { mapSun } from './sun';
import { addSatellite } from './satellite';
import { readHeightsFrom } from './elevation';
import { tileIsScanned } from './coverage';

export { terrainSource } from './terrain-source';
import { terrainSource } from './terrain-source';

// Everywhere, terrain is read to zoom 12 (about 12 m a pixel in BC) and
// stretched beyond: closer tiles hold nothing new where the data is 30 m.
const TERRAIN_MAXZOOM = 12;
// Where a detailed ground survey exists (app/map/coverage.ts), to zoom 14, about
// 3 m a pixel (Kaden, Dec 23 2026: the finest detail there is, for planning trips
// not yet walked). A tile is about 110 kB either way, so places without a survey
// never ask for the closer ones.
const FINE_MAXZOOM = 14;
// Closer contours read the nine tiles round each one, so they start where their
// lines are 50 m apart; at zoom 13 (100 m apart) the detail would not show.
const FINE_CONTOURS_FROM = 14;

const DEM_PROTOCOL = 'tempest-dem';
const CONTOUR_PROTOCOL = 'tempest-contour';

/** The map treats a tile that answers 404 as absent and stretches the one above it, as it does past the deepest zoom. */
class NoCloserTile extends Error {
  readonly status = 404;
  constructor() { super('No closer terrain here'); }
}

function tileOf(url: string): [number, number, number] {
  const m = /\/\/(\d+)\/(\d+)\/(\d+)/.exec(url);
  if (!m) throw new Error(`not a terrain tile: ${url}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Without a signal the outlines cannot be read, and the map shows the terrain it has. */
const scanned = (z: number, x: number, y: number): Promise<boolean> => tileIsScanned(z, x, y).catch(() => false);

/** The raster-dem source 3D terrain uses. */
export const TERRAIN_3D_SOURCE = 'terrain-3d';

/**
 * Hillshade and contour colours for a theme. The hillshade takes the game-style
 * lighting (app/map/look.ts): warm lit slopes, cool blue-violet shadows.
 */
export function terrainPaint(theme: Theme): { hillshade: Record<string, unknown>; contours: Record<string, string> } {
  return {
    hillshade: plainHillshade(theme),
    contours: { 'line-color': colorToken('stroke-strong', theme) },
  };
}

/** Recolour hillshade and contours for a theme. */
export function applyTerrainTheme(map: MapLibreMap, theme: Theme): void {
  const p = terrainPaint(theme);
  if (map.getLayer('hillshade')) for (const [k, v] of Object.entries(p.hillshade)) map.setPaintProperty('hillshade', k as Parameters<MapLibreMap['setPaintProperty']>[1], v as never);
  if (map.getLayer('contour-lines')) for (const [k, v] of Object.entries(p.contours)) map.setPaintProperty('contour-lines', k as Parameters<MapLibreMap['setPaintProperty']>[1], v);
  applyPlacesTheme(map, theme);
  // The sun's lighting, if on, goes back over the plain one.
  mapSun.update();
}

export function addTerrain(map: MapLibreMap, beforeLayerId?: string, theme: Theme = 'dark'): void {
  const paint = terrainPaint(theme);
  const dem = new mlcontour.DemSource({
    url: terrainSource.url,
    encoding: 'terrarium',
    maxzoom: TERRAIN_MAXZOOM,
    worker: true,
    // Its worker keeps this many tiles three ways (as downloaded, as decoded heights at about 1 MB
    // each, and as contour lines); the library's default is 100. With its leak fixed
    // (tools/vite-plugin-contour-fix.ts) that is what it holds (Performance task 16, Dec 11): the
    // most a tilted view at Whistler used at once was 16 contour tiles (each reads the nine terrain
    // tiles around it) and 13 terrain tiles. The app's terrain heights read the same cache since
    // task 4 (app/map/elevation.ts: up to 25 tiles for the view and its margin, mostly the same
    // ones), so 64 covers both with room to spare.
    cacheSize: 64,
  });
  // The closer tiles, in the same worker with a cache of their own: a close view and its contours' neighbours are about 20.
  const fine = new mlcontour.DemSource({ url: terrainSource.url, encoding: 'terrarium', maxzoom: FINE_MAXZOOM, worker: true, cacheSize: 24 });
  // The app's terrain heights (temperature, wind, rain or snow, mountain shadows, the pin) read this worker's tiles;
  // a route's own heights read the closer ones too.
  readHeightsFrom(dem, fine);
  maplibregl.addProtocol(DEM_PROTOCOL, async (req, abort) => {
    const [z, x, y] = tileOf(req.url);
    if (z <= TERRAIN_MAXZOOM) return dem.sharedDemProtocolV4(req, abort);
    if (await scanned(z, x, y)) try { return await fine.sharedDemProtocolV4(req, abort); } catch (err) { if (abort.signal.aborted) throw err; }
    throw new NoCloserTile();
  });
  maplibregl.addProtocol(CONTOUR_PROTOCOL, async (req, abort) => {
    const [z, x, y] = tileOf(req.url);
    if (z >= FINE_CONTOURS_FROM && await scanned(z, x, y)) try { return await fine.contourProtocolV4(req, abort); } catch (err) { if (abort.signal.aborted) throw err; }
    return dem.contourProtocolV4(req, abort);
  });

  map.addSource('terrain-dem', {
    type: 'raster-dem',
    tiles: [`${DEM_PROTOCOL}://{z}/{x}/{y}`],
    encoding: 'terrarium',
    tileSize: 512,
    maxzoom: FINE_MAXZOOM,
    attribution: terrainSource.attribution,
  });
  // 3D terrain reads the same tiles through its own source: MapLibre keeps
  // terrain tiles apart from hillshade tiles and draws both better that way.
  // Nothing loads until 3D terrain is turned on (app/map/three-d.ts).
  map.addSource(TERRAIN_3D_SOURCE, {
    type: 'raster-dem',
    tiles: [`${DEM_PROTOCOL}://{z}/{x}/{y}`],
    encoding: 'terrarium',
    tileSize: 512,
    maxzoom: FINE_MAXZOOM,
    attribution: terrainSource.attribution,
  });
  map.addLayer({
    id: 'hillshade',
    type: 'hillshade',
    source: 'terrain-dem',
    paint: {
      ...paint.hillshade,
    },
  }, beforeLayerId);

  map.addSource('contours', {
    type: 'vector',
    tiles: [dem.contourProtocolUrl({ thresholds: { 10: [200, 1000], 12: [100, 500], 14: [50, 200], 15: [20, 100] } }).replace(`${dem.contourProtocolId}:`, `${CONTOUR_PROTOCOL}:`)],
    maxzoom: 15,
  });
  map.addLayer({
    id: 'contour-lines',
    type: 'line',
    source: 'contours',
    'source-layer': 'contours',
    paint: {
      ...paint.contours,
      'line-width': ['match', ['get', 'level'], 1, 1, 0.5],
    },
  }, beforeLayerId);

  // Trails, huts and peaks, above the contours.
  addPlaces(map, beforeLayerId, theme);
  // The sun's night wash goes under the hillshade, so under the weather fills too.
  mapSun.attach(map);
  // The satellite picture, hidden until the ground setting is Satellite.
  addSatellite(map);
}
