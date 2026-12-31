// What the hikes are built from, read out of the cut OpenStreetMap files: the
// trails, the roads you may drive, the places to start and the places to walk
// to. What each way and place counts as is decided here.
import { readOsm } from './osm-pbf.mjs';

/** Kinds of way in the walking network. */
export const TRAIL = 0, TRACK = 1, ROAD = 2;

const TRAIL_HIGHWAYS = new Set(['path', 'footway', 'bridleway', 'steps', 'via_ferrata', 'cycleway', 'pedestrian']);
const CAR_ROADS = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'road']);
/** Roads that carry the public network: a road joined to none of these is cut off from it. */
const NETWORK = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const CLOSED = new Set(['no', 'private', 'military', 'permit', 'forestry', 'agricultural', 'delivery']);
const YES = new Set(['yes', 'designated', 'permissive', 'official']);
const FOREST_ROAD = /\b(FSR|F\.S\.R|Forest Service (Road|Rd)|Forestry Road|Main(line)?|Mainline Road)\b/i;
const NOT_NAMES = /^(trail|path|sentier|unnamed|unknown|hiking trail|footpath|access trail|track|service road|bike path|sidewalk|pathway|walkway|multi-?use (path|trail|pathway))$/i;

/** How a path counts for a walker, or null when it is not for walking. `cost`: a metre on it counts as this many. */
export function pathOf(t) {
  // A named trail that asks walkers for a permit is still a hike: Half Dome, Angels Landing, Mount Whitney.
  const shut = (v) => v && CLOSED.has(v) && !(v === 'permit' && t.name && t.highway !== 'track');
  if (shut(t.foot)) return null;
  if (shut(t.access) && !YES.has(t.foot)) return null;
  if (t.footway === 'sidewalk' || t.footway === 'traffic_island' || t.footway === 'access_aisle' || t.indoor === 'yes' || t.area === 'yes') return null;
  if (t['disused:highway'] || t['abandoned:highway'] || t.abandoned === 'yes') return null;
  if (t.golf || t.highway === 'steps' && t.conveying) return null;
  const h = t.highway;
  if (h === 'track') return { kind: TRACK, cost: 1.15, bike: false };
  if (!TRAIL_HIGHWAYS.has(h)) return null;
  const foot = YES.has(t.foot), sac = t.sac_scale;
  // Built for riding down: a hiker would walk against the bikes.
  if (!foot && (t['mtb:type'] === 'downhill' || t['mtb:scale:imba'] >= '3' && t.oneway === 'yes' || t.bicycle === 'designated' && t.oneway === 'yes' && (t['mtb:scale'] || t['mtb:scale:imba']))) return null;
  const bike = !foot && !sac && (t['mtb:scale:imba'] !== undefined || t['mtb:scale'] !== undefined || t['mtb:name'] !== undefined);
  const piste = !foot && !sac && t['piste:type'] && !t.name;
  if (t.snowmobile === 'designated' && !foot && !sac) return null;
  let cost = 1;
  if (bike) cost = 2.5;
  if (piste) cost = 2;
  if (h === 'cycleway' || t.bicycle === 'designated' && !foot) cost = Math.max(cost, 1.1);
  if (t.informal === 'yes') cost = Math.max(cost, 1.3);
  if (t.trail_visibility === 'bad' || t.trail_visibility === 'horrible') cost = Math.max(cost, 1.4);
  if (t.trail_visibility === 'no') cost = Math.max(cost, 1.8);
  if (sac === 'demanding_alpine_hiking' || sac === 'difficult_alpine_hiking' || h === 'via_ferrata') cost = Math.max(cost, 1.6);
  return { kind: TRAIL, cost, bike };
}

/** Whether a walker needs a permit on it, as the map says. */
export const asksPermit = (t) => t.foot === 'permit' || t.access === 'permit' && !YES.has(t.foot);

/** How hard a path is to walk, from its tags: 0 unknown, 1 path, 2 mountain path, 3 steep and exposed, 4 scrambling, 5 alpine. */
export const sacOf = (t) => (t.highway === 'via_ferrata' ? 5 : ['', 'hiking', 'mountain_hiking', 'demanding_mountain_hiking', 'alpine_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking'].indexOf(t.sac_scale ?? '') > 4 ? 5 : Math.max(0, ['', 'hiking', 'mountain_hiking', 'demanding_mountain_hiking', 'alpine_hiking'].indexOf(t.sac_scale ?? '')));

/** A road the public may drive: { rough } for a forest road, { closed } for one gated to cars that people walk, null for a private one or a driveway. */
export function roadOf(t) {
  if (!CAR_ROADS.has(t.highway)) return null;
  // Closed to cars but not to the bus that takes hikers there (Moraine Lake Road).
  if (t.highway !== 'service' && t.foot && YES.has(t.foot) && (YES.has(t.bus) || YES.has(t.psv))) return { rough: false, service: false, network: false, bus: true };
  const shut = CLOSED.has(t.motor_vehicle) || CLOSED.has(t.vehicle) || CLOSED.has(t.motorcar);
  if (t.access && CLOSED.has(t.access) && !YES.has(t.motor_vehicle) || shut) return YES.has(t.foot) || shut && !CLOSED.has(t.access) && !CLOSED.has(t.foot) && t.service !== 'driveway' ? { closed: true } : null;
  if (t.service === 'driveway' || t.service === 'emergency_access' || t.golf_cart === 'designated') return null;
  if (t.ice_road === 'yes' || t.winter_road === 'yes') return null;
  return { rough: t['4wd_only'] === 'yes' || FOREST_ROAD.test(t.name ?? '') || ['bad', 'very_bad', 'horrible', 'very_horrible', 'impassable'].includes(t.smoothness), service: t.highway === 'service', network: NETWORK.has(t.highway) };
}

