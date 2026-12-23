import { expect, it } from 'vitest';
import { valuesIn, wideTurn } from './wide-turn';

const M = 1_000_000;

it('keeps what is unpacked at once small, in the order asked, and a failed file does not stop the rest', async () => {
  let held = 0;
  const seen: number[] = [], order: number[] = [];
  const job = (values: number, n: number) => wideTurn(values, async () => {
    seen.push(held += values);
    order.push(n);
    await new Promise((r) => setTimeout(r, 5));
    held -= values;
    if (n === 1) throw new Error('no signal');
    return n;
  });
  // Two small ones together, then the worldwide one alone, then small ones again.
  const got = await Promise.allSettled([3 * M, 4 * M, 12 * M, 2 * M, 2 * M].map(job));
  expect(order).toEqual([0, 1, 2, 3, 4]);
  expect(seen).toEqual([3 * M, 7 * M, 12 * M, 2 * M, 4 * M]);
  expect(got.map((g) => g.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
});

it('counts a read: its cells, for each variable', () => {
  expect(valuesIn([{ start: 10, end: 20 }, { start: 0, end: 5 }], 3)).toBe(150);
});
