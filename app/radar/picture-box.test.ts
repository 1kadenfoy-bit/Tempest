// Area: weather
import { describe, expect, it } from 'vitest';
import { mercX, mercY } from '../../core/geo/mercator';
import type { MercBox } from '../../render/grid-gl/picture-layer';
import { MOST_PX, planPicture } from './picture-box';

const box = (w: number, s: number, e: number, n: number): MercBox => [mercX(w), mercY(n), mercX(e), mercY(s)];
const AREA = box(-170, 17, -50, 67);

describe('the box one radar picture covers', () => {
  it('reaches past the screen, no finer than a quarter of ECCC\'s own pixel', () => {
    const view = box(-123.4, 49.2, -122.8, 49.9);
    const p = planPicture(view, AREA, null)!;
    expect(p.box[0]).toBeLessThan(view[0]);
    expect(p.box[3]).toBeGreaterThan(view[3]);
    // 0.6° of longitude and its margins is about 74 km here: about 295 pixels of 250 m.
    expect(p.width).toBeGreaterThan(280);
    expect(p.width).toBeLessThan(310);
  });

  it('is never larger than the most a phone should hold, and stays inside the radar\'s area', () => {
    const p = planPicture(box(-180, 10, -40, 75), AREA, null)!;
    expect(Math.max(p.width, p.height)).toBe(MOST_PX);
    expect(p.box).toEqual(AREA);
  });

  it('stays the same for a small move, and changes when the screen leaves it or comes much closer', () => {
    const p = planPicture(box(-126, 48, -122, 52), AREA, null)!;
    expect(planPicture(box(-125.5, 48.3, -121.5, 52.3), AREA, p)).toBe(p);
    expect(planPicture(box(-122, 48, -118, 52), AREA, p)).not.toBe(p);
    expect(planPicture(box(-124.2, 49.9, -123.8, 50.3), AREA, p)).not.toBe(p);
  });

  it('is none where no radar reaches', () => {
    expect(planPicture(box(5, 45, 11, 48), AREA, null)).toBeNull();
  });
});
