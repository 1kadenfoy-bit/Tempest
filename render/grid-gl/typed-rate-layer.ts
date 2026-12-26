// The app's own grid renderer (replaces the starter library's drawing).
//
// A MapLibre custom layer in WebGL 2. Each grid field arrives as two numbers
// per cell: an amount rate, and the part of it of the second kind (for
// precipitation: total and snow water, in mm/h). The shader blends between
// cells (bilinear, done by hand so it works without float-texture filtering),
// works out the share per pixel, and colours from lookup strips: three rows
// (first kind, mixed, second kind) blended by the share. Values reach the GPU
// as numbers; colour is applied on the device. Changing steps cross-fades the
// picture; readouts never see the blend.
import type { CustomLayerInterface, CustomRenderMethodInput, CustomTerrainRenderInput, Map as MapLibreMap } from 'maplibre-gl';
import { DrapeRevision, sameNumbers, tileMatrix } from './terrain-drape';
import { GridSurface, frameTarget, type DrawTarget } from './surface';
import { GLSL_LON_LAT, bindTexture, blendOver, byteTexture, floatTexture, stripTexture, toMercX, toMercY, type RGBA } from '../webgl';
import { GLSL_MASK, MASK_UNIFORMS, MaskTexture, type MaskData } from './source-mask';

export interface DrawField {
  /** Identifies the grid's box and spacing, so steps on the same grid can blend. */
  gridKey: string;
  bbox: [number, number, number, number];
  nx: number;
  ny: number;
  /** nx * ny * 2 values, rows south to north: [rate, part rate, ...]. */
  data: Float32Array;
  /** The field's source in the layer's mask: drawn only where the mask names it (Dec 5, model borders). Absent: everywhere. */
  maskIndex?: number;
}

/** A share field on the terrain: Web Mercator box (west x, north y, east x, south y), rows north to south. */
export interface ShareField { merc: [number, number, number, number]; width: number; height: number; data: Float32Array }

export interface TypedRateStyle {
  /** Three rows of the same length: first kind, mixed, second kind. Alpha 0..1. */
  strips: [RGBA[], RGBA[], RGBA[]];
  /** Rate at the right end of the strips. */
  max: number;
  /** Share of the second kind where mixed starts and where the second kind is full. */
  mixedFrom: number;
  secondFrom: number;
  opacity: number;
  /**
   * The two numbers of a cell are then its value times how much of it is
   * covered, and that cover (0 to 1): colours come from the first strip alone,
   * and where the cover ends the picture fades along a smooth line instead of
   * along the cells' sides.
   */
  covered?: boolean;
}

/** Where a layer may colour (the water, for the tides): 0 to 255 over a Web Mercator box (west x, north y, east x, south y), rows north to south. Nothing outside it. */
export interface ShapeField { merc: [number, number, number, number]; width: number; height: number; data: Uint8Array }

