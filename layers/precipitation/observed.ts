// Observed precipitation joined into the pin's series: the analysis's totals
// (6 hours each in Canada, HRDPA; up to a day in the US) replace the model's amounts for the hours they cover. Shared
// by the chart, the totals and the table.
import type { PointSeries } from '../../core/vocabulary';
import type { PinData } from '../contract';

export type Observed = NonNullable<PinData['observed']>;

/**
 * The series with observed amounts in place of the model's where an
 * observation covers the hour. A total of 6 hours is spread evenly over its
 * hours. A longer one follows the model's own hours, so a morning's rain is
 * not smeared over the day; evenly where the model had next to none of it. Rain or snow still comes from that hour's profile. Used for totals,
 * never for the readout.
 */
export function withObserved(s: PointSeries | null, observed: Observed | undefined): PointSeries | null {
  if (!s || !observed?.length) return s;
  const p = [...(s.values.precipitation ?? [])];
  const sweModel = s.values.snowfall_water_equivalent ?? [];
  const swe = [...sweModel];
  s.times.forEach((t, i) => {
    const o = observed.find((x) => t.getTime() > x.end.getTime() - x.hours * 3_600_000 && t.getTime() <= x.end.getTime());
    if (!o) return;
    const mm = (o.mm / o.hours) * shape(s, o, i);
    const share = (p[i] ?? 0) > 0 ? (sweModel[i] ?? 0) / p[i]! : 0;
    p[i] = mm;
    swe[i] = mm * share;
  });
  return { ...s, values: { ...s.values, precipitation: p, snowfall_water_equivalent: swe } };
}

/** The model must have had at least this much of a long total for its hours to be followed. */
const MODEL_SAW = 0.25;

/** How hour i's share of a total compares with an even one (1). */
function shape(s: PointSeries, o: Observed[number], i: number): number {
  if (o.hours <= 6) return 1;
  let n = 0, sum = 0;
  s.times.forEach((t, k) => {
    if (t.getTime() <= o.end.getTime() - o.hours * 3_600_000 || t.getTime() > o.end.getTime()) return;
    n++;
    sum += s.values.precipitation?.[k] ?? 0;
  });
  // The series may start inside the period: its hours share what an even spread would give them.
  const theirs = (o.mm / o.hours) * n;
  return sum > 0 && sum >= MODEL_SAW * theirs ? ((s.values.precipitation?.[i] ?? 0) * n) / sum : 1;
}

/** Hours an observation covers. */
export function observedAt(t: Date, observed: Observed | undefined) {
  return observed?.find((x) => t.getTime() > x.end.getTime() - x.hours * 3_600_000 && t.getTime() <= x.end.getTime()) ?? null;
}

