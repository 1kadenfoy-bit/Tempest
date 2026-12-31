// Works out the hikes from the trails: every one starts where you can get to by
// car (or boat), goes to a named place, round a loop, or along a named trail to
// its end, and follows mapped trails all the way (docs/sections/maps.md, "The hikes").
import { buildGraph, endOf, gap, lengthOf, other, search, wayFrom } from './graph.mjs';
import { asksPermit, nameOf, pathOf, placeOf, roadOf, sacOf, ROAD, TRACK, TRAIL } from './source.mjs';

/** Walking less than this one way is a stop beside the road, not a hike. */
export const MIN_WAY_M = 500;
/** To a waterfall or a viewpoint a shorter walk is one people look for. */
const SHORT = { viewpoint: 300, waterfall: 300, sight: 300 };
/** The longest way to one place: beyond it is a traverse, which a named trail or marked route covers. */
export const MAX_WAY_M = 32_000;
/** A marked route or trail longer than this is walked over weeks. */
export const MAX_TRAIL_M = 130_000;
const KNOWN_STARTS = [{ name: "Lake O'Hara bus", at: [-116.3373, 51.3563] }];
const CELL = 30_000; // node grid, degrees × 10⁷: about 330 m

/** Nodes by grid cell. */
export class Near {
  constructor(lat, lon, nodes) {
    this.lat = lat; this.lon = lon; this.cells = new Map();
    for (const n of nodes) { const k = this.key(lat[n], lon[n]); const l = this.cells.get(k); if (l) l.push(n); else this.cells.set(k, [n]); }
  }
  key(la, lo) { return Math.floor(la / CELL) * 200_000 + Math.floor(lo / CELL); }
  /** Every node within `m` metres, [node, metres], nearest first. */
  within(la, lo, m) {
    const out = [], ry = Math.ceil(m * 90 / CELL), rx = Math.ceil(m * 90 / Math.max(0.1, Math.cos(la / 1e7 * Math.PI / 180)) / CELL);
    const cy = Math.floor(la / CELL), cx = Math.floor(lo / CELL);
    for (let y = cy - ry; y <= cy + ry; y++) for (let x = cx - rx; x <= cx + rx; x++) {
      for (const n of this.cells.get(y * 200_000 + x) ?? []) { const d = gap(la, lo, this.lat[n], this.lon[n]); if (d <= m) out.push([n, d]); }
    }
    return out.sort((p, q) => p[1] - q[1]);
  }
  any(la, lo, m) { return this.within(la, lo, m).length > 0; }
}

const centre = (S, nodes) => { let a = 0, b = 0; for (const n of nodes) { a += S.lat[n]; b += S.lon[n]; } return [Math.round(a / nodes.length), Math.round(b / nodes.length)]; };
export const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
/** A name's own words, without those every trail has: "Garibaldi Lake Trail" and "Garibaldi Lake" are one. */
export const core = (s) => fold(s).replace(/\b(the|trail|trails|hike|route|hiking|path|loop|sentier|du|de|des|la|le|les|mount|mt|mont|lac|lake|to|summit)\b/g, ' ').replace(/\s+/g, ' ').trim() || fold(s);

/** A wide track that is known as a trail, and one known as a road. */
const WALKED = /\b(trail|sentier|path|walk|loop|hike|greenway|promenade|piste|route)\b/i;
const DRIVEN = /\b(road|rd|fsr|forest service|main(line)?|branch|spur|logging|snowmobile|motoneige|atv|quad|chemin|highway)\b/i;
/** Trails named for something else than walking. */
const NOT_ON_FOOT = /\b(snowmobile|sled|motoneige|vtt|atv|quad|downhill|ski|nordic|motocross|dirt ?bike)\b/i;
const CLOSED_WALK = new Set(['no', 'private']);

