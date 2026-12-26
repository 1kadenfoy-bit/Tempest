import { describe, expect, it } from 'vitest';
import { HeightGrid } from './height-grid';
import { ParticleSim, TRAIL_POINTS, VERTEX_FLOATS, VERTS_PER_STREAK, type ParticleLook, type ParticleView, type WindFn } from './particles';

const look: ParticleLook = { count: 50, trailSeconds: 0.7, longestPx: 80, pxPerKmh: 2.2, speedScale: 1, clearance: 50, widthPx: 2, brightness: 1 };
const flat = () => 100;
const unitsPerPx = 1 / (512 * 2 ** 11);
const windOf = (u: number, v: number): WindFn => (_x, _y, out) => { out[0] = u; out[1] = v; };

/** A flat top-down screen showing a square of the world: its middle and half-width, in mercator units. */
function screenOf(cx: number, cy: number, half: number): ParticleView {
  const m = new Float32Array(16);
  m[0] = 1 / half; m[12] = -cx / half;
  m[5] = -1 / half; m[13] = cy / half;
  m[15] = 1;
  // A fixed sequence, so every run of the tests is the same.
  let seed = 12345;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  return {
    matrix: m,
    topNdcY: 1,
    width: 390,
    height: 844,
    spawn: (out) => { out[0] = cx + (rand() * 2 - 1) * half; out[1] = cy + (rand() * 2 - 1) * half; },
  };
}

function run(sim: ParticleSim, wind: WindFn, seconds: number, view: ParticleView, l: ParticleLook = look) {
  for (let t = 0; t < seconds; t += 1 / 60) sim.step(1 / 60, l, wind, flat, unitsPerPx, view);
}

function make(max: number) {
  const sim = new ParticleSim(max);
  sim.setView(2.6e7);
  return sim;
}

