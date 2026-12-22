import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dataUrl, parseData, station } from './snotel';

const answer = JSON.parse(readFileSync(new URL('./fixtures/data-2026-12-21.json', import.meta.url), 'utf8')) as unknown;
const olallie = station(['672:WA:SNTL', 'Olallie Meadows', 47.3741, -121.4421, 1222, -8]);

describe('SNOTEL snow stations', () => {
  it('reads several stations from one answer: the station’s clock to UTC, °F to °C, inches to cm (Dec 21, 2026)', () => {
    const got = parseData(answer, new Map([[olallie.station.id, -8]]));
    expect(got.size).toBe(7);
    const raw = (answer as { stationTriplet: string; data: { stationElement: { elementCode: string }; values: { date: string; value: number }[] }[] }[])
      .find((s) => s.stationTriplet === '672:WA:SNTL')!.data;
    const f = raw.find((d) => d.stationElement.elementCode === 'TOBS')!.values[0]!;
    const depth = raw.find((d) => d.stationElement.elementCode === 'SNWD')!.values.find((v) => v.date === f.date)!;
    const first = got.get(olallie.station.id)![0]!;
    expect(first.time.toISOString()).toBe(new Date(`${f.date.replace(' ', 'T')}:00-08:00`).toISOString());
    expect(first.airTemp).toBeCloseTo(((f.value - 32) * 5) / 9, 5);
    expect(first.snowDepth).toBeCloseTo(depth.value * 2.54, 5);
    expect(first.precip1h).toBeNull();
  });

  it('asks for several stations at once, whole days either side', () => {
    const p = new URL(dataUrl([olallie.station.id, 'usda-snotel:788:WA:SNTL'], new Date('2026-12-20T23:00:00Z'), new Date('2026-12-21T23:00:00Z'))).searchParams;
    expect(p.get('stationTriplets')).toBe('672:WA:SNTL,788:WA:SNTL');
    expect([p.get('beginDate'), p.get('endDate')]).toEqual(['2026-12-19', '2026-12-22']);
  });
});
