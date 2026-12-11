// The glow drawn on the graphics chip (Maps rule 23; Performance fix 1, Dec 11).
//
// Until Dec 11 the glow was a 2D canvas over the map: after every frame the
// map's picture was copied into it (an eighth of the size), and the browser
// darkened, sharpened, blurred and saturated it (a CSS filter) and laid it
// over the map with the "screen" blend. The copy made the processor wait for
// the graphics chip every frame: a still frame took 25 to 31 ms on Kaden's
// iPhone, 17 ms with the glow off.
//
// The same steps now run on the graphics chip, on the map's own picture,
// right after MapLibre has drawn it, in the same frame (so it never lags a
// moving map). Nothing comes back to the processor:
//   1. the frame is copied into a texture (on the chip);
//   2. shrunk to an eighth, each small pixel the mean of the 8 × 8 under it,
//      then brightness(0.62) and contrast(2.6), as the CSS filter did;
//   3. blurred (a Gaussian of 9 screen points, outside the map counting as
//      empty, so the glow fades at the edges as the CSS blur did), across then
//      down;
//   4. saturate(1.3), then added with the screen blend at the glow's strength
//      (result = map + strength × glow × (1 − map), CSS's screen blend with
//      opacity).
import { linkProgram, type Uniforms } from '../../render/webgl';

/** The copy is this many times smaller than the map (as before). */
export const SHRINK = 8;
/** The CSS filter it replaces: brightness(0.62) contrast(2.6) blur(9px) saturate(1.3). */
export const BRIGHTNESS = 0.62;
export const CONTRAST = 2.6;
export const BLUR_PX = 9;
export const SATURATE = 1.3;
/** Taps each side of the blur at most (3 sigmas of 9 points at the map's 2× drawing: about 7). */
const MAX_TAPS = 24;

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/** Step 2: the mean of the 8 × 8 pixels under each small pixel (16 taps, each between four), then brightness and contrast. */
const DOWN = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_src;
uniform vec2 u_step;
uniform float u_brightness;
uniform float u_contrast;
out vec4 o;
void main() {
  vec3 sum = vec3(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 d = vec2(float(i) * 2.0 - 3.0, float(j) * 2.0 - 3.0);
    sum += texture(u_src, v_uv + d * u_step).rgb;
  }
  vec3 c = clamp(sum / 16.0 * u_brightness, 0.0, 1.0);
  c = clamp((c - 0.5) * u_contrast + 0.5, 0.0, 1.0);
  o = vec4(c, 1.0);
}`;

/** Step 3: one direction of the Gaussian; outside the picture counts as empty (colour and alpha 0, premultiplied). */
const BLUR = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_src;
uniform vec2 u_dir;
uniform int u_taps;
uniform float u_weights[${MAX_TAPS + 1}];
out vec4 o;
void main() {
  ivec2 size = textureSize(u_src, 0);
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 dir = ivec2(u_dir);
  vec4 sum = texelFetch(u_src, at, 0) * u_weights[0];
  for (int k = 1; k <= ${MAX_TAPS}; k++) {
    if (k > u_taps) break;
    ivec2 a = at + dir * k, b = at - dir * k;
    if (a.x < size.x && a.y < size.y) sum += texelFetch(u_src, a, 0) * u_weights[k];
    if (b.x >= 0 && b.y >= 0) sum += texelFetch(u_src, b, 0) * u_weights[k];
  }
  o = sum;
}`;

