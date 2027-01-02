// The point API's answers kept on the phone until their run is replaced, so
// reopening the app, switching back to a layer or panning back over the same
// place costs nothing against the API's free limits and shows at once.
// (Open-Meteo's terms ask clients to cache; docs/05-data-sources.md.)
//
// Kept in Cache Storage under the request's own address plus the run it
// belongs to; answers for older runs of the same model are dropped when a
// newer one is stored. Only successful answers are kept.

import { ApiLimitError } from '../../adapters/openmeteo-api/point-series';
import { stopwatch } from '../../core/perf/stopwatch';

const CACHE = 'tempest-api-v1';

// ---- The free limits, kept on this side --------------------------------------
// Open-Meteo counts a request as one call per place, times a tenth of the
// variables (above 10), times the days over 14: 600 calls a minute, 5,000 an
// hour, 10,000 a day. Fast panning and switching used to run into the minute
// limit and lose whole stretches of the forecast. The app now keeps count and
// waits for room instead (a margin below each limit), and remembers the count
// across reloads.

// `pin`: the pin's one request, which the person is waiting for, may use part of the margin the map leaves.
const LIMITS = [{ ms: 60_000, max: 500, pin: 580 }, { ms: 3_600_000, max: 4_500, pin: 4_900 }];
const LOG_KEY = 'tempest.api-log.v1';
/**
 * The day's limit (10,000, reset at midnight UTC). The map's nodes cost 45 to
 * 85 calls a view, a pin 8 (measured Dec 22): a day of moving the map spent it
 * all and new places had no forecast. The map stops earlier and reads the map
 * files, so the pin's requests still go through.
 */
const DAY = { ms: 86_400_000, max: 8_000, pin: 9_700 };

/** What one request counts as (Open-Meteo's own rule). */
export function apiWeight(url: string): number {
  const p = new URL(url).searchParams;
  const places = (p.get('latitude') ?? '').split(',').length;
  const vars = (p.get('hourly') ?? '').split(',').filter(Boolean).length;
  let days = Number(p.get('past_days') ?? 0) + Number(p.get('forecast_days') ?? 0);
  const a = p.get('start_hour'), b = p.get('end_hour');
  if (a && b) days = (Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 86_400_000;
  return places * Math.max(1, vars / 10) * Math.max(1, days / 14);
}

/**
 * The count's clock: the wall clock, kept moving by the page's own timer. With
 * the date held still (the browser tests freeze it at the recording's moment)
 * a minute never passed, so once the count was full every request waited the
 * whole minute (Dec 5: wind zoomed out, one minute per view). On a phone the
 * two agree.
 */
const started = Date.now() - performance.now();
export const clockNow = (): number => Math.max(Date.now(), started + performance.now());

/** Recent requests: [time, weight]. A time ahead of the clock (a page held at an earlier moment) counts as now. */
let log: [number, number][] = (() => {
  try {
    const now = clockNow();
    return (JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]') as [number, number][]).map(([t, w]) => [Math.min(t, now), w]);
  } catch { return []; }
})();

/**
 * How long to wait before a request of this weight fits under every limit (0:
 * now). Exported for tests, with the log passed in.
 */
export function waitFor(weight: number, entries: [number, number][], now: number, forPin = false, limits = LIMITS): number {
  let wait = 0;
  for (const { ms, max: most, pin } of limits) {
    const max = forPin ? pin : most;
    const recent = entries.filter(([t]) => t > now - ms).sort((x, y) => x[0] - y[0]);
    let used = recent.reduce((s, [, w]) => s + w, 0);
    // Oldest first: when enough has aged out of the window, there is room.
    for (const [t, w] of recent) {
      if (used + weight <= max) break;
      used -= w;
      wait = Math.max(wait, t + ms - now);
    }
  }
  const midnight = Math.floor(now / DAY.ms) * DAY.ms;
  const today = entries.reduce((s, [t, w]) => (t >= midnight ? s + w : s), 0);
  // Half a minute past midnight, as after the service's own refusal (limitResets).
  if (today + weight > (forPin ? DAY.pin : DAY.max)) wait = Math.max(wait, midnight + DAY.ms + 30_000 - now);
  return wait;
}

/** How long until this many calls fit under the hour's and the day's limits (0: now), for the automatic check (app/perf/check.ts). */
export const roomIn = (calls: number): number => waitFor(calls, log, clockNow(), false, LIMITS.slice(1));
/** Calls counted since a moment of clockNow(). */
export const callsSince = (t: number): number => log.reduce((s, [at, w]) => (at >= t ? s + w : s), 0);

/**
 * Held back on this side: the request would go over the phone's own count of
 * the free limits for longer than its caller waits. Nothing was sent, so the
 * service itself is not refusing: the pin and other requests may still ask.
 */
export class HeldBackError extends ApiLimitError {}

/**
 * How long the map's requests wait for room under the count (Performance fix
 * 6, Dec 10). Longer than this and the map reads the view's hour from the map
 * files at once (decision "Temperature data", M4) instead of showing nothing
 * for up to 90 s. A save and the pin keep the long wait.
 */
export const MAP_MAX_WAIT = 3_000;

/** Wait for room under the limits, then count the request. Too long a wait (over `maxWaitMs`) counts as refused. */
async function spend(weight: number, maxWaitMs = 90_000, forPin = false) {
  const now = clockNow();
  log = log.filter(([t]) => t > now - DAY.ms);
  const wait = waitFor(weight, log, now, forPin);
  if (wait > maxWaitMs) throw new HeldBackError('API request limit nearly reached (counted on this phone)', new Date(now + wait));
  if (wait > 0) await stopwatch.wait('Point service: held back for the free limit', new Promise((res) => setTimeout(res, wait)));
  // The browser tests' count, shared by every test on the machine, when they ask the live service (e2e/pace.ts).
  // Never on a phone: only a test puts it there.
  const shared = (globalThis as { tempestPace?: (weight: number) => Promise<void> }).tempestPace;
  if (shared) await shared(weight);
  log.push([clockNow(), weight]);
  try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); } catch { /* storage unavailable */ }
}

