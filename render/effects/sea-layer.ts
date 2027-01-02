// The sea in 3D close in (the Waves layer), as a MapLibre custom layer
// (Kaden, Dec 26 2026: "once we zoom in up close you should make 3d waves like
// you did with cornices"). A sheet of water round the middle of the map, laid
// on the water's own level, lifted by the forecast's waves. The waves stand on
// the ground, not on the screen: moving the map moves over them. The movement
// is worked out on the graphics chip; hidden, no frame is asked for.
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { metresPerPoint, mercX, mercY } from '../../core/geo/mercator';
import { PARTS, type DrawnSea } from '../../core/waves/drawn';
import type { ShoreField } from '../../core/waves/shore';
import { isGlobe, metresPerUnitAt } from '../globe';
import { linkProgram, type Uniforms } from '../webgl';
import { FrameTimer, SLOW_MS, motionRests, motionSeconds, type RestingClock } from './frame-timer';

/** Points along a side of the sheet: closest together in the middle. */
const SIDE = 260;
/** How far the sheet reaches, in points of the screen at its middle. */
export const REACH = 1100;
/** The ground the waves are counted from is moved when the map is this far from it (m), to keep the numbers exact. */
const FAR = 20_000;

/** How long it takes to fade in once its shore is known (ms). */
const ARRIVE_MS = 350;

/** Where the map's ground stands up to this far over the water's level (m), the sea is still drawn: its water is not level, and it changes as finer ground loads. */
const OVER_GROUND = 6;

const VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_p;       // east and south of the middle, and the gap to the next point (shares of the reach)
uniform mat4 u_matrix;                  // from metres round the middle
uniform vec4 u_w[${PARTS}];             // turns a metre (2), height, turns a second
uniform float u_start[${PARTS}];
uniform float u_time, u_larger, u_reach;
uniform vec3 u_shore_at;                // the shore's picture: its middle from ours (m), and half its side
uniform sampler2D u_shore;
uniform sampler2D u_bend;               // what the shore does to them (core/waves/shore.ts)
uniform vec2 u_bend_of;                 // how many waves are the first train's; metres a square of that picture, 0 without one
uniform vec3 u_eye;
out vec2 v_p;
out float v_fade;
out vec3 v_at;
out vec4 v_bend, v_turn;                // further come and height left, for both trains; how the first changes a metre
void main() {
  vec2 p = a_p.xy * u_reach;
  float gap = a_p.z * u_reach, z = 0.0, sum = 0.0;
  vec2 off = vec2(0.0), at = (p - u_shore_at.xy) / u_shore_at.z;
  float deep = smoothstep(0.0, 0.5, (textureLod(u_shore, at * 0.5 + 0.5, 0.0).b - 0.5) * 2.0);
  v_bend = vec4(0.0, 0.0, 1.0, 1.0);
  v_turn = vec4(0.0);
  if (u_bend_of.y > 0.0) {
    vec2 q = at * 0.5 + 0.5;
    float one = 0.5 * u_bend_of.y / u_shore_at.z;
    v_bend = textureLod(u_bend, q, 0.0);
    v_turn = vec4(textureLod(u_bend, q + vec2(one, 0.0), 0.0).xy - v_bend.xy, textureLod(u_bend, q + vec2(0.0, one), 0.0).xy - v_bend.xy) / u_bend_of.y;
  }
  for (int i = 0; i < ${PARTS}; i++) {
    vec4 w = u_w[i];
    bool one = float(i) < u_bend_of.x;
    float turns = length(w.xy);
    vec2 way = w.xy + turns * (one ? v_turn.xz : v_turn.yw);
    // A wave too short for the sheet's points is left to the light.
    float a = w.z * u_larger * (one ? v_bend.z : v_bend.w) * smoothstep(2.5, 5.0, 6.2832 / max(length(way), turns) / gap), f = dot(w.xy, p) + turns * (one ? v_bend.x : v_bend.y) + u_start[i];
    z += a * cos(f);
    off -= way / max(length(way), 1e-6) * a * sin(f) * 0.8;
    sum += a;
  }
  // Higher as the bottom comes up, then broken before the shore.
  float lift = mix(0.12, 1.0, deep) * (1.0 + 0.35 * deep * (1.0 - smoothstep(0.45, 0.95, (textureLod(u_shore, at * 0.5 + 0.5, 0.0).b - 0.5) * 2.0)));
  v_p = p;
  // Lifted so that the deepest troughs stay clear of the flat water the map draws.
  v_at = vec3(p + off * lift, (z + sum * 0.85) * lift + 0.6);
  v_fade = (1.0 - smoothstep(0.72, 0.97, length(a_p.xy))) * (1.0 - smoothstep(0.92, 0.99, max(abs(at.x), abs(at.y))));
  gl_Position = u_matrix * vec4(v_at, 1.0);
  // Its depth is that of a place nearer on the same line of sight; where it stands on the screen does not change.
  float over = u_eye.z - v_at.z;
  if (over > 0.0) {
    vec4 near = u_matrix * vec4(mix(v_at, u_eye, min(0.5, ${OVER_GROUND.toFixed(1)} / over)), 1.0);
    gl_Position.z = near.z / near.w * gl_Position.w;
  }
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 v_p;
in float v_fade;
in vec3 v_at;
in vec4 v_bend, v_turn;
out vec4 outColor;
uniform vec4 u_w[${PARTS}];
uniform float u_start[${PARTS}];
uniform float u_time, u_larger, u_reach, u_wind, u_stretch, u_show, u_rough, u_soft, u_glass, u_dpr;
uniform vec3 u_shore_at, u_tint_at, u_flat, u_light, u_eye;
uniform sampler2D u_tint;
uniform vec4 u_night;
uniform vec2 u_bend_of;
uniform vec4 u_lead;                    // the waves the lines follow: which, and how much of it shows, twice
uniform vec2 u_way, u_from;             // the way the waves go; the middle from the ground the waves are counted from (m)
uniform sampler2D u_shore;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// Lines along the wave whose turn here is f, w points wide at most: about 5 to 11 points apart, a new one fading in
// between each two as they draw apart, so that none jumps as the map comes closer.
float lines(float f, vec2 way, vec2 dx, vec2 dy, float w) {
  float full = 6.2832 / max(length(vec2(dot(way, dx), dot(way, dy))), 1e-5), fit = max(log2(full / (5.5 * u_dpr)), 0.0), k = floor(fit), gap = full / exp2(k), h = f / 6.2832 * exp2(k) + 0.5;
  float one = abs(fract(h) - 0.5) * gap, two = abs(fract(h * 2.0 - 0.5) - 0.5) * gap * 0.5;
  return max(1.0 - smoothstep(w - 0.5, w + 0.5, one), (1.0 - smoothstep(w - 0.5, w + 0.5, two)) * smoothstep(0.3, 1.0, fit - k)) * smoothstep(2.5, 5.0, full / u_dpr);
}
void main() {
  vec4 s = texture(u_shore, (v_p - u_shore_at.xy) / u_shore_at.z * 0.5 + 0.5);
  float a = smoothstep(0.4, 0.6, s.r) * v_fade * u_show;
  if (a < 0.004) discard;
  vec4 tint = texture(u_tint, (v_p - u_tint_at.xy) / u_tint_at.z * 0.5 + 0.5);
  vec3 u_colour = u_flat * (1.0 - tint.a) + tint.rgb;
  float shore = clamp((s.b - 0.5) * 2.0, 0.0, 1.0), edge = clamp((s.g - 0.5) * 2.0, 0.0, 1.0), lift = mix(0.12, 1.0, smoothstep(0.0, 0.5, shore));
  vec2 dx = dFdx(v_p), dy = dFdy(v_p);
  float px = max(length(dx), length(dy)), f0 = 0.0, f1 = 0.0, z = 0.0, sum = 0.0;
  vec2 g = vec2(0.0), way0 = vec2(0.0), way1 = vec2(0.0);
  for (int i = 0; i < ${PARTS}; i++) {
    vec4 w = u_w[i];
    bool one = float(i) < u_bend_of.x;
    float turns = length(w.xy), high = w.z * (one ? v_bend.z : v_bend.w);
    vec2 way = w.xy + turns * (one ? v_turn.xz : v_turn.yw);
    float ok = 1.0 - smoothstep(0.14, 0.36, length(way) * px / 6.2832), f = dot(w.xy, v_p) + turns * (one ? v_bend.x : v_bend.y) + u_start[i];
    // Bunched up at the shore they are no steeper than a wave can stand.
    g -= way * min(1.0, 1.5 * turns / max(length(way), 1e-6)) * high * u_larger * sin(f) * ok;
    z += high * cos(f) * ok;
    sum += w.z * w.z;
    if (float(i) == u_lead.x) { f0 = f; way0 = way; }
    if (float(i) == u_lead.z) { f1 = f; way1 = way; }
  }
  vec2 side = vec2(-u_way.y, u_way.x), on = vec2(dot(v_p + u_from, u_way), dot(v_p + u_from, side)) / u_stretch;
  float rms = sqrt(sum * 0.5) + 1e-4, up = clamp(0.5 + 0.5 * z / (1.75 * rms), 0.0, 1.0), left = smoothstep(0.1, 0.6, u_bend_of.x > 7.5 ? v_bend.z : max(v_bend.z, v_bend.w));
  g *= lift;
  float lit = dot(normalize(vec3(-g, 1.0)), u_light);
  // The water: a little deeper in the troughs, and the layer's own colour elsewhere.
  vec3 c = u_colour * mix(vec3(0.84, 0.88, 0.93), vec3(1.13, 1.12, 1.07), mix(0.6, up, u_rough)) * clamp(1.0 + 0.45 * (lit - u_light.z), 0.82, 1.18);
  // On another layer's colours the light stays gentle, so that they can still be read.
  c = mix(c, u_colour, u_soft);
  // In the troughs, fine lines along the waves, as on an engraved sea chart: they bend with the waves round the shore.
  float low = 1.0 - smoothstep(0.25, 0.72, up), w = 1.15 * low * u_dpr * mix(0.6, 1.0, u_rough);
  float ink = max(lines(f0, way0, dx, dy, w) * u_lead.y, lines(f1, way1, dx, dy, w) * u_lead.w) * smoothstep(0.0, 0.25, low);
  c = mix(c, u_colour * vec3(0.30, 0.34, 0.48), ink * mix(0.35, 0.66, low) * mix(0.3, 1.0, left) * (1.0 - 0.5 * u_soft));
  // On the crests, most on the side towards the sun, sparkles that come and go: two sizes of squares, one spark in each, the finer giving way to the wider.
  float spark = 0.0, fit = log2(px * 2.3 * u_dpr), k = floor(fit);
  for (int j = 0; j < 2; j++) {
    float cell = exp2(k + float(j) + 1.0);
    vec2 m = (v_p + u_from) / cell, id = floor(m), e = (fract(m) - 0.25 - 0.5 * vec2(hash(id + 3.1), hash(id + 7.7))) * cell / px;
    float seed = hash(id + 11.3), glow = pow(0.5 + 0.5 * sin(u_time * (1.6 + 2.0 * seed) + seed * 40.0), 3.0), r = 1.35 * u_dpr * mix(0.5, 1.0, glow);
    float here = smoothstep(0.5, 1.0, up * 0.75 + clamp(0.5 - dot(g, u_light.xy) * 2.5, 0.0, 1.0) * 0.45) * step(0.2, seed);
    spark = max(spark, (1.0 - smoothstep(r - 0.7, r + 0.5, length(e))) * glow * here * (j == 0 ? 1.0 - fit + k : fit - k));
  }
  // White caps where the wind breaks the crests; along the shore as much white as the waves are high.
  vec2 q = on - vec2(u_time * 1.2, 0.0);
  float grain = noise(q * vec2(0.10, 0.05)) * 0.5 + noise(q * vec2(0.32, 0.2)) * 0.3 + mix(0.5, noise(q * 0.9), 1.0 - smoothstep(0.3, 1.0, px / u_stretch)) * 0.2;
  float caps = smoothstep(0.75, 1.0, up + 0.5 * (grain - 0.5)) * u_wind * 0.6, wash = (1.0 - smoothstep(0.02, 0.45, edge)) * mix(0.2, 0.8, smoothstep(0.25, 1.2, rms * 2.83)) * smoothstep(0.34, 0.62, grain + 0.2 * up) * left;
  float foam = max(max(caps, wash), min(1.0, spark * 1.6) * mix(0.5, 1.0, u_rough) * (1.0 - u_night.a));
  vec3 white = vec3(0.95, 0.98, 1.0) * clamp(0.72 + 0.35 * lit, 0.6, 1.0);
  if (u_glass > 0.5) {
    // Only the light and shade of the waves, over whatever colours the water has there already.
    const vec3 EYE = vec3(0.299, 0.587, 0.114);
    float flat_ = dot(u_colour, EYE), here = dot(c, EYE), dim = 1.0 - 0.75 * u_night.a;
    float shade = clamp((1.0 - here / flat_) * 0.8, 0.0, 0.5), light = clamp((here - flat_) / (1.0 - flat_), 0.0, 0.8) * dim, spray = foam * 0.75 * dim;
    vec4 glass = vec4(vec3(0.02, 0.10, 0.22) * shade, shade) + vec4(vec3(0.9, 0.96, 1.0) * light, light);
    outColor = mix(glass, vec4(white, 1.0), spray) * a;
    return;
  }
  c = mix(c, white, foam);
  // Far off it goes into the haze, and at night into the dark.
  c = mix(c, vec3(0.8, 0.87, 0.93), smoothstep(0.35, 1.0, length(v_p) / u_reach) * 0.22);
  c = mix(c, u_night.rgb, u_night.a);
  outColor = vec4(clamp(c, 0.0, 1.0) * a, a);
}`;

/** What the shore does to a sea's waves, over the same ground as the shore's own picture. */
export type SeaBend = ShoreField;
/** The water the sheet lies on: a picture round a place (red: water; green and blue: the same, blurred, for how near the shore is). */
export interface SeaShore { x: number; y: number; /** Half its side (mercator). */ half: number; size: number; data: Uint8Array; /** The water's level (m). */ level: number }
/** The water's colours over a box round a place (Web Mercator), from north to south; red, green and blue times alpha, alpha 0 where none is known. */
export interface SeaTint { x: number; y: number; half: number; size: number; data: Uint8Array }
export interface SeaLook {
  /** The layer's colour for this height, 0 to 1. */
  colour: readonly [number, number, number];
  /** The colours round about: the sea has the layer's own colour at every place, as the map has it from further out. Without them, `colour` all over. */
  tint?: SeaTint | undefined;
  /** How far light and shade give way to the colour, 0 to 1. */
  soft?: number | undefined;
  /** Draw the waves' light and shade alone, over the colours the water already has. */
  glass?: boolean | undefined;
  /** Wind (km/h), for the white caps. */
  wind: number;
  /** The light's direction: east, north, up. */
  light: readonly [number, number, number];
  night: readonly [number, number, number]; nightShare: number;
}

/** The camera's place: the point every line of sight leaves from, where the matrix's rows x, y and w are all zero. */
export function eyeOf(m: ArrayLike<number>): [number, number, number] {
  const r = [0, 1, 3].map((k) => [m[k]!, m[k + 4]!, m[k + 8]!, -m[k + 12]!]);
  const det = (a: number[][]) => a[0]![0]! * (a[1]![1]! * a[2]![2]! - a[1]![2]! * a[2]![1]!) - a[0]![1]! * (a[1]![0]! * a[2]![2]! - a[1]![2]! * a[2]![0]!) + a[0]![2]! * (a[1]![0]! * a[2]![1]! - a[1]![1]! * a[2]![0]!);
  const all = det(r);
  return [0, 1, 2].map((c) => det(r.map((x) => x.slice(0, 3).map((v, j) => (j === c ? x[3]! : v)))) / all) as [number, number, number];
}

/** The sheet stands this much lower than the waves worked out: their shape shows by its lines and sparkles more than by light and shade. */
const LOWER = 0.6;

const UNIFORMS = ['u_matrix', 'u_w', 'u_start', 'u_time', 'u_larger', 'u_reach', 'u_shore_at', 'u_shore', 'u_wind', 'u_stretch', 'u_show', 'u_rough', 'u_soft', 'u_glass', 'u_dpr', 'u_lead', 'u_flat', 'u_tint', 'u_tint_at', 'u_light', 'u_eye', 'u_night', 'u_way', 'u_from', 'u_bend', 'u_bend_of'];

export class SeaLayer implements CustomLayerInterface {
  readonly id = 'wave-sea';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private loc: Uniforms = {};
  private vao: WebGLVertexArrayObject | null = null;
  private buffers: WebGLBuffer[] = [];
  private texture: WebGLTexture | null = null;
  private bend: SeaBend | null = null;
  private bendTexture: WebGLTexture | null = null;
  private bendStale = true;
  private tintTexture: WebGLTexture | null = null;
  private tintDrawn: SeaTint | null | undefined;
  private count = 0;
  private shore: SeaShore | null = null;
  private stale = false;
  private sea: DrawnSea | null = null;
  private look: SeaLook = { colour: [0.2, 0.4, 0.8], wind: 0, light: [-0.45, 0.4, 0.8], night: [0, 0, 0], nightShare: 0 };
  private from: [number, number] | null = null;
  /** Where each wave stands now: its phase at a place (Web Mercator), carried on from picture to picture, and the time of the last one (s). */
  private at: { phase: Float64Array; x: number; y: number } | null = null;
  private seconds = 0;
  private show = 0;
  private again = () => { if (!document.hidden) this.map?.triggerRepaint(); };
  /** Waves are slow, and the map is redrawn with them. */
  private readonly timer = new FrameTimer(this.again);
  private clock: RestingClock | null = null;
  /** Frames drawn so far (for tests). */
  frames = 0;

  /** `still`: the sea stands (a phone set to less motion). */
  constructor(private readonly still = false) {}

  /** The clock they move by when they come to rest with the map; null: they go on by themselves. */
  setClock(c: RestingClock | null): void { if (c === this.clock) return; this.clock = c; this.map?.triggerRepaint(); }

  setShore(s: SeaShore | null): void { if (s) this.clock?.wake(); if (s && !this.shore) this.came = 0; this.shore = s; this.stale = true; this.map?.triggerRepaint(); }
  /** How the shore turns and calms the waves; null: open sea. */
  setBend(b: SeaBend | null): void { this.bend = b; this.bendStale = true; this.map?.triggerRepaint(); }
  setSea(sea: DrawnSea | null, look: SeaLook): void {
    const was = this.sea;
    this.look = look;
    this.map?.triggerRepaint();
    if (sea === was) return;
    this.sea = sea;
    if (!sea || !was || !this.at || !this.map) { this.at = null; return; }
    // Other waves at another place or hour: each goes on from where it stood in the middle of the map. Counted from
    // far off or long ago, a slightly longer wave would stand somewhere else altogether, and the sea would reshuffle.
    this.carry(was);
    const before = this.at, phase = Float64Array.from(sea.starts);
    sea.ids.forEach((id, i) => { const k = was.ids.indexOf(id); if (id && k >= 0) phase[i] = before.phase[k]!; });
    this.at = { ...before, phase };
  }
  /** Counts the waves' phases from the middle of the map. */
  private carry(sea: DrawnSea): void {
    const c = this.map!.getCenter(), x = mercX(c.lng), y = mercY(c.lat), metre = 1 / metresPerUnitAt(c.lat), turn = 2 * Math.PI;
    if (!this.at) { this.at = { phase: Float64Array.from(sea.starts), x, y }; return; }
    const at = this.at, e = (x - at.x) / metre, s = (y - at.y) / metre;
    for (let i = 0; i < PARTS; i++) { const k = at.phase[i]! + sea.waves[i * 4]! * e + sea.waves[i * 4 + 1]! * s; at.phase[i] = k - turn * Math.floor(k / turn); }
    at.x = x; at.y = y;
  }
  /** How strongly it shows, 0 to 1. */
  setShow(k: number): void { if (k === this.show) return; this.show = k; this.map?.triggerRepaint(); }
  /** When it was first drawn with a shore; 0: not yet. It fades in from then. */
  private came = 0;
  /** How much of it is there, 0 to 1: nothing before its shore is known. What it takes the place of stays until then. */
  get there(): number { return this.shore && this.sea && this.came ? Math.min(1, Math.max(0, (performance.now() - this.came) / ARRIVE_MS)) : 0; }
  /** Whether a sea is on the map now. */
  get showing(): boolean { return this.show > 0 && !!this.sea && !!this.shore; }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.gl = gl as WebGL2RenderingContext;
    document.addEventListener('visibilitychange', this.again);
  }

  /** Made the first time it is needed: most looks at the map never come this close. */
  private make(g: WebGL2RenderingContext): void {
    ({ program: this.program, loc: this.loc } = linkProgram(g, VERT, FRAG, UNIFORMS, 'sea'));
    const n = SIDE, at = Array.from({ length: n }, (_, i) => { const u = (i / (n - 1)) * 2 - 1; return Math.sign(u) * Math.abs(u) ** 1.8; }), gap = at.map((x, i) => (i ? x - at[i - 1]! : at[1]! - x));
    const points = new Float32Array(n * n * 3), corners = new Uint32Array((n - 1) * (n - 1) * 6);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) points.set([at[x]!, at[y]!, Math.max(gap[x]!, gap[y]!)], (y * n + x) * 3);
    for (let y = 0, o = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++, o += 6) { const a = y * n + x; corners.set([a, a + n, a + 1, a + n, a + n + 1, a + 1], o); }
    this.count = corners.length;
    this.vao = g.createVertexArray();
    this.buffers = [g.createBuffer()!, g.createBuffer()!];
    g.bindVertexArray(this.vao);
    g.bindBuffer(g.ARRAY_BUFFER, this.buffers[0]!);
    g.bufferData(g.ARRAY_BUFFER, points, g.STATIC_DRAW);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, this.buffers[1]!);
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, corners, g.STATIC_DRAW);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 3, g.FLOAT, false, 0, 0);
    g.bindVertexArray(null);
  }

  onRemove(): void {
    this.timer.stop();
    document.removeEventListener('visibilitychange', this.again);
    const g = this.gl;
    if (g) { g.deleteProgram(this.program); g.deleteVertexArray(this.vao); g.deleteTexture(this.texture); g.deleteTexture(this.bendTexture); g.deleteTexture(this.tintTexture); for (const b of this.buffers) g.deleteBuffer(b); }
    this.map = this.gl = this.program = this.vao = this.texture = this.bendTexture = this.tintTexture = null;
    this.tintDrawn = undefined;
    this.buffers = [];
    this.stale = this.bendStale = true;
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const g = this.gl, map = this.map, shore = this.shore, sea = this.sea, look = this.look;
    if (!g || !map || !shore || !sea || this.show <= 0) return;
    if (!this.program) this.make(g);
    // It comes in moving, however long the phone took over its first picture (by then the clock may have run out).
    if (!this.came) { this.came = performance.now(); this.clock?.wake(); }
    const there = this.there;
    if (there < 1) map.triggerRepaint();
    const { lng, lat } = map.getCenter(), x = mercX(lng), y = mercY(lat), metre = 1 / metresPerUnitAt(lat), reach = REACH * metresPerPoint(map.getZoom(), lat);
    if (!this.from || Math.hypot(x - this.from[0], y - this.from[1]) > FAR * metre) this.from = [x, y];
    const from = [(x - this.from[0]) / metre, (y - this.from[1]) / metre] as const;
    // From metres round the middle (east, south, up from the water's level) to the screen.
    const d = options.defaultProjectionData, m = (isGlobe(options) ? d.fallbackMatrix : d.mainMatrix) as ArrayLike<number>, own = new Array<number>(16);
    for (let r = 0; r < 4; r++) {
      own[r] = m[r]! * metre; own[4 + r] = m[4 + r]! * metre; own[8 + r] = m[8 + r]! * metre;
      own[12 + r] = m[12 + r]! + m[r]! * x + m[4 + r]! * y + m[8 + r]! * shore.level * metre;
    }
    const l = this.loc;
    this.carry(sea);
    const w0 = sea.waves[0]!, w1 = sea.waves[1]!, long = Math.hypot(w0, w1) || 1;
    g.useProgram(this.program);
    g.uniformMatrix4fv(l.u_matrix!, false, new Float32Array(own));
    g.uniform4fv(l.u_w!, sea.waves);
    const rests = this.clock?.tick(), seconds = this.still ? 0 : rests ? rests.seconds : motionSeconds(), passed = Math.min(1, Math.max(0, seconds - this.seconds)), phase = this.at!.phase;
    this.seconds = seconds;
    for (let i = 0; i < PARTS; i++) phase[i]! -= sea.waves[i * 4 + 3]! * passed;
    g.uniform1fv(l.u_start!, Float32Array.from(phase));
    g.uniform1f(l.u_time!, seconds % 3600);
    g.uniform1f(l.u_larger!, sea.larger * LOWER);
    g.uniform1f(l.u_dpr!, map.getPixelRatio());
    g.uniform4f(l.u_lead!, ...sea.lead);
    g.uniform1f(l.u_stretch!, sea.stretch);
    g.uniform1f(l.u_reach!, reach);
    g.uniform3f(l.u_shore_at!, (shore.x - x) / metre, (shore.y - y) / metre, shore.half / metre);
    g.uniform1f(l.u_wind!, Math.min(1, Math.max(0, (look.wind - 15) / 45)));
    g.uniform1f(l.u_rough!, sea.rough);
    g.uniform1f(l.u_soft!, look.soft ?? 0);
    g.uniform1f(l.u_glass!, look.glass ? 1 : 0);
    g.uniform1f(l.u_show!, this.show * there);
    g.uniform3f(l.u_flat!, ...look.colour);
    g.uniform3f(l.u_light!, look.light[0], -look.light[1], look.light[2]);
    g.uniform3f(l.u_eye!, ...eyeOf(own));
    g.uniform4f(l.u_night!, ...look.night, look.nightShare);
    g.uniform2f(l.u_way!, w0 / long, w1 / long);
    g.uniform2f(l.u_from!, ...from);
    g.activeTexture(g.TEXTURE0);
    if (this.stale || !this.texture) {
      this.texture ??= g.createTexture();
      g.bindTexture(g.TEXTURE_2D, this.texture);
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, shore.size, shore.size, 0, g.RGBA, g.UNSIGNED_BYTE, shore.data);
      for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.LINEAR);
      for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
      this.stale = false;
    } else g.bindTexture(g.TEXTURE_2D, this.texture);
    g.uniform1i(l.u_shore!, 0);
    g.activeTexture(g.TEXTURE1);
    this.bendTexture ??= g.createTexture();
    g.bindTexture(g.TEXTURE_2D, this.bendTexture);
    if (this.bendStale) {
      const b = this.bend ?? { size: 1, data: new Float32Array(4) };
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, b.size, b.size, 0, g.RGBA, g.FLOAT, b.data);
      for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.LINEAR);
      for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
      this.bendStale = false;
    }
    g.uniform1i(l.u_bend!, 1);
    g.uniform2f(l.u_bend_of!, sea.first, this.bend ? (2 * shore.half) / metre / this.bend.size : 0);
    const tint = look.tint ?? null;
    g.activeTexture(g.TEXTURE2);
    this.tintTexture ??= g.createTexture();
    g.bindTexture(g.TEXTURE_2D, this.tintTexture);
    if (this.tintDrawn !== tint) {
      this.tintDrawn = tint;
      g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
      g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, tint?.size ?? 1, tint?.size ?? 1, 0, g.RGBA, g.UNSIGNED_BYTE, tint?.data ?? new Uint8Array(4));
      for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.LINEAR);
      for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE);
    }
    g.uniform1i(l.u_tint!, 2);
    g.uniform3f(l.u_tint_at!, tint ? (tint.x - x) / metre : 0, tint ? (tint.y - y) / metre : 0, tint ? tint.half / metre : 1);
    g.activeTexture(g.TEXTURE0);
    g.enable(g.DEPTH_TEST);
    g.depthFunc(g.LEQUAL);
    g.depthMask(true);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.disable(g.CULL_FACE);
    // The map's own ground lies at the same level: the water wins.
    g.enable(g.POLYGON_OFFSET_FILL);
    g.polygonOffset(-2, -40);
    g.bindVertexArray(this.vao);
    g.drawElements(g.TRIANGLES, this.count, g.UNSIGNED_INT, 0);
    g.bindVertexArray(null);
    g.disable(g.POLYGON_OFFSET_FILL);
    if (this.still || document.hidden || rests?.moves === false) return;
    if (!motionRests()) this.frames++;
    this.timer.next(SLOW_MS);
  }
}
