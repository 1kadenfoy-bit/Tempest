// The layer pill at the top (Interface section): the layer's disc, name and the
// run's age, the Layers window it opens, the colour strip at its end with the
// whole legend a tap away, and the model or source button on the card with its
// menus. Moved out of app/main.ts; it reads
// the shared state in app/state.ts.
import { sidesOnScreen } from '../map/source-border';
import { S, app, $ } from '../state';
import { formatMinutesAgo } from '../../core/units/format';
import { ageText, formatRunAge, runAgeHours } from '../../core/time/run-age';
import { segmentAt } from '../../core/time/timeline';
import type { Hero } from '../../layers/contract';
import { MODELS as REGISTRY, modelForMapModel, type ModelId } from '../../adapters/openmeteo-maps/models';
import { bulletinAt } from '../../core/avalanche/danger';
import { avalanche } from '../../layers/avalanche';
import { tide } from '../../layers/tide';
import { waves } from '../../layers/waves';
import { rivers } from '../../layers/rivers';
import { airQuality } from '../../layers/air-quality';
import { clouds } from '../../layers/clouds';
import { sun } from '../../layers/sun';
import { features } from './feature-switches';
import { savedOnlyActive } from '../data/connection';
import { mapSettings, type MapSettings } from '../map/map-settings';
import { setupNotifications } from '../notify/centre';
import { allModels, checkAllRuns, mapTime, shownBox, tooOld, viewBox } from '../data/forecast';
import { placeNote, shownPlan, areaOf } from '../weather/source-plan';
import { touches } from '../../core/sources/area';
import { RADAR_REFRESH_MS, radarError, radarFetchedAt, radarFrames, radarHere, radarOffline, radarPlay } from '../radar/frames';
import { ATES_ICON } from '../avalanche/ates';
import { el } from './dom';
import { icons, type IconName } from './icons';
import { renderCard } from './cards';
import { bandsAt } from '../../core/elevation/bands';
import { menuOrder } from './layer-groups';
import { layerMenuBody } from './layer-menu';
import { mapAgeLine, mapSource } from './map-source';
import { source as avalancheSource } from '../../adapters/avalanche-canada/forecasts';
import { modelInfoBody, modelMenuBody, sourceMenuBody } from './model-menu';
import { howButton } from './method';
import { AUTO_METHOD } from '../data/method';
import { closePanel, isOpenFrom, openPanel } from './panel';
import { savePrefs } from './prefs';


/** A second legend line some layers add (the avalanche layer's terrain ratings); set once the layer's map wiring exists. */
export const atesThumb = document.createElement('button');
/** Turns the clouds see-through (Kaden, Dec 22 2026: the ground must still be readable under heavy cloud). */
export const cloudsThumb = document.createElement('button');
const avalancheArea = avalancheSource.area;
/** The avalanche layer's sources, listed in its source menu. Only Avalanche Canada so far. */
export const AVALANCHE_SOURCES = [{ id: 'avalanche-canada', label: 'Avalanche Canada', short: 'AvCan', detail: 'Forecasts · reports · terrain' }] as const;
export let extraLegend: (doc: Document) => HTMLElement | null = () => null;
export function renderLegend() {
  const more = S.active.id === 'avalanche' ? extraLegend(document) : null;
  $('legend-row').replaceChildren(S.active.legend(document), ...(more ? [more] : []));
  renderScaleStrip();
}

/** The layer's colours in small, on the card. */
function renderScaleStrip(): void {
  const scale = S.active.scale?.() ?? null, strip = $('scale-strip');
  if (!scale) { strip.replaceChildren(); openLegend(false); return; }
  const bars = el('span', 'scale-bars');
  bars.append(...scale.bars.map((b) => { const bar = el('span', 'scale-bar'); bar.style.background = b; return bar; }));
  strip.replaceChildren(el('span', '', scale.low), bars, el('span', '', scale.high));
}

/** The whole legend in the strip's place, while it is asked for. */
function openLegend(open: boolean): void {
  $('map-legend').hidden = !open;
  $('scale-strip').setAttribute('aria-expanded', String(open));
}

