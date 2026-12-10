// The ?perf test mode (Performance section, docs/sections/performance.md).
//
//   ?perf           records the load, then the world tour (BC, then the globe,
//                   the Alps, the 180° line and back), and shows the results card
//   ?perf=features  the load, then the feature check: what each feature costs
//   ?perf=all       both, one after the other
//   ?perf=cost      the load and the still-frame cost only (tools/perf/features.mjs)
//   ?perf=load      records the load only (the build machine's download runs)
//   &off=a,b        switches features off before the run (app/perf/switches.ts)
//   &idle=70        a longer quiet step at the end
//
// It is loaded only when the address has ?perf (app/main.ts), so the app is
// unchanged for everyone else. It switches on the stopwatch (core/perf/
// stopwatch.ts) and times the map's frames (frame-timing.ts). It reads the
// app's shared state; it never changes a setting the app keeps (what the
// tour and the feature check change, they put back, unsaved).
import type { AppState } from '../state';
import { watchFetches, watchLoad, type FetchRecord, type LoadMarks } from './marks';
import { stopwatch } from '../../core/perf/stopwatch';
import { timeFrames } from './frame-timing';

export interface PerfState {
  mode: string;
  marks: LoadMarks;
  fetches: FetchRecord[];
  /** Features switched off for this run (?perf&off=...), with the map layers each touched. */
  off?: Record<string, number>;
  /** Set by the tour as it runs. */
  tour?: unknown;
}

declare global {
  interface Window { tempestPerf?: PerfState }
}

export function startPerf(S: AppState): PerfState {
  stopwatch.on = true;
  stopwatch.part = 'Open';
  const params = new URLSearchParams(location.search);
  const mode = params.get('perf') || 'tour';
  const fetches = watchFetches();
  const state: PerfState = { mode, marks: {}, fetches };
  const off = params.get('off');
  let frameTiming: { whole: boolean; drawing: boolean } | undefined;
  const install = () => { if (S.map) frameTiming = timeFrames(S.map); else setTimeout(install, 20); };
  install();
  state.marks = watchLoad(() => S.map, async () => {
    if (off) state.off = (await import('./switches')).applyOff(S.map, off);
    if (mode !== 'load') void run(S, state, mode, () => frameTiming);
  });
  window.tempestPerf = state;
  return state;
}

async function run(S: AppState, state: PerfState, mode: string, frameTiming: () => { whole: boolean; drawing: boolean } | undefined): Promise<void> {
  const [{ Runner }, tour, card] = await Promise.all([import('./run'), import('./tour'), import('./card')]);
  // The phone reloaded the page during or after the last test (Safari, out of memory): its results, not a new test.
  const kept = (await import('./run')).keptResult();
  if (kept) {
    const last = kept.steps[kept.steps.length - 1]?.name ?? 'the start';
    kept.reloadedAfter = kept.done ? 'the end' : last;
    state.tour = kept;
    card.showCard(kept);
    return;
  }
  const runner = new Runner(S, state);
  const ft = frameTiming();
  if (ft) runner.result.frameTiming = ft;
  await runner.begin();
  await tour.runBasics(runner);
  if (mode === 'tour' || mode === 'all') await tour.runTour(runner);
  if (mode === 'features' || mode === 'all') { await (await import('./features')).runFeatures(runner); tour.backToStart(runner); }
  runner.finish();
  card.showCard(runner.result);
}
