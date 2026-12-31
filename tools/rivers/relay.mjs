// The station helper's river part (.github/workflows/stations.yml): writes, on
// the branch "station-data",
//
//   rivers/past.json      BC's live river gauges, each hour of the past three
//                         days; past-<province>.json the same for each other
//                         province and territory: { made, from, gauges: { id: [[level…], [flow…]] } }
//   rivers/forecast.json  the BC River Forecast Centre's 10-day forecast
//                         (CLEVER): { made, step, gauges: { id: { issued, from, q, lo, hi } } }
//   rivers/year/<id>.json one gauge's flow, the average of each day of the
//                         past year, once a day: { from, flow: [m³/s…] }, days
//                         counted since 1970. wateroffice.ec.gc.ca lets no web
//                         page read it, and api.weather.gc.ca holds only the
//                         past month and the years already checked.
//
//   node tools/rivers/relay.mjs <folder>
//
// Hours are counted since 1970, levels are metres on the gauge's own zero and
// flows m³/s. The app asks for a gauge's newest reading itself: these files are
// for the whole map at once, and for the forecast, whose server lets no web
// page read it. An hour already held is not asked for again, and a forecast
// file is asked for every six hours, with the date of the copy held.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { atHour, parseClever, parseDaily, STEP } from './forecast.mjs';

const OUT = process.argv[2];
if (!OUT) { console.error('usage: node tools/rivers/relay.mjs <folder>'); process.exit(2); }
const H = 3_600_000, NOW = Date.now(), HOURS = 73, AGAIN = 6 * H - 10 * 60_000;
const AGENT = 'tempest-station-relay';
const dir = join(OUT, 'rivers');
mkdirSync(dir, { recursive: true });
const held = (file) => { try { return existsSync(join(dir, file)) ? JSON.parse(readFileSync(join(dir, file), 'utf8')) : null; } catch { return null; } };
const save = (file, what) => writeFileSync(join(dir, file), JSON.stringify(what));

async function get(url, headers = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': AGENT, ...headers }, signal: AbortSignal.timeout(60_000) });
      if (res.status === 304 || res.status === 404) return res;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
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

const gauges = JSON.parse(readFileSync(new URL('../../public/rivers/gauges.json', import.meta.url), 'utf8')).gauges;
let failed = 0;

// ---- the past three days, an hour at a time for all of Canada
const pastFile = (prov) => (prov === 'BC' ? 'past.json' : `past-${prov}.json`), provinces = [...new Set(gauges.map((g) => g.prov))];
const last = Math.floor(NOW / H), from = last - HOURS + 1, past = {};
for (const prov of provinces) {
  const was = held(pastFile(prov));
  for (const g of gauges) if (g.prov === prov) past[g.id] = [0, 1].map((k) => Array.from({ length: HOURS }, (_, i) => was?.gauges[g.id]?.[k][from + i - was.from] ?? null));
}
// Most gauges send once an hour, some hours late: an hour is asked for again
// until it was asked for this long (hours) after it.
const LATE = 5, done = new Set(held('hours.json')?.done ?? []);
const missing = Array.from({ length: HOURS }, (_, i) => i).filter((i) => !done.has(from + i));
await each(missing, 3, async (i) => {
  const hour = from + i, near = (m) => new Date(hour * H + m * 60_000).toISOString().replace('.000', '');
  try {
    const res = await get(`https://api.weather.gc.ca/collections/hydrometric-realtime/items?f=json&datetime=${near(-5)}/${near(5)}&limit=10000&properties=STATION_NUMBER,DATETIME,LEVEL,DISCHARGE&skipGeometry=true`);
    for (const [id, v] of atHour((await res.json()).features, hour)) if (past[id]) v.forEach((x, k) => { if (x !== null) past[id][k][i] = x; });
    if (last - hour >= LATE) done.add(hour);
  } catch (e) { failed++; console.error(e.message); }
});
for (const prov of provinces) save(pastFile(prov), { made: NOW, from, gauges: Object.fromEntries(gauges.filter((g) => g.prov === prov).map((g) => [g.id, past[g.id]]).filter(([, v]) => v.some((l) => l.some((x) => x !== null)))) });
save('hours.json', { done: [...done].filter((h) => h >= from) });

// ---- the forecast
const old = held('forecast.json'), due = !old || NOW - old.asked > AGAIN;
if (due) {
  const next = {};
  await each(gauges.filter((g) => g.fc), 4, async (g) => {
    const mine = old?.gauges[g.id];
    try {
      const res = await get(`https://bcrfc.env.gov.bc.ca/freshet/clever/${g.id}.CSV`, mine?.dated ? { 'if-modified-since': mine.dated } : {});
      if (res.status === 200) next[g.id] = { ...parseClever(await res.text()), dated: res.headers.get('last-modified') ?? undefined };
      else if (res.status === 304 && mine) next[g.id] = mine;
    } catch (e) { failed++; console.error(e.message); if (mine) next[g.id] = mine; }
  });
  // Its hours all gone: nothing left to show.
  const ahead = Object.fromEntries(Object.entries(next).filter(([, f]) => f.from + (f.q.length - 1) * STEP >= NOW / H));
  save('forecast.json', { made: NOW, asked: NOW, step: STEP, gauges: ahead });
}
// ---- the past year, a day at a time
const DAY = 24 * H, DAYS = 367, asked = held('year/asked.json');
const flowing = gauges.filter((g) => g.mon);
if (!asked || NOW > asked.next || asked.gauges !== flowing.length) {
  mkdirSync(join(dir, 'year'), { recursive: true });
  const today = Math.floor(NOW / DAY), first = today - DAYS + 1, batches = [], date = (day) => new Date(day * DAY).toISOString().slice(0, 10);
  for (let i = 0; i < flowing.length; i += 20) batches.push(flowing.slice(i, i + 20));
  let missed = 0;
  await each(batches, 2, async (batch) => {
    try {
      const res = await get(`https://wateroffice.ec.gc.ca/services/real_time_data/csv/inline?${batch.map((g) => `stations[]=${g.id}`).join('&')}&parameters[]=6&start_date=${date(first)}%2000:00:00&end_date=${date(today + 1)}%2000:00:00`);
      if (res.status !== 200) throw new Error(`the past year: HTTP ${res.status}`);
      for (const [id, days] of parseDaily(await res.text())) save(`year/${id}.json`, { from: first, flow: Array.from({ length: DAYS }, (_, i) => days.get(first + i) ?? null) });
    } catch (e) { missed++; failed++; console.error(e.message); }
  });
  // Every day, or three hours on where some did not come; those gauges keep their last copy.
  save('year/asked.json', { made: NOW, gauges: flowing.length, next: NOW + (missed ? 3 : 23) * H });
  console.log(`the past year: ${batches.length - missed} of ${batches.length} requests`);
}
console.log(`${Object.keys(past).length} gauges, ${missing.length} hours asked, forecast ${due ? 'asked' : 'held'}, ${failed} failures`);
