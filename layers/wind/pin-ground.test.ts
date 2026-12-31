// The wind at the pin waits for the models' own ground (Dec 31 2026): without
// it a ridge showed its valley's wind for the first seconds.
import { describe, expect, it } from 'vitest';
import { PROFILE_LEVELS, type PointSeries } from '../../core/vocabulary';
import { pinWind } from './index';
import type { PinData } from '../contract';

const times = [new Date('2026-12-10T21:00:00Z')];
/** Calm at 10 m, 60 km/h from the west aloft, −2 °C throughout. */
const series = (): PointSeries => {
  const values: Record<string, number[]> = { temperature_2m: [-2], relative_humidity_2m: [80], wind_speed_10m: [5], wind_direction_10m: [270], wind_gusts_10m: [8] };
  PROFILE_LEVELS.forEach((p, k) => {
    values[`geopotential_height_${p}hPa`] = [100 + k * 300];
    values[`temperature_${p}hPa`] = [-2];
    values[`wind_speed_${p}hPa`] = [60];
    values[`wind_direction_${p}hPa`] = [270];
  });
  return { lat: 49.39, lon: -122.95, times, values, stepHours: 1, label: { model: 'hrdps' } } as unknown as PointSeries;
};
const pin = (ground: PinData['ground']): PinData => ({ series: series(), elevation: 1316, ground });

describe('the wind at the pin and the models’ ground', () => {
  it('is not given while the ground is still being read', () => {
    expect(pinWind(pin(null))).toBeNull();
  });
  it('is the wind aloft once the ground is in', () => {
    expect(pinWind(pin({ hrdps: 600 }))!.speed[0]).toBeGreaterThan(20);
  });
  it('is the model’s 10 m wind where the ground could not be read', () => {
    expect(pinWind(pin({}))!.speed[0]).toBeCloseTo(5, 5);
  });
});
