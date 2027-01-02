import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiWeight, firstAnswer, waitFor, wholeAnswer } from './api-cache';

describe('the API’s free limits', () => {
  it('weighs a request as Open-Meteo counts it', () => {
    const pts = Array.from({ length: 20 }, () => '49.1').join(',');
    const vars = Array.from({ length: 45 }, (_, i) => `v${i}`).join(',');
    expect(apiWeight(`https://x/v1/forecast?latitude=${pts}&longitude=${pts}&hourly=${vars}&start_hour=2026-11-17T00:00&end_hour=2026-11-19T00:00`)).toBeCloseTo(90);
    expect(apiWeight(`https://x/v1/forecast?latitude=49&longitude=-123&hourly=a,b&past_days=2&forecast_days=3`)).toBe(1);
    // Over two weeks counts extra.
    expect(apiWeight(`https://x/v1/forecast?latitude=49&longitude=-123&hourly=a&past_days=2&forecast_days=26`)).toBeCloseTo(2);
  });
  it('waits until enough has aged out of the minute', () => {
    const now = 1_000_000;
    expect(waitFor(90, [], now)).toBe(0);
    const log: [number, number][] = [[now - 50_000, 200], [now - 30_000, 200], [now - 10_000, 90]];
    expect(waitFor(5, log, now)).toBe(0);
    // 490 used; 90 more needs the oldest 200 gone: 10 s from now.
    expect(waitFor(90, log, now)).toBe(10_000);
  });
  it('lets the pin into the margin the map leaves, and no further', () => {
    const now = 1_000_000;
    const log: [number, number][] = [[now - 50_000, 100], [now - 10_000, 400]];
    expect(waitFor(8, log, now)).toBe(10_000);
    expect(waitFor(8, log, now, true)).toBe(0);
    expect(waitFor(90, log, now, true)).toBe(10_000);
  });
  it('keeps part of the day for the pin once the map has used its share, until midnight UTC', () => {
    const midnight = Date.parse('2026-12-22T00:00:00Z');
    const now = midnight + 20 * 3_600_000;
    // 7,980 calls since midnight, none in the last hour; yesterday's do not count.
    const log: [number, number][] = [[midnight - 3_600_000, 5_000], ...Array.from({ length: 19 }, (_, h): [number, number] => [midnight + h * 3_600_000, 420])];
    expect(waitFor(56, log, now)).toBe(4 * 3_600_000 + 30_000);
    expect(waitFor(8, log, now, true)).toBe(0);
    expect(waitFor(56, log, midnight + 86_400_000 + 30_000)).toBe(0);
  });
});

describe('the pin’s request, asked again when no answer begins', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  /** A service whose first `hung` requests never answer; the others do after 300 ms. */
  const service = (hung: number) => {
    const sent: RequestInit[] = [];
    const send = (init: RequestInit) => new Promise<Response>((res, rej) => {
      sent.push(init);
      init.signal!.addEventListener('abort', () => rej(init.signal!.reason as Error));
      if (sent.length > hung) setTimeout(() => res(new Response('ok')), 300);
    });
    return { sent, send };
  };
  const yes = () => Promise.resolve(true);

  it('sends one request when the answer comes', async () => {
    const { sent, send } = service(0);
    const got = firstAnswer(send, yes);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await (await got).text()).toBe('ok');
    expect(sent).toHaveLength(1);
  });
  it('answers within 3 s when the first connection hangs, and drops the hung one', async () => {
    const { sent, send } = service(1);
    let at = 0;
    const t0 = Date.now();
    const got = firstAnswer(send, yes).then((r) => { at = Date.now() - t0; return r; });
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await got).ok).toBe(true);
    expect(at).toBe(2_800);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.signal!.aborted).toBe(true);
  });
  it('sends no more than three, and fails when none answers', async () => {
    const { sent, send } = service(99);
    const got = expect(firstAnswer(send, yes)).rejects.toThrow('No answer in time');
    await vi.advanceTimersByTimeAsync(30_000);
    await got;
    expect(sent).toHaveLength(3);
  });
  it('sends nothing more without room under the free limits', async () => {
    const { sent, send } = service(1);
    const got = expect(firstAnswer(send, () => Promise.resolve(false))).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(30_000);
    await got;
    expect(sent).toHaveLength(1);
  });
  it('does not take an answer that began and then stopped for an answer', async () => {
    const sent: RequestInit[] = [];
    const send = (init: RequestInit) => {
      const n = sent.push(init);
      const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"a":')); if (n > 1) { c.enqueue(new TextEncoder().encode('1}')); c.close(); } } });
      return wholeAnswer(Promise.resolve(new Response(body, { status: 200 })));
    };
    const got = firstAnswer(send, yes, { asks: 2, after: 5_000 });
    await vi.advanceTimersByTimeAsync(4_900);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(await (await got).json()).toEqual({ a: 1 });
    expect(sent).toHaveLength(2);
  });
  it('passes a dropped connection on at once', async () => {
    const send = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(firstAnswer(send, yes)).rejects.toThrow('Failed to fetch');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
