// The ?perf world tour (Performance section). After the app has loaded, it
// moves the map, the time and the menus by itself, the same way every time,
// and times each part: first in the mountains (Kaden, Dec 10: the start, his
// own place, panned over water and flat ground): it flies to Whistler and runs
// the Nov 27 parts there, zooms from one mountain out to the whole range and
// back, then does the same in Manning Park; then out to the globe, round it,
// into the Alps, across the 180° line, and back to Whistler. About seven
// minutes on a phone, on live weather. It puts back what it changes (camera,
// time, layer, 3D), and ends where it started.
//
// The map is moved with the map's own camera calls rather than fake touches
// (a page cannot make trusted touches on iOS); the drawing work per frame is
// the same as under a finger. Buttons are pressed with real clicks.
import type { AppState } from '../state';
import type { LayerSlots } from '../../layers/contract';
import { FrameRecorder, round, sleep, type FrameStats } from './frames';
import { drawCost, fly, move, pairSteps, settled, tap, type Runner, type StepResult } from './run';

/**
 * The mountains (Kaden, Dec 10): one mountain filling the screen at zoom 13.5,
 * the whole range around it at zoom 9: the zooms he uses most on a real day.
 */
/** Whistler Peak (2,182 m) and Whistler Village at the bottom (about 670 m), for the pin drops (rule 16). */
export const PINS = {
  peak: { name: 'peak', lng: -122.9569, lat: 50.0589 },
  village: { name: 'village', lng: -122.9574, lat: 50.1163 },
};

/** Waits for the next time `ready()` holds after a change to one of the body's markers (or the time runs out); ms after `t0`. */
function markAfter(t0: number, attrs: string[], ready: () => boolean, maxMs: number): Promise<number | null> {
  return new Promise((resolve) => {
    let done = false;
    const end = (v: number | null) => { if (done) return; done = true; obs.disconnect(); clearTimeout(timer); resolve(v); };
    const obs = new MutationObserver(() => { if (ready()) end(performance.now() - t0); });
    obs.observe(document.body, { attributes: true, attributeFilter: attrs, subtree: true });
    const timer = setTimeout(() => end(null), maxMs);
  });
}

/**
 * Drops the pin as a tap would, on the peak, in the village and on the peak
 * again (its forecast already read): how soon the pin shows its value, how
 * soon its whole forecast (chart, cards) is in, and the map's frames
 * meanwhile. The pin goes back where it was after; nothing is saved.
 */
export async function pinDrops(run: Runner, r: StepResult): Promise<void> {
  const { S } = run;
  const before = S.pin.get();
  const drops: { where: string; shownMs: number | null; forecastMs: number | null; readout: string }[] = [];
  run.rec.start();
  for (const [where, p] of [['peak', PINS.peak], ['village', PINS.village], ['peak again', PINS.peak]] as const) {
    const t0 = performance.now();
    const readoutReady = () => document.querySelector('.pin-readout')?.getAttribute('data-loading') === 'false';
    const shown = markAfter(t0, ['data-loading'], readoutReady, 30_000);
    const forecast = markAfter(t0, ['data-series'], () => document.body.dataset.series === 'ready', 60_000);
    S.pin.set({ lng: p.lng, lat: p.lat, kind: 'dropped', name: null });
    const [shownMs, forecastMs] = await Promise.all([shown, forecast]);
    drops.push({ where, shownMs: shownMs === null ? null : Math.round(shownMs), forecastMs: forecastMs === null ? null : Math.round(forecastMs), readout: document.querySelector('.pin-readout')?.textContent?.trim() ?? '' });
    await sleep(1500);
  }
  r.frames = run.rec.stop();
  if (before) S.pin.set(before);
  r.data = { drops };
  r.notes.push(drops.map((d) => `${d.where}: shown ${d.shownMs ?? '—'} ms, forecast ${d.forecastMs ?? '—'} ms (${d.readout})`).join(' · '));
}

