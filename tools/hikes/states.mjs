// The states of the US, their outlines and the groups their hikes are worked out
// in (.github/workflows/hikes-us.yml): each group is about as many trails as one
// machine can hold, and neighbours that share trails are together where they can be.
//
//   node tools/hikes/states.mjs             the groups' names, as JSON for the workflow
//   node tools/hikes/states.mjs <group>     its states, as Geofabrik names their files
//
// Outlines: the npm package us-atlas 3 (ISC), made from the US Census Bureau's
// (public domain), about 500 m sharp.
import { pathToFileURL } from 'node:url';

export const GROUPS = {
  california: ['california', 'nevada'],
  northwest: ['washington', 'oregon', 'idaho'],
  rockies: ['colorado', 'utah', 'wyoming', 'montana'],
  southwest: ['arizona', 'new-mexico', 'texas', 'oklahoma'],
  pacific: ['alaska', 'hawaii'],
  plains: ['north-dakota', 'south-dakota', 'nebraska', 'kansas', 'minnesota', 'iowa', 'missouri'],
  lakes: ['wisconsin', 'michigan', 'illinois', 'indiana', 'ohio'],
  appalachia: ['kentucky', 'tennessee', 'west-virginia', 'virginia', 'north-carolina', 'maryland', 'delaware', 'district-of-columbia'],
  south: ['south-carolina', 'georgia', 'florida', 'alabama', 'mississippi', 'arkansas', 'louisiana'],
  northeast: ['pennsylvania', 'new-jersey', 'new-york', 'connecticut', 'rhode-island', 'massachusetts', 'vermont', 'new-hampshire', 'maine'],
};
/** The US: [west, south, east, north]; the Aleutians past 180° are left out. */
export const US_BOX = [-180, 18, -66, 72];
const ATLAS = 'https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/states-10m.json';

/** The state at [lng, lat], as people write it, from the atlas's shared borders. */
export function statesOf(topology) {
  const { scale, translate } = topology.transform;
  const arcs = topology.arcs.map((arc) => { let x = 0, y = 0; return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]); });
  const ring = (ids) => ids.flatMap((i) => (i < 0 ? [...arcs[~i]].reverse() : arcs[i]));
  const states = topology.objects.states.geometries.map((g) => {
    const rings = (g.type === 'Polygon' ? [g.arcs] : g.arcs).flat().map(ring), xs = rings.flat();
    return { name: g.properties.name, rings, box: xs.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]) };
  });
  return ([x, y]) => states.find((s) => x >= s.box[0] && x <= s.box[2] && y >= s.box[1] && y <= s.box[3] && s.rings.reduce((k, r) => k !== holds(r, x, y), false))?.name;
}
function holds(r, x, y) {
  let k = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) k = !k;
  return k;
}
export async function readStates() {
  const res = await fetch(ATLAS);
  if (!res.ok) throw new Error(`the states' outlines: HTTP ${res.status}`);
  return statesOf(await res.json());
}
/** "new-york" as the outlines name it. */
export const stateName = (file) => file.split('-').map((w) => (w === 'of' ? w : w[0].toUpperCase() + w.slice(1))).join(' ');

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(process.argv[2] ? GROUPS[process.argv[2]].join(' ') : JSON.stringify(Object.keys(GROUPS)));
