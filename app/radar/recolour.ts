// The radar picture in the app's own rain, mixed and snow colours (Kaden, Dec 15 2026: radar looks
// like Precipitation). ECCC draws each tile in its own colours; each of those colours stands for a
// type and a rate (adapters/eccc-radar), so the phone redraws every pixel in the shared smooth
// ramps (core/precip/colours.ts). Nothing else changes: where ECCC draws nothing, nothing is drawn.
import { maplibregl } from '../map/maplibre';
import { colourMeanings, type RadarShown } from '../../adapters/eccc-radar/radar';
import { precipRamp } from '../../core/precip/colours';
import { rampColor } from '../../core/color/ramp';

const PROTOCOL = 'tempest-radar';
let added = false;

/** A tile address that the phone recolours before the map draws it. */
export function recolourUrl(url: string, shown: RadarShown): string {
  if (!added) addProtocol();
  return `${PROTOCOL}://${shown}/${url.replace(/^https?:\/\//, '')}`;
}

const tables = new Map<RadarShown, Map<number, [number, number, number]>>();
const hex = (c: string) => parseInt(c.slice(1), 16);
function table(shown: RadarShown) {
  let t = tables.get(shown);
  if (t) return t;
  t = new Map();
  for (const m of colourMeanings(shown)) {
    const [r, g, b] = rampColor(precipRamp(m.type), m.rate);
    t.set(hex(m.color), [r, g, b]);
  }
  tables.set(shown, t);
  return t;
}

/** The nearest of ECCC's colours (edges can blend two), or nothing when none is close. */
function nearest(t: Map<number, [number, number, number]>, key: number): [number, number, number] | null {
  let best: [number, number, number] | null = null, bestD = 40 * 40 * 3;
  for (const [k, c] of t) {
    const d = ((k >> 16) - (key >> 16)) ** 2 + (((k >> 8) & 255) - ((key >> 8) & 255)) ** 2 + ((k & 255) - (key & 255)) ** 2;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

function addProtocol() {
  added = true;
  maplibregl.addProtocol(PROTOCOL, async (params, abort) => {
    const m = /^tempest-radar:\/\/(type|rain|snow)\/(.*)$/.exec(params.url);
    if (!m) throw new Error(`bad radar url ${params.url}`);
    const shown = m[1] as RadarShown;
    const res = await fetch(`https://${m[2]}`, { signal: abort.signal });
    if (!res.ok) throw new Error(`radar tile: HTTP ${res.status}`);
    const bmp = await createImageBitmap(await res.blob());
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
    const d = img.data;
    const t = table(shown);
    const seen = new Map<number, [number, number, number] | null>();
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const key = (d[i]! << 16) | (d[i + 1]! << 8) | d[i + 2]!;
      let c = seen.get(key);
      if (c === undefined) { c = t.get(key) ?? nearest(t, key); seen.set(key, c); }
      if (!c) { d[i + 3] = 0; continue; }
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
    }
    ctx.putImageData(img, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return { data: await blob.arrayBuffer() };
  });
}
