// What covers the ground at a list of places, whichever country they are in:
// Canada's map first, and the United States' for what it leaves empty. Runs in
// the landscapes' worker.
import { fillUsLandCover } from '../../adapters/mrlc-landcover/landcover';
import { landCoverAt as canadaAt } from '../../adapters/nrcan-landcover/landcover';
import { areaContains } from '../../core/sources/area';
import { US } from '../../core/sources/areas';

/** Canada's southernmost point, and its border with Alaska, with room. */
const CANADA_FROM_LAT = 41.4, CANADA_FROM_LON = -141.6;
/** Some places stand for all of them when it is asked which countries they are in. */
const SAMPLES = 80;

/** The class at each of `places` (longitude and latitude, one after another), 0 where no map has one. */
export async function landCoverAt(places: Float64Array, metres: number): Promise<Uint8Array> {
  const n = places.length / 2, step = Math.max(1, Math.floor(n / SAMPLES)), some = (test: (lon: number, lat: number, i: number) => boolean) => { for (let i = 0; i < n; i += step) if (test(places[i * 2]!, places[i * 2 + 1]!, i)) return true; return false; };
  const out = some((lon, lat) => lat > CANADA_FROM_LAT && lon > CANADA_FROM_LON) ? await canadaAt(places, metres) : new Uint8Array(n);
  if (out.includes(0) && some((lon, lat, i) => !out[i] && areaContains(US, lon, lat))) await fillUsLandCover(places, metres, out);
  return out;
}
