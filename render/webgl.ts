// WebGL 2 pieces the map's own layers share (render/grid-gl, render/effects):
// building programs, and for the grid layers one vertex shader that places
// Web Mercator 0..1 positions, number textures read with texelFetch, colour
// lookup strips, and drawing one box of the map.
import type { CustomRenderMethodInput } from 'maplibre-gl';
import type { RGBA } from '../core/color/ramp';
import { GLOBE_UNIFORMS, globeVertex } from './globe';
import { stopwatch } from '../core/perf/stopwatch';

export type { RGBA };

/** Passes each corner's Web Mercator position to the fragment shader as v_merc. */
const VERT = `#version 300 es
in vec2 a_pos;
uniform mat4 u_matrix;
out vec2 v_merc;
void main() {
  v_merc = a_pos;
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}`;

/** GLSL: longitude and latitude (degrees) of a Web Mercator 0..1 position. */
export const GLSL_LON_LAT = `
vec2 lonLat(vec2 merc) {
  return vec2(merc.x * 360.0 - 180.0, degrees(atan(sinh(3.14159265358979 * (1.0 - 2.0 * merc.y)))));
}`;

export const toMercX = (lon: number) => (lon + 180) / 360;
export const toMercY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / Math.PI) / 2;
};

export type Uniforms = Record<string, WebGLUniformLocation | null>;

/** Compile and link a program and look up its uniforms. `name` starts any error message. */
export function linkProgram(g: WebGL2RenderingContext, vertex: string, fragment: string, uniforms: readonly string[], name?: string): { program: WebGLProgram; loc: Uniforms } {
  const prefix = name ? `${name} ` : '';
  const compile = (type: number, src: string) => {
    const sh = g.createShader(type)!;
    g.shaderSource(sh, src);
    g.compileShader(sh);
    if (!g.getShaderParameter(sh, g.COMPILE_STATUS)) throw new Error(`${prefix}shader: ${g.getShaderInfoLog(sh)}`);
    return sh;
  };
  const program = g.createProgram()!;
  g.attachShader(program, compile(g.VERTEX_SHADER, vertex));
  g.attachShader(program, compile(g.FRAGMENT_SHADER, fragment));
  g.linkProgram(program);
  if (!g.getProgramParameter(program, g.LINK_STATUS)) throw new Error(`${prefix}program: ${g.getProgramInfoLog(program)}`);
  const loc: Uniforms = {};
  for (const u of uniforms) loc[u] = g.getUniformLocation(program, u);
  return { program, loc };
}

/** A grid layer's program: the shared vertex shader with a fragment shader. */
export function buildProgram(g: WebGL2RenderingContext, fragment: string, uniforms: readonly string[]): { program: WebGLProgram; loc: Uniforms } {
  return linkProgram(g, VERT, fragment, ['u_matrix', ...uniforms]);
}

/**
 * The globe's vertex shader for the grid layers: a grid of cells (a_grid,
 * 0..1) stretched over the box u_box (Web Mercator: west x, north y, east x,
 * south y), placed by MapLibre's projectTile. Passes v_merc as VERT does, so
 * the same fragment shaders serve the flat map and the globe.
 */
const GLOBE_BODY = `layout(location = 0) in vec2 a_grid;
uniform vec4 u_box;
out vec2 v_merc;
void main() {
  v_merc = mix(u_box.xy, u_box.zw, a_grid);
  gl_Position = projectTile(v_merc);
}`;

/** A grid layer's program for the globe: MapLibre's prelude, the grid vertex shader, and the layer's fragment shader. */
export function buildGlobeProgram(g: WebGL2RenderingContext, shaderData: CustomRenderMethodInput['shaderData'], fragment: string, uniforms: readonly string[]): { program: WebGLProgram; loc: Uniforms } {
  return linkProgram(g, globeVertex(shaderData, GLOBE_BODY), fragment, [...GLOBE_UNIFORMS, 'u_box', ...uniforms], 'globe');
}

