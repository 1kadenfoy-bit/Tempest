// What the two terrain layers (temperature, wind) share: a weather variable
// worked out per pixel at the ground from the profiles of a coarse lattice of
// nodes, over the view's elevation mosaic.
//
// For each pixel the shader blends the four surrounding nodes' PROFILES (never
// finished values), reads the profile at the pixel's ground height, and
// colours the result from a lookup strip. Changing hours blends the two hours'
// profiles over a fifth of a second; readouts use the real hours. Each layer
// adds its own fragment shader's main() and one on/off choice (feels-like,
// gusts).
import type { CustomLayerInterface, CustomRenderMethodInput, CustomTerrainRenderInput, Map as MapLibreMap } from 'maplibre-gl';
import { DrapeRevision, tileMatrix } from './terrain-drape';
import { GLSL_LON_LAT, bindTexture, blendOver, buildProgram, drawBox, floatTexture, stripTexture, toMercX, toMercY, type RGBA, type Uniforms } from '../webgl';

export interface ElevationMosaic {
  /** Web Mercator 0..1 box: west x, north y, east x, south y. */
  merc: [number, number, number, number];
  width: number;
  height: number;
  /** Rows north to south, metres. */
  data: Float32Array;
  key: string;
}

/** Node longitudes and latitudes, ascending and evenly spaced; per node (row-major, lat then lon), levels + 1 texels. */
export interface Lattice {
  lons: number[];
  lats: number[];
  levels: number;
  data: Float32Array;
}

export interface ProfileStyle {
  strip: RGBA[];
  min: number;
  max: number;
  opacity: number;
}

type Texel = 'float' | 'vec2' | 'vec4';
const swizzle = (t: Texel) => (t === 'float' ? '.r' : t === 'vec2' ? '.rg' : '');

/**
 * The start of a terrain layer's fragment shader: its inputs, then
 * dem(merc) (the mosaic, bilinear), level(k, n, w) (one profile texel blended
 * between four nodes and two hours), latticeCell(merc, n, w) (the four nodes
 * around a pixel, false outside the lattice) and colour(value).
 */
export function profileShader(levels: number, dem: Texel, profile: Texel): string {
  const d = swizzle(dem), p = swizzle(profile);
  return `#version 300 es
precision highp float;
#define NL ${levels}
in vec2 v_merc;
uniform highp sampler2D u_dem;
uniform highp sampler2D u_profA;
uniform highp sampler2D u_profB;
uniform sampler2D u_strip;
uniform vec4 u_demBox;
uniform vec2 u_demSize;
uniform vec4 u_lattice; // lon0, lat0, dlon, dlat
uniform vec2 u_nodes;   // nlon, nlat
uniform float u_t;
uniform vec2 u_range;
uniform float u_opacity;
out vec4 fragColor;
${GLSL_LON_LAT}

${dem} dem(vec2 merc) {
  vec2 uv = (merc - u_demBox.xy) / (u_demBox.zw - u_demBox.xy) * u_demSize - 0.5;
  vec2 f = fract(uv);
  ivec2 i0 = ivec2(floor(uv));
  ivec2 mx = ivec2(u_demSize) - 1;
  ${dem} a = texelFetch(u_dem, clamp(i0, ivec2(0), mx), 0)${d};
  ${dem} b = texelFetch(u_dem, clamp(i0 + ivec2(1, 0), ivec2(0), mx), 0)${d};
  ${dem} c = texelFetch(u_dem, clamp(i0 + ivec2(0, 1), ivec2(0), mx), 0)${d};
  ${dem} d = texelFetch(u_dem, clamp(i0 + ivec2(1, 1), ivec2(0), mx), 0)${d};
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// One texel of the profile, blended between the four nodes and the two hours.
${profile} level(int k, ivec4 n, vec2 w) {
  ${profile} a = mix(mix(texelFetch(u_profA, ivec2(k, n.x), 0)${p}, texelFetch(u_profA, ivec2(k, n.y), 0)${p}, w.x),
               mix(texelFetch(u_profA, ivec2(k, n.z), 0)${p}, texelFetch(u_profA, ivec2(k, n.w), 0)${p}, w.x), w.y);
  ${profile} b = mix(mix(texelFetch(u_profB, ivec2(k, n.x), 0)${p}, texelFetch(u_profB, ivec2(k, n.y), 0)${p}, w.x),
               mix(texelFetch(u_profB, ivec2(k, n.z), 0)${p}, texelFetch(u_profB, ivec2(k, n.w), 0)${p}, w.x), w.y);
  return mix(a, b, u_t);
}

bool latticeCell(vec2 merc, out ivec4 n, out vec2 w) {
  vec2 ll = lonLat(merc);
  vec2 g = vec2((ll.x - u_lattice.x) / u_lattice.z, (ll.y - u_lattice.y) / u_lattice.w);
  vec2 cells = u_nodes - 1.0;
  if (g.x < 0.0 || g.y < 0.0 || g.x > cells.x || g.y > cells.y) return false;
  vec2 c0 = min(floor(g), cells - 1.0);
  w = clamp(g - c0, 0.0, 1.0);
  int nlon = int(u_nodes.x);
  int i00 = int(c0.y) * nlon + int(c0.x);
  n = ivec4(i00, i00 + 1, i00 + nlon, i00 + nlon + 1);
  return true;
}

vec4 colour(float value) {
  float x = clamp((value - u_range.x) / (u_range.y - u_range.x), 0.0, 1.0);
  vec4 c = texture(u_strip, vec2(x, 0.5));
  float a = c.a * u_opacity;
  return vec4(c.rgb * a, a);
}
`;
}

