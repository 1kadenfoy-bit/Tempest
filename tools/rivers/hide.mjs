// How far off the estimated flow is (core/rivers/flow.ts): every gauge of the
// BC survey is hidden in turn, its flow told from the others on 24 days of 2023
// and 2024, and set against what it measured. Prints the figures the card and
// "How it's calculated" name.
//
//   node --max-old-space-size=8000 --experimental-strip-types tools/rivers/hide.mjs <cache folder>
//
// Uses the cache folder of lines.mjs, run before it. Source: Water Survey of
// Canada, daily means (api.weather.gc.ca), Open Government Licence – Canada.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flowEstimate } from '../../core/rivers/flow.ts';
import { neighbours } from './lib.mjs';
import { joinedAt } from './net.mjs';
import { cached, each, get } from './sources.mjs';
import { riverSystem } from './system.mjs';

const CACHE = process.argv[2];
if (!CACHE) { console.error('usage: node --experimental-strip-types tools/rivers/hide.mjs <cache folder>'); process.exit(2); }
mkdirSync(join(CACHE, 'days'), { recursive: true });
const { gauges } = JSON.parse(readFileSync('public/rivers/gauges.json', 'utf8')), number = new Map(gauges.map((g, i) => [g.id, i]));
const DAYS = [2023, 2024].flatMap((y) => Array.from({ length: 12 }, (_, m) => `${y}-${String(m + 1).padStart(2, '0')}-${y === 2023 ? '08' : '21'}`));
const days = await each(DAYS, 4, async (day) => {
  const flows = gauges.map(() => NaN);
  for (const [id, q] of await cached(CACHE, `days/${day}.json`, async () => (await get(`https://api.weather.gc.ca/collections/hydrometric-daily-mean/items?f=json&PROV_TERR_STATE_LOC=BC&datetime=${day}&limit=1000&skipGeometry=true&properties=STATION_NUMBER,DISCHARGE`)).features.map((f) => [f.properties.STATION_NUMBER, f.properties.DISCHARGE]).filter((r) => r[1] !== null))) if (number.has(id)) flows[number.get(id)] = q;
  return flows;
});
const { lines, net, mean, at } = await riverSystem(CACHE, gauges), known = gauges.filter((g) => g.pct && g.area && g.mean);
const tries = [...at].flatMap(([line, index]) => {
  const g = gauges[index], rest = new Map(at);
  rest.delete(line);
  const { below, above, beside } = joinedAt(net, lines, rest, line), way = (x) => ({ index: x.gauge, km: x.km });
  const joined = { mean: mean[line], below: below && way(below), above: above.map(way), beside }, near = neighbours(known.filter((x) => x !== g), g, 5).map((n) => ({ index: number.get(n.gauge.id), share: n.share }));
  return days.flatMap((flows) => {
    const est = flows[index] > 0 ? flowEstimate(joined, near, gauges, flows) : null;
    return est ? [{ g, est, km: Math.min(below?.km ?? Infinity, above[0]?.km ?? Infinity), off: Math.abs(Math.log(est.flow / flows[index])), inside: flows[index] >= est.lo && flows[index] <= est.hi }] : [];
  });
});
const at80 = (v, share) => { const s = v.map((x) => x.off).sort((a, b) => a - b); return s.length ? `${Math.round((Math.exp(s[Math.floor(s.length * share)]) - 1) * 100)}%` : '-'; };
const say = (name, v) => console.log(name.padEnd(28), `${new Set(v.map((x) => x.g)).size} gauges, ${v.length} tries: typically ${at80(v, 0.5)} off, 8 in 10 within ${at80(v, 0.8)}; inside the likely range ${Math.round((100 * v.filter((x) => x.inside).length) / v.length)} in 100`);
say('all', tries);
for (const way of ['between', 'fork', 'along', 'nearby']) say(way, tries.filter((x) => x.est.way === way));
const sure = tries.filter((x) => x.est.hi / x.est.flow <= 2.5);
say('shown as one number', sure);
for (const [a, b] of [[0, 10], [10, 30], [30, 80], [80, 500], [500, Infinity]]) say(`nearest gauge ${a} to ${b} km`, tries.filter((x) => x.km >= a && (x.km < b || (b === Infinity && x.km === b))));
