import { describe, expect, it } from 'vitest';
import { joinTrail, joinTrails, lineLength, metres, simplifyLine, wayAlong, wayBack, type LngLat } from './join';
import { ROUTE_STEP_M, grades, hoursAlong, keyPoints, legHours, toblerKmh, resample, routeSamples, shapeOf, slopeAt, smooth, streamCrossings, totals, type Sample } from './route';

/** A point `east` and `north` metres from a base point near Whistler. */
const at = (east: number, north: number): LngLat => [-123 + east / (111_320 * Math.cos((50 * Math.PI) / 180)), 50 + north / 111_320];

describe('distance', () => {
  it('measures a kilometre north as a kilometre', () => {
    expect(metres(at(0, 0), at(0, 1000))).toBeCloseTo(1000, -1);
    expect(lineLength([at(0, 0), at(0, 500), at(500, 500)])).toBeCloseTo(1000, -1);
  });
});

describe('joining a trail from tile pieces', () => {
  it('joins pieces cut at tile edges, with overlaps, into one line from end to end', () => {
    // A 3 km trail east, cut into three pieces that overlap by 40 m (the tiles' margins), points a hair apart where they meet.
    const piece = (from: number, to: number): LngLat[] => {
      const pts: LngLat[] = [];
      for (let x = from; x <= to; x += 100) pts.push(at(x, 0));
      if (pts[pts.length - 1]![0] !== at(to, 0)[0]) pts.push(at(to, 0));
      return pts;
    };
    const a = piece(0, 1040);
    const b = piece(1000, 2040).map(([x, y]) => [x + 1e-6, y] as LngLat);
    const c = piece(2000, 3000);
    const line = joinTrail([c, a, b], at(1500, 5));
    expect(lineLength(line)).toBeGreaterThan(2950);
    expect(lineLength(line)).toBeLessThan(3050);
    const ends = [line[0]!, line[line.length - 1]!].map((p) => metres(p, at(0, 0))).sort((x, y) => x - y);
    expect(ends[0]).toBeLessThan(5);
    expect(ends[1]).toBeGreaterThan(2995);
  });

  it('joins a piece whose cut end lies on the next piece, between its points', () => {
    // The neighbour's points are 400 m apart; the cut end is 7 m off one of them, on the line.
    const a: LngLat[] = [at(0, 0), at(400, 0), at(800, 0)];
    const b: LngLat[] = [at(407, 0), at(407, 1000)];
    const line = joinTrail([a, b], at(407, 900));
    expect(lineLength(line)).toBeGreaterThan(1390);
  });

  it('joins across a short gap, such as a bridge with no name', () => {
    const line = joinTrail([[at(0, 0), at(1000, 0)], [at(1025, 0), at(2000, 0)]], at(100, 0));
    expect(lineLength(line)).toBeGreaterThan(1990);
  });

  it('leaves out pieces that do not touch the tapped one, and short side spurs', () => {
    const main: LngLat[] = [at(0, 0), at(1000, 0), at(2000, 0)];
    const spur: LngLat[] = [at(1000, 0), at(1000, 200)];
    const elsewhere: LngLat[] = [at(0, 5000), at(3000, 5000)];
    const line = joinTrail([main, spur, elsewhere], at(10, 0));
    expect(lineLength(line)).toBeCloseTo(2000, -1);
  });

  it('lists two trails that share a name but do not touch as two', () => {
    const trails = joinTrails([[at(0, 0), at(1000, 0)], [at(1000, 0), at(2000, 0)], [at(0, 9000), at(500, 9000)]]);
    expect(trails.map((t) => Math.round(lineLength(t) / 100) * 100).sort((a, b) => a - b)).toEqual([500, 2000]);
  });

  it('simplifies a line without moving it more than asked', () => {
    const wiggly: LngLat[] = Array.from({ length: 101 }, (_, i) => at(i * 10, i % 2 ? 2 : 0));
    const simple = simplifyLine(wiggly, 5);
    expect(simple.length).toBe(2);
    expect(simplifyLine([at(0, 0), at(500, 100), at(1000, 0)], 5)).toHaveLength(3);
  });

  it('finds the way along trails between two taps, and none far from a trail', () => {
    // An L of trail: east 1 km, then north 1 km; a spur west.
    const trails: LngLat[][] = [[at(0, 0), at(1000, 0), at(1000, 1000)], [at(0, 0), at(-500, 0)]];
    const way = wayAlong(trails, at(20, 10), at(1010, 980))!;
    expect(lineLength(way)).toBeGreaterThan(1950);
    expect(lineLength(way)).toBeLessThan(2100);
    expect(wayAlong(trails, at(20, 10), at(3000, 3000))).toBeNull();
    // The way starts and ends on the trail, not at the taps beside it (Kaden, Dec 12: points snap to the trail).
    expect(metres(way[0]!, at(20, 0))).toBeLessThan(1);
    expect(metres(way[way.length - 1]!, at(1000, 980))).toBeLessThan(1);
  });

  it('joins two trails that cross with no shared point', () => {
    // A + of two trails; neither has a point where they cross.
    const trails: LngLat[][] = [[at(-1000, 0), at(1000, 0)], [at(0, -1000), at(0, 1000)]];
    const way = wayAlong(trails, at(-900, 0), at(0, 900))!;
    expect(way).not.toBeNull();
    expect(lineLength(way)).toBeGreaterThan(1790);
    expect(lineLength(way)).toBeLessThan(1810);
  });

  // Kaden, Dec 13: a route can be made a loop.
  it('finds a different way back for a loop, and says when there is none', () => {
    // A square of trails, 1 km a side: out along the south and east sides, back along the north and west.
    const square: LngLat[][] = [[at(0, 0), at(1000, 0), at(1000, 1000)], [at(1000, 1000), at(0, 1000), at(0, 0)]];
    const out: LngLat[] = [at(0, 0), at(1000, 0), at(1000, 1000)];
    const back = wayBack(square, out)!;
    expect(lineLength(back.way)).toBeCloseTo(2000, -2);
    expect(back.shared).toBeLessThan(0.1);
    // One trail only: the way back is the way out.
    const single = wayBack([out], out)!;
    expect(single.shared).toBeGreaterThan(0.9);
  });

  it('gives nothing for no pieces', () => {
    expect(joinTrail([], at(0, 0))).toEqual([]);
  });
});

