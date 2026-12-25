// Wind particles: the movement and the shape of the streaks, with no drawing
// code, so it runs in unit tests.
//
// Each particle lives a few seconds in world (mercator) coordinates, so the
// streaks stay put on the land while the map is moved or tilted. The wind
// moves it; a short trail of its recent positions is the streak, drawn as one
// ribbon. Direction is the streak's heading (bright head, tail thinning and
// fading to nothing). Magnitude is carried three
// ways at once: faster movement, a longer streak (the trail is a fixed span of
// time), and a stronger, thicker line.
//
// Everything lives in typed arrays sized once: nothing is allocated per frame.

/** Gives the wind (km/h, east and north) at a mercator position. */
export type WindFn = (x: number, y: number, out: Float32Array) => void;

/** Metres of ground height at a mercator position. */
export type GroundFn = (x: number, y: number) => number;

/**
 * How the sim sees the screen. Particles are kept evenly spread over what is
 * on screen, whatever the zoom or tilt: one that leaves the screen, or sits in
 * a crowded patch, is moved to a sparser part of the screen.
 */
export interface ParticleView {
  /** Column-major matrix from mercator position (x, y, z in mercator units) to clip space. */
  matrix: ArrayLike<number>;
  /**
   * On MapLibre's globe, which no matrix describes: writes the clip space x,
   * y and w of a mercator position (z in mercator units) into `out`. Used in
   * place of `matrix` when set.
   */
  clip?: ((x: number, y: number, z: number, out: Float64Array) => void) | undefined;
  /** The top of the usable screen in clip space (-1 to 1; above it is sky or too far to matter). */
  topNdcY: number;
  /** The exact ground the streaks lie along, where it differs from the coarse one used to spread them. */
  surface?: GroundFn;
  /** A mercator position under a random point of the usable screen. */
  spawn(out: Float64Array): void;
}

export interface ParticleLook {
  /** Particles drawn (up to the sim's maximum). */
  count: number;
  /** Seconds of travel the streak spans. */
  trailSeconds: number;
  /** The longest a streak gets, in screen pixels: a strong wind's spans less time. */
  longestPx: number;
  /** Screen pixels per second a 1 km/h wind moves a particle at the map's current zoom (before `speedScale`). */
  pxPerKmh: number;
  /** User speed multiplier. */
  speedScale: number;
  /** Metres above the ground the streaks fly. */
  clearance: number;
  /** Line width in CSS pixels at a moderate wind. */
  widthPx: number;
  /** 0 to 1 overall opacity. */
  brightness: number;
}

/** Streak points drawn per particle, including the live head. */
export const TRAIL_POINTS = 10;
/** Past positions kept per particle: one more than the streak's length needs, so its end fades out rather than jumps. */
const KEPT = TRAIL_POINTS - 1;
/** Floats per vertex written for drawing: position (3), side, alpha, width. */
export const VERTEX_FLOATS = 6;
/**
 * Vertices per streak: two for each point, with the first and last point
 * repeated, so every vertex finds its neighbours along the streak two
 * vertices before and after it.
 */
export const VERTS_PER_STREAK = (TRAIL_POINTS + 2) * 2;
/** Wind speed (km/h) at which the line reaches full strength. */
export const FULL_KMH = 60;

/** Screen cells (across, down) used to keep the spread even. */
const CELLS_X = 8;
const CELLS_Y = 14;
/** A cell may hold this many times the average before its extras are moved. */
const CROWD = 1.5;
/** Chance per frame that an extra particle in a crowded cell starts fading, to be moved. */
const MOVE_CHANCE = 0.25;
/** Past the screen's edge by this much (clip units) a particle counts as off screen. */
const EDGE = 0.02;

const MIN_LIFE = 4;
const MAX_LIFE = 8;
/** Seconds a streak takes to appear, and to fade before it is moved. */
const FADE_IN = 0.6;
const FADE_OUT = 0.35;
/** A change of the ground under a trail smaller than this (m) is left alone. */
const SETTLED_M = 2;
/** A streak ends where it would climb or drop more than this many metres a metre, and over CLIFF_M: the edge of ground that has not arrived yet. */
const CLIFF = 3;
const CLIFF_M = 60;

