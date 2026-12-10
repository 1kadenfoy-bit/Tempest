// The feature check of the ?perf speed test (?perf=features, or ?perf=all
// after the tour): what each feature of the map costs, one at a time (Kaden,
// Dec 5). At two fixed views, Whistler tilted in 3D and the whole globe, each
// feature that is on in this phone's setup is switched off, and each extra
// that is off (clouds, wind streaks, satellite...) is switched on, and for
// each the test times:
//   - one still frame, before and after (the main processor's part, which has
//     no floor, and the time between frames, which cannot read below one
//     screen refresh);
//   - a two-second pan with the change;
//   - the switch itself, until the map has settled.
// Then it puts the feature back. A second, quicker pass with the glow off
// times the still frames again, since the glow alone can hide the others'
// cost behind the screen refresh.
//
// Nothing is saved: every switch here is the map's own, held for the moment
// (feature switches are held, not set; the map panel's settings are changed
// without saving), and put back before the next.
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { AppState } from '../state';
import { tuning } from '../map/tuning';
import { mapSettings } from '../map/map-settings';
import { features } from '../shell/feature-switches';
import { stopwatch } from '../../core/perf/stopwatch';
import { round, sleep } from './frames';
import { drawCost, move, settled, type FeatureRow, type Runner } from './run';

type View = 'Whistler tilted' | 'Globe';

interface Feature {
  name: string;
  /** Whether it is on now. */
  on(S: AppState): boolean;
  set(S: AppState, on: boolean): void;
  /** Which views it shows in (the others skip it). */
  views: View[];
  /** Whether the test may switch it on when it is off (layer-hiding features can only be switched off). */
  canAdd: boolean;
}

/** A feature made of map layers: hidden and shown again, each layer put back as it was. */
function layers(name: string, test: (l: { id: string; type: string; source?: string }) => boolean, views: View[]): Feature {
  const was = new Map<string, 'visible' | 'none'>();
  // Every layer in drawing order, the app's own drawing layers too (the style's list leaves those out).
  const list = (map: MapLibreMap) => map.getLayersOrder().map((id) => map.getLayer(id)).filter((l): l is NonNullable<typeof l> => !!l && test(l as { id: string; type: string; source?: string }));
  return {
    name, views, canAdd: false,
    on: (S) => list(S.map).some((l) => (S.map.getLayoutProperty(l.id, 'visibility') ?? 'visible') !== 'none'),
    set: (S, on) => {
      for (const l of list(S.map)) {
        if (!on) { was.set(l.id, (S.map.getLayoutProperty(l.id, 'visibility') as 'visible' | 'none' | undefined) ?? 'visible'); S.map.setLayoutProperty(l.id, 'visibility', 'none'); }
        else S.map.setLayoutProperty(l.id, 'visibility', was.get(l.id) ?? 'visible');
      }
      if (on) was.clear();
    },
  };
}

/** A value of the settled tuning (the glow, the haze): to 0, and back. */
function tuned(name: string, key: 'bloom' | 'haze', views: View[]): Feature {
  let was = 0;
  return {
    name, views, canAdd: false,
    on: () => tuning.get()[key] > 0,
    set: (_S, on) => {
      if (!on) { was = tuning.get()[key]; tuning.set({ [key]: 0 }); }
      else tuning.set({ [key]: was });
    },
  };
}

/** One of the Map panel's feature switches, held for the moment (not saved). */
function held(name: string, id: 'clouds' | 'wind' | 'snowLine' | 'freezingLine', views: View[]): Feature {
  return {
    name, views, canAdd: true,
    on: () => features.get(id),
    // A hold keeps its first value: let go first (back to the saved choice), then hold only if that is not the one wanted.
    set: (_S, on) => { features.hold(id, null); if (features.get(id) !== on) features.hold(id, on); },
  };
}

