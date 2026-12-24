// A picture of a hike on its mountain, drawn from the ground heights alone
// (Routes): the view from behind the start towards the high point, with the
// sky and the ridges behind. Column by column: for each column of the picture
// it walks away from the eye over the heights and paints every piece of ground
// that rises above what is already painted. No UI code: the app puts it on a
// canvas and draws the route over it (app/routes/picture.ts).

/** Heights (m) on an even grid, rows north to south; `cell` is the ground a step covers (m). */
export interface Ground { width: number; height: number; data: ArrayLike<number>; cell: number }
export type Rgb = readonly [number, number, number];

export interface Palette {
  forest: Rgb; treeline: Rgb; alpine: Rgb; snow: Rgb; water: Rgb; town: Rgb;
  /** The sky overhead and at the horizon; the far ground fades into the second. */
  sky: Rgb; haze: Rgb;
}

export interface Scene {
  ground: Ground;
  /** The route on the grid (cells from its north-west corner). */
  route: readonly { x: number; y: number }[];
  /** Forest up to here, open ground from there (m). */
  forestTop: number;
  alpineFrom: number;
  /** Snow lies above this height; null for none. */
  snowFrom: number | null;
  /** How much of each cell of the ground is town, 0 to 255; null for none. */
  town: ArrayLike<number> | null;
  /** The same for water; null where only the heights can tell. */
  water: ArrayLike<number> | null;
  palette: Palette;
}

export interface Picture {
  pixels: Uint8ClampedArray;
  /** The route on the picture, each point with whether the ground in front leaves it in sight. */
  route: { x: number; y: number; seen: boolean }[];
}

/** How wide the view is, side to side (radians), and how far down it looks. */
const VIEW = (46 * Math.PI) / 180;
const DOWN = (24 * Math.PI) / 180;
/** The eye starts this many route-widths behind the middle of the route, and steps back until all of it is in the picture. */
const BACK = 2.1;
/** The least width a route is given (m), so a short walk still shows its mountain. */
const LEAST = 1600;