export class ParticleSim {
  readonly max: number;
  private x: Float64Array;
  private y: Float64Array;
  private age: Float32Array;
  private life: Float32Array;
  private speed: Float32Array;
  private lift: Float32Array;
  /** 0 to 1: how far each streak has appeared. */
  private shown: Float32Array;
  /** Trail ring per particle: x, y, z (mercator z units) and the particle's age there per slot, newest at `head`. */
  private tx: Float64Array;
  private ty: Float64Array;
  private tz: Float32Array;
  private ta: Float32Array;
  private head: Uint8Array;
  private filled: Uint8Array;
  private wind = new Float32Array(2);
  private spot = new Float64Array(2);
  /** Particles per screen cell, for thinning crowded patches. */
  private cells = new Uint16Array(CELLS_X * CELLS_Y);
  /** Metres per mercator unit at the view's latitude, for turning heights into z. */
  private metresPerUnit = 1;
  private clipOut = new Float64Array(3);
  private seed = 0x9e3779b9;

  constructor(max: number) {
    this.max = max;
    this.x = new Float64Array(max);
    this.y = new Float64Array(max);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.speed = new Float32Array(max);
    this.lift = new Float32Array(max);
    this.shown = new Float32Array(max);
    this.tx = new Float64Array(max * KEPT);
    this.ty = new Float64Array(max * KEPT);
    this.tz = new Float32Array(max * KEPT);
    this.ta = new Float32Array(max * KEPT);
    this.head = new Uint8Array(max);
    this.filled = new Uint8Array(max);
    // All start expired, so they spawn on the first step.
    this.age.fill(1e6);
  }

  /** A small seeded random generator: tests are repeatable, and nothing is allocated. */
  private rand(): number {
    this.seed ^= this.seed << 13; this.seed >>>= 0;
    this.seed ^= this.seed >>> 17;
    this.seed ^= this.seed << 5; this.seed >>>= 0;
    return this.seed / 4294967296;
  }

  /** The scale (metres per mercator unit) where the view is. */
  setView(metresPerUnit: number): void {
    this.metresPerUnit = metresPerUnit;
  }

  /** The scale the heights were written with (metres per mercator unit). */
  get unitMetres(): number { return this.metresPerUnit; }

  /** Put particle `i` at a fresh spot on the screen: of a few tries, the one in the emptiest cell. */
  private spawn(i: number, view: ParticleView, stagger: boolean, ground: GroundFn, look: ParticleLook): void {
    let best = -1, bx = 0, by = 0;
    for (let t = 0; t < 3; t++) {
      view.spawn(this.spot);
      const c = this.cellOf(view, this.spot[0]!, this.spot[1]!, ground, look);
      const load = c < 0 ? 1e9 : this.cells[c]!;
      if (best < 0 || load < best) { best = load; bx = this.spot[0]!; by = this.spot[1]!; }
    }
    this.x[i] = bx;
    this.y[i] = by;
    this.life[i] = MIN_LIFE + this.rand() * (MAX_LIFE - MIN_LIFE);
    this.age[i] = stagger ? this.rand() * this.life[i]! : 0;
    this.lift[i] = 0.5 + this.rand();
    this.shown[i] = 0;
    this.filled[i] = 0;
    this.head[i] = 0;
  }

  /** The screen cell a mercator position falls in (and flying height there), or -1 when off screen. */
  private cellOf(view: ParticleView, x: number, y: number, ground: GroundFn, look: ParticleLook): number {
    const m = view.matrix;
    const z = (ground(x, y) + look.clearance) / this.metresPerUnit;
    let w: number, nx: number, ny: number;
    if (view.clip) {
      const c = this.clipOut;
      view.clip(x, y, z, c);
      w = c[2]!;
      if (!(w > 0)) return -1;
      nx = c[0]! / w;
      ny = c[1]! / w;
    } else {
      w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
      if (!(w > 0)) return -1;
      nx = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w;
      ny = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
    }
    if (nx < -1 + EDGE || nx > 1 - EDGE || ny < -1 + EDGE || ny > view.topNdcY - EDGE) return -1;
    const cx = Math.min(CELLS_X - 1, Math.floor(((nx + 1) / 2) * CELLS_X));
    const cy = Math.min(CELLS_Y - 1, Math.floor(((ny + 1) / (view.topNdcY + 1)) * CELLS_Y));
    return cy * CELLS_X + cx;
  }

