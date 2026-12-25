// Cuts the whole country's trails, roads and places into areas small enough to
// work out one at a time, each with a margin so a hike that crosses its edge is
// still whole. An area holds about as many trails as any other: a city's is small.
import { mkdirSync, writeFileSync } from 'node:fs';
import v8 from 'node:v8';

/** Trail ways in an area, at most, unless it is already this small. */
const FULL = 70_000, SMALL = 0.75;
/** How far past its edges an area's trails and roads reach, in degrees of latitude. A longer trail is kept only where it fits. */
export const MARGIN = 0.6;
/** The same in degrees of longitude, wider in the north. */
export const marginLon = (lat) => MARGIN / Math.max(0.2, Math.cos(lat * Math.PI / 180));

/** The areas: [west, south, east, north]. */
export function areasOf(S, whole) {
  const at = [];
  for (const w of S.parts.trails.ways) if (w.tags.highway) at.push([S.lon[w.nodes[0]] / 1e7, S.lat[w.nodes[0]] / 1e7]);
  const out = [];
  const split = (box, pts) => {
    const [w, s, e, n] = box;
    if (!pts.length) return;
    if (pts.length <= FULL && e - w <= 16 || e - w <= SMALL) { out.push(box); return; }
    const x = (w + e) / 2, y = (s + n) / 2;
    for (const b of [[w, s, x, y], [x, s, e, y], [w, y, x, n], [x, y, e, n]]) split(b, pts.filter(([a, c]) => a >= b[0] && a < b[2] && c >= b[1] && c < b[3]));
  };
  split(whole, at);
  return out;
}

/** What lies in an area and its margin, with the nodes numbered anew. */
export function cut(S, box, number) {
  const mx = marginLon((box[1] + box[3]) / 2), [w, s, e, n] = [box[0] - mx, box[1] - MARGIN, box[2] + mx, box[3] + MARGIN].map((x) => Math.round(x * 1e7));
  const lat = [], lon = [];
  const inside = (i) => S.lat[i] >= s && S.lat[i] <= n && S.lon[i] >= w && S.lon[i] <= e;
  const used = [];
  const put = (i) => { if (number[i] < 0) { number[i] = lat.length; used.push(i); lat.push(S.lat[i]); lon.push(S.lon[i]); } return number[i]; };
  const parts = {};
  for (const [f, p] of Object.entries(S.parts)) {
    const ways = [], ids = new Set();
    for (const way of p.ways) {
      const a = way.nodes;
      if (!inside(a[0]) && !inside(a[a.length - 1]) && !inside(a[a.length >> 1])) continue;
      const nodes = [];
      for (const i of a) if (inside(i)) nodes.push(put(i)); else if (nodes.length > 1) break; else nodes.length = 0;
      if (nodes.length) { ways.push({ id: way.id, tags: way.tags, nodes: Int32Array.from(nodes) }); ids.add(way.id); }
    }
    const rels = p.rels.filter((r) => r.members.some((m) => m.type === 'way' && ids.has(m.ref) || m.type === 'relation'));
    parts[f] = { ways, rels };
  }
  const tagged = [];
  for (const t of S.tagged) if (t.node >= 0 && inside(t.node)) tagged.push({ ...t, node: put(t.node) });
  for (const i of used) number[i] = -1;
  return { lat: Int32Array.from(lat), lon: Int32Array.from(lon), parts, tagged };
}

export function cutAll(S, whole, dir, log) {
  mkdirSync(dir, { recursive: true });
  const number = new Int32Array(S.lat.length).fill(-1);
  const areas = areasOf(S, whole);
  log(`${areas.length} areas`);
  areas.forEach((box, k) => {
    writeFileSync(`${dir}/${k}.bin`, v8.serialize({ box, S: cut(S, box, number) }));
    log(`area ${k} of ${areas.length}: ${box.map((x) => x.toFixed(2)).join(' ')}`);
  });
  return areas;
}
