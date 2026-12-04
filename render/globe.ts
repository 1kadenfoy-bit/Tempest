// Drawing the app's own layers on MapLibre's globe (docs/tasks/globe.md,
// task 3), shared by the weather renderer (render/grid-gl) and the effects
// (render/effects).
//
// MapLibre hands every custom layer its projection code each frame
// (options.shaderData): a vertex shader prelude with projectTile (a point on
// the ground, in Web Mercator 0..1) and projectTileFor3D (a point at a height
// in metres), plus the numbers they read (options.defaultProjectionData). On
// the flat map that prelude is one matrix multiply; on the globe it puts each
// point on the ball, and between zoom 11 and 12 blends the ball into the flat
// map. A layer keeps its own flat drawing for the flat map (so nothing changes
// without ?globe) and builds a second program from the prelude when the
// variant is the globe.
//
// A flat picture drawn as one box would stay flat: on the globe each picture
// is drawn on a grid of small cells (GlobeGrid), fine enough to bend with the
// ball. MapLibre's own fills use cells of about 2.8° at zoom 0; here a box is
// cut into up to 64 × 64 cells, under 0.4° across BC.
import type { CustomRenderMethodInput } from 'maplibre-gl';
import type { Uniforms } from './webgl';

/** MapLibre's globe radius, metres (GLOBE_RADIUS in its shaders). */
export const GLOBE_RADIUS = 6371008.8;
/** Metres around the equator in Web Mercator. */
export const EQUATOR_M = 40_075_016.686;

/** The uniforms the globe prelude reads, set by setGlobeUniforms. */
export const GLOBE_UNIFORMS = ['u_projection_matrix', 'u_projection_fallback_matrix', 'u_projection_tile_mercator_coords', 'u_projection_clipping_plane', 'u_projection_transition'] as const;

type ShaderData = CustomRenderMethodInput['shaderData'];
type ProjectionData = CustomRenderMethodInput['defaultProjectionData'];

/** Whether MapLibre is drawing the globe this frame (its globe shader variant), not the flat map. */
export function isGlobe(options: Pick<CustomRenderMethodInput, 'shaderData'>): boolean {
  return /\bGLOBE\b/.test(options.shaderData.define);
}

/** A vertex shader for the globe: the version line, MapLibre's define and prelude, then `body`. */
export function globeVertex(shaderData: ShaderData, body: string): string {
  return `#version 300 es
${shaderData.define}
${shaderData.vertexShaderPrelude}
${body}`;
}

const f32 = new Float32Array(16);
const f32b = new Float32Array(16);

/**
 * Set the globe prelude's uniforms from MapLibre's projection data.
 * `metresPerUnit` (3D layers): the flat map's matrix takes heights in
 * mercator units, while projectTileFor3D passes metres to both the globe and
 * the flat one it blends into, so the flat matrix is scaled to take metres.
 */
export function setGlobeUniforms(g: WebGL2RenderingContext, loc: Uniforms, data: ProjectionData, metresPerUnit?: number): void {
  f32.set(data.mainMatrix as ArrayLike<number>);
  g.uniformMatrix4fv(loc.u_projection_matrix!, false, f32);
  f32b.set(data.fallbackMatrix as ArrayLike<number>);
  if (metresPerUnit) scaleZ(f32b, 1 / metresPerUnit);
  g.uniformMatrix4fv(loc.u_projection_fallback_matrix!, false, f32b);
  g.uniform4f(loc.u_projection_tile_mercator_coords!, ...data.tileMercatorCoords);
  g.uniform4f(loc.u_projection_clipping_plane!, ...data.clippingPlane);
  g.uniform1f(loc.u_projection_transition!, data.projectionTransition);
}

/** Scale a column-major 4 × 4 matrix's z input in place (its third column). */
export function scaleZ(m: Float32Array | Float64Array, k: number): void {
  for (let i = 8; i < 12; i++) m[i] = m[i]! * k;
}

/** Metres per mercator unit at a latitude (the scale MapLibre's flat matrix uses for heights at the view's middle). */
export const metresPerUnitAt = (lat: number): number => EQUATOR_M * Math.cos((lat * Math.PI) / 180);

/** The point on the unit sphere under a Web Mercator position, as MapLibre's projectToSphere. */
export function mercatorToSphere(x: number, y: number, out: Float64Array | number[]): void {
  const sx = x * Math.PI * 2 + Math.PI;
  const t = Math.exp(Math.PI - y * Math.PI * 2);
  const t2 = t * t;
  const sinY = (t2 - 1) / (t2 + 1);
  const cosY = (2 * t) / (t2 + 1);
  out[0] = Math.sin(sx) * cosY;
  out[1] = sinY;
  out[2] = Math.cos(sx) * cosY;
}

