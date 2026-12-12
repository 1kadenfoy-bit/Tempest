// Area: data
import { describe, expect, it } from 'vitest';
import { hasUv, stepFor, source } from './uv';

describe('GFS UV from the map files', () => {
  const t = (iso: string) => new Date(iso);
  // GFS's latest.json (read Dec 12, 2026): hourly to 120 h, then every 3 hours.
  const run = {
    validTimes: [t('2026-12-17T00:00Z'), t('2026-12-17T01:00Z'), t('2026-12-17T03:00Z'), t('2026-12-17T06:00Z')],
    variables: ['cloud_cover', 'uv_index', 'uv_index_clear_sky', 'temperature_2m'],
  };

  it('knows whether the files carry both UV values', () => {
    expect(hasUv(run)).toBe(true);
    expect(hasUv({ variables: ['uv_index'] })).toBe(false);
  });

  it('reads the step that holds a time, within 3 hours', () => {
    expect(stepFor(run, t('2026-12-17T01:00Z'))?.toISOString()).toBe('2026-12-17T01:00:00.000Z');
    expect(stepFor(run, t('2026-12-17T02:00Z'))?.toISOString()).toBe('2026-12-17T01:00:00.000Z');
    expect(stepFor(run, t('2026-12-17T08:59Z'))?.toISOString()).toBe('2026-12-17T06:00:00.000Z');
    expect(stepFor(run, t('2026-12-17T09:00Z'))).toBeNull();
    expect(stepFor(run, t('2026-12-16T23:00Z'))).toBeNull();
  });

  it('carries NOAA’s and Open-Meteo’s credits', () => {
    expect(source.attribution).toContain('NOAA');
    expect(source.attribution).toContain('Open-Meteo');
    expect(source.offline).toBe(false);
  });
});
