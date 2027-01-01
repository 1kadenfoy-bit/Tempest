// Adapter: Open-Meteo gridded map files ("data_spatial"). Reads a model's
// latest.json, which names the newest complete run and its valid times.
//
// Endpoint checked Nov 15, 2026 against the @openmeteo/weather-map-layer 0.3.2
// README: the raw S3 bucket is open to any site (CORS *). The official
// data-spatial.open-meteo.com host only answers *.open-meteo.com pages.

import { WORLD } from '../../core/sources/area';

export const source = {
  id: 'openmeteo-maps',
  name: 'Open-Meteo gridded map files',
  provides: 'The weather on the map and in saved areas',
  baseUrl: 'https://openmeteo.s3.amazonaws.com/data_spatial',
  licence: 'CC BY 4.0',
  attribution: 'Weather data by Open-Meteo.com (CC BY 4.0), from Environment and Climate Change Canada models',
  link: 'https://open-meteo.com/',
  kind: 'forecast-service',
  variables: ['grid fields of every Open-Meteo model in the catalogue'],
  area: WORLD,
  time: { kind: 'forecast' },
  gridKm: null,
  offline: true,
  terms: 'Free for non-commercial use; no uptime guarantee.',
} as const;

export interface RunMetadata {
  model: string;
  completed: boolean;
  referenceTime: Date;
  lastModified: Date;
  validTimes: Date[];
  variables: string[];
}

interface LatestJson {
  completed: boolean;
  reference_time: string;
  last_modified_time: string;
  valid_times: string[];
  variables: string[];
}

function isLatestJson(v: unknown): v is LatestJson {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o.reference_time === 'string' && Array.isArray(o.valid_times) && Array.isArray(o.variables);
}

export function parseRunMetadata(model: string, json: unknown): RunMetadata {
  if (!isLatestJson(json)) throw new Error(`${model}: unexpected latest.json shape`);
  return {
    model,
    completed: json.completed,
    referenceTime: new Date(json.reference_time),
    lastModified: new Date(json.last_modified_time),
    validTimes: json.valid_times.map((t) => new Date(t)),
    variables: [...json.variables],
  };
}

/**
 * Models whose files are under another name than the app's: DWD's three, on
 * DWD's own triangles since late 2026 (`dwd_icon_d2` and its two sisters answer
 * 404; checked Jan 1, 2027). The reader gives them on the plain grid they had
 * (render/openmeteo-starter/icon-cells.ts).
 */
const FILES_AS: Record<string, string> = { dwd_icon_d2: 'dwd_icon_d2_native', dwd_icon_eu: 'dwd_icon_eu_native', dwd_icon: 'dwd_icon_global_native' };
export const filesOf = (model: string): string => FILES_AS[model] ?? model;

export function latestUrl(model: string): string {
  return `${source.baseUrl}/${filesOf(model)}/latest.json`;
}

/** URL of the file holding one valid time of one run. */
export function stepFileUrl(model: string, run: Date, valid: Date): string {
  const iso = (d: Date) => d.toISOString();
  const r = iso(run);
  const v = iso(valid);
  return `${source.baseUrl}/${filesOf(model)}/${r.slice(0, 4)}/${r.slice(5, 7)}/${r.slice(8, 10)}/${r.slice(11, 13)}00Z/${v.slice(0, 13)}00.om`;
}

/** Models whose ground is with their other file set. */
const GROUND_WITH: Record<string, string> = { cmc_gem_gdps_15km_upper_level: 'cmc_gem_gdps_15km' };
/**
 * URL of the file with the height of a model's own ground, the same for every
 * run. Checked Dec 25, 2026: there for HRDPS, RDPS, GDPS, HRRR, RRFS, GFS and
 * ICON, on the grid of the model's other files, -999 for sea.
 */
export const groundFileUrl = (model: string): string => `${source.baseUrl.replace('data_spatial', 'data')}/${GROUND_WITH[model] ?? filesOf(model)}/static/HSURF.om`;

export async function fetchRunMetadata(model: string, fetchFn: typeof fetch = fetch): Promise<RunMetadata> {
  const res = await fetchFn(latestUrl(model));
  if (!res.ok) throw new Error(`${model}: latest.json ${res.status}`);
  return parseRunMetadata(model, await res.json());
}
