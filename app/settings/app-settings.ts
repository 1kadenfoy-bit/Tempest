// App settings, wired: reads and remembers the choices (units, theme, saved
// data only), applies units and theme at start, follows the phone when the
// theme is "Like the phone", and opens the panel from the Layers window.
// The shell passes what to redraw; this file never reaches into the map.
import { setShowUtc, setUnitSystem, type UnitSystem } from '../../core/units/format';
import { closePanel, openPanel } from '../shell/panel';
import { S } from '../state';
import { afterSavedChange } from '../offline/wiring';
import { openSaveCard } from '../shell/save-card';
import { deleteArea } from '../offline/saved-areas';
import type { Prefs } from '../shell/prefs';
import { credits } from '../sources/credits';
import { applyTheme, prefersLight, resolveTheme, watchPhoneTheme, type ThemeChoice } from '../theme/theme';
import type { Theme } from '../theme/tokens';
import { settingsBody } from './settings-panel';
import { keptRecording } from '../perf/recording-kept';

export interface AppSettingsHooks {
  savePrefs(): void;
  /** Redraw every number on screen in the new units. */
  onUnits(): void;
  /** Recolour what is not CSS (the map, canvases) for the new theme. */
  onTheme(theme: Theme): void;
  /** The same effect as the switch in the saved areas list. */
  onSavedOnly(on: boolean): void;
  /** The base map's attribution, from its manifest. */
  basemapAttribution(): string;
}

export interface AppSettings {
  /** The theme on screen now. */
  theme(): Theme;
  /** Open the settings window from a button; `shape` is what it grows from when that is bigger. */
  open(origin: HTMLElement, shape?: HTMLElement): void;
}

/** Apply the remembered units and theme before anything draws. */
export function startAppSettings(prefs: Prefs, hooks: AppSettingsHooks): AppSettings {
  setUnitSystem(prefs.units);
  setShowUtc(!!prefs.utc);
  let shown: Theme = resolveTheme(prefs.theme, prefersLight());
  applyTheme(document, shown);

  const showTheme = () => {
    const next = resolveTheme(prefs.theme, prefersLight());
    if (next === shown) return;
    shown = next;
    applyTheme(document, shown);
    hooks.onTheme(shown);
  };
  watchPhoneTheme(() => { if (prefs.theme === 'system') showTheme(); });

  const open = (origin: HTMLElement, shape?: HTMLElement) => {
    openPanel({
      origin,
      ...(shape ? { shape } : {}),
      title: 'Settings',
      caption: 'Remembered on this phone',
      body: settingsBody({ units: prefs.units, theme: prefs.theme, utc: !!prefs.utc }, credits(hooks.basemapAttribution()), {
        setUnits: (u: UnitSystem) => {
          prefs.units = u;
          hooks.savePrefs();
          setUnitSystem(u);
          document.documentElement.dataset.units = u;
          hooks.onUnits();
        },
        setUtc: (on: boolean) => {
          prefs.utc = on;
          hooks.savePrefs();
          setShowUtc(on);
        },
        setTheme: (t: ThemeChoice) => {
          prefs.theme = t;
          hooks.savePrefs();
          showTheme();
        },
        saved: {
          areas: S.savedAreas,
          canSave: navigator.onLine && !!S.run && !S.usingSaved,
          // Settings close and the Save for offline card comes up over the home screen (Kaden, Nov 22).
          save: () => { closePanel(); openSaveCard(() => open(origin, shape)); },
          remove: async (a) => { await deleteArea(a); await afterSavedChange(); },
        },
        // The recorder loads when it is asked for (app/perf/recorder.ts).
        recording: {
          kept: keptRecording(),
          start: () => { closePanel(); void import('../perf/recorder').then((m) => m.startRecording(S)); },
          stop: () => { closePanel(); void import('../perf/recorder').then((m) => m.stopRecording()); },
          show: () => { closePanel(); void import('../perf/recorder').then((m) => m.showKept()); },
        },
        check: () => { closePanel(); void import('../perf/check').then((m) => m.openCheck(S)); },
      }),
    });
  };
  document.documentElement.dataset.units = prefs.units;

  return {
    theme: () => shown,
    open,
  };
}
