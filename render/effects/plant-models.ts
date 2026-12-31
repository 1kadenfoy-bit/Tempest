// The shapes of the plants, rocks and bales that stand on the map
// (render/effects/tree-layer.ts draws them): each a few flat triangles, in up
// to four levels, from a plain cone or clump far off to branches close by.
//
// A shape is 1 tall and 1 from its middle to its side. Each corner is eight
// numbers: east, south, up, how much sky it sees; the way it faces; and 1 for
// bark or stem instead of leaf.
import type { Kind } from '../../core/landscape/plants';

export const VERTEX_FLOATS = 8;
type V3 = readonly [number, number, number];

/** A model of one tree: skirts of branches, each a cone, and a trunk. `skirts`: bottom, top and radius of each, 0 to 1. */
export function treeModel(sides: number, skirts: readonly (readonly [bottom: number, top: number, radius: number])[], trunk: boolean, girth = 0.09): Float32Array {
  const out: number[] = [];
  const corner = (k: number, r: number, z: number, sky: number, up: number, wood: number) => {
    const a = (k / sides) * 2 * Math.PI, side = Math.sqrt(1 - up * up);
    out.push(Math.cos(a) * r, Math.sin(a) * r, z, sky, Math.cos(a) * side, Math.sin(a) * side, up, wood);
  };
  skirts.forEach(([bottom, top, radius], s) => {
    // Each skirt is turned a little, so their corners do not line up.
    for (let k = s * 0.37; k < sides + s * 0.37 - 0.01; k++) {
      corner(k, radius, bottom, bottom * 0.75, 0.35, 0);
      corner(k + 1, radius, bottom, bottom * 0.75, 0.35, 0);
      corner(k + 0.5, 0, top, 0.25 + top * 0.75, 0.6, 0);
    }
  });
  if (trunk) for (let k = 0; k < sides; k++) {
    const high = skirts[0]![0] + 0.1;
    for (const [i, z] of [[k, 0], [k + 1, 0], [k, high], [k, high], [k + 1, 0], [k + 1, high]] as const) corner(i, girth, z, 0.2, 0, 1);
  }
  return new Float32Array(out);
}

/** Skirts evenly up a tree from a height, narrowing to its top; `deep`: how far each reaches over the next. */
const tiers = (n: number, from: number, power = 1, deep = 1.7) => Array.from({ length: n }, (_, i) => {
  const t = i / n, a = from + (1 - from) * t;
  return [a, Math.min(1, a + ((1 - from) / n) * deep), Math.max(0.12, (1 - t) ** power)] as const;
});

/** The same small irregularities every time. */
const jitter = (n: number) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };

class Shape {
  readonly out: number[] = [];
  triangle(a: V3, b: V3, c: V3, sky: readonly [number, number, number], normal: V3, wood = 0): this {
    [a, b, c].forEach((p, i) => this.out.push(p[0], p[1], p[2], sky[i]!, normal[0], normal[1], normal[2], wood));
    return this;
  }
  /** A rounded clump of flat faces: `rows` rings of `sides` between its two ends. */
  clump(at: V3, size: V3, sides: number, rows: number, seed: number, rough: number, sky: (z: number) => number): this {
    const p = (r: number, k: number): V3 => {
      const lat = (r / (rows + 1)) * Math.PI, lon = ((k % sides) / sides) * 2 * Math.PI + r * 0.5;
      const far = 1 + rough * (jitter(seed * 31 + r * 7 + (r === 0 || r === rows + 1 ? 0 : k % sides)) - 0.5) * 2;
      return [at[0] + Math.sin(lat) * Math.cos(lon) * size[0] * far, at[1] + Math.sin(lat) * Math.sin(lon) * size[1] * far, Math.max(0, at[2] - Math.cos(lat) * size[2] * far)];
    };
    const face = (a: V3, b: V3, c: V3) => {
      const m = [0, 1, 2].map((i) => ((a[i]! + b[i]! + c[i]!) / 3 - at[i]!) / size[i]!) as unknown as V3, l = Math.hypot(...m) || 1;
      this.triangle(a, b, c, [sky(a[2]), sky(b[2]), sky(c[2])], [m[0] / l, m[1] / l, m[2] / l]);
    };
    for (let r = 0; r <= rows; r++) for (let k = 0; k < sides; k++) {
      if (r > 0) face(p(r, k), p(r, k + 1), p(r + 1, k));
      if (r < rows) face(p(r + 1, k), p(r, k + 1), p(r + 1, k + 1));
    }
    return this;
  }
  /** A thin three-sided stick from one place to another. */
  stick(a: V3, b: V3, thick: number, ends = 0.3): this {
    for (let k = 0; k < 3; k++) {
      const [u, v] = [k, k + 1].map((i) => (i / 3) * 2 * Math.PI) as [number, number], m = (u + v) / 2;
      const at = (p: V3, w: number, t: number): V3 => [p[0] + Math.cos(w) * t, p[1] + Math.sin(w) * t, p[2]];
      const n: V3 = [Math.cos(m), Math.sin(m), 0];
      this.triangle(at(a, u, thick), at(a, v, thick), at(b, u, thick * ends), [0.4, 0.4, 0.7], n, 1);
      this.triangle(at(b, u, thick * ends), at(a, v, thick), at(b, v, thick * ends), [0.7, 0.4, 0.7], n, 1);
    }
    return this;
  }
  done(): Float32Array { return new Float32Array(this.out); }
}

