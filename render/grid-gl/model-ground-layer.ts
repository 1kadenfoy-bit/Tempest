// Temperature or wind on the model's own ground (Dec 4, globe task 8; Kaden:
// below zoom 4, the globe zoomed out, "the model's own 2 m values"). The node
// profiles of the terrain layers would be thousands of kilometres apart there,
// so this layer draws the model's own 2 m temperature or 10 m wind instead,
// from the map files, on the coarse grid of the rain colours (each cell the
// mean of the model's cells inside it; core/geo/grid-request.ts).
//
// Each cell is coloured as it is: finished values are never blended between
// cells (the rule "interpolate profiles, never finished temperatures").
// Changing hours blends the two hours' values over a fifth of a second, for
// the picture only. The colours come from the same lookup strips as the
// terrain layers, and feels-like and gusts use the same formulas.
import type { CustomLayerInterface, CustomRenderMethodInput, CustomTerrainRenderInput, Map as MapLibreMap } from 'maplibre-gl';
import { DrapeRevision, sameNumbers, tileMatrix } from './terrain-drape';
import { GridSurface, frameTarget, type DrawTarget } from './surface';
import type { ProfileStyle } from './profile-terrain-layer';
import { GLSL_LON_LAT, bindTexture, blendOver, floatTexture, stripTexture, toMercX, toMercY } from '../webgl';
import { GLSL_MASK, MASK_UNIFORMS, MaskTexture, type MaskData } from './source-mask';

export interface GroundField {
  /** Identifies the grid's box and spacing, so steps on the same grid can blend. */
  gridKey: string;
  /** West, south, east, north (degrees; west may run past -180 where the screen shows it so). */
  bbox: [number, number, number, number];
  nx: number;
  ny: number;
  /**
   * nx * ny cells of four numbers, rows south to north. Temperature: [2 m
   * temperature °C, 10 m wind km/h, dew point °C, 0]. Wind: [10 m speed km/h,
   * 10 m gust km/h, 0, 0].
   */
  data: Float32Array;
  /** The field's source in the layer's mask: drawn only where the mask names it (Dec 5, model borders). Absent: everywhere. */
  maskIndex?: number;
}

export type GroundKind = 'temperature' | 'wind';

const main: Record<GroundKind, string> = {
  temperature: `
  float temp = v.x;
  if (u_choice) {
    // ECCC wind chill or humidex, as the terrain layer and the readout (core/temperature/feels-like.ts).
    if (temp <= 0.0 && v.y >= 5.0) {
      float v16 = pow(v.y, 0.16);
      temp = 13.12 + 0.6215 * temp - 11.37 * v16 + 0.3965 * temp * v16;
    } else if (temp >= 20.0) {
      float e = 6.11 * exp(5417.753 * (1.0 / 273.16 - 1.0 / (273.15 + v.z)));
      float hx = temp + 0.5555 * (e - 10.0);
      if (hx >= 25.0 && hx - temp >= 1.0) temp = hx;
    }
  }
  fragColor = colour(temp);`,
  wind: `
  float speed = v.x;
  if (u_choice) {
    // As the terrain layer (core/wind/wind.ts gustAt), at the 10 m wind itself.
    float factor = clamp(v.y / max(v.x, 5.0), 1.0, 1.5);
    speed = max(speed * factor, speed + (v.y - v.x));
  }
  fragColor = colour(speed);`,
};

const fragment = (kind: GroundKind) => `#version 300 es
precision highp float;
in vec2 v_merc;
uniform highp sampler2D u_cur;
uniform highp sampler2D u_prev;
uniform sampler2D u_strip;
uniform float u_t;
uniform bool u_hasPrev;
uniform vec4 u_bbox;
uniform vec2 u_size;
uniform vec2 u_range;
uniform float u_opacity;
uniform bool u_choice;
out vec4 fragColor;
${GLSL_LON_LAT}
${GLSL_MASK}

vec4 colour(float value) {
  float x = clamp((value - u_range.x) / (u_range.y - u_range.x), 0.0, 1.0);
  vec4 c = texture(u_strip, vec2(x, 0.5));
  float a = c.a * u_opacity;
  return vec4(c.rgb * a, a);
}

void main() {
  // Each source draws only its own pixels (a hard edge between models).
  if (!ownPixel(v_merc)) discard;
  vec2 ll = lonLat(v_merc);
  vec2 uv = vec2((ll.x - u_bbox.x) / (u_bbox.z - u_bbox.x), (ll.y - u_bbox.y) / (u_bbox.w - u_bbox.y)) * u_size;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x >= u_size.x || uv.y >= u_size.y) discard;
  // The cell the pixel is in: its own value, never a blend with its neighbours.
  ivec2 cell = ivec2(floor(uv));
  vec4 v = texelFetch(u_cur, cell, 0);
  if (u_hasPrev) v = mix(texelFetch(u_prev, cell, 0), v, u_t);
  if (v.x != v.x) discard; // no value (off the model's area)
  ${main[kind]}
}`;

