// The forecast's clouds on the map (Dec 22, 2026), as a MapLibre custom layer.
//
// What it draws comes from a box of numbers (core/clouds/volume.ts): the share
// of sky covered in every cell at every height. For each pixel a look goes
// down through that box and gathers the cloud it meets, stopping at the
// ground, so peaks above a cloud poke through it and valleys fill with it. The
// forecast says how much cloud a cell holds, not each cloud's outline: the
// outlines are a pattern from random numbers, filling just the share of the
// cell the forecast gives, in lumps where the air bubbles, small dapples
// higher up, and streaks near the top.
//
// Two ways of looking: where the map leans over raised ground the look follows
// the camera's own line, so clouds stand at their true height, over the camera
// too; on the flat map, looked straight down on, or far out, it goes straight
// down, so a cloud lies exactly over the ground it covers. Both work on the
// globe and on the flat map.
//
// The picture is made at screen points rather than the phone's finer pixels
// (clouds are soft), before the map draws, and only when the view or the
// clouds changed; between changes the map asks for nothing.
//
// See-through (Kaden, Dec 24 2026: "a clear cylinder that's around the camera
// that cuts the clouds"): in a leaning view a round space round the camera holds
// no cloud. It ends a little past the nearest ground on screen (Kaden, Dec 27 2026: it
// pushed the clouds too far away). The clouds behind it are cut upright, so their base, top and thickness show against the mountains. Looking
// down there is no height to see, and the clouds are a faint veil with their
// edges drawn instead.
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from 'maplibre-gl';
import { SLICES, TOP, type CloudVolume } from '../../core/clouds/volume';
import { cameraOf, LEANING } from '../../core/geo/leaning-view';
import { mercX, mercY } from '../../core/geo/mercator';
import { linkProgram, type Uniforms } from '../webgl';
import { GLOBE_RADIUS, isGlobe, metresPerUnitAt } from '../globe';
import { cameraFromMatrix } from './cloud-layer';

/** The clouds' layer on the map. */
export const CLOUDS = 'clouds';

export interface CloudGround { /** Web Mercator box: west, north, east, south. */ merc: [number, number, number, number]; width: number; height: number; /** Metres, rows north to south. */ data: Float32Array }

/** A camera this much above the clouds' box looks down on them; clouds then stand at their height from any lean. */
const WELL_ABOVE = TOP * 1.2;
/**
 * See-through: the clear space reaches this far from the camera (km), or this many times as far as the nearest ground on
 * screen where that is further: from high up that ground is already kilometres off, and 2.5 km would clear nothing.
 */
const CLEAR_KM = 2.5, CLEAR_NEAREST = 1.25;
/** Solid clouds keep off the camera by this share of the way to the middle, so being inside one is not a white screen. */
const KEEP_OFF = 0.4;
/** Below this zoom the look goes straight down: a cloud's height is under a pixel. */
const FAR_ZOOM = 7;
/** The most pixels one picture takes. */
const MOST_PIXELS = 420_000;
/** The clouds' distances are kept as a byte, from this near (m) over so many doublings: steps of 4%, out to 160 km. */
const AWAY_FROM_M = 10, AWAY_OCTAVES = 14;
const KM_PER_DEGREE = 111.32;
/** Towards the sun: from the south-west, fairly high (east, north, up). */
const SUN = (() => { const v = [-0.5, -0.4, 0.8]; const l = Math.hypot(...v); return v.map((x) => x / l) as [number, number, number]; })();

const SCREEN = `#version 300 es
out vec2 v_ndc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  v_ndc = p;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const MARCH = `#version 300 es
precision highp float;
precision highp sampler2D;
precision highp sampler3D;
in vec2 v_ndc;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outAway; // how far off the cloud is, as awayByte writes it; 0 for thin or none
uniform sampler2D u_noise;
uniform sampler3D u_volume;
uniform sampler2D u_ground;
uniform vec4 u_box;      // the volume's west, south, width, height, degrees
uniform vec4 u_groundBox; // west, north, width, height, Web Mercator
uniform vec3 u_cam, u_dirX, u_dirY, u_dir0;
uniform bool u_sphere;   // the ray is in the globe's space (radius 1), not Web Mercator around u_centre
uniform bool u_down;     // straight down rather than along the camera's line
uniform bool u_raised;   // the ground is drawn in 3D
uniform bool u_through;  // the picture is for the see-through veil
uniform float u_clearKm; // no cloud is drawn this near the upright line through the camera, kilometres
uniform vec2 u_centre;   // the map's middle, Web Mercator (rays on the flat map start from it)
uniform float u_metres;  // metres per Web Mercator unit
uniform vec2 u_origin;   // where the pattern is fixed, degrees
uniform float u_kmLon;   // kilometres in a degree of longitude there
uniform float u_pxKm;    // kilometres one pixel covers
uniform float u_seeKm;   // how far a look for the ground goes, kilometres
uniform float u_shadow;
uniform float u_near;    // the nearest distance written to outAway, in lengths of the ray
uniform vec3 u_sun;