const mix = (a: Rgb, b: Rgb, t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** A fixed grain from a cell's place, 0 to 1: trees and patches of snow, the same every time. */
const grain = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

/** The height at a place on the grid, between its cells. */
export function heightOn(g: Ground, x: number, y: number): number {
  const ix = clamp(Math.floor(x), 0, g.width - 2), iy = clamp(Math.floor(y), 0, g.height - 2);
  const u = clamp(x - ix, 0, 1), v = clamp(y - iy, 0, 1), k = iy * g.width + ix;
  return (g.data[k]! * (1 - u) + g.data[k + 1]! * u) * (1 - v) + (g.data[k + g.width]! * (1 - u) + g.data[k + g.width + 1]! * u) * v;
}

interface Eye { x: number; y: number; z: number; dx: number; dy: number }

/** Where a place on the ground falls on the picture, and how far off it is (cells). */
function spot(e: Eye, g: Ground, q: { x: number; y: number }, f: number, w: number, horizon: number): { x: number; y: number; d: number } {
  const ox = q.x - e.x, oy = q.y - e.y;
  const d = Math.max(0.1, ox * e.dx + oy * e.dy);
  return { x: w / 2 + ((-ox * e.dy + oy * e.dx) / d) * f, y: horizon + ((e.z - heightOn(g, q.x, q.y)) / (d * g.cell)) * f, d };
}

/** Where the picture is taken from: the way it looks, over the route's middle, and how far back. */
function eyeFor(s: Scene, back: number): Eye {
  const { ground: g, route } = s;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, top = 0, topZ = -Infinity, mean = 0;
  route.forEach((p, i) => {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    const z = heightOn(g, p.x, p.y);
    mean += z / route.length;
    if (z > topZ) { topZ = z; top = i; }
  });
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  // Towards the high point from the end that is lower; a flat walk or a loop is seen from its south side.
  const a = route[0]!, b = route[route.length - 1]!;
  const low = heightOn(g, a.x, a.y) <= heightOn(g, b.x, b.y) ? a : b;
  let dx = route[top]!.x - low.x, dy = route[top]!.y - low.y;
  if (Math.hypot(dx, dy) * g.cell < 300) { dx = 0; dy = -1; }
  const len = Math.hypot(dx, dy);
  dx /= len; dy /= len;
  const wide = Math.max(Math.hypot(x1 - x0, y1 - y0), LEAST / g.cell) / 2;
  const off = wide * back;
  return { x: cx - dx * off, y: cy - dy * off, z: mean + off * g.cell * Math.tan(DOWN), dx, dy };
}

/** The ground's own colour at a cell, before the light. */
function groundColour(s: Scene, x: number, y: number, z: number, steep: number, fine: number): Rgb {
  // Further off single trees run together: the grain fades to its middle.
  const p = s.palette, g = s.ground, n = 0.5 + (grain(Math.round(x), Math.round(y)) - 0.5) * fine;
  const ix = Math.round(x), iy = Math.round(y), cell = clamp(iy, 0, g.height - 1) * g.width + clamp(ix, 0, g.width - 1);
  if (s.water && s.water[cell]! > 127) return p.water;
  // Level to the decimetre all round is water.
  if (steep < 0.004 && ix > 1 && iy > 1 && ix < g.width - 2 && iy < g.height - 2) {
    const h = g.data[iy * g.width + ix]!;
    if ([-2, 2, -2 * g.width, 2 * g.width].every((d) => Math.abs(g.data[iy * g.width + ix + d]! - h) < 0.1)) return p.water;
  }
  // The edge of the trees wanders up the gullies and down the ribs, and thins out tree by tree.
  const wander = Math.sin(x * 0.21 + 1.7 * Math.sin(y * 0.13)) + Math.sin(y * 0.17 + 1.3 * Math.sin(x * 0.11));
  const edge = (n - 0.5) * 260 + wander * 45;
  // Town: lighter and darker blocks, no trees.
  const town = s.town ? s.town[cell]! / 255 : 0;
  let c: Rgb = mix(p.forest, p.treeline, smooth(s.forestTop - 60, s.forestTop + 120, z + edge));
  c = mix(c, p.alpine, Math.max(smooth(s.alpineFrom - 80, s.alpineFrom + 140, z + edge), smooth(0.9, 1.3, steep)));
  // Trees: darker and lighter crowns.
  if (z < s.alpineFrom) c = mix(c, [18, 30, 38], (0.16 + 0.34 * n) * (1 - smooth(s.forestTop - 120, s.alpineFrom, z)));
  if (town) c = mix(c, mix(p.town, [18, 30, 38], 0.14 * n), town);
  if (s.snowFrom !== null) {
    // Lies on the open ground, thins out under trees and slides off the steepest rock.
    const open = smooth(s.forestTop - 220, s.alpineFrom + 60, z + edge);
    const lies = smooth(s.snowFrom - 120, s.snowFrom + 220, z + edge) * (1 - smooth(0.95, 1.5, steep)) * (0.5 * smooth(0.45, 0.95, n) * (1 - open) + 0.95 * open);
    c = mix(c, p.snow, lies);
  }
  return c;
}

/** The picture, `w` by `h` pixels. */
export function hikePicture(s: Scene, w: number, h: number): Picture {
  const { ground: g, palette: p } = s;
  const pixels = new Uint8ClampedArray(w * h * 4);
  // A wide picture shows more to the sides, not a cut-off route.
  const f = Math.min(w, h * 1.1) / 2 / Math.tan(VIEW / 2);
  // The middle of the route stands a little under the middle of the picture; the horizon follows from it.
  const horizon = h * 0.55 - f * Math.tan(DOWN);
  const inside = (e: Eye) => s.route.every((q) => { const p = spot(e, g, q, f, w, horizon); return p.x > w * 0.07 && p.x < w * 0.93 && p.y > h * 0.1 && p.y < h * 0.95; });
  let back = BACK, eye = eyeFor(s, back);
  while (back < 5 && !inside(eye)) eye = eyeFor(s, back *= 1.12);
  const far = Math.hypot(g.width, g.height);
  /** How far the ground painted at each pixel is, in cells: what hides the route. */
  const depth = new Float32Array(w * h).fill(Infinity);
  const put = (x: number, y: number, c: Rgb) => { const k = (y * w + x) * 4; pixels[k] = c[0]; pixels[k + 1] = c[1]; pixels[k + 2] = c[2]; pixels[k + 3] = 255; };
  // Light from the upper left of the picture.
  const lx = -0.6 * -eye.dy - 0.35 * eye.dx, ly = -0.6 * eye.dx - 0.35 * eye.dy, lz = 0.72;
  for (let x = 0; x < w; x++) {
    const side = (x + 0.5 - w / 2) / f;
    const rx = eye.dx - eye.dy * side, ry = eye.dy + eye.dx * side;
    let top = h;
    for (let d = 2; d < far && top > 0; d += Math.max(0.6, d * 0.004)) {
      const gx = eye.x + rx * d, gy = eye.y + ry * d;
      if (gx < 0 || gy < 0 || gx > g.width - 1 || gy > g.height - 1) continue;
      const z = heightOn(g, gx, gy);
      const y = Math.round(horizon + ((eye.z - z) / (d * g.cell)) * f);
      if (y >= top) continue;
      const ex = (heightOn(g, gx + 1, gy) - heightOn(g, gx - 1, gy)) / (2 * g.cell), ey = (heightOn(g, gx, gy + 1) - heightOn(g, gx, gy - 1)) / (2 * g.cell);
      const steep = Math.hypot(ex, ey), n = Math.hypot(ex, ey, 1);
      const light = clamp(0.3 + 0.95 * Math.max(0, (-ex * lx - ey * ly + lz) / n), 0.3, 1.16);
      const c = groundColour(s, gx, gy, z, steep, clamp(90 / d, 0.25, 1));
      const away = clamp((d * g.cell) / (far * g.cell * 0.9), 0, 1);
      const lit = mix([c[0] * light, c[1] * light, c[2] * light * (light < 0.7 ? 1.1 : 1)], p.haze, away * away * 0.75);
      for (let yy = Math.max(0, y); yy < top; yy++) { put(x, yy, lit); depth[yy * w + x] = d; }
      top = Math.max(0, y);
    }
    for (let y = 0; y < top; y++) put(x, y, mix(p.sky, p.haze, clamp(y / Math.max(1, horizon + h * 0.12), 0, 1)));
  }
  const route = s.route.map((q) => {
    const { x, y, d } = spot(eye, g, q, f, w, horizon);
    const px = Math.round(x), py = clamp(Math.round(y) - 1, 0, h - 1);
    const seen = px >= 0 && px < w && y < h && depth[py * w + px]! > d * 0.97 - 3;
    return { x, y, seen };
  });
  return { pixels, route };
}
