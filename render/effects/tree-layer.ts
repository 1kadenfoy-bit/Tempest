// The 3D trees, bushes, grass, rocks and bales as a MapLibre custom layer: each
// a small model standing on the ground the map draws, in the map's own space,
// so ridges hide what is behind them.
//
// Cheap on a phone by design. A tree is three bytes on the graphics chip and
// is drawn as a copy of one of its kind's models (render/effects/plant-models.ts):
// branches close by, a plain cone in the distance. The further off, the fewer are drawn, each a
// little wider (core/trees), fading in one by one as the map comes closer.
// Nothing moves by itself, so a map at rest draws nothing new.
//
// The ground's height comes from the map (renderTerrainHeightMap): a picture
// of the raised ground exactly as drawn, so no tree floats or sinks.
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { allFrom, NONE_BELOW, pointsDrawn, shareFrom, SMALL_ALL_FROM, SMALL_GROWN, SMALL_NONE_BELOW, SQUARES, TREE_BYTES, type TreeTile } from '../../core/trees/trees';
import { isSmall, KINDS, stepOf } from '../../core/landscape/plants';
import { latOf, mercX, mercY } from '../../core/geo/mercator';
import { isGlobe, metresPerUnitAt } from '../globe';
import { bindTexture, linkProgram, type Uniforms } from '../webgl';
import { FORMS, LEVELS_FROM, VERTEX_FLOATS } from './plant-models';

type RGB = readonly [number, number, number];
/** How one kind looks now: four shades of its leaves, which its plants are dealt; its bark or stems; and whether its leaves are down. */
export interface KindLook {
  leaves: readonly [RGB, RGB, RGB, RGB];
  bark: RGB;
  bare?: boolean;
  /** Turns to the treeline's green with height. */
  greens?: boolean;
}
/** How it all looks now: colours 0 to 1, and the light's direction (east, south, up). */
export interface TreeLook {
  /** By kind, in the order of KINDS. */
  kinds: readonly KindLook[];
  /** The conifers' green near the treeline. */
  treeline: RGB;
  snow: RGB;
  /** The day's snow line (m), or null for no snow. */
  snowLine: number | null;
  light: readonly [number, number, number];
  /** The night over the map: its colour, and how much of it. */
  night: RGB; nightShare: number;
  /** The haze as the ground wears it: its colours nearer and at the horizon, and where each begins (0 to 1, MapLibre's `fog-ground-blend` and `horizon-fog-blend`). */
  haze: { near: RGB; far: RGB; from: number; farFrom: number };
  /** 1 solid; less lets the map's colours through. */
  solid: number;
}

/** The height picture's side in pixels. */
const HEIGHTS_PX = 1024;
/**
 * Trees at least this tall on screen read the ground from a picture of their own: one picture of all the country out
 * to the far trees would be too coarse for those close by, which would float over gullies. Grass, a metre tall, has the
 * sharpest: it would sink into the ground of the trees'.
 */
const NEAR_FROM = 6;
/** Trees shorter than this many points on screen are drawn taller, up to so many times, or the furthest forest would be a smooth green again. */
const FAR_TALL_FROM = 1.5, FAR_GROWN = 1.6;
/** And from here on trees read a coarser one of all the country to the horizon, or those in between would lose their gullies to it. */
const FURTHEST_BELOW = 1.3;
/** New trees grow out of the ground over this long, and those they stand in for go back into it (Kaden, Dec 27 2026: "I'd like to minimize popin"). */
const RISE_MS = 900;
/** The longest step of that in one frame (ms): time that passes while the page is busy is not taken, or slow frames would show new trees all at once. */
const RISE_STEP_MS = 300;
/** With the map at rest, the time between two frames of that. */
const RISE_FRAME_MS = 40;
/** While the map moves, the ground under the trees is read again after this many frames. */
const REREAD_FRAMES = 12;
/** A picture of the ground that covers more than it must is kept until it is this many times as large: another turn of the map would need it again. */
const WASTE = 1.5;
/** Ground heights the squares on screen may have, in metres, for telling which are in view. */
const LOWEST_M = -50, HIGHEST_M = 4300;
/** From a square's middle to its furthest corner, on steep ground, in half sides. */
const REACH = 1.7;
/** The snow line's soft edge, as on the ground (app/map/snow.ts). */
const SNOW_EDGE_M = 150;

