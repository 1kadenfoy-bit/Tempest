import { describe, expect, it } from 'vitest';
import { boxAround, columnsAlong, isSide, sidePlaces, SIDES } from './slice';
import type { AirBox } from './volume';

const PIN = { lon: -122.95, lat: 49.39 };
/** Kilometres east and north of the pin. */
const away = (p: { lon: number; lat: number }) => [(p.lon - PIN.lon) * 111.32 * Math.cos((PIN.lat * Math.PI) / 180), (p.lat - PIN.lat) * 111.32] as const;

describe('the line of a side view', () => {
  it('runs through the pin, 22 km each way, west or north end first', () => {
    const d = 22 / Math.SQRT2;
    for (const [side, left] of [['ew', [-22, 0]], ['ns', [0, 22]], ['nesw', [-d, -d]], ['nwse', [-d, d]]] as const) {
      const line = sidePlaces(PIN, side, 22, 37);
      expect(away(line[18]!)[0]).toBeCloseTo(0, 6); expect(away(line[18]!)[1]).toBeCloseTo(0, 6);
      expect(away(line[0]!)[0]).toBeCloseTo(left[0], 6); expect(away(line[0]!)[1]).toBeCloseTo(left[1], 6);
      expect(away(line[36]!)[0]).toBeCloseTo(-left[0], 6); expect(away(line[36]!)[1]).toBeCloseTo(-left[1], 6);
    }
  });
  it('reads the air under each place, whichever way it runs', () => {
    // Humidity counts the cells: west to east by ones, south to north by tens.
    for (const side of SIDES) {
      const places = sidePlaces(PIN, side, 22, 10);
      const air: AirBox = { bbox: boxAround(places), nx: 10, ny: 10, levels: [{ z: new Float32Array(100), t: new Float32Array(100), rh: Float32Array.from({ length: 100 }, (_, k) => k) }] };
      const got = columnsAlong(air, places).map((c) => c[0]!.rh);
      const step = { ew: 1, ns: -10, nesw: 11, nwse: -9 }[side];
      expect(got.every((v, i) => i === 0 || v - got[i - 1]! === step)).toBe(true);
    }
  });
  it('knows its own directions only', () => {
    expect(isSide('ns')).toBe(true);
    expect(isSide('up')).toBe(false);
  });
});
