// Running water kept off the land: the forecast's squares are wider than a
// small island, so the streaks that follow it (app/effects) take the shore from
// the map's own water. Beside a shore the water turns to run along it.
import type { WindFn } from '../../render/effects/particles';

/** How near a shore the water starts to turn, and how near it runs along it (points of the screen). */
const TURNS = 16, ALONG = 8;
const WAYS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const);

/** `run` over the water alone, still on land. `wet`: whether a place (Web Mercator) is water, null where that is not known yet; `point`: the size of a point of the screen there. */
export function alongShore(run: WindFn, wet: (x: number, y: number) => boolean | null, point: () => number): WindFn {
  return (x, y, out) => {
    if (wet(x, y) === false) { out[0] = 0; out[1] = 0; return; }
    run(x, y, out);
    if (!out[0] && !out[1]) return;
    const px = point();
    for (const [reach, share] of [[ALONG, 1], [TURNS, 0.5]] as const) {
      // Towards the land, east and north (the map's y runs south).
      let e = 0, n = 0;
      for (const [a, b] of WAYS) if (wet(x + a * reach * px, y - b * reach * px) === false) { e += a; n += b; }
      const long = Math.hypot(e, n);
      if (long < 0.1) continue;
      const into = (out[0]! * e + out[1]! * n) / long;
      if (into > 0) { out[0]! -= (share * into * e) / long; out[1]! -= (share * into * n) / long; }
      return;
    }
  };
}
