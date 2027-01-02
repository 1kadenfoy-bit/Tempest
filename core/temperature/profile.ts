// Profiles from the vocabulary's per-level variables, and the temperature at
// a point's ground height for every hour of its series.
import { PROFILE_LEVELS, type PointSeries } from '../vocabulary';
import { freezingLevel, newProfile, sampleProfile, type Profile } from './toposcale';
import { SNOW_WET_BULB, snowLine, wetBulb, type MoistProfile } from './wet-bulb';

/** Fewest levels a model must have for its missing ones to be filled in (ICON-D2 has five of the app's 14). */
export const MIN_LEVELS = 4;

/**
 * Levels a model does not carry, filled in from the levels it has (task 6:
 * the US and European models lack the lowest levels, ICON-D2 nine of the
 * app's 14). Linear in the logarithm of pressure, as heights and temperatures
 * vary between levels; below the lowest level it carries on the line of the
 * two lowest. The profile is interpolated, never a finished temperature.
 * Each array is filled where a value is missing, only when at least
 * MIN_LEVELS levels have both values; otherwise it is left as it is (a step
 * with no profile stays empty).
 */
export function fillLevels(arrays: Float32Array[], levels: readonly number[] = PROFILE_LEVELS): void {
  const have = levels.map((_, k) => arrays.every((a) => Number.isFinite(a[k]!)));
  const known = have.flatMap((h, k) => (h ? [k] : []));
  if (known.length < MIN_LEVELS || known.length === levels.length) return;
  const x = levels.map((l) => Math.log(l));
  for (let k = 0; k < levels.length; k++) {
    if (have[k]) continue;
    const above = known.filter((j) => levels[j]! < levels[k]!);
    const below = known.filter((j) => levels[j]! > levels[k]!);
    // Neighbours either side, or the two nearest on one side (extrapolating at the ends).
    const [a, b] = above.length && below.length ? [below[below.length - 1]!, above[0]!]
      : below.length ? [below[below.length - 2]!, below[below.length - 1]!]
      : [above[0]!, above[1]!];
    const f = (x[k]! - x[a]!) / (x[b]! - x[a]!);
    for (const arr of arrays) arr[k] = arr[a]! + f * (arr[b]! - arr[a]!);
  }
}

/** The profile at step i of a series's values (NaN where a level is missing and cannot be filled in). */
export function profileAt(values: PointSeries['values'], i: number): Profile {
  const p = newProfile(PROFILE_LEVELS.length);
  PROFILE_LEVELS.forEach((l, k) => {
    p.gh[k] = values[`geopotential_height_${l}hPa`]?.[i] ?? NaN;
    p.temp[k] = values[`temperature_${l}hPa`]?.[i] ?? NaN;
  });
  fillLevels([p.gh, p.temp]);
  return p;
}

export const isComplete = (p: Profile) => p.gh.every(Number.isFinite) && p.temp.every(Number.isFinite);

/** Temperature at `elevation` for each step (NaN where the profile is missing). */
export function terrainTemperatures(s: PointSeries, elevation: number): number[] {
  return s.times.map((_, i) => {
    const p = profileAt(s.values, i);
    return isComplete(p) ? sampleProfile(p.gh, p.temp, elevation) : NaN;
  });
}

/** Freezing level at step i: 0 (sea level) where all the air is below freezing, null where the profile is missing or has no crossing. */
export function freezingAt(s: PointSeries, i: number): number | null {
  const p = profileAt(s.values, i);
  if (!isComplete(p)) return null;
  return freezingLevel(p) ?? (p.temp[0]! < 0 ? 0 : null);
}

/** Freezing level for each step, as freezingAt. */
export const freezingLevels = (s: PointSeries): (number | null)[] => s.times.map((_, i) => freezingAt(s, i));

/** The profile with humidity at step i, or null when humidity is missing. */
export function moistProfileAt(values: PointSeries['values'], i: number): MoistProfile | null {
  const p = profileAt(values, i);
  const rh = Float32Array.from(PROFILE_LEVELS, (l) => values[`relative_humidity_${l}hPa`]?.[i] ?? NaN);
  fillLevels([rh]);
  return isComplete(p) && rh.every(Number.isFinite) ? { ...p, rh } : null;
}

/** Wet-bulb snow line for each step: 0 (sea level) where it snows all the way down, null where it is missing. */
export function snowLines(s: PointSeries): (number | null)[] {
  return s.times.map((_, i) => {
    const p = moistProfileAt(s.values, i);
    return p ? snowLine(p) ?? (wetBulb(p.temp[0]!, p.rh[0]!) < SNOW_WET_BULB ? 0 : null) : null;
  });
}