describe('the route along the trail', () => {
  it('resamples a line at even spacing, ends included', () => {
    const r = resample([at(0, 0), at(1000, 0)], 100);
    expect(r).toHaveLength(11);
    expect(r[10]!.d).toBeCloseTo(1000, -1);
  });

  it('keeps long lines to the most points asked for', () => {
    expect(resample([at(0, 0), at(100_000, 0)], 20, 500).length).toBeLessThanOrEqual(501);
  });

  it('smooths out single-pixel noise', () => {
    const noisy = Array.from({ length: 50 }, (_, i) => 1000 + (i % 2 ? 4 : -4));
    const climb = (h: number[]) => h.reduce((s, x, i) => s + (i && x > h[i - 1]! ? x - h[i - 1]! : 0), 0);
    expect(climb(smooth(noisy, 20))).toBeLessThan(climb(noisy) / 5);
  });

  it('walks an out-and-back from its lower end and back again', () => {
    // 2 km rising 500 m from west to east; given east to west.
    const line: LngLat[] = [at(2000, 0), at(1000, 0), at(0, 0)];
    const heightAt = (lng: number) => 1000 + ((lng - at(0, 0)[0]) / (at(2000, 0)[0] - at(0, 0)[0])) * 500;
    const { samples, shape, turn } = routeSamples(line, heightAt, 50);
    expect(shape).toBe('out-and-back');
    expect(samples[0]!.e).toBeLessThan(1010);
    expect(samples[turn]!.e).toBeGreaterThan(1490);
    expect(samples[samples.length - 1]!.d).toBeCloseTo(4000, -1);
    const t = totals(samples);
    expect(t.up).toBeGreaterThan(470);
    expect(t.down).toBeCloseTo(t.up, 0);
  });

  // Kaden, Dec 23 2026 ("Okay start to implement"): short steep pitches show where the ground was surveyed in detail.
  it('keeps a short pitch on surveyed ground, averages coarser ground, and takes the trees off', () => {
    // Flat, then 30 m up in 40 m of trail at 1 km, then flat again.
    const m = (lng: number) => ((lng - at(0, 0)[0]) / (at(2000, 0)[0] - at(0, 0)[0])) * 2000;
    const step = (lng: number) => 500 + 30 * Math.max(0, Math.min(1, (m(lng) - 1000) / 40));
    const line: LngLat[] = [at(0, 0), at(2000, 0)];
    const n = resample(line, ROUTE_STEP_M).length;
    const steepest = (kind: 'scan' | 'survey', trees = 0) => {
      const { samples } = routeSamples(line, step, ROUTE_STEP_M, true, true, 'one-way', { kinds: Array.from({ length: n }, () => kind), trees: Array.from({ length: n }, () => trees) });
      return { top: samples[n - 1]!.e, rise: Math.max(...samples.map((s, i) => (i ? s.e - samples[i - 1]!.e : 0))) };
    };
    expect(steepest('scan').rise).toBeGreaterThan(7);
    expect(steepest('survey').rise).toBeLessThan(4);
    expect(steepest('scan', 12).top).toBeCloseTo(518);
  });

  it('reads the slope of the ground in degrees', () => {
    // Rising 1 m for every metre north: 45°.
    const north = (_lng: number, lat: number) => (lat - 50) * 111_320;
    expect(slopeAt(north, -123, 50)).toBeCloseTo(45, 0);
    expect(slopeAt(() => 900, -123, 50)).toBe(0);
  });

  it('keeps a drawn route as drawn: one way, from where it was started', () => {
    const line: LngLat[] = [at(2000, 0), at(0, 0)];
    const heightAt = (lng: number) => 1000 + ((lng - at(0, 0)[0]) / (at(2000, 0)[0] - at(0, 0)[0])) * 500;
    const { samples, shape } = routeSamples(line, heightAt, 50, true);
    expect(shape).toBe('one-way');
    expect(samples[0]!.e).toBeGreaterThan(1490);
    expect(samples[samples.length - 1]!.d).toBeCloseTo(2000, -1);
    const kp = keyPoints(samples, shape, -1, []);
    expect(kp[kp.length - 1]!.name).toBe('End');
  });

  it('starts a hike to a place at its trailhead, even when the place is lower', () => {
    const line: LngLat[] = [at(0, 0), at(2000, 0)];
    const down = (lng: number) => 1500 - ((lng - at(0, 0)[0]) / (at(2000, 0)[0] - at(0, 0)[0])) * 500;
    expect(routeSamples(line, down, 50).samples[0]!.e).toBeLessThan(1010);
    const { samples, shape } = routeSamples(line, down, 50, false, true);
    expect(shape).toBe('out-and-back');
    expect(samples[0]!.e).toBeGreaterThan(1490);
  });

  it('calls a trail whose ends meet a loop', () => {
    expect(shapeOf([at(0, 0), at(1000, 0), at(1000, 1000), at(0, 50)])).toBe('loop');
    expect(shapeOf([at(0, 0), at(1000, 0)])).toBe('out-and-back');
  });
});