export const MOUNTAINS = {
  /** Whistler and Blackcomb; out to the Garibaldi Ranges. */
  whistler: { peak: [-122.93, 50.07] as [number, number], range: [-122.85, 50.0] as [number, number], zoom: 11.5 },
  /** Frosty Mountain; out to the Cascades round Manning Park. */
  manning: { peak: [-120.85, 49.02] as [number, number], range: [-120.8, 49.1] as [number, number], zoom: 11.5 },
};

/** Where the world part goes. Live weather everywhere; each place has its own models (Auto by area). */
const PLACES = {
  globe: { center: [-110, 45] as [number, number], zoom: 1.6 },
  alps: { center: [7.75, 46.02] as [number, number], zoom: 10 },
  /** East of New Zealand, the 180° line in the middle of the screen. */
  pacific: { center: [179.6, -40.5] as [number, number], zoom: 5 },
};

/** Layers that set one of the ready marks the Runner times (`READY_MARKS` in run.ts). */
const MARKED = new Set(['precipitation', 'temperature', 'wind', 'radar', 'air-quality', 'avalanche']);
/** The body's marker of each layer that has one of its own. */
const OWN_MARK: Record<string, string> = { clouds: 'clouds', sun: 'sunFill', snow: 'snowMap', tide: 'tideMap', waves: 'wavesMap', rivers: 'rivers' };

export const hasOwnMark = (l: LayerSlots) => l.id in OWN_MARK;

/** What a layer's own marker says: null when it has none or is still loading. */
export const ownMark = (l: LayerSlots): string | null => {
  const said = OWN_MARK[l.id] ? document.body.dataset[OWN_MARK[l.id]!] : undefined;
  return said && said !== 'loading' ? said : null;
};

/** Waits for a layer without a ready mark: its own marker, if it has one, and every map piece in view. */
async function shownAfter(S: AppState, l: LayerSlots, since: number, maxMs: number): Promise<number | null> {
  await sleep(100);
  while (performance.now() - since < maxMs) {
    if ((!OWN_MARK[l.id] || ownMark(l)) && S.map.areTilesLoaded() && !S.map.isMoving()) return performance.now() - since;
    await sleep(20);
  }
  return null;
}

/**
 * Switches to a layer through the layer menu, the way a finger does, and times it.
 * `quiet`: also waits for the requests it goes on making in the background.
 */
export async function pickLayer(run: Runner, l: LayerSlots, quiet = true): Promise<Record<string, unknown>> {
  const { S, state } = run;
  const open = await tap(document.getElementById('layer-button'));
  await sleep(500);
  const tile = [...document.querySelectorAll<HTMLElement>('.panel .layer-tile')].find((b) => b.querySelector('.layer-tile-name')?.textContent === l.title) ?? null;
  const t0 = performance.now();
  const pick = await tap(tile);
  const sub = new FrameRecorder(S.map);
  sub.start();
  // Its picture: the layer's ready mark, or what stands in for one.
  const mark = MARKED.has(l.id) ? await run.readyAfter(t0, 15_000) : await shownAfter(S, l, t0, 15_000);
  const settle = await settled(S, quiet ? state : null, 15_000);
  const f = sub.stop();
  // A menu left open (no tile found) is closed, so the next part starts clean.
  document.querySelector<HTMLElement>('.panel .panel-close')?.click();
  return { layer: l.id, openMenuMs: open?.responseMs ?? null, pickMs: pick?.responseMs ?? null, readyMs: mark === null ? null : Math.round(mark), settleMs: settle === null ? null : Math.round(settle), worstFrameMs: f.worstMs, freezes: f.freezes };
}

/** Switches through `order`, noting each. */
async function switchLayers(run: Runner, r: StepResult, order: LayerSlots[]): Promise<void> {
  const switches: Record<string, unknown>[] = [];
  run.rec.start();
  for (const l of order) {
    const x = await pickLayer(run, l);
    switches.push(x);
    const ready = x.readyMs as number | null;
    r.notes.push(`${l.title}: ${ready === null ? 'no picture in 15 s' : `${round(ready / 1000, 1)} s`}, worst hitch ${x.worstFrameMs as number} ms`);
    await sleep(300);
  }
  r.frames = run.rec.stop();
  r.data.switches = switches;
}

