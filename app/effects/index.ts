// The animated wind, ready to join the app's map (Effects section).
//
// app/main.ts calls `setupEffects` once, in the map's `load` handler, and
// connects the Wind layer to `setOn`. The streaks start off and cost nothing
// while off: a hidden layer draws nothing, moves nothing and asks the map for
// no frames. On, they have the map redrawn 30 times a second, and stand still
// under a card or window (app/effects/calm.ts).
//
// The streaks follow the forecast (Nov 27): `setForecastWind` takes the wind
// layer's own wind at the terrain over the view, so each streak moves in the
// direction and at the speed the forecast gives where it is, for the hour on
// the scrubber. Before the first forecast arrives the streaks wait (no made-up
// wind is shown). Their look and pace come from app/effects/wind-look.ts.
//
// The clouds are the Clouds layer's (app/clouds, Dec 22 2026).
import type { Map as MapLibreMap } from 'maplibre-gl';
import { WindParticlesLayer } from '../../render/effects/wind-particles-layer';
import { shapeWind, windClock } from './shape-wind';
import { alongShore } from '../tide/along-shore';
import type { MercatorWind } from '../map/wind-field';
import { CALM, restUnderCards } from './calm';
import { PX_PER_KMH, WIND_LOOK, clearanceAt, paceAt } from './wind-look';
import { solidToken } from '../theme/tokens';
import { hexRgb } from '../../core/avalanche/slopes';
import { metresPerPoint } from '../../core/geo/mercator';
import { metresPerUnitAt } from '../../render/globe';
import { TERRAIN_3D_SOURCE } from '../map/terrain';

export type EffectId = 'wind';

export interface Effects {
  /** Turn the streaks on or off. */
  setOn(id: EffectId, on: boolean): void;
  isOn(id: EffectId): boolean;
  /** The forecast's wind over the view, for the streaks. */
  setForecastWind(w: MercatorWind): void;
  /** Running water over the view (Tides): the streaks follow it in place of the wind, on any layer, until null. `wet`: where the map shows water; they keep to it. */
  setWater(w: MercatorWind | null, wet?: (x: number, y: number) => boolean | null): void;
}

/** The forecast wind at a map position: bilinear between grid cells, the edge's wind outside the grid. */
function sampler(w: MercatorWind) {
  return (x: number, y: number, out: Float32Array) => {
    const gx = Math.max(0, Math.min(w.cols - 1, ((x - w.x0) / (w.x1 - w.x0)) * (w.cols - 1)));
    const gy = Math.max(0, Math.min(w.rows - 1, ((y - w.y0) / (w.y1 - w.y0)) * (w.rows - 1)));
    const c0 = Math.min(w.cols - 2, Math.floor(gx)), r0 = Math.min(w.rows - 2, Math.floor(gy));
    const fx = gx - c0, fy = gy - r0, i = r0 * w.cols + c0;
    const lerp = (a: Float32Array) => (a[i]! * (1 - fx) + a[i + 1]! * fx) * (1 - fy) + (a[i + w.cols]! * (1 - fx) + a[i + w.cols + 1]! * fx) * fy;
    out[0] = lerp(w.u); out[1] = lerp(w.v);
  };
}

/**
 * Add the streaks to the map, hidden. `beforeId` is the layer they draw under
 * (the first label), so labels stay on top.
 */
export function setupEffects(map: MapLibreMap, beforeId: string | undefined): Effects {
  const wind = new WindParticlesLayer(CALM.windMs);
  restUnderCards();
  const on: Record<EffectId, boolean> = { wind: false };

  // The forecast wind, shaped by the hills and gusts (app/effects/wind-look.ts).
  let forecast: MercatorWind | null = null;
  let water: MercatorWind | null = null;
  const look = WIND_LOOK;
  /** Hills and gusts shape the wind; water runs as the forecast has it. */
  const waterLook = { ...look, terrain: 0, gusty: 0, gust: 0 };
  const still = (_x: number, _y: number, out: Float32Array) => { out[0] = 0; out[1] = 0; };
  /** White over the wind's colours; dark over the water's, which start pale in both themes. */
  const WHITE = [1, 1, 1] as const, DARK = hexRgb(solidToken('ink', 'light')).map((v) => v / 255) as [number, number, number];
  let base = still, run = still;
  const metresPerUnit = () => metresPerUnitAt(map.getCenter().lat);
  const clock = windClock(() => (water ?? forecast)?.meanKmh ?? 0, () => (water ?? forecast)?.meanFromDeg ?? 0,
    () => PX_PER_KMH * look.speedScale * paceAt(map.getZoom()) * metresPerPoint(map.getZoom(), map.getCenter().lat));
  wind.setWind(shapeWind((x, y, out) => (water ? run : base)(x, y, out), () => (water ? waterLook : look), wind.grid, metresPerUnit, clock));
  const applyZoom = () => {
    const zoom = map.getZoom();
    wind.setLook({ pxPerKmh: PX_PER_KMH * paceAt(zoom), clearance: clearanceAt(metresPerPoint(zoom, map.getCenter().lat)) });
  };
  wind.setLook({ count: look.count, trailSeconds: look.trailSeconds, longestPx: look.longestPx, brightness: look.brightness, speedScale: look.speedScale, widthPx: look.widthPx });
  applyZoom();
  map.on('zoom', applyZoom);
  // Nothing to draw until the forecast's wind has arrived.
  const syncWind = () => wind.setVisible(water !== null || (on.wind && forecast !== null));
  wind.setVisible(false);

  map.addLayer(wind, beforeId);
  // The browser tests read the streaks' frame rate here.
  (window as unknown as { tempestWind: WindParticlesLayer }).tempestWind = wind;
  // A frame-rate readout for checking the streaks on a phone: add ?fps to the address.
  if (new URLSearchParams(location.search).has('fps')) {
    const meter = document.createElement('div');
    meter.className = 'fps-meter';
    document.body.append(meter);
    setInterval(() => {
      const st = wind.stats();
      meter.textContent = st.fps ? `${Math.round(st.fps)} fps · ${st.workMs.toFixed(1)} ms a frame` : 'wind paused';
    }, 1000);
  }

  // The streaks follow the ground's height, read once the view has settled and its terrain has arrived.
  let timer = 0;
  const refreshSoon = () => {
    if (!on.wind && !water) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => wind.refreshGround(), 300);
  };
  map.on('moveend', refreshSoon);
  map.on('sourcedata', (e) => { if (e.sourceId === TERRAIN_3D_SOURCE) refreshSoon(); });

  return {
    setOn(id, value) {
      on[id] = value;
      syncWind();
      if (value) wind.refreshGround();
    },
    isOn: (id) => on[id],
    setForecastWind(w) {
      const first = forecast === null;
      forecast = w;
      base = sampler(w);
      if (first) syncWind();
    },
    setWater(w, wet = () => null) {
      if (!w && !water) return;
      const first = !water;
      water = w;
      run = w ? alongShore(sampler(w), wet, () => 1 / (512 * 2 ** map.getZoom())) : still;
      wind.setInk(w ? DARK : WHITE);
      wind.setLook({ hideStill: w !== null });
      syncWind();
      if (w && first) wind.refreshGround();
    },
  };
}
