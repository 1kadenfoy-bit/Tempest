// Model run labels: "12Z run · 3 h old". Pure functions, no UI.

const HOUR = 3_600_000;

/** Hours between the run's reference time and now, floored, never negative. */
export function runAgeHours(referenceTime: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - referenceTime.getTime()) / HOUR));
}

/** "2 h old", or "new" for a run that has just arrived. */
export function ageText(hours: number): string {
  return hours >= 48 ? `${Math.floor(hours / 24)} d old` : hours < 1 ? 'new' : `${hours} h old`;
}

/** "12Z run · 3 h old"; days once a run is 48 h or older. */
export function formatRunAge(referenceTime: Date, now: Date): string {
  const hh = String(referenceTime.getUTCHours()).padStart(2, '0');
  const age = runAgeHours(referenceTime, now);
  const ageText = age >= 48 ? `${Math.floor(age / 24)} d old` : `${age} h old`;
  return `${hh}Z run · ${ageText}`;
}

/** Index of the valid time nearest to `now`, or -1 for an empty list. */
export function nearestStepIndex(validTimes: readonly Date[], now: Date): number {
  let best = -1;
  let bestGap = Infinity;
  validTimes.forEach((t, i) => {
    const gap = Math.abs(t.getTime() - now.getTime());
    if (gap < bestGap) { best = i; bestGap = gap; }
  });
  return best;
}

/**
 * A run too old to show (docs/tasks/globe.md, task 6): older than a day plus
 * one of the model's cycles, when a newer run should long have come. It then
 * counts as missing and is named, as a missing model is: ICON's map files
 * were three and four days old on Dec 3 and 4, 2026. HRDPS (4 runs a day)
 * turns too old after 30 h, GDPS (2 a day) after 36 h, HRRR (24) after 25 h.
 */
export function runTooOld(referenceTime: Date, now: Date, runsPerDay: number): boolean {
  return now.getTime() - referenceTime.getTime() > (24 + 24 / Math.max(1, runsPerDay)) * HOUR;
}
