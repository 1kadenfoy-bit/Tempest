// The recording kept on the phone (app/perf/recorder.ts), one at a time. Small
// on purpose: the app's start and the settings window read it without loading
// the recorder.
import type { Recording } from '../../core/perf/recording';

const KEY = 'tempest.recording.v1';

export interface Kept { on: boolean; recording: Recording }

export function keptRecording(): Kept | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null;
    return k && Array.isArray(k.recording?.actions) ? k : null;
  } catch { return null; }
}

export function keepRecording(k: Kept): void {
  try { localStorage.setItem(KEY, JSON.stringify(k)); } catch { /* storage full: the last copy stays */ }
}

export function dropRecording(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}
