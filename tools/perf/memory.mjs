// Memory along the ?perf tour on the build machine (Performance task 16, Dec 11).
// Safari reports no memory, so the phone's reloads are measured here: every
// 2 s, the memory of the page's own process and of the graphics process (on
// Linux, their share of the machine's memory, from /proc), and each part of
// the page: the page itself and every worker (the map's, the contour lines',
// rain or snow, the weather grid), as script memory plus the data held in
// arrays.
//
//   node tools/perf/memory.mjs [--url=http://localhost:4173/?perf]
//        [--weather=recorded|everywhere|<set>] [--kaden] [--gc]
//        [--out=<file.json>]
//
// --kaden starts with Kaden's setup (tools/perf/kaden-setup.mjs: 3D, sun and
// shadows on). --gc asks each part to clean up before reading it, so what is
// left is what the app holds on to; without it the numbers include what is
// waiting to be cleaned up, as on the phone. Run one at a time: the process
// figures add up every browser on the machine. Linux only (/proc).
/* global window, document */
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { KADEN } from './kaden-setup.mjs';

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k) => process.argv.includes(`--${k}`);
const url = arg('url', 'http://localhost:4173/?perf');
const weather = arg('weather', 'everywhere');
const out = arg('out', '');
const gc = flag('gc');
const PORT = 9333;

/** A process's share of the machine's memory, in MB. */
function pss(pid) {
  try { const m = /Pss:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8')); return m ? Number(m[1]) / 1024 : 0; } catch { return 0; }
}
function processes() {
  const r = { page: 0, graphics: 0 };
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    let cmd; try { cmd = readFileSync(`/proc/${d}/cmdline`, 'utf8'); } catch { continue; }
    if (/--type=renderer/.test(cmd)) r.page += pss(d);
    else if (/--type=gpu-process/.test(cmd)) r.graphics += pss(d);
  }
  return { page: Math.round(r.page), graphics: Math.round(r.graphics) };
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--remote-debugging-port=${PORT}`] });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
  geolocation: { latitude: 49.3895, longitude: -122.948 }, permissions: ['geolocation', 'clipboard-read', 'clipboard-write'],
});
if (weather !== 'live') await (await import('./recorded.mjs')).useRecordedWeather(context, weather === 'recorded' ? 'default' : weather);
if (flag('kaden')) {
  await context.addInitScript((p) => {
    const key = 'tempest.prefs.v1';
    if (sessionStorage.getItem('perf-prefs-set')) return;
    const cur = JSON.parse(localStorage.getItem(key) ?? '{}');
    localStorage.setItem(key, JSON.stringify({ ...cur, ...p, mapSettings: { ...(cur.mapSettings ?? {}), ...(p.mapSettings ?? {}) } }));
    sessionStorage.setItem('perf-prefs-set', '1');
  }, KADEN);
}
const page = await context.newPage();

// The browser's own protocol, for every worker as well as the page.
const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let mid = 0;
const waiters = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); } });
const send = (method, params = {}, sessionId) => new Promise((resolve) => {
  const id = ++mid;
  waiters.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  setTimeout(() => { if (waiters.delete(id)) resolve({ error: 'timeout' }); }, 10_000);
});
const sessions = new Map();
/** Each part's memory in MB: the page and every worker, named by the worker's name or file. */
async function parts() {
  const t = await send('Target.getTargets');
  const r = {};
  for (const ti of t.result?.targetInfos ?? []) {
    if (!['worker', 'page'].includes(ti.type) || !/localhost|blob:/.test(ti.url)) continue;
    let sid = sessions.get(ti.targetId);
    if (!sid) {
      sid = (await send('Target.attachToTarget', { targetId: ti.targetId, flatten: true })).result?.sessionId;
      if (!sid) continue;
      sessions.set(ti.targetId, sid);
    }
    if (gc) await send('HeapProfiler.collectGarbage', {}, sid);
    const h = (await send('Runtime.getHeapUsage', {}, sid)).result;
    if (!h) continue;
    // The contour lines' worker (maplibre-contour) is the one started from a blob; the others are named or have a file.
    const name = ti.type === 'page' ? 'page' : /^blob:/.test(ti.url) ? 'contour lines' : (ti.title || ti.url).split('/').pop().slice(0, 24);
    r[name] = (r[name] ?? 0) + Math.round((h.usedSize + (h.backingStorageSize ?? 0)) / 1e6);
  }
  return r;
}

const t0 = Date.now();
await page.goto(url, { waitUntil: 'commit' });
void page.locator('.perf-start').click({ timeout: 10 * 60_000 }).catch(() => undefined);
const samples = [];
for (let done = false; !done && Date.now() - t0 < 90 * 60_000;) {
  await new Promise((r) => setTimeout(r, 2000));
  try {
    const st = await page.evaluate(() => {
      const t = window.tempestPerf?.tour;
      return { done: t?.done === true, step: document.querySelector('.perf-banner')?.textContent?.replace(/^Speed test: | · please don't touch$/g, '') ?? '' };
    });
    done = st.done;
    const x = { s: Math.round((Date.now() - t0) / 1000), step: st.step, ...processes(), parts: await parts() };
    samples.push(x);
    console.log(`${String(x.s).padStart(4)} s  page process ${x.page} MB, graphics ${x.graphics} MB | ${x.step} | ${JSON.stringify(x.parts)}`);
  } catch (e) { console.log('no reading:', e.message); }
}
await browser.close();

// The most each step reached.
const steps = [];
for (const x of samples) {
  if (/^waiting/.test(x.step)) continue;
  let s = steps.find((y) => y.step === x.step);
  if (!s) steps.push(s = { step: x.step, page: 0, graphics: 0, parts: {} });
  s.page = Math.max(s.page, x.page);
  s.graphics = Math.max(s.graphics, x.graphics);
  for (const [k, v] of Object.entries(x.parts)) s.parts[k] = Math.max(s.parts[k] ?? 0, v);
}
console.log('\nThe most each step reached (MB):');
for (const s of steps) console.log(`${s.step.padEnd(30)} page process ${String(s.page).padStart(5)}, graphics ${String(s.graphics).padStart(4)} | ${Object.entries(s.parts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
const peak = Math.max(...samples.map((x) => x.page));
console.log(`Highest, the page's process: ${peak} MB`);
if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ url, weather, gc, kaden: flag('kaden'), samples, steps }, null, 1)); }
