// Where the Map layer's map comes from, in the top bar's and the sheet's words
// (Interface section). The Map layer itself names no source (layers never see
// a provider); the shell reads it from the base map's and the satellite
// picture's own lists. No v8 design: the plainest version of the source menu
// and status line the other layers use.
import { S } from '../state';
import { basemapBuilt } from '../../core/basemap/manifest';
import { formatCalendarDay } from '../../core/units/format';
import { mapSettings } from '../map/map-settings';
import { satelliteBounds, satelliteYear } from '../map/satellite';
import { boxOfBounds } from '../../core/sources/area';

export interface MapSource { id: string; label: string; short: string; detail: string; age: string }

/** The source of the ground shown now: the base map (Terrain) or the satellite picture. */
export function mapSource(): MapSource {
  if (mapSettings.get().ground === 'satellite') {
    const year = satelliteYear();
    // The picture is BC's for now (a world picture from EOX is a later source): elsewhere none is drawn, and the line says so.
    if (!satelliteOnScreen()) return { id: 'sentinel-2-cloudless', label: 'Sentinel-2 cloudless', short: 'EOX', detail: 'Satellite picture by EOX, from Copernicus Sentinel-2', age: 'no picture here yet' };
    return { id: 'sentinel-2-cloudless', label: 'Sentinel-2 cloudless', short: 'EOX', detail: 'Satellite picture by EOX, from Copernicus Sentinel-2', age: year ? `picture of ${year}` : 'picture of one year' };
  }
  // The hosted map (task 5) names no date for its data; our own files do.
  const built = S.basemap.hosted ? null : basemapBuilt(S.basemap.manifest);
  return { id: 'protomaps', label: 'Protomaps', short: 'OSM', detail: 'OpenStreetMap map data, drawn by Protomaps', age: built ? `map data of ${formatCalendarDay(built)}` : 'map data' };
}

/** Whether the satellite picture's ground is on screen (true until its files are listed, and with no map). */
export function satelliteOnScreen(): boolean {
  const b = satelliteBounds();
  if (!b || !S.map) return true;
  const [w, s, e, n] = boxOfBounds(S.map.getBounds());
  const inLon = e >= w ? w < b[2] && b[0] < e : w < b[2] || b[0] < e;
  return inLon && s < b[3] && b[1] < n;
}

/** The status line: how old the map shown is ("Map data of Dec 3, 2026"). Nothing to update: the map comes with the app. */
export function mapAgeLine(): string {
  const a = mapSource().age;
  return a.charAt(0).toUpperCase() + a.slice(1);
}

/** The sheet's footer line: "Protomaps · map data of Dec 3, 2026". */
export function mapSourceLine(): string {
  const s = mapSource();
  return `${s.label} · ${s.age}`;
}
