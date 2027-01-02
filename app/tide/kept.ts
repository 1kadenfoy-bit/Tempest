// Answers kept in memory: asked for once, shared while on their way, asked for
// again when old, and the last good one kept while the source does not answer.
import { failureReason } from '../data/kept-fetch';

interface Entry<T> { value: T | null; at: number; asking: Promise<T | null> | null }

export class Kept<T> {
  private entries = new Map<string, Entry<T>>();
  /** Why the last ask failed, in plain words, or null. */
  failure: string | null = null;

  /** `freshMs`: how long an answer stands; `most`: how many are kept. */
  constructor(private readonly freshMs: number, private readonly most: number) {}

  /** What is held now, however old. */
  held(key: string): T | null { return this.entries.get(key)?.value ?? null; }
  /** Everything held now, newest asked for last, with its key. */
  *all(): Generator<[string, T]> { for (const [k, e] of this.entries) if (e.value !== null) yield [k, e.value]; }
  /** Whether it is held and still fresh. */
  has(key: string): boolean { const e = this.entries.get(key); return !!e && e.value !== null && Date.now() - e.at < this.freshMs; }

  /** Asked for again the next time, and still held until then. */
  stale(key: string): void { const e = this.entries.get(key); if (e) e.at = 0; }

  ask(key: string, fetch: () => Promise<T>): Promise<T | null> {
    let e = this.entries.get(key);
    if (e && e.value !== null && Date.now() - e.at < this.freshMs) return Promise.resolve(e.value);
    if (e?.asking) return e.asking;
    if (!e) {
      e = { value: null, at: 0, asking: null };
      this.entries.set(key, e);
      if (this.entries.size > this.most) this.entries.delete(this.entries.keys().next().value!);
    }
    const mine = e;
    mine.asking = fetch()
      .then((value) => { mine.value = value; mine.at = Date.now(); this.failure = null; return value; })
      .catch((err) => { console.warn(`water: ${key.split('|')[0]} unavailable`, err); this.failure = failureReason(err); return mine.value; })
      .finally(() => { mine.asking = null; });
    return mine.asking;
  }
}

/** Runs tasks a few at a time, in order. */
export async function fewAtATime<T, R>(items: readonly T[], most: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(most, items.length) }, async () => {
    while (next < items.length) { const k = next++; out[k] = await run(items[k]!); }
  }));
  return out;
}