export function makeHikes(S, official = [], log = () => {}) {
  const { parts, tagged } = S;
  const trails = parts.trails, areas = [];

  // 1. The trails, and which nodes they touch.
  const walk = [];
  const lifts = [], ferries = [];
  for (const w of trails.ways) {
    const t = w.tags;
    if (t.aerialway) { lifts.push(w); continue; }
    if (t.route === 'ferry') { ferries.push(w); continue; }
    const p = t.highway ? pathOf(t) : null;
    if (p && w.nodes.length > 1) walk.push({ nodes: w.nodes, id: w.id, name: p.bike ? '' : nameOf(t), kind: p.kind, cost: p.cost, bike: p.bike, sac: sacOf(t), faint: ['bad', 'horrible', 'no'].includes(t.trail_visibility), dog: t.dog, surface: t.surface, wheel: t.wheelchair, highway: t.highway, tags: t });
    else if (!t.highway && w.nodes.length > 0) areas.push(w);
  }
  const added = addOfficial(S, walk, official);
  const { lat, lon } = S;
  if (official.length) log(`${official.length} official trails: ${added.ways} stretches the map does not have, ${Math.round(added.m / 1000)} km`);
  const onTrail = new Uint8Array(lat.length);
  for (const w of walk) for (const n of w.nodes) onTrail[n] = 1;
  const trailEnd = new Uint8Array(lat.length);
  for (const w of walk) trailEnd[w.nodes[0]] = trailEnd[w.nodes[w.nodes.length - 1]] = 1;
  const trailNodes = [];
  for (let i = 0; i < onTrail.length; i++) if (onTrail[i]) trailNodes.push(i);
  const nearTrail = new Near(lat, lon, trailNodes);
  log(`${walk.length} walking ways`);

  // 2. The roads a car can reach: joined, through roads open to all, to a road of the public network.
  const up = new Int32Array(lat.length).map((_, i) => i);
  const root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const all = parts.roads.ways.map((w) => ({ id: w.id, nodes: w.nodes, tags: w.tags, ...roadOf(w.tags) }));
  const roads = all.filter((w) => !w.closed);
  for (const w of roads) for (let i = 1; i < w.nodes.length; i++) up[root(w.nodes[i])] = root(w.nodes[0]);
  const open = new Set(), size = new Map();
  for (const w of roads) { const r = root(w.nodes[0]); size.set(r, (size.get(r) ?? 0) + w.nodes.length); if (w.network) open.add(r); }
  // An island's roads may hold no main road of their own; a ferry and a few dozen roads make it a place you can get to.
  for (const f of ferries) for (const n of [f.nodes[0], f.nodes[f.nodes.length - 1]]) if ((size.get(root(n)) ?? 0) > 300) open.add(root(n));
  // A car park's own lanes are now and then not joined to the road beside them on the map.
  const openNodes = [];
  for (const w of roads) if (open.has(root(w.nodes[0]))) for (const n of w.nodes) openNodes.push(n);
  const nearOpen = new Near(lat, lon, openNodes);
  for (const w of roads) { const r = root(w.nodes[0]); if (!open.has(r) && size.get(r) < 80 && [w.nodes[0], w.nodes[w.nodes.length - 1]].some((n) => nearOpen.any(lat[n], lon[n], 40))) open.add(r); }
  const reached = roads.filter((w) => open.has(root(w.nodes[0])));
  const byBus = new Uint8Array(lat.length);
  for (const w of reached) if (w.bus) for (const n of w.nodes) byBus[n] = 1;
  const roadAt = new Uint8Array(lat.length); // 1 a service road, 2 a forest road, 3 an ordinary road
  for (const w of reached) { const c = w.service ? 1 : w.rough ? 2 : 3; for (const n of w.nodes) if (roadAt[n] < c) roadAt[n] = c; }
  const roadNodes = [];
  for (let i = 0; i < roadAt.length; i++) if (roadAt[i]) roadNodes.push(i);
  const nearRoad = new Near(lat, lon, roadNodes);
  log(`${reached.length} of ${roads.length} road ways can be driven to`);
  // A road no car can reach (gated, or up on a plateau served by a lift) is walked like a track.
  for (const w of [...all.filter((x) => x.closed), ...roads.filter((x) => !open.has(root(x.nodes[0])))]) {
    if (w.nodes.length < 2 || CLOSED_WALK.has(w.tags.foot)) continue;
    let near = false;
    for (const n of w.nodes) if (onTrail[n]) { near = true; break; }
    if (near) walk.push({ nodes: w.nodes, id: w.id, name: '', road: nameOf(w.tags), kind: TRACK, gated: true, cost: 1.15, bike: false, sac: 0, faint: false, dog: w.tags.dog, surface: w.tags.surface, highway: w.tags.highway, tags: {} });
  }
  // Roads close to trails join the walking network: a trail often goes on across a road or along it a little.
  for (const w of reached) {
    let near = false;
    for (let i = 0; i < w.nodes.length && !near; i += 1) near = onTrail[w.nodes[i]] === 1;
    if (!near) for (let i = 0; i < w.nodes.length && !near; i += 6) near = nearTrail.any(lat[w.nodes[i]], lon[w.nodes[i]], 250);
    if (near && !w.tags.highway.startsWith('motorway')) walk.push({ nodes: w.nodes, id: w.id, name: '', road: nameOf(w.tags) || w.tags.ref || '', kind: ROAD, cost: w.network ? 2.2 : 1.7, sac: 0, highway: w.tags.highway, rough: w.rough, tags: {} });
  }
  // A path's end that stops a few steps from another path or road goes on to it.
  const uses = new Uint8Array(lat.length), walkNodes = [];
  for (const w of walk) for (const n of w.nodes) { if (!uses[n]) walkNodes.push(n); if (uses[n] < 9) uses[n]++; }
  const nearWalk = new Near(lat, lon, walkNodes);
  let joined = 0;
  for (let k = walk.length - 1; k >= 0; k--) {
    const w = walk[k];
    if (w.kind === ROAD) continue;
    for (const n of [w.nodes[0], w.nodes[w.nodes.length - 1]]) {
      if (uses[n] > 1) continue;
      const own = new Set(w.nodes), hit = nearWalk.within(lat[n], lon[n], 25).find(([x]) => !own.has(x));
      if (hit) { walk.push({ nodes: Int32Array.from([n, hit[0]]), id: 0, name: '', kind: w.kind, cost: 1.5, bike: false, sac: 0, faint: false, highway: w.highway, tags: {} }); uses[n]++; joined++; }
    }
  }
  log(`${joined} small gaps closed`);
  const onWalk = new Uint8Array(lat.length);
  for (const w of walk) for (const n of w.nodes) onWalk[n] = 1;

  // 3. Where a hike can start.
  const spots = tagged.filter((t) => t.node >= 0).map((t) => ({ tags: t.tags, la: lat[t.node], lo: lon[t.node], nodes: null }));
  for (const w of areas) { const [la, lo] = centre(S, w.nodes); spots.push({ tags: w.tags, la, lo, nodes: w.nodes }); }
  const wayById = new Map(trails.ways.map((w) => [w.id, w]));
  for (const r of trails.rels) {
    if (r.tags.type !== 'multipolygon') continue;
    const ns = r.members.filter((m) => m.type === 'way' && wayById.has(m.ref)).flatMap((m) => [...wayById.get(m.ref).nodes]);
    if (ns.length) { const [la, lo] = centre(S, ns); spots.push({ tags: r.tags, la, lo, nodes: ns }); }
  }
  /** start: { node, kind, name, add }. `add`: the metres it counts as extra, so a real trailhead wins over a mere road crossing. */
  const starts = new Map();
  const start = (node, kind, name, add, rough) => { const s = starts.get(node); if (!s || add < s.add || add === s.add && !s.name && name) starts.set(node, { node, kind, name: name || s?.name || '', add, rough }); };
  let far = 0;
  for (const p of spots) {
    const t = p.tags;
    const head = t.highway === 'trailhead' || t.information === 'trailhead';
    const park = t.amenity === 'parking' && !(t.access && ['private', 'no', 'permit', 'residents', 'employees'].includes(t.access)) && !['underground', 'multi-storey', 'rooftop', 'street_side', 'lane'].includes(t.parking);
    const dock = t.amenity === 'ferry_terminal';
    // A stop of the bus to a road closed to cars.
    if (t.highway === 'bus_stop') {
      const road = nearRoad.within(p.la, p.lo, 150).find(([n]) => byBus[n]), hit = road && nearTrail.within(p.la, p.lo, 400)[0];
      if (hit) start(hit[0], 'bus', nameOf(t), 0, false);
      if (hit) for (const [x] of nearTrail.within(p.la, p.lo, 200)) if (trailEnd[x]) start(x, 'bus', nameOf(t), 0, false);
      if (road && onWalk[road[0]]) start(road[0], 'bus', nameOf(t), 0, false);
      continue;
    }
    if (!head && !park && !dock) continue;
    const ring = p.nodes ?? [];
    const road = nearRoad.within(p.la, p.lo, head ? 250 : 120)[0] ?? (ring.length ? nearRoad.within(lat[ring[0]], lon[ring[0]], 80)[0] : undefined);
    if (!road && !dock) { far++; continue; }
    const rough = road ? roadAt[road[0]] === 2 : false;
    const name = nameOf(t), kind = road && byBus[road[0]] ? 'bus' : head ? 'trailhead' : park ? 'parking' : 'ferry';
    // Every way out of it: the nearest trail, and the road it stands on.
    let hit = nearTrail.within(p.la, p.lo, head ? 150 : 200)[0];
    for (const n of ring) if (onTrail[n]) hit = [n, 0];
    if (!hit || hit[1] > 40) for (let i = 0; i < ring.length; i += 2) { const x = nearTrail.within(lat[ring[i]], lon[ring[i]], 60)[0]; if (x && (!hit || x[1] < hit[1])) hit = x; }
    if (hit) start(hit[0], kind, name, hit[1] > 90 ? Math.round(hit[1]) : 0, rough);
    // A car park often has several trails leaving it, not all joined to it on the map.
    for (const [n] of nearTrail.within(p.la, p.lo, 60)) if (trailEnd[n]) start(n, kind, name, 0, rough);
    for (let i = 0; i < ring.length; i += 2) for (const [n] of nearTrail.within(lat[ring[i]], lon[ring[i]], 40)) if (trailEnd[n]) start(n, kind, name, 0, rough);
    if (road && onWalk[road[0]]) start(road[0], kind, name, 0, rough);
  }
  // Where a park's bus takes hikers, and a map has nothing to say so.
  for (const k of KNOWN_STARTS) { const hit = nearTrail.within(k.at[1] * 1e7, k.at[0] * 1e7, 300)[0]; if (hit) start(hit[0], 'bus', k.name, 0, false); }
  // Where a boat lands you.
  const byRoad = new Near(lat, lon, starts.keys());
  for (const f of ferries) for (const n of [f.nodes[0], f.nodes[f.nodes.length - 1]]) {
    const hit = nearTrail.within(lat[n], lon[n], 250)[0];
    if (hit && !starts.has(hit[0]) && !byRoad.any(lat[n], lon[n], 500)) start(hit[0], 'ferry', nameOf(f.tags), 0, false);
  }
  // A trail that leaves a public road where no car park is mapped.
  const parked = new Near(lat, lon, starts.keys());
  const crossing = [];
  for (const n of trailNodes) if (roadAt[n] >= 2 && !starts.has(n) && !parked.any(lat[n], lon[n], 120)) crossing.push(n);
  const roadName = new Map();
  for (const w of reached) { const nm = nameOf(w.tags); if (nm) for (const n of w.nodes) if (onTrail[n]) roadName.set(n, nm); }
  for (const n of crossing) start(n, byBus[n] ? 'bus' : 'road', roadName.get(n) ?? '', roadAt[n] === 2 ? 2500 : 900, roadAt[n] === 2);
  // The top of a gondola: a start of its own, beside the way up from the road.
  const based = new Near(lat, lon, starts.keys());
  for (const w of lifts) {
    if (!['gondola', 'cable_car', 'mixed_lift'].includes(w.tags.aerialway)) continue;
    for (const n of [w.nodes[0], w.nodes[w.nodes.length - 1]]) {
      const hit = nearTrail.within(lat[n], lon[n], 200)[0];
      if (!hit || based.any(lat[n], lon[n], 400)) continue;
      start(hit[0], 'lift', nameOf(w.tags), 0, false);
      for (const [x] of nearTrail.within(lat[n], lon[n], 150)) if (trailEnd[x]) start(x, 'lift', nameOf(w.tags), 0, false);
    }
  }
  log(`${starts.size} starts (${[...starts.values()].filter((s) => s.kind === 'trailhead').length} trailheads, ${[...starts.values()].filter((s) => s.kind === 'parking').length} car parks, ${crossing.length} road crossings); ${far} car parks and trailheads left out, no road to them`);

  // 4. Where hikes go.
  const goals = [];
  const goal = (g) => { if (g.nodes.length) goals.push(g); };
  const REACH = { peak: 130, waterfall: 120, hut: 120, camp: 100, viewpoint: 60, pass: 100, beach: 60, glacier: 120, sight: 80 };
  for (const p of spots) {
    const kind = placeOf(p.tags), name = nameOf(p.tags);
    if (!kind || !name) continue;
    if (kind === 'camp' && nearRoad.any(p.la, p.lo, 400)) continue;
    let nodes = nearTrail.within(p.la, p.lo, REACH[kind]).slice(0, 1).map((x) => x[0]);
    if (!nodes.length && p.nodes && ['beach', 'glacier', 'camp'].includes(kind)) nodes = shoreNodes(p.nodes, 40);
    goal({ name, kind, la: p.la, lo: p.lo, nodes, ele: parseFloat(p.tags.ele) || null });
  }
  function shoreNodes(ring, m) {
    const out = new Set();
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(gap(lat[a], lon[a], lat[b], lon[b]) / 60));
      if (n > 200) continue;
      for (let k = 0; k < n; k++) for (const [x] of nearTrail.within(lat[a] + (lat[b] - lat[a]) * k / n, lon[a] + (lon[b] - lon[a]) * k / n, m)) out.add(x);
    }
    return [...out];
  }
  // Lakes: where a trail reaches the shore. A lake with a public road along it is not a place to hike to.
  const lakeWays = new Map(parts.lakes.ways.map((w) => [w.id, w]));
  const lakes = parts.lakes.ways.filter((w) => w.tags.natural === 'water' && w.tags.name).map((w) => ({ t: w.tags, nodes: w.nodes }));
  for (const r of parts.lakes.rels) {
    if (r.tags.natural !== 'water') continue;
    const ns = r.members.filter((m) => m.type === 'way' && m.role !== 'inner' && lakeWays.has(m.ref)).flatMap((m) => [...lakeWays.get(m.ref).nodes]);
    if (ns.length) lakes.push({ t: r.tags, nodes: ns });
  }
  for (const { t, nodes } of lakes) {
    const name = nameOf(t);
    if (!name || ['river', 'canal', 'stream', 'wastewater', 'reservoir', 'basin', 'ditch', 'lock'].includes(t.water) || /\b(river|creek|canal|rivière|ruisseau|sound|inlet|bay|harbour|arm|channel)\b/i.test(name)) continue;
    let road = false;
    for (let i = 0; i < nodes.length && !road; i += Math.max(1, nodes.length >> 7)) road = nearRoad.any(lat[nodes[i]], lon[nodes[i]], 130);
    if (road) continue;
    const [la, lo] = centre(S, nodes);
    goal({ name, kind: 'lake', la, lo, nodes: shoreNodes(nodes, 70), ele: null });
  }
  const count = {}; for (const g of goals) count[g.kind] = (count[g.kind] ?? 0) + 1;
  log(`places a trail reaches: ${JSON.stringify(count)}`);

  // 5. The network.
  const marks = [...starts.keys(), ...goals.flatMap((g) => g.nodes)];
  const g = buildGraph(lat, lon, walk, marks);
  log(`network: ${g.node.length} points, ${g.a.length} stretches`);
  const startAt = new Map();
  for (const s of starts.values()) if (g.point[s.node] >= 0) startAt.set(g.point[s.node], s);
  /** The place a point of the network is at, for the end of a named trail. */
  const goalNear = new Map();
  for (const x of goals) for (const n of x.nodes) { const p = g.point[n]; if (p >= 0 && !goalNear.has(p)) goalNear.set(p, x); }
  const nameE = (e) => walk[g.way[e]].name;
  const hikes = [];

  /** The trails a way follows, longest stretches first counted, in walking order. */
  const viaOf = (es) => {
    const m = new Map();
    for (const e of es) { const n = nameE(e); if (n) m.set(n, (m.get(n) ?? 0) + g.len[e]); }
    const all = lengthOf(g, es);
    return [...m].filter(([, d]) => d > Math.min(250, all * 0.15)).map(([n]) => n);
  };
  const add = (h) => {
    const es = h.edges;
    let trail = 0, m = 0, sac = 0, faint = 0, road = 0, noDogs = false, permit = false, paved = 0;
    for (const e of es) {
      const w = walk[g.way[e]]; m += g.len[e];
      if (w.kind === TRAIL || w.gated || w.kind === TRACK && WALKED.test(w.name || w.road || '') && !DRIVEN.test(w.name || w.road)) trail += g.len[e];
      if (w.kind === ROAD) road += g.len[e];
      if (w.sac > sac && g.len[e] > 40) sac = w.sac;
      if (w.faint) faint += g.len[e];
      if (w.dog === 'no') noDogs = true;
      if (asksPermit(w.tags) && g.len[e] > 40) permit = true;
      if (/paved|asphalt|concrete/.test(w.surface ?? '') && w.surface !== 'unpaved') paved += g.len[e];
    }
    if (road / m > 0.4) return;
    // Mostly along logging roads and farm tracks: a drive, not a hike.
    if (trail / m < (h.kind === 'peak' ? 0.15 : 0.35) && !h.official && !(m < 2000 && SHORT[h.kind])) return;
    // A pond down a nameless path off some road: nobody calls that a hike. From a trailhead or a car park they do.
    const via = viaOf(es);
    if (!via.length && h.source === 'place' && (trail / m < 0.6 || h.start.kind === 'road' && (trail / m < 0.9 || !['waterfall', 'viewpoint', 'peak'].includes(h.kind)))) return;
    if (NOT_ON_FOOT.test(h.name) && !h.official) return;
    hikes.push({ ...h, m, trailShare: trail / m, roadShare: road / m, sac, faint: faint / m > 0.2, rough: !!h.start.rough, noDogs, permit, paved: paved / m, via });
    return true;
  };

  // 6. A hike to each place: from the best start, and from up to two others that go up another way.
  const RATE = { trailhead: 0, parking: 1, ferry: 1, bus: 1, road: 2, lift: 3 };
  for (const goalOf of goals) {
    const from = goalOf.nodes.map((n) => g.point[n]).filter((p) => p >= 0).map((p) => [p, 0]);
    if (!from.length) continue;
    const found = [];
    let limit = MAX_WAY_M * 1.3, ofRoad = 0;
    search(g, from, (p, c) => {
      if (c > limit) return true;
      const s = startAt.get(p);
      if (s && c + s.add <= limit) { found.push([c + s.add, p, s]); if (s.kind !== 'lift') { ofRoad++; limit = Math.min(limit, (c + s.add) * 1.9 + 1500); } }
      return ofRoad > 60;
    });
    if (!found.length) continue;
    found.sort((x, y) => (x[2].kind === 'lift') - (y[2].kind === 'lift') || x[0] - y[0] || RATE[x[2].kind] - RATE[y[2].kind]);
    const taken = [];
    let fromRoad = 0;
    for (const [, p, s] of found) {
      if (s.kind !== 'lift' && fromRoad === 3) continue;
      const es = wayFrom(g, p), m = lengthOf(g, es);
      if (m < (SHORT[goalOf.kind] ?? MIN_WAY_M)) { if (!taken.length) break; continue; }
      if (m > MAX_WAY_M) continue;
      const set = new Set(es);
      if (s.kind === 'lift' ? taken.some((t) => m > 0.8 * t.m) : taken.some((t) => { let same = 0; for (const e of es) if (t.set.has(e)) same += g.len[e]; return same > 0.4 * Math.min(m, t.m); })) continue;
      // Another car park on the same road end is not another hike.
      if (s.kind !== 'lift' && taken.some((t) => t.s.kind !== 'lift' && gap(lat[t.s.node], lon[t.s.node], lat[s.node], lon[s.node]) < 600)) continue;
      if (!add({ name: goalOf.name, kind: goalOf.kind, shape: 'out-and-back', start: s, p, edges: es, goal: goalOf, source: 'place' })) continue;
      taken.push({ set, m, s });
      if (s.kind === 'lift') break;
      fromRoad++;
    }
  }
  log(`${hikes.length} ways to places`);

  // 7. Named trails and marked routes, whole, from a start.
  const groups = [];
  const byName = new Map();
  for (let e = 0; e < g.a.length; e++) { const n = nameE(e); if (n && walk[g.way[e]].kind !== ROAD) { const k = fold(n); const l = byName.get(k); if (l) l.edges.push(e); else byName.set(k, { name: n, edges: [e], route: false }); } }
  groups.push(...byName.values());
  const edgesOfWay = new Map();
  for (let e = 0; e < g.a.length; e++) { const id = walk[g.way[e]].id; if (id) { const l = edgesOfWay.get(id); if (l) l.push(e); else edgesOfWay.set(id, [e]); } }
  const relById = new Map(trails.rels.map((r) => [r.id, r]));
  const members = (r, deep = 0) => r.members.flatMap((m) => (m.type === 'way' ? edgesOfWay.get(m.ref) ?? [] : m.type === 'relation' && relById.has(m.ref) && deep < 4 ? members(relById.get(m.ref), deep + 1) : []));
  for (const r of trails.rels) {
    if (!['hiking', 'foot', 'walking'].includes(r.tags.route)) continue;
    const name = nameOf(r.tags);
    if (name) groups.push({ name, edges: [...new Set(members(r))], route: true, tags: r.tags });
  }
  groups.push(...officialGroups(g, walk, official));
  for (const grp of groups) {
    // The Trans Canada Trail's pieces are listed by their own names; a track's name is a forest road's.
    if (/trans[- ]?canada|transcanadien|great trail|^tct\b/i.test(grp.name)) continue;
    let onFoot = 0;
    for (const e of grp.edges) if (walk[g.way[e]].kind === TRAIL) onFoot += g.len[e];
    if (onFoot < (grp.route ? 0.4 : 0.6) * lengthOf(g, grp.edges)) continue;
    for (const part of bridged(grp.edges)) wholeTrail(grp, part);
  }
  log(`${hikes.length} with named trails and marked routes`);

  /** The pieces of a trail, joined over short gaps (a road crossed, a stretch with another name) by the way between them. */
  function bridged(edges) {
    let parts = partsOf(g, edges);
    if (parts.length < 2 || parts.length > 400) return parts;
    const mine = new Set(edges), piece = new Map();
    parts.forEach((es, i) => { for (const e of es) { piece.set(g.a[e], i); piece.set(g.b[e], i); } });
    for (let i = 0; i < parts.length; i++) {
      const reached = new Set([i]), ends = [];
      search(g, [...new Set(parts[i].flatMap((e) => [g.a[e], g.b[e]]))].map((p) => [p, 0]), (p, c) => {
        if (c > 700) return true;
        const j = piece.get(p);
        if (j !== undefined && !reached.has(j)) { reached.add(j); ends.push(p); }
        return false;
      });
      for (const p of ends) for (const e of wayFrom(g, p)) mine.add(e);
    }
    return partsOf(g, [...mine]);
  }

  /** One connected piece of a named trail as a hike, if it makes one. */
  function wholeTrail(grp, es) {
    const total = lengthOf(g, es);
    const least = grp.official ? 250 : 600;
    if (total < least || total > MAX_TRAIL_M * 1.5) return;
    const inside = new Set(es), use = (e) => inside.has(e);
    const deg = new Map();
    for (const e of es) for (const p of [g.a[e], g.b[e]]) deg.set(p, (deg.get(p) ?? 0) + 1);
    const pts = [...deg.keys()];
    // A loop: one ring, with at most short tails.
    const ring = longestRing(g, es);
    if (ring && lengthOf(g, ring.edges) >= 0.55 * total && lengthOf(g, ring.edges) >= (grp.official ? 300 : 800)) {
      const m = lengthOf(g, ring.edges);
      const on = nearestStart(ring.points.map((p) => [p, 0]), Math.min(6000, Math.max(1500, m * 0.7)));
      if (!on) return;
      const lead = wayFrom(g, on.p), join = endOf(g, on.p, lead);
      const k = ring.points.indexOf(join), round = [...ring.edges.slice(k), ...ring.edges.slice(0, k)];
      add({ name: grp.name, kind: 'loop', shape: 'loop', start: on.s, p: on.p, edges: [...lead, ...round, ...[...lead].reverse()], source: grp.route ? 'route' : 'trail', relation: grp.tags, official: grp.official });
      return;
    }
    // End to end: the longest shortest way through it.
    const farthest = (p) => { let last = p; search(g, [[p, 0]], (q) => { last = q; return false; }, use); return last; };
    const u = farthest(pts[0]), v = farthest(u);
    let line = wayFrom(g, v); // from v to u
    const m = lengthOf(g, line);
    if (m < least || m > MAX_TRAIL_M) return;
    const reach = Math.min(8000, Math.max(1200, m * 0.8));
    const atV = nearestStart([[v, 0]], reach), atU = nearestStart([[u, 0]], reach);
    const path = [v]; for (const e of line) path.push(other(g, e, path[path.length - 1]));
    let to = u;
    let near = atV, back = atU;
    if (!near && !back) {
      // Joined part of the way along: the longer side is the hike.
      const mid = nearestStart(path.map((p) => [p, 0]), Math.min(3000, m * 0.5));
      if (!mid) return;
      const lead = wayFrom(g, mid.p), k = path.indexOf(endOf(g, mid.p, lead));
      const a = line.slice(k), b = line.slice(0, k).reverse();
      const go = lengthOf(g, a) >= lengthOf(g, b) ? a : b;
      if (lengthOf(g, go) < 600) return;
      finish(grp, mid, [...lead, ...go], null);
      return;
    }
    if (!near || back && back.c < near.c) { to = v; [near, back] = [back, near]; line = [...line].reverse(); }
    const lead = near.lead;
    // The way to its beginning may run along the trail itself: then the hike begins where it meets the trail.
    finish(grp, near, trim([...lead, ...line]), back && back.c < 250 && back.p !== near.p ? back : null, to);
  }
  /** Drops a stretch walked there and straight back again. */
  function trim(es) { const out = []; for (const e of es) if (out[out.length - 1] === e) out.pop(); else out.push(e); return out; }
  function nearestStart(from, max) {
    let hit = null, limit = max;
    search(g, from, (p, c) => {
      if (c > limit) return true;
      const s = startAt.get(p);
      if (s && s.kind !== 'lift' && (!hit || c + s.add < hit.c)) { hit = { p, s, c: c + s.add }; limit = Math.min(limit, hit.c); }
      return false;
    });
    if (hit) hit.lead = wayFrom(g, hit.p);
    return hit;
  }
  function finish(grp, near, es, back) {
    const m = lengthOf(g, es);
    if (m < (grp.official ? 250 : 600)) return;
    const end = endOf(g, near.p, es);
    // Where it ends must be somewhere: another start, a place, or the end of all trails there. A trail that only joins two others is part of longer hikes,
    // unless it sets out from a real start and goes some way.
    const place = goalNear.get(end);
    const dead = g.first[end + 1] - g.first[end] === 1;
    if (!grp.route && !back && !place && !dead && !(near.c < 150 && m > 1500)) return;
    add({ name: grp.name, kind: place?.kind ?? 'trail', shape: back ? 'one-way' : 'out-and-back', start: near.s, p: near.p, edges: es, goal: place, end: back?.s, source: grp.route ? 'route' : 'trail', relation: grp.tags, official: grp.official });
  }
  // A start without a name goes by the named car park beside it, or by its road.
  const called = new Near(lat, lon, [...starts.values()].filter((s) => s.name && s.kind !== 'road' && s.kind !== 'lift').map((s) => s.node));
  const byRoadName = new Map();
  for (const w of reached) { const nm = nameOf(w.tags) || (w.tags.ref ? `Highway ${w.tags.ref}` : ''); if (nm) for (const n of w.nodes) byRoadName.set(n, nm); }
  const nearNamed = new Near(lat, lon, byRoadName.keys());
  for (const s of new Set(hikes.map((h) => h.start))) {
    if (s.name) continue;
    const by = s.kind === 'lift' ? null : called.within(lat[s.node], lon[s.node], 250)[0];
    if (by) s.name = starts.get(by[0]).name;
    else { const r = nearNamed.within(lat[s.node], lon[s.node], 300)[0]; if (r) s.road = byRoadName.get(r[0]); }
  }
  return { hikes, g, walk, startAt, goals };
}




