// Picking a trail from the map (Routes layer): the trail under a tap, joined up
// from the base map's pieces, and the named places near it. Reads only what the
// map has drawn, so it works offline on a saved area too. A trail that runs
// past the base map's detail pieces is joined as far as they reach.
import type { FilterSpecification, Map as MapLibreMap, MapGeoJSONFeature } from 'maplibre-gl';
import { joinTrail, type LngLat } from '../../core/routes/join';
import type { Place } from '../../core/routes/route';
import { L } from '../map/layer-ids';

/** The base map's trail lines that can be picked. */
const TRAIL_LAYERS = [L.trails, L.tracks, L.trailsBase];
/** How near a tap must be to a trail, in screen pixels. */
const TAP_PX = 16;

export interface Trail { name: string; line: LngLat[]; /** Named places seen on the way, for the key points. */ places: Place[] }

function linesOf(g: GeoJSON.Geometry): LngLat[][] {
  if (g.type === 'LineString') return [g.coordinates as LngLat[]];
  if (g.type === 'MultiLineString') return g.coordinates as LngLat[][];
  return [];
}

/** Path features only: the base map's road layer also holds roads. */
const isPath = (f: MapGeoJSONFeature) => f.properties?.kind === 'path';

/**
 * The base map names its trails only in its zoom 14 pieces, which the map reads
 * from map zoom 14.5 (its pieces are 512 px): a trail is picked and followed at this zoom.
 */
export const NAMES_ZOOM = 14.6;
/** The most moves along a long trail before it is taken as far as it reached. */
const MAX_MOVES = 8;

/** The trail feature nearest a point on screen, or null. */
function nearestTrail(map: MapLibreMap, point: { x: number; y: number }, radius = TAP_PX): MapGeoJSONFeature | null {
  const layers = TRAIL_LAYERS.filter((id) => map.getLayer(id));
  if (!layers.length) return null;
  const box: [[number, number], [number, number]] = [[point.x - radius, point.y - radius], [point.x + radius, point.y + radius]];
  const hits = map.queryRenderedFeatures(box, { layers }).filter(isPath);
  // A named trail under the finger wins over an unnamed stretch beside it (a bridge, a shortcut).
  const named = hits.filter((f) => typeof f.properties?.name === 'string' && f.properties.name);
  let best: { f: MapGeoJSONFeature; d: number } | null = null;
  for (const f of named.length ? named : hits) {
    for (const line of linesOf(f.geometry)) {
      for (const c of line) {
        const p = map.project(c);
        const d = Math.hypot(p.x - point.x, p.y - point.y);
        if (!best || d < best.d) best = { f, d };
      }
    }
  }
  return best?.f ?? null;
}

/** Is there a trail under a tap? (Cheap: what is drawn there.) */
export const trailUnder = (map: MapLibreMap, point: { x: number; y: number }): boolean => nearestTrail(map, point) !== null;

/** Move the map and wait until it has drawn there (or a few seconds pass). */
function moveTo(map: MapLibreMap, center: LngLat, zoom: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); resolve(); };
    const settled = () => map.once('idle', done);
    const timer = setTimeout(() => { map.off('moveend', settled); map.off('idle', done); resolve(); }, 8000);
    // Drawn there: the move ends, then the map is idle with the new pieces loaded.
    map.once('moveend', settled);
    map.easeTo({ center, zoom, duration: 400 });
  });
}

/**
 * The trail under a tap, joined from end to end. The base map names trails only
 * from zoom 14, so the map zooms in there first, and a long trail is followed:
 * the map moves to each end that runs off the screen and joins on what it finds,
 * until both ends are on screen (at most a few moves). A trail with no name is
 * the stretch under the tap. Null when there is no trail there.
 */
