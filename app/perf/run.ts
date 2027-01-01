// What the ?perf tour and the feature check share: the banner, keeping the
// screen on, running each part with its frames and its stopwatch timings, the
// pauses that keep live weather under the forecast server's free limit, and
// the helpers that move the map and wait for it.
import type { AppState } from '../state';
import type { PerfState } from './index';
import { FrameRecorder, nextPaint, round, sleep, type FrameStats } from './frames';
import { ScreenOn } from './wake';
import { stopwatch, type StepStats } from '../../core/perf/stopwatch';
import { apiWeight } from '../data/api-cache';

export interface StepResult {
  name: string;
  /** Where in the test: 'BC', 'World' or 'Features'. */
  group: string;
  frames?: FrameStats;
  /** Plain notes (what the step found), shown on the card. */
  notes: string[];
  /** Numbers for the build machine's runs. */
  data: Record<string, unknown>;
  error?: string;
  /** When the step started and ended (ms on the page's clock), to line it up with a profile. */
  t0?: number;
  t1?: number;
  /** Seconds the page was hidden during the step (the screen went off, another app came up): its numbers are not to be trusted. */
  interruptedSeconds?: number;
  /** The stopwatch's steps during this part, largest total first. */
  timings?: StepStats[];
  /** Requests to the forecast point service, and what they count against its free limit. */
  pointService?: { requests: number; calls: number };
  /** What the app said under the time chart during the step (a layer that did not load, the service busy). */
  said?: string[];
}

export interface FeatureRow {
  feature: string;
  /** 'off': switched off from the setup; 'on': an extra switched on. */
  change: 'off' | 'on';
  view: string;
  /** With the glow off for this measurement. */
  glowOff?: boolean;
  /** The main processor's time for one still frame, without and with the change (median ms). */
  frameCpuMs?: [number | null, number | null];
  /** Time between still frames, without and with the change (ms; cannot read below one screen refresh). */
  frameGapMs?: [number, number];
  /** A two-second pan with the change. */
  pan?: FrameStats;
  /** From the switch until the map settled again (ms; null: not settled in 15 s). */
  switchMs?: number | null;
  /** The app's own busy time from the switch until settled (ms), not counting drawing frames. */
  switchBusyMs?: number;
  error?: string;
  interruptedSeconds?: number;
}

export interface TourResult {
  started: string;
  /** The address's options (?perf, &off=...), so a pasted result says how it was run. */
  address: string;
  userAgent: string;
  screen: string;
  standalone: boolean;
  /** Whether the page has the finer clock (cross-origin isolated). */
  isolated: boolean;
  /** The clock's smallest step on this device (ms): timings shorter than this read as 0 or one step. */
  clockStepMs: number;
  setup: Record<string, unknown>;
  steps: StepResult[];
  features?: FeatureRow[];
  /** Whether the map's frames could be timed (MapLibre's internal frame calls found). */
  frameTiming?: { whole: boolean; drawing: boolean };
  screenOn: { held: boolean; supported: boolean; dropped: number; hiddenSeconds: number };
  memoryMB: number | null;
  done: boolean;
  /**
   * Shown after a reload: the phone reloaded the page during or after the
   * test (Safari does when a page runs out of memory), after this step.
   */
  reloadedAfter?: string;
}

/**
 * The results so far, kept on the phone after every step (Dec 10). Safari
 * reloads a page that runs out of memory; the reloaded page then started a
 * new test and the results were lost (Kaden's iPhone, after the mountain
 * steps). Now the reloaded page shows what was kept instead. Kept until the
 * card is closed or the test is run again.
 */
const KEPT = 'tempest.perf.kept.v1';

export function keptResult(): TourResult | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as TourResult | null;
    return r && Array.isArray(r.steps) ? r : null;
  } catch { return null; }
}

export function dropKept(): void {
  try { localStorage.removeItem(KEPT); } catch { /* storage unavailable */ }
}