/** A set of edges as its connected pieces. */
export function partsOf(g, edges) {
  const left = new Set(edges), at = new Map(), out = [];
  for (const e of edges) for (const p of [g.a[e], g.b[e]]) { const l = at.get(p); if (l) l.push(e); else at.set(p, [e]); }
  for (const e of edges) {
    if (!left.delete(e)) continue;
    const piece = [e];
    for (let i = 0; i < piece.length; i++) for (const p of [g.a[piece[i]], g.b[piece[i]]]) for (const f of at.get(p)) if (left.delete(f)) piece.push(f);
    out.push(piece);
  }
  return out;
}

/** The longest ring among the simple ones a piece is made of (one for each stretch its tree leaves out), as { points, edges }. */
export function longestRing(g, edges) {
  const inside = new Set(edges), deg = new Map();
  for (const e of edges) for (const p of [g.a[e], g.b[e]]) deg.set(p, (deg.get(p) ?? 0) + 1);
  if (edges.length < deg.size || edges.length > 3000) return null;
  search(g, [[g.a[edges[0]], 0]], () => false, (e) => inside.has(e));
  const tree = new Set();
  for (const p of deg.keys()) if (g.prev[p] >= 0) tree.add(g.prev[p]);
  const up = (p) => { const l = [p]; while (g.prev[p] >= 0) { p = other(g, g.prev[p], p); l.push(p); } return l; };
  let best = null, long = 0;
  for (const e of edges) {
    if (tree.has(e)) continue;
    const u = up(g.a[e]), v = up(g.b[e]), at = new Map(u.map((p, i) => [p, i]));
    const j = v.findIndex((p) => at.has(p)), i = at.get(v[j]);
    const ring = [...u.slice(0, i).map((p) => g.prev[p]), ...v.slice(0, j).map((p) => g.prev[p]).reverse(), e];
    const m = lengthOf(g, ring);
    // Points in the order the edges are walked: from a to where the two meet, back out to b.
    if (m > long) { long = m; best = { edges: ring, points: [...u.slice(0, i + 1), ...v.slice(0, j).reverse()] }; }
  }
  return best;
}

