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
  /** The screen's size in CSS pixels. */
  width: number;
  height: number;
  /** A mercator position under a random point of the usable screen. */
  spawn(out: Float64Array): void;
}

export interface ParticleLook {
  /** Particles drawn (up to the sim's maximum). */
  count: number;
  /** Seconds of travel the streak spans in a light wind. */
  trailSeconds: number;
  /** The length a streak nears in a strong wind, in screen pixels (it then spans less time). */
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
  /** Leave out the streaks where nothing moves at all: land, when they follow water. */
  hideStill?: boolean;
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
/** Streaks keep to lanes of their own, squares of the screen this many pixels wide (wider on a big screen, to stay within MAX_LANES). */
const LANE_PX = 10;
const MAX_LANES = 16_384;
/** The lanes are looked over once in this many frames. */
const LANES_EVERY = 4;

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
  /** The point last projected, in clip space. */
  private nx = 0;
  private ny = 0;
  /** Which streak (its number + 1) lies in each lane square, 0 for none. */
  private lanes = new Uint16Array(MAX_LANES);
  private lanesX = 1;
  private lanesY = 1;
  private turn = 0;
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

  /**
   * Put particle `i` at a fresh spot on the screen: of a few tries, the one in
   * the emptiest cell with no other streak beside it. With no room anywhere it
   * waits, unseen, and tries again next frame.
   */
  private spawn(i: number, view: ParticleView, stagger: boolean, ground: GroundFn, look: ParticleLook): void {
    let best = Infinity, bx = 0, by = 0, at = -1;
    for (let t = 0; t < 4; t++) {
      view.spawn(this.spot);
      const x = this.spot[0]!, y = this.spot[1]!;
      if (t === 0) { bx = x; by = y; }
      const c = this.cellOf(view, x, y, ground, look);
      if (c < 0 || this.cells[c]! >= best) continue;
      const lane = this.laneAt(view);
      if (lane < 0 || this.besideAnother(lane)) continue;
      best = this.cells[c]!; bx = x; by = y; at = lane;
    }
    this.x[i] = bx;
    this.y[i] = by;
    this.shown[i] = 0;
    this.filled[i] = 0;
    this.head[i] = 0;
    this.lift[i] = 0.5 + this.rand();
    if (at < 0) { this.life[i] = 0; this.age[i] = 0; return; }
    this.lanes[at] = i + 1;
    this.life[i] = MIN_LIFE + this.rand() * (MAX_LIFE - MIN_LIFE);
    this.age[i] = stagger ? this.rand() * this.life[i]! : 0;
  }

  /** Finds where a position (z in mercator units) lands on the screen, into `nx` and `ny` (clip space); false behind the camera. */
  private project(view: ParticleView, x: number, y: number, z: number): boolean {
    const m = view.matrix;
    let cx: number, cy: number, w: number;
    if (view.clip) {
      const c = this.clipOut;
      view.clip(x, y, z, c);
      cx = c[0]!; cy = c[1]!; w = c[2]!;
    } else {
      cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
    }
    if (!(w > 0)) return false;
    this.nx = cx / w;
    this.ny = cy / w;
    return true;
  }

  /** Whether the point last projected is on the usable screen. */
  private onScreen(view: ParticleView): boolean {
    return this.nx >= -1 && this.nx <= 1 && this.ny >= -1 && this.ny <= view.topNdcY;
  }

  /** The screen cell a mercator position falls in (and flying height there), or -1 when off screen. */
  private cellOf(view: ParticleView, x: number, y: number, ground: GroundFn, look: ParticleLook): number {
    if (!this.project(view, x, y, (ground(x, y) + look.clearance) / this.metresPerUnit) || !this.onScreen(view)) return -1;
    const cx = Math.min(CELLS_X - 1, Math.floor(((this.nx + 1) / 2) * CELLS_X));
    const cy = Math.min(CELLS_Y - 1, Math.floor(((this.ny + 1) / (view.topNdcY + 1)) * CELLS_Y));
    return cy * CELLS_X + cx;
  }

  /** The lane square (LANE_PX wide) the point last projected is in, or -1 off screen. */
  private laneAt(view: ParticleView): number {
    if (!this.onScreen(view)) return -1;
    const c = Math.min(this.lanesX - 1, Math.floor(((this.nx + 1) / 2) * this.lanesX));
    const r = Math.min(this.lanesY - 1, Math.floor(((this.ny + 1) / 2) * this.lanesY));
    return r * this.lanesX + c;
  }

