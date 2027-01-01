// Area: data
import { describe, expect, it, vi } from 'vitest';
import { OmFileReader, OmHttpBackend } from '@openmeteo/file-reader';
import { lastOf } from './file-index';
import { filesToDrop, KeptPool, takeJoined, type KeptFile } from './kept-blocks';

const HOUR = 3_600_000;
const now = Date.UTC(2026, 11, 22, 18);
const file = (url: string, bytes: number, hoursAgo: number): KeptFile => ({ url, tag: 'a', size: 1000, eTag: 'a', lastModified: null, bytes, used: now - hoursAgo * HOUR });

describe('weather pieces kept on the phone', () => {
  it('drops files not used lately, whatever room is left', () => {
    expect(filesToDrop([file('new', 10, 1), file('old', 10, 40)], now).map((f) => f.url)).toEqual(['old']);
  });
  it('drops the least recently used first when over the limit', () => {
    expect(filesToDrop([file('c', 40, 3), file('a', 40, 1), file('b', 40, 2)], now, 100).map((f) => f.url)).toEqual(['c']);
    expect(filesToDrop([file('a', 40, 1), file('b', 40, 2)], now, 100)).toEqual([]);
  });
  it('gives one reader per file, as the library does', () => {
    const pool = new KeptPool({ backendOptions: { retries: 2, timeoutMs: 1000 }, maxBackends: 2 });
    const a = pool.backend('https://example.test/a.om');
    expect(pool.backend('https://example.test/a.om')).toBe(a);
    pool.backend('https://example.test/b.om');
    pool.backend('https://example.test/c.om');
    expect(pool.backend('https://example.test/a.om')).not.toBe(a);
  });
  // The kept reader fills in fields the library keeps private: a new version that renames them must fail here.
  it('finds the library’s fields it fills in', () => {
    const b = new OmHttpBackend({ url: 'https://example.test/a.om' });
    for (const k of ['fileSize', 'lastModified', 'eTag', 'metadataPromise']) expect(k in b, k).toBe(true);
  });
});

describe('pieces downloaded together', () => {
  const ask = (offset: number, size = 10) => ({ offset, size });
  it('joins the pieces that touch, and leaves the others for the next download', () => {
    const asks = [ask(50), ask(10), ask(0), ask(20), ask(70)];
    expect(takeJoined(asks)).toEqual([ask(0), ask(10), ask(20)]);
    expect(takeJoined(asks)).toEqual([ask(50)]);
    expect(takeJoined(asks)).toEqual([ask(70)]);
    expect(asks).toEqual([]);
  });
  it('joins no more than one download should hold', () => expect(takeJoined([ask(0), ask(10), ask(20)], 20)).toEqual([ask(0), ask(10)]));
  it('gives each asker its own bytes, in one request', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === 'HEAD') return Promise.resolve(new Response(null, { headers: { 'content-length': '1000', etag: 'a' } }));
      const range = (init!.headers as Record<string, string>).Range!, [from, to] = range.slice(6).split('-').map(Number) as [number, number];
      asked.push(range);
      return Promise.resolve(new Response(Uint8Array.from({ length: to - from + 1 }, (_, i) => from + i), { status: 206, headers: { 'content-range': `bytes ${from}-${to}/1000`, etag: 'a' } }));
    }));
    const b = new KeptPool({ backendOptions: { retries: 1, timeoutMs: 1000 }, maxBackends: 2 }).backend('https://example.test/joined.om');
    const got = await Promise.all([b.getBytes(8, 4), b.getBytes(0, 8), b.getBytes(100, 2)]);
    expect(got.map((x) => [...x])).toEqual([[8, 9, 10, 11], [0, 1, 2, 3, 4, 5, 6, 7], [100, 101]]);
    expect(asked.sort()).toEqual(['bytes=0-11', 'bytes=100-101']);
    vi.unstubAllGlobals();
  });
});

describe('where a file’s variables are', () => {
  it('reads as far as the last one wanted, once all are known', () => {
    expect(lastOf(['a', 'b', 'c', 'd'], ['c', 'a'])).toBe(2);
    expect(lastOf(['a', 'b'], ['a', 'z'])).toBe(-1);
  });
  // The index is read through what the library keeps to itself: a new version that renames it must fail here.
  it('finds the library’s own parts it uses', () => {
    const r = new OmFileReader(new OmHttpBackend({ url: 'https://example.test/a.om' }), {} as never);
    for (const k of ['metadataCache', 'backend', '_getChildMetadata']) expect(k in r, k).toBe(true);
  });
});
