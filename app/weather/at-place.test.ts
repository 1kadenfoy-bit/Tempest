// Area: weather
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The map's last drawn weather, made up here instead of drawn.
const map = vi.hoisted(() => ({ drawn: null as unknown }));
vi.mock('./fills', () => ({ drawnWeather: () => map.drawn, shareAt: (s: number) => s }));
const { weatherAt } = await import('./at-place');

beforeEach(() => { map.drawn = null; });

describe("a peak's own value, read from what the map's colours were drawn from", () => {
  it('has none while the map shows none', () => {
    expect(weatherAt(-123, 49.5, 1000)).toBeNull();
  });

  it('reads the temperature at the peak\'s height, between the nodes around it', () => {
    // Four nodes: 10° at sea level and 0° at 2,000 m in the west, 4° warmer in the east.
    const node = (add: number) => ({ gh: new Float32Array([0, 2000]), temp: new Float32Array([10 + add, add]) });
    map.drawn = { plan: { single: true }, layer: 'temperature', feels: null, parts: [{ id: 'hrdps', grid: { lats: [49, 50], lons: [-123, -122], profiles: [node(0), node(4), node(0), node(4)], values: [{}, {}, {}, {}] } }] };
    expect(weatherAt(-123, 49.5, 1000)!.value).toBeCloseTo(5);
    expect(weatherAt(-122.5, 49.5, 1000)!.value).toBeCloseTo(7);
    expect(weatherAt(-122.5, 49.5, 2000)!.value).toBeCloseTo(2);
    expect(weatherAt(-121, 49.5, 1000)).toBeNull();
  });

  it('reads the feels-like with the wind at the peak\'s height, not the model\'s calm ground wind (Kaden, Dec 27 2026)', () => {
    const gh = new Float32Array(14).map((_, k) => k * 250);
    const node = { gh, temp: new Float32Array(14).fill(-10) };
    const wind = { gh, u: new Float32Array(14).fill(40), v: new Float32Array(14), u10: 2, v10: 0, speed10: 2, gust10: 2 };
    const values = { wind_speed_10m: 2 };
    const part = { id: 'hrdps', grid: { lats: [49, 50], lons: [-123, -122], profiles: [node, node, node, node], values: [values, values, values, values] }, profilesAt: [wind, wind, wind, wind] };
    const mosaic = { merc: [0, 0, 1, 1], width: 1, height: 1, data: new Float32Array([2000]), key: '' };
    map.drawn = { plan: { single: true }, layer: 'temperature', feels: { mosaic, ground: new Float32Array([1000]) }, parts: [part] };
    expect(weatherAt(-122.5, 49.5, 2000)!.value).toBeCloseTo(-20.8, 1);
    expect(weatherAt(-122.5, 49.5, 900)!.value).toBeCloseTo(-10);
  });

  it('reads the rate of the cell the peak is in, and the part of it that is snow at the ground there', () => {
    const field = { bbox: [-124, 49, -122, 50], nx: 2, ny: 1, stepHours: 3, values: { precipitation: [3, 9], snowfall_water_equivalent: [0, 3] } };
    map.drawn = { plan: { single: true }, layer: 'precipitation', share: null, grids: [], parts: [{ id: 'hrdps', field, shift: 0 }] };
    expect(weatherAt(-123.5, 49.5, 0)).toEqual({ value: 1, second: 0 });
    expect(weatherAt(-122.5, 49.5, 0)).toEqual({ value: 3, second: 1 });
    map.drawn = { plan: { single: true }, layer: 'precipitation', share: 0.5, grids: [], parts: [{ id: 'hrdps', field, shift: 0 }] };
    expect(weatherAt(-122.5, 49.5, 0)).toEqual({ value: 3, second: 1.5 });
    expect(weatherAt(-120, 49.5, 0)).toBeNull();
  });

  it('reads how deep snow lies at a peak from the air above it', () => {
    // −2° at the peak and colder above: 12 cm of snow for each cm of water, by Kuchera's rule.
    const air = { gh: new Float32Array([0, 1000, 3000]), temp: new Float32Array([6, -1.99, -15]) };
    const field = { bbox: [-124, 49, -122, 50], nx: 1, ny: 1, stepHours: 1, values: { precipitation: [4], snowfall_water_equivalent: [4] } };
    const grid = { lats: [49, 50], lons: [-124, -122], profiles: [air, air, air, air], values: [{}, {}, {}, {}] };
    map.drawn = { plan: { single: true }, layer: 'precipitation', share: 1, grids: [{ id: 'hrdps', grid }], parts: [{ id: 'hrdps', field, shift: 0 }] };
    expect(weatherAt(-123, 49.5, 1000)!.kuchera).toBeCloseTo(12, 1);
    // Another model's air says nothing about this one's snow.
    map.drawn = { ...(map.drawn as object), grids: [{ id: 'rdps', grid }] };
    expect(weatherAt(-123, 49.5, 1000)).toEqual({ value: 4, second: 4 });
  });
});
