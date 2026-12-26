// Cornices as a MapLibre custom layer (the Snow layer): a lip of snow hanging
// over the steep side of a ridge, built along its edge on the ground the map
// draws, so mountains hide what is behind them (Kaden, Dec 25 2026: "The
// cornice 3d shade looks good, could be a bit bigger").
//
// Larger than life, or nothing would show: four times close in, and more from
// further out, so it stays a white line with its shade along the ridge.
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { latOf, lonOf, metresPerPoint, mercX, mercY } from '../../core/geo/mercator';
import { isGlobe, metresPerUnitAt } from '../globe';
import { linkProgram, type Uniforms } from '../webgl';

/** One cornice: points along the edge (longitude, latitude), and the unit vector to the steep side at each. */
export interface CorniceLine { lng: number[]; lat: number[]; east: number[]; north: number[] }
export interface CorniceLook {
  /** The light's direction: east, north, up. */
  light: readonly [number, number, number];
  /** The night over the map: its colour, 0 to 1, and how much of it. */
  night: readonly [number, number, number]; nightShare: number;
}

/** The snow lip cut across: steps to the steep side and up, in lengths of 4 m. The roof from behind the ridge, the lip, its underside, the wall. */
const PROFILE: readonly [number, number][] = [
  [-2.4, 0], [-1.6, 0.12], [-0.8, 0.32], [0, 0.5], [0.6, 0.54], [1, 0.45], [1.22, 0.26], [1.28, 0.02], [1.2, -0.2], [1, -0.28], [0.72, -0.18], [0.42, -0.22], [0.2, -0.48], [0.1, -0.88], [0.12, -1.4], [0.3, -2],
];
const UNIT_M = 4;
/** Times life size close in; from further out the overhang keeps this many points on screen, up to the most. */
const LARGER = 4, LEAST_POINTS = 5, MOST = 20;
/** Its shade on the slope below: steps to the steep side, and how dark. */
const SHADE: readonly [number, number][] = [[0.1, 0.55], [1.4, 0.5], [2.3, 0.28], [3.5, 0]];
/** Points over which it grows from nothing at either end. */
const TAPER = 6;
/** Points to either side over which its direction is evened out. */
const TURN = 6;
const FLOATS = 10;

const VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_at;      // off the first point (mercator), and the ground's height (m)
layout(location = 1) in vec3 a_off;     // at life size: east, south, up (m)
layout(location = 2) in vec3 a_normal;
layout(location = 3) in float a_part;   // along the profile, 0 to 1; its shade: below 0, how dark
uniform mat4 u_matrix;
uniform float u_unit;                   // mercator units to a metre
uniform float u_larger;
out vec3 v_normal;
out float v_part;
void main() {
  vec3 off = a_off * u_larger;
  // The shade lies on the slope, a little clear of it.
  float up = a_at.z + off.z + (a_part < 0.0 ? 1.2 : 0.1 * u_larger);
  gl_Position = u_matrix * vec4(a_at.xy + off.xy * u_unit, up * u_unit, 1.0);
  v_normal = a_normal;
  v_part = a_part;
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 v_normal;
in float v_part;
uniform vec3 u_light;
uniform vec4 u_night;
out vec4 outColor;
void main() {
  if (v_part < 0.0) { outColor = vec4(vec3(0.05, 0.09, 0.22) * -v_part, -v_part); return; }
  vec3 n = normalize(v_normal);
  // Snow: blue where it only sees the sky, warm white where the sun reaches it, darker under the lip.
  vec3 c = mix(vec3(0.36, 0.47, 0.66), vec3(0.74, 0.83, 0.95), n.z * 0.5 + 0.5) + vec3(0.42, 0.36, 0.24) * max(0.0, dot(n, u_light));
  float under = smoothstep(0.5, 0.62, v_part) * (1.0 - smoothstep(0.8, 1.0, v_part));
  c = min(mix(c, c * vec3(0.55, 0.66, 0.86), under * 0.75), 1.0);
  c = mix(c, u_night.rgb, u_night.a);
  // The roof and the wall run out into the snow around them.
  float solid = smoothstep(0.0, 0.12, v_part) * (1.0 - smoothstep(0.9, 1.0, v_part));
  outColor = vec4(c * solid, solid);
}`;

type Vec = [number, number, number];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Time in a frame for working out shapes, and how soon ground that was missing is tried again (ms). */
const SLICE_MS = 3, AGAIN_MS = 250;

export class CorniceLayer implements CustomLayerInterface {
  readonly id = 'cornices-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: { program: WebGLProgram; loc: Uniforms } | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buffers: WebGLBuffer[] = [];
  private lines: readonly CorniceLine[] = [];
  private look: CorniceLook = { light: [-0.5, 0.4, 0.75], night: [0, 0, 0], nightShare: 0 };
  private origin: [number, number] = [0, 0];
  private stale = false;
  /** Shapes being worked out, a little in each frame. */
  private work: Generator<void, void> | null = null;
  /** Ground that was not in yet is asked for again from then on (performance.now()). */
  private notBefore = 0;
  private shades = 0;
  private solids = 0;

  set(lines: readonly CorniceLine[]): void { this.lines = lines; this.work = null; this.notBefore = 0; this.stale = true; this.map?.triggerRepaint(); }
  setLook(look: CorniceLook): void { this.look = look; if (this.lines.length) this.map?.triggerRepaint(); }
  /** A sharper piece of the ground arrived: they are set on it again. */
  groundChanged(): void { if (this.lines.length) { this.stale = true; this.notBefore = 0; this.map?.triggerRepaint(); } }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    const g = gl as WebGL2RenderingContext;
    this.map = map;
    this.gl = g;
    this.program = linkProgram(g, VERT, FRAG, ['u_matrix', 'u_unit', 'u_larger', 'u_light', 'u_night'], 'cornices');
    this.vao = g.createVertexArray();
    this.buffers = [g.createBuffer()!, g.createBuffer()!];
    g.bindVertexArray(this.vao);
    g.bindBuffer(g.ARRAY_BUFFER, this.buffers[0]!);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, this.buffers[1]!);
    [3, 3, 3, 1].forEach((size, k) => { g.enableVertexAttribArray(k); g.vertexAttribPointer(k, size, g.FLOAT, false, FLOATS * 4, k * 12); });
    g.bindVertexArray(null);
    this.stale = true;
  }

  onRemove(): void {
    const g = this.gl;
    if (g) {
      if (this.program) g.deleteProgram(this.program.program);
      g.deleteVertexArray(this.vao);
      for (const b of this.buffers) g.deleteBuffer(b);
    }
    this.work = null;
    this.map = this.gl = this.program = this.vao = null;
    this.buffers = [];
  }

  /** The shapes, on the ground as the map has it now, stopping after every edge. The ones before stay until these are done. */
  private *build(g: WebGL2RenderingContext, map: MapLibreMap): Generator<void, void> {
    this.stale = false;
    const lines = this.lines, first = lines[0];
    if (!first) { this.shades = this.solids = 0; return; }
    const ox = mercX(first.lng[0]!), oy = mercY(first.lat[0]!), unit = 1 / metresPerUnitAt(first.lat[0]!), raised = Boolean(map.getTerrain());
    const out: number[] = [], shades: number[] = [], solids: number[] = [];
    const ground = (x: number, y: number): number | null => (raised ? map.queryTerrainElevation([lonOf(x), latOf(y)]) : 0);
    for (const l of lines) {
      const n = l.lng.length, at = l.lng.map((lng, i) => [mercX(lng), mercY(l.lat[i]!)] as const);
      const high = at.map(([x, y]) => ground(x, y));
      if (high.some((h) => h === null)) { this.stale = true; this.notBefore = performance.now() + AGAIN_MS; continue; }
      const z = high.map((_, i) => { let s = 0, c = 0; for (let q = Math.max(0, i - 1); q <= Math.min(n - 1, i + 1); q++) { s += high[q]!; c++; } return s / c; });
      // The steep side turns gently along the ridge: turned from point to point, the enlarged lip comes out in spikes.
      const side = at.map((_, i) => {
        let e = 0, s = 0;
        for (let q = Math.max(0, i - TURN); q <= Math.min(n - 1, i + TURN); q++) { const w = TURN + 1 - Math.abs(q - i); e += l.east[q]! * w; s -= l.north[q]! * w; }
        const long = Math.hypot(e, s) || 1;
        return [e / long, s / long] as const;
      });
      // How the ground runs behind the edge and below it, a metre up for each metre away.
      const leaning = (i: number, away: number) => {
        const [x, y] = at[i]!, h = ground(x + side[i]![0] * away * unit, y + side[i]![1] * away * unit);
        return h === null ? 0 : (h - z[i]!) / Math.abs(away);
      };
      const rows: Vec[][] = at.map((_, i) => {
        const end = Math.sqrt(Math.min(1, (i + 0.3) / TAPER, (n - 0.7 - i) / TAPER));
        const k = UNIT_M * end * (0.9 + 0.14 * Math.sin(i * 0.31) + 0.1 * Math.sin(i * 0.73 + 1)), back = leaning(i, -PROFILE[0]![0] * -UNIT_M * LARGER);
        return PROFILE.map(([a, b], j) => [side[i]![0] * a * k, side[i]![1] * a * k, j === 0 ? back * -a * k : j === 1 ? Math.max(b * k, (back * -a + b) * k) : b * 1.15 * k]);
      });
      const base = out.length / FLOATS, m = PROFILE.length;
      const point = (i: number, j: number): Vec => {
        const p = rows[i]![j]!;
        return [(at[i]![0] - at[0]![0]) / unit + p[0] * LARGER, (at[i]![1] - at[0]![1]) / unit + p[1] * LARGER, z[i]! + p[2] * LARGER];
      };
      const less = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
        const along = less(point(Math.min(n - 1, i + 1), j), point(Math.max(0, i - 1), j)), over = less(point(i, Math.min(m - 1, j + 1)), point(i, Math.max(0, j - 1)));
        let nm = cross(along, over);
        const size = Math.hypot(...nm) || 1;
        // Outwards: up on the roof, whichever way the edge was walked.
        const roof = cross(along, less(point(i, 4), point(i, 2)));
        nm = nm.map((v) => (v / size) * (roof[2] < 0 ? -1 : 1)) as Vec;
        out.push(at[i]![0] - ox, at[i]![1] - oy, z[i]!, ...rows[i]![j]!, ...nm, j / (m - 1));
      }
      const under = out.length / FLOATS;
      for (let i = 0; i < n; i++) {
        const slope = leaning(i, UNIT_M * LARGER * 2), k = UNIT_M * Math.min(1, (i + 0.3) / TAPER, (n - 0.7 - i) / TAPER);
        for (const [a, dark] of SHADE) out.push(at[i]![0] - ox, at[i]![1] - oy, z[i]!, side[i]![0] * a * k, side[i]![1] * a * k, slope * a * k, 0, 0, 1, -Math.max(0.001, dark));
      }
      const quads = (from: number, wide: number, into: number[]) => {
        for (let i = 0; i < n - 1; i++) for (let j = 0; j < wide - 1; j++) { const a = from + i * wide + j, b = a + wide; into.push(a, b, a + 1, b, b + 1, a + 1); }
      };
      quads(base, m, solids);
      quads(under, SHADE.length, shades);
      yield;
    }
    this.origin = [ox, oy];
    g.bindVertexArray(null);
    g.bindBuffer(g.ARRAY_BUFFER, this.buffers[0]!);
    g.bufferData(g.ARRAY_BUFFER, new Float32Array(out), g.STATIC_DRAW);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, this.buffers[1]!);
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, new Uint32Array([...shades, ...solids]), g.STATIC_DRAW);
    this.shades = shades.length;
    this.solids = solids.length;
  }

  /** Before the map draws, so asking it for the ground never falls into the middle of a frame. */
  prerender(): void {
    if (!this.gl || !this.map) return;
    if (!this.work) {
      if (!this.stale || performance.now() < this.notBefore) return;
      this.work = this.build(this.gl, this.map);
    }
    const until = performance.now() + SLICE_MS;
    do if (this.work.next().done) { this.work = null; break; } while (performance.now() < until);
    // More to do, or the ground changed while these were worked out.
    if (this.work || (this.stale && performance.now() >= this.notBefore)) this.map.triggerRepaint();
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const g = this.gl, map = this.map;
    if (!g || !map || !this.program || !this.solids || !this.lines.length) return;
    // Curved ground is only drawn from further off than they show.
    if (isGlobe(options) && options.defaultProjectionData.projectionTransition > 0) return;
    const data = options.defaultProjectionData, matrix = Array.from((isGlobe(options) ? data.fallbackMatrix : data.mainMatrix) as ArrayLike<number>), [ox, oy] = this.origin;
    for (let r = 0; r < 4; r++) matrix[12 + r] = matrix[12 + r]! + matrix[r]! * ox + matrix[4 + r]! * oy;
    const { program, loc } = this.program, lat = latOf(oy), overhang = UNIT_M * PROFILE[7]![0];
    g.useProgram(program);
    g.bindVertexArray(this.vao);
    g.uniformMatrix4fv(loc.u_matrix!, false, matrix);
    g.uniform1f(loc.u_unit!, 1 / metresPerUnitAt(lat));
    g.uniform1f(loc.u_larger!, Math.min(MOST, Math.max(LARGER, (LEAST_POINTS * metresPerPoint(map.getZoom(), lat)) / overhang)));
    // The shapes' south is the map's down.
    g.uniform3f(loc.u_light!, this.look.light[0], -this.look.light[1], this.look.light[2]);
    g.uniform4f(loc.u_night!, ...this.look.night, this.look.nightShare);
    g.disable(g.CULL_FACE);
    g.enable(g.DEPTH_TEST);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.depthMask(false);
    g.drawElements(g.TRIANGLES, this.shades, g.UNSIGNED_INT, 0);
    g.depthMask(true);
    g.drawElements(g.TRIANGLES, this.solids, g.UNSIGNED_INT, this.shades * 4);
    g.bindVertexArray(null);
  }
}
