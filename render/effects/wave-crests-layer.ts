// The waves seen from a distance (the Waves layer): short curved crests that
// run the way the waves go, as a MapLibre custom layer (Kaden, Dec 26 2026:
// "I like the semi circle wave animations for at a distance"; "have the
// relative size and direction and frequency as the forecast"). A longer
// period draws a longer crest that comes round less often; higher waves are
// drawn stronger. The movement is worked out on the graphics chip, so a frame
// costs the page nothing; hidden or on a page out of sight, no frame is asked for.
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { CREST_FADE, crestLength, crestRun, type Crest } from '../../core/waves/crests';
import { mercX, mercY } from '../../core/geo/mercator';
import { GLOBE_UNIFORMS, VariantPrograms, globeVertex, isGlobe, metresPerUnitAt, scaleZ, setGlobeUniforms } from '../globe';
import { linkProgram, type Uniforms } from '../webgl';
import { FrameTimer, SLOW_MS, motionRests, motionSeconds, type RestingClock } from './frame-timer';

/** Points along a crest. */
const POINTS = 11;
/** Numbers a crest: place (2), height above the sea, way (2), wave height, period, phase, half length, strength left, room to run, the zoom its lattice belongs to. */
const FLOATS = 12;
/** How much faster than life the crests come round: at life's pace the map would seem to stand still. */
const FASTER = 3;
/** How much longer than its forecast length a crest is drawn, and how far it reaches before and behind (points): room for its lines and sparkles. */
const LONGER = 2.3, HALF = 8.8;
/** So much larger, they need more room: this share of them stays away. */
const AWAY = 0.42;

const BODY = `layout(location = 0) in vec2 a_on;      // along the crest -1 to 1, and its side
layout(location = 1) in vec3 a_at;      // from u_origin (mercator), and metres up
layout(location = 2) in vec2 a_way;
layout(location = 3) in vec4 a_sea;     // height (m), period (s), phase, half length (points)
layout(location = 4) in vec3 a_shore;   // strength left and room to run, shares; the zoom its lattice belongs to
uniform float u_zoom;
uniform vec2 u_origin;
uniform float u_px;                     // mercator units a point
uniform float u_up;                     // metres clear of the water
uniform float u_time;
uniform float u_show;
out float v_alpha;
out vec2 v_at;                          // points along the crest and across it, forwards
out float v_s;
out float v_seed;
void main() {
  float h = a_sea.x, t = a_sea.y, len = a_sea.w * ${LONGER.toFixed(1)}, s = a_on.x;
  float life = fract(a_sea.z + u_time * ${FASTER.toFixed(1)} / max(t, 1.5));
  float bend = len * 0.1;
  vec2 side = vec2(-a_way.y, a_way.x);
  vec2 out_ = normalize(a_way * len + side * 2.0 * bend * s);
  v_s = s;
  v_seed = a_sea.z;
  v_at = vec2(len * s, a_on.y * ${HALF.toFixed(1)});
  vec2 p = a_way * ((life - 0.5) * (${crestRun(0).toFixed(1)} + t * ${(crestRun(1) - crestRun(0)).toFixed(2)}) * a_shore.y + bend * (1.0 - s * s)) + side * len * s + out_ * v_at.y;
  // Its lattice gives way to the next half zoom's.
  float mine = smoothstep(${(-CREST_FADE).toFixed(2)}, 0.0, u_zoom - a_shore.z) * (1.0 - smoothstep(${(0.5 - CREST_FADE).toFixed(2)}, 0.5, u_zoom - a_shore.z));
  v_alpha = mine * u_show * a_shore.x * sin(life * 3.14159265) * min(0.95, 0.45 + h * 0.12) * (1.0 - 0.55 * pow(abs(s), 4.0)) * step(${AWAY.toFixed(2)}, fract(a_sea.z * 91.7));
  gl_Position = projectTileFor3D(u_origin + a_at.xy + p * u_px, a_at.z + u_up);
  // Tested against the ground as if it stood higher: the map's water is not level, and it cut the lines into dashes.
  vec4 high = projectTileFor3D(u_origin + a_at.xy + p * u_px, a_at.z + u_up * 8.0);
  gl_Position.z = high.z / high.w * gl_Position.w;
}`;

