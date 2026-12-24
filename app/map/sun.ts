// The sun on the map (Maps section): where the sun is at the time you are
// looking at, so the hillshade is lit from it and the map darkens at night.
//
// Level 1, sun-lit relief: the hillshade takes the sun's direction and height.
// It is slope shading, not cast shadows: a valley floor behind a ridge still
// looks lit. Level 2, night tint: a dark wash under the weather fills, with a
// dusk band, so colour for data is never darkened. Level 3, the mountains' cast
// shadows (app/map/shadows.ts).
//
// Close in, the relief, the wash and the shadows follow the sun at the middle of
// the screen. Zoomed out (below zoom 8) the night follows each place's own sun,
// so the night side of the globe darkens along the real line between day and
// night (app/map/night.ts, rule 27).
//
// The time is the app's one time cursor (the scrubber), so dragging it moves
// the sun. The position is plain astronomy from the date, time and place
// (app/map/solar.ts); no data is fetched.
import type { Map as MapLibreMap } from 'maplibre-gl';
import { S } from '../state';
import { colorToken, type Theme } from '../theme/tokens';
import { mix } from './style-mix';
import { mapWater } from './style';
import { applySky } from './atmosphere';
import { applyWater } from './water';
import { castShadows } from './shadows';
import { nightGlobe, NIGHT_PICTURE_UNTIL } from './night';
import { tuning } from './tuning';
import { plainHillshade, satelliteLook, sunHillshade, type Paint } from './look';
import { SATELLITE_LAYER } from './satellite';
import { nightAmount, sunPosition } from './solar';

export { nightAmount, sunPosition } from './solar';

/** The strongest the night wash gets, as an opacity: dark enough to read as night, light enough to keep small streams and trails readable (0.5 hid them, Nov 27). */
const NIGHT_OPACITY = 0.45;
/** On the light theme the wash is lighter: a heavy one turns the map to grey fog. 0.32 read as dusk, not night (Nov 27). */
const NIGHT_OPACITY_LIGHT = 0.42;
const NIGHT_LAYER = 'sun-night';

type Listener = (on: boolean) => void;

/** The night wash: on the dark theme the dark water token; on light a deep blue-grey, lighter, because a heavy dark wash over a light map only turns it to grey fog. */
const nightWash = (theme: Theme) => (theme === 'dark'
  ? { colour: colorToken('water', 'dark'), strongest: NIGHT_OPACITY }
  : { colour: mix(colorToken('ink', 'light'), mapWater('dark'), 0.45), strongest: NIGHT_OPACITY_LIGHT });

class MapSun {
  private on = false;
  private map: MapLibreMap | null = null;
  private listeners = new Set<Listener>();

  enabled(): boolean { return this.on; }
  onChange(fn: Listener): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  setEnabled(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.update();
    for (const fn of this.listeners) fn(on);
  }

  /** Adds the night layer under the weather fills (before the hillshade). Called once when the map has loaded. */
  attach(map: MapLibreMap): void {
    this.map = map;
    if (!map.getLayer(NIGHT_LAYER)) {
      // From zoom 8 in; zoomed out, the night picture of the globe takes over (app/map/night.ts).
      map.addLayer({ id: NIGHT_LAYER, type: 'background', minzoom: NIGHT_PICTURE_UNTIL, layout: { visibility: 'none' }, paint: { 'background-color': '#000000', 'background-opacity': 0 } }, map.getLayer('hillshade') ? 'hillshade' : undefined);
    }
    // The night side of the globe, zoomed out, in the same place.
    nightGlobe.attach(map, map.getLayer('hillshade') ? 'hillshade' : undefined);
    // Mountain shadows sit just above the night wash, still under the weather fills.
    castShadows.attach(map, map.getLayer('hillshade') ? 'hillshade' : undefined);
    const refresh = () => this.update();
    map.on('moveend', refresh);
    tuning.onChange(refresh);
    // Pages without the app's time cursor (the phone test page) have no time to follow.
    S.cursor?.subscribe(refresh);
    this.update();
  }

  /** The time being looked at: the cursor's, or now. */
  private time(): Date { return S.cursor?.time ?? new Date(); }

  /** The light over the middle of the map, for what stands on the ground: the sun and the night wash; null with the switch off. */
  light(): { azimuth: number; altitude: number; wash: { colour: string; strength: number } } | null {
    if (!this.on || !this.map) return null;
    const c = this.map.getCenter(), { azimuth, altitude } = sunPosition(this.time(), c.lat, c.lng);
    const { colour, strongest } = nightWash(S.settings.theme());
    return { azimuth, altitude, wash: { colour, strength: strongest * nightAmount(altitude) } };
  }

  update(): void {
    const map = this.map;
    if (!map || !map.getLayer('hillshade')) return;
    // Pages without the app's settings (the effects and phone test pages) use the dark theme.
    const theme: Theme = S.settings?.theme() ?? 'dark';
    const satellite = map.getLayer(SATELLITE_LAYER) && map.getLayoutProperty(SATELLITE_LAYER, 'visibility') === 'visible' ? SATELLITE_LAYER : null;
    const c = map.getCenter();
    const { azimuth, altitude } = sunPosition(this.time(), c.lat, c.lng);
    // The sky follows the sun only while the sun switch is on; otherwise it follows the app's look.
    applySky(map, this.on ? altitude : null, theme);
    // Water: its blue and shine follow the sun's height while the sun switch is on; over the satellite picture it is only tinted.
    applyWater(map, theme, this.on ? altitude : null, Boolean(satellite));
    const set = (paint: Paint) => { for (const [k, v] of Object.entries(paint)) map.setPaintProperty('hillshade', k as 'hillshade-method', v as never); };
    const setSat = (paint: Paint) => { if (map.getLayer(SATELLITE_LAYER)) for (const [k, v] of Object.entries(paint)) map.setPaintProperty(SATELLITE_LAYER, k as 'raster-contrast', v as never); };
    // Mountain shadows: only with the sun switch on and the sun up.
    castShadows.set(this.on && altitude > 0 ? { azimuth, altitude } : null);
    if (!this.on) {
      map.setLayoutProperty(NIGHT_LAYER, 'visibility', 'none');
      nightGlobe.set(null);
      set(plainHillshade(theme)); // always: the tuning sliders change it too
      setSat(satelliteLook(0));
      return;
    }
    if (altitude > 0) set(sunHillshade(theme, azimuth, altitude));
    else set(plainHillshade(theme)); // sun down: nothing lights the slopes, so the even light (a sun below the horizon drew streaks)
    const night = nightAmount(altitude);
    setSat(satelliteLook(night));
    map.setLayoutProperty(NIGHT_LAYER, 'visibility', 'visible');
    const { colour, strongest } = nightWash(theme);
    map.setPaintProperty(NIGHT_LAYER, 'background-color', colour);
    map.setPaintProperty(NIGHT_LAYER, 'background-opacity', strongest * night);
    // Zoomed out: the same night, but each place's own (the globe's line between day and night).
    nightGlobe.set({ time: this.time(), colour, opacity: strongest });
  }
}

/** The one sun for the map. The panel's switch calls `mapSun.setEnabled`. */
export const mapSun = new MapSun();
