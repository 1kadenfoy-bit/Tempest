// Radar on the map (Weather section): the frames ECCC holds (last 3 h, every
// 6 minutes), the cursor's frame as ECCC's own picture, and what that frame
// shows at the pin. Online only. ECCC's composite is asked only where its
// declared area reaches the screen (globe task 10): elsewhere nothing is asked,
// nothing is drawn and the plain map shows. Moved out of app/main.ts; it reads the shared
// state in app/state.ts.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { S, app } from '../state';
import { onScreen } from '../map/on-screen';
import type { LayerSlots, RadarAtPin, RadarPoint } from '../../layers/contract';
import { radarLayer, shownOf, type RadarShown } from '../../layers/radar';
import { COVERAGE, PRODUCTS, PICTURE_BOX, fetchFrames, pictureUrl, radarAt, source as radarSource } from '../../adapters/eccc-radar/radar';
import { areaContains, boxOfBounds, touches } from '../../core/sources/area';
import { savedOnlyActive } from '../data/connection';
import { clearBorder, setCoverageBorder } from '../map/source-border';
import { recolour } from './recolour';
import { RadarPictures } from './pictures';
import { PictureLayer, type MercBox } from '../../render/grid-gl/picture-layer';
import { mercX, mercY } from '../../core/geo/mercator';

// Radar: ECCC's pictures, redrawn on the phone in the same colours as Precipitation (Kaden, Dec 15 2026; ./recolour.ts).
export const radarShown = (): RadarShown => shownOf(app.settingsFor(radar));
export const radar: LayerSlots = radarLayer(() => radarShown());
// ---- Radar frames: the times ECCC holds (last 3 h, every 6 min), and what the cursor's frame shows at the pin.
export let radarFrames: Date[] = [];
export let radarFor = '';
export let radarFetchedAt = 0;
export let radarError = false;
export const RADAR_REFRESH_MS = 6 * 60_000;
/** Values at the pin by product, place and frame (each frame is final once issued). */
export const radarPoints = new Map<string, RadarPoint | 'error'>();
export let radarPinTimer = 0;
export let radarRetried = '';
/** Whether the radar's area reaches the screen: where it does not, nothing is asked or drawn. */
export const radarHere = (): boolean => !S.map || touches(radarSource.area, boxOfBounds(onScreen(S.map)));
/** Whether the radar's area holds the pin. */
const radarAtPin = (p: { lat: number; lng: number }): boolean => areaContains(radarSource.area, p.lng, p.lat);
/** What the screen reached the last time the frames were asked for. */
let radarSeenHere = true;
/** Radar is online only: no signal, or saved data only, means none. */
export const radarOffline = () => S.usingSaved || savedOnlyActive() || !navigator.onLine;
export const radarPointKey = (lat: number, lng: number, t: Date) => `${radarShown()}|${lat.toFixed(4)},${lng.toFixed(4)}|${t.toISOString()}`;
// ECCC's pictures sit over the terrain and under the labels; in the app's precipitation colours, a little see-through so the map reads.
const pictureLayer = new PictureLayer('radar-pictures');
const pictures = new RadarPictures(pictureLayer, (time) => { document.body.dataset.radarFrame = new Date(time).toISOString(); });
const boxOf = (w: number, s: number, e: number, n: number): MercBox => [mercX(w), mercY(Math.min(85, n)), mercX(e), mercY(Math.max(-85, s))];
const PICTURES_REACH = boxOf(...PICTURE_BOX);
/** Adds the radar's pictures to the map, under this layer (the labels). */
export function addRadarLayer(map: MapLibreMap, beforeId: string | undefined): void { map.addLayer(pictureLayer, beforeId); pictureLayer.offWhenEmpty(); }
/** Another layer fills the map: no radar picture. */
export function hideRadar(): void { clearTimeout(loopTimer); pictures.clear(); }

/** The part of the world on screen, west to east without a break at the 180° line, on the turn of the world the radar is on. */
function viewBox(): MercBox {
  const b = onScreen(S.map), turn = Math.floor(((b.getWest() + b.getEast()) / 2 + 180) / 360) * 360;
  return boxOf(b.getWest() - turn, b.getSouth(), b.getEast() - turn, b.getNorth());
}

