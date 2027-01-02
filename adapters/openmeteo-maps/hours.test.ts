// Area: weather
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HoursPart } from '../../render/openmeteo-starter/om-reader';
import { parseHoursMeta, partsFor, readHours, readHoursAt, sumHours } from './hours';
import { fetchPointSeries } from './point-series';
import type { RunMetadata } from './run-metadata';

const H = 3_600_000, RUN = Date.parse('2027-01-01T12:00:00Z'), WRITTEN = 'Fri, 01 Jan 2027 17:49:27 GMT';
const meta = (run = RUN) => ({ chunk_time_length: 264, temporal_resolution_seconds: 3600, last_run_initialisation_time: run / 1000 });
/** What the made-up files hold: every variable 1 at each hour, written at `files.at`. */
const files = vi.hoisted(() => ({ at: 0, asked: [] as string[], byHour: vi.fn() }));
vi.mock('../../render/openmeteo-starter/om-reader', () => ({
  placeCell: () => [{ start: 0, end: 1 }, { start: 0, end: 1 }],
  readPointFast: (...a: unknown[]) => files.byHour(...a) as unknown,
  readHoursBox: (_m: string, parts: (v: string) => HoursPart[], count: number, vars: string[], _r: unknown, written: (at: number) => void) => {
    for (const v of vars) for (const p of parts(v)) { files.asked.push(p.url); written(files.at); }
    return Promise.resolve(Object.fromEntries(vars.map((v) => [v, Array.from({ length: count }, () => Float32Array.of(1))])));
  },
}));
const run = (hours: number[], model = 'cmc_gem_gdps_15km'): RunMetadata => ({ model, completed: true, referenceTime: new Date(RUN), lastModified: new Date(RUN), validTimes: hours.map((h) => new Date(RUN + h * H)), variables: ['precipitation', 'temperature_2m'] });
const answers = (body: unknown, written: string | null = WRITTEN) => { files.at = Date.parse(WRITTEN) - H; files.asked = []; vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { headers: written ? { 'last-modified': written } : {} })))); };
afterEach(() => { vi.unstubAllGlobals(); files.byHour.mockReset(); });

describe("a model's hours from the files that keep them together", () => {
  it('reads what the files say of themselves, and nothing from a page that is not that', () => {
    expect(parseHoursMeta(meta(), WRITTEN)).toEqual({ run: RUN, stepMs: H, length: 264, written: Date.parse(WRITTEN) });
    expect(parseHoursMeta(meta(), null)).toBeNull();
    expect(parseHoursMeta({}, WRITTEN)).toBeNull();
  });

  it('goes on in the next file where one ends', () => {
    const p = partsFor('m', 'v', new Date(RUN), 100, 195, 204);
    expect(p.map(({ url, ...x }) => ({ n: /chunk_(\d+)/.exec(url)![1], ...x }))).toEqual([{ n: '1', from: 95, to: 100, at: 0 }, { n: '2', from: 0, to: 5, at: 5 }]);
  });

  it('counts an amount since the time before, and has none at the first hour of the run', async () => {
    answers(meta());
    const r = run([0, 1, 2, 5, 8]);
    expect(await readHoursAt(r, r.validTimes, ['precipitation', 'temperature_2m'], 49, -123)).toEqual({ precipitation: [NaN, 1, 1, 3, 3], temperature_2m: [1, 1, 1, 1, 1] });
    expect((await readHoursAt(r, r.validTimes.slice(3), ['precipitation'], 49, -123))!.precipitation).toEqual([3, 3]);
    expect([...sumHours([1, 2, 4].map((x) => Float32Array.of(x)), 0, 2)]).toEqual([6]);
  });

  it('never mixes two runs: another run, or a file written after the run was named, is left to the files by hour', async () => {
    const r = run([0, 1]), ranges = [{ start: 0, end: 1 }, { start: 0, end: 1 }];
    answers(meta(RUN - 12 * H));
    expect(await readHours(r, r.validTimes, ['temperature_2m'], ranges)).toBeNull();
    expect(files.asked).toEqual([]);
    answers(meta());
    files.at = Date.parse(WRITTEN) + 1000;
    expect(await readHours(r, r.validTimes, ['temperature_2m'], ranges)).toBeNull();
    // A server that does not say when a file was written.
    files.at = NaN;
    expect(await readHours(r, r.validTimes, ['temperature_2m'], ranges)).toBeNull();
  });

  it('asks nothing for a model that was not compared', async () => {
    answers(meta());
    expect(await readHours(run([0, 1], 'other'), [new Date(RUN)], ['temperature_2m'], [])).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("the pin's amounts past the hourly steps", () => {
  it('gives every hour its own amount', async () => {
    answers(meta());
    const s = await fetchPointSeries(run([0, 1, 4]), ['precipitation'], 49, -123);
    expect(s.times.map((t) => (t.getTime() - RUN) / H)).toEqual([1, 2, 3, 4]);
    expect(s.values.precipitation).toEqual([1, 1, 1, 1]);
  });

  it('takes a three-hour step from the files by hour as what fell in all of it, not three times that', async () => {
    answers(meta(RUN - 12 * H));
    files.byHour.mockResolvedValue({ precipitation: [0.5, 13] });
    const s = await fetchPointSeries(run([0, 1, 4]), ['precipitation'], 49, -123);
    expect(s.values.precipitation).toEqual([0.5, 13]);
  });
});
