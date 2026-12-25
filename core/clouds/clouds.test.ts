import { describe, expect, it } from 'vitest';
import { cloudHumidity, coverAt, coverAtHeight, decksOf, inCloud, kindOf, overGround, skyCover, skyWord, split, type AirLevel } from './clouds';
import { boxOverGround, cellAt, columnAt, makeVolume, SLICES, TOP, type AirBox } from './volume';
import { hoursInCloud, pinSkies, setCloudState, skyIndexAt } from './state';

/** A column every 500 m, cooling 6 °C per km from 5 °C at sea level, damp between the heights given. */
const column = (damp: [number, number, number][], lapse = 6): AirLevel[] => Array.from({ length: 21 }, (_, i) => {
  const z = i * 500;
  const d = damp.find(([a, b]) => z >= a && z <= b);
  return { z, t: 5 - (lapse * z) / 1000, rh: d ? d[2] : 30 };
});

describe('cloud cover from humidity', () => {
  it('starts at 70 % humidity and is full at 100 %', () => {
    expect(coverAt(70, 5)).toBe(0);
    expect(coverAt(100, 5)).toBe(1);
    expect(coverAt(92.5, 5)).toBeCloseTo(0.5, 5);
  });
  it('counts humidity over ice when cold', () => {
    expect(cloudHumidity(80, 0)).toBe(80);
    // At −30 °C air at 80 % over water is about 107 % over ice.
    expect(cloudHumidity(80, -30)).toBeGreaterThan(104);
    expect(cloudHumidity(80, -30)).toBeLessThan(110);
  });
});

describe('clouds in a column', () => {
  it('finds a base and top between the levels', () => {
    const [d, ...rest] = decksOf(column([[1500, 2500, 98]]), 0);
    expect(rest).toHaveLength(0);
    expect(d!.base).toBeGreaterThan(1000); expect(d!.base).toBeLessThan(1500);
    expect(d!.top).toBeGreaterThan(2500); expect(d!.top).toBeLessThan(3000);
    // Its coldest level (−10 °C at 2,500 m) is the fullest: 98 % over water is past saturation over ice.
    expect(d!.cover).toBe(1);
  });
  it('keeps two clouds apart, lowest first, and starts one on the ground at the ground', () => {
    const decks = decksOf(column([[0, 1500, 99], [4000, 4500, 95]]), 800);
    expect(decks).toHaveLength(2);
    expect(decks[0]!.base).toBe(800);
    expect(inCloud(decks, 800)).toBe(true);
    expect(inCloud(decks, 3000)).toBe(false);
  });
  it('leaves out cloud below the ground, and says nothing for missing air', () => {
    expect(decksOf(column([[0, 500, 99]]), 2000)).toHaveLength(0);
    expect(decksOf([], 0)).toHaveLength(0);
    expect(decksOf(column([]).map((l) => ({ ...l, rh: NaN })), 0)).toHaveLength(0);
  });
  it('overlaps separate clouds by chance and splits the total by height', () => {
    const c = skyCover([{ base: 800, top: 1500, cover: 0.5, kind: 'Stratus' }, { base: 7000, top: 8000, cover: 0.5, kind: 'Cirrus' }]);
    expect(c.total).toBeCloseTo(0.75, 5);
    expect([c.low, c.mid, c.high]).toEqual([0.5, 0, 0.5]);
    expect(split(c).reduce((a, b) => a + b, 0)).toBeCloseTo(0.75, 5);
    expect(skyWord(0)).toBe('Clear');
    expect(skyWord(1)).toBe('Overcast');
  });
  it('names the likely kind', () => {
    expect(kindOf(8000, 9000, 0.4, 7)).toBe('Cirrus');
    expect(kindOf(3500, 4100, 0.9, 5)).toBe('Altocumulus');
    expect(kindOf(1200, 1900, 0.9, 5)).toBe('Stratocumulus');
    expect(kindOf(300, 700, 1, 3)).toBe('Stratus');
    expect(kindOf(1200, 2200, 0.4, 8)).toBe('Cumulus');
    expect(kindOf(1200, 5700, 0.7, 7)).toBe('Towering cumulus');
    expect(kindOf(800, 6500, 1, 5)).toBe('Nimbostratus');
  });
  it('reads the cover at a height', () => {
    expect(coverAtHeight(column([[1500, 2500, 100]]), 2000)).toBe(1);
    expect(coverAtHeight(column([]), 2000)).toBe(0);
  });
});

describe('the volume for the map', () => {
  const box = (): AirBox => {
    const col = column([[1500, 2500, 100]]);
    return { bbox: [-124, 49, -122, 50], nx: 2, ny: 1, levels: col.map((l) => ({ z: Float32Array.of(l.z, l.z), t: Float32Array.of(l.t, l.t), rh: Float32Array.of(l.rh, 20) })) };
  };
  it('puts cloud at its height, in its own cell only', () => {
    const v = makeVolume(box());
    const slice = Math.floor((2000 / TOP) * SLICES);
    expect(v.any).toBe(true);
    expect(v.data[(slice * 2 + 0) * 2]).toBe(255);
    expect(v.data[(slice * 2 + 1) * 2]).toBe(0);
    expect(v.data[(Math.floor((5000 / TOP) * SLICES) * 2) * 2]).toBe(0);
  });
  it('finds the cell and its column', () => {
    expect(cellAt(box(), -122.5, 49.5)).toEqual([1, 0]);
    expect(cellAt(box(), -121, 49.5)).toBeNull();
    expect(columnAt(box(), 1, 0)[4]!.rh).toBe(20);
  });
});

