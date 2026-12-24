// The 3D trees as a MapLibre custom layer: every tree a small model standing
// on the ground the map draws, in the map's own space, so ridges hide the
// trees behind them.
//
// Cheap on a phone by design. A tree is three bytes on the graphics chip and
// is drawn as a copy of one of three models: branches in tiers close by, a
// plain cone in the distance. The further off, the fewer are drawn, each a
// little wider (core/trees), fading in one by one as the map comes closer.
// Nothing moves by itself, so a map at rest draws nothing new.
//
// The ground's height comes from the map (renderTerrainHeightMap): a picture
// of the raised ground exactly as drawn, so no tree floats or sinks.
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { allFrom, NONE_BELOW, shareAt, SQUARES, TREE_BYTES, TYPICAL_M, type TreeTile } from '../../core/trees/trees';
import { latOf, mercX, mercY } from '../../core/geo/mercator';
import { isGlobe, metresPerUnitAt } from '../globe';
import { bindTexture, linkProgram, type Uniforms } from '../webgl';

type RGB = readonly [number, number, number];
/** How the trees look now: colours 0 to 1, and the light's direction (east, south, up). */
export interface TreeLook {
  /** Low in the forest and near the treeline, where they turn from one to the other. */
  forest: RGB; treeline: RGB;
  snow: RGB;
  /** The day's snow line (m), or null for no snow. */
  snowLine: number | null;
  light: readonly [number, number, number];
  /** The night over the map: its colour, and how much of it. */
  night: RGB; nightShare: number;
  /** 1 solid; less lets the map's colours through. */
  solid: number;
}

/** Points tall on screen from which a tree gets its branches, and its trunk with more of them. */
const TIERS_FROM = 14, BRANCHES_FROM = 42;
/** The height picture's side in pixels. */
const HEIGHTS_PX = 1024;
/**
 * Trees at least this tall on screen read the ground from a picture of their own: one picture of all the country out
 * to the far trees would be too coarse for those close by, which would float over gullies.
 */
