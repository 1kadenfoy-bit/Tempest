// The animated wind, ready to join the app's map (Effects section).
//
// app/main.ts calls `setupEffects` once, in the map's `load` handler, and
// connects the Wind layer to `setOn`. The streaks start off and cost nothing
// while off: a hidden layer draws nothing, moves nothing and asks the map for
// no frames. On, they keep the map redrawing, so the map is never idle then.
//
// The streaks follow the forecast (Nov 27): `setForecastWind` takes the wind
// layer's own wind at the terrain over the view, so each streak moves in the
// direction and at the speed the forecast gives where it is, for the hour on
// the scrubber. Before the first forecast arrives the streaks wait (no made-up
// wind is shown). Their look comes from app/effects/wind-look.ts, and grows
// with the zoom.
//
// The clouds are the Clouds layer's (app/clouds, Dec 22 2026).
import type { Map as MapLibreMap } from 'maplibre-gl';
import { WindParticlesLayer } from '../../render/effects/wind-particles-layer';
import { shapeWind } from './shape-wind';
import type { MercatorWind } from '../map/wind-field';
import { PX_PER_KMH, WIND_LOOK, zoomScale } from './wind-look';
import { TERRAIN_3D_SOURCE } from '../map/terrain';

export type EffectId = 'wind';

export interface Effects {
  /** Turn the streaks on or off. */
  setOn(id: EffectId, on: boolean): void;
  isOn(id: EffectId): boolean;
  /** The forecast's wind over the view, for the streaks. */
  setForecastWind(w: MercatorWind): void;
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
  const wind = new WindParticlesLayer();
  const on: Record<EffectId, boolean> = { wind: false };

  // The forecast wind, shaped by the hills and gusts (app/effects/wind-look.ts).
  let forecast: MercatorWind | null = null;
  const look = WIND_LOOK;
  // The streaks grow with the zoom: faster and a little wider the further in (zoomScale).
  let speedScale = zoomScale(map.getZoom()).speed;
  const still = (_x: number, _y: number, out: Float32Array) => { out[0] = 0; out[1] = 0; };
  let base = still;
  const metresPerUnit = () => 40_075_016.686 * Math.cos((map.getCenter().lat * Math.PI) / 180);
  const clock = {
    seconds: () => performance.now() / 1000,
    groundMps: () => (forecast?.meanKmh ?? 0) * PX_PER_KMH * look.speedScale * speedScale * (metresPerUnit() / (512 * 2 ** map.getZoom())),
  };
  wind.setWind(shapeWind((x, y, out) => base(x, y, out), () => look, wind.grid, metresPerUnit, clock));
  const applyZoom = () => {
    const z = zoomScale(map.getZoom());
    speedScale = z.speed;
    wind.setLook({ pxPerKmh: PX_PER_KMH * z.speed, widthPx: look.widthPx * z.width });
  };
  wind.setLook({ count: look.count, trailSeconds: look.trailSeconds, brightness: look.brightness, speedScale: look.speedScale, clearance: look.clearance });
  applyZoom();
  map.on('zoom', applyZoom);
  // Nothing to draw until the forecast's wind has arrived.
  const syncWind = () => wind.setVisible(on.wind && forecast !== null);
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
    if (!on.wind) return;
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
  };
}
