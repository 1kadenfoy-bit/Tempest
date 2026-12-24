// Every ground type the base map can tell apart, and its colour (Maps section).
//
// The list is what the base map (OpenStreetMap through Protomaps) actually
// carries in its landuse layer, plus the three zones from the BC biogeoclimatic
// map (app/map/style.ts). Nothing here is assumed: a type with no data is not
// drawn. The hues are muted, close to how the mountains look from the air, so
// the weather's colours stay the strongest on screen; the legend of them is in
// docs/wishes/maps.md.
import type { Theme } from '../theme/tokens';
import { mix } from './style-mix';

export type TerrainClass = 'forest' | 'treeline' | 'grass' | 'alpine' | 'ice' | 'wetland' | 'sand' | 'urban';

/**
 * Plain name, dark-theme colour, the base map's landuse kinds that use it, and
 * whether nature made it. Kept short on purpose: only types that matter for
 * outdoor conditions get a colour of their own, and everything built by people
 * is "urban". Farmland, golf courses and sports fields count as grassy fields.
 */
export const TERRAIN: Record<TerrainClass, { label: string; colour: string; kinds: string[]; natural: boolean }> = {
  forest:   { label: 'Forest',                    colour: '#396745', kinds: ['wood', 'forest'], natural: true },
  treeline: { label: 'Treeline, parkland, scrub', colour: '#697D4B', kinds: ['scrub'], natural: true },
  grass:    { label: 'Grass and fields',          colour: '#97A864', kinds: ['grass', 'grassland', 'meadow', 'farmland', 'allotments', 'village_green', 'greenhouse_horticulture', 'plant_nursery', 'farmyard', 'golf_course', 'pitch', 'playground', 'dog_park', 'recreation_ground', 'garden', 'cemetery'], natural: true },
  alpine:   { label: 'Alpine and bare rock',      colour: '#948C83', kinds: ['bare_rock', 'scree', 'shingle', 'rock'], natural: true },
  // Glaciers come from the BC government's outlines (public/zones/terrain.pmtiles), not from OpenStreetMap.
  ice:      { label: 'Glacier and ice',           colour: '#D6E8F5', kinds: [], natural: true },
  wetland:  { label: 'Wetland',                   colour: '#517D6A', kinds: ['wetland'], natural: true },
  sand:     { label: 'Sand and beach',            colour: '#CDBE8C', kinds: ['sand', 'beach'], natural: true },
  urban:    { label: 'Urban',                     colour: '#565E64', kinds: ['residential', 'kindergarten', 'commercial', 'retail', 'marketplace', 'industrial', 'quarry', 'landfill', 'construction', 'brownfield', 'school', 'university', 'college', 'hospital', 'pedestrian', 'platform', 'railway', 'pier', 'dam', 'aerodrome', 'military', 'naval_base', 'zoo'], natural: false },
};

/**
 * Towns (Kaden, Dec 24 2026: "cities need to be improved"): a neutral ground, quieter than the country's, so the green
 * of parks and the streets stand out on it. Busy streets of shops are a shade lighter and industry a shade darker.
 */
export const TOWN: Record<Theme, { ground: string; busy: string; works: string; park: string; field: string; wood: string }> = {
  dark: { ground: '#565E64', busy: '#626B71', works: '#4D555B', park: '#4C7450', field: '#6A8857', wood: '#396745' },
  light: { ground: '#E2E1DB', busy: '#ECEAE4', works: '#D5D6D3', park: '#A8C79C', field: '#BDD2A5', wood: '#86AD88' },
};
const BUSY = ['commercial', 'retail', 'marketplace', 'pedestrian', 'platform', 'pier'];
const WORKS = ['industrial', 'railway', 'quarry', 'landfill', 'construction', 'brownfield', 'aerodrome', 'military', 'naval_base', 'dam'];

/** The colour of each kind of built-up land, and with `greens` of the parks, fields and woods in a town. */
export function townExpression(theme: Theme, greens: boolean): unknown[] {
  const t = TOWN[theme];
  const rest = TERRAIN.urban.kinds.filter((k) => !BUSY.includes(k) && !WORKS.includes(k));
  const green = greens ? [['park', 'garden', 'cemetery', 'nature_reserve', 'golf_course', 'zoo'], t.park, TERRAIN.grass.kinds.filter((k) => !['garden', 'cemetery', 'golf_course'].includes(k)), t.field, [...TERRAIN.forest.kinds, ...TERRAIN.treeline.kinds], t.wood, TERRAIN.sand.kinds, terrainColour('sand', theme), TERRAIN.wetland.kinds, terrainColour('wetland', theme)] : [];
  return ['match', ['get', 'kind'], BUSY, t.busy, WORKS, t.works, rest.filter((k) => !greens || k !== 'zoo'), t.ground, ...green, 'rgba(0, 0, 0, 0)'];
}

/** Woods and scrub from OpenStreetMap, drawn under the BC zones: the zones win where they exist. */
export const UNDER_ZONES: TerrainClass[] = ['forest', 'treeline'];

/** Types made by nature: their edges are softened into each other. Urban stays crisp. */
export const NATURAL: TerrainClass[] = (Object.keys(TERRAIN) as TerrainClass[]).filter((c) => TERRAIN[c].natural);

/** How much lighter the light map's ground is than the dark one's: woods least, so a mountainside stays the green it is. */
const LIGHTER = 0.35, WOODS_LIGHTER = 0.2;

/** A class's colour for a theme: the dark hue as is, a lighter version of it on light. */
export function terrainColour(c: TerrainClass, theme: Theme): string {
  if (c === 'urban') return TOWN[theme].ground;
  return theme === 'dark' ? TERRAIN[c].colour : mix(TERRAIN[c].colour, '#FFFFFF', c === 'forest' || c === 'treeline' ? WOODS_LIGHTER : LIGHTER);
}

/** A MapLibre `match` on a feature's kind that gives each listed class its colour; other kinds are not matched. */
export function kindColourExpression(classes: TerrainClass[], theme: Theme): unknown[] {
  const expr: unknown[] = ['match', ['get', 'kind']];
  for (const c of classes) if (TERRAIN[c].kinds.length) expr.push(TERRAIN[c].kinds, terrainColour(c, theme));
  expr.push('rgba(0, 0, 0, 0)');
  return expr;
}
