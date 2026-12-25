// Reads OpenStreetMap's own file format (.osm.pbf), as cut by the workflow
// "Trail source for the hikes" (.github/workflows/trail-source.yml): nodes with
// tags, every node's place, ways and relations. A block at a time, so a file of
// several hundred MB needs little memory. Format: wiki.openstreetmap.org/wiki/PBF_Format.
import { closeSync, openSync, readSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PbfReader } from 'pbf';

function* blobs(path) {
  const fd = openSync(path, 'r');
  try {
    const four = Buffer.alloc(4);
    let at = 0;
    while (readSync(fd, four, 0, 4, at) === 4) {
      const n = four.readUInt32BE(0);
      at += 4;
      const head = Buffer.alloc(n);
      readSync(fd, head, 0, n, at);
      at += n;
      const h = new PbfReader(head).readFields((tag, o, p) => { if (tag === 1) o.type = p.readString(); else if (tag === 3) o.size = p.readVarint(); }, {});
      const body = Buffer.alloc(h.size);
      readSync(fd, body, 0, h.size, at);
      at += h.size;
      if (h.type !== 'OSMData') continue;
      const b = new PbfReader(body).readFields((tag, o, p) => { if (tag === 1) o.raw = p.readBytes(); else if (tag === 3) o.zlib = p.readBytes(); }, {});
      yield b.raw ?? inflateSync(b.zlib);
    }
  } finally {
    closeSync(fd);
  }
}

const deltas = (p) => {
  const end = p.readVarint() + p.pos, out = [];
  let v = 0;
  while (p.pos < end) { v += p.readSVarint(); out.push(v); }
  return out;
};
const list = (p) => {
  const end = p.readVarint() + p.pos, out = [];
  while (p.pos < end) out.push(p.readVarint());
  return out;
};

/**
 * Calls `on.node(id, lat, lon, tags | null)` (degrees × 10⁷), `on.way(id, refs, tags)` and
 * `on.relation(id, members, tags)` for everything in the file, in its order: nodes, ways, relations.
 */
export function readOsm(path, on) {
  for (const data of blobs(path)) {
    const block = { strings: [], groups: [], granularity: 100, lat: 0, lon: 0 };
    new PbfReader(data).readFields((tag, o, p) => {
      if (tag === 1) p.readMessage((t, s, q) => { if (t === 1) s.push(q.readString()); }, o.strings);
      else if (tag === 2) o.groups.push(p.readBytes());
      else if (tag === 17) o.granularity = p.readVarint();
      else if (tag === 19) o.lat = p.readVarint(true);
      else if (tag === 20) o.lon = p.readVarint(true);
    }, block);
    const S = block.strings;
    const tagsOf = (k, v) => { const t = {}; for (let i = 0; i < k.length; i++) t[S[k[i]]] = S[v[i]]; return t; };
    const deg = (v, off) => Math.round((off + block.granularity * v) / 100);
    for (const g of block.groups) {
      new PbfReader(g).readFields((tag, _, p) => {
        if (tag === 2 && on.node) {
          const d = p.readMessage((t, o, q) => {
            if (t === 1) o.id = deltas(q); else if (t === 8) o.lat = deltas(q); else if (t === 9) o.lon = deltas(q); else if (t === 10) o.kv = list(q);
          }, { id: [], lat: [], lon: [], kv: [] });
          let k = 0;
          for (let i = 0; i < d.id.length; i++) {
            let tags = null;
            while (k < d.kv.length && d.kv[k] !== 0) { (tags ??= {})[S[d.kv[k]]] = S[d.kv[k + 1]]; k += 2; }
            k++;
            on.node(d.id[i], deg(d.lat[i], block.lat), deg(d.lon[i], block.lon), tags);
          }
        } else if (tag === 3 && on.way) {
          const w = p.readMessage((t, o, q) => {
            if (t === 1) o.id = q.readVarint(); else if (t === 2) o.k = list(q); else if (t === 3) o.v = list(q); else if (t === 8) o.refs = deltas(q);
          }, { id: 0, k: [], v: [], refs: [] });
          on.way(w.id, w.refs, tagsOf(w.k, w.v));
        } else if (tag === 4 && on.relation) {
          const r = p.readMessage((t, o, q) => {
            if (t === 1) o.id = q.readVarint(); else if (t === 2) o.k = list(q); else if (t === 3) o.v = list(q);
            else if (t === 8) o.role = list(q); else if (t === 9) o.ref = deltas(q); else if (t === 10) o.type = list(q);
          }, { id: 0, k: [], v: [], role: [], ref: [], type: [] });
          on.relation(r.id, r.ref.map((ref, i) => ({ type: ['node', 'way', 'relation'][r.type[i]], ref, role: S[r.role[i]] })), tagsOf(r.k, r.v));
        }
      }, null);
    }
  }
}