/** Four one-second moves, about a third of the screen each, ending where it began. */
export async function pan(S: AppState, dx = 140, dy = 220): Promise<void> {
  for (const [x, y] of [[dx, 0], [0, dy], [-dx, 0], [0, -dy]] as const) await move(S, { offset: [0, 0], center: S.map.unproject([innerWidth / 2 + x, innerHeight / 2 + y]), duration: 1000 });
}

/** Flies to a place, timing the flight, then the time until its weather is drawn. */
async function arrive(run: Runner, r: StepResult, to: Parameters<AppState['map']['flyTo']>[0]): Promise<void> {
  const { S, state } = run;
  run.rec.start();
  await fly(S, { pitch: 0, bearing: 0, duration: 5000, ...to });
  r.frames = run.rec.stop();
  const arrived = performance.now();
  const weather = await run.readyAfter(arrived, 20_000);
  const settle = await settled(S, state, 20_000);
  r.data.weatherMs = weather === null ? null : Math.round(weather);
  r.data.settleMs = settle === null ? null : Math.round(settle);
  r.data.models = document.body.dataset.mapSources ?? '';
  r.notes.push(weather === null ? 'no weather drawn within 20 s of arriving' : `weather drawn ${round(weather / 1000, 1)} s after arriving${r.data.models ? ` (${String(r.data.models)})` : ''}`);
}

/**
 * One mountain to the whole range and back, twice: 3 s out, the weather
 * redrawn, 3 s in, the detail back. The frames out are the part's own; the
 * frames in, and how long each end took to draw its weather, are in `data`.
 */
export async function mountainToRange(run: Runner, r: StepResult, m: typeof MOUNTAINS.whistler): Promise<void> {
  const { S, state } = run;
  const pitch = S.map.getPitch(), bearing = S.map.getBearing();
  S.map.jumpTo({ center: m.peak, zoom: 13.5, pitch, bearing });
  await settled(S, state, 20_000);
  const outs: FrameStats[] = [], ins: FrameStats[] = [];
  const weatherOut: (number | null)[] = [], weatherIn: (number | null)[] = [];
  for (let k = 0; k < 2; k++) {
    run.rec.start();
    await move(S, { center: m.range, zoom: 9, duration: 3000 });
    outs.push(run.rec.stop());
    let t = performance.now();
    weatherOut.push(await run.readyAfter(t, 20_000));
    await settled(S, state, 15_000);
    run.rec.start();
    await move(S, { center: m.peak, zoom: 13.5, duration: 3000 });
    ins.push(run.rec.stop());
    t = performance.now();
    weatherIn.push(await run.readyAfter(t, 20_000));
    await settled(S, state, 15_000);
  }
  const ms = (x: number | null) => (x === null ? null : Math.round(x));
  r.frames = outs[0]!;
  r.data = { outAgain: outs[1], in: ins[0], inAgain: ins[1], weatherOutMs: weatherOut.map(ms), weatherInMs: weatherIn.map(ms) };
  const w = (x: number | null) => (x === null ? 'none in 20 s' : `${round(x / 1000, 1)} s`);
  r.notes.push(`out: ${outs.map((f) => `${f.fps} fps, worst ${f.worstMs} ms`).join('; ')}; weather ${weatherOut.map(w).join(', ')}`);
  r.notes.push(`in: ${ins.map((f) => `${f.fps} fps, worst ${f.worstMs} ms`).join('; ')}; weather ${weatherIn.map(w).join(', ')}`);
  S.map.jumpTo({ center: m.peak, zoom: m.zoom, pitch, bearing });
  await settled(S, state, 15_000);
}

/** Where the run started (the phone's own place), put back at the very end. */
let startView: Parameters<AppState['map']['jumpTo']>[0] | null = null;