const FRAG = `#version 300 es
precision highp float;
in vec2 v_merc;
uniform highp sampler2D u_cur;
uniform highp sampler2D u_prev;
uniform sampler2D u_strip;
uniform float u_t;
uniform bool u_hasPrev;
uniform vec4 u_bbox;
uniform vec2 u_size;
uniform float u_max;
uniform float u_opacity;
uniform vec2 u_share;
uniform bool u_covered;
uniform highp sampler2D u_shareTex;
uniform bool u_hasShare;
uniform vec4 u_shareBox;
uniform vec2 u_shareSize;
uniform sampler2D u_shapeTex0;
uniform sampler2D u_shapeTex1;
uniform sampler2D u_shapeTex2;
uniform bool u_shaped;
uniform bvec3 u_hasShape;
uniform vec4 u_shapeBox0;
uniform vec4 u_shapeBox1;
uniform vec4 u_shapeBox2;
out vec4 fragColor;
${GLSL_LON_LAT}
${GLSL_MASK}

// The second kind's share from a field on the terrain (wet-bulb at the ground),
// when one covers this pixel; -1 when not.
float shareField(vec2 merc) {
  if (!u_hasShare) return -1.0;
  vec2 uv = (merc - u_shareBox.xy) / (u_shareBox.zw - u_shareBox.xy);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return -1.0;
  vec2 p = uv * u_shareSize - 0.5;
  vec2 f = fract(p);
  ivec2 i0 = ivec2(floor(p));
  ivec2 mx = ivec2(u_shareSize) - 1;
  float a = texelFetch(u_shareTex, clamp(i0, ivec2(0), mx), 0).r;
  float b = texelFetch(u_shareTex, clamp(i0 + ivec2(1, 0), ivec2(0), mx), 0).r;
  float c = texelFetch(u_shareTex, clamp(i0 + ivec2(0, 1), ivec2(0), mx), 0).r;
  float d = texelFetch(u_shareTex, clamp(i0 + ivec2(1, 1), ivec2(0), mx), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Where a place falls in a shape's box, whichever turn round the world the map shows; outside 0 to 1 where it does not.
vec2 inShape(vec2 merc, vec4 box) {
  vec2 d = merc - box.xy;
  return vec2(d.x - floor(d.x), d.y) / (box.zw - box.xy);
}
bool within(vec2 uv) { return uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0; }

// How much of this pixel the layer may colour: the first shape that reaches here says so; all of it without any.
float shapeAt(vec2 merc) {
  if (!u_shaped) return 1.0;
  vec2 a = inShape(merc, u_shapeBox0), b = inShape(merc, u_shapeBox1), c = inShape(merc, u_shapeBox2);
  if (u_hasShape.x && within(a)) return textureLod(u_shapeTex0, a, 0.0).r;
  if (u_hasShape.y && within(b)) return textureLod(u_shapeTex1, b, 0.0).r;
  if (u_hasShape.z && within(c)) return textureLod(u_shapeTex2, c, 0.0).r;
  return 0.0;
}

vec2 bilinear(highp sampler2D tex, vec2 uv) {
  vec2 p = uv - 0.5;
  vec2 f = fract(p);
  ivec2 i0 = ivec2(floor(p));
  ivec2 mx = ivec2(u_size) - 1;
  vec2 a = texelFetch(tex, clamp(i0, ivec2(0), mx), 0).rg;
  vec2 b = texelFetch(tex, clamp(i0 + ivec2(1, 0), ivec2(0), mx), 0).rg;
  vec2 c = texelFetch(tex, clamp(i0 + ivec2(0, 1), ivec2(0), mx), 0).rg;
  vec2 d = texelFetch(tex, clamp(i0 + ivec2(1, 1), ivec2(0), mx), 0).rg;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  // Each source draws only its own pixels (a hard edge between models).
  if (!ownPixel(v_merc)) discard;
  vec2 ll = lonLat(v_merc);
  float lon = ll.x, lat = ll.y;
  vec2 uv = vec2((lon - u_bbox.x) / (u_bbox.z - u_bbox.x), (lat - u_bbox.y) / (u_bbox.w - u_bbox.y)) * u_size;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > u_size.x || uv.y > u_size.y) discard;
  vec2 v = bilinear(u_cur, uv);
  if (u_hasPrev) v = mix(bilinear(u_prev, uv), v, u_t);
  if (u_covered) {
    if (!(v.y > 0.0)) discard;
    vec4 c = texture(u_strip, vec2(clamp(v.x / v.y / u_max, 0.0, 1.0), 1.0 / 6.0));
    float a = c.a * u_opacity * smoothstep(0.2, 0.8, v.y) * shapeAt(v_merc);
    if (a <= 0.0) discard;
    fragColor = vec4(c.rgb * a, a);
    return;
  }
  float rate = v.x;
  if (!(rate > 0.0)) discard;
  float sf = shareField(v_merc);
  float share = sf >= 0.0 ? sf : clamp(v.y / rate, 0.0, 1.0);
  float x = clamp(rate / u_max, 0.0, 1.0);
  vec4 first = texture(u_strip, vec2(x, 1.0 / 6.0));
  vec4 mixed = texture(u_strip, vec2(x, 0.5));
  vec4 second = texture(u_strip, vec2(x, 5.0 / 6.0));
  float wSecond = smoothstep(u_share.x + (u_share.y - u_share.x) * 0.5, u_share.y, share);
  float wFirst = 1.0 - smoothstep(u_share.x, u_share.x + (u_share.y - u_share.x) * 0.5, share);
  float wMixed = max(0.0, 1.0 - wFirst - wSecond);
  vec4 c = first * wFirst + mixed * wMixed + second * wSecond;
  float a = c.a * u_opacity;
  if (a <= 0.0) discard;
  fragColor = vec4(c.rgb * a, a);
}`;