/** When the next update is due, in the top bar's words: "in ≈ 2 h", "any minute now", "late ≈ 1 h". */
export function nextText(dueMs: number, now = Date.now()): string {
  const min = Math.round((dueMs - now) / 60_000);
  if (min >= 90) return `in ${Math.round(min / 60)} h`;
  if (min >= 2) return `in ${min} min`;
  if (min >= -5) return 'any minute now';
  return `late ≈ ${Math.max(1, Math.round(-min / 60))} h`;
}

/**
 * The card's big number: the layer's own, or its readout split into number
 * and unit, with the readout's note as the chip.
 */
function heroNow(): Hero | null {
  if (!S.pin?.get()) return null;
  const pin = app.pinData();
  const i = app.seriesIndex();
  const settings = app.settingsFor(S.active);
  if (S.active.hero) return S.active.hero(pin, i, settings);
  const r = S.active.readout(pin, i, settings);
  if (!r.value || r.value === '…' || r.value === '–') return null;
  const m = /^([−+-]?[\d.,]+)\s*(.*)$/.exec(r.value);
  return { value: m ? m[1]! : r.value, unit: m ? m[2]! : '', chip: r.note ? { text: r.note, color: 'var(--ink-2)' } : undefined };
}

/** Card down's own part for a layer whose card down is not a time chart (Avalanche). */
function peekCard(start: Date, end: Date): HTMLElement | null {
  const t = S.cursor.time;
  const p = S.pin?.get();
  if (!t || !p || !S.active.peek) return null;
  const bands = bandsAt(p.lat, p.lng);
  const c = S.active.peek({ pin: app.pinData(), index: app.seriesIndex(), cursor: t, start, end, now: new Date(), bands, settings: app.settingsFor(S.active), binHours: S.scrubber.binHours });
  return c ? renderCard(c, bands, start, end) : null;
}

/** The active layer's upright switch over the map, on top of the round buttons (Kaden, Dec 25 2026: "rotate it so it's vertical"); none for a layer without one. */
export function syncMapSwitch(): void {
  const box = $('map-switch'), key = S.active.mapSwitch, set = S.active.settings.find((s) => s.key === key);
  box.hidden = !set || set.kind !== 'segmented';
  if (!set || set.kind !== 'segmented') { box.replaceChildren(); return; }
  const now = app.settingsFor(S.active)[set.key], layer = S.active;
  box.setAttribute('aria-label', set.title);
  box.replaceChildren(...set.options.map((o) => {
    const b = el('button', '', o.label);
    b.setAttribute('aria-pressed', String(o.value === now));
    b.addEventListener('click', () => app.setLayerSetting(layer, set.key, o.value));
    return b;
  }));
}

