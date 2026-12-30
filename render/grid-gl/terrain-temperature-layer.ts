// Temperature at the terrain, per pixel on the GPU (TopoSCALE, as in
// core/temperature/toposcale.ts).
//
// Inputs, all as numbers: an elevation mosaic for the view (metres, from the
// terrain tiles), and the profiles of a coarse lattice of nodes (height and
// temperature of each pressure level). For each pixel the shader blends the
// four surrounding nodes' PROFILES, reads the profile at the pixel's ground
// height, and colours the result from a lookup strip. Changing hours blends
// the two hours' profiles (never finished temperatures) over a fifth of a
// second; readouts use the real hours.
import { ProfileTerrainLayer, profileShader, type ElevationMosaic, type ProfileStyle } from './profile-terrain-layer';

export type { ElevationMosaic } from './profile-terrain-layer';

export interface ProfileLattice {
  /** Node longitudes and latitudes, ascending and evenly spaced. */
  lons: number[];
  lats: number[];
  levels: number;
  /**
   * Per node (row-major, lat then lon), levels + 1 texels of four numbers:
   * [height, temperature, east wind, north wind] for each level, then
   * [east 10 m, north 10 m, dew point °C, 0]. The winds (km/h) are for feels-like.
   */
  data: Float32Array;
}

export type TemperatureStyle = ProfileStyle;

// The mosaic's r is the ground height; for feels-like, g is the model's ground.
const fragment = (levels: number) => `${profileShader(levels, 'vec2', 'vec4')}
uniform bool u_feels;

void main() {
  ivec4 n;
  vec2 w;
  if (!latticeCell(v_merc, n, w)) discard;
  // Sea and lakes read at sea level (the terrain carries depths below it).
  vec2 zg = dem(v_merc);
  float z = max(0.0, zg.x);
  vec4 lo = level(0, n, w);
  vec4 hi = level(1, n, w);
  for (int k = 2; k < NL; k++) {
    if (hi.x >= z) break;
    lo = hi;
    hi = level(k, n, w);
  }
  float dz = hi.x - lo.x;
  float temp = lo.y + (dz != 0.0 ? (z - lo.x) / dz : 0.0) * (hi.y - lo.y);
  if (u_feels) {
    // ECCC wind chill or humidex, as the readout (core/temperature/feels-like.ts).
    vec4 sfc = level(NL, n, w);
    if (temp <= 0.0) {
      // The wind at the ground's own height, as the wind layer (core/wind/wind.ts windAtHeight).
      float base = zg.y + 10.0;
      vec2 uv = sfc.xy;
      if (z > base) {
        vec3 under = vec3(base, sfc.xy);
        bool done = false;
        for (int k = 0; k < NL; k++) {
          vec4 l = level(k, n, w);
          if (l.x <= base) continue;
          if (z <= l.x) {
            uv = mix(under.yz, l.zw, l.x > under.x ? (z - under.x) / (l.x - under.x) : 0.0);
            done = true;
            break;
          }
          under = l.xzw;
        }
        if (!done) uv = under.yz;
      }
      float wind = length(uv);
      if (wind >= 5.0) {
        float v16 = pow(wind, 0.16);
        temp = 13.12 + 0.6215 * temp - 11.37 * v16 + 0.3965 * temp * v16;
      }
    } else if (temp >= 20.0) {
      float e = 6.11 * exp(5417.753 * (1.0 / 273.16 - 1.0 / (273.15 + sfc.z)));
      float hx = temp + 0.5555 * (e - 10.0);
      if (hx >= 25.0 && hx - temp >= 1.0) temp = hx;
    }
  }
  fragColor = colour(temp);
}`;

export class TerrainTemperatureLayer extends ProfileTerrainLayer<ProfileLattice> {
  /** Colour feels-like (wind chill, humidex) instead of air temperature. */
  get feels(): boolean { return this.choice; }
  set feels(v: boolean) { this.choice = v; }

  constructor(id: string, style: TemperatureStyle, levels: number) {
    super(id, style, { fragment: fragment(levels), choice: 'u_feels', demChannels: 2, profileChannels: 4, visible: true });
  }

  /** The ground, and for feels-like the model's ground under it (same grid, `key` naming the two); the air alone needs one number a pixel. */
  setElevation(m: ElevationMosaic, ground: { key: string; data: Float32Array } | null = null): void {
    if (!ground) { this.storeDem(m, 1); return; }
    const key = `feels|${ground.key}`;
    if (this.elevationKey === key) return;
    const data = new Float32Array(m.width * m.height * 2);
    for (let i = 0; i < m.width * m.height; i++) { data[i * 2] = m.data[i]!; data[i * 2 + 1] = ground.data[i]!; }
    this.storeDem({ merc: m.merc, width: m.width, height: m.height, data, key });
  }
}