const VERT = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location = 0) in vec4 a_shape; // out from the trunk (east, south), up, all 0..1; and how much sky it sees
layout(location = 1) in vec4 a_normal; // and 1 for the trunk
layout(location = 2) in vec3 a_tree;
uniform mat4 u_matrix;      // from offsets off the map's middle
uniform vec2 u_corner;      // the square's corner, off the middle
uniform float u_side;
uniform float u_unit;       // mercator units to a metre
uniform float u_total;      // trees in the square
uniform vec2 u_marks;       // points tall on screen from which all are drawn, and up to which none are
uniform vec3 u_form;        // a usual one's height (m), and from its middle to its side: so much, and more for each metre of height
uniform float u_step;       // metres to a step of its height
uniform float u_small;      // 1 for what is drawn larger than life from further off
uniform vec3 u_leaves[4];
uniform float u_points;     // points on screen to a metre, one metre away
uniform vec4 u_heightsBox;  // corner off the middle, and size
uniform vec3 u_eye;         // off the middle, height in metres
uniform sampler2D u_heights;
uniform float u_risen;       // how much of the square has come up, 0 to 1
uniform vec4 u_haze;        // where it begins, where the horizon's begins, the near limit it is told by, and how much there is
uniform float u_end;        // where the ground ends, in the matrix's own depth
uniform vec3 u_hazeNear;
uniform vec3 u_hazeFar;
out vec4 v_haze;
out vec3 v_normal;
out float v_sky;
out float v_trunk;
out float v_tone;
out float v_ground;
out vec3 v_leaf;

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float groundAt(vec2 off) {
  vec2 at = (off - u_heightsBox.xy) / u_heightsBox.zw * vec2(textureSize(u_heights, 0)) - 0.5;
  // The picture is drawn with north at the top, which is its last row.
  at.y = float(textureSize(u_heights, 0).y) - 1.0 - at.y;
  ivec2 c = ivec2(floor(at)), most = textureSize(u_heights, 0) - 1;
  vec2 f = fract(at);
  float a = texelFetch(u_heights, clamp(c, ivec2(0), most), 0).r, b = texelFetch(u_heights, clamp(c + ivec2(1, 0), ivec2(0), most), 0).r;
  float d = texelFetch(u_heights, clamp(c + ivec2(0, 1), ivec2(0), most), 0).r, e = texelFetch(u_heights, clamp(c + 1, ivec2(0), most), 0).r;
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}

