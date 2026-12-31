// The rivers as one joined system, BC's read from its survey and the rest from
// GEOGLOWS: what lines.mjs and canada.mjs draw and hide.mjs tests. Each line knows the land above it, the flow that land
// would usually yield, and which gauges stand down and up the same water.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromAlbers, km } from './lib.mjs';
import { join as joinLines, landAbove } from './net.mjs';
import { gaugesOn, reachNet } from './reach-net.mjs';
import { cached, each, get, meansOf, parquet, reachesOf, yieldsOf } from './sources.mjs';

const ATLAS = 'https://nrs.objectstore.gov.bc.ca/bchamp/fwapg';
/** Streams with fewer springs above them than this drain less than the smallest river shown. */
const FEWEST_SPRINGS = 15;
/** A gauge stands on a line this near (km) that drains about its land (a third more or less). */
const GAUGE_KM = 1, SAME_LAND = 0.4;

/** An address of the survey without its empty end. */
const short = (code) => (code ?? '').replace(/(-000000)+$/, '');

/** Things by where they are, to ask for those within about `size` degrees of a place. */
export function near(list, placesOf, size) {
  const cells = new Map(), key = (i, j) => `${i},${j}`;
  list.forEach((x, n) => { for (const k of new Set(placesOf(x).map(([lat, lon]) => key(Math.floor(lat / size), Math.floor(lon / size))))) { if (!cells.has(k)) cells.set(k, []); cells.get(k).push(n); } });
  return (lat, lon) => [...new Set([-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(key(Math.floor(lat / size) + i, Math.floor(lon / size) + j)) ?? [])))];
}

