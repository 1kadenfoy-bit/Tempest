// Area: weather
import { expect, it, vi } from 'vitest';
import type { GridRequest } from '../../core/geo/grid-request';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { sampleProfile } from '../../core/temperature/toposcale';

// Ground in waves up to 1,800 m; air 0 °C at 1,000 m falling 6 °C a kilometre, and 4 °C colder at 2 m, as in a valley at night.
const ground = (lon: number, lat: number) => 900 + 900 * Math.sin(lon * 40) * Math.cos(lat * 30);
const air = (z: number) => (1000 - z) * 0.006;
vi.mock('../../adapters/openmeteo-maps/ground-cells', () => ({
  fetchGroundBox: async (_run: unknown, _step: unknown, vars: string[], req: GridRequest) => {
    const { nx, ny, bbox: [w, s, e, n] } = req;
    const over = (f: (z: number) => number) => Float32Array.from({ length: nx * ny }, (_, k) => f(ground(w + (((k % nx) + 0.5) / nx) * (e - w), s + ((Math.floor(k / nx) + 0.5) / ny) * (n - s))));
    const values: Record<string, Float32Array> = {};
    for (const v of vars) {
      const h = /^wind_speed_(\d+)m$/.exec(v)?.[1];
      if (h) { values[`u_${h}m`] = over(() => Number(h)); values[`v_${h}m`] = over(() => 0); }
      else if (v === 'temperature_40m') values[v] = over((z) => air(z + 40));
      else if (v === 'temperature_2m') values[v] = over((z) => air(z) - 4);
      else if (v === 'relative_humidity_2m') values[v] = over(() => 90);
    }
    return { bbox: req.bbox, nx, ny, ground: over((z) => z), values };
  },
}));
const { nearGroundGrid } = await import('./near-ground');

const run = { model: 'cmc_gem_hrdps_west', referenceTime: new Date('2027-01-01T00:00:00Z') } as RunMetadata;
const step = new Date('2027-01-01T03:00:00Z');
const lattice = { lons: [-123.3, -123.2, -123.1], lats: [49.3, 49.4, 49.5] };

// Kaden, Jan 1 2027: "Hrdps west model shows blocky squares for temp … It should use elevation data like the other models."
it('gives the map HRDPS West\'s temperature by height, like the other models\' nodes', async () => {
  const d = (await nearGroundGrid(run, step, lattice, 10, 1, ['temperature_2m', 'relative_humidity_850hPa'] as never, false))!;
  expect(d.profiles).toHaveLength(9);
  for (const p of d.profiles) for (const z of [200, 700, 1100, 1600]) expect(Math.abs(sampleProfile(p.gh, p.temp, z) - air(z)), `${z} m`).toBeLessThan(0.4);
});

it('gives the wind at its own cells, at the heights it publishes above each one\'s ground', async () => {
  const d = (await nearGroundGrid(run, step, lattice, 10, 1, ['wind_speed_10m'] as never, false))!;
  expect(d.profiles.length).toBeGreaterThan(200);
  const v = d.values[0]!, speeds = Object.entries(v).filter(([k]) => k.startsWith('wind_speed_') && k.endsWith('hPa')).map(([, x]) => Math.round(x!));
  expect(v.wind_speed_10m).toBeCloseTo(10, 3);
  expect(new Set(speeds)).toEqual(new Set([10, 40, 80, 120]));
  expect(v.wind_direction_10m).toBeCloseTo(270, 3);
});