export interface ProfileLayerSpec {
  /** The whole fragment shader: profileShader(...) and a main(). */
  fragment: string;
  /** The bool uniform the layer's on/off choice sets. */
  choice: string;
  /** Numbers per texel of the mosaic and of the profiles. */
  demChannels: 1 | 2;
  profileChannels: 2 | 4;
  visible: boolean;
}

export abstract class ProfileTerrainLayer<L extends Lattice> implements CustomLayerInterface {
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private buffer: WebGLBuffer | null = null;
  private strip: WebGLTexture | null = null;
  private demTex: WebGLTexture | null = null;
  private dem: ElevationMosaic | null = null;
  private profCur: { lattice: L; tex: WebGLTexture } | null = null;
  private profPrev: { lattice: L; tex: WebGLTexture } | null = null;
  private fadeStart = 0;
  private readonly fadeMs = 200;
  private loc: Uniforms = {};
  private drape = new DrapeRevision();
  private _visible: boolean;
  private _choice = false;
  get visible(): boolean { return this._visible; }
  set visible(v: boolean) { if (v !== this._visible) { this._visible = v; this.drape.changed(this.map); } }
  protected get choice(): boolean { return this._choice; }
  protected set choice(v: boolean) { if (v !== this._choice) { this._choice = v; this.drape.changed(this.map); } }