describe('slope along the route', () => {
  it('gives each point its steepness in percent, up or down alike', () => {
    // Flat for 500 m, up 1 m per 5 m for 500 m, then down 1 m per 2 m for 500 m.
    const s: Sample[] = Array.from({ length: 76 }, (_, k) => {
      const d = k * 20;
      const e = d <= 500 ? 1000 : d <= 1000 ? 1000 + (d - 500) / 5 : 1100 - (d - 1000) / 2;
      return { lng: 0, lat: 0, d, e, s: 0 };
    });
    const g = grades(s);
    expect(g[10]).toBeCloseTo(0);
    expect(g[37]).toBeCloseTo(20, 0);
    expect(g[62]).toBeCloseTo(50, 0);
  });
});

describe('pace', () => {
  // Kaden, Dec 15 2026 (Round 9): hiking times use Tobler's hiking function, in place of 4 km/h plus 1 h per 600 m up.
  it('hikes at Tobler’s speed: about 5 km/h on the flat, fastest on a gentle descent, slow on steep ground either way', () => {
    expect(toblerKmh(0)).toBeCloseTo(5.04, 2);
    expect(toblerKmh(-0.05)).toBeCloseTo(6);
    expect(legHours('hike', 1, 0, 0)).toBeCloseTo(1 / 5.036, 3);
    // 1 km rising 150 m (15 %): 6·e^(−0.7) ≈ 2.98 km/h.
    expect(legHours('hike', 1, 150, 0)).toBeCloseTo(1 / (6 * Math.exp(-0.7)), 4);
    expect(legHours('hike', 1, 0, 300)).toBeGreaterThan(legHours('hike', 1, 0, 50));
  });

  it('ski tours by Munter: 4 units an hour up, 10 down', () => {
    expect(legHours('ski', 4, 800, 0)).toBeCloseTo(3);
    expect(legHours('ski', 4, 0, 800)).toBeCloseTo(1.2);
  });

  it('adds up the time along the route, slower when relaxed', () => {
    const s: Sample[] = [0, 1, 2].map((k) => ({ lng: 0, lat: 0, d: k * 2000, e: 1000 + k * 300, s: 0 }));
    const moderate = hoursAlong(s, 'hike', 'moderate');
    expect(moderate[2]).toBeCloseTo(legHours('hike', 2, 300, 0) * 2);
    expect(hoursAlong(s, 'hike', 'relaxed')[2]).toBeCloseTo(moderate[2]! * 1.25);
    expect(hoursAlong(s, 'hike', 'fast')[2]).toBeCloseTo(moderate[2]! * 0.8);
  });
});

