// The sea in 3D, close in: the water round the middle of the map as the map
// has it, its level, and the waves the forecast has there, handed to the
// layer that draws them (render/effects/sea-layer.ts).
import type { Map as MapLibreMap } from 'maplibre-gl';
import { latOf, lonOf, mercX, mercY, metresPerPoint } from '../../core/geo/mercator';
import { waveRgb } from '../../core/waves/colours';
import { drawnSea, type DrawnSea, type DrawnTrain } from '../../core/waves/drawn';
import type { ShoreWave } from '../../core/waves/shore';
import { metresPerUnitAt } from '../../render/globe';
import { REACH, SeaLayer, type SeaBend, type SeaShore, type SeaTint } from '../../render/effects/sea-layer';
import { rgb } from '../map/landscape-colours';
import { mapSun } from '../map/sun';
import { openWaters, waterShape } from '../tide/water-shape';
import { askBend, askShore } from '../tide/water-work';

/** It comes in between these zooms, and the crests seen from a distance go. */
export const CLOSE_FROM = 12.8, CLOSE_TO = 13.3;
/** Squares along a side of the shore's picture, and how much further than the sheet it reaches. */
const SIZE = 1024, WIDER = 1.35;
/** Squares of that picture to one of the picture of what the shore does to the waves. */
const COARSER = 4;
/** Points of the screen between crests, at least: shorter waves are drawn longer. */
const LEAST_POINTS = 22;
/** How far the wash and the surf reach from the shore (m); less close in. */
const WASH = 26, SURF = 150, FULL_REACH = 3000;

/** Shores kept, about 4 MB each, and how many zooms further out one is made ready. */
const KEEP = 3, FURTHER = 2;
/** After a failure the shore is asked for again (ms). */
const RETRY_MS = 5000;

/** What the forecast has at the middle of the map: height, the waves it is made of, and the wind (km/h). */
export interface SeaHere { h: number; trains: readonly DrawnTrain[]; wind: number; /** The water's colour when another layer's colours it (0 to 255); else the waves' height does. */ colour?: readonly number[] | undefined; /** How far their light and shade give way to those colours, 0 to 1. */ soft?: number | undefined; /** Only their light and shade, over the map's own water. */ glass?: boolean | undefined; /** The colours round the middle, as the map has them. */ tint?: SeaTint | undefined }

