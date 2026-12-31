// Area: maps
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TREE_BYTES } from '../trees/trees';
import { COVER, CORN, cropAt, KINDS, localAt, plantsIn, smallOf, stepOf, treesOf, type Kind, type PlantsAsk } from './plants';
import { ARCTIC, CHAPARRAL, COAST, DESERT, DRY, HAWAII, LEAFY, MOUNTAINS, NORTH, PRAIRIE, REGIONS, SOUTH, lookOf, lookOn, readRegions, regionAt, regionShares, springSnowLine, treelineAt } from './regions';

const b = readFileSync('public/landscape/regions.bin');
const grid = readRegions(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);

describe('which landscape a place has', () => {
  it('is the one it really has', () => {
    const places: [string, number, number, number][] = [
      ['Tofino', -125.9, 49.15, COAST], ['The Black Tusk', -123.04, 49.97, COAST], ['Kamloops', -120.33, 50.68, DRY], ['Kelowna', -119.5, 49.9, DRY],
      ['Banff', -115.57, 51.18, MOUNTAINS], ['Revelstoke', -118.2, 51, MOUNTAINS], ['Whitehorse', -135, 60.7, NORTH], ['Yellowknife', -114.4, 62.45, NORTH],
      ['Algonquin', -78.5, 45.5, LEAFY], ['Halifax', -63.6, 44.65, LEAFY], ['Regina', -104.6, 50.4, PRAIRIE], ['Iqaluit', -68.5, 63.7, ARCTIC],
      ['Olympic rainforest', -123.9, 47.85, COAST], ['Yosemite', -119.55, 37.75, MOUNTAINS], ['Rocky Mountain National Park', -105.65, 40.35, MOUNTAINS], ['Moab', -109.55, 38.57, DRY],
      ['Tucson', -110.95, 32.2, DESERT], ['Death Valley', -116.9, 36.4, DESERT], ['Napa hills', -122.35, 38.5, CHAPARRAL], ['Des Moines', -93.6, 41.6, PRAIRIE], ['Vermont', -72.8, 44.2, LEAFY],
      ['Smoky Mountains', -83.5, 35.6, LEAFY], ['Atlanta', -84.4, 33.75, SOUTH], ['Orlando', -81.4, 28.5, SOUTH], ['Maui', -156.3, 20.8, HAWAII], ['Fairbanks', -147.7, 64.8, NORTH], ['Utqiagvik', -156.7, 71.25, ARCTIC],
    ];
    for (const [name, lon, lat, want] of places) expect(regionAt(grid, lon, lat), name).toBe(want);
    expect(regionAt(grid, -140, 45)).toBe(0);
    expect(regionAt(grid, 115, -8)).toBe(0);
  });

  it('hands over from one to the next, always adding up to a whole', () => {
    const out = new Float32Array(REGIONS);
    let mixed = 0;
    for (let lon = -124; lon < -118; lon += 0.013) if (regionShares(grid, lon, 50.4, out)) {
      expect(out.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 5);
      if (Math.max(...out) < 0.95) mixed++;
    }
    expect(mixed).toBeGreaterThan(5);
  });

  it('refuses a file cut short', () => {
    expect(() => readRegions(b.buffer.slice(b.byteOffset, b.byteOffset + 2000) as ArrayBuffer)).toThrow('do not fill');
  });
});

describe('the season', () => {
  it('follows the day, each landscape in its own time', () => {
    expect(lookOn(LEAFY, new Date(2026, 6, 1))).toEqual({ season: 'summer', turn: 0 });
    expect(lookOn(LEAFY, new Date(2026, 9, 15))).toEqual({ season: 'fall', turn: 1 });
    expect(lookOn(LEAFY, new Date(2026, 11, 24)).season).toBe('winter');
    expect(lookOn(LEAFY, new Date(2027, 2, 1)).season).toBe('winter');
    expect(lookOn(ARCTIC, new Date(2026, 8, 10)).season).toBe('fall');
    expect(lookOn(COAST, new Date(2026, 8, 10)).season).toBe('summer');
    expect(lookOn(LEAFY, new Date(2026, 4, 12)).season).toBe('spring');
    expect(lookOn(COAST, new Date(2026, 4, 1)).season).toBe('spring');
    expect(lookOn(ARCTIC, new Date(2026, 4, 12)).season).toBe('winter');
    // Just out, then closer to summer's green week by week.
    expect(lookOn(LEAFY, new Date(2026, 4, 12)).turn).toBeGreaterThan(lookOn(LEAFY, new Date(2026, 5, 5)).turn);
    expect(lookOf('spring')).toEqual({ season: 'spring', turn: 1 });
    expect(lookOf('fall')).toEqual({ season: 'fall', turn: 1 });
  });
});