export async function followTrail(map: MapLibreMap, near: LngLat, onName: (name: string) => void): Promise<Trail | null> {
  // The tap is kept as a place on the ground: the map can shift on screen meanwhile (the card's size sets its padding).
  const at = map.project(near);
  let hit = nearestTrail(map, { x: at.x, y: at.y });
  if (!hit) return null;
  if (map.getZoom() < NAMES_ZOOM - 0.01) {
    // Zoomed in, the trail's finer line can lie a little beside the tap: the same ground distance is looked over.
    const grow = 2 ** (NAMES_ZOOM - map.getZoom());
    await moveTo(map, near, NAMES_ZOOM);
    const p = map.project(near);
    hit = nearestTrail(map, { x: p.x, y: p.y }, TAP_PX * grow) ?? hit;
  }
  const name = typeof hit.properties?.name === 'string' ? hit.properties.name : '';
  const places: Place[] = placesIn(map);
  if (!name) {
    const line = joinTrail(linesOf(hit.geometry), near);
    return line.length > 1 ? { name: 'Unnamed trail', line, places } : null;
  }
  onName(name);
  const filter: FilterSpecification = ['all', ['==', ['get', 'kind'], 'path'], ['==', ['get', 'name'], name]];
  const pieces: LngLat[][] = [];
  const gather = () => {
    for (const f of map.querySourceFeatures('protomaps', { sourceLayer: 'roads', filter })) pieces.push(...linesOf(f.geometry));
    places.push(...placesIn(map));
  };
  gather();
  let line = joinTrail(pieces, near);
  const tried: LngLat[] = [];
  for (let move = 0; move < MAX_MOVES && line.length > 1; move++) {
    // An end off the screen (or near its edge) that has not been visited: go there and look again.
    const { width, height } = map.getCanvas().getBoundingClientRect();
    const off = (c: LngLat) => { const p = map.project(c); return p.x < 24 || p.y < 24 || p.x > width - 24 || p.y > height - 24; };
    const ends = [line[0]!, line[line.length - 1]!];
    const next = ends.find((c) => off(c) && !tried.some((t) => Math.abs(t[0] - c[0]) < 1e-4 && Math.abs(t[1] - c[1]) < 1e-4));
    if (!next) break;
    tried.push(next);
    await moveTo(map, next, Math.max(NAMES_ZOOM, map.getZoom()));
    gather();
    line = joinTrail(pieces, near);
  }
  return line.length > 1 ? { name, line, places } : null;
}

const HUT_KINDS = ['alpine_hut', 'wilderness_hut', 'shelter', 'hut'];
/** Water sources the map marks (mostly at its finest zoom), named or not. */
const WATER_KINDS: Record<string, string> = { drinking_water: 'Drinking water', spring: 'Spring', water_point: 'Water' };

/** Named peaks, huts, campsites, trailheads and lakes the map has drawn now. */
export function placesIn(map: MapLibreMap): Place[] {
  const out: Place[] = [];
  for (const f of map.querySourceFeatures('protomaps', { sourceLayer: 'pois' })) {
    const kind = f.properties?.kind;
    if (f.geometry.type !== 'Point') continue;
    const water = WATER_KINDS[String(kind)];
    if (water) {
      const n = f.properties?.name;
      out.push({ name: typeof n === 'string' && n ? n : water, kind: 'water', lng: f.geometry.coordinates[0]!, lat: f.geometry.coordinates[1]! });
      continue;
    }
    const name = f.properties?.name;
    if (typeof name !== 'string' || !name) continue;
    const k: Place['kind'] | null = kind === 'peak' ? 'peak' : HUT_KINDS.includes(kind) ? 'hut' : kind === 'camp_site' ? 'camp'
      : kind === 'parking' && /trailhead/i.test(name) ? 'trailhead' : null;
    if (k) out.push({ name, kind: k, lng: f.geometry.coordinates[0]!, lat: f.geometry.coordinates[1]! });
  }
  // Lakes and ponds: the base map names them at a point in the middle.
  for (const f of map.querySourceFeatures('protomaps', { sourceLayer: 'water' })) {
    const name = f.properties?.name;
    if (typeof name !== 'string' || !name || f.geometry.type !== 'Point') continue;
    out.push({ name, kind: 'lake', lng: f.geometry.coordinates[0]!, lat: f.geometry.coordinates[1]! });
  }
  return out;
}

/** Streams and rivers the map has drawn now, as lines, for the crossings on a route. */
export function streamsIn(map: MapLibreMap): { name: string; line: LngLat[] }[] {
  const out: { name: string; line: LngLat[] }[] = [];
  for (const f of map.querySourceFeatures('protomaps', { sourceLayer: 'water', filter: ['in', ['get', 'kind'], ['literal', ['stream', 'river']]] })) {
    const name = typeof f.properties?.name === 'string' ? f.properties.name : '';
    for (const line of linesOf(f.geometry)) out.push({ name, line });
  }
  return out;
}
