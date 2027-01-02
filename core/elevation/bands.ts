// Elevation bands (valley, mid-mountain, alpine), per region. A PROPOSAL for
// Kaden (M5), labelled approximate in the app until he agrees.
//
// Rule: alpine starts at the region's typical treeline; the valley band ends
// 800 m below it; mid-mountain is between. Treeline heights are rounded
// typical values for each part of BC (Avalanche Canada's forecasts use the
// same three bands without fixed heights). On the North Shore this gives the
// v8 screens' figures: valley below 600 m, alpine above 1,400 m. The US has its
// own treeline (Dec 31, 2026), by latitude; its east still goes by the Rockies'.

export interface Bands {
  region: string;
  /** Top of the valley band (m). */
  valleyTop: number;
  /** Bottom of the alpine band, the treeline (m). */
  alpineBottom: number;
  approximate: true;
}

interface Region { name: string; treeline: number; test: (lat: number, lon: number) => boolean }

/** First match wins. Boundaries are rough lines, good enough for an approximate band. */
const REGIONS: Region[] = [
  { name: 'Northern BC', treeline: 1300, test: (lat) => lat >= 54.5 },
  { name: 'Rockies', treeline: 2200, test: (_lat, lon) => lon >= -116.5 },
  { name: 'Columbia Mountains', treeline: 1950, test: (_lat, lon) => lon >= -120.5 },
  { name: 'Coast inland', treeline: 1800, test: (_lat, lon) => lon >= -122.5 },
  { name: 'Sea to Sky', treeline: 1650, test: (lat) => lat >= 49.85 },
  { name: 'South Coast', treeline: 1400, test: () => true },
];

export const VALLEY_BELOW_TREELINE = 800;

const between = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
/**
 * The treeline in the US (m), which climbs toward the south: rounded typical heights. The Cascades some 1,900 at Rainier
 * and 2,100 at Hood, the Sierra 3,200, the Rockies 2,500 in Montana, 3,000 in Wyoming and 3,500 in Colorado; Alaska 1,000
 * falling to 600 in the Brooks Range; Hawaii 2,800. In the east 1,450 on Mount Washington and some 1,250 on Katahdin;
 * the south's mountains stay under theirs. Null in Canada.
 */
export function usTreeline(lat: number, lon: number): number | null {
  if (lat < 23) return 2800;
  if (lon < -141) return between(1050 - (lat - 60) * 50, 600, 1050);
  if (lat >= 49) return null;
  if (lon > -100) return lat < 45.01 || (lon > -71.1 && lon < -67.8 && lat < 47.5) ? between(1450 + (44.3 - lat) * 130, 1050, 3000) : null;
  const coast = between(1700 + (48.5 - lat) * 136, 1650, 3300), rockies = between(2450 + (47.5 - lat) * 125, 2250, 3650), east = between((lon + 119) / 6, 0, 1);
  return coast + (rockies - coast) * east;
}

export function bandsAt(lat: number, lon: number): Bands {
  const us = usTreeline(lat, lon);
  if (us !== null) { const treeline = Math.round(us / 50) * 50; return { region: 'United States', valleyTop: Math.max(treeline / 2, treeline - VALLEY_BELOW_TREELINE), alpineBottom: treeline, approximate: true }; }
  const r = REGIONS.find((x) => x.test(lat, lon))!;
  return { region: r.name, valleyTop: r.treeline - VALLEY_BELOW_TREELINE, alpineBottom: r.treeline, approximate: true };
}

/** The real lowest and highest ground around a place (m). */
export interface GroundRange { low: number; high: number }

/**
 * The ground around a place where it has no mountains: nothing near it reaches the region's treeline, so the bands'
 * typical heights are not there. Null among mountains, or while the ground is not known.
 */
export const flatGround = (b: Bands, ground: GroundRange | null): GroundRange | null => (ground && ground.high < b.alpineBottom ? ground : null);

export type BandName = 'Valley' | 'Mid' | 'Alpine';

export function bandOf(b: Bands, elevation: number): BandName {
  return elevation < b.valleyTop ? 'Valley' : elevation >= b.alpineBottom ? 'Alpine' : 'Mid';
}

/** A height that stands for each band in tables: its middle (alpine: 300 m above treeline). */
export function bandHeight(b: Bands, band: BandName): number {
  if (band === 'Valley') return Math.round(b.valleyTop / 2);
  if (band === 'Alpine') return b.alpineBottom + 300;
  return Math.round((b.valleyTop + b.alpineBottom) / 2);
}