/** Point the shell's slots at the active layer. */
export function showLayer() {
  $('layer-name').textContent = S.active.title;
  const disc = $('layer-disc');
  disc.style.background = `var(--layer-${S.active.id}, var(--layer-neutral))`;
  disc.innerHTML = icons[`layer-${S.active.id}` as IconName] ?? '';
  renderLegend();
  syncAtesThumb();
  syncMapSwitch();
  if (S.mapReady) syncCloudsThumb();
  const weekDay = S.active.weekDay;
  S.scrubber.setLayer({
    chartLabel: S.active.chartLabel,
    drawChart: (ctx, w, h, start, end) => S.active.drawChart(ctx, w, h, app.pinData(), start, end, app.settingsFor(S.active)),
    summary: (start, c, end) => S.active.summary(app.pinData(), start, c, end, app.settingsFor(S.active)),
    ...(weekDay ? { weekDay: (a: Date, b: Date) => weekDay(app.pinData(), a, b) } : {}),
    frames: S.active.frames && { ...S.active.frames, play: radarPlay },
    daily: S.active.daily,
    ...(S.active.bars ? { bars: (start: Date, end: Date, binHours: number) => S.active.bars?.(app.pinData(), start, end, binHours, app.settingsFor(S.active)) ?? null } : {}),
    hero: () => heroNow(),
    lookback: S.active.lookback,
    ...(S.active.hours ? { hours: () => S.active.hours?.() ?? null } : {}),
    ...(S.active.facts ? { facts: (start: Date, end: Date) => S.active.facts?.(app.pinData(), app.seriesIndex(), start, end, app.settingsFor(S.active)) ?? [] } : {}),
    ...(S.active.peek ? { peek: (start: Date, end: Date) => peekCard(start, end) } : {}),
    bin: {
      // A layer with no bar size of its own takes the one nearest the span chosen before bar sizes.
      get: () => Number(S.prefs.layerSettings[S.active.id]?.bin) || S.active.binDefault,
      set: (h: number) => app.setLayerSetting(S.active, 'bin', String(h)),
      ...(S.active.binOptions ? { options: S.active.binOptions } : {}),
    },
  });
  // The source button is always shown, even where there is one source (radar names ECCC).
  $('model-pill').hidden = false;
  const source = ownSource();
  if (source) nameSource(source);
  document.body.dataset.layer = S.active.id;
  // A layer with its own card (Routes) shows it in place of the time bar.
  document.body.dataset.ownCard = String(!!S.active.ownCard);
  // The plain map's card is the place alone.
  document.body.dataset.mapOnly = String(!!S.active.mapOnly && !S.active.ownCard);
}
/** The source of a layer that has one of its own, not a forecast model; null for the rest. */
function ownSource(): string | null {
  if (S.active.frames) return 'ECCC radar';
  if (S.active.id === 'avalanche') { const p = S.pin?.get(); return p && bulletinAt(p.lng, p.lat)?.bulletin?.areaId.startsWith('us-') ? 'avalanche.org' : AVALANCHE_SOURCES[0]!.label; }
  if (S.active.id === airQuality.id) return S.air.short();
  if (S.active === tide) return S.tide.short();
  if (S.active === waves) return S.waves.short();
  if (S.active === rivers) return S.rivers.short();
  // The Sun layer's UV comes from one model.
  if (S.active === sun) return 'GFS';
  // The ground alone: Protomaps, or the satellite picture's maker.
  return S.active.mapOnly ? mapSource().short : null;
}

/**
 * The button on the card says where the pin's numbers come from (Kaden, Dec 24 2026: "the pin forecast should
 * indicate which data source it uses"), on Auto too. Its menu says whether Auto chose it.
 */
function nameSource(label: string): void {
  $('model-pill-label').textContent = label;
  modelBtn().setAttribute('aria-label', `Source: ${label}`);
}

/** The model of the pin's own value at the cursor: Auto hands over from one to the next along the time bar. */
function pinModel(): ModelId | null {
  const t = S.cursor.time?.getTime();
  const at = t === undefined ? undefined : S.series?.segments?.find((x) => x.from.getTime() <= t && t <= x.to.getTime());
  return at && at.model in REGISTRY ? (at.model as ModelId) : null;
}

