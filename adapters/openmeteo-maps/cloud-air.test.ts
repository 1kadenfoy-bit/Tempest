import { describe, expect, it } from 'vitest';
import { CLOUD_VARIABLES, cloudVariables, fetchCloudPointApi } from './cloud-air';
import type { RunMetadata } from './run-metadata';

const run = (variables: readonly string[]) => ({ model: 'cmc_gem_hrdps', referenceTime: new Date('2026-12-22T12:00Z'), validTimes: [], variables }) as unknown as RunMetadata;

describe('the air the clouds are worked out from', () => {
  it('reads what a run lists, and nothing from a run without humidity by height', () => {
    expect(cloudVariables(run(CLOUD_VARIABLES))).toHaveLength(34);
    expect(cloudVariables(run(['temperature_2m', 'cloud_cover', 'relative_humidity_850hPa']))).toEqual([]);
  });

  it('gives every humidity level its height and temperature from one point request', async () => {
    const times = [0, 1].map((h) => new Date(Date.UTC(2026, 11, 22, 12 + h)));
    let asked = 0;
    const answer: typeof fetch = async (input) => {
      asked++;
      const u = new URL(String(input));
      const hourly: Record<string, number[]> = { time: times.map((t) => t.getTime() / 1000) };
      for (const v of u.searchParams.get('hourly')!.split(',')) {
        if (v === 'relative_humidity_2m') { hourly[v] = [91, 82]; continue; }
        const p = Number(/_(\d+)hPa$/.exec(v)![1]);
        const height = -8000 * Math.log(p / 1000);
        hourly[v] = v.startsWith('geo') ? [height, height] : v.startsWith('temp') ? [10 - height / 200, 8 - height / 200] : [p / 10, p / 20];
      }
      return new Response(JSON.stringify({ latitude: 49, longitude: -123, hourly }));
    };
    const { columns, humidity } = await fetchCloudPointApi(run([...CLOUD_VARIABLES, 'relative_humidity_2m']), times, 49, -123, answer);
    // The humidity at 2 m comes in the same request, for the air next to the ground (Kaden, Dec 25 2026: "Implement it").
    expect(humidity).toEqual([91, 82]);
    expect(asked).toBe(1);
    expect(columns).toHaveLength(2);
    expect(columns[0]).toHaveLength(19);
    // 950 hPa has no height or temperature of its own: both come from the levels around it.
    const l = columns[1]![1]!;
    expect(l.rh).toBeCloseTo(47.5, 3);
    expect(l.z).toBeCloseTo(-8000 * Math.log(0.95), 1);
    expect(l.t).toBeCloseTo(8 + (8000 * Math.log(0.95)) / 200, 2);
  });
});
