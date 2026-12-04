import { describe, expect, it } from 'vitest';
import { WORLD, areaContains, coverage, outlineFromRing, isWorldBox, type Area } from './area';
import { BC, CANADA, CANADA_AND_US, US } from './areas';
import { handOvers, pick, pickAll, pickModels, servesAt, type Catalogue, type SourceEntry } from './catalogue';

const box = (w: number, s: number, e: number, n: number): Area => ({ name: 'box', rings: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });

const entry = (id: string, over: Partial<SourceEntry>): SourceEntry => ({
  id, name: id, kind: 'model', variables: ['precipitation'], area: WORLD, time: { kind: 'forecast', reachHours: 240 },
  gridKm: 15, offline: true, licence: 'x', attribution: 'x', link: 'https://x', ...over,
});

// A made-up world: a fine and a regional model over a "north" box, a fine one
// over a "south" box, two world models.
const north = box(-130, 45, -110, 60);
const south = box(-125, 30, -100, 50);
const cat: Catalogue = {
  sources: [
    entry('n-fine', { area: north, gridKm: 2.5, time: { kind: 'forecast', reachHours: 48 }, variables: ['precipitation', 'temperature profile'] }),
    entry('n-reg', { area: box(-170, 10, -50, 80), gridKm: 10, time: { kind: 'forecast', reachHours: 84 }, variables: ['precipitation', 'temperature profile'] }),
    entry('n-world', { gridKm: 15, time: { kind: 'forecast', reachHours: 240 }, variables: ['precipitation', 'temperature profile'] }),
    entry('s-fine', { area: south, gridKm: 3, time: { kind: 'forecast', reachHours: 18 } }),
    entry('s-world', { gridKm: 13, time: { kind: 'forecast', reachHours: 384 } }),
    entry('only-precip', { gridKm: 9, time: { kind: 'forecast', reachHours: 360 } }),
    entry('stations-n', { kind: 'stations', area: north, gridKm: null, time: { kind: 'observed', stepMinutes: 60 } }),
    entry('stations-s', { kind: 'stations', area: south, gridKm: null, time: { kind: 'observed', stepMinutes: 60 } }),
    entry('alerts-n', { kind: 'alerts', area: north, gridKm: null, time: { kind: 'issued' } }),
  ],
  chains: [
    { id: 'n', name: 'North', models: ['n-fine', 'n-reg', 'n-world'], priority: 0 },
    { id: 's', name: 'South', models: ['s-fine', 's-world'], priority: 1 },
    { id: 'world', name: 'World', models: ['n-world'], priority: 9, world: true },
  ],
};
const ids = (l: SourceEntry[]) => l.map((s) => s.id);
const NOW = new Date('2026-12-03T12:00:00Z');
const hoursAhead = (h: number) => new Date(NOW.getTime() + h * 3_600_000);

