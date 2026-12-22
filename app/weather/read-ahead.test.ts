// Area: weather
import { beforeEach, describe, expect, it, vi } from 'vitest';

const at = (h: number) => new Date(Date.UTC(2026, 11, 22, h));

describe('reading the next hours ahead', () => {
  let listeners: Record<string, () => void>;
  const doc = { hidden: false };
  const nav: { connection?: { saveData: boolean } } = {};
  let mod: typeof import('./read-ahead');
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    listeners = {};
    doc.hidden = false;
    delete nav.connection;
    vi.stubGlobal('addEventListener', (type: string, fn: () => void) => { listeners[type] = fn; });
    vi.stubGlobal('document', doc);
    vi.stubGlobal('navigator', nav);
    vi.stubGlobal('window', globalThis);
    mod = await import('./read-ahead');
  });

  it('takes the hours after the one shown, and no more than asked', () => {
    const steps = Array.from({ length: 24 }, (_, h) => at(h));
    expect(mod.stepsAhead(steps, at(5), 3)).toEqual([at(6), at(7), at(8)]);
    // Three-hourly steps cover the same time, not the same number of steps.
    expect(mod.stepsAhead(steps.filter((_, h) => h % 3 === 0), at(6), 6)).toEqual([at(9), at(12)]);
    expect(mod.stepsAhead(steps, at(23))).toEqual([]);
  });

  it('waits for the map to rest, then reads one hour at a time', async () => {
    const read = vi.fn(() => new Promise((res) => setTimeout(res, 100)));
    mod.readAhead([at(1), at(2)], read);
    await vi.advanceTimersByTimeAsync(1400);
    expect(read).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('lets the map finish loading first', async () => {
    let busy = true;
    const read = vi.fn(() => Promise.resolve());
    mod.readAhead([at(1)], read, () => !busy);
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).not.toHaveBeenCalled();
    busy = false;
    await vi.advanceTimersByTimeAsync(300);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('stops when the map draws something else, a read fails, or the screen goes off', async () => {
    const read = vi.fn(() => new Promise((res) => setTimeout(res, 100)));
    mod.readAhead([at(1), at(2)], read);
    await vi.advanceTimersByTimeAsync(1550);
    mod.stopReadingAhead();
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).toHaveBeenCalledTimes(1);

    const fails = vi.fn(() => Promise.reject(new Error('no signal')));
    mod.readAhead([at(1), at(2)], fails);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fails).toHaveBeenCalledTimes(1);

    doc.hidden = true;
    const hidden = vi.fn(() => Promise.resolve());
    mod.readAhead([at(1)], hidden);
    await vi.advanceTimersByTimeAsync(5000);
    expect(hidden).not.toHaveBeenCalled();
  });

  it('asks for nothing when untouched for a while, or when the phone saves data', async () => {
    const read = vi.fn(() => Promise.resolve());
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    mod.readAhead([at(1)], read);
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).not.toHaveBeenCalled();
    listeners.pointerdown!();
    nav.connection = { saveData: true };
    mod.readAhead([at(1)], read);
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).not.toHaveBeenCalled();
    nav.connection = { saveData: false };
    mod.readAhead([at(1)], read);
    await vi.advanceTimersByTimeAsync(5000);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
