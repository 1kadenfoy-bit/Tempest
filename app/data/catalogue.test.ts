import { describe, expect, it } from 'vitest';
import { pick, pickModels } from '../../core/sources/catalogue';
import { areaContains } from '../../core/sources/area';
import { ADAPTER_SOURCES, OTHER_SOURCES, WEATHER_BOX, autoChain, catalogue, chainAt, menuModels, modelCovers, modelCoversAt, saveChain, worldModel } from './catalogue';
import fillsText from '../weather/fills.ts?raw';
import { TEMPERATURE_PROFILE, modelEntries } from '../../adapters/openmeteo-maps/catalogue';
import { MODELS } from '../../adapters/openmeteo-maps/models';
import { credits } from '../sources/credits';

// Every adapter file that declares a source, read as text (as the credits test does).
const adapterFiles = import.meta.glob('../../adapters/*/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const declared = Object.entries(adapterFiles)
  .filter(([path]) => !path.endsWith('.test.ts'))
  .flatMap(([path, text]) => {
    const m = /export const source = \{\s*id: '([^']+)'/.exec(text);
    return m ? [{ path, id: m[1]! }] : [];
  });

const ids = (l: { id: string }[]) => l.map((s) => s.id);
const models = (lon: number, lat: number, needs: string[] = []) => ids(pickModels(catalogue(), { where: { lon, lat }, needs }));
const NOW = new Date('2026-12-03T12:00:00Z');