describe('areas', () => {
  it('holds points inside and not outside', () => {
    expect(areaContains(north, -120, 50)).toBe(true);
    expect(areaContains(north, -100, 50)).toBe(false);
    expect(areaContains(WORLD, 170, -80)).toBe(true);
  });

  it('measures how much of a box an area holds', () => {
    expect(coverage(north, [-125, 47, -115, 55])).toBe(1);
    expect(coverage(north, [-140, 47, -100, 55])).toBeGreaterThan(0.3);
    expect(coverage(north, [-140, 47, -100, 55])).toBeLessThan(0.7);
    expect(coverage(north, [0, 0, 10, 10])).toBe(0);
  });

  it('measures a box across the 180° line', () => {
    const pacific = box(170, -10, 190, 10);
    expect(coverage(pacific, [175, -5, -175, 5])).toBe(1);
  });

  it('closes a ring that goes round the pole over that pole', () => {
    // A ring round the North Pole at 70° N, unwrapped like the starter library's.
    const ring: [number, number][] = Array.from({ length: 37 }, (_, i) => [-180 + i * 10, 70]);
    const a = outlineFromRing('arctic', ring);
    expect(areaContains(a, 0, 85)).toBe(true);
    expect(areaContains(a, 100, 80)).toBe(true);
    expect(areaContains(a, 0, 60)).toBe(false);
  });

  it('knows a whole-Earth grid box', () => {
    expect(isWorldBox([[-180, -90], [179.85, -90], [179.85, 90], [-180, 90], [-180, -90]])).toBe(true);
    expect(isWorldBox([[-23.5, 29.5], [62.5, 29.5], [62.5, 70.5], [-23.5, 70.5], [-23.5, 29.5]])).toBe(false);
  });

  it('draws BC, Canada and the US where they are', () => {
    const at = (a: Area, lon: number, lat: number) => areaContains(a, lon, lat);
    // BC: Whistler, Revelstoke, Fernie, Fort Nelson, Atlin, Haida Gwaii, Victoria, Prince Rupert.
    for (const [lon, lat] of [[-122.95, 50.12], [-118.2, 51.0], [-115.06, 49.5], [-122.7, 58.8], [-133.7, 59.58], [-132.1, 53.25], [-123.37, 48.43], [-130.32, 54.31]] as const) {
      expect(at(BC, lon, lat), `${lon},${lat} in BC`).toBe(true);
      expect(at(CANADA, lon, lat), `${lon},${lat} in Canada`).toBe(true);
      expect(at(US, lon, lat), `${lon},${lat} not in the US`).toBe(false);
    }
    // Not BC: Banff, Whitehorse, Bellingham, Seattle, Juneau, Ketchikan.
    for (const [lon, lat] of [[-115.57, 51.18], [-135.06, 60.72], [-122.48, 48.75], [-122.33, 47.6], [-134.42, 58.3], [-131.64, 55.34]] as const) {
      expect(at(BC, lon, lat), `${lon},${lat} not in BC`).toBe(false);
    }
    // Canada outside BC: Banff, Whitehorse, Toronto, Montreal, Halifax, St. John's, Iqaluit, Alert.
    for (const [lon, lat] of [[-115.57, 51.18], [-135.06, 60.72], [-79.38, 43.65], [-73.57, 45.5], [-63.57, 44.65], [-52.71, 47.56], [-68.52, 63.75], [-62.35, 82.5]] as const) {
      expect(at(CANADA, lon, lat), `${lon},${lat} in Canada`).toBe(true);
    }
    // The US: Bellingham, Seattle, Salt Lake City, Denver, Buffalo, Detroit, Miami, Anchorage, Juneau, Honolulu, Attu.
    for (const [lon, lat] of [[-122.48, 48.75], [-122.33, 47.6], [-111.89, 40.76], [-104.99, 39.74], [-78.88, 42.89], [-83.05, 42.33], [-80.19, 25.76], [-149.9, 61.22], [-134.42, 58.3], [-157.86, 21.31], [172.9, 52.9]] as const) {
      expect(at(US, lon, lat), `${lon},${lat} in the US`).toBe(true);
      expect(at(CANADA, lon, lat), `${lon},${lat} not in Canada`).toBe(false);
      expect(at(CANADA_AND_US, lon, lat)).toBe(true);
    }
    // Neither: Greenland (Nuuk, Thule), Mexico City, Zermatt.
    for (const [lon, lat] of [[-51.72, 64.18], [-68.7, 76.53], [-99.13, 19.43], [7.75, 46.02]] as const) {
      expect(at(CANADA_AND_US, lon, lat), `${lon},${lat} in neither`).toBe(false);
    }
  });
});

