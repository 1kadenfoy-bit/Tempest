// The sea in 3D, close in: the water round the middle of the map as the map
// has it, its level, and the waves the forecast has there, handed to the
// layer that draws them (render/effects/sea-layer.ts).
import type { Map as MapLibreMap } from 'maplibre-gl';
import { latOf, lonOf, mercX, mercY, metresPerPoint } from '../../core/geo/mercator';
import { waveRgb } from '../../core/waves/colours';
import { drawnSea, type DrawnSea, type DrawnTrain } from '../../core/waves/drawn';
import type { ShoreWave } from '../../core/waves/shore';
import { metresPerUnitAt } from '../../render/globe';
import { REACH, SeaLayer } from '../../render/effects/sea-layer';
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
/** Points of the screen between crests, at least: shorter waves are drawn longer. By whole zooms, so they hold still under a pinch. */
const LEAST_POINTS = 22;
/** How far the wash and the surf reach from the shore (m); less close in. */
const WASH = 26, SURF = 150, FULL_REACH = 3000;

/** After a failure the shore is asked for again (ms). */
const RETRY_MS = 5000;

/** What the forecast has at the middle of the map: height, the waves it is made of, and the wind (km/h). */
export interface SeaHere { h: number; trains: readonly DrawnTrain[]; wind: number; /** The water's colour when another layer's colours it (0 to 255); else the waves' height does. */ colour?: readonly number[] | undefined; /** How far their light and shade give way to those colours, 0 to 1. */ soft?: number | undefined; /** Only their light and shade, over the map's own water. */ glass?: boolean | undefined }

export function setupClose(map: MapLibreMap, still: boolean) {
  const layer = new SeaLayer(still);
  interface Made { x: number; y: number; zoom: number; half: number }
  /** The water the waves meet the shore on, and the waves the shore's work was last done for. */
  let water: { wet: Uint8Array; size: number; cell: number } | null = null, sea: DrawnSea | null = null, bentFor = '';
  let made: Made | null = null, making: Made | null = null, seq = 0;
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
    const now = met(), at = water;
    if (!at || !now || now.key === bentFor) return;
    bentFor = now.key;
    askBend({ ...at, waves: now.list }).then((b) => { if (water === at && bentFor === now.key) layer.setBend(b); }, (err: unknown) => { if (water === at && bentFor === now.key) bentFor = ''; console.warn('the waves at the shore are unavailable', err); });
  }

  /** The shore round the middle, unless the one held still reaches. */
  async function shore(): Promise<void> {
    const c = map.getCenter(), zoom = map.getZoom(), x = mercX(c.lng), y = mercY(c.lat);
    // One on its way for the same view is left to finish.
    if ([making ?? made].some((m) => m && Math.abs(m.zoom - zoom) < 0.4 && Math.hypot(m.x - x, m.y - y) < m.half * 0.2)) return;
    const mine = ++seq, reach = REACH * metresPerPoint(zoom, c.lat), metre = metresPerUnitAt(c.lat), half = (reach * WIDER) / metre;
    making = { x, y, zoom, half };
    try {
      const got = await waterShape([lonOf(x - half), latOf(y + half), lonOf(x + half), latOf(y - half)], zoom, SIZE, openWaters);
      if (mine !== seq) return;
      const n = got.width, tall = got.height, squares = (m: number) => ((m * Math.min(1, reach / FULL_REACH)) / (2 * half * metre)) * (n / 2);
      const cell = (2 * half * metre) / Math.floor(n / COARSER), waves = met();
      const p = await askShore({ water: { width: n, height: tall, data: got.data, km: (2 * half * metre) / 1000 / n }, wash: squares(WASH), surf: squares(SURF), coarser: COARSER, cell, waves: waves?.list ?? null });
      if (mine !== seq) return;
      made = { x, y, zoom, half };
      // The ground's heights still coming: the level is looked at again once they are in.
      if (!map.areTilesLoaded()) void map.once('idle', () => { if (mine === seq) { made = null; if (layer.showing) again(); } });
      if (!p) { layer.setShore(null); return; }
      const height = ([px, py]: [number, number]) => (map.getTerrain() ? map.queryTerrainElevation([lonOf(x - half + (px / n) * 2 * half), latOf(y - half + (py / tall) * 2 * half)]) : null);
      // The water's level: the middle one of a few places well out on it.
      const levels = p.out.map(height).filter((z) => z !== null).sort((a, b) => a - b);
      water = { wet: p.open, size: p.across, cell };
      bentFor = waves?.key ?? '';
      layer.setBend(p.bend);
      layer.setShore({ x, y, half, size: n, data: p.data, level: levels[levels.length >> 1] ?? height(p.middle) ?? 0 });
      bend();
    } finally { if (mine === seq) making = null; }
  }

  let retry = 0;
  const again = () => {
    clearTimeout(retry);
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
      sea = drawnSea(here.trains, LEAST_POINTS * metresPerPoint(Math.round(map.getZoom()), map.getCenter().lat));
      bend();
      layer.setSea(sea, {
        colour: (here.colour ?? waveRgb(here.h)).map((v) => v / 255) as [number, number, number], wind: here.wind, soft: here.soft ?? 0, glass: here.glass,
        light: [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)], night: sun ? rgb(sun.wash.colour) : [0, 0, 0], nightShare: sun?.wash.strength ?? 0,
      });
      again();
    },
    /** The layer was left: the shore is made again the next time. */
    forget(): void { made = making = null; ++seq; },
  };
}
