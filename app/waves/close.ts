// The sea in 3D, close in: the water round the middle of the map as the map
// has it, its level, and the waves the forecast has there, handed to the
// layer that draws them (render/effects/sea-layer.ts).
import type { Map as MapLibreMap } from 'maplibre-gl';
import { latOf, lonOf, mercX, mercY, metresPerPoint } from '../../core/geo/mercator';
import { waveRgb } from '../../core/waves/colours';
import { blurred, drawnSea, type DrawnTrain } from '../../core/waves/drawn';
import { joined, nearestWet, wet, type WaterGrid } from '../../core/waves/growth';
import { metresPerUnitAt } from '../../render/globe';
import { REACH, SeaLayer } from '../../render/effects/sea-layer';
import { rgb } from '../map/landscape-colours';
import { mapSun } from '../map/sun';
import { openWaters, waterShape } from '../tide/water-shape';

/** It comes in between these zooms, and the crests seen from a distance go. */
export const CLOSE_FROM = 12.8, CLOSE_TO = 13.3;
/** Squares along a side of the shore's picture, and how much further than the sheet it reaches. */
const SIZE = 1024, WIDER = 1.35;
/** Points of the screen between crests, at least: shorter waves are drawn longer. By whole zooms, so they hold still under a pinch. */
const LEAST_POINTS = 22;
/** How far the wash and the surf reach from the shore (m); less close in. */
const WASH = 26, SURF = 150, FULL_REACH = 3000;

/** After a failure the shore is asked for again (ms). */
const RETRY_MS = 5000;

/** What the forecast has at the middle of the map: height, the waves it is made of, and the wind (km/h). */
export interface SeaHere { h: number; trains: readonly DrawnTrain[]; wind: number }

export function setupClose(map: MapLibreMap, still: boolean) {
  const layer = new SeaLayer(still);
  interface Made { x: number; y: number; zoom: number; half: number }
  let made: Made | null = null, making: Made | null = null, seq = 0;
  /** Whether the 3D sea is called for now. */
  let wanted = false;
  const share = () => Math.min(1, Math.max(0, (map.getZoom() - CLOSE_FROM) / (CLOSE_TO - CLOSE_FROM)));

  /** The shore round the middle, unless the one held still reaches. */
  async function shore(): Promise<void> {
    const c = map.getCenter(), zoom = map.getZoom(), x = mercX(c.lng), y = mercY(c.lat);
    // One on its way for the same view is left to finish.
    if ([making ?? made].some((m) => m && Math.abs(m.zoom - zoom) < 0.4 && Math.hypot(m.x - x, m.y - y) < m.half * 0.2)) return;
    const mine = ++seq, reach = REACH * metresPerPoint(zoom, c.lat), metre = metresPerUnitAt(c.lat), half = (reach * WIDER) / metre;
    making = { x, y, zoom, half };
    const got = await waterShape([lonOf(x - half), latOf(y + half), lonOf(x + half), latOf(y - half)], zoom, SIZE, openWaters).finally(() => { if (mine === seq) making = null; });
    if (mine !== seq) return;
    made = { x, y, zoom, half };
    // The ground's heights still coming: the level is looked at again once they are in.
    if (!map.areTilesLoaded()) void map.once('idle', () => { if (mine === seq) { made = null; if (layer.showing) again(); } });
    // Lakes lie at other levels than the sea beside them: only the water nearest to the middle is lifted.
    const grid: WaterGrid = { width: got.width, height: got.height, data: got.data, km: (2 * half * metre) / 1000 / got.width };
    const at = nearestWet(grid, got.width / 2, got.height / 2, got.width / 4), own = at && joined(grid, at[0], at[1]);
    if (!own) { layer.setShore(null); return; }
    const n = got.width, tall = got.height, squares = (m: number) => ((m * Math.min(1, reach / FULL_REACH)) / (2 * half * metre)) * (n / 2);
    // The blurs at half the size: they are wide.
    const hw = n >> 1, hh = tall >> 1, small = new Uint8Array(hw * hh), whole = got.data.map((v, i) => (own.data[i] ? v : 0)), data = new Uint8Array(n * tall * 4);
    for (let j = 0; j < hh; j++) for (let i = 0; i < hw; i++) small[j * hw + i] = whole[2 * j * n + 2 * i]!;
    const wash = blurred(small, hw, hh, squares(WASH)), surf = blurred(small, hw, hh, squares(SURF));
    for (let j = 0; j < tall; j++) for (let i = 0; i < n; i++) { const q = Math.min(hh - 1, j >> 1) * hw + Math.min(hw - 1, i >> 1), k = (j * n + i) * 4; data[k] = whole[j * n + i]!; data[k + 1] = wash[q]!; data[k + 2] = surf[q]!; data[k + 3] = 255; }
    // The water's level: the middle one of a few places well out on it.
    const levels: number[] = [];
    for (let j = 0; map.getTerrain() && j < 24; j++) for (let i = 0; i < 24; i++) {
      const px = ((i + 0.5) / 24) * n, py = ((j + 0.5) / 24) * tall, k = Math.floor(py) * n + Math.floor(px);
      if (data[k * 4 + 2]! < 200 || !wet({ ...grid, data: whole }, px, py)) continue;
      const z = map.queryTerrainElevation([lonOf(x - half + (px / n) * 2 * half), latOf(y - half + (py / tall) * 2 * half)]);
      if (z !== null) levels.push(z);
    }
    levels.sort((a, b) => a - b);
    layer.setShore({ x, y, half, size: n, data, level: levels[levels.length >> 1] ?? (at && map.getTerrain() ? map.queryTerrainElevation([lonOf(x + (at[0] / n - 0.5) * 2 * half), latOf(y + (at[1] / tall - 0.5) * 2 * half)]) ?? 0 : 0) });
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
    /** The map moved, or the forecast's hour did. `sea` null: no waves here. */
    update(sea: SeaHere | null): void {
      const k = sea ? share() : 0;
      layer.setShow(k);
      wanted = k > 0;
      if (!sea || !k) return;
      const sun = mapSun.light(), up = sun && sun.altitude > 0 ? sun : { azimuth: 312, altitude: 53 }, a = (up.azimuth * Math.PI) / 180, h = (Math.max(18, up.altitude) * Math.PI) / 180;
      layer.setSea(drawnSea(sea.trains, LEAST_POINTS * metresPerPoint(Math.round(map.getZoom()), map.getCenter().lat)), {
        colour: waveRgb(sea.h).map((v) => v / 255) as [number, number, number], wind: sea.wind,
        light: [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)], night: sun ? rgb(sun.wash.colour) : [0, 0, 0], nightShare: sun?.wash.strength ?? 0,
      });
      again();
    },
    /** The layer was left: the shore is made again the next time. */
    forget(): void { made = making = null; ++seq; },
  };
}