describe('the picker: models', () => {
  it('gives the finest chain covering a place, then the world model', () => {
    expect(ids(pickModels(cat, { where: { lon: -120, lat: 50 } }))).toEqual(['n-fine', 'n-reg', 'n-world']);
  });

  it('lets the first chain lead where two kilometre-scale models overlap', () => {
    // (-120, 47) is in both fine models' boxes: the north chain goes first.
    expect(ids(pickModels(cat, { where: { lon: -120, lat: 47 } }))[0]).toBe('n-fine');
  });

  it('prefers a kilometre-scale lead over a coarser one of an earlier chain', () => {
    // (-105, 40): the north chain has only its 10 km model there; the south one has 3 km.
    expect(ids(pickModels(cat, { where: { lon: -105, lat: 40 } }))).toEqual(['s-fine', 's-world', 'n-world']);
  });

  it('lets the finer of two coarser leads go first, whatever the chain', () => {
    const c: Catalogue = {
      sources: [...cat.sources, entry('s-reg', { area: north, gridKm: 7, time: { kind: 'forecast', reachHours: 120 } })],
      chains: [cat.chains[0]!, { id: 's2', name: 'South 2', models: ['s-reg', 's-world'], priority: 1 }, cat.chains[2]!],
    };
    // (-60, 70): only the 10 km regional model reaches; a 7 km one of a later chain, once it covers, goes first.
    expect(ids(pickModels(c, { where: { lon: -60, lat: 70 } }))[0]).toBe('n-reg');
    const c2: Catalogue = { ...c, sources: c.sources.map((s) => (s.id === 's-reg' ? { ...s, area: box(-170, 10, -50, 80) } : s)) };
    expect(ids(pickModels(c2, { where: { lon: -60, lat: 70 } }))).toEqual(['s-reg', 's-world', 'n-world']);
  });

  it('uses the world chain where no regional model reaches', () => {
    expect(ids(pickModels(cat, { where: { lon: 20, lat: 0 } }))).toEqual(['n-world']);
  });

  it('wants a model to hold the whole box, but for a sliver', () => {
    // Mostly inside north, a sliver outside: still the north chain.
    expect(ids(pickModels(cat, { where: { box: [-130.5, 46, -112, 58] } }))[0]).toBe('n-fine');
    // Half outside: the fine model cannot lead.
    expect(ids(pickModels(cat, { where: { box: [-140, 46, -100, 58] } }))[0]).toBe('n-reg');
    // Looser, on request.
    expect(ids(pickModels(cat, { where: { box: [-140, 46, -100, 58] }, minCover: 0.3 }))[0]).toBe('n-fine');
  });

  it('keeps only models that carry what the layer needs', () => {
    expect(ids(pickModels(cat, { where: { lon: -105, lat: 40 }, needs: ['temperature profile'] }))).toEqual(['n-reg', 'n-world']);
  });

  it('hands over in time: models whose reach ends before the time are left out', () => {
    const at = (h: number) => ids(pickModels(cat, { where: { lon: -120, lat: 50 }, time: hoursAhead(h), now: NOW }));
    expect(at(1)).toEqual(['n-fine', 'n-reg', 'n-world']);
    expect(at(60)).toEqual(['n-reg', 'n-world']);
    expect(at(100)).toEqual(['n-world']);
    expect(at(300)).toEqual([]);
  });

  it('gives the stretch each model serves', () => {
    const chain = pickModels(cat, { where: { lon: -120, lat: 50 } });
    expect(handOvers(chain, NOW).map((x) => [x.id, (x.until.getTime() - NOW.getTime()) / 3_600_000])).toEqual([['n-fine', 48], ['n-reg', 84], ['n-world', 240]]);
  });

  it('keeps the model that led while it still holds most of the box (task 6: no flicker at an edge)', () => {
    // The north fine model holds 10/12 of this box, under the 0.9 a newcomer needs.
    const edge: [number, number, number, number] = [-130.8, 46, -126.8, 58];
    expect(ids(pickModels(cat, { where: { box: edge } }))[0]).toBe('n-reg');
    // Having led, it keeps the lead there.
    expect(ids(pickModels(cat, { where: { box: edge }, keep: 'n-fine' }))[0]).toBe('n-fine');
    // Further out, it gives way.
    expect(ids(pickModels(cat, { where: { box: [-133, 46, -129, 58] }, keep: 'n-fine' }))[0]).toBe('n-reg');
    // A sharper class of model takes over at once: from the 10 km regional model to the fine one.
    expect(ids(pickModels(cat, { where: { box: [-125, 52, -121, 56] }, keep: 'n-reg' }))[0]).toBe('n-fine');
    // From the world model too.
    expect(ids(pickModels(cat, { where: { box: [-125, 52, -121, 56] }, keep: 'n-world' }))[0]).toBe('n-fine');
    // Where two chains' fine models both hold it, the one that goes first takes over (Canada's first).
    expect(ids(pickModels(cat, { where: { box: [-122, 47, -118, 49] }, keep: 's-fine' }))[0]).toBe('n-fine');
    // Coming the other way, the north model, still holding most of the box, stays.
    expect(ids(pickModels(cat, { where: { box: [-122, 44.2, -118, 48.2] }, keep: 'n-fine' }))[0]).toBe('n-fine');
    expect(ids(pickModels(cat, { where: { box: [-122, 44.2, -118, 48.2] } }))[0]).toBe('s-fine');
  });

  it('never picks a model outside every chain (a choice by hand only)', () => {
    expect(ids(pickModels(cat, { where: { lon: 20, lat: 0 } }))).not.toContain('only-precip');
  });
});

describe('the picker: one-of-a-kind sources', () => {
  it('gives every source with data for the place', () => {
    expect(ids(pick(cat, { kind: 'stations', where: { lon: -120, lat: 47 } }))).toEqual(['stations-n', 'stations-s']);
    expect(ids(pick(cat, { kind: 'stations', where: { lon: -105, lat: 40 } }))).toEqual(['stations-s']);
    expect(ids(pick(cat, { kind: 'alerts', where: { lon: 20, lat: 0 } }))).toEqual([]);
  });

  it('gives every source touching a box', () => {
    expect(ids(pickAll(cat, { kind: 'stations', where: { box: [-140, 46, -120, 58] } }))).toEqual(['stations-n', 'stations-s']);
    expect(ids(pickAll(cat, { kind: 'stations', where: { box: [-140, 46, -126, 58] } }))).toEqual(['stations-n']);
    // A box smaller than the grid's spacing still finds the outline crossing it.
    expect(ids(pickAll(cat, { kind: 'stations', where: { box: [-125.2, 30.1, -124.9, 30.2] } }))).toEqual(['stations-s']);
  });

  it('knows observations are of the past, bulletins of their issue', () => {
    const obs = cat.sources.find((s) => s.id === 'stations-n')!;
    expect(servesAt(obs, hoursAhead(-1), NOW)).toBe(true);
    expect(servesAt(obs, hoursAhead(5), NOW)).toBe(false);
    expect(ids(pick(cat, { kind: 'stations', where: { lon: -120, lat: 50 }, time: hoursAhead(5), now: NOW }))).toEqual([]);
    expect(ids(pick(cat, { kind: 'alerts', where: { lon: -120, lat: 50 }, time: hoursAhead(5), now: NOW }))).toEqual(['alerts-n']);
  });
});