const float PI = 3.141592653589793;
const float TOP = ${TOP.toFixed(1)};
const int STEPS = 34;

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(u_noise, (i + f + 0.5) / 256.0, 0.0).r;
}
float fbm(vec2 p) {
  return (vnoise(p) * 0.5 + vnoise(p * 2.03 + 7.3) * 0.25 + vnoise(p * 4.12 + 14.6) * 0.125) / 0.875;
}

// Rounded heads like a cauliflower's, for lumpy cloud: the same spread of values as fbm.
float heads(vec2 p) {
  float a = 1.0 - abs(2.0 * vnoise(p) - 1.0), b = 1.0 - abs(2.0 * vnoise(p * 2.1 + 5.0) - 1.0), c = 1.0 - abs(2.0 * vnoise(p * 4.6 + 11.0) - 1.0);
  return fbm(p * 0.8) * 0.55 + (a * 0.5 + b * 0.32 + c * 0.18) * 0.45;
}

float groundAt(vec2 ll) {
  vec2 m = vec2((ll.x + 180.0) / 360.0, 0.5 - log(tan(PI / 4.0 + radians(ll.y) / 2.0)) / (2.0 * PI));
  vec2 uv = (m - u_groundBox.xy) / u_groundBox.zw;
  uv.x -= floor(uv.x) * step(1.0, abs(uv.x - 0.5));
  return textureLod(u_ground, uv, 0.0).r;
}

/** Longitude, latitude (degrees) and height (m) of a point on the ray. */
vec3 place(vec3 p) {
  if (u_sphere) {
    float r = length(p);
    vec3 q = p / r;
    return vec3(degrees(atan(q.x, q.z)), degrees(asin(clamp(q.y, -1.0, 1.0))), (r - 1.0) * ${GLOBE_RADIUS.toFixed(1)});
  }
  vec2 m = u_centre + p.xy;
  return vec3(m.x * 360.0 - 180.0, degrees(atan(sinh(PI * (1.0 - 2.0 * m.y)))), p.z * u_metres);
}

/** The lumps' own height at the last place looked at, for lighting them. */
float g_lump = 0.0;

/** How much cloud is at a place and height: 0 none, 1 solid. */
float cloudAt(vec2 ll, float h) {
  vec2 km = (ll - u_origin) * vec2(u_kmLon, 111.32);
  // The model's square cells get ragged edges, by less than half a cell.
  vec2 ragged = vec2(vnoise(km / 1.9), vnoise(km / 1.9 + 91.0)) + 0.5 * vec2(vnoise(km / 0.8 + 17.0), vnoise(km / 0.8 + 53.0)) - 0.75;
  ll += ragged * 1.5 * smoothstep(12.0, 3.0, u_pxKm * 8.0) / vec2(u_kmLon, 111.32);
  vec2 uv = (ll - u_box.xy) / u_box.zw;
  uv.x -= u_box.z < 359.0 ? 360.0 / u_box.z * floor((uv.x - 0.5) * u_box.z / 360.0 + 0.5) : 0.0;
  vec2 edge = min(uv, 1.0 - uv);
  if (min(edge.x, edge.y) <= 0.0 && u_box.z < 359.0) return 0.0;
  vec2 v = textureLod(u_volume, vec3(uv, h / TOP), 0.0).rg;
  float c = v.r;
  if (c < 0.12) return 0.0;
  float high = smoothstep(5200.0, 7200.0, h);
  float mid = smoothstep(2200.0, 3400.0, h) * (1.0 - high);
  float low = 1.0 - high - mid;
  // Lumps grow with the bubbling; each height is a little apart from the next, so sides are not straight walls.
  float n = 0.0, scale = 0.0;
  if (low > 0.0) { n += low * heads(km / 2.4 + h * 0.00022); scale += low * 2.6; }
  if (mid > 0.0) { n += mid * mix(fbm(km / 1.5 + 31.0 + h * 0.0001), heads(km / 2.4 + h * 0.00022), v.g * 0.6); scale += mid * 1.5; }
  if (high > 0.0) { n += high * fbm(vec2(km.x * 0.966 + km.y * 0.259, (km.y * 0.966 - km.x * 0.259) * 5.0) / 7.0 + 57.0); scale += high * 1.6; }
  // The pattern's value above which a share c of the ground lies.
  float s = clamp(c, 0.001, 0.975);
  float th = 0.5 - 0.155 * log(s / (1.0 - s)) / 1.702;
  float soft = mix(0.075, 0.03, max(v.g, 0.5) * low);
  float shaped = smoothstep(th - soft, th + soft, n);
  g_lump = clamp((n - max(th, 0.2)) / 0.5, 0.0, 1.0);
  // Lumps too small to see at this zoom melt into the share itself.
  float seen = smoothstep(1.5, 5.0, scale / u_pxKm);
  return mix(c * c, shaped, seen) * smoothstep(0.12, 0.3, c) * smoothstep(0.0, 0.05, u_box.z < 359.0 ? min(edge.x, edge.y) : 1.0);
}

