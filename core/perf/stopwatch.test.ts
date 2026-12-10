import { describe, expect, it } from 'vitest';
import { Stopwatch } from './stopwatch';

describe('stopwatch', () => {
  it('does nothing while off, and returns what the timed work returns', () => {
    const sw = new Stopwatch();
    expect(sw.start()).toBe(0);
    sw.stop('x', 123);
    sw.record('x', 1, 5);
    expect(sw.time('x', () => 7)).toBe(7);
    expect(sw.timed('x', (a: number, b: number) => a + b)(2, 3)).toBe(5);
    expect(sw.summary()).toEqual([]);
  });

  it('files timings under the part running, with counts, totals, worst, median and slowest 5%', () => {
    const sw = new Stopwatch();
    sw.on = true;
    sw.part = 'Pan';
    for (let i = 1; i <= 100; i++) sw.record('Rain or snow at height', i * 10, i);
    sw.record('Drawing', 5, 2);
    sw.part = 'Pinch';
    sw.record('Rain or snow at height', 2000, 50);
    const pan = sw.summary('Pan');
    expect(pan.map((x) => x.name)).toEqual(['Rain or snow at height', 'Drawing']);
    expect(pan[0]).toMatchObject({ count: 100, totalMs: 5050, maxMs: 100, medianMs: 51, p95Ms: 96, kind: 'busy' });
    expect(sw.summary()[0]).toMatchObject({ count: 101, totalMs: 5100 });
    expect(sw.partNames()).toEqual(['Pan', 'Pinch']);
  });

  it('says what ran during a freeze: each step inside it, and the time any step covered, nested steps once', () => {
    const sw = new Stopwatch();
    sw.on = true;
    // In the order they end, as the app records them.
    sw.record('Frame: draw precipitation', 105, 10); // 105–115, inside the frame
    sw.record('Frame: whole frame', 100, 30); // 100–130
    sw.record('Download', 90, 100, 'wait'); // waiting: not busy
    sw.record('Rain or snow at height', 140, 40); // 140–180
    sw.record('Late', 300, 5); // after the freeze
    const w = sw.between(110, 170);
    expect(w.steps.map((x) => [x.name, x.ms, x.count])).toEqual([
      ['Rain or snow at height', 30, 1],
      ['Frame: whole frame', 20, 1],
      ['Frame: draw precipitation', 5, 1],
    ]);
    // 110–130 and 140–170: 50 ms of the 60 ms freeze.
    expect(w.coveredMs).toBe(50);
  });

  it('gives each whole timing of a step that ended in a stretch, never a piece of one', () => {
    const sw = new Stopwatch();
    sw.on = true;
    sw.record('Frame: whole frame', 0, 10); // ends 10: before
    sw.record('Frame: whole frame', 15, 10); // ends 25: inside, though it began before 20
    sw.record('Other', 26, 1);
    sw.record('Frame: whole frame', 30, 12); // ends 42: inside
    sw.record('Frame: whole frame', 45, 10); // ends 55: after
    expect(sw.ended('Frame: whole frame', 20, 50)).toEqual([10, 12]);
    expect(sw.ended('Missing', 0, 100)).toEqual([]);
  });

  it('times waits until the promise settles, failed or not', async () => {
    const sw = new Stopwatch();
    sw.on = true;
    await sw.wait('ok', Promise.resolve(1));
    await sw.wait('failed', Promise.reject(new Error('no'))).catch(() => undefined);
    await Promise.resolve();
    expect(sw.summary().map((x) => [x.name, x.kind, x.count]).sort()).toEqual([['failed', 'wait', 1], ['ok', 'wait', 1]]);
  });
});
