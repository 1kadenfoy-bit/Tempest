// A rounded line through points on a chart (Kaden, Dec 24 2026: "the lines on
// these types of graphs should be rounded"). It passes through every point and
// never swings past them, so no height or value appears that the forecast does
// not have (monotone cubic curves, Fritsch and Carlson 1980).

export interface Point { x: number; y: number }

/** Adds the line to the context's path; `points` run left to right. */
export function smoothLine(ctx: CanvasRenderingContext2D | Path2D, points: readonly Point[], move = true): void {
  const n = points.length;
  if (!n) return;
  if (move) ctx.moveTo(points[0]!.x, points[0]!.y);
  const slope = points.slice(1).map((p, k) => (p.y - points[k]!.y) / Math.max(1e-6, p.x - points[k]!.x));
  const lean = points.map((_, k) => {
    const a = slope[k - 1] ?? slope[k] ?? 0, b = slope[k] ?? a;
    // Flat at a top or a bottom, and never steeper than three times either side.
    return a * b <= 0 ? 0 : Math.sign(a) * Math.min(Math.abs(a + b) / 2, 3 * Math.abs(a), 3 * Math.abs(b));
  });
  for (let k = 1; k < n; k++) {
    const p = points[k - 1]!, q = points[k]!, third = (q.x - p.x) / 3;
    ctx.bezierCurveTo(p.x + third, p.y + lean[k - 1]! * third, q.x - third, q.y - lean[k]! * third, q.x, q.y);
  }
}