const crownSky = (from: number) => (z: number) => 0.3 + (0.75 * Math.max(0, z - from)) / (1 - from);

/** A crown of clumps on a trunk: leafy trees, and the ponderosa's tufts of needles high up. */
function crown(clumps: number, from: number, flat: number, size: number, sides: number, rows: number, trunk: number): Float32Array {
  const s = new Shape(), sky = crownSky(from);
  if (trunk) s.stick([0, 0, 0], [0, 0, 0.85], trunk, 0.45);
  for (let i = 0; i < clumps; i++) {
    const t = clumps === 1 ? 0.5 : i / (clumps - 1), a = i * 2.4 + jitter(i), out = i === clumps - 1 ? 0 : (1 - size) * Math.sin(Math.PI * (0.25 + 0.65 * t));
    const w = size * (1.08 - 0.25 * t) * (0.9 + 0.2 * jitter(i + 9)), h = flat * (1 - from);
    s.clump([Math.cos(a) * out, Math.sin(a) * out, from + h + (1 - from - 2 * h) * t], [w, w, h], sides, rows, i + 2, 0.12, sky);
  }
  return s.done();
}
/** A tree without its leaves. */
function bare(branches: number, thick: number): Float32Array {
  const s = new Shape();
  s.stick([0, 0, 0], [0, 0, 0.97], thick, 0.15);
  for (let i = 0; i < branches; i++) {
    const t = i / branches, a = i * 2.4, reach = (1 - 0.55 * t) * (0.8 + 0.2 * jitter(i)), z = 0.3 + 0.5 * t, up = 0.2 + 0.1 * jitter(i + 5);
    const end: V3 = [Math.cos(a) * reach, Math.sin(a) * reach, Math.min(1, z + up)];
    s.stick([0, 0, z], end, thick * 0.5, 0.2);
    // A twig off the middle of each.
    const b = a + 0.9;
    s.stick([end[0] * 0.5, end[1] * 0.5, z + up * 0.5], [end[0] * 0.5 + Math.cos(b) * reach * 0.4, end[1] * 0.5 + Math.sin(b) * reach * 0.4, Math.min(1, z + up)], thick * 0.3, 0.2);
  }
  return s.done();
}
/** Blades leaning out from one place, with a flower, an ear or a tuft of cotton on each when `head` has a size. */
function tuft(blades: number, thick: number, lean: number, head = 0): Float32Array {
  const s = new Shape();
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * 2 * Math.PI + jitter(i), h = 0.7 + 0.3 * jitter(i + 3), c = Math.cos(a), d = Math.sin(a), tip: V3 = [c * lean, d * lean, h];
    s.triangle([c * 0.1 - d * thick, d * 0.1 + c * thick, 0], [c * 0.1 + d * thick, d * 0.1 - c * thick, 0], tip, [0.55, 0.55, 1], [c * 0.3, d * 0.3, 0.9], head ? 1 : 0);
    if (head) for (let k = 0; k < 3; k++) {
      const [u, v] = [k, k + 1].map((q) => (q / 3) * 2 * Math.PI) as [number, number];
      s.triangle([tip[0] + Math.cos(u) * head, tip[1] + Math.sin(u) * head, h - head * 0.5], [tip[0] + Math.cos(v) * head, tip[1] + Math.sin(v) * head, h - head * 0.5], [tip[0], tip[1], Math.min(1, h + head * 0.8)], [0.95, 0.95, 1], [Math.cos((u + v) / 2) * 0.5, Math.sin((u + v) / 2) * 0.5, 0.85]);
    }
  }
  return s.done();
}
function fern(leaves: number): Float32Array {
  const s = new Shape();
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * 2 * Math.PI + jitter(i) * 0.4, c = Math.cos(a), d = Math.sin(a), at = (r: number, w: number, z: number): V3 => [c * r - d * w, d * r + c * w, z];
    s.triangle([0, 0, 0], at(0.45, 0.17, 0.9), at(0.45, -0.17, 0.9), [0.3, 0.8, 0.8], [c * 0.2, d * 0.2, 0.95]);
    s.triangle(at(0.45, 0.17, 0.9), at(1, 0, 0.6), at(0.45, -0.17, 0.9), [0.8, 0.9, 0.8], [c * 0.4, d * 0.4, 0.85]);
  }
  return s.done();
}
/** A round hay bale on its side. */
function bale(sides: number): Float32Array {
  const s = new Shape();
  const at = (k: number, y: number): V3 => { const a = (k / sides) * 2 * Math.PI; return [Math.cos(a) * 0.8, y, 0.5 + Math.sin(a) * 0.5]; };
  for (let k = 0; k < sides; k++) {
    const a = ((k + 0.5) / sides) * 2 * Math.PI, n: V3 = [Math.cos(a), 0, Math.sin(a)], sky = (p: V3) => 0.3 + 0.7 * p[2];
    const [p, q, r, t] = [at(k, -0.7), at(k + 1, -0.7), at(k, 0.7), at(k + 1, 0.7)];
    s.triangle(p, q, r, [sky(p), sky(q), sky(r)], n).triangle(r, q, t, [sky(r), sky(q), sky(t)], n);
    s.triangle(p, q, [0, -0.7, 0.5], [0.5, 0.5, 0.6], [0, -1, 0]).triangle(r, t, [0, 0.7, 0.5], [0.5, 0.5, 0.6], [0, 1, 0]);
  }
  return s.done();
}
/** Bent by the wind: all its branches to one side. */
function windswept(sides: number, layers: number): Float32Array {
  const s = new Shape();
  s.stick([0, 0, 0], [0.25, 0, 0.95], 0.1);
  for (let i = 0; i < layers; i++) {
    const t = i / layers, z = 0.12 + 0.7 * t, r = 0.75 - 0.4 * t;
    s.clump([0.1 + 0.3 * t + 0.1, 0, z + 0.12], [r, r * 0.7, 0.2], sides, 1, i + 4, 0.15, crownSky(0));
  }
  return s.done();
}
/** A saguaro: a ribbed column, with an arm or two that bend up beside it. */
function cactus(sides: number, arms: number): Float32Array {
  const s = new Shape();
  const column = (x: number, y: number, from: number, to: number, r: number) => {
    for (let k = 0; k < sides; k++) {
      const [a, b] = [k, k + 1].map((i) => (i / sides) * 2 * Math.PI) as [number, number], m = (a + b) / 2, n: V3 = [Math.cos(m) * 0.95, Math.sin(m) * 0.95, 0.3];
      const at = (w: number, z: number, t: number): V3 => [x + Math.cos(w) * t, y + Math.sin(w) * t, z], high = to - r * 0.12;
      s.triangle(at(a, from, r * 0.85), at(b, from, r * 0.85), at(a, high, r), [0.45, 0.45, 0.9], n).triangle(at(a, high, r), at(b, from, r * 0.85), at(b, high, r), [0.9, 0.45, 0.9], n);
      s.triangle(at(a, high, r), at(b, high, r), [x, y, to], [0.9, 0.9, 1], [n[0] * 0.4, n[1] * 0.4, 0.9]);
    }
  };
  column(0, 0, 0, 1, 0.3);
  for (let i = 0; i < arms; i++) {
    const a = i * 2.6 + 0.4, x = Math.cos(a) * 0.78, y = Math.sin(a) * 0.78, z = 0.38 + 0.09 * i;
    s.clump([x * 0.62, y * 0.62, z], [0.42, 0.42, 0.045], Math.max(4, sides - 1), 1, i + 3, 0, () => 0.6);
    column(x, y, z - 0.02, 0.72 + 0.1 * jitter(i + 2), 0.2);
  }
  return s.done();
}
/** A palm: a bare trunk and a head of fronds that arch over. */
function palm(fronds: number, trunk: number): Float32Array {
  const s = new Shape();
  s.stick([0, 0, 0], [0.04, 0, 0.8], trunk, 0.8);
  for (let i = 0; i < fronds; i++) {
    const a = i * 2.4, c = Math.cos(a), d = Math.sin(a), rise = i % 3 === 0 ? 0.19 : i % 3 === 1 ? 0.1 : -0.02, wide = 0.24;
    const at = (r: number, w: number, z: number): V3 => [0.04 + c * r - d * w, d * r + c * w, z];
    s.triangle([0.04, 0, 0.79], at(0.55, wide, 0.8 + rise * 0.9), at(0.55, -wide, 0.8 + rise * 0.9), [0.4, 0.85, 0.85], [c * 0.3, d * 0.3, 0.9]);
    s.triangle(at(0.55, wide, 0.8 + rise * 0.9), at(1, 0, 0.7 + rise), at(0.55, -wide, 0.8 + rise * 0.9), [0.85, 0.9, 0.85], [c * 0.5, d * 0.5, 0.75]);
  }
  return s.done();
}
const rock = (sides: number, rows: number, seed: number) => new Shape().clump([0, 0, 0.32], [1, 0.85, 0.6], sides, rows, seed, 0.2, (z) => 0.35 + 0.65 * z).done();
const bush = (sides: number, clumps: number) => {
  const s = new Shape();
  for (let i = 0; i < clumps; i++) { const a = i * 2.4, out = clumps === 1 ? 0 : 0.42; s.clump([Math.cos(a) * out, Math.sin(a) * out, 0.45 + 0.1 * jitter(i)], [clumps === 1 ? 1 : 0.58, clumps === 1 ? 1 : 0.58, 0.45], sides, clumps === 1 ? 1 : 2, i + 7, 0.18, (z) => 0.35 + 0.65 * z); }
  return s.done();
};

