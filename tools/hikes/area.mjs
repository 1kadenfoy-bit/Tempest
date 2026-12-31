// Works out one area's hikes and writes them down, a line each (build.mjs runs one of these per area).
//
//   node tools/hikes/area.mjs <area.bin> <official.json> <out.ndjson>
import { readFileSync, writeFileSync } from 'node:fs';
import v8 from 'node:v8';
import { simplifyLine } from '../../core/routes/join.ts';
import { marginLon, MARGIN } from './cut.mjs';
import { mergeHikes, tellApart } from './finish.mjs';
import { gap, lineOf } from './graph.mjs';
import { makeHikes } from './make.mjs';

/** A line is kept within this many metres of the map's own, as the app's trail list is. */
const LINE_M = 1;
const deg = (x) => Math.round(x / 100) / 1e5;

const [bin, official, out] = process.argv.slice(2);
const { box, S } = v8.deserialize(readFileSync(bin));
const mx = marginLon((box[1] + box[3]) / 2);
const near = ([x, y]) => x > box[0] - mx && x < box[2] + mx && y > box[1] - MARGIN && y < box[3] + MARGIN;
const R = makeHikes(S, JSON.parse(readFileSync(official, 'utf8')).filter((o) => o.lines.some((l) => near(l[0]))), () => {});
const { g } = R;
const mine = (n) => { const x = S.lon[n] / 1e7, y = S.lat[n] / 1e7; return x >= box[0] && x < box[2] && y >= box[1] && y < box[3]; };

let hikes = mergeHikes(R);
for (const h of hikes) { h.la = S.lat[h.start.node]; h.lo = S.lon[h.start.node]; }
hikes = tellApart(hikes).filter((h) => mine(h.start.node));

const rows = [];
let cutOff = 0;
const edge = ([x, y]) => x < box[0] - mx * 0.95 || x > box[2] + mx * 0.95 || y < box[1] - MARGIN * 0.95 || y > box[3] + MARGIN * 0.95;
for (const h of hikes) {
  const line = lineOf(g, h.p, h.edges);
  // It goes on past what this area knows of: its length here would be wrong.
  if (line.some(edge)) { cutOff++; continue; }
  rows.push({
    t: 'hike', name: h.name, from: h.from || undefined, also: h.also.length ? h.also : undefined, names: h.names, kind: h.kind, shape: h.shape, m: Math.round(h.m),
    start: { kind: h.start.kind, name: h.start.name || undefined, road: h.start.road }, la: h.la, lo: h.lo, via: h.via, sac: h.sac, faint: h.faint, rough: h.rough, noDogs: h.noDogs, permit: h.permit || undefined, paved: h.paved,
    official: h.official && { source: h.official.source, name: h.official.name, rating: h.official.rating }, marked: h.marked || undefined, source: h.source, relation: h.relation && { name: h.relation.name, network: h.relation.network, website: h.relation.website },
    line: simplifyLine(line, LINE_M),
  });
}
// The places near trails, to name points along a route; the real starts, one per 100 m.
for (const p of R.goals) if (mine(p.nodes[0]) && ['peak', 'lake', 'hut', 'camp', 'waterfall', 'pass', 'viewpoint', 'glacier'].includes(p.kind)) rows.push({ t: 'place', name: p.name, kind: p.kind, at: p.kind === 'lake' ? [deg(S.lon[p.nodes[0]]), deg(S.lat[p.nodes[0]])] : [deg(p.lo), deg(p.la)] });
const kept = [];
for (const s of [...R.startAt.values()].filter((x) => x.kind !== 'road' && mine(x.node))) {
  const la = S.lat[s.node], lo = S.lon[s.node];
  if (kept.some(([a, b]) => Math.abs(a - la) < 9000 && gap(a, b, la, lo) < 100)) continue;
  kept.push([la, lo]); rows.push({ t: 'start', at: [deg(lo), deg(la)] });
}
writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(`${rows.filter((r) => r.t === 'hike').length} hikes, ${cutOff} cut off, ${(process.memoryUsage().rss / 1e9).toFixed(1)} GB`);