const UNIFORMS = ['u_cur', 'u_prev', 'u_strip', 'u_t', 'u_hasPrev', 'u_bbox', 'u_size', 'u_max', 'u_opacity', 'u_covered', 'u_share', 'u_shareTex', 'u_hasShare', 'u_shareBox', 'u_shareSize', 'u_shaped', 'u_hasShape', 'u_shapeTex0', 'u_shapeTex1', 'u_shapeTex2', 'u_shapeBox0', 'u_shapeBox1', 'u_shapeBox2', ...MASK_UNIFORMS];

const sameField = (a: DrawField, b: DrawField): boolean => a.gridKey === b.gridKey && a.maskIndex === b.maskIndex && a.nx === b.nx && a.ny === b.ny && sameNumbers(a.bbox, b.bbox) && sameNumbers(a.data, b.data);

interface GpuField { field: DrawField; tex: WebGLTexture }

export class TypedRateLayer implements CustomLayerInterface {
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private surface = new GridSurface(FRAG, UNIFORMS);
  private strip: WebGLTexture | null = null;
  private current: GpuField[] = [];
  private previous: GpuField[] = [];
  private fadeStart = 0;
  private readonly fadeMs = 200;
  private drape = new DrapeRevision();
  private mask = new MaskTexture();

  constructor(readonly id: string, private style: TypedRateStyle) {}

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    const g = gl as WebGL2RenderingContext;
    this.gl = g;
    // Nothing drawn before is on this drawing surface.
    this.current = [];
    this.previous = [];
    this.surface.onAdd(g);
    this.uploadStrip();
    this.shapeTex = [0, 1, 2].map((i) => { const f = this.shapes?.[i]; return f ? byteTexture(g, null, f.width, f.height, f.data) : null; });
  }

  onRemove(): void {
    const g = this.gl;
    if (!g) return;
    for (const f of [...this.current, ...this.previous]) g.deleteTexture(f.tex);
    if (this.strip) g.deleteTexture(this.strip);
    if (this.shareTex) g.deleteTexture(this.shareTex);
    this.shareTex = null;
    for (const t of this.shapeTex) if (t) g.deleteTexture(t);
    this.shapeTex = [null, null, null];
    this.mask.dispose(g);
    this.surface.dispose();
    this.current = [];
    this.previous = [];
  }

  private shareTex: WebGLTexture | null = null;
  private shareField: ShareField | null = null;

  /**
   * A field of the second kind's share on the terrain (for precipitation: snow
   * from the wet-bulb at the ground), which replaces the per-cell share where
   * it covers, so the colours follow the same rule as the snow line. Null
   * returns to the model's own split.
   */
  setShare(f: ShareField | null): void {
    const had = this.shareField;
    if (had === f || (had && f && this.shareTex && had.width === f.width && had.height === f.height && sameNumbers(had.merc, f.merc) && sameNumbers(had.data, f.data))) return;
    this.shareField = f;
    const g = this.gl;
    if (!g) return;
    if (!f) { this.drape.changed(this.map, this.current.length > 0); return; }
    this.shareTex = floatTexture(g, this.shareTex, 1, f.width, f.height, f.data);
    this.drape.changed(this.map, this.current.length > 0);
  }

  private shapeTex: (WebGLTexture | null)[] = [null, null, null];
  private shapes: readonly (ShapeField | null)[] | null = null;

  /**
   * Colour only inside these shapes (a layer with `covered` colours), up to
   * three: the finest first, each next one for the places the ones before it do
   * not reach. Null: everywhere.
   */
  setShapes(next: readonly (ShapeField | null)[] | null): void {
    const had = this.shapes;
    if (had === next || (had && next && [0, 1, 2].every((i) => (had[i] ?? null) === (next[i] ?? null)))) return;
    this.shapes = next;
    if (this.gl && next) for (let i = 0; i < 3; i++) { const f = next[i]; if (f && f !== had?.[i]) this.shapeTex[i] = byteTexture(this.gl, this.shapeTex[i]!, f.width, f.height, f.data); }
    this.drape.changed(this.map, this.current.length > 0);
  }

  setStyle(style: TypedRateStyle): void {
    this.style = style;
    this.uploadStrip();
    this.drape.changed(this.map, this.current.length > 0);
  }

  /** The boxes shown, where the screen shows them (for tests: two pieces across the 180° line). */
  get boxes(): [number, number, number, number][] { return this.current.map((f) => f.field.bbox); }

  /**
   * Show these fields; the previous ones on the same grid fade out under them.
   * `mask`: which source each square shows, for fields with a `maskIndex`.
   */
  setFields(fields: DrawField[], mask: MaskData | null = null): void {
    const g = this.gl;
    if (!g) return;
    // The map asks again while it moves; the same weather once more is no change.
    if (fields.length === this.current.length && this.mask.same(mask) && fields.every((f, i) => sameField(f, this.current[i]!.field))) return;
    this.mask.set(mask);
    for (const f of this.previous) g.deleteTexture(f.tex);
    this.previous = this.current;
    this.current = fields.map((field) => ({ field, tex: floatTexture(g, null, 2, field.nx, field.ny, field.data) }));
    this.fadeStart = performance.now();
    this.drape.changed(this.map, this.current.length > 0);
  }

  private uploadStrip(): void {
    if (this.gl) this.strip = stripTexture(this.gl, this.strip, this.style.strips);
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    this.draw(gl as WebGL2RenderingContext, frameTarget(options), true);
  }

  /**
   * With 3D terrain: the same picture into one terrain tile, which MapLibre
   * drapes over the terrain. No cross-fade here: MapLibre redraws changed
   * tiles a few per frame, so a fade would cost a full redraw of every tile
   * per frame and still arrive unevenly. Steps change at once instead.
   */
  renderToTerrainTile(gl: WebGL2RenderingContext, input: CustomTerrainRenderInput): void {
    this.draw(gl, { matrix: tileMatrix(input.tileID) }, false);
  }

  get terrainTileRevision(): number { return this.drape.value; }

  private draw(g: WebGL2RenderingContext, target: DrawTarget, fade: boolean): void {
    if (!this.surface.ready || !this.current.length) return;
    const t = fade ? Math.min(1, (performance.now() - this.fadeStart) / this.fadeMs) : 1;
    const loc = this.surface.begin(g, target);
    g.uniform1f(loc.u_max!, this.style.max);
    g.uniform1i(loc.u_covered!, this.style.covered ? 1 : 0);
    g.uniform1f(loc.u_opacity!, this.style.opacity);
    g.uniform2f(loc.u_share!, this.style.mixedFrom, this.style.secondFrom);
    g.uniform1f(loc.u_t!, t);
    bindTexture(g, 2, this.strip, loc.u_strip);
    const sf = this.shareField;
    g.uniform1i(loc.u_hasShare!, sf && this.shareTex ? 1 : 0);
    bindTexture(g, 3, this.shareTex ?? this.strip, loc.u_shareTex);
    if (sf) {
      g.uniform4f(loc.u_shareBox!, ...sf.merc);
      g.uniform2f(loc.u_shareSize!, sf.width, sf.height);
    }
    const has = [0, 1, 2].map((i) => (this.shapes?.[i] && this.shapeTex[i] ? 1 : 0));
    g.uniform1i(loc.u_shaped!, this.shapes ? 1 : 0);
    g.uniform3i(loc.u_hasShape!, has[0]!, has[1]!, has[2]!);
    for (let i = 0; i < 3; i++) {
      bindTexture(g, 5 + i, this.shapeTex[i] ?? this.strip, loc[`u_shapeTex${i}`]);
      if (has[i]) g.uniform4f(loc[`u_shapeBox${i}`]!, ...this.shapes![i]!.merc);
    }
    blendOver(g);

    for (const cur of this.current) {
      const f = cur.field;
      const prev = t < 1 ? this.previous.find((p) => p.field.gridKey === f.gridKey) : undefined;
      const [w, s, e, n] = f.bbox;
      bindTexture(g, 0, cur.tex, loc.u_cur);
      bindTexture(g, 1, prev ? prev.tex : cur.tex, loc.u_prev);
      g.uniform1i(loc.u_hasPrev!, prev ? 1 : 0);
      g.uniform4f(loc.u_bbox!, w, s, e, n);
      g.uniform2f(loc.u_size!, f.nx, f.ny);
      this.mask.bind(g, 4, loc, f.maskIndex ?? -1, cur.tex);
      this.surface.box(g, toMercX(w), toMercY(n), toMercX(e), toMercY(s));
    }
    if (t < 1) this.drape.changed(this.map, this.current.length > 0);
  }
}
