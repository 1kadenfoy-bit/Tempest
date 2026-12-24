// The Tempest topo style, dark (default) or light. Built on the Protomaps
// layer set, with every colour derived from design/tokens.json: the map ground
// and water tokens, and the ink token mixed in at low strength for land cover,
// roads and labels. Colour is for data, so the base map stays neutral and quiet.
import { layers, namedFlavor, type Flavor } from '@protomaps/basemaps';
import type { LayerSpecification, Map as MapLibreMap, StyleSpecification, VectorSourceSpecification } from 'maplibre-gl';
import { colorToken, type Theme } from '../theme/tokens';

import { mix } from './style-mix';
import { waterLayers } from './water';
import { treeLayer } from './trees';
import { L } from './layer-ids';
import { IN_RESORT } from './clearing';
import { NATURAL, TERRAIN, TOWN, UNDER_ZONES, kindColourExpression, terrainColour, townExpression, type TerrainClass } from './terrain-colours';
import { LAND_COVER_ZOOM, TOWN_GROUND_PROTOCOL, TOWN_PROTOCOL } from './town-filter';
import { OSM_GLACIERS_MINZOOM, OSM_GLACIERS_PROTOCOL } from './glacier-filter';
export { mix };

/**
 * How far the map's ground is lifted toward the ink so land reads on a phone
 * outdoors. Dark was hard to see; this lifts it without touching the token.
 */
const GROUND_LIFT: Record<Theme, number> = { dark: 0.2, light: 0 };

/** The map's ground: the token, lifted a little toward the ink. */
export function mapGround(theme: Theme): string {
  return mix(colorToken('map-ground', theme), colorToken('ink', theme), GROUND_LIFT[theme]);
}

/** Lakes, rivers and the sea: a slate blue, told from the land at a glance and quieter than any weather blue; not the near-black water token (that one stays under labels as their halo). */
const WATER: Record<Theme, string> = { dark: '#2F5D80', light: '#6F9BB8' };
export const mapWater = (theme: Theme) => WATER[theme];

/** How strongly a terrain colour shows over the ground: high, so the types read as flat cartoon blocks. */
const TINT_STRENGTH = 0.85;
const tint = (c: TerrainClass, theme: Theme, ground: string) => mix(ground, terrainColour(c, theme), TINT_STRENGTH);

const CLEAR = 'rgba(0, 0, 0, 0)';

/**
 * Streets, told from the town around them at a glance (Kaden, Dec 24 2026: "cities need to be improved"): the busier,
 * the clearer, with an edge that keeps them clear on forest and snow too. All neutral: colour is for data.
 */
const ROAD: Record<Theme, { highway: string; major: string; minor: string; other: string; edge: string }> = {
  dark: { highway: '#C6CCD0', major: '#A4ACB1', minor: '#838C92', other: '#747D83', edge: '#3C444A' },
  light: { highway: '#FFFFFF', major: '#FFFFFF', minor: '#FBFBF9', other: '#F1F1ED', edge: '#AEB3B1' },
};
/** Building footprints, a step from the town's ground. */
const BUILDING: Record<Theme, string> = { dark: '#6F787E', light: '#CBC9C2' };