const clean = (s) => { const n = String(s ?? '').replace(/\s+/g, ' ').trim(); return n.length > 1 && n.length < 90 && !NOT_NAMES.test(n) ? n : ''; };
/** A name in English where the map has one, else as signed. */
export const nameOf = (t) => clean(t['name:en']) || clean(t.name) || clean(t.official_name);

/** What a place is to a hiker: a kind of destination, or ''. */
export function placeOf(t) {
  if (t.natural === 'peak' || t.natural === 'volcano') return 'peak';
  if (t.waterway === 'waterfall' || t.natural === 'waterfall') return 'waterfall';
  if (t.tourism === 'alpine_hut' || t.tourism === 'wilderness_hut' || t.amenity === 'shelter' && ['basic_hut', 'lean_to', 'weather_shelter'].includes(t.shelter_type)) return 'hut';
  if (t.tourism === 'camp_site') return 'camp';
  if (t.tourism === 'viewpoint') return 'viewpoint';
  if (t.natural === 'saddle' || t.mountain_pass === 'yes') return 'pass';
  if (t.natural === 'beach') return 'beach';
  if (t.natural === 'glacier') return 'glacier';
  if (t.natural === 'hot_spring' || t.natural === 'cave_entrance' || t.natural === 'arch' || t.natural === 'cape') return 'sight';
  if (t.man_made === 'lighthouse' || t.man_made === 'tower' && t['tower:type'] === 'observation') return 'sight';
  return '';
}

/** Growable numbers, for tens of millions of nodes. */
class Numbers {
  constructor(Type) { this.Type = Type; this.a = new Type(1 << 20); this.n = 0; }
  push(v) { if (this.n === this.a.length) { const b = new this.Type(this.n * 2); b.set(this.a); this.a = b; } this.a[this.n++] = v; }
  done() { return this.a.subarray(0, this.n); }
}

/**
 * Reads the files. `box` keeps only what lies in [west, south, east, north].
 * Nodes are numbered in the order of their OpenStreetMap ids across the files,
 * so a trail and a road that share a node share its number.
 */
export function readSource(dir, box, log = () => {}) {
  const inBox = box ? (lat, lon) => lon >= box[0] * 1e7 && lon <= box[2] * 1e7 && lat >= box[1] * 1e7 && lat <= box[3] * 1e7 : () => true;
  const parts = {};
  const tagged = [];
  for (const f of ['trails', 'roads', 'lakes']) {
    const id = new Numbers(Float64Array), lat = new Numbers(Int32Array), lon = new Numbers(Int32Array);
    const ways = [], rels = [];
    readOsm(`${dir}/${f}.osm.pbf`, {
      node(i, la, lo, tags) {
        if (!inBox(la, lo)) return;
        id.push(i); lat.push(la); lon.push(lo);
        if (tags && f !== 'roads') tagged.push({ id: i, tags });
      },
      way(i, refs, tags) { if (f === 'roads' && !roadOf(tags)) return; ways.push({ id: i, refs, tags }); },
      relation(i, members, tags) { if (f !== 'roads') rels.push({ id: i, members, tags }); },
    });
    parts[f] = { id: id.done(), lat: lat.done(), lon: lon.done(), ways, rels };
    log(`${f}: ${id.n} nodes, ${ways.length} ways, ${rels.length} relations`);
  }
  // One list of nodes: the three sorted lists merged.
  const L = Object.values(parts), at = L.map(() => 0);
  const id = new Numbers(Float64Array), lat = new Numbers(Int32Array), lon = new Numbers(Int32Array);
  for (;;) {
    let best = Infinity, from = -1;
    for (let k = 0; k < L.length; k++) if (at[k] < L[k].id.length && L[k].id[at[k]] < best) { best = L[k].id[at[k]]; from = k; }
    if (from < 0) break;
    id.push(best); lat.push(L[from].lat[at[from]]); lon.push(L[from].lon[at[from]]);
    for (let k = 0; k < L.length; k++) if (at[k] < L[k].id.length && L[k].id[at[k]] === best) at[k]++;
  }
  const ids = id.done();
  const find = (v) => {
    let a = 0, b = ids.length - 1;
    while (a <= b) { const m = (a + b) >> 1; if (ids[m] < v) a = m + 1; else if (ids[m] > v) b = m - 1; else return m; }
    return -1;
  };
  const place = (w) => { const n = []; for (const r of w.refs) { const i = find(r); if (i >= 0) n.push(i); else if (n.length > 1) break; else n.length = 0; } return n; };
  for (const f of Object.keys(parts)) {
    for (const w of parts[f].ways) { w.nodes = Int32Array.from(place(w)); w.refs = null; }
    parts[f].ways = parts[f].ways.filter((w) => w.nodes.length > 0);
    delete parts[f].id; delete parts[f].lat; delete parts[f].lon;
  }
  for (const t of tagged) t.node = find(t.id);
  return { lat: lat.done(), lon: lon.done(), parts, tagged };
}