export function setupClose(map: MapLibreMap, still: boolean) {
  const layer = new SeaLayer(still);
  interface Made { x: number; y: number; zoom: number; half: number }
  /** A shore that was worked out: its picture (null: no water near the middle), the water the waves meet it on, and what it does to them. */
  interface Shore extends Made { /** Made before the ground's heights were all in: to be made again. */ early: boolean; picture: SeaShore | null; water: { wet: Uint8Array; size: number; cell: number } | null; bend: SeaBend | null; bentFor: string }
  let sea: DrawnSea | null = null, on: Shore | null = null, making: Made | null = null, seq = 0;
  /** The last ones made, newest first: a map that goes out again, or back, has its shore at once. */
  let held: Shore[] = [];
  /** Whether the 3D sea is called for now. */
  let wanted = false;
  const share = () => Math.min(1, Math.max(0, (map.getZoom() - CLOSE_FROM) / (CLOSE_TO - CLOSE_FROM)));

  /** The waves as the shore's work knows them: another way (5 degrees), or longer or shorter by a tenth, is another key. */
  function met(): { list: ShoreWave[]; key: string } | null {
    if (!sea) return null;
    const { waves, first } = sea, list: ShoreWave[] = [];
    for (let i = 0; i < waves.length / 4; i += first) { const e = waves[i * 4]!, s = waves[i * 4 + 1]!, turns = Math.hypot(e, s); if (waves[i * 4 + 2]) list.push({ e: e / turns, s: s / turns, long: (2 * Math.PI) / turns }); }
    return { list, key: list.map((w) => `${Math.round((Math.atan2(w.s, w.e) * 36) / Math.PI)} ${Math.round(Math.log(w.long) * 10)}`).join() };
  }
  /** What the shore does to the waves, worked out again only for other waves; until then the last stands. A new shore brings its own. */
  function bend(): void {
    const now = met(), at = on;
    if (!at?.water || !now || now.key === at.bentFor) return;
    at.bentFor = now.key;
    askBend({ ...at.water, waves: now.list }).then((b) => { if (at.bentFor !== now.key) return; at.bend = b; if (on === at) layer.setBend(b); }, (err: unknown) => { if (at.bentFor === now.key) at.bentFor = ''; console.warn('the waves at the shore are unavailable', err); });
  }

  const reachAt = (zoom: number, lat: number) => (REACH * metresPerPoint(zoom, lat)) / metresPerUnitAt(lat);
  /** Whether a shore is as sharp as a view needs and reaches round it. */
  const fits = (m: Shore, x: number, y: number, zoom: number) => !m.early && Math.abs(m.zoom - zoom) < 0.4 && Math.hypot(m.x - x, m.y - y) < m.half * 0.2;
  /** How much of a view's sheet a shore reaches over, 0 to 1. */
  const over = (m: Made, x: number, y: number, reach: number) => Math.min(1, Math.max(0, (m.half - Math.hypot(m.x - x, m.y - y)) / reach));
  /** The one held that shows the view best: it reaches over it, and is no blurrier than it must be. */
  function pick(): void {
    const c = map.getCenter(), zoom = map.getZoom(), x = mercX(c.lng), y = mercY(c.lat), reach = reachAt(zoom, c.lat), worth = (m: Shore) => Math.round(over(m, x, y, reach) * 10) - Math.min(6, Math.max(0, zoom - m.zoom));
    let best: Shore | null = null;
    for (const m of held) if (over(m, x, y, reach) > 0 && (!best || worth(m) > worth(best))) best = m;
    if (!best || best === on) return;
    on = best;
    layer.setBend(best.bend);
    layer.setShore(best.picture);
    bend();
  }

  /** The shore round the middle, unless one that is held does; then one for a map zoomed further out, kept ready for a pinch. */
  async function shore(): Promise<void> {
    // One on its way is left to finish, and the view looked at again after it: started over at every step of a long
    // pinch, none of them was ever done before the map stood still, and the sea shrank to a patch in the middle.
    if (making) return;
    const c = map.getCenter(), zoom = map.getZoom(), x = mercX(c.lng), y = mercY(c.lat), out = Math.max(CLOSE_FROM, zoom - FURTHER);
    if (!held.some((m) => fits(m, x, y, zoom))) await make(x, y, zoom, c.lat);
    else if (!map.isMoving() && zoom - out > 0.4 && !held.some((m) => fits(m, x, y, out))) await make(x, y, out, c.lat);
    else return;
    if (wanted) again();
  }
  async function make(x: number, y: number, zoom: number, lat: number): Promise<void> {
    const mine = ++seq, reach = REACH * metresPerPoint(zoom, lat), metre = metresPerUnitAt(lat), half = (reach * WIDER) / metre;
    const at = { x, y, zoom, half };
    making = at;
    try {
      const got = await waterShape([lonOf(x - half), latOf(y + half), lonOf(x + half), latOf(y - half)], zoom, SIZE, openWaters);
      if (mine !== seq) return;
      const n = got.width, tall = got.height, squares = (m: number) => ((m * Math.min(1, reach / FULL_REACH)) / (2 * half * metre)) * (n / 2);
      const cell = (2 * half * metre) / Math.floor(n / COARSER), waves = met();
      const p = await askShore({ water: { width: n, height: tall, data: got.data, km: (2 * half * metre) / 1000 / n }, wash: squares(WASH), surf: squares(SURF), coarser: COARSER, cell, waves: waves?.list ?? null });
      if (mine !== seq) return;
      const height = ([px, py]: [number, number]) => (map.getTerrain() ? map.queryTerrainElevation([lonOf(x - half + (px / n) * 2 * half), latOf(y - half + (py / tall) * 2 * half)]) : null);
      // The water's level: the middle one of a few places well out on it.
      const levels = p ? p.out.map(height).filter((z) => z !== null).sort((a, b) => a - b) : [];
      const done: Shore = {
        ...at, early: false, bend: p?.bend ?? null, bentFor: waves?.key ?? '', water: p && { wet: p.open, size: p.across, cell },
        picture: p && { x, y, half, size: n, data: p.data, level: levels[levels.length >> 1] ?? height(p.middle) ?? 0 },
      };
      held = [done, ...held.filter((m) => !m.early || !fits({ ...m, early: false }, x, y, zoom))].slice(0, KEEP);
      // The ground's heights still coming: the level is looked at again once they are in.
      if (!map.areTilesLoaded()) void map.once('idle', () => { if (!held.includes(done)) return; done.early = true; if (layer.showing) again(); });
      pick();
    } finally { if (mine === seq) making = null; }
  }

  let retry = 0;
  const again = () => {
    clearTimeout(retry);
    pick();
    // A piece of the map did not come: tried again in a while, as nothing else may ask.
    shore().catch((err) => { console.warn('the shore is unavailable', err); retry = window.setTimeout(() => { if (wanted) again(); }, RETRY_MS); });
  };

  return {
    layer,
    /** How much of the 3D sea shows at this zoom, 0 to 1. */
    share,
    /** The map moved, or the forecast's hour did. `here` null: no waves here. */
    update(here: SeaHere | null): void {
      const k = here ? share() : 0;
      layer.setShow(k);
      wanted = k > 0;
      if (!here || !k) return;
      const sun = mapSun.light(), up = sun && sun.altitude > 0 ? sun : { azimuth: 312, altitude: 53 }, a = (up.azimuth * Math.PI) / 180, h = (Math.max(18, up.altitude) * Math.PI) / 180;
      sea = drawnSea(here.trains, LEAST_POINTS * metresPerPoint(map.getZoom(), map.getCenter().lat));
      bend();
      layer.setSea(sea, {
        colour: (here.colour ?? waveRgb(here.h)).map((v) => v / 255) as [number, number, number], wind: here.wind, soft: here.soft ?? 0, glass: here.glass, tint: here.tint,
        light: [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)], night: sun ? rgb(sun.wash.colour) : [0, 0, 0], nightShare: sun?.wash.strength ?? 0,
      });
      again();
    },
    /** The layer was left: the shore is made again the next time. */
    forget(): void { making = on = null; held = []; ++seq; layer.setShore(null); },
  };
}