void main() {
  float id = a_tree.x * 3.7 + a_tree.y * 91.3 + a_tree.z * 7.1;
  vec2 where = u_corner + (a_tree.xy + 0.5) / 256.0 * u_side;
  float tall = a_tree.z * u_step;
  float ground = groundAt(where);
  // How big a typical tree is on screen here, and with it how many of them are drawn.
  float away = length(vec3((where - u_eye.xy) / u_unit, ground - u_eye.z));
  float points = u_form.x * u_points / max(away, 1.0);
  float larger = mix(1.0, clamp(${SMALL_ALL_FROM.toFixed(1)} / points, 1.0, ${SMALL_GROWN.toFixed(1)}), u_small);
  points *= larger;
  tall *= u_small > 0.0 ? larger : clamp(${FAR_TALL_FROM.toFixed(1)} / points, 1.0, ${FAR_GROWN.toFixed(1)});
  float share = points <= u_marks.y ? 0.0 : min(1.0, pow(points / u_marks.x, 1.6));
  float grown = clamp((share - float(gl_InstanceID) / u_total) / max(0.15 * share, 0.001), 0.0, 1.0) * smoothstep(u_marks.y, u_marks.y + mix(0.35, 1.0, u_small), points);
  // One after another, not all together.
  grown *= smoothstep(0.0, 1.0, clamp(1.6 * u_risen - 0.6 * hash(id + 1.0), 0.0, 1.0));
  if (grown <= 0.0 || ground <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // Fewer trees stand for all of them, so each is wider: far off, where no single tree can be told apart, as wide as a clump.
  float wide = (u_form.y * larger + u_form.z * tall) * (0.8 + 0.4 * hash(id)) * min(mix(mix(4.0, 2.1, smoothstep(2.5, 7.0, points)), 1.3, u_small), inversesqrt(share));
  float turn = hash(id + 3.0) * 6.2832, c = cos(turn), s = sin(turn);
  mat2 spin = mat2(c, s, -s, c);
  vec2 out2 = spin * a_shape.xy * wide * grown;
  // Rooted a little below the ground, so none shows a gap on a steep slope; grass a little above it, or the ground would hide it.
  float up = a_shape.z * tall * grown - (1.0 - a_shape.z) * min(1.5, 0.1 * tall) + 0.4 * larger * u_small;
  gl_Position = u_matrix * vec4(where + out2 * u_unit, (ground + up) * u_unit, 1.0);
  // MapLibre's own haze over the ground (its terrain shader), or far trees would stand dark in front of pale hills.
  float deep = u_end / (u_end - u_haze.z) * (1.0 - u_haze.z / gl_Position.w), hazy = clamp((deep - u_haze.x) / (1.0 - u_haze.x), 0.0, 1.0);
  v_haze = vec4(mix(pow(u_hazeNear, vec3(2.2)), pow(u_hazeFar, vec3(2.2)), smoothstep(0.0, 1.0, clamp((deep - u_haze.y) / (1.0 - u_haze.y), 0.0, 1.0))), hazy * hazy * u_haze.w);
  v_normal = vec3(spin * a_normal.xy, a_normal.z);
  v_trunk = a_normal.w;
  v_sky = a_shape.w;
  v_tone = hash(id + 9.0);
  v_ground = ground;
  v_leaf = u_leaves[int(hash(id + 5.0) * 3.999)];
}`;

const FRAG = `#version 300 es
precision highp float;
in vec4 v_haze;
in vec3 v_normal;
in float v_sky;
in float v_trunk;
in float v_tone;
in float v_ground;
in vec3 v_leaf;
uniform vec3 u_bark;
uniform float u_greens;
uniform vec3 u_treeline;
uniform vec3 u_snow;
uniform float u_snowLine;
uniform vec3 u_light;
uniform vec4 u_night;
uniform float u_solid;
out vec4 outColor;
void main() {
  vec3 n = normalize(v_normal);
  float lit = max(0.0, dot(n, u_light));
  vec3 green = mix(v_leaf, u_treeline, u_greens * (smoothstep(1300.0, 1900.0, v_ground) * 0.5 + 0.18 * (v_tone - 0.5)));
  green *= 0.86 + 0.28 * v_tone;
  // Snow lies on the upper sides, more of it higher above the line.
  float snow = smoothstep(u_snowLine - ${SNOW_EDGE_M.toFixed(1)}, u_snowLine + ${(2 * SNOW_EDGE_M).toFixed(1)}, v_ground) * smoothstep(0.05, 0.75, v_sky + 0.3 * (v_tone - 0.5)) * smoothstep(0.3, 0.62, n.z + 0.12);
  vec3 colour = mix(green, u_snow, 0.8 * snow);
  colour = mix(colour, u_bark, v_trunk);
  // Shade is cool, as on the hills (app/map/look.ts); low branches stand in the shade of the rest.
  vec3 shade = mix(vec3(0.5, 0.56, 0.68), vec3(1.0), 0.35 + 0.65 * lit);
  colour *= shade * (0.62 + 0.5 * v_sky);
  colour = mix(colour, u_night.rgb, u_night.a);
  colour = min(colour, 1.0);
  if (v_haze.a > 0.0) colour = pow(mix(pow(colour, vec3(2.2)), v_haze.rgb, v_haze.a), vec3(1.0 / 2.2));
  outColor = vec4(colour * u_solid, u_solid);
}`;

const UNIFORMS = ['u_matrix', 'u_corner', 'u_side', 'u_unit', 'u_total', 'u_marks', 'u_form', 'u_step', 'u_small', 'u_leaves', 'u_points', 'u_heightsBox', 'u_eye', 'u_heights', 'u_bark', 'u_greens', 'u_treeline', 'u_snow', 'u_snowLine', 'u_light', 'u_night', 'u_solid', 'u_risen', 'u_haze', 'u_end', 'u_hazeNear', 'u_hazeFar'];

/** The zooms tiles come in: the furthest trees, the far ones, the trees nearby, and what is small. A far tile's square is a nearby tile; a far tile is two by two squares of the furthest. */
export const FURTHEST_ZOOM = 11, FAR_ZOOM = 12, NEAR_ZOOM = 14, SMALL_ZOOM = 15;
/** The width of a square of a nearby tile, which a forest's crowding is counted on (core/trees). */
const NEAR_SIDE = 1 / 2 ** NEAR_ZOOM / SQUARES;

interface Held { zoom: number; x: number; y: number; tile: TreeTile; buffer: WebGLBuffer | null;
  /** How much of it has come up, 0 to 1; whether it was told to go; and whether the last frame drew any of it. */
  up: number; leaving: boolean; shown: boolean }
interface Piece { risen: number; held: Held; kind: number; start: number; total: number; count: number; model: Model; x: number; y: number; side: number; all: number; heights: number }
interface Model { vao: WebGLVertexArrayObject; vbo: WebGLBuffer; vertices: number }
/** A picture of the ground's height, what it covers (mercator; null before the first), and whether the ground has changed since. */
interface Heights { texture: WebGLTexture; box: [number, number, number, number] | null; age: number; stale: boolean }

/** How much further trees come up in a frame `ms` after the last one. */
export const riseStep = (ms: number): number => Math.min(RISE_STEP_MS, ms) / RISE_MS;

/** Whether a picture of `had` still serves for `want`: all of it inside, and not too much around it. */
export function serves(had: readonly number[], want: readonly number[]): boolean {
  const slack = NEAR_SIDE / 100, area = (b: readonly number[]) => (b[2]! - b[0]!) * (b[3]! - b[1]!);
  return had[0]! <= want[0]! + slack && had[1]! <= want[1]! + slack && had[2]! >= want[2]! - slack && had[3]! >= want[3]! - slack && area(had) <= WASTE * area(want);
}

export class TreeLayer implements CustomLayerInterface {
  readonly id = 'trees-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: { program: WebGLProgram; loc: Uniforms } | null = null;
  /** Each kind's models, made when first drawn. */
  private models = new Map<Float32Array, Model>();
  /** The ground under what is small, under the trees close by, under the far ones, and under the furthest. */
  private heights: Heights[] = [];
  /** The ground's height in the middle of each square, as far as asked for. */
  private grounds = new Map<string, number>();
  private held = new Map<string, Held>();
  private pieces: Piece[] = [];
  private look: TreeLook | null = null;
  private visible = false;
  /** Trees drawn in the last frame: the ground's pattern of crowns steps back for them, and the tests read it. */
  drawn = 0;

  setVisible(on: boolean): void { if (on !== this.visible) { this.visible = on; this.drawn = 0; this.map?.triggerRepaint(); } }
  setLook(look: TreeLook): void { this.look = look; this.map?.triggerRepaint(); }
  add(zoom: number, x: number, y: number, tile: TreeTile): void {
    // In the place of another season's, it stands there at once.
    const key = `${zoom}/${x}/${y}`, had = this.held.get(key);
    if (had) this.drop(had);
    this.held.set(key, { zoom, x, y, tile, buffer: null, up: had && !had.leaving ? had.up : 0, leaving: false, shown: false });
    this.map?.triggerRepaint();
  }
  /** Lets a tile go: at once when out of sight, else once its trees are back in the ground. */
  remove(zoom: number, x: number, y: number): void {
    const h = this.held.get(`${zoom}/${x}/${y}`);
    if (!h || h.leaving) return;
    if (this.visible && h.shown) { h.leaving = true; this.map?.triggerRepaint(); } else this.drop(h);
  }
  private drop(h: Held): void {
    if (h.buffer) this.gl?.deleteBuffer(h.buffer);
    this.held.delete(`${h.zoom}/${h.x}/${h.y}`);
  }
  /** Something is coming up or going: another frame is due soon. */
  private rising = false;
  private nextFrame = 0;
  private lastFrame = 0;
  /** Bytes of plants held, for the tests. */
  get bytes(): number { return [...this.held.values()].reduce((s, h) => s + h.tile.data.length, 0); }
  /** The ground changed (a sharper piece of it arrived): its height is read again, in a moment while the map moves. */
  groundChanged(): void { for (const h of this.heights) h.stale = true; this.grounds.clear(); if (this.visible && this.held.size) this.map?.triggerRepaint(); }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    const g = gl as WebGL2RenderingContext;
    this.map = map;
    this.gl = g;
    // Whole heights where the chip can draw them; halves (to the metre) elsewhere.
    const whole = g.getExtension('EXT_color_buffer_float');
    if (!whole && !g.getExtension('EXT_color_buffer_half_float')) return;
    this.program = linkProgram(g, VERT, FRAG, UNIFORMS, 'trees');
    this.heights = [0, 1, 2, 3].map(() => {
      const texture = g.createTexture()!;
      g.bindTexture(g.TEXTURE_2D, texture);
      g.texStorage2D(g.TEXTURE_2D, 1, whole ? g.R32F : g.R16F, HEIGHTS_PX, HEIGHTS_PX);
      for (const p of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, p, g.NEAREST);
      for (const p of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, p, g.CLAMP_TO_EDGE);
      return { texture, box: null, age: 0, stale: false };
    });
    for (const h of this.held.values()) h.buffer = null;
  }

  private modelFor(g: WebGL2RenderingContext, data: Float32Array): Model {
    let m = this.models.get(data);
    if (!m) {
      const vao = g.createVertexArray()!, vbo = g.createBuffer()!;
      g.bindVertexArray(vao);
      g.bindBuffer(g.ARRAY_BUFFER, vbo);
      g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
      for (const at of [0, 1]) { g.enableVertexAttribArray(at); g.vertexAttribPointer(at, 4, g.FLOAT, false, VERTEX_FLOATS * 4, at * 16); }
      g.enableVertexAttribArray(2);
      g.vertexAttribDivisor(2, 1);
      g.bindVertexArray(null);
      this.models.set(data, m = { vao, vbo, vertices: data.length / VERTEX_FLOATS });
    }
    return m;
  }

  onRemove(): void {
    const g = this.gl;
    if (g) {
      if (this.program) g.deleteProgram(this.program.program);
      for (const h of this.heights) g.deleteTexture(h.texture);
      for (const m of this.models.values()) { g.deleteVertexArray(m.vao); g.deleteBuffer(m.vbo); }
      for (const h of this.held.values()) { if (h.buffer) g.deleteBuffer(h.buffer); h.buffer = null; }
    }
    this.map = this.gl = this.program = null;
    this.models.clear();
    this.heights = [];
  }

  /** The flat map's matrix, taking offsets off the map's middle: small numbers keep their precision on the chip. */
  private camera(map: MapLibreMap, options: CustomRenderMethodInput) {
    const c = map.getCenter(), cx = mercX(c.lng), cy = mercY(c.lat), metres = metresPerUnitAt(c.lat);
    const data = options.defaultProjectionData;
    const matrix = Array.from((isGlobe(options) ? data.fallbackMatrix : data.mainMatrix) as ArrayLike<number>);
    for (let r = 0; r < 4; r++) matrix[12 + r] = matrix[12 + r]! + matrix[r]! * cx + matrix[4 + r]! * cy;
    const eye = eyeOf(matrix);
    // Points on screen to a metre, one metre away.
    const points = map.getCanvas().clientHeight / 2 / Math.tan((map.getVerticalFieldOfView() * Math.PI) / 360);
    return { cx, cy, metres, matrix, eye: [eye[0], eye[1], eye[2] * metres] as const, points };
  }

  /** The squares in view, near enough to show what stands on them. */
  private choose(g: WebGL2RenderingContext, map: MapLibreMap, cam: ReturnType<TreeLayer['camera']>): void {
    this.pieces = [];
    const { matrix: m, eye, metres, points } = cam, kinds = this.look!.kinds;
    const inView = (x: number, y: number, side: number) => {
      // Outside when all eight corners are past the same edge of the picture.
      const past = [0, 0, 0, 0, 0, 0];
      for (let k = 0; k < 8; k++) {
        const px = x + (k & 1) * side, py = y + ((k >> 1) & 1) * side, pz = (k & 4 ? HIGHEST_M : LOWEST_M) / metres;
        const at = (r: number) => m[r]! * px + m[4 + r]! * py + m[8 + r]! * pz + m[12 + r]!;
        const X = at(0), Y = at(1), Z = at(2), W = at(3);
        if (X < -W) past[0]!++; if (X > W) past[1]!++; if (Y < -W) past[2]!++; if (Y > W) past[3]!++; if (W <= 0) past[4]!++;
        // Past the end of the drawn ground.
        if (Z > W) past[5]!++;
      }
      return !past.includes(8);
    };
    // New trees come up from the first frame that could show them; what is out of sight is up, or gone, at once.
    const now = performance.now(), step = this.rising ? riseStep(now - this.lastFrame) : 0, near: Held[] = [];
    this.lastFrame = now;
    this.rising = false;
    for (const held of [...this.held.values()]) {
      const n = 2 ** held.zoom, there = inView(held.x / n - cam.cx, held.y / n - cam.cy, 1 / n);
      held.up = held.leaving ? (there ? held.up - step : 0) : there ? Math.min(1, held.up + step) : 1;
      held.shown = false;
      if (held.up <= 0 && held.leaving) { this.drop(held); continue; }
      if (!there) continue;
      if (held.leaving || held.up < 1) this.rising = true;
      near.push(held);
    }
    if (this.rising && !this.nextFrame) this.nextFrame = window.setTimeout(() => { this.nextFrame = 0; this.map?.triggerRepaint(); }, RISE_FRAME_MS);
    for (const held of near) {
      const n = 2 ** held.zoom, side = 1 / n / SQUARES;
      let square = -1, nearest = 0, middle = 0, seen = false, risen = 0, x = 0, y = 0;
      for (const s of held.tile.squares) {
        const id = s.row * SQUARES + s.column;
        if (id !== square) {
          square = id;
          x = (held.x + s.column / SQUARES) / n - cam.cx;
          y = (held.y + s.row / SQUARES) / n - cam.cy;
          // Trees close enough stand in a nearby tile: the far tile's own step back for them, as they come up. So do the furthest for the far.
          const cx = held.x * SQUARES + s.column, cy = held.y * SQUARES + s.row;
          const nearer = held.zoom === FAR_ZOOM ? `${NEAR_ZOOM}/${cx}/${cy}` : held.zoom === FURTHEST_ZOOM ? `${FAR_ZOOM}/${cx >> 1}/${cy >> 1}` : '';
          // They wait until the others are half up, or the forest would thin out for a moment.
          risen = held.up * (nearer ? Math.min(1, 2 - 2 * (this.held.get(nearer)?.up ?? 0)) : 1);
          seen = risen > 0 && inView(x, y, side);
          if (seen) {
            const dx = Math.max(x - eye[0], 0, eye[0] - x - side) * metres, dy = Math.max(y - eye[1], 0, eye[1] - y - side) * metres;
            // From its middle, as high as the ground is there; its nearest tree is at most half a square closer.
            const key = `${held.zoom}/${held.x}/${held.y}/${id}`;
            let ground = this.grounds.get(key);
            if (ground === undefined) {
              ground = map.queryTerrainElevation([((x + cam.cx + side / 2) * 360) - 180, latOf(y + cam.cy + side / 2)]) ?? undefined;
              if (ground !== undefined) this.grounds.set(key, ground);
            }
            const flat = Math.hypot(dx, dy), half = side * metres * 0.5;
            const mid = ground === undefined ? flat : Math.hypot((x - eye[0]) * metres + half, (y - eye[1]) * metres + half, ground - eye[2]);
            middle = Math.max(1, flat, mid);
            nearest = Math.max(1, flat, mid - REACH * half);
          }
        }
        if (!seen) continue;
        const kind = s.kind ?? 0, form = FORMS[KINDS[kind]!], small = isSmall(kind), total = s.total ?? s.count;
        const tall = (form.typical * points) / middle;
        const all = small ? SMALL_ALL_FROM : allFrom((total * NEAR_SIDE * NEAR_SIDE) / side / side);
        const share = shareFrom(pointsDrawn((form.typical * points) / nearest, small), all, small ? SMALL_NONE_BELOW : NONE_BELOW);
        if (share === 0) continue;
        const models = (kinds[kind]!.bare && form.bare) || form.models;
        const level = Math.min(models.length - 1, LEVELS_FROM.filter((v) => pointsDrawn(tall, small) >= v).length);
        held.shown = true;
        this.pieces.push({ held, risen, kind, start: s.start, total, count: Math.min(s.count, Math.ceil(total * share)), model: this.modelFor(g, models[level]!), x, y, side, all, heights: small ? 0 : tall < FURTHEST_BELOW ? 3 : tall < NEAR_FROM ? 2 : 1 });
      }
    }
    // Each kind's in one go: the chip is told of a kind once.
    this.pieces.sort((a, b) => a.kind - b.kind);
  }

  /** Before the map draws: which trees, and the height of the ground under them. */
  prerender(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const map = this.map;
    this.pieces = [];
    // Curved ground is only drawn from far off, where no tree shows.
    if (!map || !this.program || !this.visible || !this.look || !options.renderTerrainHeightMap || (isGlobe(options) && options.defaultProjectionData.projectionTransition > 0)) return;
    const cam = this.camera(map, options);
    this.choose(this.gl!, map, cam);
    if (!this.pieces.length) return;
    const moving = map.isMoving();
    for (const [i, h] of this.heights.entries()) {
      const under = this.pieces.filter((p) => p.heights === i);
      if (!under.length) continue;
      const xs = under.map((p) => p.x + cam.cx), ys = under.map((p) => p.y + cam.cy);
      const box: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...under.map((p) => p.x + p.side)) + cam.cx, Math.max(...under.map((p) => p.y + p.side)) + cam.cy];
      const due = moving ? ++h.age >= REREAD_FRAMES : h.stale || h.age > 0;
      if (h.box && serves(h.box, box) && !due) continue;
      h.box = box;
      h.stale = false;
      h.age = 0;
      options.renderTerrainHeightMap({ texture: h.texture, width: HEIGHTS_PX, height: HEIGHTS_PX, bounds: box });
    }
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const g = this.gl, map = this.map, look = this.look;
    this.drawn = 0;
    if (!g || !map || !this.program || !look || !this.pieces.length) return;
    const cam = this.camera(map, options);
    const { program, loc } = this.program;
    g.useProgram(program);
    g.uniformMatrix4fv(loc.u_matrix!, false, cam.matrix);
    g.uniform1f(loc.u_unit!, 1 / cam.metres);
    g.uniform1f(loc.u_points!, cam.points);
    g.uniform3f(loc.u_eye!, ...cam.eye);
    g.uniform3f(loc.u_treeline!, ...look.treeline);
    g.uniform3f(loc.u_snow!, ...look.snow);
    g.uniform1f(loc.u_snowLine!, look.snowLine === null ? 1e5 : Math.max(-1e4, look.snowLine));
    g.uniform3f(loc.u_light!, ...look.light);
    g.uniform4f(loc.u_night!, ...look.night, look.nightShare);
    g.uniform1f(loc.u_solid!, look.solid);
    // The haze is told by the depth past the map's middle at sea level, and comes in as the map leans, as MapLibre's own does.
    const pitch = map.getPitch(), high = (map.getCenterElevation() / cam.metres) * 512 * 2 ** map.getZoom();
    const near = Math.max(cam.points / 2, cam.points + high / Math.cos((Math.min(pitch, 89.25) * Math.PI) / 180));
    g.uniform4f(loc.u_haze!, look.haze.from, look.haze.farFrom, near, near < options.farZ && look.haze.from < 1 ? Math.min(1, Math.max(0, (pitch - 60) / 10)) : 0);
    g.uniform1f(loc.u_end!, options.farZ);
    g.uniform3f(loc.u_hazeNear!, ...look.haze.near);
    g.uniform3f(loc.u_hazeFar!, ...look.haze.far);
    g.disable(g.CULL_FACE);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    if (look.solid < 1) {
      // See-through trees: only the nearest at each point is coloured, or a thick forest would turn solid again.
      g.colorMask(false, false, false, false);
      this.draw(g, loc, cam);
      g.colorMask(true, true, true, true);
    }
    this.draw(g, loc, cam);
    this.drawn = this.pieces.reduce((s, p) => s + p.count, 0);
    g.bindVertexArray(null);
  }

  private draw(g: WebGL2RenderingContext, loc: Uniforms, cam: ReturnType<TreeLayer['camera']>): void {
    for (const [i, h] of this.heights.entries()) {
      if (!h.box) continue;
      g.uniform4f(loc.u_heightsBox!, h.box[0] - cam.cx, h.box[1] - cam.cy, h.box[2] - h.box[0], h.box[3] - h.box[1]);
      bindTexture(g, 0, h.texture, loc.u_heights);
      this.drawPieces(g, loc, this.pieces.filter((p) => p.heights === i));
    }
  }

  private drawPieces(g: WebGL2RenderingContext, loc: Uniforms, pieces: readonly Piece[]): void {
    let kind = -1;
    for (const p of pieces) {
      if (p.kind !== kind) {
        kind = p.kind;
        const look = this.look!.kinds[kind]!, form = FORMS[KINDS[kind]!], small = isSmall(kind);
        g.uniform3f(loc.u_form!, form.typical, ...form.wide);
        g.uniform1f(loc.u_step!, stepOf(kind));
        g.uniform1f(loc.u_small!, small ? 1 : 0);
        g.uniform3fv(loc.u_leaves!, look.leaves.flat());
        g.uniform3f(loc.u_bark!, ...look.bark);
        g.uniform1f(loc.u_greens!, look.greens ? 1 : 0);
      }
      const { model } = p;
      g.bindVertexArray(model.vao);
      if (!p.held.buffer) {
        p.held.buffer = g.createBuffer();
        g.bindBuffer(g.ARRAY_BUFFER, p.held.buffer);
        g.bufferData(g.ARRAY_BUFFER, p.held.tile.data, g.STATIC_DRAW);
      }
      g.bindBuffer(g.ARRAY_BUFFER, p.held.buffer);
      g.vertexAttribPointer(2, 3, g.UNSIGNED_BYTE, false, TREE_BYTES, p.start);
      g.uniform2f(loc.u_corner!, p.x, p.y);
      g.uniform1f(loc.u_total!, p.total);
      g.uniform1f(loc.u_side!, p.side);
      g.uniform1f(loc.u_risen!, p.risen);
      g.uniform2f(loc.u_marks!, p.all, isSmall(kind) ? SMALL_NONE_BELOW : NONE_BELOW);
      g.drawArraysInstanced(g.TRIANGLES, 0, model.vertices, p.count);
    }
  }
}

/** Where the camera stands: the one point a matrix sends to the middle of nothing (x, y and w all 0). */
export function eyeOf(m: ArrayLike<number>): [number, number, number] {
  const row = (r: number) => [m[r]!, m[4 + r]!, m[8 + r]!, m[12 + r]!] as const;
  const [a, b, c] = [row(0), row(1), row(3)];
  const det = (i: number, j: number, k: number) => a[i]! * (b[j]! * c[k]! - b[k]! * c[j]!) - a[j]! * (b[i]! * c[k]! - b[k]! * c[i]!) + a[k]! * (b[i]! * c[j]! - b[j]! * c[i]!);
  const d = det(0, 1, 2);
  return [-det(3, 1, 2) / d, -det(0, 3, 2) / d, -det(0, 1, 3) / d];
}