export function topoFlavor(theme: Theme = 'dark'): Flavor {
  const ground = mapGround(theme);
  const water = colorToken('water', theme); // label halos
  const lake = mapWater(theme);
  const ink = colorToken('ink', theme);
  const ink2 = colorToken('ink-2', theme);
  const g = (t: number) => mix(ground, ink, t);
  const base = namedFlavor(theme);
  // Label halos: the dark water colour under light text; the light ground under dark text.
  const halo = theme === 'dark' ? water : ground;
  const neutral = (keys: string[], t: number) => Object.fromEntries(keys.map((k) => [k, g(t)]));
  const roadKeys = Object.keys(base).filter((k) => /^(minor|link|major|highway|other|bridges|tunnel)/.test(k) && !/casing/.test(k));
  const casingKeys = Object.keys(base).filter((k) => /casing/.test(k));
  return {
    ...base,
    background: ground,
    // No ground cover is assumed: land the data does not describe stays plain ground.
    earth: ground,
    water: lake,
    ...neutral(['zoo', 'military', 'hospital', 'school', 'industrial', 'pedestrian', 'aerodrome', 'sand', 'beach'], 0.025),
    // Parks, woods and scrub tags say nothing the BC zones layer does not: see-through, so the zones show.
    park_a: CLEAR, park_b: CLEAR,
    // Forest and treeline come from the BC zones layer below, not from these OpenStreetMap tags.
    wood_a: CLEAR, wood_b: CLEAR, scrub_a: CLEAR, scrub_b: CLEAR,
    glacier: tint('ice', theme, ground),
    runway: g(0.12),
    pier: g(0.12),
    buildings: BUILDING[theme],
    ...Object.fromEntries(roadKeys.map((k) => [k, ROAD[theme][/highway/.test(k) ? 'highway' : /major|link/.test(k) ? 'major' : /minor(?!_service)/.test(k) ? 'minor' : 'other']])),
    ...Object.fromEntries(casingKeys.map((k) => [k, ROAD[theme].edge])),
    railway: g(0.18),
    boundaries: g(0.62),
    roads_label_minor: ink2,
    roads_label_minor_halo: halo,
    roads_label_major: ink2,
    roads_label_major_halo: halo,
    ocean_label: ink2,
    subplace_label: ink2,
    subplace_label_halo: halo,
    city_label: ink,
    city_label_halo: halo,
    state_label: ink2,
    state_label_halo: halo,
    country_label: ink2,
    address_label: ink2,
    address_label_halo: halo,
    pois: Object.fromEntries(Object.keys(base.pois ?? {}).map((k) => [k, ink2])) as unknown as Flavor['pois'],
    landcover: {
      grassland: tint('grass', theme, ground), barren: tint('alpine', theme, ground), urban_area: tint('urban', theme, ground), farmland: tint('grass', theme, ground),
      glacier: tint('ice', theme, ground), scrub: tint('treeline', theme, ground), forest: tint('forest', theme, ground),
    },
  } as Flavor;
}

const spriteUrl = (theme: Theme) => `https://protomaps.github.io/basemaps-assets/sprites/v4/${theme}`;

/** How much narrower the base map's roads are drawn than Protomaps draws them (Kaden: "a little too big"). */
const ROAD_WIDTH = 0.7;

/**
 * Scale the numbers a width expression can give, wherever they sit inside its
 * zoom curve (a zoom expression must stay at the top, so it cannot just be multiplied).
 */
export function scaleWidth(expr: unknown, k: number): unknown {
  if (typeof expr === 'number') return expr * k;
  if (!Array.isArray(expr) || typeof expr[0] !== 'string') return expr;
  const [op, ...rest] = expr as [string, ...unknown[]];
  const mapAt = (from: number, step: number, last = false) => rest.map((x, i) => ((i >= from && (i - from) % step === 0) || (last && i === rest.length - 1) ? scaleWidth(x, k) : x));
  switch (op) {
    case 'interpolate': return [op, ...mapAt(3, 2)]; // interpolation, input, then stop/output pairs (outputs at 4, 6, ...)
    case 'step': return [op, ...mapAt(1, 2)];
    case 'case': return [op, ...mapAt(1, 2, true)];
    case 'match': return [op, ...mapAt(2, 2, true)];
    case 'coalesce': return [op, ...rest.map((x) => scaleWidth(x, k))];
    default: return expr;
  }
}

/** Places the base map marks that say nothing about a day outdoors. */
const TOWN_ERRANDS = ['bench', 'post_office', 'building', 'restaurant', 'fast_food', 'cafe', 'bar', 'supermarket', 'convenience', 'books', 'beauty', 'electronics', 'clothes', 'theatre', 'artwork'];

/** Protomaps landuse layers replaced by the one terrain colour table (app/map/terrain-colours.ts). */
const REPLACED = ['boundaries', 'landuse_park', 'landuse_urban_green', 'landuse_hospital', 'landuse_industrial', 'landuse_school', 'landuse_beach', 'landuse_zoo', 'landuse_aerodrome', 'landuse_pedestrian'];

/**
 * The base layers: the Protomaps set with its ground-cover polygons swapped for
 * one table of every land type and its colour. Order, bottom to top: ground,
 * OpenStreetMap woods and grass, the BC zones (they win where they exist),
 * everything else the data tags (rock, ice, wetland, sand, farmland and the
 * built-up types), then cliffs and the forest's grain. Roads and labels stay above.
 */