describe('particles', () => {
  it('drift downwind: a west wind moves them east, a south wind moves them north (smaller y)', () => {
    const view = screenOf(0.5, 0.5, 0.1);
    const sim = make(41);
    const l = { ...look, count: 41 };
    sim.step(1 / 60, l, windOf(0, 0), flat, unitsPerPx, view);
    const before = Array.from({ length: 41 }, (_, i) => sim.position(i));
    run(sim, windOf(40, 0), 0.2, view, l);
    const dx = before.map(([x], i) => sim.position(i)[0] - x).sort((a, b) => a - b)[20]!;
    expect(dx).toBeGreaterThan(0);
    const mid = Array.from({ length: 41 }, (_, i) => sim.position(i));
    run(sim, windOf(0, 40), 0.2, view, l);
    const dy = mid.map(([, y], i) => sim.position(i)[1] - y).sort((a, b) => a - b)[20]!;
    expect(dy).toBeLessThan(0);
  });

  it('a stronger wind carries a particle further in the same time', () => {
    const view = screenOf(0.5, 0.5, 0.1);
    // Median over many particles, so one that was moved to a new spot (old or crowded) does not decide it.
    const dist = (kmh: number) => {
      const sim = make(41);
      const l = { ...look, count: 41 };
      sim.step(1 / 60, l, windOf(0, 0), flat, unitsPerPx, view);
      const x0 = Array.from({ length: 41 }, (_, i) => sim.position(i)[0]);
      for (let t = 0; t < 0.2; t += 1 / 60) sim.step(1 / 60, l, windOf(kmh, 0), flat, unitsPerPx, view);
      return x0.map((x, i) => sim.position(i)[0] - x).sort((a, b) => a - b)[20]!;
    };
    expect(dist(60)).toBeGreaterThan(dist(20) * 2.5);
  });

  it('particles that leave the screen come back onto it', () => {
    const half = 0.003;
    const view = screenOf(0.5, 0.5, half);
    const sim = make(40);
    run(sim, windOf(100, 0), 20, view, { ...look, count: 40 });
    for (let i = 0; i < 40; i++) {
      const [x, y] = sim.position(i);
      expect(Math.abs(x - 0.5)).toBeLessThanOrEqual(half * 1.2);
      expect(Math.abs(y - 0.5)).toBeLessThanOrEqual(half * 1.2);
    }
  });

  it('on the globe the screen is found by its projection, not the matrix', () => {
    // The matrix shows a wide square; the projection (as on the globe, which no matrix describes) a small one.
    const half = 0.003;
    const small = screenOf(0.5, 0.5, half).matrix;
    const view: ParticleView = {
      ...screenOf(0.5, 0.5, half),
      matrix: screenOf(0.5, 0.5, 0.1).matrix,
      clip: (x, y, z, out) => {
        const m = small;
        out[0] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        out[1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        out[2] = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
      },
    };
    const sim = make(40);
    run(sim, windOf(100, 0), 20, view, { ...look, count: 40 });
    for (let i = 0; i < 40; i++) {
      const [x, y] = sim.position(i);
      expect(Math.abs(x - 0.5)).toBeLessThanOrEqual(half * 1.2);
      expect(Math.abs(y - 0.5)).toBeLessThanOrEqual(half * 1.2);
    }
  });

  it('after zooming out, the particles spread over the larger view again', () => {
    const n = 400;
    const l = { ...look, count: n };
    const near = screenOf(0.5, 0.5, 0.002);
    const far = screenOf(0.5, 0.5, 0.004); // twice as wide: four times the area
    const sim = make(n);
    run(sim, windOf(0, 0), 1, near, l);
    run(sim, windOf(0, 0), 2, far, l);
    let inside = 0;
    for (let i = 0; i < n; i++) {
      const [x, y] = sim.position(i);
      if (Math.abs(x - 0.5) < 0.002 && Math.abs(y - 0.5) < 0.002) inside++;
    }
    // Evenly spread: a quarter of them in the part that was the old view (not all of them, as before).
    expect(inside / n).toBeGreaterThan(0.18);
    expect(inside / n).toBeLessThan(0.4);
  });

  it('after zooming in, all of them are on the smaller view', () => {
    const n = 200;
    const l = { ...look, count: n };
    const sim = make(n);
    run(sim, windOf(0, 0), 1, screenOf(0.5, 0.5, 0.004), l);
    const near = screenOf(0.5, 0.5, 0.002);
    run(sim, windOf(0, 0), 2, near, l);
    for (let i = 0; i < n; i++) {
      const [x, y] = sim.position(i);
      expect(Math.abs(x - 0.5)).toBeLessThanOrEqual(0.002 * 1.1);
      expect(Math.abs(y - 0.5)).toBeLessThanOrEqual(0.002 * 1.1);
    }
  });

  it('writes streaks that follow the terrain and fit the buffer; calm wind draws fainter streaks', () => {
    const view = screenOf(0.5, 0.5, 0.1);
    const sim = make(50);
    const out = new Float32Array(sim.maxFloats);
    run(sim, windOf(50, 0), 2, view);
    const n = sim.write(out, look, flat);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(50);
    // Height above the ground, in mercator z: (100 m ground + up to 1.5 × 50 m) / 2.6e7.
    expect(out[2]).toBeGreaterThan(100 / 2.6e7);
    expect(out[2]).toBeLessThan(180 / 2.6e7);
    const alphaMax = (arr: Float32Array, streaks: number) => { let m = 0; for (let v = 0; v < streaks * VERTS_PER_STREAK; v++) m = Math.max(m, arr[v * VERTEX_FLOATS + 4]!); return m; };
    const strong = alphaMax(out, n);
    const calm = make(50);
    run(calm, windOf(4, 0), 2, view);
    const out2 = new Float32Array(calm.maxFloats);
    expect(alphaMax(out2, calm.write(out2, look, flat))).toBeLessThan(strong);
    expect(TRAIL_POINTS).toBeGreaterThan(2);
  });

  // Kaden, Dec 24, 2026: the streaks looked "all squiggly". Each piece's two edges were swapped at one end, so every
  // piece was drawn twisted, like a rope.
  it('draws each streak as one untwisted ribbon that thins and fades to nothing at its tail', () => {
    const sim = make(50);
    const out = new Float32Array(sim.maxFloats);
    run(sim, windOf(50, 0), 3, screenOf(0.5, 0.5, 0.1));
    const n = sim.write(out, look, flat);
    let whole = 0;
    for (let i = 0; i < n; i++) {
      const at = (p: number, side: number, f: number) => out[((i * VERTS_PER_STREAK) + (p + 1) * 2 + side) * VERTEX_FLOATS + f]!;
      if (at(0, 0, 4) < 0.5) continue; // still appearing or fading
      whole++;
      for (let p = 0; p < TRAIL_POINTS; p++) {
        expect([at(p, 0, 3), at(p, 1, 3)]).toEqual([-1, 1]);
        for (let f = 0; f < 3; f++) expect(at(p, 0, f)).toBe(at(p, 1, f));
        if (p) {
          expect(at(p, 0, 4)).toBeLessThanOrEqual(at(p - 1, 0, 4));
          expect(at(p, 0, 5)).toBeLessThanOrEqual(at(p - 1, 0, 5));
          expect(at(p, 0, 0)).toBeLessThanOrEqual(at(p - 1, 0, 0)); // the tail trails upwind
        }
      }
      expect(at(TRAIL_POINTS - 1, 0, 4)).toBeLessThan(0.02);
    }
    expect(whole).toBeGreaterThan(10);
  });

  it('lays its trails on new ground when finer terrain arrives, and never draws one up a wall', () => {
    const sim = make(50);
    const out = new Float32Array(sim.maxFloats);
    const view = screenOf(0.5, 0.5, 0.001);
    run(sim, windOf(50, 0), 3, view);
    const steepest = (n: number) => {
      let most = 0;
      for (let i = 0; i < n; i++) for (let p = 1; p < TRAIL_POINTS; p++) {
        const a = (i * VERTS_PER_STREAK + p * 2) * VERTEX_FLOATS, b = a + 2 * VERTEX_FLOATS;
        most = Math.max(most, Math.abs(out[a + 2]! - out[b + 2]!) * 2.6e7);
      }
      return most;
    };
    const higher = () => 900;
    sim.step(1 / 60, look, windOf(50, 0), higher, unitsPerPx, view);
    expect(steepest(sim.write(out, look, higher))).toBeLessThan(1);
    // One side of the view not raised yet.
    const wall = (x: number) => (x > 0.5 ? 1000 : 0);
    sim.step(1 / 60, look, windOf(50, 0), wall, unitsPerPx, view);
    expect(steepest(sim.write(out, look, wall))).toBeLessThan(1);
  });

  // Kaden, Dec 24, 2026: "The wind just hits the end of the screen and disappears. It should travel off."
  it('lets a streak travel off the edge, tail and all, before it is moved', () => {
    const half = 0.0002;
    const view = screenOf(0.5, 0.5, half);
    const sim = make(60);
    const l = { ...look, count: 60 };
    const wind = windOf(40, 0);
    run(sim, wind, 2, view, l);
    let left = 0, furthest = 0;
    let before = Array.from({ length: 60 }, (_, i) => sim.position(i)[0]);
    for (let f = 0; f < 600; f++) {
      sim.step(1 / 60, l, wind, flat, unitsPerPx, view);
      const now = Array.from({ length: 60 }, (_, i) => sim.position(i)[0]);
      for (let i = 0; i < 60; i++) if (now[i]! < before[i]! && before[i]! > 0.5 + half) { left++; furthest = Math.max(furthest, before[i]! - 0.5 - half); }
      before = now;
    }
    expect(left).toBeGreaterThan(5);
    expect(furthest).toBeGreaterThan(20 * unitsPerPx);
  });

  // Kaden, the same day: "There are a lot that are overlapping."
  it('keeps streaks from lying over each other where the wind draws them together', () => {
    const half = 422 * unitsPerPx;
    const view = { ...screenOf(0.5, 0.5, half), width: 844, height: 844 };
    const sim = make(300);
    const l = { ...look, count: 300 };
    const together: WindFn = (_x, y, out) => { out[0] = 25; out[1] = ((y - 0.5) / half) * 25; }; // north and south flow to the middle
    const out = new Float32Array(sim.maxFloats);
    run(sim, together, 6, view, l);
    const n = sim.write(out, l, flat, 0.5, 0.5);
    expect(n).toBeGreaterThan(60);
    // Heads of clearly drawn streaks that sit almost on top of another's.
    const heads: [number, number][] = [];
    for (let i = 0; i < n; i++) { const o = (i * VERTS_PER_STREAK + 2) * VERTEX_FLOATS; if (out[o + 4]! > 0.6) heads.push([out[o]! / unitsPerPx, out[o + 1]! / unitsPerPx]); }
    let close = 0;
    heads.forEach(([x, y], i) => { if (heads.some(([a, b], j) => j < i && Math.hypot(a - x, b - y) < 4)) close++; });
    expect(close / heads.length).toBeLessThan(0.05);
  });

  it('draws no streak where nothing moves when told so: land, beside running water', () => {
    const sim = make(20), l = { ...look, count: 20 }, out = new Float32Array(sim.maxFloats);
    run(sim, windOf(0, 0), 1, screenOf(0.5, 0.5, 1e-6), l);
    expect(sim.write(out, l, flat)).toBeGreaterThan(0);
    expect(sim.write(out, { ...l, hideStill: true }, flat)).toBe(0);
  });
  it('writes positions from the origin given, so close in none is rounded off', () => {
    const sim = make(20);
    const l = { ...look, count: 20 };
    const out = new Float32Array(sim.maxFloats);
    run(sim, windOf(0, 0), 1, screenOf(0.5, 0.5, 1e-6), l);
    const n = sim.write(out, l, flat, 0.5, 0.5);
    expect(n).toBeGreaterThan(0);
    const xs = new Set<number>();
    for (let i = 0; i < n; i++) {
      const x = out[(i * VERTS_PER_STREAK + 2) * VERTEX_FLOATS]!;
      expect(Math.abs(x)).toBeLessThan(1.1e-6);
      xs.add(x);
    }
    expect(xs.size).toBe(n);
  });
});

describe('height grid', () => {
  it('reads heights between cells and the slope', () => {
    const g = new HeightGrid(16);
    g.fill([0, 0, 1, 1], (x) => x * 1000);
    expect(g.heightAt(0.5, 0.5)).toBeGreaterThan(450);
    expect(g.heightAt(0.5, 0.5)).toBeLessThan(550);
    expect(g.gx).toBeGreaterThan(900);
    expect(Math.abs(g.gy)).toBeLessThan(1);
    expect(g.contains(2, 2)).toBe(false);
  });
  it('counts unknown heights as sea level', () => {
    const g = new HeightGrid(4);
    g.fill([0, 0, 1, 1], () => NaN);
    expect(g.heightAt(0.3, 0.3)).toBe(0);
  });
});
