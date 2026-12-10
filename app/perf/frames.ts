// Frame timing for the ?perf tour: how often the screen was drawn while a
// step ran, the slowest 1% of frames and the longest freeze; how much of the
// main processor each map frame took (from the stopwatch); and, for the
// longest freezes, what the app was doing during them.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { stopwatch } from '../../core/perf/stopwatch';

/** One freeze: a gap between two screen updates, and the app's own steps that ran inside it. */
export interface Freeze {
  ms: number;
  /** When it ended, ms on the page's clock. */
  at: number;
  /** The busy steps inside it, largest first (at most five). */
  during: { name: string; ms: number }[];
  /** How much of the freeze the timed steps cover; the rest is the browser's own work or something not timed. */
  timedMs: number;
}

export interface FrameStats {
  /** Seconds the step ran. */
  seconds: number;
  /** Average frames a second. */
  fps: number;
  /** The slowest 1% of frames, as frames a second. */
  low1: number;
  /** The longest gap between two frames, in ms. */
  worstMs: number;
  /** How many times the map itself was drawn. */
  mapDraws: number;
  /** The main processor's time for one map frame (median and slowest 5%), when the stopwatch saw the frames. */
  frameCpuMs: { median: number; p95: number } | null;
  /** The longest freezes (over 100 ms), longest first, at most three. */
  freezes: Freeze[];
  /** Long tasks (over 50 ms of busy code), where the browser reports them (not Safari). */
  longTasks: number | null;
  longTaskMs: number | null;
}

const longTaskSupported = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask');
const FREEZE_MS = 100;

export class FrameRecorder {
  private gaps: number[] = [];
  private last = 0;
  private raf = 0;
  private t0 = 0;
  private draws = 0;
  private frameMs: number[] = [];
  private renderStart = 0;
  private tasks = 0;
  private taskMs = 0;
  private freezes: Freeze[] = [];
  private obs: PerformanceObserver | null = null;
  private onRender = () => { this.draws++; };

  constructor(private map: MapLibreMap) {}

  start(): void {
    this.gaps = [];
    this.draws = 0;
    this.tasks = 0;
    this.taskMs = 0;
    this.freezes = [];
    this.frameMs = [];
    this.t0 = performance.now();
    this.last = this.t0;
    this.renderStart = stopwatch.on ? this.t0 : 0;
    this.map.on('render', this.onRender);
    if (longTaskSupported) {
      this.obs = new PerformanceObserver((list) => { for (const e of list.getEntries()) { this.tasks++; this.taskMs += e.duration; } });
      this.obs.observe({ type: 'longtask', buffered: false });
    }
    const tick = (t: number) => {
      const gap = t - this.last;
      this.gaps.push(gap);
      // A freeze: what ran inside it is looked up now, while the stopwatch still holds it.
      if (gap >= FREEZE_MS && this.gaps.length > 1 && stopwatch.on) this.freeze(this.last, t);
      this.collectFrames(t);
      this.last = t;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private freeze(a: number, b: number): void {
    const w = stopwatch.between(a, b);
    const f: Freeze = {
      ms: Math.round(b - a),
      at: Math.round(b),
      during: w.steps.filter((x) => x.ms >= 1).slice(0, 5).map((x) => ({ name: x.name, ms: Math.round(x.ms) })),
      timedMs: Math.round(w.coveredMs),
    };
    this.freezes.push(f);
    this.freezes.sort((x, y) => y.ms - x.ms);
    this.freezes.length = Math.min(this.freezes.length, 3);
  }

  /** The map frames the stopwatch timed since the last look (each frame's whole time). */
  private collectFrames(t: number): void {
    if (!this.renderStart) return;
    const w = stopwatch.between(this.renderStart, t);
    const whole = w.steps.find((x) => x.name === 'Frame: whole frame');
    if (whole && whole.count) for (let i = 0; i < whole.count; i++) this.frameMs.push(whole.ms / whole.count);
    this.renderStart = t;
  }

  stop(): FrameStats {
    cancelAnimationFrame(this.raf);
    this.collectFrames(performance.now());
    this.map.off('render', this.onRender);
    this.obs?.disconnect();
    const seconds = (performance.now() - this.t0) / 1000;
    // The first gap runs from start() to the first frame: not a frame of its own.
    const gaps = this.gaps.slice(1).sort((a, b) => a - b);
    const p99 = gaps.length ? gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * 0.99))]! : 0;
    const fm = this.frameMs.sort((a, b) => a - b);
    const q = (x: number) => round(fm[Math.min(fm.length - 1, Math.floor(fm.length * x))]!, 1);
    return {
      seconds: round(seconds, 1),
      fps: round(gaps.length / Math.max(0.001, gaps.reduce((s, g) => s + g, 0) / 1000), 1),
      low1: p99 ? round(1000 / p99, 1) : 0,
      worstMs: Math.round(gaps[gaps.length - 1] ?? 0),
      mapDraws: this.draws,
      frameCpuMs: fm.length ? { median: q(0.5), p95: q(0.95) } : null,
      freezes: this.freezes,
      longTasks: longTaskSupported ? this.tasks : null,
      longTaskMs: longTaskSupported ? Math.round(this.taskMs) : null,
    };
  }
}

export const round = (x: number, d = 0) => { const k = 10 ** d; return Math.round(x * k) / k; };

/** Resolves after the next frame has been drawn (two animation frames). */
export const nextPaint = () => new Promise<number>((r) => requestAnimationFrame(() => requestAnimationFrame((t) => r(t))));

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