function baseLayers(theme: Theme): LayerSpecification[] {
  const all = (layers('protomaps', topoFlavor(theme), { lang: 'en' }) as LayerSpecification[]).filter((l) => !REPLACED.includes(l.id));
  // The regional and municipal lines are the app's own (app/map/places.ts); the country's keeps pace with them.
  for (const l of all) if (l.id === 'boundaries_country' && l.type === 'line') l.paint = { ...l.paint, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1, 10, 2.4] };
  const ground = mapGround(theme);
  // The hand-over from the world land cover (zoom 0 to 7, faded out by 8, below) to OpenStreetMap's land
  // use: the land use fades in at 5 to 6, over land cover still in full, so no zoom shows plain ground
  // between them (Kaden, Dec 4: colours went dull and popped while zooming from the globe in).
  const opacity = ['interpolate', ['linear'], ['zoom'], 5, 0, 6, 1] as never;
  const fill = (id: string, classes: TerrainClass[]): LayerSpecification => ({
    id, type: 'fill', source: 'protomaps', 'source-layer': 'landuse',
    filter: ['in', ['get', 'kind'], ['literal', classes.flatMap((c) => TERRAIN[c].kinds)]],
    paint: { 'fill-color': kindColourExpression(classes, theme) as never, 'fill-opacity': opacity },
  } as LayerSpecification);
  const zone = (id: string, cls: string, c: TerrainClass): LayerSpecification => ({
    id, type: 'fill', source: ZONES_SOURCE, 'source-layer': 'zones', filter: ['==', ['get', 'z'], cls], paint: { 'fill-color': tint(c, theme, ground), 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.9, 12, 1] },
  } as LayerSpecification);
  const overNatural = NATURAL.filter((c) => !UNDER_ZONES.includes(c));
  const cliffs = {
    id: L.cliffs, type: 'line', source: 'protomaps', 'source-layer': 'earth', minzoom: 11,
    filter: ['==', ['get', 'kind'], 'cliff'],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': mix(terrainColour('alpine', theme), '#000000', 0.45), 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 16, 2.5] },
  } as LayerSpecification;
  // Natural edges are feathered: a wide, blurred line in the type's own colour along its border bleeds into the neighbour.
  const feather = (id: string, source: string, sourceLayer: string | null, filter: unknown, colour: unknown): LayerSpecification => ({
    // Only from zoom 10: further out the edges are tiny, and the blurred lines were the costliest thing the map drew (about 50 ms a frame at zoom 9.5 in a software test).
    id, type: 'line', source, minzoom: FEATHER_MINZOOM, ...(sourceLayer ? { 'source-layer': sourceLayer } : {}), filter,
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    // Faded in over a zoom, so the soft edges do not switch on at once.
    paint: { 'line-color': colour, 'line-width': FEATHER, 'line-blur': FEATHER, 'line-opacity': ['interpolate', ['linear'], ['zoom'], FEATHER_MINZOOM, 0, FEATHER_MINZOOM + 1, 0.55] },
  } as LayerSpecification);
  const zoneFeather = (id: string, cls: string, c: TerrainClass) => feather(id, ZONES_SOURCE, 'zones', ['==', ['get', 'z'], cls], tint(c, theme, ground));
  // The world land cover: in full up to zoom 7, its last level, faded out by 8 (Protomaps fades it from 5 to 7).
  const landcover = all.find((l) => l.id === 'landcover');
  if (landcover && landcover.type === 'fill') landcover.paint = { ...landcover.paint, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7, 1, 8, 0] as never };
  const after = all.findIndex((l) => l.id === 'landcover') + 1;
  all.splice(after, 0,
    fill('terrain_under', UNDER_ZONES),
    zone('zone_forest', 'forest', 'forest'),
    zone('zone_parkland', 'parkland', 'treeline'),
    zone('zone_alpine', 'alpine', 'alpine'),
    zoneFeather('feather_zone_forest', 'forest', 'forest'),
    zoneFeather('feather_zone_parkland', 'parkland', 'treeline'),
    zoneFeather('feather_zone_alpine', 'alpine', 'alpine'),
    fill('terrain_over', overNatural),
    feather('feather_osm', 'protomaps', 'landuse', ['in', ['get', 'kind'], ['literal', overNatural.flatMap((c) => TERRAIN[c].kinds)]], kindColourExpression(overNatural, theme)),
    treeLayer(L.trees[0], ZONES_SOURCE, 'zones', ['==', ['get', 'z'], 'forest'], theme),
    treeLayer(L.trees[1], 'protomaps', 'landuse', ['in', ['get', 'kind'], ['literal', TERRAIN.forest.kinds]], theme),
    // Towns, over the woods: the trees stop at the edge of town.
    { id: 'town_ground', type: 'fill', source: TOWN_GROUND_SOURCE, 'source-layer': 'landcover', paint: { 'fill-color': TOWN[theme].ground, 'fill-opacity': opacity } } as LayerSpecification,
    feather('feather_town', TOWN_GROUND_SOURCE, 'landcover', true, TOWN[theme].ground),
    // The blocks of a town, grown across the streets between them.
    { id: 'town_streets', type: 'line', source: 'protomaps', 'source-layer': 'landuse', minzoom: TOWN_MINZOOM, filter: ['in', ['get', 'kind'], ['literal', STREET_KINDS]], layout: { 'line-join': 'round' }, paint: { 'line-color': TOWN[theme].ground, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 10, STREETS_M / 50, 20, (STREETS_M / 50) * 1024] } } as LayerSpecification,
    // Downtown, many blocks are mapped by their buildings alone: the ground around those is town too.
    { id: 'town_yards', type: 'line', source: 'protomaps', 'source-layer': 'buildings', minzoom: 13, layout: { 'line-join': 'round' }, paint: { 'line-color': TOWN[theme].ground, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 13, (YARDS_M / 50) * 8, 20, (YARDS_M / 50) * 1024] } } as LayerSpecification,
    { ...fill('terrain_urban', ['urban']), paint: { 'fill-color': townExpression(theme, false) as never, 'fill-opacity': opacity } } as LayerSpecification,
    { id: 'town_land', type: 'fill', source: TOWN_SOURCE, 'source-layer': 'landuse', minzoom: TOWN_MINZOOM, paint: { 'fill-color': townExpression(theme, true) as never, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], TOWN_MINZOOM, 0, TOWN_MINZOOM + 0.5, 1] } } as LayerSpecification,
    treeLayer(L.trees[2], TOWN_SOURCE, 'landuse', ['in', ['get', 'kind'], ['literal', TERRAIN.forest.kinds]], theme),
    // The landscapes' ground goes in here (app/map/landscape.ts): over the flat colours of country and town alike.
    // Glaciers outside BC: OpenStreetMap's outlines, from zoom 7 (the land cover draws them further out, faded by 8); none inside BC (app/map/osm-glaciers.ts).
    { id: 'glaciers-osm', type: 'fill', source: OSM_GLACIERS_SOURCE, 'source-layer': 'landuse', minzoom: OSM_GLACIERS_MINZOOM, filter: ['==', ['get', 'kind'], 'glacier'], paint: { 'fill-color': tint('ice', theme, ground) } } as LayerSpecification,
    // Glaciers: the BC government's outlines (tile layer 'glaciers'), a clean rounded edge.
    { id: 'glaciers-fill', type: 'fill', source: ZONES_SOURCE, 'source-layer': 'glaciers', paint: { 'fill-color': tint('ice', theme, ground), 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.9, 8, 1] } } as LayerSpecification,
    // The snow on the ground goes in here, under the cliffs (app/map/snow.ts).
    cliffs);
  // Footprints in full, not half see-through.
  for (const l of all) if (l.id === 'buildings' && l.type === 'fill') l.paint = { ...l.paint, 'fill-opacity': 1 };
  // Water: ripples, sparkles and foam over its fill (app/map/water.ts).
  const waterAt = all.findIndex((l) => l.id === 'water');
  if (waterAt >= 0) all.splice(waterAt + 1, 0, ...waterLayers(theme));
  // Roads a little narrower.
  for (const l of all) {
    if (l.type === 'line' && l.id.startsWith('roads_') && l.paint && 'line-width' in l.paint) (l.paint as Record<string, unknown>)['line-width'] = scaleWidth((l.paint as Record<string, unknown>)['line-width'], ROAD_WIDTH);
  }
  // Trails are named from zoom 14, where the base map has their names (it showed them from 15).
  const trailLabels = all.find((l) => l.id === 'roads_labels_minor');
  if (trailLabels) trailLabels.minzoom = 14;
  // Small roads and paths leave a ski resort's ground to its runs while those are shown (app/map/clearing.ts).
  for (const l of all) if ('filter' in l && (l.id === L.trailsBase || (L.smallRoads as readonly string[]).includes(l.id))) l.filter = ['all', l.filter, ['!has', IN_RESORT]] as never;
  // Peaks are drawn by app/map/places.ts, with their heights.
  const pois = all.find((l) => l.id === 'pois');
  // Shops, restaurants and offices are left out: a town keeps the places a day out needs.
  if (pois && 'filter' in pois && Array.isArray(pois.filter)) pois.filter = [...(pois.filter as unknown[]), ['!', ['in', ['get', 'kind'], ['literal', ['peak', ...TOWN_ERRANDS]]]]] as never;
  return all;
}

