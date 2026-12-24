// Which source each pixel shows (Dec 5, model borders): a small texture over
// the view holding one number per square, the index of the source drawn
// there (255: none, the grey map shows). Every grid layer draws each source in
// its own pass and keeps only the pixels whose square names that source, so
// the edge between two sources is hard: no pixel blends two models. Made on
// the device from the coverage outlines (core/sources/plan.ts); never colour.
import { bindTexture, floatTexture } from '../webgl';
import { sameNumbers } from './terrain-drape';

/** One number per square: Web Mercator box (west x, north y, east x, south y), rows north to south. */
export interface MaskData {
  merc: [number, number, number, number];
  width: number;
  height: number;
  data: Uint8Array;
}

/** The shader's test: true when the pixel's square belongs to the pass's source (or no mask is set). */
export const GLSL_MASK = `
uniform highp sampler2D u_mask;
uniform vec4 u_maskBox;
uniform vec2 u_maskSize;
uniform float u_maskIndex; // -1: draw everywhere
bool ownPixel(vec2 merc) {
  if (u_maskIndex < 0.0) return true;
  vec2 uv = (merc - u_maskBox.xy) / (u_maskBox.zw - u_maskBox.xy);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return false;
  ivec2 i = clamp(ivec2(floor(uv * u_maskSize)), ivec2(0), ivec2(u_maskSize) - 1);
  return abs(texelFetch(u_mask, i, 0).r - u_maskIndex) < 0.5;
}
`;

export const MASK_UNIFORMS = ['u_mask', 'u_maskBox', 'u_maskSize', 'u_maskIndex'];

/** The mask on the GPU: uploaded when it changes, bound for each pass. */
export class MaskTexture {
  private tex: WebGLTexture | null = null;
  private mask: MaskData | null = null;
  private uploaded: MaskData | null = null;

  set(m: MaskData | null): void { this.mask = m; }
  get(): MaskData | null { return this.mask; }
  /** Whether this mask names the same sources in the same places as the one set. */
  same(m: MaskData | null): boolean {
    const a = this.mask;
    return a === m || (!!a && !!m && a.width === m.width && a.height === m.height && sameNumbers(a.merc, m.merc) && sameNumbers(a.data, m.data));
  }

  /**
   * Bind for a pass. `index`: the pass's source in the mask; -1 draws
   * everywhere (one source fills the view, or no mask is set).
   */
  bind(g: WebGL2RenderingContext, unit: number, loc: Record<string, WebGLUniformLocation | null>, index: number, fallback: WebGLTexture | null): void {
    const m = this.mask;
    if (m && this.uploaded !== m) {
      this.tex = floatTexture(g, this.tex, 1, m.width, m.height, Float32Array.from(m.data));
      this.uploaded = m;
    }
    const on = !!m && !!this.tex && index >= 0;
    bindTexture(g, unit, on ? this.tex : fallback, loc.u_mask ?? null);
    g.uniform1f(loc.u_maskIndex!, on ? index : -1);
    if (on) {
      g.uniform4f(loc.u_maskBox!, ...m.merc);
      g.uniform2f(loc.u_maskSize!, m.width, m.height);
    }
  }

  dispose(g: WebGL2RenderingContext): void {
    if (this.tex) g.deleteTexture(this.tex);
    this.tex = null;
    this.uploaded = null;
  }
}