const NEAR_FROM = 6;
/** While the map moves, the ground under the trees is read again after this many frames. */
const REREAD_FRAMES = 12;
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
uniform float u_all;        // points tall on screen from which all are drawn
uniform float u_points;     // points on screen to a metre, one metre away
uniform vec4 u_heightsBox;  // corner off the middle, and size
uniform vec3 u_eye;         // off the middle, height in metres
uniform sampler2D u_heights;
out vec3 v_normal;
out float v_sky;
out float v_trunk;
out float v_tone;
out float v_ground;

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
  float tall = a_tree.z * 0.25;
  float ground = groundAt(where);
  // How big a typical tree is on screen here, and with it how many of them are drawn.
  float away = length(vec3((where - u_eye.xy) / u_unit, ground - u_eye.z));
  float points = ${TYPICAL_M.toFixed(1)} * u_points / max(away, 1.0);
  float share = points <= ${NONE_BELOW.toFixed(1)} ? 0.0 : min(1.0, pow(points / u_all, 1.6));
  float grown = clamp((share - float(gl_InstanceID) / u_total) / max(0.15 * share, 0.001), 0.0, 1.0) * smoothstep(${NONE_BELOW.toFixed(1)}, ${(NONE_BELOW + 1).toFixed(1)}, points);
  if (grown <= 0.0 || ground <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // Fewer trees stand for all of them, so each is wider: far off, where no single tree can be told apart, as wide as a clump.
  float wide = (0.7 + 0.13 * tall) * (0.8 + 0.4 * hash(id)) * min(mix(4.0, 2.1, smoothstep(2.5, 7.0, points)), inversesqrt(share));
  float turn = hash(id + 3.0) * 6.2832, c = cos(turn), s = sin(turn);
  mat2 spin = mat2(c, s, -s, c);
  vec2 out2 = spin * a_shape.xy * wide * grown;
  // Rooted a little below the ground, so none shows a gap on a steep slope.
  float up = a_shape.z * tall * grown - (1.0 - a_shape.z) * min(1.5, 0.1 * tall);
  gl_Position = u_matrix * vec4(where + out2 * u_unit, (ground + up) * u_unit, 1.0);
  v_normal = vec3(spin * a_normal.xy, a_normal.z);
  v_trunk = a_normal.w;
  v_sky = a_shape.w;
  v_tone = hash(id + 9.0);
  v_ground = ground;
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 v_normal;
in float v_sky;
in float v_trunk;
in float v_tone;
in float v_ground;
uniform vec3 u_forest;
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
  vec3 green = mix(u_forest, u_treeline, smoothstep(1300.0, 1900.0, v_ground) * 0.5 + 0.18 * (v_tone - 0.5));
  green *= 0.86 + 0.28 * v_tone;
  // Snow lies on the upper sides, more of it higher above the line.
  float snow = smoothstep(u_snowLine - ${SNOW_EDGE_M.toFixed(1)}, u_snowLine + ${(2 * SNOW_EDGE_M).toFixed(1)}, v_ground) * smoothstep(0.05, 0.75, v_sky + 0.3 * (v_tone - 0.5)) * smoothstep(0.3, 0.62, n.z + 0.12);
  vec3 colour = mix(green, u_snow, 0.8 * snow);
  colour = mix(colour, vec3(0.27, 0.21, 0.17), v_trunk);
  // Shade is cool, as on the hills (app/map/look.ts); low branches stand in the shade of the rest.
  vec3 shade = mix(vec3(0.5, 0.56, 0.68), vec3(1.0), 0.35 + 0.65 * lit);
  colour *= shade * (0.62 + 0.5 * v_sky);
  colour = mix(colour, u_night.rgb, u_night.a);
  outColor = vec4(min(colour, 1.0) * u_solid, u_solid);
}`;

const UNIFORMS = ['u_matrix', 'u_corner', 'u_side', 'u_unit', 'u_total', 'u_all', 'u_points', 'u_heightsBox', 'u_eye', 'u_heights', 'u_forest', 'u_treeline', 'u_snow', 'u_snowLine', 'u_light', 'u_night', 'u_solid'];

/** A model of one tree: skirts of branches, each a cone, and a trunk. `skirts`: bottom, top and radius of each, 0 to 1. */
export function treeModel(sides: number, skirts: readonly (readonly [bottom: number, top: number, radius: number])[], trunk: boolean): Float32Array {
  const out: number[] = [];
  const corner = (k: number, r: number, z: number, sky: number, up: number, wood: number) => {
    const a = (k / sides) * 2 * Math.PI, side = Math.sqrt(1 - up * up);
    out.push(Math.cos(a) * r, Math.sin(a) * r, z, sky, Math.cos(a) * side, Math.sin(a) * side, up, wood);
  };
  for (const [bottom, top, radius] of skirts) for (let k = 0; k < sides; k++) {
    corner(k, radius, bottom, bottom * 0.75, 0.35, 0);
    corner(k + 1, radius, bottom, bottom * 0.75, 0.35, 0);
    corner(k + 0.5, 0, top, 0.25 + top * 0.75, 0.6, 0);
  }
  if (trunk) for (let k = 0; k < sides; k++) {
    const r = 0.09, high = skirts[0]![0] + 0.1;
    for (const [i, z] of [[k, 0], [k + 1, 0], [k, high], [k, high], [k + 1, 0], [k + 1, high]] as const) corner(i, r, z, 0.2, 0, 1);
  }
  return new Float32Array(out);
}
const VERTEX_FLOATS = 8;
const MODELS = [
  treeModel(3, [[0.02, 1, 1]], false),
  treeModel(4, [[0.06, 0.62, 1], [0.42, 1, 0.66]], false),
  treeModel(6, [[0.1, 0.45, 1], [0.27, 0.64, 0.82], [0.46, 0.82, 0.61], [0.66, 1, 0.38]], true),
] as const;

interface Held { x: number; y: number; tile: TreeTile; buffer: WebGLBuffer | null }
interface Piece { held: Held; start: number; total: number; count: number; model: number; x: number; y: number; far: boolean }
/** A picture of the ground's height, and what it covers (mercator), or null when it must be drawn again. */
interface Heights { texture: WebGLTexture; box: [number, number, number, number] | null; age: number }

export class TreeLayer implements CustomLayerInterface {
  readonly id = 'trees-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: { program: WebGLProgram; loc: Uniforms } | null = null;
  private models: { vao: WebGLVertexArrayObject; vbo: WebGLBuffer; vertices: number }[] = [];
  /** The ground under the trees close by, and under the far ones. */
  private heights: Heights[] = [];
  /** The ground's height in the middle of each square, as far as asked for. */
  private grounds = new Map<string, number>();
  private held = new Map<string, Held>();
  private pieces: Piece[] = [];
  private look: TreeLook | null = null;
  private visible = false;
  /** Trees drawn in the last frame: the ground's pattern of crowns steps back for them, and the tests read it. */
  drawn = 0;

  /** `zoom`: of the tiles given to `add`. */
  constructor(private readonly zoom: number) {}

  setVisible(on: boolean): void { if (on !== this.visible) { this.visible = on; this.drawn = 0; this.map?.triggerRepaint(); } }
  setLook(look: TreeLook): void { this.look = look; this.map?.triggerRepaint(); }
  add(x: number, y: number, tile: TreeTile): void {
    this.held.set(`${x}/${y}`, { x, y, tile, buffer: null });
    this.map?.triggerRepaint();
  }
  /** The ground changed (a sharper piece of it arrived): its height is read again. */
  groundChanged(): void { for (const h of this.heights) h.box = null; this.grounds.clear(); if (this.visible && this.held.size) this.map?.triggerRepaint(); }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    const g = gl as WebGL2RenderingContext;
    this.map = map;
    this.gl = g;
    // Whole heights where the chip can draw them; halves (to the metre) elsewhere.
    const whole = g.getExtension('EXT_color_buffer_float');
    if (!whole && !g.getExtension('EXT_color_buffer_half_float')) return;
    this.program = linkProgram(g, VERT, FRAG, UNIFORMS, 'trees');
    this.heights = [0, 1].map(() => {
      const texture = g.createTexture()!;
      g.bindTexture(g.TEXTURE_2D, texture);
      g.texStorage2D(g.TEXTURE_2D, 1, whole ? g.R32F : g.R16F, HEIGHTS_PX, HEIGHTS_PX);
      for (const p of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, p, g.NEAREST);
      for (const p of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, p, g.CLAMP_TO_EDGE);
      return { texture, box: null, age: 0 };
    });
    this.models = MODELS.map((data) => {
      const vao = g.createVertexArray()!, vbo = g.createBuffer()!;
      g.bindVertexArray(vao);
      g.bindBuffer(g.ARRAY_BUFFER, vbo);
      g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
      for (const at of [0, 1]) { g.enableVertexAttribArray(at); g.vertexAttribPointer(at, 4, g.FLOAT, false, VERTEX_FLOATS * 4, at * 16); }
      g.enableVertexAttribArray(2);
      g.vertexAttribDivisor(2, 1);
      return { vao, vbo, vertices: data.length / VERTEX_FLOATS };
    });
    g.bindVertexArray(null);
    for (const h of this.held.values()) h.buffer = null;
  }

  onRemove(): void {
    const g = this.gl;
    if (g) {
      if (this.program) g.deleteProgram(this.program.program);
      for (const h of this.heights) g.deleteTexture(h.texture);
      for (const m of this.models) { g.deleteVertexArray(m.vao); g.deleteBuffer(m.vbo); }
      for (const h of this.held.values()) { if (h.buffer) g.deleteBuffer(h.buffer); h.buffer = null; }
    }
    this.map = this.gl = this.program = null;
    this.models = [];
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

  /** The squares in view, near enough to show their trees. */
  private choose(map: MapLibreMap, cam: ReturnType<TreeLayer['camera']>): void {
    this.pieces = [];
    const { matrix: m, eye, metres, points } = cam;
    const n = 2 ** this.zoom, side = 1 / n / SQUARES;
    const inView = (x: number, y: number) => {
      // Outside when all eight corners are past the same edge of the picture.
      const past = [0, 0, 0, 0, 0];
      for (let k = 0; k < 8; k++) {
        const px = x + (k & 1) * side, py = y + ((k >> 1) & 1) * side, pz = (k & 4 ? HIGHEST_M : LOWEST_M) / metres;
        const at = (r: number) => m[r]! * px + m[4 + r]! * py + m[8 + r]! * pz + m[12 + r]!;
        const X = at(0), Y = at(1), W = at(3);
        if (X < -W) past[0]!++; if (X > W) past[1]!++; if (Y < -W) past[2]!++; if (Y > W) past[3]!++; if (W <= 0) past[4]!++;
      }
      return !past.includes(8);
    };
    for (const held of this.held.values()) for (const s of held.tile.squares) {
      const x = (held.x + s.column / SQUARES) / n - cam.cx, y = (held.y + s.row / SQUARES) / n - cam.cy;
      const dx = Math.max(x - eye[0], 0, eye[0] - x - side) * metres, dy = Math.max(y - eye[1], 0, eye[1] - y - side) * metres;
      // From its middle, as high as the ground is there; its nearest tree is at most half a square closer.
      const key = `${held.x}/${held.y}/${s.column}/${s.row}`;
      let ground = this.grounds.get(key);
      if (ground === undefined) {
        ground = map.queryTerrainElevation([((x + cam.cx + side / 2) * 360) - 180, latOf(y + cam.cy + side / 2)]) ?? undefined;
        if (ground !== undefined) this.grounds.set(key, ground);
      }
      const flat = Math.hypot(dx, dy), half = side * metres * 0.5;
      const middle = ground === undefined ? flat : Math.hypot((x - eye[0]) * metres + half, (y - eye[1]) * metres + half, ground - eye[2]);
      const tall = (TYPICAL_M * points) / Math.max(1, flat, middle);
      const share = shareAt((TYPICAL_M * points) / Math.max(1, flat, middle - REACH * half), s.count);
      if (share === 0 || !inView(x, y)) continue;
      this.pieces.push({ held, start: s.start, total: s.count, count: Math.ceil(s.count * share), model: tall >= BRANCHES_FROM ? 2 : tall >= TIERS_FROM ? 1 : 0, x, y, far: tall < NEAR_FROM });
    }
  }

  /** Before the map draws: which trees, and the height of the ground under them. */
  prerender(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const map = this.map;
    this.pieces = [];
    // Curved ground is only drawn from far off, where no tree shows.
    if (!map || !this.program || !this.visible || !this.look || !options.renderTerrainHeightMap || (isGlobe(options) && options.defaultProjectionData.projectionTransition > 0)) return;
    const cam = this.camera(map, options);
    this.choose(map, cam);
    if (!this.pieces.length) return;
    const side = 1 / 2 ** this.zoom / SQUARES;
    const moving = map.isMoving();
    for (const [i, h] of this.heights.entries()) {
      const under = this.pieces.filter((p) => p.far === (i === 1));
      if (!under.length) continue;
      const xs = under.map((p) => p.x + cam.cx), ys = under.map((p) => p.y + cam.cy);
      const box: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) + side, Math.max(...ys) + side];
      const same = h.box?.every((v, k) => Math.abs(v - box[k]!) < side / 100);
      if (same && !(moving && ++h.age >= REREAD_FRAMES)) continue;
      h.box = box;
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
    g.uniform1f(loc.u_side!, 1 / 2 ** this.zoom / SQUARES);
    g.uniform1f(loc.u_unit!, 1 / cam.metres);
    g.uniform1f(loc.u_points!, cam.points);
    g.uniform3f(loc.u_eye!, ...cam.eye);
    g.uniform3f(loc.u_forest!, ...look.forest);
    g.uniform3f(loc.u_treeline!, ...look.treeline);
    g.uniform3f(loc.u_snow!, ...look.snow);
    g.uniform1f(loc.u_snowLine!, look.snowLine === null ? 1e5 : Math.max(-1e4, look.snowLine));
    g.uniform3f(loc.u_light!, ...look.light);
    g.uniform4f(loc.u_night!, ...look.night, look.nightShare);
    g.uniform1f(loc.u_solid!, look.solid);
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
      this.drawPieces(g, loc, this.pieces.filter((p) => p.far === (i === 1)));
    }
  }

  private drawPieces(g: WebGL2RenderingContext, loc: Uniforms, pieces: readonly Piece[]): void {
    for (const p of pieces) {
      const model = this.models[p.model]!;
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
      g.uniform1f(loc.u_all!, allFrom(p.total));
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
