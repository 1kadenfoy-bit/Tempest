// A recording of real use (Kaden, Dec 27: "a recording tool that watch's how u
// use the app and records performance so we can see the best way to make it
// feel even snapper"): what one holds, and how it is boiled down to the
// slowest things first. No UI and no clock: app/perf/recorder.ts fills it.
//
// It never holds a place: no coordinates, no names, no addresses of map pieces.

export interface Freeze {
  ms: number;
  /** The app's own steps inside it, largest first. */
  during: { name: string; ms: number }[];
  /** The part no timed step covers. */
  untimedMs: number;
  /**
   * The code that ran, where the browser says (Chrome): file, function, position. Of its time, `layoutMs` went on
   * laying the page out and `pausedMs` on waiting; `after`: the answer it was waiting for, where that is what started it.
   */
  scripts?: { at: string; ms: number; layoutMs?: number; pausedMs?: number; after?: string }[];
}

/** One thing the person did: a tap, a drag, a move of the map. */
export interface Action {
  what: string;
  /** The layer it was done on (the one tapped from, when it changed the layer). */
  layer: string;
  /** Seconds since the app opened. */
  at: number;
  zoom: number;
  tilt: number;
  /** Moves only: how long the map moved, and the pictures a second meanwhile. */
  move?: { seconds: number; fps: number; mapFps: number };
  /** Taps only: from lifting the finger to the next picture. */
  answerMs?: number;
  /** From the end of the touch until the map had everything in view; null: not within the wait. Missing: the next touch came first. */
  settledMs?: number | null;
  /** The longest the screen stood still. */
  worstMs: number;
  freezes: Freeze[];
  /** The app's own steps meanwhile, largest first. */
  steps: { name: string; ms: number }[];
  /** Downloads finished meanwhile. */
  downloads: number;
}

export interface Host { count: number; totalMs: number; maxMs: number; kB: number }

/** One opening of the app: a recording goes on when the app is closed and opened again. */
export interface Session {
  started: string;
  seconds: number;
  /** How the app opened, when the recording was already on: ms since the page was asked for. */
  open?: Record<string, number | undefined>;
  /** Still recording on screen when last heard of, and never told it was closing: likely a crash. */
  cutOff?: boolean;
  /** Time with nobody touching: how often the map was drawn, and the freezes. */
  untouched: { seconds: number; mapDraws: number; freezes: Freeze[]; /** The same by layer, for what a layer costs the battery left alone (from Dec 31). */ byLayer?: Record<string, { seconds: number; mapDraws: number }> };
  /** The whole time on screen by layer, touched or not: what each costs the battery (from Jan 1, 2027). */
  byLayer?: Record<string, { seconds: number; mapDraws: number; downloads: number }>;
  downloads: Record<string, Host>;
  /** Left out where the browser will not say (`tellsBattery`). */
  battery?: { from: number; to: number; charging: boolean };
  memoryMB?: number;
}

export interface Recording {
  version: 1;
  build: string;
  device: { userAgent: string; screen: string; installed: boolean; cores: number | null };
  setup: Record<string, unknown>;
  sessions: Session[];
  actions: Action[];
  /** Smooth actions left out to keep the file small. */
  leftOut: number;
}

/**
 * Whether these are a real battery's numbers. A browser that will not say
 * must answer "full and charging" (the Battery Status standard), so those
 * mean nothing: Kaden's phone answered so both times, and lost 7% during the
 * second recording (Dec 31, 2026).
 */
export const tellsBattery = (b: { level: number; charging: boolean }): boolean => !(b.charging && b.level === 1);

/** The most actions kept. */
export const MOST_ACTIONS = 400;

/** How much an action was felt, in ms: standing still, a late answer, low frames, waiting for the map (counted less: things move meanwhile). */
export function felt(a: Action): number {
  const late = (ms: number, fine: number) => Math.max(0, ms - fine);
  const settle = a.settledMs === null ? 15_000 : a.settledMs ?? 0;
  return late(a.worstMs, 50) + late(a.answerMs ?? 0, 200) + late(settle, 1000) / 5 + (a.move ? late(30, a.move.fps) * 10 : 0);
}

/** Adds an action; past the most kept, the smoothest one goes. */
export function addAction(r: Recording, a: Action): void {
  r.actions.push(a);
  if (r.actions.length <= MOST_ACTIONS) return;
  let low = 0;
  for (let i = 1; i < r.actions.length; i++) if (felt(r.actions[i]!) < felt(r.actions[low]!)) low = i;
  r.actions.splice(low, 1);
  r.leftOut++;
}

export interface Group {
  what: string;
  layer: string;
  count: number;
  felt: number;
  answerMs: number | null;
  fps: number | null;
  settledMs: number | null;
  worstMs: number;
  /** What the app was doing most, over all of them. */
  mostly: { name: string; ms: number } | null;
}

const middle = (xs: number[]): number | null => {
  if (!xs.length) return null;
  return xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
};

/** The same action on the same layer taken together, the most felt first. */
export function slowest(actions: Action[]): Group[] {
  const by = new Map<string, Action[]>();
  for (const a of actions) {
    const key = `${a.what}\n${a.layer}`;
    by.set(key, [...(by.get(key) ?? []), a]);
  }
  return [...by.values()].map((list) => {
    const steps = new Map<string, number>();
    // The whole frame holds the steps inside it: it says nothing about which one was slow.
    for (const a of list) for (const s of a.steps) if (s.name !== 'Frame: whole frame') steps.set(s.name, (steps.get(s.name) ?? 0) + s.ms);
    const top = [...steps].sort((a, b) => b[1] - a[1])[0];
    return {
      what: list[0]!.what,
      layer: list[0]!.layer,
      count: list.length,
      felt: Math.round(list.reduce((s, a) => s + felt(a), 0)),
      answerMs: middle(list.flatMap((a) => (a.answerMs === undefined ? [] : [a.answerMs]))),
      fps: middle(list.flatMap((a) => (a.move ? [a.move.fps] : []))),
      settledMs: middle(list.flatMap((a) => (typeof a.settledMs === 'number' ? [a.settledMs] : []))),
      worstMs: Math.max(...list.map((a) => a.worstMs)),
      mostly: top ? { name: top[0], ms: Math.round(top[1]) } : null,
    };
  }).sort((a, b) => b.felt - a.felt);
}

/** What a move of the map was, from how the view changed. */
export function moveKind(d: { zoom: number; tilt: number; turn: number }): string {
  if (Math.abs(d.tilt) > 2) return 'Tilt the map';
  if (Math.abs(d.zoom) > 0.1) return d.zoom > 0 ? 'Zoom in' : 'Zoom out';
  if (Math.abs(d.turn) > 5) return 'Turn the map';
  return 'Pan the map';
}

/** Pictures a second and the longest gap, from the gaps between them. */
export function frames(gaps: number[]): { fps: number; worstMs: number } {
  const total = gaps.reduce((s, g) => s + g, 0);
  return { fps: total ? Math.round((gaps.length / total) * 1000) : 0, worstMs: Math.round(Math.max(0, ...gaps)) };
}
