// What the automatic check (check.ts) keeps on the phone while it runs: its
// results so far, and the choices to put back. Small on purpose: every start
// of the app reads it, to find a check that a crash cut off.
import type { CheckKind, Finding } from '../../core/perf/check';
import type { TourResult } from './run';

const KEPT = 'tempest.check.v1';
const PREFS = 'tempest.prefs.v1';

export interface KeptCheck {
  kind: CheckKind;
  started: string;
  /** The app's build, to match a check to its changes (an installed app opens its kept copy first). */
  build: string;
  findings: Finding[];
  /** What it was doing when this was written. */
  doing: string;
  done: boolean;
  /** Forecast calls spent. */
  calls: number;
  /** The saved choices as they were, word for word (null: none yet). */
  before: string | null;
  result: TourResult | null;
}

export function keptCheck(): KeptCheck | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as KeptCheck | null;
    return k && Array.isArray(k.findings) ? k : null;
  } catch { return null; }
}

export function keepCheck(k: KeptCheck): void {
  try { localStorage.setItem(KEPT, JSON.stringify(k)); } catch { /* storage full: the last copy stays */ }
}

export function dropCheck(): void {
  try { localStorage.removeItem(KEPT); } catch { /* storage unavailable */ }
}

export const choicesNow = (): string | null => { try { return localStorage.getItem(PREFS); } catch { return null; } };

export function putChoicesBack(before: string | null): void {
  try { if (before === null) localStorage.removeItem(PREFS); else localStorage.setItem(PREFS, before); } catch { /* storage unavailable */ }
}

/** Before the app reads its choices: a check that never ended had changed them, so they go back. Returns that check. */
export function cutOffCheck(): KeptCheck | null {
  const k = keptCheck();
  if (!k || k.done) return null;
  putChoicesBack(k.before);
  keepCheck({ ...k, done: true });
  return k;
}
