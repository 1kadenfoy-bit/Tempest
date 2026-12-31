// Wind particles as a MapLibre custom layer: streaks that fly just above the
// terrain, drawn in the map's own 3D space so hills hide them and tilting the
// map shows them in depth. The movement is in ./particles.ts; this file is
// only the drawing and the frame loop.
//
// Cheap on a phone by design: a fixed number of particles, buffers made once,
// nothing allocated per frame, and no redraw requested at all while paused or
// while the page is hidden.
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { cameraOf, groundTop, LEANING, placeAt, type LeaningCamera } from '../../core/geo/leaning-view';
import { latOf, lonOf, mercX, mercY } from '../../core/geo/mercator';
import { FrameTimer, SMOOTH_MS, motionRests } from './frame-timer';
import { HeightGrid } from './height-grid';
import { groundUnder } from '../ground-under';
import { linkProgram } from '../webgl';
import { GLOBE_UNIFORMS, VariantPrograms, globeVertex, isGlobe, metresPerUnitAt, projectFor3D, scaleZ, setGlobeUniforms } from '../globe';
import { ParticleSim, TRAIL_POINTS, VERTEX_FLOATS, VERTS_PER_STREAK, type ParticleLook, type ParticleView, type WindFn } from './particles';

const MAX_PARTICLES = 4000;
/** Indices per streak: two triangles between each pair of points. */
const INDICES_PER_STREAK = (TRAIL_POINTS - 1) * 6;
/** How far past the usable screen the terrain picture reaches, as a share of the view. */
const OVERSCAN = 0.15;
/** Metres around the equator, for turning mercator units into metres. */
const EQUATOR_M = 40_075_016.686;

/** Longest step of time a frame moves the streaks by, seconds: a slow frame keeps their pace, a stalled one does not fling them. */
const MAX_STEP = 0.12;

/**
 * One streak is a ribbon of even width on screen. Each vertex sees its
 * neighbours along the streak, so the ribbon turns smoothly through its
 * points. `place` projects a position (from u_origin; height in mercator
 * units): the camera's matrix on the flat map, MapLibre's projectTileFor3D on
 * the globe. Streaks nearer than the middle of the view are a little wider,
 * farther ones thinner and fainter, as things are.
 */
const STREAK = `uniform vec2 u_viewport;
uniform float u_widthPx;
uniform float u_middleW;
layout(location = 0) in vec3 a_before;
layout(location = 1) in vec3 a_pos;
layout(location = 2) in vec3 a_after;
layout(location = 3) in vec3 a_look; // side, alpha, width
out float v_alpha;
out float v_across; // screen pixels from the middle of the streak
out float v_half;
void main() {
  vec4 c = place(a_pos);
  vec4 b = place(a_before);
  vec4 a = place(a_after);
  if (c.w <= 0.0 || b.w <= 0.0 || a.w <= 0.0) { // behind the camera
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    v_alpha = 0.0; v_across = 0.0; v_half = 1.0;
    return;
  }
  vec2 s = c.xy / c.w * u_viewport * 0.5;
  vec2 d = a.xy / a.w * u_viewport * 0.5 - b.xy / b.w * u_viewport * 0.5;
  float l = length(d);
  d = l > 1e-3 ? d / l : vec2(1.0, 0.0);
  float near = u_middleW / c.w;
  float wide = u_widthPx * a_look.z * clamp(near, 0.55, 1.5);
  v_half = max(wide, 1.0) * 0.5;
  // Under a pixel wide, thinner is drawn as fainter.
  v_alpha = a_look.y * min(wide, 1.0) * clamp(near * 1.6, 0.35, 1.0);
  v_across = a_look.x * (v_half + 1.0); // a pixel more each side, for the soft edge
  s += vec2(-d.y, d.x) * v_across;
  gl_Position = vec4(s / (u_viewport * 0.5) * c.w, c.z, c.w);
}`;

/** The flat map: the matrix already starts from the origin. */
const VERT = `#version 300 es
uniform mat4 u_matrix;
vec4 place(vec3 p) { return u_matrix * vec4(p, 1.0); }
${STREAK}`;

/** On the globe: heights go to projectTileFor3D in metres (u_metresPerUnit: the scale they were written with). */
const GLOBE_BODY = `uniform float u_metresPerUnit;
uniform vec2 u_origin;
vec4 place(vec3 p) { return projectTileFor3D(u_origin + p.xy, p.z * u_metresPerUnit); }
${STREAK}`;

const FRAG = `#version 300 es
precision mediump float;
in float v_alpha;
in float v_across;
in float v_half;
uniform vec3 u_ink;
out vec4 outColor;
void main() {
  float a = v_alpha * clamp(v_half + 0.5 - abs(v_across), 0.0, 1.0);
  outColor = vec4(u_ink * a, a);
}`;

