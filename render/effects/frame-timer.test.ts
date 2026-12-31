// Area: effects
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FrameTimer, RestingClock, SLOW_MS, SMOOTH_MS, motionSeconds, restMotion, waitFor } from './frame-timer';

/** Pictures a second on a screen of `hz`, when drawing one takes `work` ms and a timer comes `late` ms late. */
function rate(ms: number, hz: number, work: number, late = 1): number {
  const refresh = 1000 / hz;
  let at = 0, n = 0;
  while (at < 10_000) {
    const asked = at + work + waitFor(ms, at + work, at) + late;
    at = Math.ceil(asked / refresh - 1e-9) * refresh;
    n++;
  }
  return n / 10;
}

describe('the time between an animation’s pictures', () => {
  it('gives 60 a second on 60 and 120 Hz screens, however long a picture takes to draw within its turn', () => {
    for (const work of [1, 5, 9, 13]) {
      expect(rate(SMOOTH_MS, 60, work)).toBeCloseTo(60, 0);
      expect(rate(SMOOTH_MS, 120, work)).toBeCloseTo(60, 0);
    }
  });
  it('never falls under a 90 Hz screen’s next refresh but one, and gives slow things 30', () => {
    expect(rate(SMOOTH_MS, 90, 3)).toBeGreaterThanOrEqual(45);
    for (const hz of [60, 120]) expect(rate(SLOW_MS, hz, 6)).toBeCloseTo(30, 0);
  });
  it('never waits longer than asked when the page’s clocks disagree', () => {
    expect(waitFor(10, 0, 5000)).toBe(10);
    expect(waitFor(10, 5000, 0)).toBe(0);
  });
});

describe('animations under a card', () => {
  afterEach(() => { restMotion(false); vi.unstubAllGlobals(); vi.useRealTimers(); });
  it('ask for nothing while they rest, and go on from where they stood', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { timeline: { currentTime: null } });
    const ask = vi.fn(), timer = new FrameTimer(ask);
    timer.next(SLOW_MS);
    vi.advanceTimersByTime(SLOW_MS);
    expect(ask).toHaveBeenCalledTimes(1);
    restMotion(true);
    const at = motionSeconds();
    timer.next(SLOW_MS);
    vi.advanceTimersByTime(60_000);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(motionSeconds()).toBe(at);
    restMotion(false);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(motionSeconds()).toBeCloseTo(at);
    // One taken off the map meanwhile is not asked.
    restMotion(true);
    timer.next(SLOW_MS);
    timer.stop();
    restMotion(false);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});

describe('the clock of waves that rest with the map', () => {
  it('runs while the map moves, slows to a stop after, and does not catch up on the time between', () => {
    const c = new RestingClock(3500, 1500), run = (from: number, to: number) => { let got = c.tick(from); for (let t = from; t <= to; t += 30) got = c.tick(t); return got; };
    c.tick(1000);
    expect(c.tick(1030).moves, 'still until woken').toBe(false);
    c.wake(1030);
    const early = run(1030, 3000);
    expect(early.moves).toBe(true);
    expect(early.seconds).toBeCloseTo(1.97, 1);
    const end = run(3000, 5000);
    expect(end.moves).toBe(false);
    expect(end.seconds).toBeCloseTo(2.75, 1);
    c.wake(60_000);
    expect(c.tick(60_000).seconds - end.seconds, 'a minute later it goes on from where it stood').toBeLessThan(0.11);
  });
  it('stands still under a card, as every animation does', () => {
    const c = new RestingClock();
    c.wake(0);
    restMotion(true);
    expect(c.tick(10).moves).toBe(false);
    restMotion(false);
  });
});