const sphere = new Float64Array(3);

/**
 * On the CPU, as projectTileFor3D: clip space (x, y, w) of a mercator
 * position `metres` above the sphere, written into `out`. `fallback` is the
 * flat matrix already scaled to take metres.
 */
export function projectFor3D(main: ArrayLike<number>, fallback: ArrayLike<number>, transition: number, x: number, y: number, metres: number, out: Float64Array): void {
  mercatorToSphere(x, y, sphere);
  const k = 1 + metres / GLOBE_RADIUS;
  const px = sphere[0]! * k, py = sphere[1]! * k, pz = sphere[2]! * k;
  const m = main;
  let cx = m[0]! * px + m[4]! * py + m[8]! * pz + m[12]!;
  let cy = m[1]! * px + m[5]! * py + m[9]! * pz + m[13]!;
  let cw = m[3]! * px + m[7]! * py + m[11]! * pz + m[15]!;
  if (transition <= 0.999) {
    const f = fallback;
    const fx = f[0]! * x + f[4]! * y + f[8]! * metres + f[12]!;
    const fy = f[1]! * x + f[5]! * y + f[9]! * metres + f[13]!;
    const fw = f[3]! * x + f[7]! * y + f[11]! * metres + f[15]!;
    cx = fx + (cx - fx) * transition;
    cy = fy + (cy - fy) * transition;
    cw = fw + (cw - fw) * transition;
  }
  out[0] = cx; out[1] = cy; out[2] = cw;
}

/** The positions (0..1 each way) and triangles of an n × n grid of cells. */
export function gridMesh(n: number): { positions: Float32Array; indices: Uint16Array } {
  const positions = new Float32Array((n + 1) * (n + 1) * 2);
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const o = (j * (n + 1) + i) * 2;
    positions[o] = i / n;
    positions[o + 1] = j / n;
  }
  const indices = new Uint16Array(n * n * 6);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1, o = (j * n + i) * 6;
    indices[o] = a; indices[o + 1] = b; indices[o + 2] = c;
    indices[o + 3] = c; indices[o + 4] = b; indices[o + 5] = d;
  }
  return { positions, indices };
}

/**
 * A grid of n × n cells over 0..1 each way, in its own vertex array
 * (attribute location 0, `a_grid`). A globe vertex shader stretches it over
 * the box it draws (a uniform), so one grid serves every box and nothing is
 * uploaded per frame.
 */
export class GlobeGrid {
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private ibo: WebGLBuffer | null = null;
  private count = 0;

  constructor(private readonly n = 64) {}

  private build(g: WebGL2RenderingContext): void {
    const { positions, indices } = gridMesh(this.n);
    this.vao = g.createVertexArray();
    g.bindVertexArray(this.vao);
    this.vbo = g.createBuffer();
    g.bindBuffer(g.ARRAY_BUFFER, this.vbo);
    g.bufferData(g.ARRAY_BUFFER, positions, g.STATIC_DRAW);
    g.enableVertexAttribArray(0);
    g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    this.ibo = g.createBuffer();
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, this.ibo);
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, indices, g.STATIC_DRAW);
    g.bindVertexArray(null);
    this.count = indices.length;
  }

  /** Draw the grid with the program in use (built on first use). */
  draw(g: WebGL2RenderingContext): void {
    if (!this.vao) this.build(g);
    g.bindVertexArray(this.vao);
    g.drawElements(g.TRIANGLES, this.count, g.UNSIGNED_SHORT, 0);
    g.bindVertexArray(null);
  }

  dispose(g: WebGL2RenderingContext | null): void {
    if (g) {
      if (this.vao) g.deleteVertexArray(this.vao);
      if (this.vbo) g.deleteBuffer(this.vbo);
      if (this.ibo) g.deleteBuffer(this.ibo);
    }
    this.vao = this.vbo = this.ibo = null;
  }
}

/**
 * Programs built from MapLibre's prelude, one per shader variant (its
 * variantName changes whenever the prelude does), so a layer compiles its
 * globe program once.
 */
export class VariantPrograms<P> {
  private programs = new Map<string, P>();
  constructor(private readonly build: (shaderData: ShaderData) => P, private readonly free: (p: P) => void) {}
  get(shaderData: ShaderData): P {
    let p = this.programs.get(shaderData.variantName);
    if (!p) { p = this.build(shaderData); this.programs.set(shaderData.variantName, p); }
    return p;
  }
  dispose(): void {
    for (const p of this.programs.values()) this.free(p);
    this.programs.clear();
  }
}
