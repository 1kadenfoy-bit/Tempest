// Web Mercator in the 0..1 square the map uses (x east from the 180° line,
// y south from the top), and back. One copy for every part that converts
// (Dec 11, 2026: it was written out in four files).

/** Longitude to Mercator x (0..1; past 0 or 1 beyond the 180° line). */
export const mercX = (lon: number): number => (lon + 180) / 360;

/** Latitude to Mercator y (0 at the top). Not clamped: callers clamp where a pole can occur. */
export const mercY = (lat: number): number => (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;

/** Mercator x back to longitude. */
export const lonOf = (x: number): number => x * 360 - 180;

/** Mercator y back to latitude. */
export const latOf = (y: number): number => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
