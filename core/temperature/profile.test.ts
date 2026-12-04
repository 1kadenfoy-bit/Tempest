import { describe, expect, it } from 'vitest';
import { PROFILE_LEVELS } from '../vocabulary';
import { fillLevels, isComplete, profileAt } from './profile';

// A smooth made-up atmosphere: height and temperature linear in log pressure.
const gh = (p: number) => 8000 * Math.log(1013 / p);
const temp = (p: number) => 10 - 6.5 * (gh(p) / 1000);
const series = (levels: readonly number[]) => Object.fromEntries(levels.flatMap((l) => [[`geopotential_height_${l}hPa`, [gh(l)]], [`temperature_${l}hPa`, [temp(l)]]]));

describe('levels a model lacks (globe task 6)', () => {
  it('fills them in from the levels it has, between and below', () => {
    // ICON-D2's five levels below 4 km.
    const p = profileAt(series([1000, 950, 850, 700, 600]), 0);
    expect(isComplete(p)).toBe(true);
    PROFILE_LEVELS.forEach((l, k) => {
      expect(p.gh[k]).toBeCloseTo(gh(l), 0);
      expect(p.temp[k]).toBeCloseTo(temp(l), 1);
    });
  });

  it('keeps a whole profile as it is, and an empty one empty', () => {
    const whole = profileAt(series(PROFILE_LEVELS), 0);
    expect(Array.from(whole.gh)).toEqual(PROFILE_LEVELS.map((l) => Math.fround(gh(l))));
    // Too few levels (a step without the profile, GDPS between its 3-hour steps): nothing is made up.
    expect(isComplete(profileAt(series([850, 700, 600]), 0))).toBe(false);
    expect(isComplete(profileAt({}, 0))).toBe(false);
  });

  it('fills each array only where it is missing', () => {
    const a = Float32Array.from(PROFILE_LEVELS, (l) => (l === 900 ? NaN : l));
    fillLevels([a]);
    expect(a[PROFILE_LEVELS.indexOf(900)]).toBeCloseTo(900, -1);
  });
});
