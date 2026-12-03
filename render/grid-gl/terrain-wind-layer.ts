// Wind at the terrain, per pixel on the GPU (as core/wind/wind.ts).
//
// Inputs, all as numbers: the view's elevation mosaic with the model's own
// ground beside it (the terrain smoothed over one model cell), and the wind
// profiles of a coarse lattice of nodes (each level's height and east and
// north wind, then the 10 m wind and gust). For each pixel the shader blends
// the four surrounding nodes' PROFILES, reads the wind at the pixel's ground
// height, and colours its speed (or gust) from a lookup strip. Changing hours
// blends the two hours' profiles over a fifth of a second; readouts use the
// real hours.
import { ProfileTerrainLayer, profileShader, type ElevationMosaic, type ProfileStyle } from './profile-terrain-layer';

export interface WindLattice {
  lons: number[];
  lats: number[];
  levels: number;
  /**
   * Per node (row-major, lat then lon), levels + 1 texels of four numbers:
   * [height, east, north, 0] for each level from the ground up, then
   * [east 10 m, north 10 m, speed 10 m, gust 10 m]. km/h and metres.
   */
  data: Float32Array;
}

export type WindStyle = ProfileStyle;

// The mosaic's r is the ground height, g the model's ground.
const fragment = (levels: number) => `${profileShader(levels, 'vec2', 'vec4')}
uniform bool u_gusts;

void main() {
  ivec4 n;
  vec2 w;
  if (!latticeCell(v_merc, n, w)) discard;
  vec2 zg = dem(v_merc);
  float z = max(0.0, zg.x);
  float base = zg.y + 10.0;
  vec4 sfc = level(NL, n, w); // east, north, speed and gust at 10 m
  vec2 uv = sfc.xy;
  if (z > base) {
    // From the 10 m wind up through the levels above the model's ground.
    vec3 lo = vec3(base, sfc.xy);
    bool done = false;
    for (int k = 0; k < NL; k++) {
      vec4 l = level(k, n, w);
      if (l.x <= base) continue;
      if (z <= l.x) {
        float t = l.x > lo.x ? (z - lo.x) / (l.x - lo.x) : 0.0;
        uv = mix(lo.yz, l.yz, t);
        done = true;
        break;
      }
      lo = l.xyz;
    }
    if (!done) uv = lo.yz;
  }
  float speed = length(uv);
  if (u_gusts) {
    // As core/wind/wind.ts gustAt.
    float factor = clamp(sfc.w / max(sfc.z, 5.0), 1.0, 1.5); // MAX_GUST_FACTOR
    speed = max(speed * factor, speed + (sfc.w - sfc.z));
  }
  fragColor = colour(speed);
}`;

export class TerrainWindLayer extends ProfileTerrainLayer<WindLattice> {
  /** Colour gusts instead of the sustained wind. */
  get gusts(): boolean { return this.choice; }
  set gusts(v: boolean) { this.choice = v; }

  constructor(id: string, style: WindStyle, levels: number) {
    super(id, style, { fragment: fragment(levels), choice: 'u_gusts', demChannels: 2, profileChannels: 4, visible: false });
  }

  /** The ground and the model's ground under it (same grid), keyed so it uploads once. */
  setElevation(m: ElevationMosaic, ground: Float32Array, key: string): void {
    if (this.elevationKey === key) return;
    const data = new Float32Array(m.width * m.height * 2);
    for (let i = 0; i < m.width * m.height; i++) { data[i * 2] = m.data[i]!; data[i * 2 + 1] = ground[i]!; }
    this.storeDem({ merc: m.merc, width: m.width, height: m.height, data, key });
  }
}
