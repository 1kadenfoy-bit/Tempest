// The water at the pin: which station, gauge or lake speaks for it, and its
// level at any time. The layer reads only this; what the parts are made from
// (stations on the phone, forecasts, gauges) is the app's wiring's business.
import { tideAt, type Cause, shareOf } from './predict';
import { basinAt, GAUGES, onRiver, SECHELT_STATION, type Basin } from './places';
import { at, type Series } from './series';
import { kmBetween, nearestStation, stationNamed, stationTide, type TideStation, type TideStations } from './stations';

export interface Water {
  /** `sea`: a tide station; `river`: a gauge; `lake`: Pitt Lake; `open`: the open sea, far from any station; `none`: no tide here. */
  kind: 'sea' | 'river' | 'lake' | 'open' | 'none';
  /** What speaks for the place, and how far off it is (km). */
  name: string;
  km: number;
  station: TideStation | null;
  basin: Basin | null;
  /** For `none`, what the map shows at the place, where it is known. */
  on?: 'land' | 'fresh';
}

/** Further from a tide station than this (km), or this high above the sea with none near (m), a place has no tide of its own. */
const FAR_KM = 400, HIGH_M = 30, INLAND_KM = 40;

/** Further from a station than this (km), its tide is not the open sea's any more: a sea level forecast speaks for the place where it has one. */
const OPEN_KM = 60;
/** Whether a place may be open sea, for the forecast to say. */
export const maybeOpen = (w: Water, elevation: number | null): boolean => !w.basin && !w.on && (w.kind === 'sea' || w.kind === 'none') && !(w.km <= OPEN_KM) && (elevation ?? 0) < HIGH_M;
/** This close to a station (km) its own spot counts as sea: many stand on a pier or the shore. */
const AT_STATION_KM = 0.5;
/** The same place with what the map shows there: on land, or on a lake or a river the tide does not reach, there is none. Null: not known. */
export function onMap(w: Water, shows: 'tidal' | 'fresh' | 'land' | null): Water {
  if (!shows || shows === 'tidal' || w.basin === 'Harrison Lake' || (w.station && w.km <= AT_STATION_KM)) return w;
  return { ...w, kind: 'none', on: shows };
}
/** The same place once the forecast has a sea there. */
export const openSea = (w: Water): Water => ({ ...w, kind: 'open', name: 'the open sea' });

export function waterAt(all: TideStations, lat: number, lon: number, elevation: number | null): Water {
  const basin = basinAt(lon, lat), none = (km: number, station: TideStation | null): Water => ({ kind: 'none', name: basin ?? '', km, station, basin });
  if (basin === 'Pitt Lake') return { kind: 'lake', name: basin, km: 0, station: null, basin };
  if (basin === 'Sechelt Inlet') {
    const station = stationNamed(all, SECHELT_STATION, 49.48, -123.76);
    if (station) return { kind: 'sea', name: station.name, km: kmBetween(lat, lon, station.lat, station.lon), station, basin };
  }
  const near = nearestStation(all, lat, lon, (s) => s.name === SECHELT_STATION);
  if (basin === 'Harrison Lake') return none(near?.km ?? NaN, near?.station ?? null);
  const river = onRiver(lon, lat);
  if (river && (elevation ?? 0) < HIGH_M && !(river.sea! > 0.5)) {
    const g = GAUGES.map((x) => ({ x, km: kmBetween(lat, lon, x.lat, x.lon) })).sort((a, b) => a.km - b.km)[0]!;
    return { kind: 'river', name: g.x.name, km: g.km, station: null, basin };
  }
  if (!near || near.km > FAR_KM || (near.km > INLAND_KM && (elevation ?? 0) > HIGH_M)) return none(near?.km ?? NaN, near?.station ?? null);
  return { kind: 'sea', name: near.station.name, km: near.km, station: near.station, basin };
}

/** What is known of the water: the stations, the weather's part at the pin's station, and the levels of the gauges and the lake. */
export interface Known {
  all: TideStations;
  surge: Series | null;
  /** By gauge name, and 'Pitt Lake'. Metres on the gauge's own zero. */
  rivers: ReadonlyMap<string, Series>;
  /** The open sea's level at the pin (m), about any zero. */
  open?: Series | null;
}
/** The level that speaks for a place without a station. */
const levelOf = (w: Water, known: Known): Series | null => (w.kind === 'open' ? known.open ?? null : w.kind === 'none' ? null : known.rivers.get(w.name) ?? null);

const MIDDLES = new WeakMap<Series, { middle: number; low: number }>();
/** The middle and the lowest level of a gauge or the lake over all that is known of it. */
export function middleOf(s: Series): { middle: number; low: number } {
  let had = MIDDLES.get(s);
  if (!had) {
    let sum = 0, n = 0, low = Infinity;
    for (let k = 0; k < s.values.length; k++) { const v = s.values[k]!; if (Number.isFinite(v)) { sum += v; n++; low = Math.min(low, v); } }
    had = { middle: n ? sum / n : NaN, low };
    MIDDLES.set(s, had);
  }
  return had;
}

/** The level at a time (ms) from the place's own middle level (m), with the weather's part where it is known. */
export function levelAt(w: Water, known: Known, t: number): number {
  if (w.kind === 'sea') { const s = at(known.surge, t); return stationTide(known.all, w.station!, t) + (Number.isFinite(s) ? s : 0); }
  const s = levelOf(w, known);
  return s ? at(s, t) - middleOf(s).middle : NaN;
}
/** The middle level above the zero heights are counted from: the chart's, the gauge's own, or the lowest known of the lake and the open sea. */
export function middleAbove(w: Water, known: Known): number {
  if (w.kind === 'sea') return w.station!.middle;
  const s = levelOf(w, known);
  if (!s) return NaN;
  const m = middleOf(s);
  return w.kind === 'lake' || w.kind === 'open' ? m.middle - m.low : m.middle;
}

const shares = new WeakMap<readonly string[], Record<Cause, number[]>>();
/** What the moon, the sun and the season each add at a station (m). */
export function causesAt(all: TideStations, s: TideStation, t: number): Record<Cause, number> {
  let of = shares.get(all.names);
  if (!of) { of = { moon: shareOf(all.names, 'moon'), sun: shareOf(all.names, 'sun'), season: shareOf(all.names, 'season') }; shares.set(all.names, of); }
  return { moon: tideAt(s.waves, all.names, t, of.moon), sun: tideAt(s.waves, all.names, t, of.sun), season: tideAt(s.waves, all.names, t, of.season) };
}
