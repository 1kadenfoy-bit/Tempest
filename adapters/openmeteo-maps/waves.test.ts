// Area: weather
import { expect, it, vi } from 'vitest';

const read = vi.hoisted(() => vi.fn());
vi.mock('../../render/openmeteo-starter/om-reader', async (real) => ({ ...(await real<object>()), readPointFast: read }));
import { fetchWavePoint } from './waves';
import type { RunMetadata } from './run-metadata';

it('Météo-France’s files say where the waves go and their mean period: turned to where from, and to the peak', async () => {
  const one = (v: number) => Float32Array.of(v), group = (n: string, h: number, t: number, d: number) => ({ [`${n}_height`]: one(h), [`${n}_period`]: one(t), [`${n}_direction`]: one(d) });
  read.mockResolvedValue({ ...group('wave', 5, 10, 60), ...group('swell_wave', 4, 11, 80), ...group('secondary_swell_wave', NaN, NaN, NaN), ...group('wind_wave', 3, 6, 10) });
  const t = new Date('2026-12-26T12:00:00Z'), [sea] = await fetchWavePoint({ model: 'meteofrance_wave', referenceTime: t, validTimes: [t] } as unknown as RunMetadata, [t], 49, -126);
  expect(sea).toMatchObject({ h: 5, from: 240, time: t.getTime() });
  expect(sea!.t).toBeCloseTo(12);
  expect(sea!.trains.map((x) => [x.kind, x.from])).toEqual([['swell', 260], ['wind', 190]]);
});
