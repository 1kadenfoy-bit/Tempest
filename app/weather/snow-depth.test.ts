// Area: weather
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as uv from '../../adapters/openmeteo-maps/uv';
import { gridRequest, WORLD_LIMIT } from '../../core/geo/grid-request';
import { runHolding, snowSpan } from './snow-depth';

const H = 3_600_000, start = Date.UTC(2026, 11, 25, 12);
const latest = { model: 'cmc_gem_hrdps', completed: true, referenceTime: new Date(start), lastModified: new Date(start), variables: ['snow_depth'], validTimes: Array.from({ length: 49 }, (_, i) => new Date(start + i * H)) };

describe('the run that holds an hour of snow', () => {
  it('is the latest from its own start on', () => {
    expect(runHolding(latest, new Date(start))).toBe(latest);
    expect(runHolding(latest, new Date(start + 30 * H))).toBe(latest);
  });
  it('is the newest earlier one for an hour before that', () => {
    const at = (h: number) => runHolding(latest, new Date(start + h * H));
    expect(at(-1).referenceTime).toEqual(new Date(start - 6 * H));
    expect(at(-6).referenceTime).toEqual(new Date(start - 6 * H));
    expect(at(-7).referenceTime).toEqual(new Date(start - 12 * H));
    expect(at(-60).validTimes[0]).toEqual(new Date(start - 60 * H));
    expect(at(-60).validTimes).toHaveLength(49);
  });
});

describe('the forecast’s own snow over the map', () => {
  afterEach(() => vi.restoreAllMocks());
  it('has a change for hours before the latest run, from one run, and goes on past HRDPS’s edge', async () => {
    const asked: string[] = [];
    vi.spyOn(uv, 'fetchSnowRun').mockResolvedValue(latest);
    vi.spyOn(uv, 'fetchUvRun').mockResolvedValue({ ...latest, model: 'ncep_gfs013' });
    // HRDPS: 1 cm more each hour, 10 cm more in every later run, 0 past its edge. GFS: 50 cm, 2 cm more each hour.
    vi.spyOn(uv, 'fetchSnowField').mockImplementation(async (run, step, req) => {
      asked.push(`${run.model}@${run.referenceTime.toISOString().slice(11, 13)}`);
      const h = (step.getTime() - start) / H, r = (run.referenceTime.getTime() - start) / (6 * H);
      const depth = run.model === 'cmc_gem_hrdps' ? 1 + r * 0.1 + h * 0.01 : 0.5 + h * 0.02;
      return { values: { snow_depth: new Float32Array(req.nx * req.ny).fill(depth) } } as unknown as Awaited<ReturnType<typeof uv.fetchSnowField>>;
    });
    const req = gridRequest([-165, 25, -100, 60], 2.5, WORLD_LIMIT)!;
    const s = (await snowSpan(new Date(start + H), new Date(start - 5 * H), new Date(start + 7 * H), req))!;
    const cell = (lon: number, lat: number) => { const [w, so, e, n] = req.bbox; return Math.floor(((lat - so) / (n - so)) * req.ny) * req.nx + Math.floor(((lon - w) / (e - w)) * req.nx); };
    expect(s.change[cell(-123, 50)]!).toBeCloseTo(0.12, 5);
    expect(s.depths[cell(-123, 50)]!).toBeCloseTo(1.01, 5);
    expect(s.change[cell(-112, 28)]!).toBeCloseTo(0.24, 5);
    expect(s.depths[cell(-112, 28)]!).toBeCloseTo(0.52, 5);
    expect(asked.filter((a) => a === 'cmc_gem_hrdps@06')).toHaveLength(2);
  });
});
