// Area: weather
import { expect, it } from 'vitest';
import { alongShore } from './along-shore';

// Land east of x = 100; the water runs north east at 10 each way.
const run = alongShore((_x, _y, out) => { out[0] = 10; out[1] = 10; }, (x) => (x > 300 ? null : x < 100), () => 1);
const at = (x: number) => { const out = new Float32Array(2); run(x, 0, out); return [...out]; };

it('the water stands still on land and runs along the shore beside it', () => {
  expect(at(110)).toEqual([0, 0]);
  const beside = at(95);
  expect(beside[0]).toBeCloseTo(0);
  expect(beside[1]).toBeCloseTo(10);
  expect(at(87)[0], 'it starts to turn a little further out').toBeCloseTo(5);
  expect(at(50)).toEqual([10, 10]);
});
it('where the shore is not known yet, the water runs as the forecast has it', () => expect(at(400)).toEqual([10, 10]));