export interface WindLayerStats {
  /** Frames per second over the last second or so; 0 when paused. */
  fps: number;
  /** Milliseconds spent moving and uploading particles per frame (not the GPU's drawing). */
  workMs: number;
}

export class WindParticlesLayer implements CustomLayerInterface {
  readonly id = 'wind-particles';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  readonly grid = new HeightGrid(72);
  private sim = new ParticleSim(MAX_PARTICLES);
  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vbo: WebGLBuffer | null = null;
  private ibo: WebGLBuffer | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private globe: VariantPrograms<{ program: WebGLProgram; loc: Record<string, WebGLUniformLocation | null> }> | null = null;
  /** The flat matrix scaled to take metres, and a clip-space point, for placing streaks on the globe on the CPU. */
  private fallback = new Float64Array(16);
  /** Where the written positions start from (the view's middle), the flat matrix starting there, and a clip-space point. */
  private originMatrix = new Float32Array(16);
  private clipAt = new Float64Array(3);
  private globeMain: ArrayLike<number> = this.fallback;
  private globeTransition = 1;
  /** Made once: nothing is allocated per frame. */
  private globeClip = (x: number, y: number, z: number, out: Float64Array): void =>
    projectFor3D(this.globeMain, this.fallback, this.globeTransition, x, y, z * this.sim.unitMetres, out);
  private verts = new Float32Array(this.sim.maxFloats);
  private wind: WindFn = (_x, _y, out) => { out[0] = 0; out[1] = 0; };
  private look: ParticleLook = { count: 1200, trailSeconds: 0.7, longestPx: 80, pxPerKmh: 2.2, speedScale: 1, clearance: 60, widthPx: 2.4, brightness: 0.9 };
  private running = true;
  private visible = true;
  private last = 0;
  private times: number[] = [];
  private work = 0;
  /** Frames moved so far: counts up while the streaks animate, stands still while paused (for tests). */
  frames = 0;
  /** The camera as last moved, and the top of the usable screen (CSS pixels): below the sky, and not too far away to matter. */
  private camera: LeaningCamera | null = null;
  private topPx = 0;
  private view: ParticleView = {
    matrix: new Float64Array(16),
    topNdcY: 1,
    width: 1,
    height: 1,
    surface: (x, y) => this.drawnGround(x, y),
    spawn: (out) => this.spawnOnScreen(out),
  };
  private onMove = () => this.updateTop();
  private onVisible = () => { if (!document.hidden) this.map?.triggerRepaint(); };
  private readonly timer = new FrameTimer(this.onVisible);

  /** `frameMs`: the time from one picture to the next (frame-timer.ts). */
  constructor(private readonly frameMs = SMOOTH_MS) {}

  setWind(fn: WindFn): void { this.wind = fn; }
  setLook(look: Partial<ParticleLook>): void { Object.assign(this.look, look); this.look.count = Math.min(this.look.count, MAX_PARTICLES); }
  get maxParticles(): number { return MAX_PARTICLES; }

  /** Start or stop the animation. Stopped, the layer asks for no frames. */
  setRunning(on: boolean): void {
    this.running = on;
    this.last = 0;
    this.times.length = 0;
    this.map?.triggerRepaint(); // on: start the loop; off: one last draw keeps the picture as it is
  }
  get isRunning(): boolean { return this.running; }

  private ink: readonly [number, number, number] = [1, 1, 1];
  /** The streaks' colour, 0 to 1 a part; white until said. */
  setInk(rgb: readonly [number, number, number]): void { this.ink = rgb; this.map?.triggerRepaint(); }

  /** Show or hide the streaks. Hidden, nothing is moved or drawn and no frames are asked for. */
  setVisible(on: boolean): void {
    this.visible = on;
    this.last = 0;
    this.times.length = 0;
    this.map?.triggerRepaint();
  }

  stats(): WindLayerStats {
    const now = performance.now();
    const recent = this.times.filter((t) => now - t < 1200);
    if (!this.running || recent.length < 3) return { fps: 0, workMs: this.work };
    return { fps: ((recent.length - 1) * 1000) / (recent[recent.length - 1]! - recent[0]!), workMs: this.work };
  }

  /** Ground height here (m), from the picture of the view's terrain. */
  groundAt = (x: number, y: number): number => this.grid.heightAt(x, y);

  private place: [number, number] = [0, 0];
  /** The ground as the map draws it here (m), so a streak lies along it; 0 on the flat map. */
  private drawnGround = (x: number, y: number): number => {
    this.place[0] = lonOf(x);
    this.place[1] = latOf(y);
    return this.map?.queryTerrainElevation(this.place) ?? 0;
  };

