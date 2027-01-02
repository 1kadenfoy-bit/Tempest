// The one window control: it sets the chart span and the week-strip box
// together. The window is centred on the cursor (the needle sits mid-chart).
// Days are the place's days: the zone is kept in core/units/format.ts.

import { dtf, timeZone as placeZone } from '../units/format';

export const WINDOW_OPTIONS = [
  { hours: 12, label: '12 h' },
  { hours: 24, label: '24 h' },
  { hours: 48, label: '48 h' },
  { hours: 72, label: '3 d' },
  { hours: 168, label: '7 d' },
] as const;

export const DEFAULT_WINDOW_HOURS = 48;

const H = 3_600_000;

export function windowRange(cursor: Date, hours: number): { start: Date; end: Date } {
  const half = (hours / 2) * H;
  return { start: new Date(cursor.getTime() - half), end: new Date(cursor.getTime() + half) };
}

/**
 * The card's chart window (Kaden's Round 5 board, Dec 15 2026): a short look
 * back, then mostly what is coming. The needle sits a sixth of the way in.
 */
export const CARD_LOOKBACK = 1 / 6;
/** Observed layers (radar) have no forecast, so their now line sits near the right edge (Kaden, Dec 15 2026). */
export const OBSERVED_LOOKBACK = 0.85;
export function cardRange(cursor: Date, hours: number, lookback = CARD_LOOKBACK): { start: Date; end: Date } {
  const before = hours * lookback * H;
  return { start: new Date(cursor.getTime() - before), end: new Date(cursor.getTime() - before + hours * H) };
}

/** Start of the calendar day holding t in the place's zone, as a UTC instant. */
export function dayStart(t: Date, timeZone: string = placeZone()): Date {
  const parts = dtf('en-CA', timeZone, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t);
  const get = (k: string) => Number(parts.find((p) => p.type === k)?.value);
  const sinceMidnight = (get('hour') * 60 + get('minute')) * 60_000 + t.getUTCSeconds() * 1000 + t.getUTCMilliseconds();
  const start = new Date(t.getTime() - sinceMidnight);
  // The clocks may have changed since midnight: the hour this lands on says by how much.
  const hour = Number(dtf('en-CA', timeZone, { hour: '2-digit', hourCycle: 'h23' }).formatToParts(start).find((p) => p.type === 'hour')?.value);
  return hour === 0 ? start : new Date(start.getTime() + (hour > 12 ? 24 - hour : -hour) * H);
}

/** Longest step a forecast has (h): a longer way between two times is a stretch that is missing. */
const LONGEST_STEP = 6;

/** The hours a series' step lasts: the gap before it, as a series can go from hourly to 3-hourly steps, and an amount is for its whole step. */
export function hoursOfStep(s: { times: readonly Date[]; stepHours: number }, i: number): number {
  const gap = i > 0 && i < s.times.length ? (s.times[i]!.getTime() - s.times[i - 1]!.getTime()) / H : NaN;
  return gap > 0 && gap <= LONGEST_STEP ? gap : s.stepHours;
}

/** Hours after `t0` (ms) a forecast goes on without a gap, at most `most`: totals and highs say how far they reach. */
export function hoursKnown(times: readonly Date[], known: (i: number) => boolean, t0: number, most = 24): number {
  let last = t0;
  for (let i = 0; i < times.length; i++) {
    const t = times[i]!.getTime();
    if (t <= t0) continue;
    if (!known(i) || t - last > LONGEST_STEP * H) break;
    last = t;
    if (t >= t0 + most * H) return most;
  }
  return Math.min(most, Math.floor((last - t0) / H));
}

/**
 * The time strip: 2 days back, then ahead to the end of the forecast (the
 * chosen model's last hour, `until`), never less than 4 days ahead (7 days in
 * all). It grows with longer models (GDPS about 12 days, ECMWF about 17).
 */
export function weekRange(now: Date, timeZone: string = placeZone(), until?: Date | null): { start: Date; end: Date; days: Date[] } {
  const today = dayStart(now, timeZone);
  const ahead = until ? Math.max(4, Math.ceil((until.getTime() - today.getTime()) / (24 * H)) - 1) : 4;
  const days: Date[] = [];
  for (let d = -2; d <= ahead; d++) days.push(dayStart(new Date(today.getTime() + d * 24 * H + 12 * H), timeZone));
  const end = dayStart(new Date(today.getTime() + (ahead + 1) * 24 * H + 12 * H), timeZone);
  return { start: days[0]!, end, days };
}
