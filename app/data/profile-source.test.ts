import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { PROFILE_LEVELS } from '../../core/vocabulary';

// The point service refuses for the day; the map files answer (a small stand-in for each file's contents).
const read = vi.fn();
const readPlaces = vi.fn();
vi.mock('../../render/openmeteo-starter/om-reader', async (load) => ({ ...(await load<object>()), readBoxFast: (...a: unknown[]) => read(...a) as unknown, readPlaces: (...a: unknown[]) => readPlaces(...a) as unknown }));

const RUN = new Date('2026-12-22T12:00:00Z');
const NOW = new Date('2026-12-22T22:00:00Z');
const KARAKOL = { lat: 42.49, lon: 78.39 };
const steps = (every: number, to: number) => Array.from({ length: to / every + 1 }, (_, i) => new Date(RUN.getTime() + i * every * 3_600_000));
const run = (model: string, every: number, variables: string[]): RunMetadata => ({ model, completed: true, referenceTime: RUN, lastModified: RUN, validTimes: steps(every, 240), variables });
const levels = (...names: string[]) => names.flatMap((n) => PROFILE_LEVELS.map((l) => `${n}_${l}hPa`));
const upper = run('cmc_gem_gdps_15km_upper_level', 3, levels('temperature', 'geopotential_height', 'relative_humidity', 'wind_speed', 'wind_direction'));
const surface = run('cmc_gem_gdps_15km', 1, ['temperature_2m', 'relative_humidity_2m', 'wind_speed_10m']);

/** Values every cell of a file holds: heights fall with pressure, winds from the west at 10 m/s. */
const valueOf = (v: string): number => {
  const l = Number(/_(\d+)hPa$/.exec(v)?.[1] ?? 1000);
  if (v.startsWith('geopotential')) return (1015 - l) * 10;
  if (v.startsWith('wind_u')) return 10;
  if (v.startsWith('wind_v')) return 0;
  return v === 'temperature_2m' ? -7 : 5;
};

describe('the map files when the point service’s daily limit is spent', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }), { status: 429 }))));
    read.mockReset();
    readPlaces.mockReset();
    readPlaces.mockImplementation((_model: string, _url: string, variables: string[], places: unknown[]) =>
      Promise.resolve(Object.fromEntries(variables.map((v) => [v, new Float32Array(places.length).fill(valueOf(v))]))));
    read.mockImplementation((model: string, _url: string, variables: string[], ranges: { start: number; end: number }[]) => {
      const cells = ranges.reduce((n, r) => n * (r.end - r.start), 1);
      return Promise.resolve({ model, ranges, values: Object.fromEntries(variables.map((v) => [v, new Float32Array(cells).fill(valueOf(v))])) });
    });
  });

  it('gives a pin in a new place its next two days, surface values from the model’s other files', async () => {
    const { ProfileSource } = await import('./profile-source');
    const source = new ProfileSource(() => [], () => false, () => surface);
    await expect(source.pinSeries(upper, KARAKOL.lat, KARAKOL.lon)).rejects.toThrow();
    expect(source.apiLongDown).toBe(true);
    const s = await source.nearSeries(upper, KARAKOL.lat, KARAKOL.lon, 48, []);
    expect(s.times[0]!.getTime()).toBeLessThanOrEqual(NOW.getTime());
    expect(s.times.at(-1)!.getTime()).toBeLessThanOrEqual(NOW.getTime() + 48 * 3_600_000);
    expect(s.times.length).toBeGreaterThan(14);
    expect(s.values.temperature_2m!.every((x) => x === -7)).toBe(true);
    expect(s.values.temperature_850hPa!.every((x) => x === 5)).toBe(true);
  });

  // Kaden, Dec 23 2026 ("fully out it works, zoomed in it works, in between it just doesn't seem to load"): a wide view of a
  // fine model (HRDPS) is filled from the map files too. This test said it was left empty until then.
  it('stops reading a place’s hours once the pin is somewhere else', async () => {
    const { ProfileSource } = await import('./profile-source');
    const source = new ProfileSource(() => [], () => false, () => surface);
    const left = source.nearSeries(upper, KARAKOL.lat, KARAKOL.lon, 48, []).then(() => 'read', () => 'stopped');
    await source.nearSeries(upper, KARAKOL.lat + 1, KARAKOL.lon, 6, []);
    expect(await left).toBe('stopped');
    // The second place's few hours and the two that were under way, of the 48 hours' 17 steps (two files each).
    expect(new Set(read.mock.calls.map((c) => c[1] as string)).size).toBeLessThan(10);
  });

  it('fills a wide view, of a coarse model and of a fine one', async () => {
    const { ProfileSource } = await import('./profile-source');
    const source = new ProfileSource(() => [], () => false, () => surface);
    const grid = await source.nodeGrid(upper, { lats: [38, 42, 46], lons: [72, 76, 80] }, upper.validTimes[4]!, levels('temperature') as never);
    expect(grid?.profiles).toHaveLength(9);
    const hrdps = { ...upper, model: 'cmc_gem_hrdps' };
    const fine = await source.nodeGrid(hrdps, { lats: [48, 50, 52], lons: [-125, -121, -117] }, upper.validTimes[4]!, levels('temperature') as never);
    expect(fine?.profiles).toHaveLength(9);
    expect(fine!.profiles[4]!.temp[0]).toBe(5);
    // Only the nodes' own cells are read, never the whole box.
    expect(read).not.toHaveBeenCalled();
    expect(readPlaces.mock.lastCall![3]).toHaveLength(9);
  });

  it('does not read a wide view’s next hour ahead of time from the files', async () => {
    const { ProfileSource } = await import('./profile-source');
    const source = new ProfileSource(() => [], () => false, () => surface);
    expect(await source.nodeGrid(upper, { lats: [38, 42, 46], lons: [72, 76, 80] }, upper.validTimes[4]!, levels('temperature') as never, { ahead: true })).toBeNull();
    expect(readPlaces).not.toHaveBeenCalled();
  });

  it('fills a wide view when the service fails twice in a row', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))));
    const { ProfileSource } = await import('./profile-source');
    const source = new ProfileSource(() => [], () => false, () => surface);
    const ask = () => source.nodeGrid(upper, { lats: [38, 42, 46], lons: [72, 76, 80] }, upper.validTimes[4]!, levels('temperature') as never);
    expect(await ask()).toBeNull();
    vi.setSystemTime(NOW.getTime() + 60_000);
    expect((await ask())?.profiles).toHaveLength(9);
  });

  it('leaves a wide view to the service while it refuses only briefly', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 404 }))));
    const { ProfileSource } = await import('./profile-source');
    const source = new ProfileSource(() => [], () => false, () => surface);
    expect(await source.nodeGrid(upper, { lats: [38, 42, 46], lons: [72, 76, 80] }, upper.validTimes[4]!, levels('temperature') as never)).toBeNull();
    expect(source.apiLongDown).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(readPlaces).not.toHaveBeenCalled();
  });

  it('reads a wind stored as its two parts as speed and direction', async () => {
    const { ProfileSource } = await import('./profile-source');
    const gfs = run('ncep_gfs025', 3, levels('temperature', 'geopotential_height', 'wind_u_component', 'wind_v_component'));
    const grid = await new ProfileSource(() => []).nodeGrid(gfs, { lats: [42, 43], lons: [78, 79] }, gfs.validTimes[4]!, ['wind_speed_850hPa', 'wind_direction_850hPa']);
    expect(grid!.values[0]!.wind_speed_850hPa).toBeCloseTo(36);
    expect(grid!.values[0]!.wind_direction_850hPa).toBeCloseTo(270);
  });
});
