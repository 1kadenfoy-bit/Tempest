// The card's bars (Kaden, Dec 15 2026): every bar has the same width on every
// layer, and the bar size (1, 3 or 6 h) sets how much time one bar covers. A
// bigger bar size shows more time, never wider bars. Bars start on the place's
// midnight and every bar size after it, so a 6 h bar is 12 AM to 6 AM, and so on.
import { dayStart } from './window';

const H = 3_600_000;

/** The bar sizes the picker offers, in hours. */
export const BIN_OPTIONS = [1, 3, 6] as const;
export const DEFAULT_BIN_HOURS = 3;
/** Each bar's slot on the screen, in px: 16 bars on a 390 px phone's card. */
export const BAR_SLOT_PX = 21;

/** How many bars fit across a chart this wide (never fewer than 8). */
export function barsFor(widthPx: number): number {
  return Math.max(8, Math.round(widthPx / BAR_SLOT_PX));
}

/** The bar size nearest a chart span, for spans set elsewhere (the forecast summary window). */
export function binForSpan(hours: number, bars: number): number {
  const want = hours / bars;
  return BIN_OPTIONS.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), BIN_OPTIONS[0] as number);
}

export interface TimeBin { start: Date; end: Date; idx: number[] }

/**
 * The bars across a window: each starts on the place's day boundary plus a
 * whole number of bar sizes, and holds the indexes of the times inside it
 * (start < t ≤ end: an hourly amount belongs to the hour that ends at t).
 */
export function timeBins(times: readonly Date[], start: Date, end: Date, binHours: number, timeZone?: string): TimeBin[] {
  const size = binHours * H;
  const d0 = dayStart(start, timeZone).getTime();
  let t = d0 + Math.floor((start.getTime() - d0) / size) * size;
  const bins: TimeBin[] = [];
  while (t < end.getTime()) {
    bins.push({ start: new Date(t), end: new Date(t + size), idx: [] });
    t += size;
  }
  if (!bins.length) return bins;
  const first = bins[0]!.start.getTime();
  times.forEach((x, i) => {
    const k = Math.ceil((x.getTime() - first) / size) - 1;
    if (k >= 0 && k < bins.length && x.getTime() > first) bins[k]!.idx.push(i);
  });
  return bins;
}