/** Puts the camera back where the run started (after the feature check, which ends at Whistler). */
export function backToStart(run: Runner): void {
  if (startView) run.S.map.jumpTo(startView);
}

/** Open, the yardstick, the flight to Whistler and the drawing cost there: the start of every run. */
export async function runBasics(run: Runner): Promise<void> {
  const { S, state } = run;
  startView = { center: S.map.getCenter(), zoom: S.map.getZoom(), pitch: S.map.getPitch(), bearing: S.map.getBearing() };
  // 1. Open: the load times, and a few quiet seconds after.
  await run.step('Open', 'BC', async (r) => {
    r.data = { ...state.marks };
    run.rec.start();
    await sleep(3000);
    r.frames = run.rec.stop();
  });

  // A fixed piece of arithmetic, the same on every device, to compare this
  // processor with the build machine's (the kind of loop the app runs over
  // terrain pictures: 4 million pixels turned into heights).
  await run.step('Yardstick', 'BC', async (r) => {
    const n = 2048 * 2048;
    const px = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < px.length; i++) px[i] = (i * 2654435761) >>> 24;
    const out = new Float32Array(n);
    const times: number[] = [];
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      for (let i = 0; i < n; i++) out[i] = px[i * 4]! * 256 + px[i * 4 + 1]! + px[i * 4 + 2]! / 256 - 32768;
      times.push(performance.now() - t0);
    }
    r.data.ms = round(Math.min(...times), 1);
    r.notes.push(`${r.data.ms} ms`);
  });

  // Into the mountains, at the pitch and bearing the app opened with.
  await run.step('To Whistler', 'BC', async (r) => {
    await arrive(run, r, { center: MOUNTAINS.whistler.peak, zoom: MOUNTAINS.whistler.zoom, pitch: S.map.getPitch(), bearing: S.map.getBearing() });
  });

  // The drawing alone, flat and tilted (camera still, every frame redrawn).
  await run.step('Draw', 'BC', async (r) => {
    const pitch = S.map.getPitch(), bearing = S.map.getBearing();
    S.map.jumpTo({ pitch: 0, bearing: 0 });
    r.data.flat = await drawCost(S);
    S.map.jumpTo({ pitch: 55, bearing: 30 });
    r.data.tilted = await drawCost(S);
    S.map.jumpTo({ pitch, bearing });
    await settled(S, state, 10_000);
    const f = r.data.flat as { msPerFrame: number; cpuMs: number | null }, t = r.data.tilted as { msPerFrame: number; cpuMs: number | null };
    r.notes.push(`one frame takes ${f.msPerFrame} ms flat, ${t.msPerFrame} ms tilted`);
    if (f.cpuMs !== null) r.notes.push(`of which the main processor ${f.cpuMs} ms flat, ${t.cpuMs ?? '—'} ms tilted`);
  });
}

