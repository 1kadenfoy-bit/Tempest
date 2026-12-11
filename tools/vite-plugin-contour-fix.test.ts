// The contour library's cache fix (tools/vite-plugin-contour-fix.ts) applies to the installed version, once.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { fixContourCache } from './vite-plugin-contour-fix.ts';

const file = createRequire(import.meta.url).resolve('maplibre-contour').replace(/index\.cjs$/, 'index.mjs');

describe('maplibre-contour cache fix', () => {
  it('applies to the installed library and takes the hook off once the item has come', () => {
    const fixed = fixContourCache(readFileSync(file, 'utf8'));
    expect(fixed).toContain('removeEventListener("abort", cancel)');
    expect(fixed.match(/onAbort\(abortController, cancel\)/g)).toHaveLength(1);
  });

  it('stops the build when the library text changes', () => {
    expect(() => fixContourCache('something else')).toThrow(/maplibre-contour changed/);
  });

  it('lets go of the asker\'s signal after the item comes, and still cancels before', async () => {
    // The fixed AsyncCache, run on its own: a signal that outlives the item no longer holds it.
    const src = fixContourCache(readFileSync(file, 'utf8'));
    const start = src.indexOf('class AsyncCache');
    const end = src.indexOf('\n}\n', start) + 3;
    const onAbort = (c: AbortController | undefined, a: () => void) => c?.signal.addEventListener('abort', a);
    const AsyncCache = new Function('onAbort', 'let num = 0;' + src.slice(start, end) + 'return AsyncCache;')(onAbort) as new (n: number) => {
      get: (k: string, s: (k: string, c: AbortController) => Promise<unknown>, c?: AbortController) => Promise<unknown>;
      size: () => number;
    };
    const cache = new AsyncCache(10);
    const asker = new AbortController();
    const added: unknown[] = [];
    const removed: unknown[] = [];
    const sig = asker.signal;
    const add = sig.addEventListener.bind(sig), rem = sig.removeEventListener.bind(sig);
    sig.addEventListener = ((t: string, f: unknown) => { added.push(f); add(t, f as EventListener); }) as typeof sig.addEventListener;
    sig.removeEventListener = ((t: string, f: unknown) => { removed.push(f); rem(t, f as EventListener); }) as typeof sig.removeEventListener;
    await cache.get('a', async () => 'tile', asker);
    await Promise.resolve();
    expect(added).toHaveLength(1);
    expect(removed).toEqual(added);
    // Cancelling while on its way still stops the shared request and drops the entry.
    const second = new AbortController();
    let sharedAborted = false;
    const pending = cache.get('b', (_k, c) => new Promise((_r, reject) => c.signal.addEventListener('abort', () => { sharedAborted = true; reject(new Error('canceled')); })), second);
    second.abort();
    await expect(pending).rejects.toThrow('canceled');
    expect(sharedAborted).toBe(true);
    expect(cache.size()).toBe(1);
  });
});
