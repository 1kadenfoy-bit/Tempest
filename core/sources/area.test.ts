import { describe, expect, it } from 'vitest';
import { areaContains, boxOfBounds, touches, WORLD } from './area';
import { BC, CANADA, CANADA_AND_US } from './areas';

const bounds = (w: number, s: number, e: number, n: number) => ({ getWest: () => w, getEast: () => e, getSouth: () => s, getNorth: () => n });

describe('boxOfBounds', () => {
  it('keeps an ordinary screen as it is', () => {
    boxOfBounds(bounds(-123.2, 49.3, -122.9, 49.5)).forEach((v, i) => expect(v).toBeCloseTo([-123.2, 49.3, -122.9, 49.5][i]!, 9));
  });
  it('puts a screen that crossed the 180° line back into −180 to 180, west past east', () => {
    expect(boxOfBounds(bounds(170, 50, 190, 60))).toEqual([170, 50, -170, 60]);
  });
  it('takes the whole width when the globe goes round, and clips the poles', () => {
    expect(boxOfBounds(bounds(-400, -95, 400, 95))).toEqual([-180, -90, 180, 90]);
  });
});

describe('where a screen is inside a source’s area (globe task 10)', () => {
  const box = (lon: number, lat: number, d = 0.2): [number, number, number, number] => [lon - d, lat - d, lon + d, lat + d];
  it('Canada’s sources are asked over Whistler and Calgary, not over Zermatt or Aspen', () => {
    expect(touches(CANADA, box(-122.95, 50.1))).toBe(true);
    expect(touches(CANADA, box(-114.07, 51.05))).toBe(true);
    expect(touches(CANADA, box(7.75, 46.02))).toBe(false);
    expect(touches(CANADA, box(-106.82, 39.19))).toBe(false);
  });
  it('radar (Canada and the US) is asked at Aspen, not at Zermatt', () => {
    expect(touches(CANADA_AND_US, box(-106.82, 39.19))).toBe(true);
    expect(touches(CANADA_AND_US, box(7.75, 46.02))).toBe(false);
  });
  it('BC’s fires are asked over Squamish, not over Banff’s east side or Seattle', () => {
    expect(touches(BC, box(-123.15, 49.7))).toBe(true);
    expect(touches(BC, box(-122.3, 47.6))).toBe(false);
  });
  it('a screen on the whole globe reaches every area; a pin is tested on its own', () => {
    expect(touches(BC, [-180, -90, 180, 90])).toBe(true);
    expect(areaContains(CANADA, 7.75, 46.02)).toBe(false);
    expect(areaContains(WORLD, 7.75, 46.02)).toBe(true);
  });
});