const FRAG = `#version 300 es
precision highp float;
in float v_alpha, v_s, v_seed;
in vec2 v_at;
uniform float u_time;
out vec4 outColor;
void main() {
  if (v_alpha <= 0.0) discard;
  // Three fine dark lines in the trough, and sparkles on the crest before it, as the sea close in has them.
  float y = v_at.y, taper = 1.0 - v_s * v_s, line = abs(fract((y + 5.0) / 4.0 + 0.5) - 0.5) * 4.0;
  float ink = (1.0 - smoothstep(0.1, 0.9, line)) * step(-7.0, y) * step(y, 1.0) * smoothstep(0.0, 0.4, taper - abs(y + 3.0) * 0.075) * 0.62;
  vec2 m = v_at / 3.0, id = floor(m);
  float seed = fract(sin(dot(id, vec2(12.9, 78.2)) + v_seed * 91.0) * 43758.5), glow = pow(0.5 + 0.5 * sin(u_time * (1.6 + 2.0 * seed) + seed * 40.0), 2.0);
  float spark = min(1.0, (1.0 - smoothstep(0.22, 0.47, length(m - id - 0.5))) * step(0.4, seed) * glow * taper * max(0.0, 1.0 - abs(y - 3.0) / 4.0) * 2.6);
  vec4 c = (vec4(vec3(0.02, 0.07, 0.25) * ink, ink) * (1.0 - spark) + vec4(vec3(0.95, 0.98, 1.0) * spark, spark)) * v_alpha;
  if (c.a < 0.004) discard;
  outColor = c;
}`;

interface Program { program: WebGLProgram; loc: Uniforms }

export class WaveCrestsLayer implements CustomLayerInterface {
  readonly id = 'wave-crests';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;
  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private programs: VariantPrograms<Program> | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buffers: WebGLBuffer[] = [];
  private data = new Float32Array(0);
  private origin: [number, number] = [0, 0];
  private count = 0;
  /** Each crest's start and pace (lives a second), and the time last drawn. */
  private lives = new Map<string, { start: number; pace: number }>();
  private seconds = 0;
  private stale = false;
  private visible = false;
  private show: () => number = () => 1;
  private again = () => { if (!document.hidden) this.map?.triggerRepaint(); };
  /** Waves are slow, and the map is redrawn with them. */
  private readonly timer = new FrameTimer(this.again);
  private clock: RestingClock | null = null;
  /** Frames drawn moving so far; stands still while hidden (for tests). */
  frames = 0;

  /** `still`: the crests stand where they are (a phone set to less motion). */
  constructor(private readonly still = false) {}

  /** The clock they move by when they come to rest with the map; null: they go on by themselves. */
  setClock(c: RestingClock | null): void { if (c === this.clock) return; this.clock = c; this.map?.triggerRepaint(); }

