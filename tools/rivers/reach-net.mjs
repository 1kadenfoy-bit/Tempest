// The rivers outside BC as one joined system (system.mjs), from
// GEOGLOWS's pieces of river, each of which says which piece it flows into:
// the lines the map draws there come from OpenStreetMap, which does not. Gives
// what net.mjs works with. Pure, tested in rivers.test.ts.
import { km } from './lib.mjs';

/** A gauge stands on a piece this near (km), further on a large river, that drains its land within a third or so. */
const GAUGE_KM = 6, SAME_LAND = 0.3;

/** Pieces of river [id, into, land km², lat, lon] as lines with a length, and how they join. */
export function reachNet(reaches) {
  const number = new Map(reaches.map((r, i) => [r[0], i])), down = reaches.map((r) => number.get(r[1]) ?? -1), ups = reaches.map(() => []);
  down.forEach((d, i) => { if (d >= 0) ups[d].push(i); });
  // A piece is known by one place: it is about as long as the way to the next one's, and a river winds.
  const lines = reaches.map((r, i) => { const next = reaches[down[i]]; return { from: 0, to: next ? Math.round(1200 * km({ lat: r[3], lon: r[4] }, { lat: next[3], lon: next[4] })) : 0, dam: false }; });
  return { net: { down, ups }, lines };
}

/** The number of the gauge that stands on each piece, by the piece's own; gauges are { index, lat, lon, area }. The nearest piece that drains about its land; a piece two gauges stand on keeps the one that fits best. */
export function gaugesOn(reaches, gauges) {
  const cells = new Map(), key = (lat, lon) => `${Math.floor(lat * 5)},${Math.floor(lon * 5)}`;
  reaches.forEach((r, i) => { const k = key(r[3], r[4]); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); });
  const fits = gauges.flatMap((g) => {
    let best = null;
    for (const p of [-1, 0, 1]) for (const q of [-1, 0, 1]) for (const i of cells.get(key(g.lat + p / 5, g.lon + q / 5)) ?? []) {
      const off = Math.abs(Math.log(Math.max(reaches[i][2], 0.01) / g.area)), far = km(g, { lat: reaches[i][3], lon: reaches[i][4] }), score = far / 10 + off;
      if (off < SAME_LAND && far < GAUGE_KM + Math.sqrt(g.area) * 0.02 && (!best || score < best.score)) best = { i, score, index: g.index };
    }
    return best ? [best] : [];
  }).sort((a, b) => a.score - b.score);
  const at = new Map();
  for (const f of fits) if (!at.has(f.i)) at.set(f.i, f.index);
  return at;
}

/** A line of the map lies on a piece no further than this (km) from the straight way between the piece's place and the next one's. */
const LINE_KM = 4;
/**
 * The piece of river each line ({ area, points, guess }) lies on, by number, or
 * -1: the nearest that drains about its land. Where the land was only guessed
 * (landOf) it may be up to `most` times off, and the line takes the piece's.
 */
export function reachesUnder(reaches, net, lines, most = 3) {
  const cells = new Map(), key = (lat, lon) => `${Math.floor(lat * 10)},${Math.floor(lon * 10)}`, placeOf = (i) => ({ lat: reaches[i][3], lon: reaches[i][4] });
  reaches.forEach((_, i) => { const p = placeOf(i), k = key(p.lat, p.lon); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(i); });
  const away = (p, i) => {
    const a = placeOf(i), b = net.down[i] < 0 ? a : placeOf(net.down[i]), wide = Math.cos((p.lat * Math.PI) / 180), dx = (b.lon - a.lon) * wide, dy = b.lat - a.lat;
    const t = dx || dy ? Math.min(1, Math.max(0, ((p.lon - a.lon) * wide * dx + (p.lat - a.lat) * dy) / (dx * dx + dy * dy))) : 0;
    return km(p, { lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon) });
  };
  return lines.map((line) => {
    if (!line.area) return -1;
    const { points } = line, some = [points.length >> 2, points.length >> 1, (points.length * 3) >> 2].map((k) => points[k]), mid = some[1], loose = line.guess ? Math.log(most) : SAME_LAND;
    let best = -1, least = Infinity;
    for (const p of [-1, 0, 1]) for (const q of [-1, 0, 1]) for (const i of cells.get(key(mid.lat + p / 10, mid.lon + q / 10)) ?? []) {
      const off = Math.abs(Math.log(Math.max(reaches[i][2], 0.01) / line.area));
      if (off > loose) continue;
      const far = Math.min(...some.map((s) => away(s, i))), score = far / LINE_KM + off / loose / 2;
      if (far < LINE_KM && score < least) { least = score; best = i; }
    }
    if (best >= 0 && line.guess) line.area = reaches[best][2];
    return best;
  });
}

/** How many times wider the likely range has to be, so that it holds the real flow about eight times in ten (gauges hidden in turn, hide.mjs): between 121 and 97 degrees west farms, dams and dry years count for most, in the south above all. */
export function wideAt(lat, lon) {
  if (lon < -125 || lon > -97) return 1;
  if (lon < -121) return lat < 42 ? 1.2 : 1;
  return lat < 42 ? 1.7 : lat < 49 ? 1.2 : 1.5;
}