describe('the treeline', () => {
  it('climbs southward, near its real height on known mountains', () => {
    // Typical treelines (m): Rainier, Yosemite, Rocky Mountain National Park, the Tetons, Denali.
    for (const [name, lat, lon, real] of [['Rainier', 46.85, -121.75, 1950], ['Yosemite', 37.85, -119.4, 3150], ['Longs Peak', 40.25, -105.6, 3450], ['Tetons', 43.74, -110.8, 3000], ['Denali', 63.3, -150.5, 850]] as const) expect(Math.abs(treelineAt(lat, lon) - real), name).toBeLessThan(250);
    // The east: Mount Washington, Katahdin; the Smokies' highest (2,025 m) is in the trees; Canada's side has none.
    expect(Math.abs(treelineAt(44.27, -71.3) - 1450)).toBeLessThan(50);
    expect(Math.abs(treelineAt(45.9, -68.92) - 1200)).toBeLessThan(100);
    expect(treelineAt(35.56, -83.5)).toBeGreaterThan(2100);
    expect(treelineAt(47.3, -71.1)).toBe(9000);
  });
});

describe('a picked spring’s snow', () => {
  it('lies on the high ground of the west alone', () => {
    // The Black Tusk stands in it, Whistler village does not; Algonquin has none.
    expect(springSnowLine(49.97, -123.04)).toBeLessThan(2000);
    expect(springSnowLine(50.12, -122.95)).toBeGreaterThan(900);
    expect(springSnowLine(45.5, -78.5)).toBeNull();
  });
});

const only = (region: number) => { const a = new Float32Array(REGIONS); a[region] = 1; return a; };
const ask = (region: number, cover: number, more: Partial<PlantsAsk> = {}): PlantsAsk => ({
  x: 2590, y: 5600, metres: 1570, small: false, season: 'summer', most: Infinity, cover: new Uint8Array(64 * 64).fill(cover), coverSide: 64, heights: new Float32Array(4).fill(400), heightsSide: 2,
  treeline: 1650, local: {}, corners: [0, 1, 2, 3].map(() => only(region)), lonLat: [-120, 50, 0.02, 0.014], blocked: null, blockedSide: 1, ...more,
});
const counts = (a: PlantsAsk) => { const t = plantsIn(a), out: Partial<Record<Kind, number>> = {}; for (const s of t.squares) out[KINDS[s.kind!]!] = (out[KINDS[s.kind!]!] ?? 0) + s.count; return out; };

