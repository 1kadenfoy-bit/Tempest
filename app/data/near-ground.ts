// The pin's temperature, humidity and wind by height for a model that
// publishes no pressure levels (HRDPS West), from its values near its own
// ground round the pin: the pin's side of app/weather/near-ground.ts. Given as the
// levels every other model has, so the card's temperature, snow line, graphs by
// height and wind follow the same rules.
import { OutsideModelError, fetchOwnGround, type OwnGround } from '../../adapters/openmeteo-api/point-series';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { AIR_AT, GROUND_HEIGHTS, humidityAt, profilesFromGround } from '../../core/temperature/ground-profile';
import { PROFILE_LEVELS, type PointSeries } from '../../core/vocabulary';
import { WIND_AT, levelsOver, windLevel } from '../../core/wind/near-ground';

/** The places asked: 7 by 7 round the pin, this far apart (km). */
const SIDE = 3, APART_KM = 7;
const TEMPERATURE = `temperature_${AIR_AT}m`, AIR = [TEMPERATURE, 'temperature_2m', 'relative_humidity_2m'];
const WINDS = WIND_AT.flatMap((h) => [`wind_speed_${h}m`, `wind_direction_${h}m`]);

export function placesRound(lat: number, lon: number): { lat: number; lon: number }[] {
  const dLat = APART_KM / 111.32, dLon = dLat / Math.cos((lat * Math.PI) / 180), out: { lat: number; lon: number }[] = [];
  for (let j = -SIDE; j <= SIDE; j++) for (let i = -SIDE; i <= SIDE; i++) if (i || j) out.push({ lat: lat + j * dLat, lon: lon + i * dLon });
  return out;
}

/** The levels' values, hour by hour, from the pin's own cell and the places round it. */
export function levelsFrom(lat: number, lon: number, pin: OwnGround, round: readonly OwnGround[], places: readonly { lat: number; lon: number }[], hours: number): PointSeries['values'] {
  const ground = Math.max(0, pin.height), heights = levelsOver(ground, GROUND_HEIGHTS);
  const names = ['geopotential_height', 'temperature', 'relative_humidity', 'wind_speed', 'wind_direction'] as const;
  const values: PointSeries['values'] = {};
  for (const n of names) for (const l of PROFILE_LEVELS) values[`${n}_${l}hPa`] = new Array<number>(hours).fill(NaN);
  const at = [pin, ...round], where = [{ lat, lon }, ...places];
  const cells = { lon: where.map((p) => p.lon), lat: where.map((p) => p.lat), height: at.map((p) => Math.max(0, p.height) + AIR_AT) };
  const value = (p: OwnGround, v: string, i: number) => p.values[v]?.[i] ?? NaN;
  for (let i = 0; i < hours; i++) {
    const fit = profilesFromGround({ ...cells, temp: at.map((p) => value(p, TEMPERATURE, i)), rh: at.map((p) => humidityAt(value(p, 'relative_humidity_2m', i), value(p, 'temperature_2m', i), value(p, TEMPERATURE, i))) }, [lon], [lat], heights);
    PROFILE_LEVELS.forEach((l, k) => {
      const w = WIND_AT[windLevel(heights[k]! - ground)]!;
      values[`geopotential_height_${l}hPa`]![i] = fit ? heights[k]! : NaN;
      values[`temperature_${l}hPa`]![i] = fit?.temp[k] ?? NaN;
      values[`relative_humidity_${l}hPa`]![i] = fit?.rh?.[k] ?? NaN;
      values[`wind_speed_${l}hPa`]![i] = value(pin, `wind_speed_${w}m`, i);
      values[`wind_direction_${l}hPa`]![i] = value(pin, `wind_direction_${w}m`, i);
    });
  }
  return values;
}

export async function nearGroundLevels(run: RunMetadata, lat: number, lon: number, times: readonly Date[], fetchFn: typeof fetch): Promise<PointSeries['values']> {
  const places = placesRound(lat, lon);
  const [pin, round] = await Promise.all([
    fetchOwnGround(run.model, [...AIR, ...WINDS], [{ lat, lon }], times, fetchFn),
    // Near the model's edge some lie outside it, and the service refuses them all: the pin's own cell then, with the standard fall.
    fetchOwnGround(run.model, AIR, places, times, fetchFn).catch((err) => { if (err instanceof OutsideModelError) return []; throw err; }),
  ]);
  return levelsFrom(lat, lon, pin[0]!, round, round.length ? places : [], times.length);
}