  /** Move every active particle by `dt` seconds. */
  step(dt: number, look: ParticleLook, wind: WindFn, ground: GroundFn, unitsPerPx: number, view: ParticleView): void {
    const n = Math.min(look.count, this.max);
    const surface = view.surface ?? ground;
    // One point fewer than are kept, so the oldest is always past the streak's end.
    const interval = look.trailSeconds / (KEPT - 1);
    const k = look.pxPerKmh * look.speedScale * unitsPerPx;
    // Where everyone is on screen now. Faded and off-screen particles are moved first.
    this.cells.fill(0);
    for (let i = 0; i < n; i++) {
      const fresh = this.age[i] === 1e6;
      let c = fresh ? -1 : this.cellOf(view, this.x[i]!, this.y[i]!, ground, look);
      const over = this.age[i]! >= this.life[i]!;
      if (fresh || c < 0 || (over && this.shown[i]! <= 0)) {
        this.spawn(i, view, fresh, ground, look);
        this.record(i, look, surface);
        c = this.cellOf(view, this.x[i]!, this.y[i]!, ground, look);
      }
      if (c >= 0 && this.age[i]! < this.life[i]!) this.cells[c]!++;
    }
    // Thin crowded patches (after zooming out, or looking across a ridge): extras fade, then appear in emptier places.
    const limit = (n / (CELLS_X * CELLS_Y)) * CROWD + 1;
    for (let i = 0; i < n; i++) {
      if (this.age[i]! >= this.life[i]!) continue;
      const c = this.cellOf(view, this.x[i]!, this.y[i]!, ground, look);
      if (c >= 0 && this.cells[c]! > limit && this.rand() < MOVE_CHANCE) {
        this.cells[c]!--;
        this.life[i] = this.age[i]!;
      }
    }
    for (let i = 0; i < n; i++) {
      wind(this.x[i]!, this.y[i]!, this.wind);
      const u = this.wind[0]!, v = this.wind[1]!;
      this.speed[i] = Math.hypot(u, v);
      // East is +x; north is -y in mercator.
      this.x[i]! += u * k * dt;
      this.y[i]! -= v * k * dt;
      this.age[i]! += dt;
      this.shown[i] = this.age[i]! < this.life[i]! ? Math.min(1, this.shown[i]! + dt / FADE_IN) : Math.max(0, this.shown[i]! - dt / FADE_OUT);
      if (this.filled[i]! > 0) this.settle(i, look, surface);
      if (this.age[i]! - this.ta[i * KEPT + this.head[i]!]! >= interval) this.record(i, look, surface);
    }
  }

  /** Keep where particle `i` is now as the newest point of its trail. */
  private record(i: number, look: ParticleLook, ground: GroundFn): void {
    const h = (this.head[i]! + 1) % KEPT;
    this.head[i] = h;
    if (this.filled[i]! < KEPT) this.filled[i]!++;
    const o = i * KEPT + h;
    this.tx[o] = this.x[i]!;
    this.ty[o] = this.y[i]!;
    this.tz[o] = this.heightAt(i, this.x[i]!, this.y[i]!, look, ground);
    this.ta[o] = this.age[i]!;
  }

  /**
   * When the ground under a trail has changed since it was laid (a finer piece
   * of terrain arrived), lay the whole trail on the new ground, so it does not
   * climb a step that is not there. Looks at the newest point only.
   */
  private settle(i: number, look: ParticleLook, ground: GroundFn): void {
    const newest = i * KEPT + this.head[i]!;
    const z = this.heightAt(i, this.tx[newest]!, this.ty[newest]!, look, ground);
    if (Math.abs(z - this.tz[newest]!) * this.metresPerUnit < SETTLED_M) return;
    for (let b = 0; b < this.filled[i]!; b++) {
      const o = i * KEPT + ((this.head[i]! - b + KEPT) % KEPT);
      this.tz[o] = this.heightAt(i, this.tx[o]!, this.ty[o]!, look, ground);
    }
  }

