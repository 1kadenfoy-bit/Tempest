// How far off the estimated flow is (core/rivers/flow.ts): every gauge on a
// joined river is hidden in turn, its flow told from the others on some days,
// and set against what it measured. Prints the figures the card and "How it's
// calculated" name.
//
//   node --max-old-space-size=8000 --experimental-strip-types tools/rivers/hide.mjs <cache folder>
//
// It tests BC with the cache folder of lines.mjs, run before it; with --canada
// the rest of Canada and with --us the United States, each with the cache
// folder of canada.mjs. Sources: Water Survey of Canada, daily means
// (api.weather.gc.ca), Open Government Licence – Canada, 24 days of 2023 and
// 2024; the US Geological Survey's daily means that usa.mjs keeps, public
// domain, 24 days from 2023 on.
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flowEstimate } from '../../core/rivers/flow.ts';
import { neighbours } from './lib.mjs';
import { joinedAt } from './net.mjs';
import { wideAt } from './reach-net.mjs';
import { BOX, cached, each, get, US_BOX } from './sources.mjs';
import { reachSystem, riverSystem } from './system.mjs';

const CACHE = process.argv[2], US = process.argv.includes('--us'), CANADA = process.argv.includes('--canada');
if (!CACHE) { console.error('usage: node --experimental-strip-types tools/rivers/hide.mjs <cache folder> [--canada | --us]'); process.exit(2); }
mkdirSync(join(CACHE, 'days'), { recursive: true });
const { gauges } = JSON.parse(readFileSync(`public/rivers/gauges${US ? '-us' : ''}.json`, 'utf8')), number = new Map(gauges.map((g, i) => [g.id, i]));
const flowsOf = (rows) => { const flows = gauges.map(() => NaN); for (const [id, q] of rows) if (number.has(id) && q !== null) flows[number.get(id)] = q; return flows; };
async function daysOf() {
  if (US) {
    const all = readdirSync(join(CACHE, 'days')).filter((f) => Number.parseInt(f, 10) * 864e5 >= Date.UTC(2023, 0)).sort();
    // A file holds five days; the third is taken.
    return Array.from({ length: 24 }, (_, k) => flowsOf(Object.entries(JSON.parse(readFileSync(join(CACHE, 'days', all[Math.floor((k * all.length) / 24)]), 'utf8'))).map(([id, v]) => [id, v[2]])));
  }
  const dates = [2023, 2024].flatMap((y) => Array.from({ length: 12 }, (_, m) => `${y}-${String(m + 1).padStart(2, '0')}-${y === 2023 ? '08' : '21'}`));
  return each(dates, 4, async (day) => flowsOf(await cached(CACHE, `days/${day}.json`, async () => (await get(`https://api.weather.gc.ca/collections/hydrometric-daily-mean/items?f=json${CANADA ? '' : '&PROV_TERR_STATE_LOC=BC'}&datetime=${day}&limit=5000&skipGeometry=true&properties=STATION_NUMBER,DISCHARGE`)).features.map((f) => [f.properties.STATION_NUMBER, f.properties.DISCHARGE]))));
}
const days = await daysOf(), outside = US || CANADA;
const { lines, net, mean, at, means } = await (outside ? reachSystem(CACHE, US ? US_BOX : BOX, gauges) : riverSystem(CACHE, gauges));
if (outside) for (const [i, m] of means) gauges[i].mean ??= m;
const known = gauges.filter((g) => g.pct && g.area && g.mean);
const tries = [...at].filter(([, index]) => !CANADA || gauges[index].prov !== 'BC').flatMap(([line, index]) => {
  const g = gauges[index], rest = new Map(at);
  rest.delete(line);
  const { below, above, beside } = joinedAt(net, lines, rest, line), way = (x) => ({ index: x.gauge, km: x.km });
  const joined = { mean: outside ? means.get(index) : mean[line], below: below && way(below), above: above.map(way), beside, wide: outside ? wideAt(g.lat, g.lon) : 1 }, near = neighbours(known.filter((x) => x !== g), g, 5).map((n) => ({ index: number.get(n.gauge.id), share: n.share }));
  return days.flatMap((flows) => {
    const est = flows[index] > 0 ? flowEstimate(joined, near, gauges, flows) : null;
    return est ? [{ g, est, km: Math.min(below?.km ?? Infinity, above[0]?.km ?? Infinity), off: Math.abs(Math.log(est.flow / flows[index])), inside: flows[index] >= est.lo && flows[index] <= est.hi }] : [];
  });
});
const at80 = (v, share) => { const s = v.map((x) => x.off).sort((a, b) => a - b); return s.length ? `${Math.round((Math.exp(s[Math.floor(s.length * share)]) - 1) * 100)}%` : '-'; };
const say = (name, v) => v.length && console.log(name.padEnd(28), `${new Set(v.map((x) => x.g)).size} gauges, ${v.length} tries: typically ${at80(v, 0.5)} off, 8 in 10 within ${at80(v, 0.8)}; inside the likely range ${Math.round((100 * v.filter((x) => x.inside).length) / v.length)} in 100`);
say('all', tries);
for (const way of ['between', 'fork', 'along', 'nearby']) say(way, tries.filter((x) => x.est.way === way));
const sure = tries.filter((x) => x.est.hi / x.est.flow <= 2.5);
say('shown as one number', sure);
for (const [a, b] of [[0, 10], [10, 30], [30, 80], [80, 500], [500, Infinity]]) say(`nearest gauge ${a} to ${b} km`, tries.filter((x) => x.km >= a && (x.km < b || (b === Infinity && x.km === b))));
if (outside) for (const [name, w, e] of [['west of 121 W', -180, -121], ['121 to 97 W', -121, -97], ['east of 97 W', -97, 0]]) for (const [part, a, b] of [['south of 42 N', 0, 42], ['42 N and up', 42, 90]]) say(`${name}, ${part}`, tries.filter(({ g }) => g.lon >= w && g.lon < e && g.lat >= a && g.lat < b));
