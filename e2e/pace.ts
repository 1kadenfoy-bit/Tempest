// The tests are polite to the forecast service (Kaden, Dec 10: "The app
// doesn't need to be polite but the testing does").
//
// Open-Meteo's free point service allows each address 600 calls a minute,
// 5,000 an hour and 10,000 a day. Each test opens a fresh browser, and the app
// in it keeps its own count (app/data/api-cache.ts), so several tests at once
// on one machine, or one test after another, could together go over: the
// borders set was recorded on Dec 5 and Dec 10 with refused answers missing,
// and its wind test then failed. Every request a test sends to the live
// service (while recording a set, or WEATHER=live) now waits here for room
// under one count shared by every test process on the machine, kept in a file.
// Recorded weather never reaches the service and never waits.
//
// The forecast requests wait in the app, before they are sent
// (window.tempestPace, called by app/data/api-cache.ts when a test puts it
// there; never on a phone): a request held on its way would use up the app's
// 15 s time limit and count as dropped. The few others (air quality, place
// search) wait on their way (paced).
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Route } from '@playwright/test';
import { apiWeight } from '../app/data/api-cache';

/**
 * Well under the service's limits per machine: GitHub's machines may share an
 * address, and the app in each browser keeps its own count on top.
 */
export const TEST_LIMITS = [{ ms: 60_000, max: 300 }, { ms: 3_600_000, max: 3_000 }];

const DIR = join(process.env.TEMPEST_PACE_DIR ?? tmpdir(), 'tempest-point-pace');
const LOG = join(DIR, 'log.json');
const LOCK = join(DIR, 'lock');

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** The wait before a request of this weight fits under every limit (0: now). */
export function roomIn(weight: number, log: [number, number][], now: number, limits = TEST_LIMITS): number {
  let wait = 0;
  for (const { ms, max } of limits) {
    const recent = log.filter(([t]) => t > now - ms).sort((a, b) => a[0] - b[0]);
    let used = recent.reduce((s, [, w]) => s + w, 0);
    // A request heavier than a whole limit goes when the window is empty.
    for (const [t, w] of recent) {
      if (used + weight <= max) break;
      used -= w;
      wait = Math.max(wait, t + ms - now);
    }
  }
  return wait;
}

/** One process at a time reads and writes the count (a lock folder: making one is all or nothing). */
async function locked<T>(fn: () => T): Promise<T> {
  mkdirSync(DIR, { recursive: true });
  for (;;) {
    try { mkdirSync(LOCK); break; } catch {
      // A lock left by a process that stopped mid-write.
      try { if (Date.now() - statSync(LOCK).mtimeMs > 10_000) rmSync(LOCK, { recursive: true, force: true }); } catch { /* gone already */ }
      await sleep(20);
    }
  }
  try { return fn(); } finally { rmSync(LOCK, { recursive: true, force: true }); }
}

/** Wait for room under the shared count, then count a request of this weight (Open-Meteo's own rule: app/data/api-cache.ts). */
export async function pace(weight: number): Promise<void> {
  let said = false;
  for (;;) {
    const wait = await locked(() => {
      const now = Date.now();
      let log: [number, number][] = [];
      try { log = (JSON.parse(readFileSync(LOG, 'utf8')) as [number, number][]).filter(([t]) => t > now - 3_600_000); } catch { /* no count yet */ }
      const w = roomIn(weight, log, now);
      if (w === 0) { log.push([now, weight]); writeFileSync(LOG, JSON.stringify(log)); }
      return w;
    });
    if (wait === 0) return;
    if (!said) { console.log(`[pace] the forecast service's count is full on this machine: waiting ${Math.ceil(wait / 1000)} s`); said = true; }
    await sleep(Math.min(wait + 50, 5_000));
  }
}

/**
 * Open-Meteo's services other than the forecast points (air quality, place
 * search): counted against the same address, but not by the app's own count.
 * The forecast points wait in the app (window.tempestPace).
 */
export const pacedOnTheWay = (host: string) => host !== 'api.open-meteo.com' && host.endsWith('api.open-meteo.com');

/** Wait for room for a request on its way (pacedOnTheWay). */
export const paceUrl = (url: string) => pace(apiWeight(url));

/**
 * Every request a test sends to the live service waits for room: the app's
 * forecast requests before they go, the others on their way. `live`: no
 * recorded weather in between (WEATHER=live); while recording, e2e/recorded.ts
 * waits on the way for what it asks live.
 */
export async function politeTo(context: BrowserContext, live: boolean): Promise<void> {
  await context.exposeFunction('tempestPace', pace);
  if (live) await context.route((url) => pacedOnTheWay(url.hostname), async (route: Route) => { await paceUrl(route.request().url()); await route.fallback(); });
}