export function renderRunAge() {
  if (S.active.frames) {
    // Radar: the newest frame's age (stale past 30 minutes), or why there is none.
    const el = $('run-age');
    const newest = radarFrames[radarFrames.length - 1];
    el.textContent = radarOffline() ? 'Radar · needs a connection'
      : !radarHere() ? 'Radar · no radar covers this area'
      : newest ? `${formatMinutesAgo(newest, new Date()).replace(' ago', ' old')} · next ${nextText(radarFetchedAt + RADAR_REFRESH_MS)}`
      : radarError ? 'Radar not reachable · tap to retry' : 'Finding the radar frames…';
    el.dataset.stale = String(!newest || radarOffline() || Date.now() - newest.getTime() > 30 * 60_000);
    return;
  } else if (S.active.id === 'avalanche') {
    if (!S.pin?.get()) return;
    // Avalanche: the pin's bulletin and its age, not a model run.
    const pinNow = S.pin!.get()!;
    const a = S.avy.ageLine(pinNow.lng, pinNow.lat);
    nameSource(ownSource()!);
    // The source button names Avalanche Canada, so the line keeps the age.
    $('run-age').textContent = a.text.replace(`${AVALANCHE_SOURCES[0]!.label} · issued `, 'Issued ');
    $('run-age').dataset.stale = String(a.stale);
    return;
  }
  if (S.active.mapOnly) {
    // The Map layer: how old the map shown is. It comes with the app, so there is no next update.
    nameSource(mapSource().short);
    $('run-age').textContent = mapAgeLine();
    $('run-age').dataset.stale = 'false';
    return;
  }
  if (S.active === sun) {
    const a = S.sun.ageLine();
    $('run-age').textContent = a.text;
    $('run-age').dataset.stale = String(a.stale);
    return;
  }
  if (S.active === tide || S.active === rivers) {
    const part = S.active === tide ? S.tide : S.rivers, a = part.ageLine();
    nameSource(part.short());
    $('run-age').textContent = a.text;
    $('run-age').dataset.stale = String(a.stale);
    return;
  }
  if (S.active === waves) {
    const a = S.waves.ageLine();
    nameSource(S.waves.short());
    $('run-age').textContent = a.text;
    $('run-age').dataset.stale = String(a.stale);
    return;
  }
  if (S.active.id === airQuality.id) {
    const a = S.air.ageLine();
    nameSource(S.air.short());
    $('run-age').textContent = a.text;
    $('run-age').dataset.stale = String(a.stale);
    return;
  }
  // The run of the model under the cursor; a missing model is named (visible fallback).
  const seg = S.cursor.time ? segmentAt(S.timeline, mapTime(S.cursor.time)) : S.timeline.segments[0];
  const r = seg ? S.runs[seg.model as ModelId] ?? S.run : S.run;
  if (!r) return;
  const el = $('run-age');
  // No connection, saved data only, or a saved copy: nothing can update, so no next update is promised.
  const offline = S.usingSaved || !navigator.onLine || savedOnlyActive();
  // A missing model is named; one whose newest run is too old counts as missing, and says so (task 6).
  const label = (m: string) => REGISTRY[m as ModelId]?.label ?? m;
  const old = S.timeline.missing.filter((m) => tooOld(m as ModelId)).map(label);
  const gone = S.timeline.missing.filter((m) => !tooOld(m as ModelId)).map(label);
  const missing = [...gone, ...old];
  const missingText = (gone.length ? ` · ${gone.join(', ')} unavailable` : '') + (old.length ? ` · ${old.join(', ')} too old` : '');
  // Where the sources are (Dec 5): both named at a border, or where a model picked by hand ends or reaches.
  const note = placeNote(shownPlan(), shownBox(), sidesOnScreen());
  const where = note ? ` · ${note}` : '';
  const model = (seg?.model ?? r.model) as ModelId;
  // How old the data is, and when the next run should arrive (one cycle after this one did).
  const due = r.lastModified.getTime() + (24 / REGISTRY[model].runsPerDay) * 3_600_000;
  // Just the age and the next update; the source button beside it says which data. A saved copy has no next update; a missing model is still named.
  el.textContent = `${ageText(runAgeHours(r.referenceTime, new Date()))} · ${offline ? 'offline' : `next ${nextText(due)}`}` + missingText + where;
  // Stale is shown, never hidden: a run over 12 h old turns the warning colour.
  el.dataset.stale = String(runAgeHours(r.referenceTime, new Date()) >= 12 || missing.length > 0);
  const name = seg ? label(seg.model) : modelForMapModel(r.model)?.label ?? r.model;
  const inUse = pinModel();
  nameSource(REGISTRY[choiceOf(S.active.id) as ModelId]?.label ?? (inUse ? label(inUse) : name));
  // For tests: the screen's chain (Auto by area), and the top bar's words on where the sources are.
  document.body.dataset.viewChain = S.viewChain.join(',');
  document.body.dataset.placeNote = note;
  // The model under the cursor, for tests, and the run the age is of.
  document.body.dataset.modelInView = String(seg?.model ?? r.model);
  document.body.dataset.ageRun = `${seg?.model ?? r.model}@${r.referenceTime.toISOString()}`;
}
export function syncAtesThumb() {
  atesThumb.hidden = S.active.id !== 'avalanche';
  atesThumb.setAttribute('aria-pressed', String(app.settingsFor(avalanche).ates === true));
}
/** The see-through button shows while clouds are on the map: their layer, or the map panel's switch. */
export function syncCloudsThumb() {
  const through = app.settingsFor(clouds).through === true;
  cloudsThumb.hidden = S.active !== clouds && !features.get('clouds');
  cloudsThumb.setAttribute('aria-pressed', String(through));
  S.clouds.setThrough(through);
}
// Model menu (04-ModelMenu) and model info (05-ModelInfo): grows from the model button.
export const modelBtn = () => $('model-pill');
/** The menu's first choice: the best model for each time, high resolution first (the same hand-over chain the app already uses). */
const AUTO = 'auto';
/** What is chosen for a layer: nothing chosen yet means Auto. */
const choiceOf = (layerId: string): string => S.prefs.layerModels[layerId] ?? AUTO;
/** Auto is on until a source or model is picked by hand. */
const autoOn = (layerId: string): boolean => choiceOf(layerId) === AUTO;
/** Remember a hand-picked source, or (null) go back to Auto. */
function rememberSource(layerId: string, id: string | null): void {
  if (id === null) S.prefs.layerModels = Object.fromEntries(Object.entries(S.prefs.layerModels).filter(([k]) => k !== layerId)); else S.prefs.layerModels[layerId] = id;
  savePrefs(S.prefs);
}
/** Auto, the source menu's first row, for any layer: every source with good data for the area, the best for each time. */
const autoRow = (layerId: string, onPick: () => void) => ({ current: autoOn(layerId), onPick });
export function modelAge(m: ModelId): string | null {
  const r = S.runs[m];
  return r ? formatRunAge(r.referenceTime, new Date()).split(' · ')[1] ?? null : null;
}
export function modelFacts(m: ModelId) {
  const r = S.runs[m];
  if (!r) return { latest: 'unavailable', next: '–' };
  const spec = REGISTRY[m];
  const hour = r.referenceTime.toISOString().slice(11, 13);
  const age = Math.round((Date.now() - r.referenceTime.getTime()) / 3_600_000);
  // The next run should arrive one cycle after this one did.
  const due = r.lastModified.getTime() + (24 / spec.runsPerDay) * 3_600_000;
  const left = Math.round((due - Date.now()) / 3_600_000);
  return { latest: `${hour}Z · ${age} h`, next: left >= 0 ? `≈ ${Math.max(1, left)} h` : `late ≈ ${-left} h` };
}
export function openModelInfo(spec: (typeof REGISTRY)[ModelId]) {
  openPanel({ origin: modelBtn(), title: spec.label, caption: spec.fullName, body: modelInfoBody(spec, modelFacts(spec.id)) });
}

