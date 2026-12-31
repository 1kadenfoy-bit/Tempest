// The survey's lines as one river system (lines.mjs): what each line flows
// into, the land above it, and the gauges met first going down and going up.
// Pure, tested in rivers.test.ts.

/** A line: { river, from, to, springs, points (going up), main, code, spot, dam }. `code` is the
 * survey's address of the river ("900-105574"), `spot` that of the place on it ("900-105574-430000"). */

/** Gauges further along the river than this (km) say nothing of a place. */
const FAR = 500;
const spotKey = ([lon, lat]) => `${lon},${lat}`;

/** For each line the number of the line it flows into (-1 at the sea), and the lines that flow into it. */
export function join(lines) {
  const tops = new Map();
  lines.forEach((l, i) => { const k = spotKey(l.points.at(-1)); if (!tops.has(k)) tops.set(k, []); tops.get(k).push(i); });
  // Where a river splits round an island, its main line carries on.
  const best = (a, b) => (lines[a].main !== lines[b].main ? (lines[a].main ? a : b) : lines[a].springs >= lines[b].springs ? a : b);
  const down = lines.map((l, i) => { const below = (tops.get(spotKey(l.points[0])) ?? []).filter((k) => k !== i); return below.length ? below.reduce(best) : -1; });
  const ups = lines.map(() => []);
  down.forEach((d, i) => { if (d >= 0) ups[d].push(i); });
  return { down, ups };
}

/** The land above each line (km²), from the survey's pieces of land ["river's address|place's address", km²]. */
export function landAbove(lines, land) {
  const rivers = new Map(lines.map((l) => [l.code, new Map()]));
  for (const [key, km2] of land) {
    const [code, spot] = key.split('|');
    const parts = (spot || code).split('-'), own = code.split('-').length;
    let at = parts[0];
    for (let n = 1; n <= parts.length; n++) {
      const river = rivers.get(at), next = parts[n] ?? '000000';
      // Land beside the river itself counts from its place up; a side stream's from just below, as a place's address is that of the stream coming in at its lower end.
      if (river && n <= own) { const k = Number(next) + (n < own ? -0.5 : 0); river.set(k, (river.get(k) ?? 0) + km2); }
      if (n < parts.length) at += `-${parts[n]}`;
    }
  }
  const sums = new Map([...rivers].map(([code, at]) => {
    const list = [...at].sort((a, b) => b[0] - a[0]);
    let sum = 0;
    return [code, list.map(([k, km2]) => [k, sum += km2])];
  }));
  return lines.map((l) => {
    const list = sums.get(l.code), k = Number((l.spot || l.code).split('-')[l.code.split('-').length] ?? 0);
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid][0] >= k) lo = mid + 1; else hi = mid; }
    return lo ? list[lo - 1][1] : 0;
  });
}

/** The first gauge met going down from a line, its own first, and how far (km); null with none, or with a dam's lake between. `at` tells which gauge stands on a line. */
export function gaugeBelow(net, lines, at, from, most) {
  if (at.has(from)) return { gauge: at.get(from), km: 0 };
  let km = 0;
  for (let i = net.down[from]; i >= 0; i = net.down[i]) {
    if (lines[i].dam) return null;
    km += (lines[i].to - lines[i].from) / 1000;
    if (km > most) return null;
    if (at.has(i)) return { gauge: at.get(i), km };
  }
  return null;
}
/** The first gauge up each branch above a line, with how far, none past a dam's lake. */
export function gaugesAbove(net, lines, at, from, most) {
  const out = [], todo = net.ups[from].map((i) => [i, 0]);
  while (todo.length) {
    const [i, km] = todo.pop();
    if (lines[i].dam || km > most) continue;
    if (at.has(i)) { out.push({ gauge: at.get(i), km }); continue; }
    const next = km + (lines[i].to - lines[i].from) / 1000;
    for (const u of net.ups[i]) todo.push([u, next]);
  }
  return out.sort((a, b) => a.km - b.km);
}

/** What the flow at a line can be told from (core/rivers/flow.ts): the gauges below and above, and those on the other branches of the one below. */
export function joinedAt(net, lines, at, from) {
  const below = gaugeBelow(net, lines, at, from, FAR), above = gaugesAbove(net, lines, at, from, FAR);
  const mine = new Set(above.map((g) => g.gauge)), beside = below ? gaugesAbove(net, lines, at, [...at].find(([, g]) => g === below.gauge)[0], FAR * 2).map((g) => g.gauge).filter((g) => !mine.has(g)) : [];
  return { below, above, beside };
}