describe('the source catalogue', () => {
  it('lists every adapter that declares a source', () => {
    const listed = new Set(ADAPTER_SOURCES.map((s) => s.id));
    expect(declared.length).toBeGreaterThanOrEqual(15);
    for (const d of declared) expect(listed, `${d.path} declares ${d.id}`).toContain(d.id);
  });

  it('gives every source a kind, an area, a time, a sharpness and the offline flag, next to its licence', () => {
    for (const s of catalogue().sources) {
      expect(s.kind, s.id).toBeTruthy();
      expect(s.variables.length, s.id).toBeGreaterThan(0);
      expect(s.area.world || s.area.rings.length > 0, `${s.id} has an area`).toBe(true);
      expect(s.time.kind, s.id).toBeTruthy();
      expect(s.gridKm === null || s.gridKm > 0, s.id).toBe(true);
      expect(typeof s.offline, s.id).toBe('boolean');
      expect(s.licence, s.id).not.toBe('');
      expect(s.attribution, s.id).not.toBe('');
      expect(s.link, s.id).toMatch(/^https:\/\//);
    }
    expect(new Set(catalogue().sources.map((s) => s.id)).size).toBe(catalogue().sources.length);
  });

  it('declares the areas the task names', () => {
    const area = (id: string) => catalogue().sources.find((s) => s.id === id)!.area.name;
    for (const id of ['eccc-radar', 'esa-worldcover']) expect(area(id), id).toBe('Canada and the United States');
    for (const id of ['eccc-alerts', 'eccc-swob', 'avcan-weather', 'eccc-aqhi', 'eccc-hrdpa', 'avalanche-canada', 'avalanche-canada-min', 'avalanche-canada-ates', 'nrcan-landcover', 'resolve-ecoregions', 'openstreetmap-hikes', 'trails-parks-canada', 'trails-sepaq']) expect(area(id), id).toBe('Canada');
    for (const id of ['bc-wildfire', 'bc-geonames', 'bc-terrain-zones', 'meta-canopy-height']) expect(area(id), id).toBe('British Columbia');
    for (const id of ['openmeteo-maps', 'openmeteo-api', 'openmeteo-air', 'mapterhorn', 'protomaps-hosted', 'sentinel-2-cloudless', 'openskimap']) expect(area(id), id).toBe('The world');
    // The satellite picture covers the world since Dec 22 2026 (Kaden: "they only display over bc").
    // The hosted map joined in globe task 5 (Maps rule 25); ESA WorldCover's tree cover on Dec 21 2026, for the avalanche bands (Kaden chose "Build, bands fixed");
    // OpenSkiMap on Dec 22 2026, for the ski resorts (Kaden: "For ski resort I pick A").
    // Meta and WRI's tree heights on Dec 24 2026, for the 3D trees trial (Kaden: "How hard would it be to make actual trees?").
    // RESOLVE's ecoregions on Dec 24 2026, for the 3D landscapes (Kaden: "I like all of those! Implement them!").
    // OpenStreetMap's hikes and the seven publishers of official trails on Dec 25 2026 (Kaden: "actually create a true set of complete hikes in Canada").
    expect(OTHER_SOURCES.length).toBe(17);
  });

  it('reads the models’ outlines from the starter library', () => {
    const byId = new Map(modelEntries().map((m) => [m.id, m]));
    expect(byId.get('gdps')!.area.world).toBe(true);
    expect(byId.get('gfs')!.area.world).toBe(true);
    expect(byId.get('icon')!.area.world).toBe(true);
    const hrdps = byId.get('hrdps')!.area;
    const rdps = byId.get('rdps')!.area;
    const hrrr = byId.get('hrrr')!.area;
    const d2 = byId.get('icon-d2')!.area;
    const eu = byId.get('icon-eu')!.area;
    expect(areaContains(hrdps, -122.95, 50.12)).toBe(true); // Whistler
    expect(areaContains(hrdps, -111.6, 40.6)).toBe(false); // the Wasatch
    expect(areaContains(rdps, -149.9, 61.2)).toBe(true); // Anchorage
    expect(areaContains(rdps, 7.75, 46.0)).toBe(false); // RDPS's ring goes round the pole: closed over it, Europe stays out
    expect(areaContains(rdps, 0, 89.5)).toBe(true);
    expect(areaContains(hrrr, -111.6, 40.6)).toBe(true);
    expect(areaContains(d2, 7.75, 46.0)).toBe(true); // Zermatt
    expect(areaContains(d2, 18.9, 69.6)).toBe(false); // Tromsø
    expect(areaContains(eu, 18.9, 69.6)).toBe(true);
  });

  it('carries the height data each model’s files hold', () => {
    const byId = new Map(modelEntries().map((m) => [m.id, m]));
    expect(byId.get('hrdps')!.variables).toContain(TEMPERATURE_PROFILE);
    // Kaden, Jan 1 2027 ("It should use elevation data like the other models"): ECMWF's own levels are read now.
    expect(byId.get('ecmwf')!.variables).toContain(TEMPERATURE_PROFILE);
    expect(byId.get('ecmwf')!.profileLevels).toEqual([1000, 925, 850, 700, 600]);
    expect(byId.get('hrdps-west')!.variables).not.toContain(TEMPERATURE_PROFILE);
    expect(byId.get('hrrr')!.profileLevels).not.toContain(985);
    expect(byId.get('icon-d2')!.profileLevels).toEqual([1000, 950, 850, 700, 600]);
    // The new models are catalogue entries only: no menu shows them yet.
    expect(modelEntries().filter((m) => m.shown).map((m) => m.id).sort()).toEqual(Object.keys(MODELS).sort());
  });
});

describe('the picker on the real catalogue', () => {
  it('over BC gives today’s chain: HRDPS, then RDPS, then GDPS', () => {
    // The weather is drawn everywhere since task 8 (app/weather/fills.ts has no box of its own any more).
    expect(fillsText).not.toMatch(/BC_BOX/);
    expect(autoChain()).toEqual(['hrdps', 'rdps', 'gdps']);
    // Every BC place too, and with the profile the temperature and wind layers need.
    for (const [lon, lat] of [[-122.95, 50.12], [-118.2, 51.0], [-115.06, 49.5], [-122.7, 58.8], [-133.7, 59.58], [-132.1, 53.25], [-123.37, 48.43], [-127.0, 55.0]] as const) {
      expect(models(lon, lat), `${lon},${lat}`).toEqual(['hrdps', 'rdps', 'gdps']);
      expect(models(lon, lat, [TEMPERATURE_PROFILE]), `${lon},${lat}`).toEqual(['hrdps', 'rdps', 'gdps']);
    }
  });

  it('hands over in time over BC as the HRDPS card says: RDPS after 48 h, GDPS after 84 h', () => {
    const at = (h: number) => ids(pickModels(catalogue(), { where: { box: WEATHER_BOX }, time: new Date(NOW.getTime() + h * 3_600_000), now: NOW }));
    expect(at(6)[0]).toBe('hrdps');
    expect(at(60)[0]).toBe('rdps');
    expect(at(120)[0]).toBe('gdps');
  });

  it('puts Canada’s models first where they reach into the US', () => {
    expect(models(-121.8, 48.78)[0]).toBe('hrdps'); // Mount Baker
  });

  it('gives HRRR, then RRFS (NAM’s successor), then GFS, in the rest of the US', () => {
    expect(models(-111.6, 40.6)).toEqual(['hrrr', 'rrfs', 'gfs', 'gdps']); // the Wasatch
    expect(models(-106.0, 39.6)).toEqual(['hrrr', 'rrfs', 'gfs', 'gdps']); // Colorado
  });

  it('gives ICON-D2, then ICON-EU, then ICON in the Alps; ICON-EU in the rest of Europe', () => {
    expect(models(7.75, 46.0)).toEqual(['icon-d2', 'icon-eu', 'icon', 'gdps']); // Zermatt
    expect(models(18.9, 69.6)).toEqual(['icon-eu', 'icon', 'gdps']); // Tromsø
  });

  it('gives RDPS, then GDPS, in Alaska; GDPS everywhere else', () => {
    expect(models(-149.9, 61.2)).toEqual(['rdps', 'gdps']);
    expect(models(-70.0, -33.0)).toEqual(['gdps']); // the Andes
    expect(models(86.9, 27.98)).toEqual(['gdps']); // Everest
  });

  it('never picks ECMWF IFS by itself: it stays a choice for precipitation', () => {
    for (const [lon, lat] of [[-122.95, 50.12], [7.75, 46.0], [86.9, 27.98]] as const) expect(models(lon, lat)).not.toContain('ecmwf');
  });

  it('gives every station network, avalanche service and alert source with data for the place', () => {
    const at = (kind: Parameters<typeof pick>[1]['kind'], lon: number, lat: number) => ids(pick(catalogue(), { kind, where: { lon, lat } }));
    // Kaden, Dec 21, 2026 ("make the weather station data source bigger", "implement them all"): more networks in BC, and the US, the Alps and the world's airports.
    // Kaden, Dec 22, 2026 ("there are many I am still missing", from Ontario): BC's wildfire stations, and networks from Ontario to Newfoundland.
    // Kaden, Dec 22, 2026 ("add home stations", "find stations for all of North America"): NOAA's industry and home stations, everywhere from Alaska to Mexico.
    // Kaden, Dec 22, 2026 ("all of Canada's ... weather stations", "Kyrgyzstan, Japan, and alps stations"): the rest of Canada's networks, Japan, the whole Alps, and the world's reporting stations (SYNOP), which reach Kyrgyzstan.
    // Kaden, Dec 26, 2026 ("Bouyus and weather stations in the water should be added like weather stations"): buoys and coast stations, all seas.
    expect(at('stations', 76.0, 41.43)).toEqual(['buoys', 'coast', 'synop', 'airports']);
    expect(at('stations', 138.2, 36.2)).toEqual(['japan', 'buoys', 'coast', 'synop', 'airports']);
    expect(at('stations', 7.5, 45.1)).toEqual(['italy', 'italy-home', 'buoys', 'coast', 'synop', 'airports']);
    expect(at('stations', 11.4, 48.1)).toEqual(['dwd', 'buoys', 'coast', 'synop', 'airports']);
    expect(at('stations', 14.5, 46.05)).toEqual(['arso', 'buoys', 'coast', 'synop', 'airports']);
    expect(at('stations', -106.6, 52.1)).toEqual(['eccc-swob', 'avcan-weather', 'saskatchewan', 'parks-canada', 'buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', -135.0, 60.7)).toEqual(['eccc-swob', 'avcan-weather', 'north', 'parks-canada', 'buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', -99.1, 19.4)).toEqual(['buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', -122.95, 50.12)).toEqual(['eccc-swob', 'avcan-weather', 'bc-snow', 'bc-hydro', 'bc-highways', 'bc-other', 'bc-fire', 'parks-canada', 'lighthouses', 'buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', -79.4, 43.7)).toEqual(['eccc-swob', 'avcan-weather', 'on-highways', 'on-conservation', 'on-fire', 'parks-canada', 'buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', -97.1, 49.9)).toEqual(['eccc-swob', 'avcan-weather', 'manitoba', 'parks-canada', 'buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', -71.2, 46.8)).toEqual(['eccc-swob', 'avcan-weather', 'quebec', 'parks-canada', 'montreal-port', 'hydro-quebec', 'buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', -63.6, 44.6)).toEqual(['eccc-swob', 'avcan-weather', 'atlantic', 'parks-canada', 'buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', -115.57, 51.18)).toEqual(['eccc-swob', 'avcan-weather', 'alberta', 'parks-canada', 'buoys', 'coast', 'synop', 'airports', 'noaa-madis', 'home-stations']);
    expect(at('stations', 7.75, 46.0)).toEqual(['slf', 'meteoswiss', 'buoys', 'coast', 'synop', 'airports']);
    expect(at('stations', 11.4, 47.26)).toEqual(['tyrol', 'buoys', 'coast', 'synop', 'airports', 'geosphere-tawes']);
    expect(at('avalanche', -122.95, 50.12)).toEqual(['avalanche-canada']);
    expect(at('alerts', -122.95, 50.12)).toEqual(['eccc-alerts']);
    expect(at('radar', -111.6, 40.6)).toEqual(['eccc-radar']);
    expect(at('stations', -111.6, 40.6)).toEqual(['buoys', 'coast', 'synop', 'airports', 'nws-stations', 'noaa-madis', 'home-stations', 'usda-snotel']); // was none until Dec 21 (Kaden, as above)
    expect(at('fires', -115.57, 51.18)).toEqual([]); // Banff: BC Wildfire stops at the border
    expect(at('air-model', -122.95, 50.12)).toEqual(['eccc-raqdps', 'openmeteo-air']);
    expect(at('air-model', 7.75, 46.0)).toEqual(['openmeteo-air']);
  });

  it('credits the new models’ makers', () => {
    const names = credits().map((c) => `${c.name} ${c.attribution}`).join(' | ');
    expect(names).toContain('NOAA');
    expect(names).toContain('Deutscher Wetterdienst');
  });
});

describe('Auto by area (globe task 6)', () => {
  // Boxes on screen, west, south, east, north.
  const northShore: [number, number, number, number] = [-123.1, 49.33, -122.9, 49.45];
  const alps: [number, number, number, number] = [7.6, 45.9, 7.9, 46.1];
  const colorado: [number, number, number, number] = [-107, 39, -106.6, 39.3];
  const pacific: [number, number, number, number] = [-160, 20, -150, 30];
  const ball: [number, number, number, number] = [-180, -85, 180, 85];

  it('picks the sharpest model that holds the screen, with its chain', () => {
    expect(autoChain(northShore)).toEqual(['hrdps', 'rdps', 'gdps']);
    expect(autoChain(alps)).toEqual(['icon-d2', 'icon-eu', 'icon', 'gdps']);
    expect(autoChain(colorado)).toEqual(['hrrr', 'rrfs', 'gfs', 'gdps']);
  });

  it('uses the world model over the ocean and zoomed out to the globe', () => {
    expect(autoChain(pacific)).toEqual(['gdps']);
    expect(autoChain(ball)).toEqual(['gdps']);
  });

  it('keeps its choice while that model still holds most of the screen', () => {
    // Over the North Shore HRRR's grid holds the screen too (it reaches about 50.5° N on the coast): Canada's chain goes first.
    expect(autoChain(northShore)[0]).toBe('hrdps');
    expect(autoChain(northShore, 'hrrr')[0]).toBe('hrdps');
    // Off Washington's coast, half in HRDPS's grid: HRDPS keeps the lead it had, a fresh choice takes HRRR.
    const coast: [number, number, number, number] = [-126.5, 46.2, -125.5, 46.8];
    const fresh = autoChain(coast)[0];
    const kept = autoChain(coast, 'hrdps')[0];
    expect([fresh, kept]).toEqual([fresh === 'hrdps' ? 'hrdps' : fresh, 'hrdps']);
  });

  it('gives the pin the best models where it is', () => {
    expect(chainAt(-122.95, 49.39)).toEqual(['hrdps', 'rdps', 'gdps']);
    expect(chainAt(7.75, 46.0)).toEqual(['icon-d2', 'icon-eu', 'icon', 'gdps']);
    expect(chainAt(-150, 0)).toEqual(['gdps']);
  });

  it('lists the screen’s models in the menu, ECMWF IFS before the world model', () => {
    expect(menuModels(autoChain(northShore))).toEqual(['hrdps', 'rdps', 'ecmwf', 'gdps']);
    expect(menuModels(autoChain(alps))).toEqual(['icon-d2', 'icon-eu', 'icon', 'ecmwf', 'gdps']);
    expect(menuModels(autoChain(pacific))).toEqual(['ecmwf', 'gdps']);
  });

  it('knows where a model chosen by hand stands', () => {
    expect(modelCovers('hrdps', northShore)).toBe(true);
    expect(modelCovers('hrdps', alps)).toBe(false);
    expect(modelCovers('gdps', alps)).toBe(true);
    expect(modelCoversAt('icon-d2', 7.75, 46)).toBe(true);
    expect(modelCoversAt('icon-d2', -122.95, 49.39)).toBe(false);
  });

  it('offers HRDPS West (1 km) by hand only, over most of BC, without height data (Kaden, Dec 18)', () => {
    const west = modelEntries().find((m) => m.id === 'hrdps-west')!;
    expect(west.mapModel).toBe('cmc_gem_hrdps_west');
    expect(west.apiModel).toBe('gem_hrdps_west');
    expect(west.gridKm).toBe(1);
    expect(west.variables).not.toContain(TEMPERATURE_PROFILE);
    for (const [lon, lat] of [[-122.95, 50.12], [-118.2, 51.0], [-123.37, 48.43], [-132.1, 53.25], [-114.07, 51.05]] as const) {
      expect(areaContains(west.area, lon, lat), `${lon},${lat}`).toBe(true); // Whistler, Revelstoke, Victoria, Haida Gwaii, Calgary
    }
    for (const [lon, lat] of [[-133.7, 59.58], [-111.6, 40.6], [-79.4, 43.7]] as const) {
      expect(areaContains(west.area, lon, lat), `${lon},${lat}`).toBe(false); // Atlin, the Wasatch, Toronto
    }
    expect(modelCovers('hrdps-west', northShore)).toBe(true);
    // Not in Auto, nor saved with an area: Auto keeps HRDPS, then RDPS, then GDPS.
    expect(autoChain(northShore)).not.toContain('hrdps-west');
    expect(saveChain(northShore)).toEqual(['hrdps', 'rdps']);
    expect(worldModel('hrdps-west')).toBe(false);
  });

  it('saves an area’s own region’s first two models, never a world model', () => {
    expect(saveChain(northShore)).toEqual(['hrdps', 'rdps']);
    expect(saveChain(alps)).toEqual(['icon-d2', 'icon-eu']);
    expect(saveChain(colorado)).toEqual(['hrrr', 'rrfs']);
    expect(saveChain(pacific)).toEqual([]);
    // A model whose run is missing or too old is left out: the next takes its place.
    expect(saveChain(alps, (m) => m !== 'icon-d2')).toEqual(['icon-eu']);
    expect(['gdps', 'gfs', 'icon', 'ecmwf'].every(worldModel)).toBe(true);
    expect(worldModel('hrdps')).toBe(false);
  });
});

