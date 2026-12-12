// Area: maps
// Hikes over several trails (Kaden, Dec 12 2026).
import { describe, expect, it } from 'vitest';
import { lineLength, type LngLat } from './join';
import { hikesTo, trailsAlong } from './hikes';

const at = (x: number, y: number): LngLat => [-123 + x / (111_320 * Math.cos((50 * Math.PI) / 180)), 50 + y / 111_320];

describe('hikes to a place', () => {
  // From a road at (0,0): Lower Trail east 2 km, then Upper Trail north 2 km to a peak; a side trail west.
  const lower: LngLat[] = [at(0, 0), at(1000, 0), at(2000, 0)];
  const upper: LngLat[] = [at(2000, 0), at(2000, 1000), at(2000, 2000)];
  const side: LngLat[] = [at(0, 0), at(-800, 0)];
  const named = [{ name: 'Lower Trail', line: lower }, { name: 'Upper Trail', line: upper }, { name: 'Side Trail', line: side }];

  it('finds the way from the trailhead over two trails, and names them in order', () => {
    const hikes = hikesTo([lower, upper, side], named, [at(5, 5)], [{ name: 'Black Peak', kind: 'peak', at: at(2050, 2050) }]);
    expect(hikes).toHaveLength(1);
    expect(hikes[0]!.name).toBe('Black Peak');
    expect(hikes[0]!.via).toEqual(['Lower Trail', 'Upper Trail']);
    expect(lineLength(hikes[0]!.line)).toBeCloseTo(4000, -2);
  });

  it('leaves out places far from the trails, too close to the start, or with no trailhead', () => {
    expect(hikesTo([lower, upper], named, [at(0, 0)], [{ name: 'Lone Peak', kind: 'peak', at: at(5000, 5000) }])).toEqual([]);
    expect(hikesTo([lower, upper], named, [at(0, 0)], [{ name: 'Road Lake', kind: 'lake', at: at(300, 100) }])).toEqual([]);
    expect(hikesTo([lower, upper], named, [at(9000, 9000)], [{ name: 'Black Peak', kind: 'peak', at: at(2000, 2000) }])).toEqual([]);
  });

  it('ends a hike to a lake where the trails first reach its shore', () => {
    // A big lake north of Upper Trail's middle: its middle is far from the trail, its shore 50 m away.
    const shore = [at(1500, 1050), at(2500, 1050), at(2500, 3000), at(1500, 3000)];
    const hikes = hikesTo([lower, upper], named, [at(0, 0)], [{ name: 'Big Lake', kind: 'lake', at: at(2000 + 600, 2000), shore }]);
    expect(hikes).toHaveLength(1);
    expect(lineLength(hikes[0]!.line)).toBeLessThan(3200);
  });

  it('lists the trails along a way, leaving out one only brushed past', () => {
    expect(trailsAlong([...lower, ...upper.slice(1)], named)).toEqual(['Lower Trail', 'Upper Trail']);
  });
});
