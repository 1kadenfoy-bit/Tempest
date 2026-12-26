// Area: weather
import { describe, expect, it } from 'vitest';
import { fetchReadings, gaugeUrl, parseReadings } from './gauges';

const row = (DATETIME: string, LEVEL: number | null) => ({ properties: { DATETIME, LEVEL } });

describe('river gauges', () => {
  it('reads levels oldest first and drops empty ones', () => {
    const got = parseReadings({ features: [row('2026-12-26T02:00:00Z', 1.2), row('2026-12-26T01:00:00Z', 1.1), row('2026-12-26T03:00:00Z', null)] });
    expect(got.map((r) => r.v)).toEqual([1.1, 1.2]);
  });
  it('drops a lone jump, a fault of the gauge', () => {
    const got = parseReadings({ features: [1.1, 1.12, 9.9, 1.15, 1.2].map((v, k) => row(`2026-12-26T0${k}:00:00Z`, v)) });
    expect(got.map((r) => r.v)).toEqual([1.1, 1.12, 1.15, 1.2]);
  });
  it('asks for one gauge since an hour, and passes a failure on', async () => {
    expect(gaugeUrl('08MH024', new Date('2026-12-16T05:20:00Z'))).toContain('STATION_NUMBER=08MH024');
    expect(gaugeUrl('08MH024', new Date('2026-12-16T05:20:00Z'))).toContain('datetime=2026-12-16T05:00:00Z/..');
    await expect(fetchReadings('08MH024', new Date(), async () => new Response('', { status: 500 }))).rejects.toThrow('HTTP 500');
    expect(() => parseReadings({ oops: 1 })).toThrow();
  });
});