/** 3D as the map panel sets it, without saving. */
const threeD = { terrain: false, buildings: false };
function three(name: string, key: 'terrain' | 'buildings', views: View[]): Feature {
  return {
    name, views, canAdd: true,
    on: () => threeD[key],
    set: (S, on) => { threeD[key] = on; S.threeD.apply({ ...threeD }, false); },
  };
}

const WEATHER_LAYERS = ['precip-grid', 'temperature-grid', 'wind-grid', 'temperature-ground', 'wind-ground', 'air-grid'];

const FEATURES: Feature[] = [
  tuned('Glow', 'bloom', ['Whistler tilted', 'Globe']),
  tuned('Haze and fog (3D)', 'haze', ['Whistler tilted']),
  three('3D terrain', 'terrain', ['Whistler tilted']),
  three('3D buildings', 'buildings', ['Whistler tilted']),
  {
    name: 'Sun (lit relief, night tint)', views: ['Whistler tilted', 'Globe'], canAdd: true,
    on: () => mapSettings.get().sun, set: (_S, on) => mapSettings.set({ sun: on }),
  },
  layers('Mountain shadows', (l) => l.id === 'sun-cast', ['Whistler tilted']),
  layers('Night side of the globe', (l) => l.id === 'sun-night-globe', ['Globe']),
  {
    name: 'Satellite ground', views: ['Whistler tilted'], canAdd: true,
    on: () => mapSettings.get().ground === 'satellite',
    set: (_S, on) => mapSettings.set({ ground: on ? 'satellite' : 'shaded' }),
  },
  layers('Water (waves, glints, shine)', (l) => ['water_waves', 'water_glint', 'water_shine'].includes(l.id), ['Whistler tilted', 'Globe']),
  layers('Terrain zones and glaciers', (l) => l.source === 'terrain-tiles', ['Whistler tilted']),
  layers('Hillshade', (l) => l.type === 'hillshade', ['Whistler tilted', 'Globe']),
  layers('Contour lines', (l) => l.id.startsWith('contour'), ['Whistler tilted']),
  layers('Labels and icons', (l) => l.type === 'symbol', ['Whistler tilted', 'Globe']),
  layers('Weather colours', (l) => WEATHER_LAYERS.includes(l.id), ['Whistler tilted', 'Globe']),
  held('Rain/snow line', 'snowLine', ['Whistler tilted', 'Globe']),
  held('Freezing line', 'freezingLine', ['Whistler tilted', 'Globe']),
  held('3D wind streaks', 'wind', ['Whistler tilted']),
  held('3D clouds', 'clouds', ['Whistler tilted']),
];

/** The two fixed views: Whistler and Blackcomb tilted in 3D (Kaden, Dec 10: mountains, not water and flat ground), and North America on the globe. */
const VIEWS: Record<View, { center: [number, number]; zoom: number; pitch: number; bearing: number }> = {
  'Whistler tilted': { center: [-122.93, 50.07], zoom: 11.5, pitch: 55, bearing: 30 },
  Globe: { center: [-100, 40], zoom: 1.6, pitch: 0, bearing: 0 },
};

/** Right by a third of the screen and back: two seconds. */
async function pan2(run: Runner) {
  const { S } = run;
  run.rec.start();
  await move(S, { offset: [0, 0], center: S.map.unproject([innerWidth / 2 + 130, innerHeight / 2]), duration: 1000 });
  await move(S, { offset: [0, 0], center: S.map.unproject([innerWidth / 2 - 130, innerHeight / 2]), duration: 1000 });
  return run.rec.stop();
}

/** The app's own busy time between two moments, frames left out (they are timed separately). */
function busyOutsideFrames(t0: number, t1: number): number {
  return round(stopwatch.between(t0, t1).steps.filter((x) => !x.name.startsWith('Frame:')).reduce((s, x) => s + x.ms, 0), 0);
}