function clampToEdge(g: WebGL2RenderingContext, filter: number): void {
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, filter);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, filter);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
}

/**
 * Upload numbers (1, 2 or 4 per texel, 32-bit float) into a texture, made
 * when `tex` is null. Nearest filtering: the shaders blend by hand, so it
 * works without float-texture filtering.
 */
export function floatTexture(g: WebGL2RenderingContext, tex: WebGLTexture | null, channels: 1 | 2 | 4, width: number, height: number, data: Float32Array): WebGLTexture {
  const t = tex ?? g.createTexture()!;
  const [internal, format] = channels === 1 ? [g.R32F, g.RED] : channels === 2 ? [g.RG32F, g.RG] : [g.RGBA32F, g.RGBA];
  g.bindTexture(g.TEXTURE_2D, t);
  g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
  const t0 = stopwatch.start();
  g.texImage2D(g.TEXTURE_2D, 0, internal, width, height, 0, format, g.FLOAT, data);
  stopwatch.stop('Weather to the graphics chip', t0);
  clampToEdge(g, g.NEAREST);
  return t;
}

/** Upload one byte a texel (0 to 1 in the shader), blended between texels, into a texture, made when `tex` is null. */
export function byteTexture(g: WebGL2RenderingContext, tex: WebGLTexture | null, width: number, height: number, data: Uint8Array): WebGLTexture {
  const t = tex ?? g.createTexture()!;
  g.bindTexture(g.TEXTURE_2D, t);
  g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
  g.texImage2D(g.TEXTURE_2D, 0, g.R8, width, height, 0, g.RED, g.UNSIGNED_BYTE, data);
  clampToEdge(g, g.LINEAR);
  return t;
}

/** Upload colour lookup strips (rows of the same length, alpha 0..1), one texture row each, made when `tex` is null. */
export function stripTexture(g: WebGL2RenderingContext, tex: WebGLTexture | null, rows: readonly RGBA[][]): WebGLTexture {
  const w = rows[0]!.length;
  const bytes = new Uint8Array(w * rows.length * 4);
  rows.forEach((row, r) => row.forEach((c, i) => {
    const o = (r * w + i) * 4;
    bytes[o] = c[0]; bytes[o + 1] = c[1]; bytes[o + 2] = c[2]; bytes[o + 3] = Math.round(c[3] * 255);
  }));
  const t = tex ?? g.createTexture()!;
  g.bindTexture(g.TEXTURE_2D, t);
  g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, rows.length, 0, g.RGBA, g.UNSIGNED_BYTE, bytes);
  clampToEdge(g, g.LINEAR);
  return t;
}

/** Bind a texture to a unit and point a sampler uniform at it. */
export function bindTexture(g: WebGL2RenderingContext, unit: number, tex: WebGLTexture | null, sampler: WebGLUniformLocation | null | undefined): void {
  g.activeTexture(g.TEXTURE0 + unit);
  g.bindTexture(g.TEXTURE_2D, tex);
  g.uniform1i(sampler!, unit);
}

/** Premultiplied colour over the map, with nothing hidden by depth or stencil. */
export function blendOver(g: WebGL2RenderingContext): void {
  g.enable(g.BLEND);
  g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
  g.disable(g.DEPTH_TEST);
  g.disable(g.STENCIL_TEST);
}

/** Draw one Web Mercator box (x0, y0 north-west; x1, y1 south-east) with the program in use. */
export function drawBox(g: WebGL2RenderingContext, program: WebGLProgram, buffer: WebGLBuffer | null, x0: number, y0: number, x1: number, y1: number): void {
  g.bindBuffer(g.ARRAY_BUFFER, buffer);
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1]), g.STREAM_DRAW);
  const aPos = g.getAttribLocation(program, 'a_pos');
  g.enableVertexAttribArray(aPos);
  g.vertexAttribPointer(aPos, 2, g.FLOAT, false, 0, 0);
  g.drawArrays(g.TRIANGLES, 0, 6);
}