const STEP_M = 25, SAME_M = 30;
/** Points every 25 m along a line of [lat, lon] pairs, each with the piece it is on. */
function along(n, at, put) {
  for (let i = 0; i + 1 < n; i++) {
    const [a, b] = [at(i), at(i + 1)], k = Math.max(1, Math.round(gap(a[0], a[1], b[0], b[1]) / STEP_M));
    for (let j = 0; j < k; j++) put(a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k, i);
  }
  if (n > 1) { const z = at(n - 1); put(z[0], z[1], n - 2); }
}
/** Points along lines, by place. */
class Samples {
  constructor() { this.la = []; this.lo = []; this.of = []; this.seg = []; }
  add(n, at, of) { along(n, at, (la, lo, i) => { this.la.push(la); this.lo.push(lo); this.of.push(of); this.seg.push(i); }); return this; }
  done() { this.near = new Near(this.la, this.lo, this.la.keys()); return this; }
}
const officialPoints = (l) => (i) => [Math.round(l[i][1] * 1e7), Math.round(l[i][0] * 1e7)];

/** Adds to the network the stretches of official trails that OpenStreetMap lacks, joined to it where they meet it. */
function addOfficial(S, walk, official) {
  if (!official.length) return { ways: 0, m: 0 };
  const have = new Samples();
  const known = [...walk.map((w) => w.nodes), ...S.parts.roads.ways.map((w) => w.nodes)];
  known.forEach((n, k) => have.add(n.length, (i) => [S.lat[n[i]], S.lon[n[i]]], k));
  have.done();
  const la2 = [], lo2 = [], base = S.lat.length;
  let ways = 0, m = 0;
  for (const o of official) for (const l of o.lines) {
    const pts = []; along(l.length, officialPoints(l), (la, lo) => pts.push([la, lo, have.near.within(la, lo, SAME_M)[0]?.[0] ?? -1]));
    for (let i = 0; i < pts.length; i++) {
      if (pts[i][2] >= 0) continue;
      let j = i; while (j + 1 < pts.length && pts[j + 1][2] < 0) j++;
      if (j - i >= 6) {
        const join = (q) => { // the nearest point of the way it meets
          if (!q) return null;
          const hit = q[2] >= 0 ? q[2] : have.near.within(q[0], q[1], 70)[0]?.[0];
          if (hit === undefined) return null;
          const n = known[have.of[hit]], s = have.seg[hit];
          return gap(S.lat[n[s]], S.lon[n[s]], q[0], q[1]) < gap(S.lat[n[s + 1]], S.lon[n[s + 1]], q[0], q[1]) ? n[s] : n[s + 1];
        };
        const nodes = [], head = join(pts[i - 1] ?? pts[i]), tail = join(pts[j + 1] ?? pts[j]);
        if (head !== null) nodes.push(head);
        for (let k = i; k <= j; k++) { nodes.push(base + la2.length); la2.push(Math.round(pts[k][0])); lo2.push(Math.round(pts[k][1])); }
        if (tail !== null) nodes.push(tail);
        walk.push({ nodes: Int32Array.from(nodes), id: 0, name: o.name, kind: TRAIL, cost: 1.05, bike: false, sac: 0, faint: false, highway: 'path', tags: {} });
        ways++; m += (j - i) * STEP_M;
      }
      i = j;
    }
  }
  const more = (a, b) => { const c = new Int32Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };
  S.lat = more(S.lat, la2); S.lon = more(S.lon, lo2);
  return { ways, m };
}

/** The stretches of the network each official trail follows, as a named trail. */
function officialGroups(g, walk, official) {
  if (!official.length) return [];
  const all = new Samples(), total = new Map();
  for (let e = 0; e < g.a.length; e++) {
    const n = walk[g.way[e]].nodes, i0 = g.i0[e], from = all.la.length;
    all.add(g.i1[e] - i0 + 1, (i) => [g.lat[n[i0 + i]], g.lon[n[i0 + i]]], e);
    total.set(e, all.la.length - from);
  }
  all.done();
  return official.map((o) => {
    const hit = new Set();
    for (const l of o.lines) along(l.length, officialPoints(l), (la, lo) => { for (const [s] of all.near.within(la, lo, SAME_M)) hit.add(s); });
    const n = new Map();
    for (const s of hit) n.set(all.of[s], (n.get(all.of[s]) ?? 0) + 1);
    return { name: o.name, edges: [...n].filter(([e, k]) => k >= 0.8 * total.get(e) && g.len[e] > 15).map(([e]) => e), route: true, official: o };
  }).filter((x) => x.edges.length);
}
