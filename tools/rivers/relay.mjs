// The station helper's river part (.github/workflows/stations.yml): writes, on
// the branch "station-data",
//
//   rivers/past.json      BC's live river gauges, each hour of the past three
//                         days: { made, from, gauges: { id: [[level…], [flow…]] } }
//   rivers/forecast.json  the BC River Forecast Centre's 10-day forecast
//                         (CLEVER): { made, step, gauges: { id: { issued, from, q, lo, hi } } }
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
import { atHour, parseClever, STEP } from './forecast.mjs';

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

// ---- the past three days, an hour at a time for all of BC
const was = held('past.json'), last = Math.floor(NOW / H), from = last - HOURS + 1;
const past = Object.fromEntries(gauges.map((g) => [g.id, [0, 1].map((k) => Array.from({ length: HOURS }, (_, i) => was?.gauges[g.id]?.[k][from + i - was.from] ?? null))]));
const got = (i) => gauges.reduce((n, g) => n + (past[g.id][0][i] !== null || past[g.id][1][i] !== null ? 1 : 0), 0);
// Most gauges send once an hour, some two hours late: the newest hours are asked for again.
const missing = Array.from({ length: HOURS }, (_, i) => i).filter((i) => i >= HOURS - 4 || got(i) < gauges.length / 2);
await each(missing, 3, async (i) => {
  const hour = from + i, near = (m) => new Date(hour * H + m * 60_000).toISOString().replace('.000', '');
  try {
    const res = await get(`https://api.weather.gc.ca/collections/hydrometric-realtime/items?f=json&PROV_TERR_STATE_LOC=BC&datetime=${near(-5)}/${near(5)}&limit=10000&properties=STATION_NUMBER,DATETIME,LEVEL,DISCHARGE&skipGeometry=true`);
    for (const [id, v] of atHour((await res.json()).features, hour)) if (past[id]) v.forEach((x, k) => { if (x !== null) past[id][k][i] = x; });
  } catch (e) { failed++; console.error(e.message); }
});
save('past.json', { made: NOW, from, gauges: Object.fromEntries(Object.entries(past).filter(([, v]) => v.some((l) => l.some((x) => x !== null)))) });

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
console.log(`${Object.keys(past).length} gauges, ${missing.length} hours asked, forecast ${due ? 'asked' : 'held'}, ${failed} failures`);
