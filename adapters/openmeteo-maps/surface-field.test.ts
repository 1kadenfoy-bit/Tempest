import { describe, expect, it } from 'vitest';
import { fileVariables, fromDirection, windParts } from './surface-field';

describe('the model’s own surface values (globe task 8)', () => {
  it('reads the wind as each model stores it: speed and direction, or its parts', () => {
    const gdps = { variables: ['temperature_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'] };
    const gfs = { variables: ['temperature_2m', 'relative_humidity_2m', 'wind_u_component_10m', 'wind_v_component_10m'] };
    const ifs = { variables: ['temperature_2m', 'dew_point_2m', 'wind_gusts_10m', 'wind_u_component_10m', 'wind_v_component_10m'] };
    const wind = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'] as const;
    expect(fileVariables(gdps, wind).sort()).toEqual(['wind_direction_10m', 'wind_gusts_10m', 'wind_speed_10m']);
    expect(fileVariables(gfs, wind).sort()).toEqual(['wind_u_component_10m', 'wind_v_component_10m']);
    expect(fileVariables(ifs, wind).sort()).toEqual(['wind_gusts_10m', 'wind_u_component_10m', 'wind_v_component_10m']);
    // What a file lacks is not asked for (ECMWF IFS keeps dew point, not humidity).
    expect(fileVariables(ifs, ['temperature_2m', 'relative_humidity_2m'])).toEqual(['temperature_2m']);
  });

  it('turns both into east and north parts and a speed in km/h', () => {
    // 36 km/h from the west (270°): blowing east.
    const a = windParts({ wind_speed_10m: Float32Array.of(36), wind_direction_10m: Float32Array.of(270) })!;
    expect(a.u[0]).toBeCloseTo(36);
    expect(a.v[0]).toBeCloseTo(0);
    expect(a.speed[0]).toBe(36);
    // The parts are kept in m/s in the files: 10 m/s from the north is 36 km/h blowing south.
    const b = windParts({ wind_u_component_10m: Float32Array.of(0), wind_v_component_10m: Float32Array.of(-10) })!;
    expect(b.u[0]).toBeCloseTo(0);
    expect(b.v[0]).toBeCloseTo(-36);
    expect(b.speed[0]).toBeCloseTo(36);
    expect(windParts({})).toBeNull();
  });

  it('gives the direction a wind blows from', () => {
    expect(fromDirection(36, 0)).toBeCloseTo(270);
    expect(fromDirection(0, -36)).toBeCloseTo(0);
    expect(fromDirection(-10, 0)).toBeCloseTo(90);
  });
});
