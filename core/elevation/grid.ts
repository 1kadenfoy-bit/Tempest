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