describe('key points', () => {
  const line: LngLat[] = [at(0, 0), at(3000, 0)];
  const flat = () => 1000;

  it('names the start, places on the way, the turnaround and the return', () => {
    const { samples, shape, turn } = routeSamples(line, flat, 50);
    const kp = keyPoints(samples, shape, turn, [
      { name: 'Taylor Meadows', kind: 'camp', lng: at(1500, 60)[0], lat: at(1500, 60)[1] },
      { name: 'Far Away Hut', kind: 'hut', lng: at(1500, 900)[0], lat: at(1500, 900)[1] },
    ]);
    expect(kp.map((k) => k.name)).toEqual(['Start', 'Taylor Meadows', 'Turnaround', 'Back at the start']);
    expect(kp.map((k) => k.n)).toEqual([1, 2, 3, 4]);
  });

  it('a place at the far end is the turnaround, and one at the start names the start', () => {
    const { samples, shape, turn } = routeSamples(line, flat, 50);
    const kp = keyPoints(samples, shape, turn, [
      { name: 'Lake', kind: 'lake', lng: at(2950, 0)[0], lat: at(2950, 0)[1] },
      { name: 'Trailhead', kind: 'camp', lng: at(20, 0)[0], lat: at(20, 0)[1] },
    ]);
    expect(kp.map((k) => k.name)).toEqual(['Trailhead', 'Lake', 'Back at the start']);
    expect(kp[1]!.i).toBe(turn);
  });

  // Kaden, Dec 12: points on the route can be switched on and off on the card; water, highest and lowest points added.
  it('leaves out the kinds switched off, and marks the highest and lowest points when asked', () => {
    // Up 600 m to 1.5 km, then down to 300 m below the start by 3 km (one way).
    const hill = (lng: number) => { const x = ((lng - at(0, 0)[0]) / (at(3000, 0)[0] - at(0, 0)[0])) * 3000; return x < 1500 ? 1000 + x * 0.4 : 1600 - (x - 1500) * 0.6; };
    const { samples, shape } = routeSamples(line, hill, 50, true);
    const camp = { name: 'Camp', kind: 'camp' as const, lng: at(800, 30)[0], lat: at(800, 30)[1] };
    const all = keyPoints(samples, shape, -1, [camp], new Set(['camp', 'high', 'low']));
    expect(all.map((k) => k.name)).toEqual(['Start', 'Camp', 'Highest point', 'End']);
    const none = keyPoints(samples, shape, -1, [camp], new Set());
    expect(none.map((k) => k.name)).toEqual(['Start', 'End']);
    // A lowest point away from the ends.
    const valley = (lng: number) => { const x = ((lng - at(0, 0)[0]) / (at(3000, 0)[0] - at(0, 0)[0])) * 3000; return 1000 - 200 * Math.sin((x / 3000) * Math.PI); };
    const v = routeSamples(line, valley, 50, true);
    const low = keyPoints(v.samples, v.shape, -1, [], new Set(['low']));
    expect(low.map((k) => k.name)).toEqual(['Start', 'Lowest point', 'End']);
    expect(v.samples[low[1]!.i]!.d).toBeCloseTo(1500, -2);
  });

  it('finds the streams a route crosses, once per crossing', () => {
    const route: LngLat[] = [at(0, 0), at(3000, 0)];
    const streams = [
      { name: 'Rubble Creek', line: [at(1000, -200), at(1000, 200)] },
      { name: '', line: [at(2000, -200), at(2010, 200)] },
      { name: 'Far Creek', line: [at(500, 300), at(500, 900)] },
    ];
    const found = streamCrossings(route, streams);
    expect(found.map((p) => p.name)).toEqual(['Rubble Creek', 'Stream crossing']);
    expect(found.every((p) => p.kind === 'water')).toBe(true);
  });
});