  /** The height particle `i` flies at over a place, in mercator units. */
  private heightAt(i: number, x: number, y: number, look: ParticleLook, ground: GroundFn): number {
    return (ground(x, y) + look.clearance * this.lift[i]!) / this.metresPerUnit;
  }

  /**
   * Write the streaks as ribbons (see VERTEX_FLOATS and VERTS_PER_STREAK),
   * the live head first, then the trail. Positions are written from
   * (`originX`, `originY`): whole mercator positions lose the last pixel or
   * so in 32 bits, which makes a streak jagged close in. Returns the streaks
   * written.
   */
  write(out: Float32Array, look: ParticleLook, ground: GroundFn, originX = 0, originY = 0): number {
    const n = Math.min(look.count, this.max);
    let streaks = 0;
    for (let i = 0; i < n; i++) {
      const strength = Math.min(1, this.speed[i]! / FULL_KMH);
      const headAlpha = look.brightness * this.shown[i]! * (0.5 + 0.5 * strength);
      const count = this.filled[i]!;
      if (headAlpha <= 0.01 || count < 1) continue;
      const headWidth = 0.75 + 0.5 * strength;
      const age = this.age[i]!, z0 = this.heightAt(i, this.x[i]!, this.y[i]!, look, ground);
      // Seconds the streak spans: a new one is still growing to its full length, and fades out at its end all the same.
      const oldest = i * KEPT + ((this.head[i]! - (count - 1) + KEPT) % KEPT);
      const span = Math.max(1e-3, Math.min(look.trailSeconds, look.longestPx / Math.max(0.1, this.speed[i]! * look.pxPerKmh * look.speedScale), age - this.ta[oldest]!));
      let o = streaks * VERTS_PER_STREAK * VERTEX_FLOATS;
      let last = count, px = this.x[i]!, py = this.y[i]!, pz = z0;
      for (let b = 1; b <= last; b++) {
        const slot = i * KEPT + ((this.head[i]! - (b - 1) + KEPT) % KEPT);
        const x = this.tx[slot]!, y = this.ty[slot]!, z = this.tz[slot]!, rise = Math.abs(z - pz);
        if (rise * this.metresPerUnit > CLIFF_M && rise > CLIFF * Math.hypot(x - px, y - py)) { last = b - 1; break; }
        px = x; py = y; pz = z;
      }
      for (let p = -1; p <= TRAIL_POINTS; p++) {
        // Newest first: the live head, then the ring from its newest slot back. Missing points repeat the oldest.
        const back = Math.min(Math.max(p, 0), last);
        const slot = i * KEPT + ((this.head[i]! - (back - 1) + KEPT) % KEPT);
        const x = (back === 0 ? this.x[i]! : this.tx[slot]!) - originX;
        const y = (back === 0 ? this.y[i]! : this.ty[slot]!) - originY;
        const z = back === 0 ? z0 : this.tz[slot]!;
        // How far along the streak, by time: 0 at the head, 1 where it has faded out.
        const t = back === 0 ? 0 : Math.min(1, (age - this.ta[slot]!) / span);
        const alpha = headAlpha * Math.pow(1 - t, 1.4), width = headWidth * (1 - 0.7 * t);
        for (let side = -1; side <= 1; side += 2) {
          out[o++] = x; out[o++] = y; out[o++] = z;
          out[o++] = side; out[o++] = alpha; out[o++] = width;
        }
      }
      streaks++;
    }
    return streaks;
  }

  /** Most floats `write` can produce. */
  get maxFloats(): number {
    return this.max * VERTS_PER_STREAK * VERTEX_FLOATS;
  }

  /** Test helpers. */
  position(i: number): [number, number] {
    return [this.x[i]!, this.y[i]!];
  }
}
