import { describe, expect, it } from 'vitest';
import { TimeCursor } from './cursor';
import { dayStart, hoursKnown, hoursOfStep, weekRange, windowRange } from './window';
import { precipTotals } from '../precip/totals';

const steps = Array.from({ length: 48 }, (_, i) => new Date(Date.UTC(2026, 10, 15, 13 + i)));

describe('time cursor', () => {
  it('sits on real steps and stops at the model ends', () => {
    const c = new TimeCursor();
    c.setSteps(steps, new Date('2026-11-15T15:20:00Z'));
    expect(c.time?.toISOString()).toBe('2026-11-15T15:00:00.000Z');
    c.setTime(new Date('2026-12-01T00:00:00Z'));
    expect(c.index).toBe(47);
    expect(c.stepBy(1)).toBe(false);
    c.setIndex(-5);
    expect(c.index).toBe(0);
  });
  it('tells listeners when it moves, and only then', () => {
    const c = new TimeCursor();
    c.setSteps(steps, steps[0]);
    let n = 0;
    c.subscribe(() => n++);
    c.setIndex(0);
    c.stepBy(2);
    expect(n).toBe(1);
  });
});

describe('a cursor standing at now', () => {
  const at = (h: number) => new Date(Date.UTC(2026, 10, 15, h));
  const now = new Date('2026-11-15T15:20:00Z');
  it('goes on with the clock: an app opened again hours later shows the present, not the old hour', () => {
    const c = new TimeCursor();
    c.setSteps(steps, now, now);
    expect(c.follow(new Date('2026-11-15T20:10:00Z'))).toBe(true);
    expect(c.time).toEqual(at(20));
    // New hours from a new run: still now.
    c.setSteps(steps.slice(3), c.time, new Date('2026-11-15T22:10:00Z'));
    expect(c.time).toEqual(at(22));
  });
  it('comes back to now from a layer with a step every 3 hours', () => {
    const c = new TimeCursor();
    c.setSteps(steps, now, now);
    const coarse = steps.filter((_, k) => k % 3 === 0); // 13, 16, 19 UTC ...
    c.setSteps(coarse, c.time, now);
    expect(c.time).toEqual(at(16));
    c.setSteps(steps, c.time, now);
    expect(c.time).toEqual(at(15));
  });
  it('stays where it was moved', () => {
    const c = new TimeCursor();
    c.setSteps(steps, now, now);
    c.setTime(at(30));
    expect(c.follow(new Date('2026-11-15T20:10:00Z'))).toBe(false);
    c.setSteps(steps.slice(2), c.time, new Date('2026-11-15T20:10:00Z'));
    expect(c.time).toEqual(at(30));
  });
});

describe('how far a forecast reaches', () => {
  const t0 = steps[0]!.getTime();
  it('is the whole day, or the hours before its end, a missing value or a missing stretch', () => {
    const all = () => true;
    expect(hoursKnown(steps, all, t0)).toBe(24);
    expect(hoursKnown(steps.slice(0, 17), all, t0)).toBe(16);
    expect(hoursKnown(steps, (i) => i !== 6, t0)).toBe(5);
    expect(hoursKnown([...steps.slice(0, 4), ...steps.slice(20)], all, t0)).toBe(3);
    // Steps of 3 hours that pass the day's end are enough.
    expect(hoursKnown(steps.filter((_, k) => k % 3 === 1), all, t0)).toBe(24);
    expect(hoursKnown([], all, t0)).toBe(0);
  });
  it('gives each step its own length', () => {
    const s = { times: [steps[0]!, steps[1]!, steps[4]!, steps[40]!], stepHours: 1 };
    expect([0, 1, 2, 3].map((i) => hoursOfStep(s, i))).toEqual([1, 1, 3, 1]);
  });
});

describe('window and week', () => {
  it('finds midnight on the days the clocks change', () => {
    // Toronto: back an hour at 2 AM on Nov 1, 2026 (midnight still UTC-4), forward on Mar 14, 2027 (midnight still UTC-5).
    expect(dayStart(new Date('2026-11-01T17:00:00Z'), 'America/Toronto').toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(dayStart(new Date('2027-03-14T17:00:00Z'), 'America/Toronto').toISOString()).toBe('2027-03-14T05:00:00.000Z');
    expect(dayStart(new Date('2027-03-14T05:30:00Z'), 'America/Toronto').toISOString()).toBe('2027-03-14T05:00:00.000Z');
  });
  it('centres the window on the cursor', () => {
    const r = windowRange(new Date('2026-11-15T12:00:00Z'), 48);
    expect(r.start.toISOString()).toBe('2026-11-14T12:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-11-16T12:00:00.000Z');
  });
  it('finds BC midnight (UTC-7 per tz 2026e)', () => {
    expect(dayStart(new Date('2026-11-15T22:30:00Z')).toISOString()).toBe('2026-11-15T07:00:00.000Z');
  });
  it('spans two days back to four ahead', () => {
    const w = weekRange(new Date('2026-11-15T22:30:00Z'));
    expect(w.days).toHaveLength(7);
    expect(w.start.toISOString()).toBe('2026-11-13T07:00:00.000Z');
    expect(w.end.toISOString()).toBe('2026-11-20T07:00:00.000Z');
    // A 10-day model stretches the strip to its last day: 2 back + today + 10 ahead.
    const long = weekRange(new Date('2026-11-15T22:30:00Z'), 'America/Vancouver', new Date('2026-11-25T18:00:00Z'));
    expect(long.days).toHaveLength(13);
    expect(long.end.getTime()).toBeGreaterThan(new Date('2026-11-25T18:00:00Z').getTime());
    // Short models never shrink it below the week.
    expect(weekRange(new Date('2026-11-15T22:30:00Z'), 'America/Vancouver', new Date('2026-11-16T12:00:00Z')).days).toHaveLength(7);
  });
});

describe('precipitation totals', () => {
  it('adds the window by type, hour-ending', () => {
    const times = steps.slice(0, 4);
    const precip = [1, 2, 3, 4];
    const swe = [0, 1, 3, 4];
    const all = precipTotals(times, precip, swe, new Date('2026-11-15T12:00:00Z'), new Date('2026-11-15T16:00:00Z'));
    // The mixed hour (2 mm, half snow) splits into 1 mm rain and 1 mm snow.
    expect(all).toMatchObject({ rainMm: 2, mixedMm: 2, snowMm: 8, wetHours: 4 });
    expect(all.snowCm).toBeCloseTo(5.6);
    // The hour ending at the window start is outside it.
    const one = precipTotals(times, precip, swe, steps[0]!, steps[1]!);
    expect(one.wetHours).toBe(1);
    expect(one.rainMm + one.snowMm).toBe(2);
  });
});