/** The frames Play goes through from this one: an hour of them, or as many as are left. */
function playedFrom(from: Date): number[] {
  const hour = (S.active.frames?.loopHours ?? 1) * 3_600_000;
  return radarFrames.map((f) => f.getTime()).filter((t) => t >= from.getTime() && t <= from.getTime() + hour);
}
/** Where Play's loop starts: an hour before the newest frame. */
const loopStart = (): Date => new Date((radarFrames.at(-1)?.getTime() ?? 0) - (S.active.frames?.loopHours ?? 1) * 3_600_000);

/** Play's frames are fetched once the map has been still this long, so pressing it starts the movie at once. */
const REST_MS = 1500;
let loopTimer = 0;

/** What Play waits for, so every frame is on the map before the next (Kaden, Dec 24 2026). */
export const radarPlay = {
  /** The pictures from this time on are here, or did not come. */
  ready: (from: Date, progress: (done: number, of: number) => void): Promise<void> => pictures.load(playedFrom(from), progress),
  /** The cursor's frame has been painted; false when its picture did not come. */
  shown: async (): Promise<boolean> => {
    if (!await pictures.shown()) return false;
    await new Promise<void>((done) => { S.map.once('render', () => done()); S.map.triggerRepaint(); });
    return true;
  },
};

export function radarPinData(): RadarAtPin | undefined {
  if (!S.active.frames) return undefined;
  const t = S.cursor.time && radarFrames.length ? S.cursor.time : null;
  const p = S.pin?.get();
  if (radarOffline()) return { frames: radarFrames, time: t, point: 'offline' };
  if (!radarHere()) return { frames: [], time: null, point: 'outside' };
  if (!radarFrames.length) return { frames: [], time: null, point: radarError ? 'error' : null };
  const series = p ? radarFrames.map((f) => ({ time: f, point: radarPoints.get(radarPointKey(p.lat, p.lng, f)) ?? null })) : undefined;
  return { frames: radarFrames, time: t, point: p && t ? radarPoints.get(radarPointKey(p.lat, p.lng, t)) ?? null : null, series };
}

/** The frames the cursor steps through while radar is shown: it stays on the newest unless moved back. */
export function setFrameSteps() {
  // Outside ECCC's area there are no frames: the cursor steps through the forecast's hours, so the time and the details still work.
  if (!radarHere()) { S.cursor.setSteps(S.timeline.steps, S.cursor.time ?? new Date()); S.scrubber.setTimeline({ seams: [] }); return; }
  const t = S.cursor.time;
  const onFrames = !!t && radarFrames.some((f) => f.getTime() === t.getTime());
  const atNewest = !t || !onFrames || (S.cursor.last && t.getTime() === S.cursor.last.getTime());
  S.cursor.setSteps(radarFrames, atNewest ? radarFrames[radarFrames.length - 1] : t);
  S.scrubber.setTimeline({ seams: [] });
}

/** Ask ECCC which frames it holds (once a frame, or now when `force`). */
export async function loadRadarFrames(force = false) {
  if (!S.active.frames) return;
  const shown = radarShown();
  if (radarOffline()) { app.renderRunAge(); app.renderReadout(); S.scrubber.refresh(); void app.updateFills(); return; }
  radarSeenHere = radarHere();
  if (!radarSeenHere) {
    // Outside ECCC's area: nothing is asked, and the frames it held are dropped (the scrubber has none here).
    radarFrames = []; radarFor = ''; radarError = false;
    setFrameSteps(); app.renderRunAge(); app.renderReadout(); S.scrubber.refresh();
    document.body.dataset.radar = 'outside';
    return;
  }
  if (!force && shown === radarFor && Date.now() - radarFetchedAt < RADAR_REFRESH_MS) return;
  if (shown !== radarFor) { radarFrames = []; setFrameSteps(); }
  try {
    const times = await fetchFrames(PRODUCTS[shown].layer);
    if (shown !== radarShown()) return;
    radarFrames = times;
    radarFor = shown;
    radarFetchedAt = Date.now();
    radarError = false;
  } catch (err) {
    console.warn('radar frames unavailable', err);
    radarError = true;
  }
  if (!S.active.frames) return;
  setFrameSteps();
  app.renderRunAge();
  app.renderReadout();
  S.scrubber.refresh();
  void app.updateFills();
  scheduleRadarPin();
  document.body.dataset.radar = radarFrames.length ? 'ready' : 'error';
}

