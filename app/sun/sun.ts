// The Sun layer's map wiring: the UV fill for the hour under the cursor and
// the pin's hourly UV, both from NOAA's GFS map files through Open-Meteo
// (adapters/openmeteo-maps/uv.ts). It hands what it holds to the layer through
// core/sun/state; the layer never sees a provider. Sunrise, sunset and the
// moon need nothing from here: the layer works them out from the pin.
//
// The layer steps through the forecast's own hours, like the other weather
// layers; each hour reads the GFS step that holds it (hourly to 5 days, then
// every 3 hours). Hours when the sun is down over the whole screen, or at the
// pin, read no file: the UV is 0 then.
//
// Online only. Asked politely: the run's list again every 30 minutes, the
// map's box snapped to whole degrees and kept in memory, and the pin's hours
// read 4 files at a time.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { TypedRateLayer } from '../../render/grid-gl/typed-rate-layer';
import { uvDrawField, uvRenderStyle } from '../../layers/sun';
import { setSunState, sunState } from '../../core/sun/state';
import { sunAltitude } from '../../core/sun/astro';
import { gridRequests } from '../../core/geo/grid-request';
import type { GridField } from '../../core/vocabulary';
import { dayStart } from '../../core/time/window';
import { formatRunAge, runAgeHours } from '../../core/time/run-age';
import * as uv from '../../adapters/openmeteo-maps/uv';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { failureReason } from '../data/kept-fetch';
import { savedOnlyActive } from '../data/connection';
import { setupPinArrows } from './pin-arrows';
import './sun.css';

export interface SunOptions {
  settings(): Record<string, string | boolean>;
  pin(): { lat: number; lon: number } | null;
  /** New values: the readout, chart and details redraw. */
  onData(): void;
}

const RUN_TTL = 30 * 60_000;
/** Below this the sun gives no UV worth a file read (the model's own values are 0 there). */
const DARK_BELOW = -2;
/** The pin's hours: from the start of today to this far ahead. */
const PIN_DAYS = 7;
/** Grid spacing no finer than about 10 km: the model's cells are 13 km. */
const FINEST_ZOOM = 6.4;

const SOURCE = { short: uv.source.short, label: uv.source.label, gridKm: uv.source.gridKm };

