// A model's temperatures by height joined to its amounts when the two were read
// apart: the profile can cover fewer hours, and come every 3 hours where the
// amounts are hourly (GDPS's map files).
import { isAmount, type PointSeries, type VariableName } from '../vocabulary';

/** The widest gap between two of the profile's hours that is filled between them. */
export const MAX_GAP_HOURS = 3;

/**
 * `base` with the values of `prof` at its hours (amounts stay `base`'s own).
 * Between two of the profile's hours at most MAX_GAP_HOURS apart, the profile
 * is interpolated in a straight line, as the point service does; outside them it is missing.
 */
export function joinProfile(base: PointSeries, prof: PointSeries): PointSeries {
  const at = prof.times.map((t) => t.getTime());
  const where = base.times.map((d) => {
    const t = d.getTime();
    const b = at.findIndex((x) => x >= t);
    if (b < 0) return null;
    if (at[b] === t) return { a: b, b, f: 0 };
    if (b === 0 || at[b]! - at[b - 1]! > MAX_GAP_HOURS * 3_600_000) return null;
    return { a: b - 1, b, f: (t - at[b - 1]!) / (at[b]! - at[b - 1]!) };
  });
  const values: PointSeries['values'] = { ...base.values };
  for (const [k, v] of Object.entries(prof.values) as [VariableName, number[]][]) {
    if (isAmount(k)) continue;
    const own = base.values[k];
    values[k] = where.map((w, i) => (w ? (w.f ? v[w.a]! + w.f * (v[w.b]! - v[w.a]!) : v[w.a]!) : own?.[i] ?? NaN));
  }
  return { ...base, values };
}
