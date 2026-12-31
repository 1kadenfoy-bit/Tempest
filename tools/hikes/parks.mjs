// Which park a place lies in, from the park outlines in the cut OpenStreetMap
// files: a national park before a provincial one, before a reserve or a town's park.
import { nameOf } from './source.mjs';
import { readOsm } from './osm-pbf.mjs';

const rank = (t) => {
  const s = `${t['name:en'] ?? ''} ${t.name ?? ''} ${t.official_name ?? ''} ${t.protection_title ?? ''}`;
  if (t.boundary === 'national_park' && /national|nationale/i.test(s)) return 0;
  if (/provincial park|parc provincial|parc national|national park|park reserve|territorial park|marine park|state park|national (monument|preserve|recreation area|seashore|lakeshore|scenic area|river)/i.test(s)) return 1;
  if (/wilderness|wildland|conservation|recreation (site|area)|natural area|protected area|regional park|parc r[ée]gional|réserve|reserve/i.test(s)) return 2;
  // The largest of all, and what lies in them says more: a wilderness, a park.
  if (/national (forest|grassland)/i.test(s)) return 2.5;
  return t.leisure === 'park' || t.boundary ? 3 : 4;
};

/** Rings joined from a relation's outer ways, end to end. */
function rings(ways) {
  const left = ways.map((w) => [...w]), out = [];
  while (left.length) {
    const ring = left.pop();
    for (let more = true; more && ring[0] !== ring[ring.length - 1];) {
      more = false;
      const end = ring[ring.length - 1];
      const i = left.findIndex((w) => w[0] === end || w[w.length - 1] === end);
      if (i >= 0) { const w = left.splice(i, 1)[0]; if (w[0] !== end) w.reverse(); ring.push(...w.slice(1)); more = true; }
    }
    if (ring.length > 3 && ring[0] === ring[ring.length - 1]) out.push(ring);
  }
  return out;
}

/** The province or territory at [lng, lat], as people write it. */
export const readProvinces = (file) => { const at = outlines(file, (t) => t.admin_level === '4' && t['ISO3166-2']?.startsWith('CA-')); return (p) => at(p)?.name; };
export const readParks = (file) => outlines(file, (t) => t.boundary || t.leisure);

function outlines(file, wanted) {
  const at = new Map(), wayOf = new Map(), parks = [];
  const put = (tags, refs) => {
    const name = nameOf(tags);
    if (!name || tags.landuse === 'military') return;
    const list = refs.map((ring) => ring.map((n) => at.get(n)).filter(Boolean)).filter((r) => r.length > 3);
    if (!list.length) return;
    let w = 1e9, s = 1e9, e = -1e9, n = -1e9;
    for (const r of list) for (const [x, y] of r) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    parks.push({ name, rank: rank(tags), size: (e - w) * (n - s), box: [w, s, e, n], rings: list });
  };
  readOsm(file, {
    node(i, la, lo) { at.set(i, [lo / 1e7, la / 1e7]); },
    way(i, refs, tags) { wayOf.set(i, refs); if (refs[0] === refs[refs.length - 1] && tags && wanted(tags)) put(tags, [refs]); },
    relation(i, members, tags) { if (wanted(tags)) put(tags, rings(members.filter((m) => m.type === 'way' && m.role !== 'inner' && wayOf.has(m.ref)).map((m) => wayOf.get(m.ref)))); },
  });
  const cells = new Map();
  for (const p of parks) for (let y = Math.floor(p.box[1] * 4); y <= p.box[3] * 4; y++) for (let x = Math.floor(p.box[0] * 4); x <= p.box[2] * 4; x++) { const k = `${x},${y}`; const l = cells.get(k); if (l) l.push(p); else cells.set(k, [p]); }
  /** The park at [lng, lat], or null. */
  return ([x, y]) => (cells.get(`${Math.floor(x * 4)},${Math.floor(y * 4)}`) ?? []).filter((p) => x >= p.box[0] && x <= p.box[2] && y >= p.box[1] && y <= p.box[3] && p.rings.some((r) => holds(r, x, y))).sort((a, b) => a.rank - b.rank || b.size - a.size)[0] ?? null;
}
function holds(r, x, y) {
  let k = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) k = !k;
  return k;
}
