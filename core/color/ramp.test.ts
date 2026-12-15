import { describe, expect, it } from 'vitest';
import tokens from '../../design/tokens.json';
import { lookupStrip, rampColor, rampPosition, steppedRamp, type Ramp } from './ramp';

// Kaden picked classic radar colours for precipitation on Dec 15, 2026 (Round 5
// colour study): six hard steps instead of a continuous ramp that got lighter
// with the amount. The tests below check the steps; the "lighter as values rise"
// test went with the old ramp, since classic radar runs green, yellow, red, purple.
const p = tokens.data.precipitation;
const rain: Ramp = steppedRamp(p.valueStops.map(([v]) => v!), p.rain.dark, p.cutoff);
const smooth: Ramp = { valueStops: [[0, 0], [10, 1]], colors: ['#000000', '#FFFFFF'] };

describe('colour ramps', () => {
  it('follows the value stops', () => {
    expect(rampPosition(smooth, 5)).toBeCloseTo(0.5);
    expect(rampColor(smooth, 5).slice(0, 3)).toEqual([128, 128, 128]);
  });
  it('holds each step’s colour from its value up to the next', () => {
    const hex = (c: number[]) => `#${c.slice(0, 3).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    expect(hex(rampColor(rain, 0.1))).toBe(p.rain.dark[0]);
    expect(hex(rampColor(rain, 0.49))).toBe(p.rain.dark[0]);
    expect(hex(rampColor(rain, 0.5))).toBe(p.rain.dark[1]);
    expect(hex(rampColor(rain, 1.9))).toBe(p.rain.dark[2]);
    expect(hex(rampColor(rain, 3))).toBe(p.rain.dark[3]);
    expect(hex(rampColor(rain, 5))).toBe(p.rain.dark[4]);
  });
  it('saturates at the top stop', () => {
    expect(rampColor(rain, 6)).toEqual(rampColor(rain, 40));
    expect(rampColor(rain, 6)).toEqual([0xb9, 0x3a, 0x9b, 1]);
  });
  it('draws nothing under the cutoff', () => {
    expect(rampColor(rain, 0.05)[3]).toBe(0);
    expect(rampColor(rain, 0.1)[3]).toBe(1);
  });
  it('can fade light amounts so the map shows through', () => {
    const a = { from: 0.7, full: 0.4 };
    expect(rampColor(rain, 0.1, a)[3]).toBeCloseTo(0.7);
    expect(rampColor(rain, 2, a)[3]).toBe(1);
    expect(rampColor(rain, 0.05, a)[3]).toBe(0);
  });
  it('makes strips with hard edges', () => {
    const strip = lookupStrip(rain, 0, 6, 61);
    const distinct = new Set(strip.filter((c) => c[3] > 0).map((c) => c.slice(0, 3).join()));
    expect(distinct.size).toBe(6);
  });
});
