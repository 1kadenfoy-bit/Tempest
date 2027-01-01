// Area: weather
import { describe, expect, it } from 'vitest';
import type { OwnGround } from '../../adapters/openmeteo-api/point-series';
import { AIR_AT } from '../../core/temperature/ground-profile';
import { PROFILE_LEVELS } from '../../core/vocabulary';
import { levelsFrom, placesRound } from './near-ground';

// Air that is 0 °C at 1,000 m and falls 6 °C a kilometre, over cells at many heights.
const air = (z: number) => (1000 - z) * 0.006;
const cell = (height: number): OwnGround => ({
  height,
  // At 2 m a cold night's air, 4 °C colder: it must not reach the levels.
  values: {
    [`temperature_${AIR_AT}m`]: [air(height + AIR_AT)], temperature_2m: [air(height) - 4], relative_humidity_2m: [90],
    ...Object.fromEntries([10, 40, 80, 120].flatMap((h) => [[`wind_speed_${h}m`, [h]], [`wind_direction_${h}m`, [270]]])),
  },
});

describe('HRDPS West at the pin', () => {
  const places = placesRound(49.4, -123.2);
  const round = places.map((_, i) => cell((i * 137) % 1900));
  const v = levelsFrom(49.4, -123.2, cell(600), round, places, 1);
  const levels = PROFILE_LEVELS.map((l) => ({ z: v[`geopotential_height_${l}hPa`]![0]!, t: v[`temperature_${l}hPa`]![0]!, w: v[`wind_speed_${l}hPa`]![0]!, rh: v[`relative_humidity_${l}hPa`]![0]! }));

  it('has the temperature of the air at each height, read from the cells round it', () => {
    for (const p of levels) if (p.z <= 1900) expect(Math.abs(p.t - air(p.z)), `${p.z} m`).toBeLessThan(0.3);
    expect(levels.every((p) => Number.isFinite(p.t) && p.rh > 50 && p.rh < 90)).toBe(true);
  });

  it('has its published winds at their heights above its own ground', () => {
    const at = (z: number) => levels.find((p) => p.z === z)!.w;
    expect([at(600), at(640), at(680), at(720)]).toEqual([10, 40, 80, 120]);
    expect(levels[0]!.w).toBe(10);
    expect(levels.at(-1)!.w).toBe(120);
  });

  it('still has levels near the model\'s edge, from its own cell alone', () => {
    const own = levelsFrom(49.4, -123.2, cell(600), [], [], 1);
    expect(PROFILE_LEVELS.every((l) => Number.isFinite(own[`temperature_${l}hPa`]![0]!))).toBe(true);
  });
});
