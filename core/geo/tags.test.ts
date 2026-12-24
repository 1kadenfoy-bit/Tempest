// Area: maps
import { describe, expect, it } from 'vitest';
import { metresApart, roomFor, standingOut, type Box } from './tags';

const area: Box = { x0: 0, y0: 100, x1: 320, y1: 440 };

describe('a tag on the map', () => {
  it('stands over the middle of its spot where there is room', () => {
    expect(roomFor({ x: 160, y: 300 }, 100, 58, area, [], 6)).toEqual({ x0: 110, y0: 242, x1: 210, y1: 300 });
  });

  it('moves in from the edge, but never off its spot', () => {
    expect(roomFor({ x: 30, y: 300 }, 100, 58, area, [], 6)!.x0).toBe(0);
    expect(roomFor({ x: 290, y: 300 }, 100, 58, area, [], 6)!.x1).toBe(320);
    expect(roomFor({ x: 5, y: 300 }, 100, 58, area, [], 6)).toBeNull();
    expect(roomFor({ x: 315, y: 300 }, 100, 58, area, [], 6)).toBeNull();
  });

  it('steps aside for its neighbour, or is left out', () => {
    const pin: Box = { x0: 60, y0: 240, x1: 170, y1: 300 };
    const moved = roomFor({ x: 200, y: 290 }, 100, 58, area, [pin], 6)!;
    expect(moved.x0).toBe(176);
    expect(roomFor({ x: 115, y: 290 }, 100, 58, area, [pin], 6)).toBeNull();
  });

  it('needs its whole height between the legend and the card', () => {
    expect(roomFor({ x: 160, y: 150 }, 100, 58, area, [], 6)).toBeNull();
    expect(roomFor({ x: 160, y: 450 }, 100, 58, area, [], 6)).toBeNull();
  });
});

describe('metres between two places', () => {
  it('is about 111 km a degree north, and less a degree east this far north', () => {
    expect(metresApart({ lng: -123, lat: 49 }, { lng: -123, lat: 50 })).toBeCloseTo(111_320, -2);
    expect(metresApart({ lng: -123, lat: 49.5 }, { lng: -122, lat: 49.5 })).toBeCloseTo(72_296, -2);
  });
});

describe('which summits stand out', () => {
  const at = (name: string, height: number, km: number) => ({ name, height, lng: -123, lat: 49 + km / 111.32 });
  it('puts the top of a massif before its shoulders, and a near one before one like it further off', () => {
    const got = standingOut([at('shoulder', 1425, 1.3), at('near top', 1449, 1), at('far shoulder', 1487, 7), at('far top', 1509, 6)], { lng: -123, lat: 49 });
    expect(got.map((p) => p.name)).toEqual(['far top', 'near top', 'far shoulder', 'shoulder']);
  });
  it('leaves a lone low hill behind a true summit only when it is as alone', () => {
    const got = standingOut([at('summit', 2300, 3), at('knob', 900, 3.2)], { lng: -123, lat: 49 });
    expect(got[0]!.name).toBe('summit');
  });
});