const UNIFORMS = ['u_cur', 'u_prev', 'u_strip', 'u_t', 'u_hasPrev', 'u_bbox', 'u_size', 'u_range', 'u_opacity', 'u_choice', ...MASK_UNIFORMS];

const sameField = (a: GroundField, b: GroundField): boolean => a.gridKey === b.gridKey && a.maskIndex === b.maskIndex && a.nx === b.nx && a.ny === b.ny && sameNumbers(a.bbox, b.bbox) && sameNumbers(a.data, b.data);

interface GpuField { field: GroundField; tex: WebGLTexture }

export class ModelGroundLayer implements CustomLayerInterface {
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private surface: GridSurface;
  private strip: WebGLTexture | null = null;
  private current: GpuField[] = [];
  private previous: GpuField[] = [];
  private fadeStart = 0;
  private readonly fadeMs = 200;
  private drape = new DrapeRevision();
  private _choice = false;
  private mask = new MaskTexture();

  constructor(readonly id: string, private style: ProfileStyle, kind: GroundKind) {
    this.surface = new GridSurface(fragment(kind), UNIFORMS);
  }

  /** Feels-like (temperature) or gusts (wind). */
  get choice(): boolean { return this._choice; }
  set choice(v: boolean) {
    if (v === this._choice) return;
    this._choice = v;
    this.drape.changed(this.map, this.current.length > 0);
  }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    const g = gl as WebGL2RenderingContext;
    this.gl = g;
    // Nothing drawn before is on this drawing surface.
    this.current = [];
    this.previous = [];
    this.surface.onAdd(g);
    this.strip = stripTexture(g, this.strip, [this.style.strip]);
  }

  onRemove(): void {
    const g = this.gl;
    if (!g) return;
    for (const f of [...this.current, ...this.previous]) g.deleteTexture(f.tex);
    if (this.strip) g.deleteTexture(this.strip);
    this.mask.dispose(g);
    this.surface.dispose();
    this.current = [];
    this.previous = [];
  }

  /** Whether any field is shown. */
  get showing(): boolean { return this.current.length > 0; }
  /** The boxes shown, where the screen shows them (for tests: two pieces across the 180° line). */
  get boxes(): [number, number, number, number][] { return this.current.map((f) => f.field.bbox); }

  /**
   * Show these fields (an empty list clears); the previous ones on the same
   * grid fade out under them. `mask`: which source each square shows, for
   * fields with a `maskIndex`.
   */
  setFields(fields: GroundField[], mask: MaskData | null = null): void {
    const g = this.gl;
    if (!g) return;
    // The map asks again while it moves; the same weather once more is no change.
    if (fields.length === this.current.length && this.mask.same(mask) && fields.every((f, i) => sameField(f, this.current[i]!.field))) return;
    this.mask.set(mask);
    if (!fields.length && !this.current.length) return;
    for (const f of this.previous) g.deleteTexture(f.tex);
    this.previous = fields.length ? this.current : [];
    if (!fields.length) for (const f of this.current) g.deleteTexture(f.tex);
    this.current = fields.map((field) => ({ field, tex: floatTexture(g, null, 4, field.nx, field.ny, field.data) }));
    this.fadeStart = performance.now();
    this.drape.changed(this.map, this.current.length > 0);
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    this.draw(gl as WebGL2RenderingContext, frameTarget(options), true);
  }

  /** With 3D terrain: the same picture into one terrain tile; no cross-fade (as the rain layer). */
  renderToTerrainTile(gl: WebGL2RenderingContext, input: CustomTerrainRenderInput): void {
    this.draw(gl, { matrix: tileMatrix(input.tileID) }, false);
  }

  get terrainTileRevision(): number { return this.drape.value; }

  private draw(g: WebGL2RenderingContext, target: DrawTarget, fade: boolean): void {
    if (!this.surface.ready || !this.current.length) return;
    const t = fade ? Math.min(1, (performance.now() - this.fadeStart) / this.fadeMs) : 1;
    const loc = this.surface.begin(g, target);
    g.uniform2f(loc.u_range!, this.style.min, this.style.max);
    g.uniform1f(loc.u_opacity!, this.style.opacity);
    g.uniform1f(loc.u_t!, t);
    g.uniform1i(loc.u_choice!, this._choice ? 1 : 0);
    bindTexture(g, 2, this.strip, loc.u_strip);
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