const READY_MARKS = ['data-fill', 'data-air-fill', 'data-avalanche-map'];

export function memoryMB(): number | null {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? Math.round(m.usedJSHeapSize / 1e6) : null;
}

/** The clock's smallest step: on phones the browser rounds it (Safari to 1 ms unless the page is isolated). */
function clockStep(): number {
  let min = Infinity;
  for (let k = 0; k < 20; k++) {
    const a = performance.now();
    let b = a;
    while (b === a) b = performance.now();
    min = Math.min(min, b - a);
  }
  return round(min, 3);
}

/**
 * Waits until the map has every piece in view and the app has no request on its way, or the time runs out.
 * Without `state` requests do not count: many layers read the next hours ahead long after their picture is there.
 */
export async function settled(S: AppState, state: PerfState | null, maxMs: number): Promise<number | null> {
  const t0 = performance.now();
  await sleep(100);
  while (performance.now() - t0 < maxMs) {
    const busy = !!state && state.fetches.some((f) => f.status === 0 && !f.error && f.ms === 0);
    if (!busy && S.map.areTilesLoaded() && !S.map.isMoving()) return performance.now() - t0;
    await sleep(50);
  }
  return null;
}

/** A camera move, run to its end. */
export function move(S: AppState, opts: Parameters<AppState['map']['easeTo']>[0]): Promise<void> {
  return new Promise((resolve) => {
    S.map.once('moveend', () => resolve());
    S.map.easeTo({ ...opts, essential: true });
  });
}

/** A flight (out and back in, like a long jump across the map), run to its end. */
export function fly(S: AppState, opts: Parameters<AppState['map']['flyTo']>[0]): Promise<void> {
  return new Promise((resolve) => {
    S.map.once('moveend', () => resolve());
    S.map.flyTo({ ...opts, essential: true });
  });
}

/** Clicks a button and times the first frame drawn after it. */
export async function tap(el: HTMLElement | null): Promise<{ handlerMs: number; responseMs: number } | null> {
  if (!el) return null;
  const t0 = performance.now();
  el.click();
  const t1 = performance.now();
  await nextPaint();
  return { handlerMs: Math.round(t1 - t0), responseMs: Math.round(performance.now() - t0) };
}

/**
 * What one frame of the map costs with the camera still: the map is asked to
 * redraw itself frame after frame. `gapMs`: the time between draws (on a
 * phone it cannot read below one screen refresh, about 17 ms); `cpuMs`: the
 * main processor's part of each frame, from the stopwatch, which has no such
 * floor (null when the frames could not be timed).
 */
export async function drawCost(S: AppState, frames = 12): Promise<{ msPerFrame: number; cpuMs: number | null; frames: number }> {
  await settled(S, null, 15_000);
  return new Promise((resolve) => {
    const times: number[] = [];
    const onRender = () => {
      times.push(performance.now());
      if (times.length > frames) {
        S.map.off('render', onRender);
        const gaps = times.slice(2).map((t, i) => t - times[i + 1]!).sort((a, b) => a - b);
        // The frames' own timings end just after their 'render' (the frame finishes after it): the ones after the first.
        const cpu = stopwatch.ended('Frame: whole frame', times[1]!, performance.now() + 1).sort((a, b) => a - b);
        resolve({ msPerFrame: round(gaps[Math.floor(gaps.length / 2)]!, 1), cpuMs: cpu.length ? round(cpu[Math.floor(cpu.length / 2)]!, 1) : null, frames: gaps.length });
        return;
      }
      S.map.triggerRepaint();
    };
    S.map.on('render', onRender);
    S.map.triggerRepaint();
  });
}

export class Runner {
  readonly result: TourResult;
  readonly rec: FrameRecorder;
  readonly wake = new ScreenOn();
  /** Times at which a layer said its picture was ready. */
  readonly readyTimes: number[] = [];
  private readyObs: MutationObserver;
  private banner = document.createElement('div');
  private peakMemory: number | null = memoryMB();
  private said: string[] = [];
  private sayObs: MutationObserver | null = null;