/** Reads and joins it all; `gauges` are the app's, in their order. Gives back the lines, how they join, their land and usual flow, and the gauge's number by the line it stands on. */
export async function riverSystem(cache, gauges) {
  mkdirSync(join(cache, 'streams'), { recursive: true });
  const table = await parquet(cache);
  const water = await cached(cache, 'waters.json', async () => Object.fromEntries(await Promise.all(['lakes', 'manmade_waterbodies'].map(async (t) => [t, (await table(`${ATLAS}/fwa_${t}_poly.parquet`, ['waterbody_key'])).map((r) => r.waterbody_key)]))));
  const areas = await cached(cache, 'areas.json', async () => [...new Set((await table(`${ATLAS}/fwa_watershed_groups_poly.parquet`, ['watershed_group_code'])).map((r) => r.watershed_group_code))]);
  const lakes = new Set(water.lakes), dams = new Set(water.manmade_waterbodies);
  const lines = (await each(areas, 6, (area) => cached(cache, `streams/${area}.json`, async () => {
    const at = join(cache, `${area}.parquet`);
    if (!existsSync(at)) writeFileSync(at, await get(`${ATLAS}/fwa_stream_networks_sp/${area}.parquet`, 'bytes'));
    const rows = await table(at, ['blue_line_key', 'watershed_key', 'edge_type', 'downstream_route_measure', 'upstream_route_measure', 'stream_magnitude', 'stream_order', 'waterbody_key', 'gnis_name', 'fwa_watershed_code', 'local_watershed_code', 'GEOMETRY']);
    rmSync(at);
    return rows.filter((r) => r.stream_magnitude >= FEWEST_SPRINGS)
      .map((r) => [r.blue_line_key, r.downstream_route_measure, r.upstream_route_measure, r.stream_magnitude, r.stream_order, (r.GEOMETRY.type === 'LineString' ? r.GEOMETRY.coordinates : r.GEOMETRY.coordinates.flat()).map(([x, y]) => fromAlbers(x, y).map((v) => +v.toFixed(5))),
        r.edge_type, r.waterbody_key ?? 0, r.blue_line_key === r.watershed_key ? 1 : 0, short(r.fwa_watershed_code), short(r.local_watershed_code), r.gnis_name ?? '']);
  }))).flat().map(([river, from, to, springs, , points, edge, body, main, code, spot, name]) => ({ river, from, to, springs, points, edge, main, code, spot, name, lake: lakes.has(body), dam: dams.has(body) }));
  const land = (await each(areas, 6, (area) => cached(cache, `land-${area}.json`, async () => {
    const sums = new Map();
    for (const r of await table(`${ATLAS}/fwa_watersheds_poly/${area}.parquet`, ['fwa_watershed_code', 'local_watershed_code', 'area_ha'])) if (r.fwa_watershed_code) { const k = `${short(r.fwa_watershed_code)}|${short(r.local_watershed_code)}`; sums.set(k, (sums.get(k) ?? 0) + r.area_ha / 100); }
    return [...sums].map(([k, v]) => [k, +v.toFixed(4)]);
  }))).flat();
  const net = joinLines(lines), area = landAbove(lines, land);

  // ---- the gauges' lines
  const lineNear = near(lines, (l) => l.points.map(([lon, lat]) => [lat, lon]), 0.02), at = new Map();
  const known = gauges.map((g, index) => ({ ...g, index })).filter((g) => g.prov === 'BC' && g.area && g.avg).sort((a, b) => a.area - b.area);
  const beside = (g) => lineNear(g.lat, g.lon).filter((i) => lines[i].main && !at.has(i)).map((i) => ({ i, km: Math.min(...lines[i].points.map(([lon, lat]) => km(g, { lat, lon }))) })).filter((x) => x.km < GAUGE_KM);
  for (const g of known) {
    const here = beside(g);
    // The survey ends at BC's border: a river that comes in over it is given the land its gauge says is missing.
    const own = here.filter((x) => lines[x.i].name === g.name).sort((a, b) => area[b.i] - area[a.i])[0];
    if (own && area[own.i] < g.area * Math.exp(-SAME_LAND)) {
      const more = g.area - area[own.i], times = g.area / area[own.i], { code } = lines[own.i], todo = [own.i];
      for (let i = net.down[own.i]; i >= 0; i = net.down[i]) area[i] += more;
      while (todo.length) { const i = todo.pop(); area[i] *= times; todo.push(...net.ups[i].filter((u) => lines[u].code === code)); }
    }
    const best = here.map((x) => ({ ...x, off: Math.abs(Math.log(Math.max(area[x.i], 0.01) / g.area)) })).filter((x) => x.off < SAME_LAND).sort((a, b) => a.km + 2 * a.off - b.km - 2 * b.off)[0];
    if (best) at.set(best.i, g.index);
  }

  // ---- the flow the land would usually yield
  const yields = await yieldsOf(cache), yieldNear = near(yields, ([lat, lon]) => [[lat, lon]], 0.1);
  const mean = lines.map((l, i) => {
    const [lon, lat] = l.points[l.points.length >> 1];
    let best = null;
    for (const n of yieldNear(lat, lon)) { const y = yields[n], score = km({ lat, lon }, { lat: y[0], lon: y[1] }) + 6 * Math.abs(Math.log(y[2] / Math.max(area[i], 0.01))); if (!best || score < best.score) best = { score, y: y[3] }; }
    return best ? area[i] * best.y : 0;
  });
  return { lines, net, area, mean, at };
}

/** The same outside BC, from GEOGLOWS's pieces of river in a box; also gives back the pieces, `reaches`. A gauge's own usual flow, by its number, is its piece's, for the land the gauge says it drains. */
export async function reachSystem(cache, box, gauges) {
  const reaches = await reachesOf(cache, box), mean = await meansOf(cache, reaches);
  const at = gaugesOn(reaches, gauges.map((g, index) => ({ lat: g.lat, lon: g.lon, area: g.pct && g.area, index })).filter((g) => g.area)), { net, lines } = reachNet(reaches);
  for (const i of at.keys()) if (!mean[i]) at.delete(i);
  return { reaches, lines, net, mean, at, means: new Map([...at].map(([i, g]) => [g, +((mean[i] * gauges[g].area) / reaches[i][2]).toPrecision(4)])) };
}