export async function runTour(run: Runner): Promise<void> {
  const { S, state } = run;
  // Where the tour starts, put back at the end.
  const home = { center: S.map.getCenter(), zoom: S.map.getZoom(), pitch: S.map.getPitch(), bearing: S.map.getBearing() };
  const homeIndex = S.cursor.index;
  const homeLayer = S.active;
  const rec = run.rec;

  // ---- BC: the Nov 27 parts ----

  // ---- Whistler: the Nov 27 parts, then one mountain to the range ----

  await run.step('Pan', 'BC', async (r) => {
    rec.start();
    await pan(S);
    r.frames = rec.stop();
    r.data.settleMs = await settled(S, state, 10_000);
  });

  // In by one and a half zoom levels and back out.
  await run.step('Pinch', 'BC', async (r) => {
    const z = S.map.getZoom();
    rec.start();
    await move(S, { zoom: z + 1.5, duration: 1200 });
    await move(S, { zoom: z, duration: 1200 });
    r.frames = rec.stop();
    r.data.settleMs = await settled(S, state, 10_000);
  });

  await run.step('Mountain to range', 'BC', (r) => mountainToRange(run, r, MOUNTAINS.whistler));

  // A pin on Whistler's peak, then down in the village, then back on the peak (Kaden, Dec 10, rule 16).
  await run.step('Pins at Whistler', 'BC', (r) => pinDrops(run, r));

  // Lean further and turn, then back. Where the map is flat (no graphics
  // chip), 3D is switched on for this step only.
  await run.step('Tilt 3D', 'BC', async (r) => {
    const turnedOn = !S.threeD.on();
    if (turnedOn) S.threeD.apply({ terrain: true, buildings: false });
    r.data.switchedOnForTest = turnedOn;
    rec.start();
    await move(S, { pitch: 55, bearing: 30, duration: 1500 });
    await move(S, { bearing: -30, duration: 2000 });
    const tilted = rec.stop();
    r.data.settleTiltedMs = await settled(S, state, 15_000);
    rec.start();
    await move(S, { pitch: home.pitch, bearing: home.bearing, duration: 1000 });
    r.data.flatten = rec.stop();
    r.frames = tilted;
    if (turnedOn) S.threeD.apply({ terrain: false, buildings: false });
    await settled(S, state, 10_000);
  });

  // Drag the time slider: a finger moving one step every 80 ms, 24 steps forward, then back.
  await run.step('Drag time', 'BC', async (r) => {
    const stepTimes: number[] = [];
    const off = S.cursor.subscribe(() => stepTimes.push(performance.now()));
    const start = S.cursor.index;
    rec.start();
    for (let i = 1; i <= 24; i++) { S.cursor.setIndex(start + i); await sleep(80); }
    for (let i = 23; i >= 0; i--) { S.cursor.setIndex(start + i); await sleep(80); }
    const fingerStop = performance.now();
    // From the finger's last step to the map showing it.
    const lastStep = stepTimes[stepTimes.length - 1] ?? fingerStop;
    const caught = await run.readyAfter(lastStep, 15_000);
    r.frames = rec.stop();
    off();
    const p = pairSteps(stepTimes, run.readyTimes, fingerStop);
    r.data = { ...p, catchUpMs: caught === null ? null : Math.round(caught) };
    r.notes.push(`${p.drawn} of ${p.steps} steps drawn while dragging`);
    r.notes.push(caught === null ? 'map never caught up (15 s)' : `caught up ${round(caught / 1000, 2)} s after the finger stopped`);
  });

  // Ten seconds of the play button.
  await run.step('Play', 'BC', async (r) => {
    const stepTimes: number[] = [];
    const off = S.cursor.subscribe(() => stepTimes.push(performance.now()));
    const btn = document.getElementById('play-button');
    rec.start();
    const t = await tap(btn);
    await sleep(10_000);
    const end = performance.now();
    if (S.cursor.index < S.cursor.count - 1) await tap(btn);
    r.frames = rec.stop();
    off();
    const p = pairSteps(stepTimes, run.readyTimes, end);
    r.data = { ...p, tap: t };
    r.notes.push(`${p.drawn} of ${p.steps} steps drawn`);
    if (p.medianDelayMs !== null) r.notes.push(`each step drawn ${round(p.medianDelayMs / 1000, 2)} s after it came`);
    S.cursor.setIndex(homeIndex);
    await settled(S, state, 10_000);
  });

  // Every layer, through the layer menu, then back.
  await run.step('Switch layers', 'BC', (r) => switchLayers(run, r, [...S.layers.filter((l) => l !== homeLayer && !l.mapOnly), homeLayer]));

  // Open and close each panel; time from the tap to the first frame after it.
  await run.step('Panels', 'BC', async (r) => {
    const taps: Record<string, unknown>[] = [];
    rec.start();
    for (const id of ['layer-button', 'model-pill', 'search-button', 'window-button']) {
      const open = await tap(document.getElementById(id));
      await sleep(700);
      const close = await tap(document.querySelector<HTMLElement>('.panel .panel-close'));
      await sleep(600);
      taps.push({ id, openMs: open?.responseMs ?? null, openCodeMs: open?.handlerMs ?? null, closeMs: close?.responseMs ?? null });
    }
    const up = await tap(document.getElementById('sheet-handle'));
    await sleep(800);
    const down = await tap(document.getElementById('sheet-handle'));
    await sleep(800);
    taps.push({ id: 'sheet', openMs: up?.responseMs ?? null, openCodeMs: up?.handlerMs ?? null, closeMs: down?.responseMs ?? null });
    r.frames = rec.stop();
    r.data.taps = taps;
    const all = taps.flatMap((t) => [t.openMs, t.closeMs]).filter((x): x is number => typeof x === 'number').sort((a, b) => a - b);
    if (all.length) r.notes.push(`taps answered in ${all[0]}–${all[all.length - 1]} ms (median ${all[Math.floor(all.length / 2)]})`);
  });

  // ---- Manning Park: a second range, the same zooms, and a pan ----

  await run.step('To Manning Park', 'BC', async (r) => {
    const waited = await run.politePause();
    if (waited) r.notes.push(`waited ${waited} s first for the forecast server's free limit`);
    await arrive(run, r, { center: MOUNTAINS.manning.peak, zoom: MOUNTAINS.manning.zoom, pitch: home.pitch, bearing: home.bearing });
  });

  await run.step('Manning: mountain to range', 'BC', (r) => mountainToRange(run, r, MOUNTAINS.manning));

  await run.step('Manning: pan', 'BC', async (r) => {
    rec.start();
    await pan(S);
    r.frames = rec.stop();
    r.data.settleMs = await settled(S, state, 10_000);
  });

  // ---- The world ----

  // Out from BC to the whole of North America on the globe.
  await run.step('Zoom out to the globe', 'World', async (r) => {
    rec.start();
    await fly(S, { ...PLACES.globe, pitch: 0, bearing: 0, duration: 4000 });
    r.frames = rec.stop();
    const arrived = performance.now();
    const weather = await run.readyAfter(arrived, 20_000);
    r.data.weatherMs = weather === null ? null : Math.round(weather);
    r.data.settleMs = await settled(S, state, 20_000);
    r.notes.push(weather === null ? 'no weather drawn within 20 s' : `weather drawn ${round(weather / 1000, 1)} s after arriving`);
  });

  // Round the globe: west across the 180° line, then on to Asia and Europe,
  // through the night side whatever the time.
  await run.step('Turn the globe', 'World', async (r) => {
    rec.start();
    await move(S, { center: [170, 40], duration: 2500 });
    await move(S, { center: [60, 40], duration: 2500 });
    r.frames = rec.stop();
    r.data.settleMs = await settled(S, state, 20_000);
  });

  // The weather layers on the whole globe.
  const forecast = S.layers.filter((l) => ['precipitation', 'temperature', 'wind'].includes(l.id));
  await run.step('Layers on the globe', 'World', (r) => switchLayers(run, r, [...forecast.filter((l) => l !== homeLayer), ...(forecast.includes(homeLayer) ? [homeLayer] : [])]));

  // Close in over Zermatt: Europe's own models (Auto by area).
  await run.step('Fly to the Alps', 'World', async (r) => {
    const waited = await run.politePause();
    if (waited) r.notes.push(`waited ${waited} s first for the forecast server's free limit`);
    r.data.waitedSeconds = waited;
    await arrive(run, r, { ...PLACES.alps });
  });

  await run.step('Pan in the Alps', 'World', async (r) => {
    rec.start();
    await pan(S);
    r.frames = rec.stop();
    r.data.settleMs = await settled(S, state, 15_000);
  });

  // One switch there and back (temperature, or precipitation when temperature is the setup's layer).
  await run.step('Layer in the Alps', 'World', async (r) => {
    const waited = await run.politePause();
    if (waited) r.notes.push(`waited ${waited} s first for the forecast server's free limit`);
    const other = forecast.find((l) => l.id === (homeLayer.id === 'temperature' ? 'precipitation' : 'temperature'));
    await switchLayers(run, r, other ? [other, homeLayer] : []);
  });

  // Across the 180° line east of New Zealand, where the map's two halves meet.
  await run.step('The 180° line', 'World', async (r) => {
    const waited = await run.politePause();
    if (waited) r.notes.push(`waited ${waited} s first for the forecast server's free limit`);
    await arrive(run, r, { ...PLACES.pacific });
    const flight = r.frames;
    rec.start();
    await move(S, { offset: [0, 0], center: S.map.unproject([innerWidth / 2 + 180, innerHeight / 2]), duration: 1500 });
    await move(S, { offset: [0, 0], center: S.map.unproject([innerWidth / 2 - 180, innerHeight / 2]), duration: 1500 });
    r.data.pan = rec.stop();
    if (flight) r.frames = flight;
    r.data.panSettleMs = await settled(S, state, 15_000);
  });

  // Back to Whistler: the detailed BC weather comes back.
  await run.step('Back to BC', 'World', async (r) => {
    const waited = await run.politePause();
    if (waited) r.notes.push(`waited ${waited} s first for the forecast server's free limit`);
    await arrive(run, r, { center: home.center, zoom: home.zoom, pitch: home.pitch, bearing: home.bearing });
  });

  // Back where the run started (the phone's own place).
  S.map.jumpTo(startView ?? home);
  S.cursor.setIndex(homeIndex);
  if (S.active !== homeLayer) await pickLayer(run, homeLayer);
  await runIdle(run);
}

