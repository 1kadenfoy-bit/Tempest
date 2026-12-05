import { describe, expect, it } from 'vitest';
import { WORLD, type Area } from './area';
import type { Catalogue, SourceEntry } from './catalogue';
import { NONE, autoChooser, borderLines, handChooser, hasGap, maskAt, mercX, mercY, nearestStep, nodePlan, onlySource, regionBoxes, sourceMask, stepHoursAt } from './plan';

const box = (w: number, s: number, e: number, n: number): Area => ({ name: 'box', rings: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const entry = (id: string, over: Partial<SourceEntry>): SourceEntry => ({
  id, name: id, kind: 'model', variables: ['precipitation'], area: WORLD, time: { kind: 'forecast', reachHours: 240 },
  gridKm: 15, offline: true, licence: 'x', attribution: 'x', link: 'https://x', ...over,
});

// A made-up world: a fine model over a "north" box (Canada's chain, first), a
// fine one over a "south" box, and a world model last.
const north = box(-130, 45, -110, 60);
const south = box(-125, 30, -100, 50);
const cat: Catalogue = {
  sources: [
    entry('n-fine', { area: north, gridKm: 2.5 }),
    entry('s-fine', { area: south, gridKm: 3 }),
    entry('world', { gridKm: 15 }),
    entry('by-hand-only', { gridKm: 9 }),
  ],
  chains: [
    { id: 'n', name: 'North', models: ['n-fine', 'world'], priority: 0 },
    { id: 's', name: 'South', models: ['s-fine', 'world'], priority: 1 },
    { id: 'w', name: 'World', models: ['world'], priority: 9, world: true },
  ],
};
const all = () => true;
const merc = (w: number, s: number, e: number, n: number): [number, number, number, number] => [mercX(w), mercY(n), mercX(e), mercY(s)];

describe('which source each spot gets (Auto)', () => {
  const choose = autoChooser(cat, all);
  it('picks the best source that reaches each spot', () => {
    expect(choose(-120, 55)).toBe('n-fine');
    // Where both fine models reach, the first chain (Canada's) leads.
    expect(choose(-120, 47)).toBe('n-fine');
    expect(choose(-110, 35)).toBe('s-fine');
    // Beyond both: the world model fills in; a model in no chain never does.
    expect(choose(-150, 20)).toBe('world');
  });
  it('fills in from the next best source where the first does not serve the time', () => {
    const later = autoChooser(cat, (id) => id !== 'n-fine');
    // In both boxes the north chain leads, but its fine model has ended: the world model, as the chain says.
    expect(later(-120, 55)).toBe('world');
    // With the world model gone too, the south's fine model still covers the overlap: no gap.
    const noWorld = autoChooser(cat, (id) => id === 's-fine');
    expect(noWorld(-120, 47)).toBe('s-fine');
    expect(noWorld(-120, 55)).toBe(null);
  });
});

describe('a source picked by hand', () => {
  it('is itself inside its area and nothing outside (no stand-in)', () => {
    const choose = handChooser('n-fine', north);
    expect(choose(-120, 55)).toBe('n-fine');
    expect(choose(-140, 55)).toBe(null);
  });
});

describe('the mask', () => {
  it('marks each square with its source, with a hard edge on the outline', () => {
    const m = sourceMask(merc(-140, 50, -100, 58), 200, 60, autoChooser(cat, all));
    expect(new Set(m.ids)).toEqual(new Set(['n-fine', 'world']));
    expect(maskAt(m, -135, 54)).toBe('world');
    expect(maskAt(m, -129.9, 54)).toBe('n-fine');
    expect(maskAt(m, -130.3, 54)).toBe('world');
    expect(onlySource(m)).toBe(null);
    // Every square on the north box's side is purely its model.
    const boxes = regionBoxes(m);
    expect(boxes.get('n-fine')![0]).toBeCloseTo(-130, 0);
    expect(boxes.get('n-fine')![2]).toBeCloseTo(-110, 0);
    expect(boxes.get('world')![0]).toBeCloseTo(-140, 0);
  });
  it('is one source when one covers the box, and shows gaps by hand', () => {
    expect(onlySource(sourceMask(merc(-125, 50, -115, 55), 64, 64, autoChooser(cat, all)))).toBe('n-fine');
    const hand = sourceMask(merc(-140, 50, -100, 58), 100, 40, handChooser('n-fine', north));
    expect(hasGap(hand)).toBe(true);
    expect(maskAt(hand, -135, 54)).toBe(null);
    expect(hand.data.filter((x) => x === NONE).length).toBeGreaterThan(0);
  });
});

describe('profile nodes per source', () => {
  it('asks each source for the nodes its pixels blend between, inside its area', () => {
    const m = sourceMask(merc(-140, 50, -100, 58), 200, 60, autoChooser(cat, all));
    const lattice = { lons: [-140, -130, -120, -110, -100], lats: [50, 54, 58] };
    const plan = nodePlan(lattice, m, (id) => cat.sources.find((s) => s.id === id)!.area);
    const fine = plan.get('n-fine')!;
    const world = plan.get('world')!;
    // The world model covers the cells west of -130 and east of -110 only.
    expect(world.map((a) => a.node).sort((a, b) => a - b)).toEqual([0, 1, 3, 4, 5, 6, 8, 9, 10, 11, 13, 14]);
    // The fine model's cells reach from -130 to -110 (and a sliver past): every node of those cells.
    for (const a of fine) {
      // Each node asked inside the fine model's area, never outside it (the point service would refuse all).
      expect(a.lon).toBeGreaterThanOrEqual(-130);
      expect(a.lon).toBeLessThanOrEqual(-110);
      expect(a.lat).toBeGreaterThanOrEqual(45);
    }
    // The node at -100 lies outside the north box: asked at the nearest spot inside it instead.
    const edge = fine.find((a) => a.node === 4);
    if (edge) expect(edge.lon).toBeLessThanOrEqual(-110);
  });
});

describe('border lines from the coverage outlines', () => {
  const rings = cat.sources.flatMap((s) => s.area.rings);
  it('traces where the source changes, naming each side', () => {
    const pieces = borderLines(rings, autoChooser(cat, all), [-140, 50, -100, 58], 0.5);
    expect(pieces.length).toBeGreaterThan(0);
    // The west edge of the north box (-130), between the world model and the fine one.
    const west = pieces.filter((p) => p.coords.every(([x]) => Math.abs(x + 130) < 1e-6));
    expect(west.length).toBe(1);
    expect(new Set([west[0]!.left, west[0]!.right])).toEqual(new Set(['n-fine', 'world']));
    // The east edge (-110) is a border too; inside the screen the south box's outline is not (north leads on both sides).
    expect(pieces.some((p) => p.coords.every(([x]) => Math.abs(x + 110) < 1e-6))).toBe(true);
    expect(pieces.every((p) => p.coords.every(([, y]) => y >= 50 && y <= 58.5))).toBe(true);
  });
  it('has no border when one source fills the box', () => {
    expect(borderLines(rings, autoChooser(cat, all), [-125, 50, -115, 55], 0.5)).toEqual([]);
  });
  it('traces where a source picked by hand ends', () => {
    const pieces = borderLines(rings, handChooser('n-fine', north), [-140, 50, -100, 58], 0.5);
    expect(pieces.length).toBe(2);
    for (const p of pieces) expect([p.left, p.right]).toContain(null);
  });
  it('follows the time: a border between two others along an outline neither owns', () => {
    // n-fine has ended: north of 50 the world model, south of it the south's fine model, along the south box's top.
    const pieces = borderLines(rings, autoChooser(cat, (id) => id !== 'n-fine'), [-120, 44, -105, 56], 0.5);
    const top = pieces.filter((p) => p.coords.every(([, y]) => Math.abs(y - 50) < 1e-6));
    expect(top.length).toBe(1);
    expect(new Set([top[0]!.left, top[0]!.right])).toEqual(new Set(['s-fine', 'world']));
  });
});

describe('steps', () => {
  const t = (h: number) => new Date(Date.UTC(2026, 11, 5, h));
  it('shows a coarser source’s nearest real step', () => {
    const gdps = [t(0), t(3), t(6), t(9)];
    expect(nearestStep(gdps, t(4))!.toISOString()).toBe(t(3).toISOString());
    expect(nearestStep(gdps, t(5))!.toISOString()).toBe(t(6).toISOString());
    expect(nearestStep(gdps, t(10))).toBe(null);
    expect(nearestStep(gdps, t(1))).toBe(null);
    expect(stepHoursAt(gdps, t(4))).toBe(3);
  });
});