/** The cursor's frame at the pin, once the cursor rests (not on every frame while playing). */
export function scheduleRadarPin() {
  clearTimeout(radarPinTimer);
  if (S.active.frames) radarPinTimer = window.setTimeout(() => { void loadRadarPin(); void loadRadarSeries(); }, 800);
}
export async function loadRadarPin() {
  const p = S.pin?.get();
  const t = S.cursor.time;
  if (!S.active.frames || !p || !t || radarOffline() || !radarFrames.some((f) => f.getTime() === t.getTime())) return;
  const key = radarPointKey(p.lat, p.lng, t);
  if (radarPoints.get(key) && radarPoints.get(key) !== 'error') return;
  // A pin outside ECCC's area is not asked about: "outside radar range".
  if (!radarAtPin(p)) { radarPoints.set(key, { covered: false, detected: false, rate: null, unit: null, kind: null, amount: null, amountUnit: null }); app.renderReadout(); S.scrubber.refresh(); return; }
  const v = await radarAt(radarShown(), p.lat, p.lng, t).catch((err) => { console.warn('radar at the pin', err); return 'error' as const; });
  radarPoints.set(key, v);
  if (radarPoints.size > 300) radarPoints.delete(radarPoints.keys().next().value!);
  // A dropped answer is asked for once more, a few seconds later.
  if (v === 'error' && radarRetried !== key) { radarRetried = key; radarPinTimer = window.setTimeout(() => void loadRadarPin(), 3000); }
  app.renderReadout();
  S.scrubber.refresh();
  void loadRadarSeries();
}

/** Which pin and product the frame-by-frame walk is for; a new one stops the old walk. */
let seriesFor = '';
/**
 * Every frame at the pin, newest first, one question at a time (the bars: one per frame, Kaden
 * Dec 15 2026). Each frame is final once issued, so each is asked once; a gap between questions
 * keeps the load on ECCC's service small.
 */
export async function loadRadarSeries() {
  const p = S.pin?.get();
  if (!S.active.frames || !p || radarOffline() || !radarFrames.length || !radarAtPin(p)) return;
  const walk = `${radarShown()}|${p.lat.toFixed(4)},${p.lng.toFixed(4)}|${radarFrames.at(-1)!.toISOString()}`;
  if (walk === seriesFor) return;
  seriesFor = walk;
  let since = 0;
  for (const f of [...radarFrames].reverse()) {
    if (seriesFor !== walk || !S.active.frames) return;
    const key = radarPointKey(p.lat, p.lng, f);
    const had = radarPoints.get(key);
    if (had && had !== 'error') continue;
    const v = await radarAt(radarShown(), p.lat, p.lng, f).catch(() => 'error' as const);
    radarPoints.set(key, v);
    if (++since % 4 === 0) S.scrubber.refresh();
    await new Promise((r) => setTimeout(r, 150));
  }
  if (radarPoints.size > 300) for (const k of [...radarPoints.keys()].slice(0, radarPoints.size - 300)) radarPoints.delete(k);
  if (seriesFor === walk) S.scrubber.refresh();
}

/** Show the cursor's frame, with the next ones loading behind it. `moving`: called under a moving map. */
export function showRadarFrame(moving = false) {
  // The screen crossed the edge of the radar's area: the frames are asked for again, or dropped.
  if (radarHere() !== radarSeenHere) { void loadRadarFrames(true); }
  const t = S.cursor.time;
  // Where ECCC's radar network ends (Canada and the US), a labelled line (Dec 5); range gaps inside it stay grey under the coverage veil.
  if (radarHere()) setCoverageBorder(S.map, radarSource.area, 'ECCC radar', 'ECCC radar ends here'); else clearBorder(S.map);
  if (!radarHere() || !t || !radarFrames.length || radarOffline()) { hideRadar(); return; }
  const shown = radarShown();
  const prod = PRODUCTS[shown];
  pictures.setSource(shown, {
    url: (time, p) => pictureUrl(prod.layer, prod.style, new Date(time), p.box, p.width, p.height),
    paint: (pixels) => recolour(pixels, shown),
  });
  // ECCC's coverage at the newest frame: where its radars reach (grey beyond), so gaps never read as dry.
  const newest = radarFrames[radarFrames.length - 1]!;
  pictures.setVeil(app.settingsFor(radar).coverage ? { key: newest.toISOString(), url: (p) => pictureUrl(COVERAGE.layer, COVERAGE.style, newest, p.box, p.width, p.height) } : null);
  pictures.setView(viewBox(), PICTURES_REACH, moving);
  pictures.show(t.getTime(), playedFrom(t).slice(1, 3));
  clearTimeout(loopTimer);
  if (!moving) loopTimer = window.setTimeout(() => void pictures.load(playedFrom(loopStart())), REST_MS);
  document.body.dataset.fill = 'ready';
}