export interface Form {
  /** From its middle to its side, in metres: so much, and so much more for each metre of height. */
  wide: readonly [number, number];
  /** The height (m) its size on screen is told by: its usual one, and 20 for the tallest, so all trees come into view together. */
  typical: number;
  /** From far off to close by; and the same without leaves, for those that lose them. */
  models: readonly Float32Array[];
  bare?: readonly Float32Array[];
}

const CONE = treeModel(3, [[0.02, 1, 1]], false);
const TWO = treeModel(4, [[0.06, 0.62, 1], [0.42, 1, 0.66]], false);
const FOUR = treeModel(6, [[0.1, 0.45, 1], [0.27, 0.64, 0.82], [0.46, 0.82, 0.61], [0.66, 1, 0.38]], true);
const ROUND = crown(1, 0.2, 0.5, 1, 4, 1, 0), ROUNDER = crown(3, 0.25, 0.34, 0.72, 5, 1, 0.05);
const BARE = [ROUND, bare(5, 0.05), bare(9, 0.05), bare(16, 0.045)];

/** Drawn from the second level when a usual one is this tall on screen, in points, and so on. */
export const LEVELS_FROM = [14, 50, 130] as const;

export const FORMS: Record<Kind, Form> = {
  fir: { wide: [0.7, 0.13], typical: 20, models: [CONE, TWO, FOUR, treeModel(8, tiers(9, 0.08, 0.95), true, 0.07)] },
  cedar: { wide: [1.2, 0.12], typical: 20, models: [CONE, TWO, treeModel(6, tiers(5, 0.2, 0.7, 2), true, 0.14), treeModel(8, tiers(10, 0.24, 0.65, 2), true, 0.15)] },
  spruce: { wide: [0.45, 0.085], typical: 14, models: [CONE, TWO, treeModel(5, tiers(5, 0.07, 0.7, 1.6), true), treeModel(7, tiers(10, 0.07, 0.7, 1.6), true)] },
  pine: { wide: [1, 0.13], typical: 20, models: [crown(1, 0.35, 0.5, 1, 4, 1, 0), crown(2, 0.4, 0.26, 0.85, 5, 1, 0.09), crown(6, 0.38, 0.13, 0.62, 5, 1, 0.09), crown(12, 0.36, 0.08, 0.5, 6, 2, 0.09)] },
  larch: { wide: [0.8, 0.16], typical: 13, models: [CONE, TWO, treeModel(5, tiers(5, 0.1, 0.8, 1.25), true), treeModel(6, tiers(9, 0.12, 0.8, 1.25), true)], bare: [CONE, bare(5, 0.05), bare(9, 0.05), bare(18, 0.05)] },
  leafy: { wide: [1.2, 0.22], typical: 17, models: [ROUND, ROUNDER, crown(6, 0.24, 0.26, 0.58, 5, 2, 0.05), crown(10, 0.24, 0.2, 0.5, 7, 3, 0.05)], bare: BARE },
  birch: { wide: [0.8, 0.14], typical: 13, models: [ROUND, ROUNDER, crown(5, 0.32, 0.24, 0.62, 5, 2, 0.06), crown(8, 0.32, 0.18, 0.55, 7, 3, 0.06)], bare: BARE },
  windswept: { wide: [0.4, 0.45], typical: 4, models: [bush(4, 1), windswept(4, 2), windswept(5, 4)] },
  cactus: { wide: [0.3, 0.13], typical: 7, models: [cactus(4, 0), cactus(5, 2), cactus(8, 3)] },
  palm: { wide: [1.4, 0.12], typical: 11, models: [palm(5, 0.05), palm(9, 0.06), palm(16, 0.07)] },
  shrub: { wide: [0, 0.8], typical: 1.2, models: [bush(5, 2), bush(6, 3), bush(7, 5)] },
  sage: { wide: [0, 0.8], typical: 1.1, models: [bush(5, 2), bush(6, 3), bush(7, 5)] },
  grass: { wide: [0.25, 0.85], typical: 1, models: [tuft(5, 0.26, 0.75), tuft(9, 0.13, 0.8)] },
  flower: { wide: [0.1, 0.8], typical: 0.8, models: [tuft(3, 0.05, 0.7, 0.3), tuft(6, 0.04, 0.8, 0.17)] },
  fern: { wide: [0.1, 1], typical: 1.2, models: [fern(5), fern(9)] },
  rock: { wide: [0, 0.75], typical: 1.8, models: [rock(5, 2, 3), rock(6, 2, 5), rock(8, 3, 3)] },
  bale: { wide: [0, 0.65], typical: 1.8, models: [bale(5), bale(8), bale(14)] },
  wheat: { wide: [0.5, 0.7], typical: 1, models: [tuft(5, 0.3, 0.6), tuft(9, 0.12, 0.65), tuft(12, 0.05, 0.65, 0.12)] },
  canola: { wide: [0.5, 0.7], typical: 1, models: [tuft(5, 0.3, 0.6), tuft(7, 0.06, 0.65, 0.22), tuft(12, 0.05, 0.7, 0.15)] },
  cotton: { wide: [0.1, 0.7], typical: 0.7, models: [tuft(3, 0.05, 0.6, 0.3), tuft(6, 0.04, 0.7, 0.16)] },
  corn: { wide: [0.35, 0.2], typical: 2.2, models: [tuft(5, 0.3, 0.7), tuft(8, 0.15, 0.8), tuft(13, 0.09, 0.85)] },
};