async function measure(run: Runner, f: Feature, view: View, glowOff: boolean): Promise<FeatureRow> {
  const { S, state } = run;
  const change: 'off' | 'on' = f.on(S) ? 'off' : 'on';
  const row: FeatureRow = { feature: f.name, change, view, ...(glowOff ? { glowOff } : {}) };
  const t0r = performance.now();
  try {
    const before = await drawCost(S);
    const t0 = performance.now();
    f.set(S, change === 'on');
    const s = await settled(S, state, 15_000);
    row.switchMs = s === null ? null : Math.round(s);
    row.switchBusyMs = busyOutsideFrames(t0, performance.now());
    const after = await drawCost(S);
    row.frameCpuMs = [before.cpuMs, after.cpuMs];
    row.frameGapMs = [before.msPerFrame, after.msPerFrame];
    if (!glowOff) {
      row.pan = await pan2(run);
      await settled(S, state, 10_000);
    }
  } catch (err) {
    row.error = err instanceof Error ? err.message : String(err);
  } finally {
    f.set(S, change === 'off');
    await settled(S, state, 15_000);
  }
  const hidden = run.wake.hiddenBetween(t0r, performance.now());
  if (hidden > 0) row.interruptedSeconds = round(hidden, 1);
  return row;
}

export async function runFeatures(run: Runner): Promise<void> {
  const { S, state } = run;
  const home = { center: S.map.getCenter(), zoom: S.map.getZoom(), pitch: S.map.getPitch(), bearing: S.map.getBearing() };
  threeD.terrain = S.prefs.terrain3d;
  threeD.buildings = S.prefs.buildings3d;
  const rows: FeatureRow[] = [];
  run.result.features = rows;
  // &views=whistler or &views=globe, and &only=<words of feature names>, run part of the check (for finding a fault).
  const q = new URLSearchParams(location.search);
  const views = (Object.keys(VIEWS) as View[]).filter((v) => !q.get('views') || q.get('views')!.split(',').some((w) => v.toLowerCase().startsWith(w.toLowerCase())));
  const only = q.get('only')?.toLowerCase().split(',').filter(Boolean);
  for (const view of views) {
    const list = FEATURES.filter((f) => f.views.includes(view) && (f.on(S) || f.canAdd) && (!only || f === FEATURES[0] || only.some((w) => f.name.toLowerCase().includes(w))));
    await run.step(`Features: ${view}`, 'Features', async (r) => {
      const waited = await run.politePause();
      if (waited) r.notes.push(`waited ${waited} s first for the forecast server's free limit`);
      S.map.jumpTo(VIEWS[view]);
      await settled(S, state, 20_000);
      await sleep(1000);
      // The view as it is, for comparing each change with.
      const still = await drawCost(S);
      const base = await pan2(run);
      await settled(S, state, 10_000);
      r.data.base = { frameCpuMs: still.cpuMs, frameGapMs: still.msPerFrame, pan: base };
      r.frames = base;
      for (const f of list) {
        run.say(`${view}: ${f.name} ${f.on(S) ? 'off' : 'on'}`);
        rows.push(await measure(run, f, view, false));
      }
      r.notes.push(`${list.length} features timed`);
    });
    // The quick pass with the glow off: still frames only.
    const glow = FEATURES[0]!;
    if (!glow.on(S)) continue;
    await run.step(`Features: ${view}, glow off`, 'Features', async (r) => {
      glow.set(S, false);
      try {
        await settled(S, state, 10_000);
        const still = await drawCost(S);
        r.data.base = { frameCpuMs: still.cpuMs, frameGapMs: still.msPerFrame };
        for (const f of list.slice(1)) {
          run.say(`${view}, glow off: ${f.name} ${f.on(S) ? 'off' : 'on'}`);
          rows.push(await measure(run, f, view, true));
        }
      } finally {
        glow.set(S, true);
      }
      r.notes.push(`${list.length - 1} features timed with the glow off`);
    });
  }
  S.map.jumpTo(home);
  await settled(S, state, 15_000);
}