  /** Whether a streak lies in this lane square or one touching it. */
  private besideAnother(lane: number): boolean {
    const c0 = lane % this.lanesX, r0 = (lane - c0) / this.lanesX;
    for (let r = Math.max(0, r0 - 1); r <= Math.min(this.lanesY - 1, r0 + 1); r++)
      for (let c = Math.max(0, c0 - 1); c <= Math.min(this.lanesX - 1, c0 + 1); c++) if (this.lanes[r * this.lanesX + c]) return true;
    return false;
  }

  /** Seconds of travel particle `i`'s streak spans: less for a strong wind, and while a new one is still growing. */
  private spanOf(i: number, look: ParticleLook): number {
    const oldest = i * KEPT + ((this.head[i]! - (this.filled[i]! - 1) + KEPT) % KEPT);
    // Pixels a second. The length grows with the wind all the way, ever more slowly towards longestPx.
    const pace = Math.max(0.1, this.speed[i]! * look.pxPerKmh * look.speedScale);
    const length = look.longestPx * (1 - Math.exp((-pace * look.trailSeconds) / look.longestPx));
    return Math.max(1e-3, Math.min(length / pace, this.age[i]! - this.ta[oldest]!));
  }

  /** Whether any of particle `i`'s streak is still on screen: one whose head has left goes on until its tail has too. */
  private trailOnScreen(i: number, view: ParticleView, look: ParticleLook): boolean {
    const span = this.spanOf(i, look);
    for (let b = 0; b < this.filled[i]!; b++) {
      const o = i * KEPT + ((this.head[i]! - b + KEPT) % KEPT);
      if (this.project(view, this.tx[o]!, this.ty[o]!, this.tz[o]!) && this.onScreen(view)) return true;
      if (this.age[i]! - this.ta[o]! >= span) return false;
    }
    return false;
  }

  /**
   * Mark the lane squares each streak lies in. One that would lie over a
   * streak already there fades out, so none overlap where the wind draws them
   * together.
   */
  private keepApart(n: number, view: ParticleView, look: ParticleLook): void {
    const square = Math.max(LANE_PX, Math.sqrt((view.width * view.height) / MAX_LANES));
    this.lanesX = Math.max(1, Math.floor(view.width / square));
    this.lanesY = Math.max(1, Math.floor(view.height / square));
    this.lanes.fill(0);
    for (let i = 0; i < n; i++) {
      if (this.age[i]! >= this.life[i]! || !this.filled[i]) continue;
      const span = this.spanOf(i, look);
      for (let b = 0; b < this.filled[i]!; b++) {
        const o = i * KEPT + ((this.head[i]! - b + KEPT) % KEPT);
        if (this.age[i]! - this.ta[o]! > span) break;
        const lane = this.project(view, this.tx[o]!, this.ty[o]!, this.tz[o]!) ? this.laneAt(view) : -1;
        if (lane < 0) continue;
        const there = this.lanes[lane]!;
        if (there && there !== i + 1) { this.life[i] = this.age[i]!; break; }
        this.lanes[lane] = i + 1;
      }
    }
  }

  /** Move every active particle by `dt` seconds. */
  step(dt: number, look: ParticleLook, wind: WindFn, ground: GroundFn, unitsPerPx: number, view: ParticleView): void {
    const n = Math.min(look.count, this.max);
    const surface = view.surface ?? ground;
    // One point fewer than are kept, so the oldest is always past the streak's end.
    const interval = look.trailSeconds / (KEPT - 1);
    const k = look.pxPerKmh * look.speedScale * unitsPerPx;
    // Where everyone is on screen now. Those that have faded, or left the screen tail and all, are moved first.
    this.cells.fill(0);
    if (this.turn++ % LANES_EVERY === 0) this.keepApart(n, view, look);
    for (let i = 0; i < n; i++) {
      const fresh = this.age[i] === 1e6;
      let c = fresh ? -1 : this.cellOf(view, this.x[i]!, this.y[i]!, ground, look);
      const over = this.age[i]! >= this.life[i]!;
      if (fresh || (over && this.shown[i]! <= 0) || (c < 0 && !this.trailOnScreen(i, view, look))) {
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
      if (headAlpha <= 0.01 || count < 1 || (look.hideStill && this.speed[i] === 0)) continue;
      const headWidth = 0.75 + 0.5 * strength;
      const age = this.age[i]!, z0 = this.heightAt(i, this.x[i]!, this.y[i]!, look, ground);
      const span = this.spanOf(i, look);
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
