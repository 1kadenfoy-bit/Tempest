// Area: weather
import { describe, expect, it } from 'vitest';
import { lineHeights, steadyLines } from './freezing-line';
import { latOf, mercX, mercY } from '../../core/geo/mercator';
import { GROUND_HEIGHTS, profilesFromGround } from '../../core/temperature/ground-profile';

// A made-up range: ridges up to 2,200 m, 6 km apart, as the real ground; the
// model has one cell every 2.5 km, each at its own ground's mean height.
const BOX = [-123.6, 49, -122.4, 49.8] as const;
const real = (lon: number, lat: number) => 1100 + 1100 * Math.sin((lon * 72 * 2 * Math.PI) / 6) * Math.cos((lat * 111 * 2 * Math.PI) / 14);
const merc: [number, number, number, number] = [mercX(BOX[0]), mercY(BOX[3]), mercX(BOX[2]), mercY(BOX[1])];
const size = 900;
const mosaic = { merc, width: size, height: size, data: new Float32Array(size * size) };
for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
  mosaic.data[r * size + c] = real((merc[0] + ((c + 0.5) / size) * (merc[2] - merc[0])) * 360 - 180, latOf(merc[1] + ((r + 0.5) / size) * (merc[3] - merc[1])));
}
const FREEZING = 1040;
const air = (z: number) => (FREEZING - z) * 0.006;

function cells(km: number, keep: (lon: number) => boolean = () => true) {
  const c = { lon: [] as number[], lat: [] as number[], height: [] as number[], temp: [] as number[], rh: [] as number[] };
  for (let lat = BOX[1] + 0.06; lat < BOX[3] - 0.06; lat += 0.0225) for (let lon = BOX[0] + 0.08; lon < BOX[2] - 0.08; lon += 0.034) {
    if (!keep(lon)) continue;
    const z = meanGround(lon, lat, km);
    c.lon.push(lon); c.lat.push(lat); c.height.push(z); c.temp.push(air(z)); c.rh.push(95);
  }
  return c;
}
const lons = [-123.52, -123.2, -122.88, -122.56], lats = [49.28, 49.6];
/** The mean of the real ground over a square `km` wide, as a model smooths it. */
function meanGround(lon: number, lat: number, km: number): number {
  let sum = 0;
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) sum += real(lon + (((i + 0.5) / 5 - 0.5) * km) / 72, lat + (((j + 0.5) / 5 - 0.5) * km) / 111);
  return sum / 25;
}
/** The real ground's height under every point of a line. */
const under = (f: { geometry: { coordinates: [number, number][] } }[]) => f.flatMap((x) => x.geometry.coordinates.map(([lon, lat]) => real(lon, lat)));

describe('the lines of a model without temperatures by height (Kaden, Dec 31 2026)', () => {
  it.each([1, 2.5])('follow the real ground\'s height, not the model\'s (%s km cells)', (km) => {
    const pack = profilesFromGround(cells(km), lons, lats)!;
    const lines = steadyLines(pack, lineHeights(mosaic, 900), ['0c', 'wetbulb']);
    const cold = under(lines['0c'].features), snow = under(lines.wetbulb.features);
    expect(cold.length).toBeGreaterThan(500);
    expect(cold.filter((z) => Math.abs(z - FREEZING) < 60).length / cold.length).toBeGreaterThan(0.95);
    // The label gives the height, as it does for the other models.
    expect(lines['0c'].features[0]!.properties.label).toMatch(/^0 °C · 1,0[345]0 m$/);
    // Wet-bulb 1.0 °C: lower than the freezing level.
    const mid = [...snow].sort((a, b) => a - b)[Math.floor(snow.length / 2)]!;
    expect(mid).toBeGreaterThan(700);
    expect(mid).toBeLessThan(FREEZING - 50);
  });

  it('carry on past the model\'s highest and lowest ground at the standard fall', () => {
    const c = { lon: [-123, -123, -123], lat: [49.3, 49.31, 49.32], height: [500, 510, 520], temp: [3, 3, 3], rh: null };
    const p = profilesFromGround(c, [-123.2, -122.88], [49.28, 49.6])!;
    const at = (z: number) => p.temp[GROUND_HEIGHTS.indexOf(z)]!;
    expect(at(2200) - at(1200)).toBeCloseTo(-6.5, 1);
    expect(Array.from(p.temp).every(Number.isFinite)).toBe(true);
  });

  it('use the nearest place that has cells past the model\'s edge, and nothing without any', () => {
    const west = profilesFromGround(cells(1, (lon) => lon < -123.2), lons, lats)!;
    expect(Array.from(west.temp).every(Number.isFinite)).toBe(true);
    expect(profilesFromGround({ lon: [], lat: [], height: [], temp: [], rh: null }, lons, lats)).toBeNull();
  });
});
