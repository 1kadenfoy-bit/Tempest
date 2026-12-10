// The stopwatch for the ?perf speed test (Performance section): how long each
// of the app's own steps takes on the device. Off for everyone else: until the
// speed test switches it on, every call returns at once, without reading the
// clock.
//
// Two kinds of time:
// - busy: the main processor is working, and nothing can be drawn meanwhile
//   (unpacking a terrain picture, working out rain or snow, drawing a frame);
// - wait: from asking to having (a download, a worker's answer); the main
//   processor is free meanwhile.
//
// Each timing is filed under the part of the speed test running at the time
// (`part`), and the last few thousand are kept in order, so a freeze can be
// matched with what ran during it (`between`).

export type StepKind = 'busy' | 'wait';

export interface StepStats {
  name: string;
  kind: StepKind;
  count: number;
  totalMs: number;
  maxMs: number;
  medianMs: number;
  p95Ms: number;
}

interface Agg { count: number; total: number; max: number; samples: number[] }

/** How many timings are kept in order (about a minute of a busy pan). */
const RING = 32768;
/** Timings kept per step and part for the median and the slowest 5%. */
const SAMPLES = 2000;

const clock = () => performance.now();

export class Stopwatch {
  /** Switched on by the speed test only. */
  on = false;
  /** The part of the speed test running now. */
  part = '';
  private names: string[] = [];
  private kinds: StepKind[] = [];
  private ids = new Map<string, number>();
  private ringStart = new Float64Array(RING);
  private ringMs = new Float32Array(RING);
  private ringName = new Uint16Array(RING);
  private written = 0;
  private parts = new Map<string, Map<number, Agg>>();

  /** The clock now, or 0 when off. */
  start(): number {
    return this.on ? clock() : 0;
  }

  /** Files the time since `t0` (from `start`) under `name`. */
  stop(name: string, t0: number, kind: StepKind = 'busy'): void {
    if (!this.on || !t0) return;
    this.record(name, t0, clock() - t0, kind);
  }

  /** Files a timing taken elsewhere. */
  record(name: string, startMs: number, ms: number, kind: StepKind = 'busy'): void {
    if (!this.on) return;
    let id = this.ids.get(name);
    if (id === undefined) {
      id = this.names.length;
      this.names.push(name);
      this.kinds.push(kind);
      this.ids.set(name, id);
    }
    const k = this.written % RING;
    this.ringStart[k] = startMs;
    this.ringMs[k] = ms;
    this.ringName[k] = id;
    this.written++;
    let part = this.parts.get(this.part);
    if (!part) this.parts.set(this.part, (part = new Map()));
    let a = part.get(id);
    if (!a) part.set(id, (a = { count: 0, total: 0, max: 0, samples: [] }));
    a.count++;
    a.total += ms;
    if (ms > a.max) a.max = ms;
    // Past SAMPLES, each new timing replaces a random kept one with the right odds (reservoir sampling).
    if (a.samples.length < SAMPLES) a.samples.push(ms);
    else {
      const j = Math.floor(Math.random() * a.count);
      if (j < SAMPLES) a.samples[j] = ms;
    }
  }

  /** Runs `fn` and files its time as busy. */
  time<T>(name: string, fn: () => T): T {
    if (!this.on) return fn();
    const t0 = clock();
    try { return fn(); } finally { this.record(name, t0, clock() - t0, 'busy'); }
  }

  /** `fn` with its every call timed as busy. */
  timed<A extends unknown[], R>(name: string, fn: (...args: A) => R): (...args: A) => R {
    return (...args: A) => (this.on ? this.time(name, () => fn(...args)) : fn(...args));
  }

  /** Files the time until `p` settles, as waiting. */
  wait<T>(name: string, p: Promise<T>): Promise<T> {
    if (!this.on) return p;
    const t0 = clock();
    const done = () => this.record(name, t0, clock() - t0, 'wait');
    p.then(done, done);
    return p;
  }

  /**
   * What kept the main processor busy between two moments: each step's busy
   * time inside them (largest first) and how many times it ran, and how much
   * of the stretch any timed step covered (steps inside steps counted once).
   */
  between(t0: number, t1: number): { steps: { name: string; ms: number; count: number }[]; coveredMs: number } {
    const sums = new Map<number, { ms: number; count: number }>();
    const spans: [number, number][] = [];
    const n = Math.min(this.written, RING);
    for (let i = 1; i <= n; i++) {
      const k = (this.written - i) % RING;
      const s = this.ringStart[k]!;
      const e = s + this.ringMs[k]!;
      const id = this.ringName[k]!;
      // Timings are kept in the order they ended: everything older ended before this one.
      if (e <= t0) break;
      if (this.kinds[id] !== 'busy' || s >= t1) continue;
      const a = Math.max(s, t0), b = Math.min(e, t1);
      const x = sums.get(id) ?? { ms: 0, count: 0 };
      x.ms += b - a;
      x.count++;
      sums.set(id, x);
      spans.push([a, b]);
    }
    spans.sort((x, y) => x[0] - y[0]);
    let covered = 0, end = -Infinity;
    for (const [a, b] of spans) {
      if (b <= end) continue;
      covered += b - Math.max(a, end);
      end = b;
    }
    return {
      steps: [...sums].map(([id, x]) => ({ name: this.names[id]!, ms: x.ms, count: x.count })).sort((a, b) => b.ms - a.ms),
      coveredMs: covered,
    };
  }

  /** Each whole timing of `name` that ended between two moments (its full length, not cut to them). */
  ended(name: string, t0: number, t1: number): number[] {
    const id = this.ids.get(name);
    const out: number[] = [];
    if (id === undefined) return out;
    const n = Math.min(this.written, RING);
    for (let i = 1; i <= n; i++) {
      const k = (this.written - i) % RING;
      const e = this.ringStart[k]! + this.ringMs[k]!;
      if (e < t0) break;
      if (e < t1 && this.ringName[k] === id) out.push(this.ringMs[k]!);
    }
    return out.reverse();
  }

  /** Every step's numbers for one part (or all parts together), largest total first. */
  summary(part?: string): StepStats[] {
    const merged = new Map<number, Agg>();
    for (const [name, p] of this.parts) {
      if (part !== undefined && name !== part) continue;
      for (const [id, a] of p) {
        const m = merged.get(id);
        if (!m) merged.set(id, { count: a.count, total: a.total, max: a.max, samples: [...a.samples] });
        else { m.count += a.count; m.total += a.total; m.max = Math.max(m.max, a.max); m.samples.push(...a.samples); }
      }
    }
    return [...merged].map(([id, a]) => {
      const s = a.samples.sort((x, y) => x - y);
      const at = (q: number) => s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))]! : 0;
      return { name: this.names[id]!, kind: this.kinds[id]!, count: a.count, totalMs: a.total, maxMs: a.max, medianMs: at(0.5), p95Ms: at(0.95) };
    }).sort((a, b) => b.totalMs - a.totalMs);
  }

  /** The parts that have timings, in the order they first had one. */
  partNames(): string[] {
    return [...this.parts.keys()];
  }

  reset(): void {
    this.written = 0;
    this.parts.clear();
  }
}

/** The app's one stopwatch. */
export const stopwatch = new Stopwatch();