  /** Fill the terrain picture from the map's own 3D heights. Call when the view has settled. */
  refreshGround(): void {
    const map = this.map;
    if (!map) return;
    const box = this.viewBox(OVERSCAN);
    const ex = map.getTerrain()?.exaggeration ?? 1;
    this.grid.fill(box, (x, y) => {
      const h = map.queryTerrainElevation(mercatorToLngLat(x, y));
      return h == null ? NaN : h / ex;
    });
    this.sim.setView(EQUATOR_M * Math.cos(map.getCenter().lat * Math.PI / 180));
  }

  /** Find where the usable screen starts (called when the view moves). */
  private updateTop(): void {
    const map = this.map;
    if (!map) return;
    this.camera = cameraOf(map);
    this.topPx = groundTop(this.camera);
    this.view.width = this.camera.width;
    this.view.height = this.camera.height;
    this.view.topNdcY = 1 - (2 * this.topPx) / this.camera.height;
  }

  /** The mercator position under a point of the usable screen: looking down, as the map knows the globe. */
  private under(x: number, y: number): [number, number] {
    const c = this.camera!;
    const p = (c.pitch >= LEANING && placeAt(c, x, y)) || groundUnder(this.map!)(x, y);
    return [mercX(p.lng), mercY(p.lat)];
  }

  /** A mercator position under a random point of the usable screen. */
  private spawnOnScreen(out: Float64Array): void {
    const { width, height } = this.camera!;
    [out[0], out[1]] = this.under(Math.random() * width, this.topPx + Math.random() * (height - this.topPx));
  }