/** How long the pin's request may go without an answer before it is sent again beside the first, and how many go in all. */
const ASK_AGAIN_MS = 2_500;
const ASKS = 3;
/**
 * The map's request is sent once more, and later: it costs far more of the free limit (an answer usually takes 1 to 2 s).
 * Kaden's check of Jan 2, 2027: one took 15 s, the limit, and the map had no weather for over 20 s.
 */
const MAP_ASK = { asks: 2, after: 5_000 };

/**
 * A request with its whole answer read. An answer can begin and then stop
 * (seen Jan 2, 2027, from the build machine: the first 16 KB, then nothing),
 * so one that has only begun does not count as answered.
 */
export async function wholeAnswer(send: Promise<Response>): Promise<Response> {
  const res = await send;
  const body = await res.arrayBuffer();
  return new Response(body.byteLength ? body : null, { status: res.status, statusText: res.statusText, headers: res.headers });
}

/**
 * The pin's request, sent again on a new try when no answer is in after
 * ASK_AGAIN_MS; the first answer wins and the others are dropped. Some
 * connections to the point service never open (Dec 30, 2026: 7 of 24 from the
 * build machine hung for 14 s, the rest answered in under half a second), and
 * the pin then waited 15 s, while moving it a little, a new request, answered
 * at once. `room`: counts one more request against the free limits, or says
 * there is no room for it. Each try is given up after 15 s.
 */
export function firstAnswer(send: (init: RequestInit) => Promise<Response>, room: () => Promise<boolean>, { asks = ASKS, after = ASK_AGAIN_MS } = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const tries: AbortController[] = [];
    let waiting = 0, answered = false, timer: ReturnType<typeof setTimeout> | undefined;
    const ask = () => {
      const stop = new AbortController();
      const limit = setTimeout(() => stop.abort(new DOMException('No answer in time', 'TimeoutError')), 15_000);
      // Past the browser's own cache after the first: it holds a second request for the same address until the first ends.
      const init: RequestInit = tries.length ? { signal: stop.signal, cache: 'no-store' } : { signal: stop.signal };
      tries.push(stop);
      waiting += 1;
      send(init).then((res) => {
        if (answered) return;
        answered = true;
        clearTimeout(timer);
        for (const t of tries) if (t !== stop) t.abort();
        resolve(res);
      }, (err: unknown) => {
        clearTimeout(limit);
        waiting -= 1;
        // A failure is the caller's to try again, unless another try is still out.
        if (answered || waiting) return;
        answered = true;
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      });
      if (tries.length < asks) timer = setTimeout(() => void again(), after);
    };
    const again = async () => { if (await room() && !answered) ask(); };
    ask();
  });
}

/** A fetch for one model run that answers from the phone when it can. */
/**
 * `maxWaitMs`: how long a request may wait for room under the limits before
 * it counts as refused (a save waits longer than the map does). `forPin`: the
 * pin's own request, let into the margin kept below the limits.
 */
export function cachedFetch(run: Date, maxWaitMs = 90_000, forPin = false): typeof fetch {
  const runKey = run.toISOString();
  return async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const key = `${url}&_run=${encodeURIComponent(runKey)}`;
    let cache: Cache | null = null;
    try { cache = await caches.open(CACHE); } catch { /* no Cache Storage (private window): just fetch */ }
    const hit = await cache?.match(key).catch(() => undefined);
    if (hit) return hit;
    await spend(apiWeight(url), maxWaitMs, forPin);
    // The time limit starts when the request goes, not while it waits for room
    // under the limits (a wait could otherwise use it all up).
    const res = forPin || maxWaitMs === MAP_MAX_WAIT
      ? await firstAnswer((more) => wholeAnswer(fetch(input, { ...init, ...more })), () => spend(apiWeight(url), 0, forPin).then(() => true, () => false), forPin ? {} : MAP_ASK)
      : await fetch(input, init?.signal ? { ...init, signal: AbortSignal.timeout(15_000) } : init);
    if (res.ok && cache) {
      void cache.put(key, res.clone()).then(() => prune(cache!, url, runKey)).catch(() => undefined);
    }
    return res;
  };
}

/** Drop answers for the same model from other runs. */
async function prune(cache: Cache, url: string, runKey: string) {
  const model = new URL(url).searchParams.get('models');
  for (const req of await cache.keys()) {
    const u = new URL(req.url);
    if (u.searchParams.get('models') === model && u.searchParams.get('_run') !== runKey) await cache.delete(req);
  }
}
