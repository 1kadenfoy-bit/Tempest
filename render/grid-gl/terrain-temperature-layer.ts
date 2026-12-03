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
   * Per node (row-major, lat then lon), levels + 1 pairs: [height, temperature]
   * for each level, then [10 m wind km/h, dew point °C] for feels-like.
   */
  data: Float32Array;
}

export type TemperatureStyle = ProfileStyle;

const fragment = (levels: number) => `${profileShader(levels, 'float', 'vec2')}
uniform bool u_feels;

void main() {
  ivec4 n;
  vec2 w;
  if (!latticeCell(v_merc, n, w)) discard;
  // Sea and lakes read at sea level (the terrain carries depths below it).
  float z = max(0.0, dem(v_merc));
  vec2 lo = level(0, n, w);
  vec2 hi = level(1, n, w);
  for (int k = 2; k < NL; k++) {
    if (hi.x >= z) break;
    lo = hi;
    hi = level(k, n, w);
  }
  float dz = hi.x - lo.x;
  float temp = lo.y + (dz != 0.0 ? (z - lo.x) / dz : 0.0) * (hi.y - lo.y);
  if (u_feels) {
    // ECCC wind chill or humidex, as the readout (core/temperature/feels-like.ts).
    vec2 sw = level(NL, n, w); // 10 m wind (km/h), dew point (°C)
    if (temp <= 0.0 && sw.x >= 5.0) {
      float v16 = pow(sw.x, 0.16);
      temp = 13.12 + 0.6215 * temp - 11.37 * v16 + 0.3965 * temp * v16;
    } else if (temp >= 20.0) {
      float e = 6.11 * exp(5417.753 * (1.0 / 273.16 - 1.0 / (273.15 + sw.y)));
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
    super(id, style, { fragment: fragment(levels), choice: 'u_feels', demChannels: 1, profileChannels: 2, visible: true });
  }

  setElevation(m: ElevationMosaic): void {
    this.storeDem(m);
  }
}