  private viewBox(over: number): [number, number, number, number] {
    // The corners of the usable screen and the middle of its top edge, so a tilted view's far land counts.
    this.updateTop();
    const { width: w, height: h } = this.camera!;
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const [sx, sy] of [[0, this.topPx], [w, this.topPx], [0, h], [w, h], [w / 2, this.topPx]] as const) {
      const [mx, my] = this.under(sx, sy);
      x0 = Math.min(x0, mx); x1 = Math.max(x1, mx); y0 = Math.min(y0, my); y1 = Math.max(y1, my);
    }
    const dx = (x1 - x0) * over, dy = (y1 - y0) * over;
    return [x0 - dx, y0 - dy, x1 + dx, y1 + dy];
  }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    const g = gl as WebGL2RenderingContext;
    this.gl = g;
    ({ program: this.program, loc: this.loc } = linkProgram(g, VERT, FRAG, ['u_matrix', 'u_viewport', 'u_widthPx', 'u_middleW', 'u_ink'], 'wind particles'));
    this.globe = new VariantPrograms(
      (sd) => linkProgram(g, globeVertex(sd, GLOBE_BODY), FRAG, [...GLOBE_UNIFORMS, 'u_viewport', 'u_widthPx', 'u_middleW', 'u_ink', 'u_metresPerUnit', 'u_origin'], 'wind particles (globe)'),
      (p) => g.deleteProgram(p.program),
    );

    // Two triangles between each pair of points, built once.
    const idx = new Uint32Array(MAX_PARTICLES * INDICES_PER_STREAK);
    for (let i = 0, o = 0; i < MAX_PARTICLES; i++) for (let p = 0; p < TRAIL_POINTS - 1; p++) {
      const v = i * VERTS_PER_STREAK + p * 2;
      idx[o++] = v; idx[o++] = v + 1; idx[o++] = v + 2;
      idx[o++] = v + 1; idx[o++] = v + 3; idx[o++] = v + 2;
    }
    this.vao = g.createVertexArray();
    g.bindVertexArray(this.vao);
    this.vbo = g.createBuffer();
    g.bindBuffer(g.ARRAY_BUFFER, this.vbo);
    g.bufferData(g.ARRAY_BUFFER, this.verts.byteLength, g.DYNAMIC_DRAW);
    this.ibo = g.createBuffer();
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, this.ibo);
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, idx, g.STATIC_DRAW);
    const stride = VERTEX_FLOATS * 4;
    // Fixed attribute locations (the shaders' layout), so the flat and globe programs share this vertex array.
    const attr = (l: number, size: number, offset: number) => {
      g.enableVertexAttribArray(l);
      g.vertexAttribPointer(l, size, g.FLOAT, false, stride, offset * 4);
    };
    // A vertex's neighbours along the streak are two vertices either side of it in the same buffer.
    const point = 2 * VERTEX_FLOATS;
    attr(0, 3, 0); attr(1, 3, point); attr(2, 3, 2 * point); attr(3, 3, point + 3);
    g.bindVertexArray(null);

    document.addEventListener('visibilitychange', this.onVisible);
    map.on('move', this.onMove);
    this.updateTop();
  }

  onRemove(): void {
    this.timer.stop();
    document.removeEventListener('visibilitychange', this.onVisible);
    this.map?.off('move', this.onMove);
    const g = this.gl;
    if (g) {
      if (this.program) g.deleteProgram(this.program);
      this.globe?.dispose();
      if (this.vbo) g.deleteBuffer(this.vbo);
      if (this.ibo) g.deleteBuffer(this.ibo);
      if (this.vao) g.deleteVertexArray(this.vao);
    }
    this.map = null; this.gl = null;
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const g = gl as WebGL2RenderingContext;
    const map = this.map;
    if (!map || !this.program || !this.visible) return;
    const now = performance.now();
    const t0 = now;
    const globe = isGlobe(options);
    this.view.matrix = options.defaultProjectionData.mainMatrix as unknown as Float64Array;
    this.view.clip = globe ? this.clipOnGlobe(options, map) : undefined;
    if (motionRests()) this.last = 0;
    else if (this.running && !document.hidden) {
      // The first frame after a pause, or a stalled tab, must not jump the particles.
      const dt = this.last ? Math.min(MAX_STEP, (now - this.last) / 1000) : 0;
      this.last = now;
      this.times.push(now);
      this.frames++;
      if (this.times.length > 90) this.times.shift();
      const unitsPerPx = 1 / (512 * 2 ** map.getZoom());
      if (dt > 0) this.sim.step(dt, this.look, this.wind, this.groundAt, unitsPerPx, this.view);
    }
    const { lng, lat } = map.getCenter(), originX = mercX(lng), originY = mercY(lat);
    const count = this.sim.write(this.verts, this.look, this.drawnGround, originX, originY);
    this.work = this.work * 0.9 + (performance.now() - t0) * 0.1;
    if (count > 0) {
      let loc = this.loc;
      if (globe) {
        const p = this.globe!.get(options.shaderData);
        loc = p.loc;
        g.useProgram(p.program);
        setGlobeUniforms(g, loc, options.defaultProjectionData, metresPerUnitAt(lat));
        g.uniform1f(loc.u_metresPerUnit!, this.sim.unitMetres);
        g.uniform2f(loc.u_origin!, originX, originY);
      } else {
        g.useProgram(this.program);
        g.uniformMatrix4fv(loc.u_matrix!, false, this.matrixFrom(originX, originY));
      }
      const w = g.drawingBufferWidth, h = g.drawingBufferHeight;
      g.uniform2f(loc.u_viewport!, w, h);
      g.uniform1f(loc.u_widthPx!, this.look.widthPx * (w / Math.max(1, map.getCanvas().clientWidth)));
      g.uniform1f(loc.u_middleW!, this.depthAt(originX, originY));
      g.uniform3fv(loc.u_ink!, this.ink);
      g.bindVertexArray(this.vao);
      g.bindBuffer(g.ARRAY_BUFFER, this.vbo);
      g.bufferSubData(g.ARRAY_BUFFER, 0, this.verts, 0, count * VERTS_PER_STREAK * VERTEX_FLOATS);
      g.enable(g.BLEND);
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
      g.enable(g.DEPTH_TEST);
      g.depthFunc(g.LEQUAL);
      g.depthMask(false);
      g.drawElements(g.TRIANGLES, count * INDICES_PER_STREAK, g.UNSIGNED_INT, 0);
      g.depthMask(true);
      g.bindVertexArray(null);
    }
    // The next frame, only while running and visible.
    if (this.running && !document.hidden) this.timer.next(this.frameMs);
  }

  /** The flat map's matrix for positions counted from this origin: added up here in 64 bits, so close in nothing is rounded off. */
  private matrixFrom(x: number, y: number): Float32Array {
    const m = this.view.matrix, out = this.originMatrix;
    out.set(m);
    for (let i = 0; i < 4; i++) out[12 + i] = m[i]! * x + m[4 + i]! * y + m[12 + i]!;
    return out;
  }

  /** How far the ground at a place is from the camera, in clip units (its w). */
  private depthAt(x: number, y: number): number {
    const z = this.drawnGround(x, y) / this.sim.unitMetres;
    if (this.view.clip) { this.view.clip(x, y, z, this.clipAt); return this.clipAt[2]!; }
    const m = this.view.matrix;
    return m[3]! * x + m[7]! * y + m[11]! * z + m[15]!;
  }

  /** Where a streak lands on screen on the globe, for keeping them spread over it (as the globe shader places them). */
  private clipOnGlobe(options: CustomRenderMethodInput, map: MapLibreMap): ParticleView['clip'] {
    const data = options.defaultProjectionData;
    this.fallback.set(data.fallbackMatrix as ArrayLike<number>);
    scaleZ(this.fallback, 1 / metresPerUnitAt(map.getCenter().lat));
    this.globeMain = data.mainMatrix as ArrayLike<number>;
    this.globeTransition = data.projectionTransition;
    return this.globeClip;
  }
}

function mercatorToLngLat(x: number, y: number): [number, number] {
  return [lonOf(x), latOf(y)];
}
