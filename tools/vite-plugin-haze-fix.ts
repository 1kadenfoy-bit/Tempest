// A fix to MapLibre's haze on 3D ground, applied as the app is built (Kaden,
// Dec 24 2026: "zooming in close the map bugs out and goes all white"). Two
// things in the library (BSD-3-Clause, 6.18.0) go wrong close to high ground:
//
// 1. The haze starts as far off as the sea lies along the line of sight, and
//    ends at the far edge of the picture. On a map that can become a globe that
//    edge does not count the ground's height, so close in on a mountain the
//    haze started 5,660 px away and ended 2,163 px away, and the sums ran
//    backwards. Here it never starts later than 60% of the way to its end.
// 2. How deep in the haze each corner of a piece of ground is gets blended
//    across the piece. Leaning and close, some corners are behind the camera,
//    where the number turns over and grows without end. Here its two parts are
//    blended and divided at each pixel, which is always in front of the camera,
//    and the haze stops at full haze.
//
// If an update changes the text, the build stops with a message instead of
// quietly dropping the fix.
import type { Plugin } from 'vite';

const FILE = /maplibre-gl[\\/]dist[\\/]maplibre-gl\.mjs$/;

/** Each piece of the library's text, and what it becomes. */
const CHANGES: readonly [string, string][] = [
  // Where the haze starts (`o`: the distance to the sea).
  ['this._cameraState.height,o,this._farZ),this._fogMatrix[8]', 'this._cameraState.height,Math.min(o,this._farZ*.6),this._farZ),this._fogMatrix[8]'],
  // At each corner: the depth's two parts, undivided.
  ['out float v_fog_depth;void main() {', 'out highp vec2 v_fog_pos;void main() {'],
  ['v_fog_depth=pos.z/pos.w*0.5+0.5;}', 'v_fog_pos=pos.zw;}'],
  // At each pixel: divided there, no deeper than full haze.
  ['in float v_fog_depth;const float gamma=2.2;', 'in highp vec2 v_fog_pos;const float gamma=2.2;'],
  ['void main() {vec4 surface_color=texture(u_texture,vec2(v_texture_pos.x,1.0-v_texture_pos.y));if (!u_is_globe_mode',
    'void main() {float v_fog_depth=min(v_fog_pos.x/v_fog_pos.y*0.5+0.5,1.0);vec4 surface_color=texture(u_texture,vec2(v_texture_pos.x,1.0-v_texture_pos.y));if (!u_is_globe_mode'],
];

/** The library's source with the fix; throws if any text it fixes is not there exactly once. */
export function fixHaze(code: string): string {
  let out = code;
  for (const [before, after] of CHANGES) {
    const at = out.indexOf(before);
    if (at < 0 || out.indexOf(before, at + 1) >= 0) {
      throw new Error('maplibre-gl changed: the haze fix in tools/vite-plugin-haze-fix.ts no longer applies. Check whether the 3D ground still turns white zoomed in close, then update or remove the fix.');
    }
    out = out.slice(0, at) + after + out.slice(at + before.length);
  }
  return out;
}

export function hazeFix(): Plugin {
  return {
    name: 'tempest-haze-fix',
    enforce: 'pre',
    transform(code, id) {
      if (!FILE.test(id.split('?')[0]!)) return null;
      return { code: fixHaze(code), map: null };
    },
  };
}