describe('the pin through time', () => {
  it('counts the hours in cloud and finds the cursor’s step', () => {
    const t0 = Date.UTC(2026, 11, 22, 18);
    const times = Array.from({ length: 6 }, (_, i) => new Date(t0 + i * 3_600_000));
    setCloudState({
      pin: { lat: 49, lon: -123, elevation: 1000 },
      air: { times, stepHours: times.map(() => 1), columns: times.map((_, i) => column(i < 4 ? [[500, 1500, 99]] : [])) },
    });
    const skies = pinSkies();
    expect(hoursInCloud(skies, times[1]!, 24)).toBe(3);
    expect(skyIndexAt(skies, new Date(t0 + 2.5 * 3_600_000))).toBe(2);
    expect(skyIndexAt(skies, new Date(t0 - 1))).toBe(-1);
    expect(skyIndexAt(skies, new Date(t0 + 9 * 3_600_000))).toBe(-1);
  });
});

describe('over the ground: no cloud under the height where the lowest air condenses (Kaden, Dec 25, 2026)', () => {
  /** Stirred air: 5 °C at the ground, 9.8 °C cooler per km, holding the same vapour (dew point 1 °C there); damp enough to count as cloud from low down. */
  const stirred = (ground: number): AirLevel[] => Array.from({ length: 40 }, (_, i) => {
    const up = 40 + i * 100, t = 5 - 0.0098 * up;
    const most = (x: number) => Math.exp((17.62 * x) / (243.12 + x));
    return { z: ground + up, t, rh: up > 2000 ? 20 : Math.min(100, (100 * most(1)) / most(t)) };
  });
  it('starts at 125 m for each degree between temperature and dew point', () => {
    // 5 °C and 1 °C: 500 m up. Without the ground the damp air under it is called cloud.
    expect(decksOf(stirred(0), 0)[0]!.base).toBeLessThan(200);
    const [d] = decksOf(overGround(stirred(0), 0), 0);
    expect(d!.base).toBeGreaterThan(470); expect(d!.base).toBeLessThan(520);
    expect(d!.top).toBeCloseTo(decksOf(stirred(0), 0)[0]!.top, 5);
  });
  it('counts from the model\'s ground: a summit above it can stand in the cloud, a valley cannot', () => {
    const col = overGround(stirred(800), 800);
    expect(inCloud(decksOf(col, 1600), 1600)).toBe(true);
    expect(inCloud(decksOf(col, 1000), 1000)).toBe(false);
    expect(inCloud(decksOf(col, 300), 300)).toBe(false);
    expect(coverAtHeight(col, 1000)).toBe(0);
    expect(coverAtHeight(col, 1600)).toBeGreaterThan(0.5);
  });
  it('leaves higher cloud alone, and levels under the model\'s ground out', () => {
    const high = column([[3000, 4000, 95]]);
    expect(decksOf(overGround(high, 0), 0)).toEqual(decksOf(high, 0));
    expect(decksOf(overGround(column([[0, 500, 100], [3000, 4000, 95]]), 600), 0)).toHaveLength(1);
  });
  it('is within 250 m of the ground when the air is full to the ground: it does not tell fog from low cloud', () => {
    const [d] = decksOf(overGround(column([[0, 1000, 100]], 5), 0), 0);
    expect(d!.base).toBeLessThan(250);
  });
  it('counts the humidity at 2 m where the forecast has it', () => {
    const base = (humidity?: number) => decksOf(overGround(stirred(0), 0, humidity), 0)[0]!.base;
    expect(base(60)).toBeGreaterThan(base());
    expect(base(95)).toBeLessThan(base());
    expect(base(NaN)).toBe(base());
  });
  it('changes nothing where the ground is not known', () => {
    const col = column([[0, 1500, 99]]);
    expect(overGround(col, null)).toEqual(col);
    expect(overGround(col, NaN)).toEqual(col);
  });
  it('gives the map the same clouds as the pin', () => {
    const col = stirred(0), one = (f: (l: AirLevel) => number) => col.map((l) => Float32Array.of(f(l), f(l)));
    const z = one((l) => l.z), t = one((l) => l.t), rh = one((l) => l.rh);
    const air: AirBox = { bbox: [0, 0, 2, 1], nx: 2, ny: 1, levels: col.map((_, k) => ({ z: z[k]!, t: t[k]!, rh: rh[k]! })) };
    const over = boxOverGround(air, [0, NaN]);
    expect(decksOf(columnAt(over, 0, 0), 0)[0]!.base).toBeCloseTo(decksOf(overGround(col, 0), 0)[0]!.base, 1);
    expect(decksOf(columnAt(over, 1, 0), 0)[0]!.base).toBeCloseTo(decksOf(col, 0)[0]!.base, 1);
    const { data } = makeVolume(over), step = TOP / SLICES;
    const at = (m: number, cell: number) => data[(Math.floor(m / step) * 2 + cell) * 2]!;
    expect(at(150, 0)).toBe(0); expect(at(450, 0)).toBe(0); expect(at(750, 0)).toBeGreaterThan(0);
    expect(at(150, 1)).toBeGreaterThan(0);
  });
});
