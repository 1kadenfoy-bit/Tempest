// The heights of the card's height × time grid (Kaden, Dec 14–15 2026): from
// the region's valley floors to its high peaks, so the pin sits where it
// really is among them. Rows are evenly spaced; the pin's row is the one its
// height falls in.

export interface GridHeights { heights: number[]; pinRow: number }

/** Peaks reach about this far above the region's treeline (Wedge Mtn, 2,892 m, over a 1,650 m treeline). */
export const PEAKS_ABOVE_TREELINE = 1250;

export function gridHeights(pin: number, valleyTop: number, alpineBottom: number, rows = 12): GridHeights {
  const lo = Math.max(0, Math.min(valleyTop - 600, pin - 200));
  const hi = Math.max(alpineBottom + PEAKS_ABOVE_TREELINE, pin + 200);
  const step = (hi - lo) / (rows - 1);
  // Round to tidy heights: 10 m.
  const heights = Array.from({ length: rows }, (_, k) => Math.round((lo + k * step) / 10) * 10);
  const pinRow = Math.min(rows - 1, Math.max(0, Math.round((pin - lo) / step)));
  return { heights, pinRow };
}

/** Less than this between the lowest and the highest ground (m): one height says it all. */
const LEVEL = 100;
/** A pin this close to the highest or the lowest ground stands on it (m). */
const ON_IT = 25;
/** The three heights weather is compared at where there are no mountains: the real highest ground around, the lowest, and the pin or the middle between them. Null where the land is level. */
export function flatHeights(pin: number, low: number, high: number): { heights: [peak: number, mid: number, base: number]; pinRow: number } | null {
  const top = Math.max(high, pin), bottom = Math.min(low, pin);
  if (top - bottom < LEVEL) return null;
  const pinRow = pin >= top - ON_IT ? 0 : pin <= bottom + ON_IT ? 2 : 1, heights: [number, number, number] = [Math.round(top), Math.round((top + bottom) / 2), Math.round(bottom)];
  heights[pinRow] = pin;
  return { heights, pinRow };
}
