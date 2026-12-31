// Area: weather
import { expect, it } from 'vitest';
import { fetchUsGauge, parseDays, parseReadings } from './flows';

const row = (time: string, parameter_code: string, value: string | null) => ({ properties: { time, parameter_code, value } });

it('level and flow of one moment are one reading, in metres and m³/s', () => {
  const got = parseReadings({ features: [row('2026-12-28T00:15:00+00:00', '00060', '1000'), row('2026-12-28T00:00:00+00:00', '00060', '100'), row('2026-12-28T00:00:00+00:00', '00065', '10'), row('2026-12-28T00:30:00+00:00', '00060', null), row('2026-12-28T00:45:00+00:00', '00060', '-50')] });
  expect(got.map((r) => r.t)).toEqual([Date.UTC(2026, 11, 28), Date.UTC(2026, 11, 28, 0, 15)]);
  expect(got[0]!.level).toBeCloseTo(3.048);
  expect(got[0]!.flow).toBeCloseTo(2.832, 3);
  expect(got[1]!.level).toBeNull();
});
it('days keep their place, with none for a missing one', () => {
  const got = parseDays({ features: [row('2026-12-03', '00060', '200'), row('2026-12-01', '00060', '100')] });
  expect(got.from).toBe(Date.UTC(2026, 11, 1) / 86_400_000);
  expect(got.flow.map((v) => v && Math.round(v * 100))).toEqual([283, null, 566]);
});
it('another page is refused, and the address holds the gauge', async () => {
  expect(() => parseReadings({ code: 'NotFound' })).toThrow();
  let asked = '';
  await fetchUsGauge('12134500', new Date('2026-12-28T00:07:00Z'), ((url: string) => { asked = url; return Promise.resolve(new Response('{"features":[]}')); }) as typeof fetch);
  expect(asked).toContain('USGS-12134500&parameter_code=00060,00065&time=2026-12-28T00:00:00Z/..');
});
