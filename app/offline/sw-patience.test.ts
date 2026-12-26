// Area: offline
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// How the installed app chooses between the network and its own copy as it opens (public/sw.js).
describe('the service worker on a weak signal', () => {
  type Soonest = (network: Promise<Response>, kept: () => Promise<Response | undefined>) => Promise<Response>;
  const code = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
  const { soonest, wait } = new Function('self', `${code}\nreturn { soonest, wait: PATIENCE_MS };`)({ addEventListener() {} }) as { soonest: Soonest; wait: number };
  const after = (ms: number, name: string) => new Promise<Response>((r) => setTimeout(() => r(new Response(name)), ms));
  const text = async (r: Promise<Response>, ms: number) => { await vi.advanceTimersByTimeAsync(ms); return (await r).text(); };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows the newest when the network answers in time', async () => {
    expect(await text(soonest(after(wait - 100, 'new'), async () => new Response('kept')), wait)).toBe('new');
  });
  it('opens from its own copy when the network is slow, or gone', async () => {
    expect(await text(soonest(after(wait * 10, 'new'), async () => new Response('kept')), wait)).toBe('kept');
    expect(await text(soonest(Promise.reject(new Error('offline')), async () => new Response('kept')), 0)).toBe('kept');
  });
  it('waits for a slow network when it has no copy', async () => {
    expect(await text(soonest(after(wait * 10, 'new'), async () => undefined), wait * 10)).toBe('new');
  });
});
