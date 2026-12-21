// Area: weather
import { describe, expect, it } from 'vitest';
import { aspectWeights, facingOf, parseTreeline, treelineAt, type TreelineFile } from './treeline';
import { slopePicture, treelinePicture, type RegionPaint } from './slopes';
import { mercX, mercY } from '../geo/mercator';

/** A grid with one 1° block whose cells all hold these ten values (10 m steps). */
function gridOf(values: number[], fill: (r: number, c: number) => number[] = () => values): TreelineFile {
  const b = new Uint8Array(20 * 16 * 10);
  for (let r = 0; r < 20; r++) for (let c = 0; c < 16; c++) b.set(fill(r, c), (r * 16 + c) * 10);
  // Rows from 90° N in 0.05° cells (20 a block), columns from 180° W in 0.0625° cells (16 a block).
  // 51°–52° N is block row 38; 118°–117° W is block column 62.
  return { cell: [0.05, 0.0625], block: [20, 16], step: 10, built: '2026-12-21', blocks: { '38,62': btoa(String.fromCharCode(...b)) } };
}
// N, E, S, W, all: forest top then tree limit.
const ROGERS = [183, 204, 186, 206, 195, 219, 196, 219, 190, 214];

describe('where the trees stop', () => {
  it('reads a cell’s forest top and tree limit, by the way a slope faces', () => {
    const g = parseTreeline(gridOf(ROGERS));
    expect(treelineAt(g, 51.5, -117.5)).toEqual({ treeline: 1900, alpine: 2140 });
    expect(treelineAt(g, 51.5, -117.5, 0)).toEqual({ treeline: 1830, alpine: 2040 });
    expect(treelineAt(g, 51.5, -117.5, 180)).toEqual({ treeline: 1950, alpine: 2190 });
    // North-east: halfway between north and east.
    const ne = treelineAt(g, 51.5, -117.5, 45)!;
    expect(ne.treeline).toBeCloseTo(1845);
  });

  it('has nothing outside the forecast areas', () => {
    const g = parseTreeline(gridOf(ROGERS));
    expect(treelineAt(g, 49.3, -123.1)).toBeNull();
  });

  it('blends smoothly between neighbouring cells', () => {
    // Forest top 1,500 m in the western half of the block, 2,000 m in the eastern.
    const g = parseTreeline(gridOf([], (_r, c) => Array(10).fill(c < 8 ? 150 : 200)));
    const west = -118 + 7.5 * 0.0625, east = -118 + 8.5 * 0.0625;
    expect(treelineAt(g, 51.5, west)!.treeline).toBeCloseTo(1500);
    expect(treelineAt(g, 51.5, east)!.treeline).toBeCloseTo(2000);
    expect(treelineAt(g, 51.5, (west + east) / 2)!.treeline).toBeCloseTo(1750);
  });

  it('weighs the four directions by how a slope faces', () => {
    expect(aspectWeights(null)).toBeNull();
    aspectWeights(0)!.forEach((v, i) => expect(v).toBeCloseTo(i === 0 ? 1 : 0));
    const w = aspectWeights(135)!;
    expect(w[1]).toBeCloseTo(0.5);
    expect(w[2]).toBeCloseTo(0.5);
  });

  it('finds which way ground faces, downhill', () => {
    // Higher to the south: the slope faces north.
    expect(facingOf(100, 100, 100, 150, 50)).toBeCloseTo(0);
    // Higher to the west: faces east.
    expect(facingOf(100, 150, 100, 100, 50)).toBeCloseTo(90);
    // Flat.
    expect(facingOf(100, 101, 100, 100, 50)).toBeNull();
  });

  it('paints each pixel by its own band heights from the trees', () => {
    const g = parseTreeline(gridOf(ROGERS));
    // A 2 × 1 box of flat ground in the block: 1,950 m is treeline, 2,200 m alpine.
    const merc: [number, number, number, number] = [mercX(-117.6), mercY(51.6), mercX(-117.4), mercY(51.4)];
    const heights = new Float32Array([1950, 2200]);
    const trees = treelinePicture(g, heights, merc, 2, 1);
    // A 250 m step over ~7 km is flatter than 5°: all directions together.
    expect(trees[0]).toBeCloseTo(1900);
    expect(trees[1]).toBeCloseTo(2140);
    const paint: RegionPaint[] = [{ heights: { treeline: 2500, alpine: 3000 }, colours: { btl: [1, 1, 1], tln: [2, 2, 2], alp: [3, 3, 3] }, fromTrees: true }];
    const px = slopePicture(heights, new Uint8Array([0, 0]), 2, 1, paint, trees);
    expect([...px.slice(0, 3)]).toEqual([2, 2, 2]);
    expect([...px.slice(4, 7)]).toEqual([3, 3, 3]);
    // The issuer's own heights (fromTrees false) win where it publishes them.
    const issued = slopePicture(heights, new Uint8Array([0, 0]), 2, 1, [{ ...paint[0]!, fromTrees: false }], trees);
    expect([...issued.slice(0, 3)]).toEqual([1, 1, 1]);
  });
});