const ZONES_SOURCE = 'terrain-tiles';
const OSM_GLACIERS_SOURCE = 'osm-glaciers';
const TOWN_GROUND_SOURCE = 'town-ground';
const TOWN_SOURCE = 'town';
/** Parks and streets of shops are too small to see further out. */
const TOWN_MINZOOM = 10;
/** How far the blocks are grown together, both sides counted (m); a screen pixel is about 50 m at zoom 10 in BC. */
const STREETS_M = 110;
const YARDS_M = 70;
/** The blocks with streets between them. A quarry or a dam stands alone. */
const STREET_KINDS = ['residential', 'commercial', 'retail', 'industrial', 'school', 'university', 'college', 'hospital', 'construction', 'brownfield', 'pedestrian', 'railway'];
/**
 * The zones and glaciers are cut into map tiles up to this zoom and enlarged
 * beyond it. Their shapes are simplified to 120-300 m, so deeper pieces add
 * no detail, only memory (each piece is kept).
 */
export const ZONES_MAXZOOM = 11;
/** How wide, in pixels, the soft edge between natural types is (a blurred line centred on the border). */
const FEATHER = 30;
const FEATHER_MINZOOM = 10;
/** The terrain tiles (zones and glaciers), read by app/map/terrain-tiles.ts. */
const TERRAIN_TILES = 'terrain://{z}/{x}/{y}';