/** Wires the buttons once the map, the pin and the safety layers exist (after the 3D switches, so the thumb buttons keep their order). */
export function setupTopBar(): void {
setupNotifications($('alert-badge'));
// The map panel's remembered choices go back on the map. Phones that only had the old Hillshade and Contours switches carry those over once.
{
  const saved: Record<string, string | boolean> = { ...S.prefs.mapSettings };
  if (!Object.keys(saved).length) {
    if (S.prefs.contours === false) saved.contours = false;
  }
  if (!S.prefs.hillshade || !S.prefs.contours) { S.prefs.hillshade = true; S.prefs.contours = true; savePrefs(S.prefs); }
  // Plain is gone (Kaden, Nov 22): a saved Plain is Terrain now.
  if (saved.ground === 'plain') saved.ground = 'shaded';
  // Trail names and peak heights are always on (Kaden, Nov 20).
  mapSettings.set({ ...(saved as Partial<MapSettings>), trailNames: true, peakHeights: true });
}
extraLegend = (doc) => S.avy.atesLegend(doc);
// The terrain ratings' quick switch: a round button with the thumb buttons,
// shown only while the avalanche layer is (no v8 design; the compass's shape).
// The same setting as the layer settings' switch.
atesThumb.className = 'thumb';
atesThumb.id = 'ates-toggle';
atesThumb.setAttribute('aria-label', 'Terrain complexity (ATES)');
atesThumb.innerHTML = ATES_ICON;
document.querySelector<HTMLElement>('.thumb-column')!.prepend(atesThumb);
atesThumb.addEventListener('click', () => app.setLayerSetting(avalanche, 'ates', app.settingsFor(avalanche).ates !== true));
syncAtesThumb();
// See through the clouds: one tap to a faint veil with the clouds' edges, one tap back. The same setting as the layer settings' switch.
cloudsThumb.className = 'thumb';
cloudsThumb.id = 'clouds-through';
cloudsThumb.setAttribute('aria-label', 'See through the clouds');
cloudsThumb.innerHTML = icons.cloudThrough;
document.querySelector<HTMLElement>('.thumb-column')!.prepend(cloudsThumb);
cloudsThumb.addEventListener('click', () => app.setLayerSetting(clouds, 'through', app.settingsFor(clouds).through !== true));
syncCloudsThumb();
// The Layers window: grows from the layer pill; built layers only. A layer with a card of
// its own (Routes) is the Find and Trips pages, opened from the plain Map layer's card.
$('scale-strip').addEventListener('click', () => openLegend(true));
$('map-legend').addEventListener('click', () => openLegend(false));
const layerBtn = $('layer-button');
// A sideways swipe over the pill goes to the next layer of the Layers window, or the one before; the row goes round.
const SWIPE_PX = 36;
let swipeFrom: { x: number; y: number } | null = null;
let swiped = false;
layerBtn.addEventListener('pointerdown', (e) => { swipeFrom = { x: e.clientX, y: e.clientY }; swiped = false; });
layerBtn.addEventListener('pointercancel', () => { swipeFrom = null; });
window.addEventListener('pointerup', (e) => {
  const from = swipeFrom;
  swipeFrom = null;
  if (!from) return;
  const dx = e.clientX - from.x;
  if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < 2 * Math.abs(e.clientY - from.y)) return;
  // The tap that ends a swipe is not a tap on the pill. One that never comes must not swallow the next.
  swiped = true;
  setTimeout(() => { swiped = false; }, 50);
  const row = menuOrder(S.layers), at = row.indexOf(S.active), step = dx < 0 ? 1 : -1;
  if (at < 0) return;
  closePanel();
  app.setActive(row[(at + step + row.length) % row.length]!);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) for (const part of layerBtn.children) part.animate([{ transform: `translateX(${24 * step}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'ease-out' });
});
layerBtn.addEventListener('click', (e) => {
  if (swiped) return;
  if ((e.target as HTMLElement).closest('#run-age') && S.active.frames && radarError) { void app.loadRadarFrames(true); return; }
  if ((e.target as HTMLElement).closest('#run-age') && S.active.id === 'avalanche' && S.avy.needsRetry()) { S.avy.retry(); return; }
  if ((e.target as HTMLElement).closest('#run-age') && S.active.id === airQuality.id && S.air.needsRetry()) { S.air.retry(); return; }
  if ((e.target as HTMLElement).closest('#run-age') && S.active === sun && S.sun.needsRetry()) { S.sun.retry(); return; }
  if ((e.target as HTMLElement).closest('#run-age') && S.active === tide && S.tide.needsRetry()) { S.tide.retry(); return; }
  if ((e.target as HTMLElement).closest('#run-age') && S.active === waves && S.waves.needsRetry()) { S.waves.retry(); return; }
  if ((e.target as HTMLElement).closest('#run-age') && S.active === rivers && S.rivers.needsRetry()) { S.rivers.retry(); return; }
  if ((e.target as HTMLElement).closest('#run-age') && document.body.dataset.run === 'error') { void app.loadRun(); return; }
  if (isOpenFrom(layerBtn)) { closePanel(); return; }
  app.warmLayers();
  const shape = layerBtn.closest<HTMLElement>('.topbar-main') ?? layerBtn;
  openPanel({
    origin: layerBtn,
    shape,
    title: 'Layers',
    caption: '',
    body: layerMenuBody(S.layers, S.active.id, (l) => { closePanel(); app.setActive(l); }, [
      { id: 'open-settings', icon: icons.gear, title: 'Settings', note: 'Units, time, light or dark, saved data', onPick: () => S.settings.open(layerBtn, shape) },
    ]),
  });
});

// The Map layer's status line and source follow the ground (Terrain or Satellite).
mapSettings.onChange(() => { if (S.active.mapOnly) { showLayer(); renderRunAge(); void app.updateFills(); } });
// The status line follows the connection coming and going.
window.addEventListener('online', () => renderRunAge());
window.addEventListener('offline', () => renderRunAge());
modelBtn().addEventListener('click', () => {
  if (isOpenFrom(modelBtn())) { closePanel(); return; }
  const layer = S.active;
  if (layer.id === 'avalanche') {
    // Issued data: the source menu, with Avalanche Canada as the one source.
    const at = S.pin?.get();
    const line = at ? S.avy.ageLine(at.lng, at.lat).text : '';
    const rows = AVALANCHE_SOURCES.map((src, i) => ({ ...src, current: i === 0 && !autoOn('avalanche'), age: line.startsWith(`${src.label} · issued `) ? line.slice(src.label.length + 10).replace(' · expired', ', expired') : 'as issued', elsewhere: !touches(avalancheArea, viewBox()) }));
    openPanel({ origin: modelBtn(), title: 'Source', caption: `For this layer · ${layer.title}`, body: sourceMenuBody(rows, (id) => { closePanel(); rememberSource(layer.id, id); showLayer(); renderRunAge(); }, autoRow(layer.id, () => { closePanel(); rememberSource(layer.id, null); showLayer(); renderRunAge(); })) });
    return;
  }
  if (layer.id === airQuality.id) {
    openPanel({ origin: modelBtn(), title: 'Source', caption: `For this layer · ${layer.title}`, body: sourceMenuBody(S.air.sourceRows().map((r) => ({ ...r, current: r.current && !autoOn(layer.id) })), (id) => {
      closePanel();
      rememberSource(layer.id, id);
      S.air.changed();
      showLayer();
      renderRunAge();
      void app.updateFills();
    }, autoRow(layer.id, () => {
      closePanel();
      rememberSource(layer.id, null);
      S.air.changed();
      showLayer();
      renderRunAge();
      void app.updateFills();
    })) });
    return;
  }
  if (layer.mapOnly) {
    // The Map layer: Auto, then the source of the ground shown (Interface rules 3 and 4; no v8 design, the radar menu's form).
    const src = mapSource();
    openPanel({ origin: modelBtn(), title: 'Source', caption: `For this layer · ${layer.title}`, body: sourceMenuBody([
      { id: src.id, label: src.label, detail: src.detail, age: src.age, current: !autoOn(layer.id) },
    ], (id) => { closePanel(); rememberSource(layer.id, id); showLayer(); renderRunAge(); }, autoRow(layer.id, () => { closePanel(); rememberSource(layer.id, null); showLayer(); renderRunAge(); })) });
    return;
  }
  if (layer === sun) {
    // The UV: one model, listed so the button always has a menu (the radar menu's form; no v8 design).
    openPanel({ origin: modelBtn(), title: 'Source', caption: `For this layer · ${layer.title}`, body: sourceMenuBody([
      { id: 'gfs-uv', label: 'NOAA GFS', detail: 'UV index with clouds and clear sky · 13 km · 16 days', age: S.sun.ageLine().text, current: !autoOn(layer.id) },
    ], (id) => { closePanel(); rememberSource(layer.id, id); showLayer(); renderRunAge(); }, autoRow(layer.id, () => { closePanel(); rememberSource(layer.id, null); showLayer(); renderRunAge(); }), 'The only model in the app’s set that forecasts the UV. Sun and moon times are worked out on the phone.') });
    return;
  }
  if (layer === tide) {
    // Every part has one source; Auto uses each where it has data.
    openPanel({ origin: modelBtn(), title: 'Source', caption: `For this layer · ${layer.title}`, body: sourceMenuBody(S.tide.sourceRows().map((r) => ({ ...r, current: false })), () => closePanel(), { current: true, onPick: () => closePanel() }, 'They work together: the tide from the stations, the weather’s part from the forecast, and the gauges up the river.') });
    return;
  }
  if (layer === waves) {
    openPanel({ origin: modelBtn(), title: 'Source', caption: `For this layer · ${layer.title}`, body: sourceMenuBody(S.waves.sourceRows().map((r) => ({ ...r, current: false })), () => closePanel(), { current: true, onPick: () => closePanel() }, 'They work together: the finest wave model that reaches a place, and the wind on lakes and inlets that none of them reach.') });
    return;
  }
  if (layer === rivers) {
    openPanel({ origin: modelBtn(), title: 'Source', caption: `For this layer · ${layer.title}`, body: sourceMenuBody(S.rivers.sourceRows().map((r) => ({ ...r, current: false })), () => closePanel(), { current: true, onPick: () => closePanel() }, 'They work together: the gauges for what the rivers do now, the Centre’s forecast for the days ahead, and the gauges nearby for a river without one.') });
    return;
  }
  if (layer.frames) {
    // Observed data: one source, listed so the button always has a menu.
    const newest = radarFrames[radarFrames.length - 1];
    openPanel({ origin: modelBtn(), title: 'Source', caption: `For this layer · ${layer.title}`, body: sourceMenuBody([
      { id: 'eccc-radar', label: 'ECCC radar', detail: 'Observed rain and snow · new picture every 6 min', age: newest ? formatMinutesAgo(newest, new Date()) : 'not loaded', current: !autoOn(layer.id), elsewhere: !radarHere() },
    ], (id) => { closePanel(); rememberSource(layer.id, id); showLayer(); }, autoRow(layer.id, () => { closePanel(); rememberSource(layer.id, null); showLayer(); })) });
    return;
  }
  const choice = choiceOf(layer.id);
  // Every model the layer can show (Dec 5): those reaching the view first (Auto's chain for it, then the rest by grid), the others under "Elsewhere".
  const box = viewBox();
  const reaching = (m: ModelId) => touches(areaOf(m), box);
  const chainFirst = [...S.viewChain, 'ecmwf' as ModelId];
  const rank = (m: ModelId) => { const i = chainFirst.indexOf(m); return i >= 0 ? i : 100 + REGISTRY[m].gridKm; };
  const ordered = allModels().sort((a, b) => rank(a) - rank(b));
  const rowsNow = (checking: boolean) => ordered.map((m) => ({
    spec: REGISTRY[m], age: checking && !S.runs[m] ? undefined : modelAge(m), stale: tooOld(m), current: m === choice,
    elsewhere: !reaching(m),
  }));
  const pick = (spec: (typeof REGISTRY)[ModelId] | null) => {
    closePanel();
    S.prefs.layerModels[layer.id] = spec ? spec.id : AUTO;
    savePrefs(S.prefs);
    app.rebuildTimeline();
    renderRunAge();
    S.series = null;
    document.body.dataset.series = '';
    app.renderReadout();
    void app.updateFills();
    void app.loadSeries();
  };
  const list = (checking: boolean) => {
    const all = modelMenuBody(rowsNow(checking), choice === AUTO, pick, openModelInfo);
    all.append(howButton(AUTO_METHOD));
    return all;
  };
  const body = list(true);
  openPanel({ origin: modelBtn(), title: 'Model', caption: `For this layer · ${layer.title}`, body });
  // Each model's newest run, so every row shows its age (one small request per model not asked yet).
  void checkAllRuns().then(() => {
    if (!body.isConnected) return;
    body.replaceWith(list(false));
  });
});
}
