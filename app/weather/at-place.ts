// The weather at one place and height, read from what the map's colours were
// drawn from (Weather section): for the peaks in view, each named with its own
// value. Nothing is asked for: the numbers are already here.
import { cellOf, interpolateProfile, newProfile, sampleProfile, type Profile } from '../../core/temperature/toposcale';
import { dewPoint } from '../../core/temperature/feels-like';
import { feelsValue } from '../../core/temperature/feels/models';
import { kucheraRatio } from '../../core/temperature/wet-bulb';
import { maskAt } from '../../core/sources/plan';
import type { PlaceValue } from '../../layers/contract';
import type { NodeData } from '../data/profile-source';
import { windAtPlace } from '../map/wind-field';
import { drawnWeather, shareAt } from './fills';

/** Whether the lattice of nodes reaches this place. */
const inside = (grid: NodeData, lng: number, lat: number) =>
  lng >= grid.lons[0]! && lng <= grid.lons.at(-1)! && lat >= grid.lats[0]! && lat <= grid.lats.at(-1)!;

/** The model's column of air over a place: heights and temperatures blended between the nodes around it. */
function columnAt(grid: NodeData, lng: number, lat: number): Profile {
  const [iLat, wLat] = cellOf(grid.lats, lat), [iLon, wLon] = cellOf(grid.lons, lng);
  const p = newProfile(grid.profiles[0]!.gh.length);
  interpolateProfile(grid, iLat, wLat, iLon, wLon, p);
  return p;
}

/** The map's own value at a place standing `height` metres high, or null where the map has none. */
export function weatherAt(lng: number, lat: number, height: number): PlaceValue | null {
  const d = drawnWeather();
  if (!d) return null;
  const id = d.plan.single ? null : maskAt(d.plan.mask, lng, lat);
  const own = <P extends { id: string }>(parts: P[]): P | undefined => (id === null ? parts[0] : parts.find((p) => p.id === id));
  const ok = (value: number, second?: number): PlaceValue | null => (Number.isFinite(value) ? { value, second } : null);
  if (d.layer === 'temperature') {
    const part = own(d.parts);
    const grid = part?.grid;
    if (!grid || !inside(grid, lng, lat)) return null;
    const p = columnAt(grid, lng, lat);
    const t = sampleProfile(p.gh, p.temp, Math.max(0, height));
    if (!d.feels) return ok(t);
    // Feels like, by the rule the map's colours use: the wind at this height, and the dew point blended between the same nodes.
    const [iLat, wLat] = cellOf(grid.lats, lat), [iLon, wLon] = cellOf(grid.lons, lng);
    const nx = grid.lons.length, n = iLat * nx + iLon;
    const mix = (f: (v: Record<string, number>) => number) => [[n, (1 - wLat) * (1 - wLon)], [n + 1, (1 - wLat) * wLon], [n + nx, wLat * (1 - wLon)], [n + nx + 1, wLat * wLon]]
      .reduce((s, [k, w]) => s + w! * f(grid.values[k!] ?? {}), 0);
    const wind = (part.profilesAt && windAtPlace(grid, part.profilesAt, d.feels.mosaic, d.feels.ground, lng, lat, height)?.speed) ?? mix((v) => v.wind_speed_10m ?? 0);
    const dew = mix((v) => (v.temperature_2m !== undefined && v.relative_humidity_2m !== undefined ? dewPoint(v.temperature_2m, v.relative_humidity_2m) : -50));
    return ok(feelsValue('simple', { t, wind, rh: 50, tr: null, dew }));
  }
  if (d.layer === 'wind') {
    const part = own(d.parts);
    if (!part || !inside(part.grid, lng, lat)) return null;
    const w = windAtPlace(part.grid, part.profilesAt, d.mosaic, d.ground, lng, lat, height);
    return w ? ok(w.speed, w.gust) : null;
  }
  for (const { id: part, field, shift } of d.parts) {
    if (id !== null && part !== id) continue;
    const [w, s, e, n] = field.bbox;
    const i = Math.floor(((lng - shift - w) / (e - w)) * field.nx), j = Math.floor(((lat - s) / (n - s)) * field.ny);
    if (i < 0 || j < 0 || i >= field.nx || j >= field.ny) continue;
    const k = j * field.nx + i;
    const rate = Math.max(0, field.values.precipitation?.[k] ?? NaN) / field.stepHours;
    // Rain or snow by the share the colours use, at the ground there; the model's own split until it is worked out.
    const share = d.share ? shareAt(d.share, lng, lat) : null;
    const at = ok(rate, share === null ? Math.max(0, field.values.snowfall_water_equivalent?.[k] ?? 0) / field.stepHours : rate * share);
    // How deep the snow lies, from the same column the card's snow ratio is read from.
    const grid = d.grids.find((g) => g.id === part)?.grid;
    const kuchera = at && grid && inside(grid, lng, lat) ? kucheraRatio(columnAt(grid, lng, lat), Math.max(0, height)) : NaN;
    return at && Number.isFinite(kuchera) ? { ...at, kuchera } : at;
  }
  return null;
}