export function topoStyle(source: VectorSourceSpecification, theme: Theme = 'dark'): StyleSpecification {
  return {
    version: 8,
    // Colour changes happen at once. In 3D MapLibre draws the ground once per change and keeps it, so a change that fades
    // in would stay at its first step: the dark ground under the light app.
    transition: { duration: 0, delay: 0 },
    glyphs: 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf',
    sprite: spriteUrl(theme),
    sources: {
      protomaps: source,
      [ZONES_SOURCE]: { type: 'vector', tiles: [TERRAIN_TILES], minzoom: 0, maxzoom: ZONES_MAXZOOM, attribution: 'BC zones and glaciers © Province of BC (OGL-BC)' },
      // Built-up land and what is in it, over the base map's own pieces (app/map/town-tiles.ts).
      [TOWN_GROUND_SOURCE]: { type: 'vector', tiles: [`${TOWN_GROUND_PROTOCOL}://{z}/{x}/{y}`], minzoom: 4, maxzoom: LAND_COVER_ZOOM },
      [TOWN_SOURCE]: { type: 'vector', tiles: [`${TOWN_PROTOCOL}://{z}/{x}/{y}`], minzoom: TOWN_MINZOOM, maxzoom: source.maxzoom ?? 15 },
      // The same pieces as the base map, read once for both (app/map/basemap-router.ts); its credit is the base map's.
      [OSM_GLACIERS_SOURCE]: { type: 'vector', tiles: [`${OSM_GLACIERS_PROTOCOL}://{z}/{x}/{y}`], minzoom: OSM_GLACIERS_MINZOOM, maxzoom: source.maxzoom ?? 15, ...(source.bounds ? { bounds: source.bounds } : {}) },
    },
    layers: baseLayers(theme),
  };
}

/**
 * Recolour the base map in place for a theme. The weather layers and lines
 * added on top stay (a new style would drop them): only the base layers'
 * colours and the icon sprite change; the layer set is the same for both.
 */
export function applyBaseTheme(map: MapLibreMap, theme: Theme): void {
  for (const layer of baseLayers(theme)) {
    if (!map.getLayer(layer.id) || !('paint' in layer) || !layer.paint) continue;
    for (const [prop, value] of Object.entries(layer.paint)) map.setPaintProperty(layer.id, prop as Parameters<MapLibreMap['setPaintProperty']>[1], value);
  }
  map.setSprite(spriteUrl(theme));
}