/** Step 4: saturate (on the colour, not premultiplied), then the screen blend at the glow's strength (the blend function adds × (1 − map)). */
const COMPOSITE = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_src;
uniform float u_saturate;
uniform float u_strength;
out vec4 o;
void main() {
  vec4 p = texture(u_src, v_uv);
  if (p.a <= 0.0) { o = vec4(0.0); return; }
  vec3 c = p.rgb / p.a;
  float s = u_saturate;
  mat3 m = mat3(
    0.213 + 0.787 * s, 0.213 - 0.213 * s, 0.213 - 0.213 * s,
    0.715 - 0.715 * s, 0.715 + 0.285 * s, 0.715 - 0.715 * s,
    0.072 - 0.072 * s, 0.072 - 0.072 * s, 0.072 + 0.928 * s);
  c = clamp(m * c, 0.0, 1.0);
  o = vec4(c * p.a * u_strength, 0.0);
}`;

/** The Gaussian's weights for a sigma in small pixels: the centre, then each step out (normalised over the whole kernel). */
export function blurWeights(sigma: number): number[] {
  const taps = Math.min(MAX_TAPS, Math.max(1, Math.ceil(3 * sigma)));
  const w = Array.from({ length: taps + 1 }, (_, k) => Math.exp(-(k * k) / (2 * sigma * sigma)));
  const sum = w[0]! + 2 * w.slice(1).reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}

interface Target { tex: WebGLTexture; fb: WebGLFramebuffer }

/** The glow's programs and textures on the map's own WebGL context. */
export class MapGlow {
  private down: { program: WebGLProgram; loc: Uniforms };
  private blur: { program: WebGLProgram; loc: Uniforms };
  private comp: { program: WebGLProgram; loc: Uniforms };
  private vao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private frame: WebGLTexture;
  private frameSize = [0, 0];
  private small: [Target, Target] | null = null;
  private smallSize = [0, 0];
  private weights: { sigma: number; taps: number; values: Float32Array } = { sigma: -1, taps: 0, values: new Float32Array(MAX_TAPS + 1) };

  constructor(private g: WebGL2RenderingContext) {
    this.down = linkProgram(g, VERT, DOWN, ['u_src', 'u_step', 'u_brightness', 'u_contrast'], 'glow (shrink)');
    this.blur = linkProgram(g, VERT, BLUR, ['u_src', 'u_dir', 'u_taps', 'u_weights'], 'glow (blur)');
    this.comp = linkProgram(g, VERT, COMPOSITE, ['u_src', 'u_saturate', 'u_strength'], 'glow (screen)');
    this.vao = g.createVertexArray()!;
    this.buffer = g.createBuffer()!;
    g.bindVertexArray(this.vao);
    g.bindBuffer(g.ARRAY_BUFFER, this.buffer);
    // One triangle over the whole target.
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    for (const p of [this.down, this.blur, this.comp]) {
      const at = g.getAttribLocation(p.program, 'a_pos');
      if (at >= 0) { g.enableVertexAttribArray(at); g.vertexAttribPointer(at, 2, g.FLOAT, false, 0, 0); }
    }
    g.bindVertexArray(null);
    this.frame = this.texture();
  }

  private texture(): WebGLTexture {
    const g = this.g;
    const t = g.createTexture()!;
    g.bindTexture(g.TEXTURE_2D, t);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    return t;
  }

  private sized(width: number, height: number): [Target, Target] {
    const g = this.g;
    if (this.small && this.smallSize[0] === width && this.smallSize[1] === height) return this.small;
    if (!this.small) this.small = [0, 1].map(() => ({ tex: this.texture(), fb: g.createFramebuffer()! })) as [Target, Target];
    for (const t of this.small) {
      g.bindTexture(g.TEXTURE_2D, t.tex);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, width, height, 0, g.RGBA, g.UNSIGNED_BYTE, null);
      g.bindFramebuffer(g.FRAMEBUFFER, t.fb);
      g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t.tex, 0);
    }
    this.smallSize = [width, height];
    return this.small;
  }

  /**
   * Draws the glow over the frame just drawn in the default framebuffer.
   * `strength`: 0 to 1 (bloomStrength); `pixelRatio`: the map's drawing
   * pixels per screen point. Leaves the context's state changed: the caller
   * tells MapLibre (MapGlow is used right after its frame).
   */
  draw(strength: number, pixelRatio: number): void {
    const g = this.g;
    const W = g.drawingBufferWidth, H = g.drawingBufferHeight;
    const w = Math.max(1, Math.round(W / SHRINK)), h = Math.max(1, Math.round(H / SHRINK));
    const [a, b] = this.sized(w, h);
    g.disable(g.BLEND);
    g.disable(g.DEPTH_TEST);
    g.disable(g.STENCIL_TEST);
    g.disable(g.SCISSOR_TEST);
    g.disable(g.CULL_FACE);
    g.colorMask(true, true, true, true);
    g.activeTexture(g.TEXTURE0);
    g.bindSampler(0, null);
    g.bindVertexArray(this.vao);

    // 1. The frame into a texture, on the chip.
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.bindTexture(g.TEXTURE_2D, this.frame);
    if (this.frameSize[0] !== W || this.frameSize[1] !== H) {
      // The frame's own format: a texture with alpha cannot be copied from a frame without it.
      const fmt = g.getContextAttributes()?.alpha === false ? g.RGB : g.RGBA;
      g.texImage2D(g.TEXTURE_2D, 0, fmt, W, H, 0, fmt, g.UNSIGNED_BYTE, null);
      this.frameSize = [W, H];
    }
    g.copyTexSubImage2D(g.TEXTURE_2D, 0, 0, 0, 0, 0, W, H);

    // 2. Shrunk, darkened and sharpened.
    g.bindFramebuffer(g.FRAMEBUFFER, a.fb);
    g.viewport(0, 0, w, h);
    g.useProgram(this.down.program);
    g.uniform1i(this.down.loc.u_src!, 0);
    // Each small pixel covers W / w by H / h of the frame; the taps sit an eighth of that apart.
    g.uniform2f(this.down.loc.u_step!, W / w / SHRINK / W, H / h / SHRINK / H);
    g.uniform1f(this.down.loc.u_brightness!, BRIGHTNESS);
    g.uniform1f(this.down.loc.u_contrast!, CONTRAST);
    g.drawArrays(g.TRIANGLES, 0, 3);

    // 3. Blurred: 9 screen points, in small pixels (the map's frame is pixelRatio pixels a point, the small one SHRINK times fewer).
    const sigma = (BLUR_PX * pixelRatio * w) / W;
    if (Math.abs(sigma - this.weights.sigma) > 1e-6) {
      const wts = blurWeights(sigma);
      this.weights = { sigma, taps: wts.length - 1, values: new Float32Array(MAX_TAPS + 1) };
      this.weights.values.set(wts);
    }
    g.useProgram(this.blur.program);
    g.uniform1i(this.blur.loc.u_src!, 0);
    g.uniform1i(this.blur.loc.u_taps!, this.weights.taps);
    g.uniform1fv(this.blur.loc.u_weights!, this.weights.values);
    g.bindFramebuffer(g.FRAMEBUFFER, b.fb);
    g.bindTexture(g.TEXTURE_2D, a.tex);
    g.uniform2f(this.blur.loc.u_dir!, 1, 0);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.bindFramebuffer(g.FRAMEBUFFER, a.fb);
    g.bindTexture(g.TEXTURE_2D, b.tex);
    g.uniform2f(this.blur.loc.u_dir!, 0, 1);
    g.drawArrays(g.TRIANGLES, 0, 3);

    // 4. Saturated and laid over the frame with the screen blend.
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    g.viewport(0, 0, W, H);
    g.bindTexture(g.TEXTURE_2D, a.tex);
    g.useProgram(this.comp.program);
    g.uniform1i(this.comp.loc.u_src!, 0);
    g.uniform1f(this.comp.loc.u_saturate!, SATURATE);
    g.uniform1f(this.comp.loc.u_strength!, strength);
    g.enable(g.BLEND);
    g.blendEquation(g.FUNC_ADD);
    // colour: glow × (1 − map) + map; alpha: kept.
    g.blendFuncSeparate(g.ONE_MINUS_DST_COLOR, g.ONE, g.ZERO, g.ONE);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.bindVertexArray(null);
  }
}