/** Whether the clouds are known at a place: 1 well inside the volume, fading to 0 at its edge. */
float knownAt(vec2 ll) {
  if (u_box.z >= 359.0) return 1.0;
  vec2 uv = (ll - u_box.xy) / u_box.zw;
  uv.x -= 360.0 / u_box.z * floor((uv.x - 0.5) * u_box.z / 360.0 + 0.5);
  vec2 edge = min(uv, 1.0 - uv);
  return smoothstep(0.0, 0.15, min(edge.x, edge.y));
}

/**
 * Where a look over the flat map's space meets the ground drawn in 3D, in lengths of dir; −1 in the sky. Steps grow
 * with the distance; a look level with the camera or above it can still meet a mountain.
 */
float meetsGround(vec3 dir, float metresPerT) {
  float most = u_seeKm * 1000.0 / metresPerT, before = 0.0;
  for (int i = 1; i <= 56; i++) {
    float t = most * pow(float(i) / 56.0, 2.5);
    vec3 p = place(u_cam + dir * t);
    if (p.z <= groundAt(p.xy)) {
      float a = before, b = t;
      for (int k = 0; k < 6; k++) { float m = 0.5 * (a + b); vec3 q = place(u_cam + dir * m); if (q.z <= groundAt(q.xy)) b = m; else a = m; }
      return b;
    }
    before = t;
  }
  return -1.0;
}

/** How fast cloud hides what is behind it, per metre: thick low down, thin near the top. */
float thickness(float h) { return mix(1.0 / 170.0, 1.0 / 6000.0, smoothstep(3500.0, 7500.0, h)); }

/** A distance as one byte: ${AWAY_OCTAVES} doublings of u_near, rounded towards the camera. */
float awayByte(float t) { return (floor(clamp(log2(t / u_near) / ${AWAY_OCTAVES.toFixed(1)}, 0.0, 1.0) * 254.0) + 1.0) / 255.0; }