  constructor(readonly id: string, private style: ProfileStyle, private spec: ProfileLayerSpec) {
    this._visible = spec.visible;
  }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    const g = gl as WebGL2RenderingContext;
    this.gl = g;
    ({ program: this.program, loc: this.loc } = buildProgram(g, this.spec.fragment,
      ['u_dem', 'u_profA', 'u_profB', 'u_strip', 'u_demBox', 'u_demSize', 'u_lattice', 'u_nodes', 'u_t', 'u_range', 'u_opacity', this.spec.choice]));
    this.buffer = g.createBuffer();
    this.strip = stripTexture(g, this.strip, [this.style.strip]);
    this.uploadDem();
  }

  onRemove(): void {
    const g = this.gl;
    if (!g) return;
    for (const t of [this.demTex, this.strip, this.profCur?.tex, this.profPrev?.tex]) if (t) g.deleteTexture(t);
    if (this.buffer) g.deleteBuffer(this.buffer);
    if (this.program) g.deleteProgram(this.program);
    this.demTex = this.strip = null;
    this.profCur = this.profPrev = null;
    this.gl = null;
  }

  get elevationKey(): string | null { return this.dem?.key ?? null; }

  /** Keep the elevation mosaic (demChannels numbers per texel) and upload it. */
  protected storeDem(m: ElevationMosaic): void {
    this.dem = m;
    this.uploadDem();
  }

  private uploadDem(): void {
    const g = this.gl, m = this.dem;
    if (!g || !m) return;
    this.demTex = floatTexture(g, this.demTex, this.spec.demChannels, m.width, m.height, m.data);
    this.drape.changed(this.map);
  }

  /** Show these profiles; the previous ones blend into them when the lattice is the same. */
  setProfiles(l: L | null): void {
    const g = this.gl;
    if (!g) return;
    if (this.profPrev) g.deleteTexture(this.profPrev.tex);
    this.profPrev = null;
    if (!l) {
      if (this.profCur) g.deleteTexture(this.profCur.tex);
      this.profCur = null;
      this.drape.changed(this.map);
      return;
    }
    const tex = floatTexture(g, null, this.spec.profileChannels, l.levels + 1, l.lons.length * l.lats.length, l.data);
    const same = this.profCur && this.profCur.lattice.lons.join() === l.lons.join() && this.profCur.lattice.lats.join() === l.lats.join();
    if (same) this.profPrev = this.profCur;
    else if (this.profCur) g.deleteTexture(this.profCur.tex);
    this.profCur = { lattice: l, tex };
    this.fadeStart = performance.now();
    this.drape.changed(this.map);
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    this.draw(gl as WebGL2RenderingContext, options.defaultProjectionData.mainMatrix as unknown as Float32Array, true);
  }

  /**
   * With 3D terrain: the same picture into one terrain tile, which MapLibre
   * drapes over the terrain. No cross-fade here: MapLibre redraws changed
   * tiles a few per frame, so a fade would cost a full redraw of every tile
   * per frame and still arrive unevenly. Steps change at once instead.
   */
  renderToTerrainTile(gl: WebGL2RenderingContext, input: CustomTerrainRenderInput): void {
    this.draw(gl, tileMatrix(input.tileID), false);
  }

  get terrainTileRevision(): number { return this.drape.value; }

  private draw(g: WebGL2RenderingContext, matrix: Float32Array, fade: boolean): void {
    const cur = this.profCur;
    if (!this.visible || !this.program || !cur || !this.demTex || !this.dem) return;
    const t = fade ? Math.min(1, (performance.now() - this.fadeStart) / this.fadeMs) : 1;
    const prev = t < 1 ? this.profPrev : null;
    const l = cur.lattice;
    const loc = this.loc;
    g.useProgram(this.program);
    g.uniformMatrix4fv(loc.u_matrix!, false, matrix);
    g.uniform4f(loc.u_demBox!, ...this.dem.merc);
    g.uniform2f(loc.u_demSize!, this.dem.width, this.dem.height);
    g.uniform4f(loc.u_lattice!, l.lons[0]!, l.lats[0]!, l.lons[1]! - l.lons[0]!, l.lats[1]! - l.lats[0]!);
    g.uniform2f(loc.u_nodes!, l.lons.length, l.lats.length);
    // Blend from the previous hour (A) to the current (B).
    g.uniform1f(loc.u_t!, prev ? t : 1);
    g.uniform2f(loc.u_range!, this.style.min, this.style.max);
    g.uniform1f(loc.u_opacity!, this.style.opacity);
    g.uniform1i(loc[this.spec.choice]!, this.choice ? 1 : 0);
    bindTexture(g, 0, this.demTex, loc.u_dem);
    bindTexture(g, 1, prev ? prev.tex : cur.tex, loc.u_profA);
    bindTexture(g, 2, cur.tex, loc.u_profB);
    bindTexture(g, 3, this.strip, loc.u_strip);
    blendOver(g);
    // Draw over the mosaic's box, clipped to the lattice in the shader.
    const [mx0, my0, mx1, my1] = this.dem.merc;
    const x0 = Math.max(mx0, toMercX(l.lons[0]!)), x1 = Math.min(mx1, toMercX(l.lons[l.lons.length - 1]!));
    const y0 = Math.max(my0, toMercY(l.lats[l.lats.length - 1]!)), y1 = Math.min(my1, toMercY(l.lats[0]!));
    if (x1 <= x0 || y1 <= y0) return;
    drawBox(g, this.program, this.buffer, x0, y0, x1, y1);
    if (t < 1) this.drape.changed(this.map);
  }
}