export function setupSun(map: MapLibreMap, opts: SunOptions) {
  const fill = new TypedRateLayer('sun-grid', uvRenderStyle());
  const arrows = setupPinArrows(map);
  let active = false;
  let cursor: Date | null = null;
  let run: RunMetadata | null = null;
  let runAt = 0;
  let runLoading: Promise<RunMetadata | null> | null = null;
  let failure: string | null = null;

  const online = () => navigator.onLine && !savedOnlyActive();
  const clear = () => opts.settings().sky === 'clear';
  const variable = () => (clear() ? 'uv_index_clear_sky' : 'uv_index');

  async function loadRun(force = false): Promise<RunMetadata | null> {
    if (run && !force && Date.now() - runAt < RUN_TTL) return run;
    if (!online()) { failure = 'needs a connection'; return run; }
    if (runLoading) return runLoading;
    runLoading = (async () => {
      try {
        const got = await uv.fetchUvRun();
        if (!uv.hasUv(got)) throw new Error('the GFS files no longer list the UV index');
        const fresh = !run || run.referenceTime.getTime() !== got.referenceTime.getTime();
        run = got;
        runAt = Date.now();
        failure = null;
        setSunState({ run: got.referenceTime, source: SOURCE });
        if (fresh) { fields.clear(); pinKey = ''; }
      } catch (err) {
        console.warn('GFS UV run unavailable', err);
        failure = failureReason(err);
      } finally {
        runLoading = null;
      }
      return run;
    })();
    return runLoading;
  }

  // ---- The map fill -------------------------------------------------------------
  const fields = new Map<string, Promise<GridField | null>>();
  let fillSeq = 0;

  function viewBox(margin = 0.25): [number, number, number, number] {
    const b = map.getBounds();
    const px = (b.getEast() - b.getWest()) * margin, py = (b.getNorth() - b.getSouth()) * margin;
    return [b.getWest() - px, b.getSouth() - py, b.getEast() + px, b.getNorth() + py];
  }

  /** True when the sun is down everywhere on screen (nine places looked at). */
  function darkOnScreen(t: Date): boolean {
    const b = map.getBounds();
    for (const fx of [0, 0.5, 1]) for (const fy of [0, 0.5, 1]) {
      const lon = b.getWest() + (b.getEast() - b.getWest()) * fx, lat = b.getSouth() + (b.getNorth() - b.getSouth()) * fy;
      if (sunAltitude(t, Math.max(-85, Math.min(85, lat)), lon) > DARK_BELOW) return false;
    }
    return true;
  }

  async function showFill(t: Date, moving: boolean) {
    const mine = ++fillSeq;
    if (!online()) { fill.setFields([]); setSunState({ view: [] }); return; }
    if (moving) return;
    if (darkOnScreen(t)) {
      fill.setFields([]);
      setSunState({ view: [] });
      document.body.dataset.sunFill = 'dark';
      opts.onData();
      return;
    }
    const r = await loadRun();
    if (mine !== fillSeq || !active) return;
    const step = r ? uv.stepFor(r, t) : null;
    const req = gridRequests(viewBox(), Math.min(map.getZoom(), FINEST_ZOOM))[0];
    if (!r || !step || !req) {
      fill.setFields([]);
      setSunState({ view: [] });
      document.body.dataset.sunFill = 'none';
      opts.onData();
      return;
    }
    const v = variable();
    const key = `${v}|${r.referenceTime.toISOString()}|${step.toISOString()}|${req.key}`;
    let p = fields.get(key);
    if (!p) {
      p = uv.fetchUvField(r, step, req, v).catch((err) => { fields.delete(key); console.warn('no UV field', err); return null; });
      fields.set(key, p);
      if (fields.size > 24) fields.delete(fields.keys().next().value!);
    }
    const field = await p;
    if (mine !== fillSeq || !active) return;
    if (!field) { fill.setFields([]); document.body.dataset.sunFill = 'error'; opts.onData(); return; }
    fill.setFields([uvDrawField(field, `${req.key}|${v}`, clear())]);
    document.body.dataset.sunFill = 'ready';
    // In view: the cells on screen.
    const b = map.getBounds();
    const vals = field.values[v];
    const cells: { lon: number; lat: number; value: number }[] = [];
    if (vals) {
      for (let j = 0; j < field.ny; j++) {
        const lat = field.bbox[1] + ((j + 0.5) / field.ny) * (field.bbox[3] - field.bbox[1]);
        if (lat < b.getSouth() || lat > b.getNorth()) continue;
        for (let i = 0; i < field.nx; i++) {
          const lon = field.bbox[0] + ((i + 0.5) / field.nx) * (field.bbox[2] - field.bbox[0]);
          const x = vals[j * field.nx + i];
          if (lon >= b.getWest() && lon <= b.getEast() && x !== undefined && Number.isFinite(x)) cells.push({ lon, lat, value: x });
        }
      }
    }
    setSunState({ view: cells });
    opts.onData();
  }

  // ---- The pin --------------------------------------------------------------------
  let pinKey = '';
  let pinSeq = 0;

  async function loadPin(force = false) {
    const p = opts.pin();
    if (!p) return;
    setSunState({ pin: { lat: p.lat, lon: p.lon }, source: SOURCE });
    if (!online()) { setSunState({ series: null, problem: 'The UV needs a connection' }); opts.onData(); return; }
    const r = await loadRun();
    if (!r) { setSunState({ series: null, problem: failure ? `GFS did not answer (${failure})` : 'Finding the GFS run…' }); opts.onData(); return; }
    const key = `${r.referenceTime.toISOString()}|${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
    if (key === pinKey && !force) return;
    pinKey = key;
    const mine = ++pinSeq;
    setSunState({ series: null, problem: null });
    opts.onData();
    const from = dayStart(new Date()).getTime(), to = Date.now() + PIN_DAYS * 86_400_000;
    const steps = r.validTimes
      .filter((x) => x.getTime() >= from && x.getTime() <= to)
      .map((x) => ({ time: x, dark: sunAltitude(x, p.lat, p.lon) < DARK_BELOW }));
    try {
      const series = await uv.fetchUvPoint(r, steps, p.lat, p.lon);
      if (mine !== pinSeq) return;
      setSunState({ series, problem: series.times.length ? null : 'No UV at the pin' });
      document.body.dataset.sunSeries = 'ready';
    } catch (err) {
      if (mine !== pinSeq) return;
      pinKey = '';
      console.warn('no UV at the pin', err);
      setSunState({ series: null, problem: `GFS did not answer (${failureReason(err)})` });
      document.body.dataset.sunSeries = 'error';
    }
    opts.onData();
  }

  /** The directions at the pin follow the layer, its switch, the pin and the cursor. */
  function syncArrows() {
    const p = opts.pin();
    arrows.show(active && opts.settings().arrows !== false && p && cursor ? { lat: p.lat, lon: p.lon, time: cursor } : null);
  }

  /** Called with every fill update: the layer is on screen (or not), at this cursor time. */
  function update(isActive: boolean, t: Date | null, moving = false) {
    const was = active;
    active = isActive;
    cursor = t;
    const p = opts.pin();
    setSunState({ cursor: t, pin: p ? { lat: p.lat, lon: p.lon } : null });
    syncArrows();
    if (!active) {
      if (was) { fill.setFields([]); ++fillSeq; }
      return;
    }
    if (!moving) void loadPin();
    if (t) void showFill(t, moving);
  }

  return {
    addLayers(fillBefore?: string) { map.addLayer(fill, fillBefore); },
    update,
    /** The time line's cursor moved without a fill update (the readout reads it). */
    setCursor(t: Date | null) { cursor = t; setSunState({ cursor: t }); syncArrows(); },
    pinMoved() {
      const p = opts.pin();
      setSunState({ pin: p ? { lat: p.lat, lon: p.lon } : null });
      syncArrows();
      if (active) void loadPin();
    },
    /** The forecast summary shows this layer's strip while another layer is on the map: load the pin's values anyway. */
    async forSummary() { await loadPin(); },
    /** A setting changed: the fill follows (the pin holds both values already). */
    changed() {
      syncArrows();
      fill.setFields([]);
      setSunState({ view: [] });
      if (active && cursor) void showFill(cursor, false);
    },
    /** The top bar's line: the run and its age, or why there is none. */
    ageLine(): { text: string; stale: boolean } {
      if (!online()) return { text: 'The UV needs a connection · sun and moon times still work', stale: true };
      if (!run) return failure ? { text: `GFS did not answer (${failure}) · tap to retry`, stale: true } : { text: 'Finding the GFS run…', stale: false };
      return { text: formatRunAge(run.referenceTime, new Date()), stale: runAgeHours(run.referenceTime, new Date()) >= 24 };
    },
    needsRetry: () => !run && failure !== null,
    retry() { void loadRun(true).then(() => { pinKey = ''; void loadPin(true); if (cursor) void showFill(cursor, false); }); },
    /** For tests and the details: what the layer holds now. */
    state: sunState,
  };
}