  /** Why the next part is left out (the check's budget is spent, or it was stopped); null: go on. */
  gate: () => string | null = () => null;
  /** Called after each part. */
  after: (r: StepResult) => void | Promise<void> = () => undefined;

  /** `title`: the test's name on screen. `keepAs`: where the results so far are kept, when not with the speed test's. */
  constructor(readonly S: AppState, readonly state: PerfState, private title = 'Speed test', private keepAs?: (r: TourResult) => void) {
    this.rec = new FrameRecorder(S.map);
    this.readyObs = new MutationObserver((recs) => {
      for (const r of recs) if (document.body.getAttribute(r.attributeName!) === 'ready') this.readyTimes.push(performance.now());
    });
    this.readyObs.observe(document.body, { attributes: true, attributeFilter: READY_MARKS });
    const status = document.getElementById('chart-status');
    if (status) {
      this.sayObs = new MutationObserver(() => { const t = status.textContent?.trim(); if (t) this.said.push(t); });
      this.sayObs.observe(status, { childList: true, characterData: true, subtree: true });
    }
    this.result = {
      started: new Date().toISOString(),
      address: location.search,
      userAgent: navigator.userAgent,
      screen: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`,
      standalone: matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true,
      isolated: globalThis.crossOriginIsolated === true,
      clockStepMs: clockStep(),
      setup: {
        layer: S.active.id,
        terrain3d: S.threeD.on(),
        buildings3d: S.prefs.buildings3d,
        hillshade: S.prefs.hillshade,
        contours: S.prefs.contours,
        stations: S.prefs.stations,
        cameras: S.prefs.cameras,
        mapSettings: S.prefs.mapSettings,
        features: S.prefs.features ?? {},
      },
      steps: [],
      screenOn: { held: false, supported: ScreenOn.supported(), dropped: 0, hiddenSeconds: 0 },
      memoryMB: null,
      done: false,
    };
    state.tour = this.result;
    this.banner.className = 'perf-banner';
  }

  say(s: string): void {
    this.banner.textContent = `${this.title}: ${s} · please don't touch`;
  }

  /**
   * Keeps the screen on. When the phone refuses, the test does not start: a
   * card asks for Auto-Lock to be set to Never, and waits for a tap.
   */
  async begin(): Promise<void> {
    const held = await this.wake.start();
    this.result.screenOn.held = held;
    if (!held) {
      await new Promise<void>((resolve) => {
        const card = document.createElement('div');
        card.className = 'perf-card perf-start-card';
        card.setAttribute('role', 'dialog');
        card.innerHTML = `<div class="perf-title">${this.title}</div>
          <p class="perf-text">This phone would not keep its screen on for the test. So it doesn't turn off halfway, set Auto-Lock to Never first: Settings, then Display &amp; Brightness, then Auto-Lock.</p>
          <p class="perf-text">Then come back and tap Start. Don't touch the screen until the results appear.</p>
          <div class="perf-buttons"><button class="perf-start">Start</button></div>`;
        card.querySelector('.perf-start')!.addEventListener('click', () => { card.remove(); resolve(); });
        document.body.append(card);
      });
      // A tap counts as using the page: the phone may allow it now.
      this.result.screenOn.held = await this.wake.start();
    }
    document.body.append(this.banner);
  }

  /** Runs one part of the test: its frames are recorded by the part itself; the stopwatch, hiding and messages here. */
  async step(name: string, group: string, fn: (r: StepResult) => Promise<void>): Promise<StepResult> {
    const out = this.gate();
    if (out !== null) {
      const r: StepResult = { name, group, notes: [`left out: ${out}`], data: { leftOut: out } };
      this.result.steps.push(r);
      await this.after(r);
      return r;
    }
    this.say(name);
    stopwatch.part = name;
    this.said = [];
    const fetches0 = this.state.fetches.length;
    const r: StepResult = { name, group, notes: [], data: {}, t0: Math.round(performance.now()) };
    try { await fn(r); } catch (err) { r.error = err instanceof Error ? err.message : String(err); }
    const m = memoryMB();
    if (m !== null) { r.data.memoryMB = m; this.peakMemory = Math.max(this.peakMemory ?? 0, m); }
    r.t1 = Math.round(performance.now());
    const hidden = this.wake.hiddenBetween(r.t0!, r.t1);
    if (hidden > 0) {
      r.interruptedSeconds = round(hidden, 1);
      r.notes.push(`interrupted: the screen was off or another app was up for ${round(hidden, 1)} s · don't trust these numbers`);
    }
    r.timings = stopwatch.summary(name).slice(0, 16).map((x) => ({ ...x, totalMs: round(x.totalMs, 1), maxMs: round(x.maxMs, 1), medianMs: round(x.medianMs, 2), p95Ms: round(x.p95Ms, 1) }));
    const api = this.state.fetches.slice(fetches0).filter((f) => /api\.open-meteo\.com/.test(f.url));
    if (api.length) r.pointService = { requests: api.length, calls: round(api.reduce((s, f) => s + apiWeight(f.url), 0), 1) };
    if (this.said.length) r.said = [...new Set(this.said)];
    this.result.steps.push(r);
    await this.after(r);
    this.keep();
    stopwatch.part = 'between';
    await sleep(500);
    return r;
  }

  /** Waits for a ready mark after `since`, or the time runs out; returns ms after `since`. */
  async readyAfter(since: number, maxMs: number): Promise<number | null> {
    while (performance.now() - since < maxMs) {
      const t = this.readyTimes.find((x) => x >= since);
      if (t !== undefined) return t - since;
      await sleep(20);
    }
    return null;
  }

  /**
   * Live weather: before a new place, waits until the point service calls of
   * the last minute are well under its free limit (600 a minute; the app keeps
   * itself under 500), so the test never uses it up. Returns the seconds waited.
   */
  async politePause(maxSeconds = 60): Promise<number> {
    const t0 = performance.now();
    const lastMinute = () => {
      const now = performance.now();
      return this.state.fetches.filter((f) => /api\.open-meteo\.com/.test(f.url) && now - f.start < 60_000).reduce((s, f) => s + apiWeight(f.url), 0);
    };
    while (lastMinute() > 250 && performance.now() - t0 < maxSeconds * 1000) {
      this.say(`waiting ${Math.round((performance.now() - t0) / 1000)} s for the forecast server's free limit`);
      await sleep(1000);
    }
    return round((performance.now() - t0) / 1000, 0);
  }

  finish(): void {
    this.readyObs.disconnect();
    this.sayObs?.disconnect();
    this.banner.remove();
    this.wake.stop();
    this.result.memoryMB = this.peakMemory;
    this.result.screenOn.dropped = this.wake.dropped;
    this.result.screenOn.hiddenSeconds = round(this.wake.hiddenBetween(0, performance.now()), 1);
    this.result.done = true;
    this.keep();
  }

  /** Keeps the results so far on the phone (keptResult). */
  keep(): void {
    if (this.keepAs) { this.keepAs(this.result); return; }
    try { localStorage.setItem(KEPT, JSON.stringify(this.result)); } catch { /* storage full: the last copy stays */ }
  }
}

/** Steps the cursor passed through and which of them the map drew before the next one came. */
export function pairSteps(stepTimes: number[], readyTimes: number[], end: number) {
  let drawn = 0;
  const delays: number[] = [];
  stepTimes.forEach((t, i) => {
    const next = stepTimes[i + 1] ?? end;
    const r = readyTimes.find((x) => x >= t && x < next);
    if (r !== undefined) { drawn++; delays.push(r - t); }
  });
  delays.sort((a, b) => a - b);
  return { steps: stepTimes.length, drawn, medianDelayMs: delays.length ? Math.round(delays[Math.floor(delays.length / 2)]!) : null };
}