void main() {
  outAway = vec4(0.0);
  vec3 dir = u_dir0 + u_dirX * v_ndc.x + u_dirY * v_ndc.y;
  float toMetres = u_sphere ? ${GLOBE_RADIUS.toFixed(1)} : u_metres;
  float roof = TOP / toMetres;
  // Where the look enters the clouds' box and where it meets sea level.
  float tIn, tOut;
  bool ground = true;
  float metresPerT = length(dir) * toMetres;
  float onGround = u_raised && !u_sphere ? meetsGround(dir, metresPerT) : 0.0;
  bool standing = !u_down && !u_sphere;
  if (standing) {
    // Among the clouds, over or under them: from the camera to the ground, or on into the sky, between sea level and the box's top.
    ground = onGround > 0.0;
    float dz = abs(dir.z) < 1e-9 ? 1e-9 : dir.z;
    float a = -u_cam.z / dz, b = (roof - u_cam.z) / dz;
    tIn = max(0.0, min(a, b));
    tOut = min(ground ? onGround : u_seeKm * 1000.0 / metresPerT, max(a, b));
  }
  else if (onGround < 0.0) discard;
  else if (onGround > 0.0) { tIn = 0.0; tOut = onGround; }
  else if (u_sphere) {
    float a = dot(dir, dir), b = dot(u_cam, dir), k = dot(u_cam, u_cam);
    float outer = b * b - a * (k - (1.0 + roof) * (1.0 + roof));
    if (outer <= 0.0) discard;
    float inner = b * b - a * (k - 1.0);
    tIn = max(0.0, (-b - sqrt(outer)) / a);
    ground = inner > 0.0;
    tOut = ground ? (-b - sqrt(inner)) / a : (-b + sqrt(outer)) / a;
  } else {
    if (dir.z >= 0.0) discard;
    tIn = max(0.0, (roof - u_cam.z) / dir.z);
    tOut = -u_cam.z / dir.z;
  }
  if (tOut <= tIn) discard;
  bool cut = false;
  if (u_clearKm > 0.0) {
    // Where the look leaves the clear space.
    vec3 up = u_sphere ? normalize(u_cam) : vec3(0.0, 0.0, 1.0);
    float leaves = u_clearKm * 1000.0 / (toMetres * max(1e-9, length(dir - up * dot(dir, up))));
    cut = leaves > tIn;
    tIn = min(tOut, max(tIn, leaves));
  }
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float T = 1.0;
  vec3 light = vec3(0.0);
  vec3 last = place(u_cam + dir * tOut);
  float floorM = 0.0;
  if (u_down) {
    if (!ground) discard;
    // The ground itself, not sea level, is what the pixel shows on 3D terrain.
    floorM = groundAt(last.xy);
    if (!u_sphere && onGround == 0.0) { last = place(u_cam + dir * ((floorM / u_metres - u_cam.z) / dir.z)); floorM = groundAt(last.xy); }
  }
  float before = 1.0;
  for (int i = 0; i < STEPS; i++) {
    // Steps lie closer together lower down, where the clouds have most shape.
    float u = 1.0 - (float(i) + 1.0) / float(STEPS);
    float at = pow(u, 1.5);
    float here = mix(at, before, jitter);
    vec3 p;
    float len, t = 0.0;
    if (u_down) {
      p = vec3(last.xy, here * TOP);
      len = (before - at) * TOP;
      if (p.z < floorM) break;
    } else {
      if (standing) {
        // Steps lie closer together near the camera, where clouds are largest on screen.
        float s0 = pow(float(i) / float(STEPS), 1.6), s1 = pow(float(i + 1) / float(STEPS), 1.6);
        t = mix(tIn, tOut, mix(s0, s1, jitter));
        len = (s1 - s0) * (tOut - tIn) * metresPerT;
      } else {
        t = mix(tOut, tIn, here);
        len = (before - at) * (tOut - tIn) * metresPerT;
      }
      p = place(u_cam + dir * t);
      if (!standing && p.z < groundAt(p.xy)) { last = p; break; }
      // The clouds read end in haze, not at a wall.
      if (standing) len *= 1.0 - smoothstep(0.6, 1.0, t * metresPerT / (u_seeKm * 1000.0));
      // Seen along a slope a cloud is no thicker than it is tall and wide.
      len = min(len, 2500.0);
    }
    before = at;
    float d = cloudAt(p.xy, p.z);
    if (d > 0.01) {
      float a = 1.0 - exp(-d * len * thickness(p.z));
      // Cloud between here and the sun puts this spot in shade.
      float lump = g_lump;
      float reach = mix(450.0, 900.0, smoothstep(3000.0, 7000.0, p.z));
      vec2 toSun = u_sun.xy / u_sun.z * reach / 1000.0 / vec2(u_kmLon, ${KM_PER_DEGREE});
      float shade = cloudAt(p.xy + toSun, p.z + reach) * (1.0 - smoothstep(5000.0, 7500.0, p.z));
      // The lumps' tops catch the light, the dips between them do not; the side towards the sun is brighter.
      float side = lump - g_lump * step(0.01, shade);
      float form = 0.66 + 0.34 * smoothstep(0.0, 0.55, lump) + clamp(side * 0.7, -0.14, 0.14);
      form = mix(form, 1.0, smoothstep(5000.0, 7500.0, p.z));
      // Where the clear space cuts a cloud its inside is smooth and even, lighter towards its top, so the cut reads as one face.
      if (cut) form = mix(mix(0.8, 1.0, 1.0 - shade), form, smoothstep(300.0, 1500.0, (t - tIn) * metresPerT));
      float bright = mix(1.0, 0.74, shade * smoothstep(900.0, 0.0, abs(reach - 450.0)) ) * form * mix(0.93, 1.0, smoothstep(500.0, 5000.0, p.z));
      light += T * a * vec3(bright * 0.985, bright * 0.99, bright);
      T *= 1.0 - a;
      if (standing && T < 0.5 && outAway.r == 0.0) outAway.r = awayByte(t);
      if (T < 0.03) break;
    }
  }
  float dark = 0.0;
  if (u_shadow > 0.0 && ground && T > 0.05) {
    float block = 0.0;
    for (int k = 0; k < 4; k++) {
      float h = k == 0 ? 1000.0 : k == 1 ? 1900.0 : k == 2 ? 3300.0 : 4800.0;
      if (h < last.z) continue;
      block = max(block, cloudAt(last.xy + u_sun.xy / u_sun.z * (h - max(0.0, last.z)) / 1000.0 / vec2(u_kmLon, ${KM_PER_DEGREE}), h));
    }
    dark = block * u_shadow * T;
  }
  float alpha = 1.0 - T;
  outColor = vec4(light, alpha + dark * (1.0 - alpha));
  if (u_through) {
    // For the see-through look: how much cloud, whether it is known here, and whether its outline is worth drawing.
    // Far off along the ground outlines crowd into streaks.
    float known = knownAt(last.xy);
    vec2 off = (last.xy - vec2(u_centre.x * 360.0 - 180.0, degrees(atan(sinh(PI * (1.0 - 2.0 * u_centre.y)))))) * vec2(u_kmLon, ${KM_PER_DEGREE});
    float far = u_down && !u_sphere ? length(off) / (u_pxKm * 1000.0) : 0.0;
    outColor = vec4(max(light.r, max(light.g, light.b)), known, known * (1.0 - smoothstep(1.5, 4.0, far)), 1.0);
  }
}`;

/** Puts the picture on the map: as it is, or see-through with the clouds' edges drawn. */
const SHOW = `#version 300 es
precision highp float;
uniform sampler2D u_picture;
uniform vec2 u_texel;
uniform float u_solid;
uniform float u_strength;
uniform sampler2D u_away;
uniform float u_near;
uniform vec2 u_depth;    // the depth of a point t along its ray is u_depth.x + u_depth.y / t
in vec2 v_ndc;
out vec4 outColor;
void main() {
  vec2 uv = v_ndc * 0.5 + 0.5;
  // Trees and hills nearer than the cloud stay in front of it; a veil, a shadow and thin cloud lie over everything.
  float away = texture(u_away, uv).r;
  gl_FragDepth = away == 0.0 ? 0.0
    : clamp((u_depth.x + u_depth.y / (u_near * exp2((away * 255.0 - 1.0) / 254.0 * ${AWAY_OCTAVES.toFixed(1)}))) * 0.5 + 0.5, 0.0, 1.0) * gl_DepthRange.diff + gl_DepthRange.near;
  vec4 c = (texture(u_picture, uv) * 2.0
    + texture(u_picture, uv + vec2(u_texel.x, 0.0)) + texture(u_picture, uv - vec2(u_texel.x, 0.0))
    + texture(u_picture, uv + vec2(0.0, u_texel.y)) + texture(u_picture, uv - vec2(0.0, u_texel.y))) / 6.0;
  if (u_solid > 0.5) { outColor = c * u_strength; return; }
  // The slope of the picture over a few points around, so the grain of the drawing is not taken for an edge.
  // Where the picture ends (the sky, the edge of the clouds read) is no cloud's edge.
  vec2 slope = vec2(0.0);
  float outline = 1.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 o = vec2(float(x), float(y));
    vec4 near = texture(u_picture, uv + o * u_texel * 1.7);
    slope += o * exp(-dot(o, o) / 3.0) * near.r;
    outline = min(outline, near.b);
  }
  float edge = smoothstep(0.22, 1.3, length(slope));
  float a = c.r * c.g * 0.2 + edge * outline * 0.5;
  outColor = vec4(vec3(a), a);
}`;

const MARCH_UNIFORMS = ['u_noise', 'u_volume', 'u_ground', 'u_box', 'u_groundBox', 'u_cam', 'u_dirX', 'u_dirY', 'u_dir0', 'u_sphere', 'u_down', 'u_raised', 'u_through', 'u_seeKm', 'u_centre', 'u_metres', 'u_clearKm', 'u_origin', 'u_kmLon', 'u_pxKm', 'u_shadow', 'u_sun', 'u_near'];

/**
 * The camera's place and the direction through each point of the screen, from
 * a matrix that takes a space to the screen: direction = dir0 + x·dirX + y·dirY
 * for x and y from −1 to 1.
 */
export function raysFrom(m: ArrayLike<number>): { cam: [number, number, number]; dirX: number[]; dirY: number[]; dir0: number[] } | null {
  const cam = cameraFromMatrix(m);
  if (!cam) return null;
  // Rows x, y and w of the matrix, without its last column: a direction d lands at x = row0·d for row3·d = 1.
  const r = [0, 1, 3].map((k) => [m[k]!, m[4 + k]!, m[8 + k]!]) as [number[], number[], number[]];
  const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const det = r[0].reduce((s, v, i) => s + v * cross(r[1], r[2])[i]!, 0);
  if (!Number.isFinite(det) || det === 0) return null;
  const over = (v: number[]) => v.map((x) => x / det);
  return { cam, dirX: over(cross(r[1], r[2])), dirY: over(cross(r[2], r[0])), dir0: over(cross(r[0], r[1])) };
}

/** Whether the map leans over raised ground, near enough for a cloud's height to show. */
const cutsClouds = (map: MapLibreMap): boolean => Boolean(map.getTerrain()) && map.getZoom() >= FAR_ZOOM && map.getPitch() >= LEANING;
const standsUp = (map: MapLibreMap, cameraM: number): boolean => cutsClouds(map) || (Boolean(map.getTerrain()) && map.getZoom() >= FAR_ZOOM && cameraM > WELL_ABOVE);

/** How far the camera stands back from the middle of the map, along the ground, how high over it, and how far off the ground just above the card is (km). */
function standsBack(map: MapLibreMap): { back: number; up: number; nearest: number } {
  const c = cameraOf(map), lean = (c.pitch * Math.PI) / 180;
  const focal = c.height / 2 / Math.tan((c.fieldOfView * Math.PI) / 360);
  const km = (focal * metresPerUnitAt(c.lat)) / (512 * 2 ** c.zoom) / 1000;
  const up = km * Math.cos(lean), below = c.height - (map.getPadding().bottom ?? 0) - c.middle.y;
  return { back: km * Math.sin(lean), up, nearest: Math.max(0, up * Math.tan(lean - Math.atan(below / focal))) };
}

/** The clear space round the camera (km): a little past the nearest ground on screen when see-through, else just enough not to stand in a cloud. */
function clearKm(map: MapLibreMap, solid: boolean): number {
  if (!cutsClouds(map)) return 0;
  const { back, up, nearest } = standsBack(map);
  return solid ? (up * 1000 > TOP ? 0 : back * KEEP_OFF) : Math.max(CLEAR_KM, nearest * CLEAR_NEAREST);
}

/** Whether cloud is drawn over a place now, as far as the clear space goes: always, but inside it. */
export function outsideClear(map: MapLibreMap, solid: boolean): (lng: number, lat: number) => boolean {
  const clear = clearKm(map, solid);
  if (!clear) return () => true;
  const c = map.getCenter(), { back } = standsBack(map), turn = (map.getBearing() * Math.PI) / 180;
  const kmLon = KM_PER_DEGREE * Math.cos((c.lat * Math.PI) / 180);
  return (lng, lat) => Math.hypot((lng - c.lng) * kmLon + back * Math.sin(turn), (lat - c.lat) * KM_PER_DEGREE + back * Math.cos(turn)) > clear;
}

export class CloudVolumeLayer implements CustomLayerInterface {
  readonly id = CLOUDS;
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map: MapLibreMap | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private march: { program: WebGLProgram; loc: Uniforms } | null = null;
  private show: { program: WebGLProgram; loc: Uniforms } | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private noise: WebGLTexture | null = null;
  private volumeTex: WebGLTexture | null = null;
  private groundTex: WebGLTexture | null = null;
  private picture: WebGLTexture | null = null;
  private away: WebGLTexture | null = null;
  /** For the picture made last: u_near, and u_depth's two numbers. */
  private depth: [near: number, base: number, over: number] = [1, 0, 0];
  private frame: WebGLFramebuffer | null = null;
  private size: [number, number] = [0, 0];
  private volume: CloudVolume | null = null;
  private groundData: CloudGround | null = null;
  private fresh = { volume: false, ground: false };
  private origin: [number, number] = [0, 0];
  private visible = false;
  private solid = true;
  /** What the picture was last made for. */
  private made = '';
  private version = 0;
  /** Pictures made so far, for the tests (none while nothing changes). */
  pictures = 0;

  setVisible(on: boolean): void { if (on !== this.visible) { this.visible = on; this.map?.triggerRepaint(); } }
  get isVisible(): boolean { return this.visible; }
  /** Solid clouds, or see-through with their edges. */
  setSolid(on: boolean): void { this.solid = on; this.map?.triggerRepaint(); }
  get isSolid(): boolean { return this.solid; }

  setVolume(v: CloudVolume | null): void {
    this.volume = v;
    this.fresh.volume = v !== null;
    if (v) {
      // The pattern keeps its place on the land: its origin only moves in steps of 10°.
      this.origin = [Math.round((v.bbox[0] + v.bbox[2]) / 20) * 10, Math.round((v.bbox[1] + v.bbox[3]) / 20) * 10];
    }
    this.version++;
    this.map?.triggerRepaint();
  }
  get hasClouds(): boolean { return this.volume?.any === true; }

  setGround(g: CloudGround | null): void {
    this.groundData = g;
    this.fresh.ground = g !== null;
    this.version++;
    this.map?.triggerRepaint();
  }

  onAdd(map: MapLibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    const g = gl as WebGL2RenderingContext;
    this.map = map;
    this.gl = g;
    this.march = linkProgram(g, SCREEN, MARCH, MARCH_UNIFORMS, 'clouds');
    this.show = linkProgram(g, SCREEN, SHOW, ['u_picture', 'u_texel', 'u_solid', 'u_strength', 'u_away', 'u_near', 'u_depth'], 'clouds on the map');
    this.vao = g.createVertexArray();
    // Random numbers the pattern is made from.
    const side = 256;
    const bytes = new Uint8Array(side * side);
    let seed = 1234567;
    for (let i = 0; i < bytes.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; bytes[i] = seed >>> 24; }
    this.noise = this.texture(g.TEXTURE_2D, g.REPEAT);
    this.unpack();
    g.texImage2D(g.TEXTURE_2D, 0, g.R8, side, side, 0, g.RED, g.UNSIGNED_BYTE, bytes);
    this.groundTex = this.texture(g.TEXTURE_2D, g.CLAMP_TO_EDGE);
    g.texImage2D(g.TEXTURE_2D, 0, g.R16F, 1, 1, 0, g.RED, g.FLOAT, new Float32Array(1));
    this.volumeTex = this.texture(g.TEXTURE_3D, g.CLAMP_TO_EDGE);
    this.picture = this.texture(g.TEXTURE_2D, g.CLAMP_TO_EDGE);
    this.away = this.texture(g.TEXTURE_2D, g.CLAMP_TO_EDGE);
    for (const f of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, f, g.NEAREST);
    this.frame = g.createFramebuffer();
    if (this.volume) this.fresh.volume = true;
    if (this.groundData) this.fresh.ground = true;
    this.size = [0, 0];
    this.made = '';
  }

  /** See-through as a veil: where no height can be seen to cut the clouds at. */
  private veiled(map: MapLibreMap): boolean { return !this.solid && !cutsClouds(map); }

  private texture(kind: number, wrap: number): WebGLTexture {
    const g = this.gl!;
    const t = g.createTexture();
    g.bindTexture(kind, t);
    g.texParameteri(kind, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(kind, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texParameteri(kind, g.TEXTURE_WRAP_S, wrap);
    g.texParameteri(kind, g.TEXTURE_WRAP_T, wrap);
    if (kind === g.TEXTURE_3D) g.texParameteri(kind, g.TEXTURE_WRAP_R, wrap);
    return t;
  }

  private unpack(): void {
    const g = this.gl!;
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
    g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  onRemove(): void {
    const g = this.gl;
    if (g) {
      for (const p of [this.march, this.show]) if (p) g.deleteProgram(p.program);
      for (const t of [this.noise, this.volumeTex, this.groundTex, this.picture, this.away]) if (t) g.deleteTexture(t);
      if (this.frame) g.deleteFramebuffer(this.frame);
      if (this.vao) g.deleteVertexArray(this.vao);
    }
    this.map = null;
    this.gl = null;
    this.march = this.show = null;
  }

  private upload(): void {
    const g = this.gl!;
    this.unpack();
    if (this.fresh.volume && this.volume) {
      const v = this.volume;
      g.bindTexture(g.TEXTURE_3D, this.volumeTex);
      g.texImage3D(g.TEXTURE_3D, 0, g.RG8, v.nx, v.ny, SLICES, 0, g.RG, g.UNSIGNED_BYTE, v.data);
      g.bindTexture(g.TEXTURE_3D, null);
    }
    if (this.fresh.ground && this.groundData) {
      const d = this.groundData;
      g.bindTexture(g.TEXTURE_2D, this.groundTex);
      g.texImage2D(g.TEXTURE_2D, 0, g.R16F, d.width, d.height, 0, g.RED, g.FLOAT, d.data);
    }
    this.fresh = { volume: false, ground: false };
  }

  /** Make the picture, before the map draws, when something changed. */
  prerender(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    const g = this.gl, map = this.map, v = this.volume;
    if (!g || !map || !this.march || !this.visible || !v?.any) return;
    const canvas = map.getCanvas();
    const data = options.defaultProjectionData;
    // On the globe the ball's own matrix; halfway into the flat map, the flat one.
    const sphere = isGlobe(options) && data.projectionTransition > 0.5;
    const matrix = Array.from((isGlobe(options) && !sphere ? data.fallbackMatrix : data.mainMatrix) as ArrayLike<number>);
    const scale = Math.min(1, Math.sqrt(MOST_PIXELS / (canvas.clientWidth * canvas.clientHeight || 1)));
    const w = Math.max(1, Math.round(canvas.clientWidth * scale)), h = Math.max(1, Math.round(canvas.clientHeight * scale));
    const terrain = map.getTerrain() !== null && map.getTerrain() !== undefined;
    const key = `${this.version}|${w}x${h}|${sphere}|${terrain}|${this.solid}|${matrix.join(',')}`;
    if (key === this.made) return;

    const c = map.getCenter();
    const cx = mercX(c.lng), cy = mercY(c.lat);
    const metres = metresPerUnitAt(c.lat);
    if (!sphere) {
      // Rays start from the map's middle: small numbers keep their precision on the chip.
      for (let r = 0; r < 4; r++) matrix[12 + r] = matrix[12 + r]! + matrix[r]! * cx + matrix[4 + r]! * cy;
    }
    const rays = raysFrom(matrix);
    if (!rays) return;
    const camM = sphere ? (Math.hypot(...rays.cam) - 1) * GLOBE_RADIUS : rays.cam[2] * metres;
    const down = !standsUp(map, camM);
    const clear = down ? 0 : clearKm(map, this.solid);
    // A ray's own length is what the matrix gives as w, so the depth along it follows from the matrix's third row.
    const third = (v: number[], w: number) => matrix[2]! * v[0]! + matrix[6]! * v[1]! + matrix[10]! * v[2]! + matrix[14]! * w;
    this.depth = [AWAY_FROM_M / (Math.hypot(...rays.dir0) * (sphere ? GLOBE_RADIUS : metres)), third(rays.dir0, 0), third(rays.cam, 1)];
    this.made = key;
    this.pictures++;

    g.activeTexture(g.TEXTURE0);
    this.upload();
    if (this.size[0] !== w || this.size[1] !== h) {
      this.size = [w, h];
      g.bindTexture(g.TEXTURE_2D, this.picture);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
      g.bindFramebuffer(g.FRAMEBUFFER, this.frame);
      g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, this.picture, 0);
      g.bindTexture(g.TEXTURE_2D, this.away);
      g.texImage2D(g.TEXTURE_2D, 0, g.R8, w, h, 0, g.RED, g.UNSIGNED_BYTE, null);
      g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT1, g.TEXTURE_2D, this.away, 0);
      g.drawBuffers([g.COLOR_ATTACHMENT0, g.COLOR_ATTACHMENT1]);
    }
    g.bindFramebuffer(g.FRAMEBUFFER, this.frame);
    g.viewport(0, 0, w, h);
    g.disable(g.BLEND);
    g.disable(g.DEPTH_TEST);
    g.disable(g.STENCIL_TEST);
    g.disable(g.SCISSOR_TEST);
    g.disable(g.CULL_FACE);
    g.colorMask(true, true, true, true);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);

    const { program, loc } = this.march;
    g.useProgram(program);
    g.bindTexture(g.TEXTURE_2D, this.noise);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_3D, this.volumeTex);
    g.activeTexture(g.TEXTURE2);
    g.bindTexture(g.TEXTURE_2D, this.groundTex);
    g.uniform1i(loc.u_noise!, 0);
    g.uniform1i(loc.u_volume!, 1);
    g.uniform1i(loc.u_ground!, 2);
    const [west, south, east, north] = v.bbox;
    g.uniform4f(loc.u_box!, west, south, east - west, north - south);
    const gr = this.groundData?.merc ?? [0, 0, 1, 1];
    g.uniform4f(loc.u_groundBox!, gr[0], gr[1], gr[2] - gr[0], gr[3] - gr[1]);
    g.uniform3f(loc.u_cam!, ...rays.cam);
    g.uniform3f(loc.u_dirX!, rays.dirX[0]!, rays.dirX[1]!, rays.dirX[2]!);
    g.uniform3f(loc.u_dirY!, rays.dirY[0]!, rays.dirY[1]!, rays.dirY[2]!);
    g.uniform3f(loc.u_dir0!, rays.dir0[0]!, rays.dir0[1]!, rays.dir0[2]!);
    g.uniform1i(loc.u_sphere!, sphere ? 1 : 0);
    g.uniform1i(loc.u_down!, down ? 1 : 0);
    g.uniform1i(loc.u_raised!, terrain ? 1 : 0);
    g.uniform1i(loc.u_through!, this.veiled(map) ? 1 : 0);
    g.uniform1f(loc.u_clearKm!, clear);
    // Out to the far side of the clouds read, or of the country round them.
    g.uniform1f(loc.u_seeKm!, Math.min(80, Math.max(15, Math.hypot((east - west) * KM_PER_DEGREE * Math.cos((c.lat * Math.PI) / 180), (north - south) * KM_PER_DEGREE))));
    g.uniform2f(loc.u_centre!, cx, cy);
    g.uniform1f(loc.u_metres!, metres);
    g.uniform2f(loc.u_origin!, ...this.origin);
    g.uniform1f(loc.u_kmLon!, KM_PER_DEGREE * Math.max(0.05, Math.cos((this.origin[1] * Math.PI) / 180)));
    g.uniform1f(loc.u_pxKm!, metres / (512 * 2 ** map.getZoom()) / 1000 / scale);
    g.uniform1f(loc.u_near!, this.depth[0]);
    g.uniform1f(loc.u_shadow!, this.solid ? 0.3 : this.veiled(map) ? 0 : 0.1);
    g.uniform3f(loc.u_sun!, ...SUN);
    g.bindVertexArray(this.vao);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.bindVertexArray(null);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_3D, null);
    g.activeTexture(g.TEXTURE0);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
  }

  render(): void {
    const g = this.gl;
    if (!g || !this.map || !this.show || !this.visible || !this.volume?.any || !this.made) return;
    const { program, loc } = this.show;
    g.useProgram(program);
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, this.picture);
    g.uniform1i(loc.u_picture!, 0);
    g.uniform2f(loc.u_texel!, 1 / this.size[0], 1 / this.size[1]);
    g.uniform1f(loc.u_solid!, this.veiled(this.map) ? 0 : 1);
    // Even solid cloud lets a little of the ground through, so ridges and shores can still be made out.
    g.uniform1f(loc.u_strength!, 0.86);
    g.activeTexture(g.TEXTURE1);
    g.bindTexture(g.TEXTURE_2D, this.away);
    g.activeTexture(g.TEXTURE0);
    g.uniform1i(loc.u_away!, 1);
    g.uniform1f(loc.u_near!, this.depth[0]);
    g.uniform2f(loc.u_depth!, this.depth[1], this.depth[2]);
    g.enable(g.DEPTH_TEST);
    g.depthFunc(g.LEQUAL);
    g.depthMask(false);
    g.disable(g.STENCIL_TEST);
    g.disable(g.CULL_FACE);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.bindVertexArray(this.vao);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.bindVertexArray(null);
  }
}
