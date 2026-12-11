// Is a point inside a ring (even-odd rule)? Plain degrees, no index: for the
// few rings of avalanche regions and terrain-rating zones. The model outlines
// use their own indexed version (core/sources/area.ts), built for thousands of
// asks a frame.

export function inRing(ring: readonly (readonly number[])[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]![0]!, yi = ring[i]![1]!, xj = ring[j]![0]!, yj = ring[j]![1]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