/**
 * Not touching it: fifteen quiet seconds, after the map says it is idle.
 * Counts the map's draws, frame requests, downloads and changes to the page.
 * ?perf&idle=<seconds> waits longer (the build machine, to catch the app's slower timers).
 */
export async function runIdle(run: Runner): Promise<void> {
  const { S, state } = run;
  await settled(S, state, 15_000);
  // The map finishes on its own after a move (late pieces, fades): wait for it
  // to say it is idle, so the quiet step counts only work done while untouched.
  const idleWait = performance.now();
  const reachedIdle = await new Promise<boolean>((resolve) => {
    const t = setTimeout(() => resolve(false), 20_000);
    S.map.once('idle', () => { clearTimeout(t); resolve(true); });
    S.map.triggerRepaint();
  });
  const idleAfterMs = Math.round(performance.now() - idleWait);
  const idleSeconds = Number(new URLSearchParams(location.search).get('idle')) || 15;
  await run.step('Idle', 'BC', async (r) => {
    let rafCalls = 0;
    const realRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) => { rafCalls++; return realRaf.call(window, cb); };
    let draws = 0;
    const onRender = () => { draws++; };
    S.map.on('render', onRender);
    let changes = 0;
    const where = new Map<string, number>();
    const obs = new MutationObserver((recs) => {
      changes += recs.length;
      for (const m of recs) {
        const el = m.target instanceof Element ? m.target : m.target.parentElement;
        const k = el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${m.type === 'attributes' ? ` [${m.attributeName}]` : ''}` : '?';
        where.set(k, (where.get(k) ?? 0) + 1);
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const fetches0 = state.fetches.length;
    const res0 = performance.getEntriesByType('resource').length;
    await sleep(idleSeconds * 1000);
    window.requestAnimationFrame = realRaf;
    S.map.off('render', onRender);
    obs.disconnect();
    const downloads = Math.max(state.fetches.length - fetches0, performance.getEntriesByType('resource').length - res0);
    r.data = { mapIdleAfterMs: idleAfterMs, mapReachedIdle: reachedIdle, seconds: idleSeconds, mapDraws: draws, frameRequests: rafCalls, downloads, pageChanges: changes, changedWhere: Object.fromEntries([...where].sort((a, b) => b[1] - a[1]).slice(0, 8)), downloaded: state.fetches.slice(fetches0).map((f) => f.url.slice(0, 120)) };
    r.notes.push(`${draws} map draws, ${rafCalls} frame requests, ${downloads} downloads, ${changes} page changes in ${idleSeconds} s`);
  });
}
