// The station helper's US river part (.github/workflows/stations.yml): writes,
// on the branch "station-data", beside what relay.mjs writes for Canada and in
// the same form,
//
//   rivers/past-<state>.json  a state's river gauges, each hour of the past
//                             three days (US Geological Survey)
//   rivers/forecast-us.json   the National Weather Service's river forecasts:
//                             { made, step, gauges: { id: { issued, from, step, q } } }
//
//   node tools/rivers/relay-us.mjs <folder>
//
// One request gives an hour of every gauge in the country, one for the flows
// and one for the levels; only hours not held yet are asked for, the newest
// first and so many a run. Forecasts come one gauge a request: each run asks
// for those held longest.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseNws, usHour } from './forecast.mjs';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node tools/rivers/relay-us.mjs <folder>'); process.exit(2); }
const H = 3_600_000, NOW = Date.now(), HOURS = 73;
/** Hours and forecasts asked for in one run, and how old a forecast may grow. */
const MOST_HOURS = 14, MOST_FORECASTS = 900, AGAIN = 6 * H;
const dir = join(OUT, 'rivers');
mkdirSync(dir, { recursive: true });
const held = (file) => { try { return existsSync(join(dir, file)) ? JSON.parse(readFileSync(join(dir, file), 'utf8')) : null; } catch { return null; } };
const save = (file, what) => writeFileSync(join(dir, file), JSON.stringify(what));
async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'tempest-station-relay' }, signal: AbortSignal.timeout(90_000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt >= 3) throw new Error(`${url}: ${e.message}`, { cause: e });
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}
async function each(list, atOnce, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: atOnce }, async () => { while (queue.length) await work(queue.shift()); }));
}
const gauges = JSON.parse(readFileSync(new URL('../../public/rivers/gauges-us.json', import.meta.url), 'utf8')).gauges;
let failed = 0;

// ---- the past three days
const states = [...new Set(gauges.map((g) => g.prov))], last = Math.floor(NOW / H), from = last - HOURS + 1, past = {};
for (const state of states) {
  const was = held(`past-${state}.json`);
  for (const g of gauges) if (g.prov === state) past[g.id] = [0, 1].map((k) => Array.from({ length: HOURS }, (_, i) => was?.gauges[g.id]?.[k][from + i - was.from] ?? null));
}
// Most gauges send once an hour, some late: an hour is asked for again until it was asked for this long (hours) after it.
const LATE = 4, done = new Set(held('hours-us.json')?.done ?? []);
const missing = Array.from({ length: HOURS }, (_, i) => HOURS - 1 - i).filter((i) => !done.has(from + i)).slice(0, MOST_HOURS);
await each(missing, 3, async (i) => {
  try {
    for (const [k, what] of ['00065', '00060'].entries()) {
      const got = await get(`https://api.waterdata.usgs.gov/ogcapi/v0/collections/continuous/items?f=json&parameter_code=${what}&time=${new Date((from + i) * H).toISOString().replace('.000', '')}&limit=50000&properties=monitoring_location_id,value&skipGeometry=true`);
      for (const [id, v] of usHour(got?.features ?? [], k === 0 ? 'level' : 'flow')) if (past[id]) past[id][k][i] = v;
    }
    if (last - (from + i) >= LATE) done.add(from + i);
  } catch (e) { failed++; console.error(e.message); }
});
for (const state of states) save(`past-${state}.json`, { made: NOW, from, gauges: Object.fromEntries(gauges.filter((g) => g.prov === state).map((g) => [g.id, past[g.id]]).filter(([, v]) => v.some((l) => l.some((x) => x !== null)))) });
save('hours-us.json', { done: [...done].filter((h) => h >= from) });

// ---- the forecasts
const old = held('forecast-us.json')?.gauges ?? {}, asked = held('asked-us.json') ?? {}, next = {};
const due = gauges.filter((g) => g.lid && NOW - (asked[g.id] ?? 0) > AGAIN).sort((a, b) => (asked[a.id] ?? 0) - (asked[b.id] ?? 0)).slice(0, MOST_FORECASTS), dueIds = new Set(due.map((g) => g.id));
for (const g of gauges) if (old[g.id] && !dueIds.has(g.id)) next[g.id] = old[g.id];
await each(due, 5, async (g) => {
  try {
    const got = parseNws(await get(`https://api.water.noaa.gov/nwps/v1/gauges/${g.lid}/stageflow/forecast`));
    if (got) next[g.id] = got;
    asked[g.id] = NOW;
  } catch (e) { failed++; console.error(e.message); if (old[g.id]) next[g.id] = old[g.id]; }
});
// Its hours all gone: nothing left to show.
save('forecast-us.json', { made: NOW, step: 6, gauges: Object.fromEntries(Object.entries(next).filter(([, f]) => f.from + (f.q.length - 1) * f.step >= NOW / H)) });
save('asked-us.json', asked);
console.log(`US rivers: ${missing.length} hours and ${due.length} forecasts asked, ${Object.keys(next).length} forecasts held, ${failed} failures`);
