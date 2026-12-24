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
    map.drawn = { plan: { single: true }, layer: 'temperature', feels: false, parts: [{ id: 'hrdps', grid: { lats: [49, 50], lons: [-123, -122], profiles: [node(0), node(4), node(0), node(4)], values: [{}, {}, {}, {}] } }] };
    expect(weatherAt(-123, 49.5, 1000)!.value).toBeCloseTo(5);
    expect(weatherAt(-122.5, 49.5, 1000)!.value).toBeCloseTo(7);
    expect(weatherAt(-122.5, 49.5, 2000)!.value).toBeCloseTo(2);
    expect(weatherAt(-121, 49.5, 1000)).toBeNull();
  });

  it('reads the rate of the cell the peak is in, and the part of it that is snow at the ground there', () => {
    const field = { bbox: [-124, 49, -122, 50], nx: 2, ny: 1, stepHours: 3, values: { precipitation: [3, 9], snowfall_water_equivalent: [0, 3] } };
    map.drawn = { plan: { single: true }, layer: 'precipitation', share: null, parts: [{ id: 'hrdps', field, shift: 0 }] };
    expect(weatherAt(-123.5, 49.5, 0)).toEqual({ value: 1, second: 0 });
    expect(weatherAt(-122.5, 49.5, 0)).toEqual({ value: 3, second: 1 });
    map.drawn = { plan: { single: true }, layer: 'precipitation', share: 0.5, parts: [{ id: 'hrdps', field, shift: 0 }] };
    expect(weatherAt(-122.5, 49.5, 0)).toEqual({ value: 3, second: 1.5 });
    expect(weatherAt(-120, 49.5, 0)).toBeNull();
  });
});
