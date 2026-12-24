// The season the landscapes wear (Maps section): the one of the day being
// looked at, or one picked in Map options to see how a place looks then. A
// picked one is a picture only, and is let go when the app is opened again.
import { S } from '../state';
import { lookOf, lookOn, type Look, type Season } from '../../core/landscape/regions';

let picked: Season | null = null;
const listeners = new Set<() => void>();

export const pickedSeason = (): Season | null => picked;
export function pickSeason(season: Season | null): void {
  if (season === picked) return;
  picked = season;
  for (const fn of listeners) fn();
}
export function onSeason(fn: () => void): void { listeners.add(fn); }

/** How a landscape looks now. */
export const lookNow = (region: number): Look => (picked ? lookOf(picked) : lookOn(region, S.cursor.time ?? new Date()));
