// Placing tags on the map without one covering another. Pure geometry, in
// screen points.

export interface Box { x0: number; y0: number; x1: number; y1: number }

const apart = (a: Box, b: Box, gap: number) => a.x1 + gap <= b.x0 || b.x1 + gap <= a.x0 || a.y1 + gap <= b.y0 || b.y1 + gap <= a.y0;

/**
 * Where a tag standing on `spot` goes: over it, in the middle where it can,
 * moved sideways to stay inside `area` or clear of its neighbours, as long as
 * it still stands over its spot. Null where there is no room.
 */
export function roomFor(spot: { x: number; y: number }, width: number, tall: number, area: Box, taken: readonly Box[], gap: number): Box | null {
  const y0 = spot.y - tall, y1 = spot.y;
  if (y0 < area.y0 || y1 > area.y1 || width > area.x1 - area.x0) return null;
  const at = (x0: number): Box => ({ x0, y0, x1: x0 + width, y1 });
  // Its spot stays under the tag, a little in from either end.
  const least = Math.max(area.x0, spot.x - width + 20), most = Math.min(area.x1 - width, spot.x - 20);
  if (least > most) return null;
  const middle = Math.min(most, Math.max(least, spot.x - width / 2));
  const tries = [middle, ...taken.flatMap((t) => [t.x1 + gap, t.x0 - gap - width]).filter((x) => x >= least && x <= most).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))];
  return tries.map(at).find((b) => taken.every((t) => apart(b, t, gap))) ?? null;
}

/** Metres between two places, near enough to compare (a flat Earth between them). */
export function metresApart(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((b.lng - a.lng) * k, b.lat - a.lat) * 111_320;
}

/**
 * How much each summit stands out from where the pin is: the distance to the nearest higher one, as it looks from
 * there. The top of a massif near by comes first, then the great ones further off; its shoulders come last.
 */
export function standingOut<P extends { lng: number; lat: number; height: number }>(peaks: readonly P[], from: { lng: number; lat: number } | null): (P & { out: number })[] {
  const byHeight = [...peaks].sort((a, b) => b.height - a.height);
  return byHeight.map((p, k) => {
    // The highest of all is counted as alone for 20 km.
    let alone = 20_000;
    for (let j = 0; j < k; j++) alone = Math.min(alone, metresApart(p, byHeight[j]!));
    return { ...p, out: alone / (4000 + (from ? metresApart(from, p) : 0)) };
  }).sort((a, b) => b.out - a.out);
}
