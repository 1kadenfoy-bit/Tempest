// Area: effects
import { describe, expect, it } from 'vitest';
import { eyeOf, riseStep, serves } from './tree-layer';
import { FORMS, treeModel, VERTEX_FLOATS } from './plant-models';

describe('tree layer', () => {
  it('takes several frames to bring new trees up, however slow they are', () => {
    expect(riseStep(5000)).toBeLessThan(0.4);
    expect(riseStep(90)).toBeCloseTo(0.1);
  });

  it('finds where the camera stands from its matrix', () => {
    // A camera at (2, 3, 5) looking straight down: x and y are offsets, and the depth below it is w.
    const columns = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, -2, -3, 0, 5];
    eyeOf(columns).forEach((v, i) => expect(v).toBeCloseTo([2, 3, 5][i]!));
  });

  it('builds a tree no wider or taller than one, with a trunk of its own', () => {
    const m = treeModel(6, [[0.1, 1, 1]], true);
    expect(m.length).toBe((6 * 3 + 6 * 6) * 8);
    for (let i = 0; i < m.length; i += 8) {
      expect(Math.hypot(m[i]!, m[i + 1]!)).toBeLessThanOrEqual(1.0001);
      expect(m[i + 2]).toBeLessThanOrEqual(1);
      expect(Math.hypot(m[i + 4]!, m[i + 5]!, m[i + 6]!)).toBeCloseTo(1);
    }
  });

  it('keeps every kind inside its own size, whole triangles, and simpler from further off', () => {
    for (const [kind, form] of Object.entries(FORMS)) for (const set of [form.models, form.bare ?? []]) {
      set.forEach((m, level) => {
        expect(m.length % (3 * VERTEX_FLOATS), kind).toBe(0);
        if (level) expect(m.length, `${kind} ${level}`).toBeGreaterThanOrEqual(set[level - 1]!.length);
        for (let i = 0; i < m.length; i += VERTEX_FLOATS) {
          expect(Math.hypot(m[i]!, m[i + 1]!), `${kind} ${level} wide`).toBeLessThanOrEqual(1.35);
          expect(m[i + 2], `${kind} ${level} low`).toBeGreaterThanOrEqual(0);
          expect(m[i + 2], `${kind} ${level} tall`).toBeLessThanOrEqual(1.08);
          expect(m[i + 3], `${kind} ${level} sky`).toBeLessThanOrEqual(1.1);
        }
      });
    }
  });
});

describe('the picture of the ground under the trees', () => {
  it('is kept while it covers the trees in view without much waste', () => {
    const had = [0.1, 0.1, 0.2, 0.2];
    expect(serves(had, had)).toBe(true);
    expect(serves(had, [0.11, 0.1, 0.2, 0.19])).toBe(true);
    expect(serves(had, [0.11, 0.1, 0.21, 0.2])).toBe(false);
    expect(serves(had, [0.1, 0.1, 0.14, 0.2])).toBe(false);
  });
});