  /** The crests over the view; `up` gives the height of the water under each (m). */
  set(crests: readonly Crest[], up: (c: Crest) => number): void {
    this.count = crests.length;
    this.data = new Float32Array(crests.length * FLOATS);
    if (crests[0]) this.origin = [crests[0].x, crests[0].y];
    // A crest that was there goes on from where it was, whatever its new period: by the phase alone it would jump.
    const now = this.seconds, was = this.lives, starts = crests.map((c) => { const q = was.get(c.id), pace = FASTER / Math.max(c.t, 1.5); return q ? (((q.start + now * (q.pace - pace)) % 1) + 1) % 1 : c.phase; });
    this.lives = new Map(crests.map((c, i) => [c.id, { start: starts[i]!, pace: FASTER / Math.max(c.t, 1.5) }]));
    crests.forEach((c, i) => this.data.set([c.x - this.origin[0], c.y - this.origin[1], up(c), c.dx, c.dy, c.h, c.t, starts[i]!, crestLength(c.t), c.left, c.room, c.level], i * FLOATS));
    this.stale = true;
    this.map?.triggerRepaint();
  }
  get size(): number { return this.count; }
  setVisible(on: boolean): void { if (on === this.visible) return; this.visible = on; if (on) this.clock?.wake(); this.map?.triggerRepaint(); }
  /** How strongly they show, 0 to 1, asked at every picture: they give way to the sea drawn in 3D close in. */
  setShow(k: () => number): void { this.show = k; }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    const g = gl as WebGL2RenderingContext;
    this.map = map; this.gl = g;
    this.programs = new VariantPrograms((sd) => linkProgram(g, globeVertex(sd, BODY), FRAG, [...GLOBE_UNIFORMS, 'u_origin', 'u_px', 'u_up', 'u_time', 'u_show', 'u_zoom'], 'wave crests'), (p) => g.deleteProgram(p.program));
    this.vao = g.createVertexArray();
    this.buffers = [g.createBuffer()!, g.createBuffer()!];
    const strip = new Float32Array(POINTS * 4);
    for (let i = 0; i < POINTS; i++) { const s = (i / (POINTS - 1)) * 2 - 1; strip.set([s, -1, s, 1], i * 4); }
    g.bindVertexArray(this.vao);
    g.bindBuffer(g.ARRAY_BUFFER, this.buffers[0]!);
    g.bufferData(g.ARRAY_BUFFER, strip, g.STATIC_DRAW);
    g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.bindBuffer(g.ARRAY_BUFFER, this.buffers[1]!);
    [[1, 3, 0], [2, 2, 3], [3, 4, 5], [4, 3, 9]].forEach(([at, size, from]) => { g.enableVertexAttribArray(at!); g.vertexAttribPointer(at!, size!, g.FLOAT, false, FLOATS * 4, from! * 4); g.vertexAttribDivisor(at!, 1); });
    g.bindVertexArray(null);
    this.stale = true;
    document.addEventListener('visibilitychange', this.again);
  }

  onRemove(): void {
    this.timer.stop();
    document.removeEventListener('visibilitychange', this.again);
    this.programs?.dispose();
    if (this.gl) { this.gl.deleteVertexArray(this.vao); for (const b of this.buffers) this.gl.deleteBuffer(b); }
    this.map = this.gl = this.programs = this.vao = null;
    this.buffers = [];
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const g = this.gl, map = this.map;
    if (!g || !map || !this.programs || !this.visible || !this.count) return;
    const show = this.show();
    if (show <= 0) return;
    const { program, loc } = this.programs.get(options.shaderData), { lng, lat } = map.getCenter(), px = 1 / (512 * 2 ** map.getZoom()), unit = metresPerUnitAt(lat);
    g.useProgram(program);
    if (isGlobe(options)) setGlobeUniforms(g, loc, options.defaultProjectionData, unit);
    else {
      // The flat map's own matrix takes heights in map units, not metres.
      const m = new Float32Array(options.defaultProjectionData.mainMatrix as ArrayLike<number>);
      scaleZ(m, 1 / unit);
      g.uniformMatrix4fv(loc.u_projection_matrix!, false, m);
    }
    g.uniform2f(loc.u_origin!, this.origin[0] + Math.round(mercX(lng) - this.origin[0]), this.origin[1]);
    g.uniform1f(loc.u_px!, px);
    g.uniform1f(loc.u_up!, 1.5 * px * metresPerUnitAt(Math.abs(mercY(lat) - this.origin[1]) < 0.1 ? lat : 0));
    const rests = this.clock?.tick();
    this.seconds = this.still ? 0 : (rests ? rests.seconds : motionSeconds()) % 3600;
    g.uniform1f(loc.u_time!, this.seconds);
    g.uniform1f(loc.u_show!, show);
    g.uniform1f(loc.u_zoom!, map.getZoom());
    g.bindVertexArray(this.vao);
    if (this.stale) { g.bindBuffer(g.ARRAY_BUFFER, this.buffers[1]!); g.bufferData(g.ARRAY_BUFFER, this.data, g.DYNAMIC_DRAW); this.stale = false; }
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.disable(g.CULL_FACE);
    g.enable(g.DEPTH_TEST);
    g.depthFunc(g.LEQUAL);
    g.depthMask(false);
    g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, POINTS * 2, this.count);
    g.depthMask(true);
    g.bindVertexArray(null);
    if (this.still || document.hidden || rests?.moves === false) return;
    if (!motionRests()) this.frames++;
    this.timer.next(SLOW_MS);
  }
}