describe('what stands on the ground', () => {
  it('is each landscape’s own', () => {
    expect(Object.keys(counts(ask(COAST, COVER.needle))).sort()).toEqual(['cedar', 'fir']);
    expect(Object.keys(counts(ask(DRY, COVER.needle)))).toContain('pine');
    expect(Object.keys(counts(ask(NORTH, COVER.needle)))).toContain('spruce');
    expect(Object.keys(counts(ask(LEAFY, COVER.leaf))).sort()).toEqual(['birch', 'leafy']);
    // Clear of the mixed border below it (Kaden, Dec 24 2026: "The boundary between regions should be a bit more natural").
    expect(Object.keys(counts(ask(MOUNTAINS, COVER.needle, { heights: new Float32Array(4).fill(2400), treeline: 2200, local: { larches: true } }))).sort()).toEqual(['fir', 'larch', 'windswept']);
    expect(counts(ask(ARCTIC, COVER.grassTundra))).toEqual({});
    expect(counts(ask(ARCTIC, COVER.grassTundra, { small: true, metres: 780 })).cotton).toBeGreaterThan(100);
  });

  it('is the United States’ own too: saguaros only in the Sonoran desert, palms in Florida, corn in Iowa', () => {
    expect(counts(ask(DESERT, COVER.shrub, { local: localAt(32.2, -111), lonLat: [-111, 32.2, 0.02, 0.014] })).cactus).toBeGreaterThan(20);
    expect(counts(ask(DESERT, COVER.shrub, { local: localAt(36.4, -116.9), lonLat: [-116.9, 36.4, 0.02, 0.014] })).cactus).toBeUndefined();
    expect(Object.keys(counts(ask(SOUTH, COVER.mixed, { local: localAt(28.5, -81.4) }))).sort()).toEqual(['leafy', 'palm', 'pine']);
    expect(Object.keys(counts(ask(SOUTH, COVER.mixed, { local: localAt(33.7, -84.4) }))).sort()).toEqual(['leafy', 'pine']);
    const crops = (lon: number, lat: number) => new Set(Array.from({ length: 200 }, (_, i) => cropAt(lon + i * 0.012, lat)));
    expect(crops(-94, 41.6)).toContain(CORN);
    expect(crops(-106, 50.4)).not.toContain(CORN);
  });

  it('changes with height a little at a time, not along a contour', () => {
    // At the very height the last trees begin, both forests stand; well under it, only the lower one does.
    const small = (h: number) => counts(ask(MOUNTAINS, COVER.needle, { heights: new Float32Array(4).fill(h), treeline: 2200 }));
    expect(small(1900).windswept).toBeGreaterThan(0);
    expect(small(1900).spruce).toBeGreaterThan(0);
    expect(small(1200).windswept).toBeUndefined();
  });

  it('is told by a small part of its trees far off, which knows how many it stands for', () => {
    const total = (a: PlantsAsk) => plantsIn(a).squares.reduce((n, q) => n + q.total!, 0);
    const all = ask(COAST, COVER.needle), part = { ...all, part: 0.03 };
    expect(plantsIn(part).count).toBeLessThan(plantsIn(all).count * 0.05);
    expect(Math.abs(total(part) / total(all) - 1)).toBeLessThan(0.15);
  });

  it('stands neither in water, ice nor towns, nor where the map has a road', () => {
    for (const c of [0, COVER.water, COVER.ice, COVER.town]) expect(plantsIn(ask(COAST, c)).count).toBe(0);
    const blocked = new Uint8Array(100 * 100);
    for (let j = 0; j < 100; j++) blocked.fill(255, j * 100, j * 100 + 50);
    const t = plantsIn(ask(COAST, COVER.needle, { blocked, blockedSide: 100 }));
    expect(t.count).toBeGreaterThan(5000);
    expect(t.squares.every((s) => s.column >= 2)).toBe(true);
  });

  it('keeps bales and flowers to their seasons', () => {
    const farm = (season: PlantsAsk['season']) => counts(ask(PRAIRIE, COVER.crops, { small: true, metres: 1600, season }));
    expect(farm('fall').bale).toBeGreaterThan(20);
    expect(farm('summer').wheat).toBeGreaterThan(1000);
    expect(farm('spring').bale ?? farm('spring').canola ?? farm('spring').wheat).toBeUndefined();
    expect(farm('spring').grass).toBeGreaterThan(500);
    expect(counts(ask(DRY, COVER.grass, { small: true, season: 'spring' })).flower).toBeGreaterThan(500);
    expect(farm('winter').canola).toBeUndefined();
    expect(counts(ask(MOUNTAINS, COVER.grass, { small: true, heights: new Float32Array(4).fill(2300), season: 'winter' })).flower).toBeUndefined();
  });

  it('is the same every time, and a distant piece is a fair part of the whole', () => {
    const all = plantsIn(ask(COAST, COVER.needle)), again = plantsIn(ask(COAST, COVER.needle)), some = plantsIn(ask(COAST, COVER.needle, { most: 500 }));
    expect(Buffer.from(all.data).equals(Buffer.from(again.data))).toBe(true);
    expect(some.count).toBe(500 * 16);
    const total = (t: typeof all) => t.squares.reduce((s, q) => s + q.total!, 0);
    expect(total(some) / total(all)).toBeGreaterThan(0.9);
    expect(total(some) / total(all)).toBeLessThan(1.1);
    expect(all.data.length).toBe(all.count * TREE_BYTES);
  });

  it('never lists more than there is room for, nor anything too tall to store', () => {
    for (let r = 1; r < REGIONS; r++) for (const c of Object.values(COVER)) for (let band = 0; band < 4; band++) {
      const trees = [treesOf(r, c, band), treesOf(r, c, band, { larches: true, saguaros: true, palms: true })], small = (['spring', 'summer', 'fall', 'winter'] as const).flatMap((s) => [0, 1, 2, 3].map((crop) => smallOf(r, c, band, s, crop)));
      for (const [lists, most] of [[trees, 340], [small, 1600]] as const) for (const list of lists) {
        expect(list.reduce((s, x) => s + x[1], 0)).toBeLessThanOrEqual(most);
        for (const [kind, , low, high] of list) { expect(low).toBeLessThanOrEqual(high); expect(high / stepOf(KINDS.indexOf(kind))).toBeLessThanOrEqual(255); }
      }
    }
  });
});
