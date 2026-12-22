// Area: data
import { describe, expect, it } from 'vitest';
import { OmHttpBackend } from '@openmeteo/file-reader';
import { filesToDrop, KeptPool, type KeptFile } from './kept-blocks';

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
