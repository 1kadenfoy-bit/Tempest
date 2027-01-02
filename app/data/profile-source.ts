// Temperature profiles for the map's nodes and for the pin, through the one
// read path: memory, then a saved area, then the point API (every hour at
// once), then the map files (one hour at a time, slower). Layers never see
// which one answered; every value keeps its label.
import { ApiLimitError, OutsideModelError, fetchApiSeries, limitResets } from '../../adapters/openmeteo-api/point-series';
import { HeldBackError, MAP_MAX_WAIT, cachedFetch, clockNow } from './api-cache';
import { readHoursAt } from '../../adapters/openmeteo-maps/hours';
import { stepFileUrl, type RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { MODELS } from '../../adapters/openmeteo-maps/point-series';
import { areaContains, type SavedArea } from '../../core/offline/saved-area';
import { MemoryStore } from '../../core/store/memory-store';
import type { NodeAsk } from '../../core/sources/plan';
import { askable } from '../../core/geo/grid-request';
import { fillLevels, isComplete, profileAt } from '../../core/temperature/profile';
import { newProfile, type NodeGrid, type Profile } from '../../core/temperature/toposcale';
import { PROFILE_LEVELS, PROFILE_RH_VARIABLES, PROFILE_VARIABLES, type PointSeries, type VariableName } from '../../core/vocabulary';
import { sampleNative, type NativeBox } from '../../render/openmeteo-starter';
import { coveringRanges, readBoxFast, readPlaces, roundLikePointApi } from '../../render/openmeteo-starter/om-reader';
import { fromDirection, windParts } from '../../adapters/openmeteo-maps/surface-field';
import { loadSavedWeather, savedStep } from '../offline/saved-areas';
import { nearGroundLevels } from './near-ground';
import { stopwatch } from '../../core/perf/stopwatch';

const MINUTELY = /minutely/i;
/**
 * When a refusal's limit resets, on the page's own clock: the service's
 * per-minute refusal from now, not from the date (held still in the browser
 * tests, where the reset was then already past and the app asked again at once).
 */
function resetsAt(err: ApiLimitError): number {
  return MINUTELY.test(err.reason) ? limitResets(err.reason, new Date(clockNow())).getTime() : err.until.getTime();
}

/** What the pin needs beyond the profile: 2 m temperature and humidity (dew point) and 10 m wind (feels-like). */
export const SURFACE_VARIABLES: VariableName[] = ['temperature_2m', 'relative_humidity_2m', 'wind_speed_10m'];
/** Everything the pin's cards use: the profile with humidity (snow line), and the surface values. */
export const PIN_VARIABLES: VariableName[] = [...PROFILE_VARIABLES, ...PROFILE_RH_VARIABLES, ...SURFACE_VARIABLES];

const nodeKey = (r: RunMetadata, lat: number, lon: number) => `${r.model}|${r.referenceTime.toISOString()}|${lat.toFixed(4)}|${lon.toFixed(4)}`;

/** Node profiles at one step, with any extra variables asked for (per node). */
export interface NodeData extends NodeGrid { values: Record<string, number>[] }

/** One step's values from the map files: a model's own file, and its surface file where that is a separate one (GDPS, GFS, ECMWF IFS). */
type StepBoxes = (NativeBox | PlaceValues)[];
/** A wide view's values: at the nodes only (`at`: a place's index in every array). */
interface PlaceValues { at: Map<string, number>; values: Record<string, Float32Array> }
const placeKey = (lat: number, lon: number) => `${lat},${lon}`;
const sampleStep = (boxes: StepBoxes, v: string, lat: number, lon: number): number => {
  const box = boxes.find((b) => b.values[v]?.length);
  if (!box) return NaN;
  return 'at' in box ? box.values[v]![box.at.get(placeKey(lat, lon)) ?? -1] ?? NaN : sampleNative(box, v, lat, lon);
};

/** The two parts a wind is stored as in the US and European models' files ("wind_speed_850hPa": "wind_u_component_850hPa" and v). */
const windNames = (v: string) => { const at = v.replace(/^wind_(speed|direction)_/, ''); return [`wind_u_component_${at}`, `wind_v_component_${at}`] as const; };

/** What to read from a model's file for `vars`, and those of them that are made from wind parts. */
function inFile(run: RunMetadata, vars: readonly string[]): { read: string[]; fromParts: string[] } {
  const has = new Set(run.variables);
  const fromParts = vars.filter((v) => !has.has(v) && /^wind_(speed|direction)_/.test(v) && windNames(v).every((x) => has.has(x)));
  return { read: [...new Set([...vars.filter((v) => has.has(v)), ...fromParts.flatMap(windNames)])], fromParts };
}

/** Wind parts become speed and direction, as the point service names and measures them. */
function addWinds(values: Record<string, Float32Array>, fromParts: readonly string[]): void {
  for (const v of fromParts) {
    const [u, w] = windNames(v).map((x) => values[x]!) as [Float32Array, Float32Array];
    const parts = windParts({ wind_u_component_10m: u, wind_v_component_10m: w });
    if (!parts) continue;
    values[v] = v.startsWith('wind_speed_') ? parts.speed : parts.u.map((x, i) => fromDirection(x, parts.v[i]!));
    roundLikePointApi(v, values[v]!);
  }
}

/** Variables of one step's map file, over some cells or at some places (`from`). */
async function readStep(run: RunMetadata, t: Date, vars: readonly string[], from: { ranges: { start: number; end: number }[] } | { places: readonly { lat: number; lon: number }[] }): Promise<NativeBox | PlaceValues> {
  const { read, fromParts } = inFile(run, vars), url = stepFileUrl(run.model, run.referenceTime, t);
  const box = 'ranges' in from ? await readBoxFast(run.model, url, read, from.ranges)
    : { at: new Map(from.places.map((p, i) => [placeKey(p.lat, p.lon), i])), values: await readPlaces(run.model, url, read, from.places) };
  addWinds(box.values, fromParts);
  return box;
}

function profileFromBoxes(boxes: StepBoxes, lat: number, lon: number): Profile {
  const p = newProfile(PROFILE_LEVELS.length);
  PROFILE_LEVELS.forEach((l, k) => {
    p.gh[k] = sampleStep(boxes, `geopotential_height_${l}hPa`, lat, lon);
    p.temp[k] = sampleStep(boxes, `temperature_${l}hPa`, lat, lon);
  });
  return p;
}

const complete = isComplete;
/** A value at a pressure level ("relative_humidity_850hPa"). */
const LEVEL_VALUE = /_\d+hPa$/;

/** A series with the values by height worked out at `times`, at its own hours. */
function joinLevels(s: PointSeries, levels: PointSeries['values'], times: readonly Date[]): PointSeries {
  const at = new Map(times.map((t, i) => [t.getTime(), i])), where = s.times.map((t) => at.get(t.getTime()) ?? -1);
  return { ...s, values: { ...s.values, ...Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, where.map((i) => v[i] ?? NaN)])) } };
}

/** Every hour from the first time to the last. */
function everyHour(times: readonly Date[]): Date[] {
  const first = times[0]!.getTime(), last = times[times.length - 1]!.getTime();
  return Array.from({ length: Math.floor((last - first) / 3_600_000) + 1 }, (_, k) => new Date(first + k * 3_600_000));
}

/** Settles at once while the app is on the screen, else when it is back. */
const shown = (): Promise<void> | void => {
  if (typeof document === 'undefined' || !document.hidden) return;
  return new Promise((res) => {
    const look = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', look); res(); };
    document.addEventListener('visibilitychange', look);
  });
};

export interface Lattice { lats: number[]; lons: number[] }

const placesBox = (places: readonly { lat: number; lon: number }[]): [number, number, number, number] => {
  const lons = places.map((p) => p.lon), lats = places.map((p) => p.lat);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
};
/** A refusal longer than this is an outage (the hourly or daily limit), worth the map files' slowness. */
const LONG_OUT = 5 * 60_000;
/**
 * Whether the places are close enough together to read every model cell
 * between them (about 6 square degrees). Further apart, or across the 180°
 * line, only the places' own cells are read (readPlaces). Until Dec 23, 2026 a
 * wide view of a fine model was never read from the files: with the free limit
 * spent, or while the phone held its requests back, HRDPS had no temperature
 * between the close views and the zoomed-out ones (zoom 4 to about 8).
 */
function closeTogether(places: readonly { lat: number; lon: number }[]): boolean {
  const b = placesBox(places);
  return b[0] >= -180 && b[2] <= 180 && (b[2] - b[0]) * (b[3] - b[1]) <= 6;
}

export class ProfileSource {
  /** Every hour of one node's profile, from the point API. */
  private nodes = new MemoryStore<PointSeries>(400);
  /** One hour's profiles over a box, from the map files (the slow path). */
  private boxes = new MemoryStore<StepBoxes>(24);
  /** The point API refused or failed (over its limit, or offline): stop asking for a while. */
  private apiDownUntil = 0;
  /** Failures in a row, no answer between them. */
  private apiFailures = 0;
  /** Requests in flight, so a second ask for the same data waits for the first (layer switches). */
  private inflight = new Map<string, Promise<unknown>>();
  /** Node and variable pairs being asked of the point service now (settles when the answer, or the failure, comes). */
  private asking = new Map<string, Promise<void>>();

  private once<T>(key: string, make: () => Promise<T>): Promise<T> {
    const hit = this.inflight.get(key) as Promise<T> | undefined;
    if (hit) return hit;
    const p = make().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  /**
   * After a failure, wait before asking again: until the limit resets when
   * the API said its free limit was reached, else a quarter of a minute (a
   * dropped connection, already tried three times).
   */
  private apiFailed(err: unknown) {
    // clockNow, not Date.now: with the clock held still (the browser tests) the wait must still end.
    this.apiFailures += 1;
    this.apiDownUntil = err instanceof ApiLimitError ? resetsAt(err) : clockNow() + 15_000;
    console.warn('point API unavailable for now', err);
  }

  /**
   * Over the service's per-minute limit, the wait to the next minute (null:
   * another refusal, or a longer wait). Waiting is far quicker than reading
   * every node from the map files (Dec 5: zooming wind out right after
   * another layer's requests, the map read the files for two minutes).
   */
  private minuteWait(err: unknown): number | null {
    if (!(err instanceof ApiLimitError) || !MINUTELY.test(err.reason)) return null;
    const wait = this.apiDownUntil - clockNow();
    return wait < 75_000 ? Math.max(0, wait) + 100 : null;
  }

  /**
   * The signal is back: a wait set because the connection had dropped (not a
   * refusal with its own time, the limits) ends now, so what did not come is
   * asked of the service again rather than read in part from the map files
   * (Nov 28, e2e/signal.spec.ts).
   */
  connectionBack(): void {
    if (this.apiDownUntil - clockNow() <= 15_000) this.apiDownUntil = 0;
  }

  /** The point API is out for more than a few minutes (its hourly or daily limit): the map files are worth their slowness. */
  get apiLongDown(): boolean { return this.apiDownUntil - clockNow() > LONG_OUT; }

  /** When the point API may be asked again (0: now). The map asks again then. */
  get apiRetryAt(): number { return this.apiDownUntil > clockNow() ? this.apiDownUntil : 0; }

  /** `offline`: true when only saved data may be read (no signal, or the "saved data only" switch). */
  constructor(
    private savedAreas: () => SavedArea[],
    private offline: () => boolean = () => false,
    /** The same model run's surface files, when its height data has files of its own (GDPS, GFS, ECMWF IFS). */
    private surfaceOf: (run: RunMetadata) => RunMetadata | undefined = () => undefined,
  ) {}

  /** Places a model's point service said are outside its area (never asked again): `apiModel|lat|lon`. */
  private outside = new Set<string>();
  private outsideKey = (run: RunMetadata, p: { lat: number; lon: number }) => `${run.model}|${p.lat.toFixed(4)}|${p.lon.toFixed(4)}`;

  /**
   * Ask the point service for these places; a place outside the model's area
   * refuses the whole request (HTTP 400), so the list is halved until each
   * such place is found and remembered as outside. Others are kept.
   */
  private async askPlaces(run: RunMetadata, vars: VariableName[], list: { lat: number; lon: number }[], maxWait = MAP_MAX_WAIT): Promise<void> {
    if (!list.length) return;
    const key = `nodes|${run.model}|${run.referenceTime.toISOString()}|${vars.join(',')}|${list.map((p) => `${p.lat},${p.lon}`).join(';')}`;
    // The run's own hours only (the map never shows the past); kept on the phone until the next run.
    const span: [Date, Date] = [run.validTimes[0]!, run.validTimes[run.validTimes.length - 1]!];
    try {
      const got = await this.once(key, () => stopwatch.wait('Forecast points: download', fetchApiSeries(run.model, run.referenceTime, vars, list, run.validTimes, cachedFetch(run.referenceTime, maxWait), span)));
      this.apiFailures = 0;
      got.forEach((s, n) => {
        const k = nodeKey(run, list[n]!.lat, list[n]!.lon);
        const old = this.nodes.get(k);
        this.nodes.put(k, old ? { ...s, values: { ...old.values, ...s.values } } : s);
      });
    } catch (err) {
      if (!(err instanceof OutsideModelError)) throw err;
      if (list.length === 1) { this.outside.add(this.outsideKey(run, list[0]!)); return; }
      const half = Math.ceil(list.length / 2);
      await this.askPlaces(run, vars, list.slice(0, half), maxWait);
      await this.askPlaces(run, vars, list.slice(half), maxWait);
    }
  }

  /**
   * The nodes' profiles at one step, or null when no source has them.
   * Every node has its levels' heights; `extra` is what the layer adds
   * (temperature, humidity for the snow line, wind, surface values). Only
   * what a layer needs is asked for: the API's free limits count variables.
   *
   * `asks` (Dec 5, model borders): only these nodes, each asked where it says
   * (inside the model's area; core/sources/plan.ts, nodePlan). The others take
   * their nearest asked neighbour's values; the drawing never shows them
   * (each model draws only its own part of the screen).
   *
   * `ahead`: an hour nobody has asked to see yet. A wide view's is not read
   * from the map files (several MB an hour).
   */
  async nodeGrid(run: RunMetadata, lattice: Lattice, t: Date, extra: readonly VariableName[] = [], opts: { cachedOnly?: boolean; asks?: readonly NodeAsk[]; ahead?: boolean } = {}): Promise<NodeData | null> {
    // Nodes keep the screen's longitudes (past the 180° line, or round the
    // globe zoomed out, task 8); they are asked for at the same place
    // brought into -180..180, and within the poles.
    const nx = lattice.lons.length;
    const count = nx * lattice.lats.length;
    const places = opts.asks
      ? opts.asks.map((a) => ({ node: a.node, ...askable(a.lat, a.lon) }))
      : lattice.lats.flatMap((lat, j) => lattice.lons.map((lon, i) => ({ node: j * nx + i, ...askable(lat, lon) })));
    const heights = PROFILE_VARIABLES.filter((v) => v.startsWith('geopotential_height_'));
    const vars = [...new Set<VariableName>([...heights, ...extra])];
    const needsTemp = vars.includes('temperature_850hPa');
    const has = (s: PointSeries | undefined) => !!s && vars.every((v) => s.values[v] !== undefined);
    // Wind reads heights without temperatures: the levels a model lacks (HRRR's lowest three) are filled in from its heights alone.
    const usable = (p: Profile) => (needsTemp ? complete(p) : (fillLevels([p.gh]), Array.from(p.gh).every(Number.isFinite)));
    const isOutside = (p: { lat: number; lon: number }) => this.outside.has(this.outsideKey(run, p));
    /**
     * Every lattice node from the places read: nodes not asked, and places
     * outside the model's area (far out at sea when zoomed out), take their
     * nearest filled neighbour's values, so one empty corner never blanks the
     * whole view. Null when none is filled.
     */
    const done = (got: (Profile | null)[], gotValues: Record<string, number>[]): NodeData | null => {
      let profiles: Profile[] = Array.from({ length: count }, () => newProfile(PROFILE_LEVELS.length));
      let values: Record<string, number>[] = Array.from({ length: count }, () => ({}));
      const filled: number[] = [];
      places.forEach((p, k) => {
        const prof = got[k];
        // A level the model does not carry (HRRR, RRFS and GFS lack 1015, 985 and 970 hPa; the ICON models more) is filled in
        // from its neighbours where the profile is read (core/temperature/profile.ts); every other value must be there.
        if (!prof || !usable(prof) || !extra.every((x) => LEVEL_VALUE.test(x) || Number.isFinite(gotValues[k]![x]))) return;
        profiles[p.node] = prof;
        values[p.node] = gotValues[k]!;
        filled.push(p.node);
      });
      if (!filled.length) return null;
      if (filled.length < count) {
        const has = new Set(filled);
        const dist = (a: number, b: number) => Math.hypot((a % nx) - (b % nx), Math.floor(a / nx) - Math.floor(b / nx));
        const near = (n: number) => filled.reduce((a, b) => (dist(n, b) < dist(n, a) ? b : a));
        profiles = profiles.map((p, n) => (has.has(n) ? p : profiles[near(n)]!));
        values = values.map((v, n) => (has.has(n) ? v : values[near(n)]!));
      }
      return { ...lattice, profiles, values };
    };
    const fromSeries = () => {
      const got: (Profile | null)[] = [];
      const gotValues: Record<string, number>[] = [];
      for (const p of places) {
        if (isOutside(p)) { got.push(null); gotValues.push({}); continue; }
        const s = this.nodes.get(nodeKey(run, p.lat, p.lon));
        const i = has(s) ? s!.times.findIndex((x) => x.getTime() === t.getTime()) : -1;
        if (!s || i < 0) return null;
        got.push(profileAt(s.values, i));
        gotValues.push(Object.fromEntries(extra.map((x) => [x, s.values[x]?.[i] ?? NaN])));
      }
      return done(got, gotValues);
    };
    const fromBox = (box: StepBoxes) => done(places.map((p) => {
      const prof = profileFromBoxes(box, p.lat, p.lon);
      // Levels the model does not carry, as with the point service's answer (profileAt).
      if (needsTemp) fillLevels([prof.gh, prof.temp]);
      return prof;
    }), places.map((p) => Object.fromEntries(extra.map((x) => [x, sampleStep(box, x, p.lat, p.lon)]))));
    // 1. Memory
    const mem = fromSeries();
    if (mem || opts.cachedOnly) return mem;
    // 2. A saved area holding this run's profiles for every node
    const saved = await this.savedBoxFor(run, t, (a) => places.every((p) => areaContains(a, p.lon, p.lat)), extra);
    const fromSaved = saved && fromBox([saved]);
    if (fromSaved) return fromSaved;
    if (this.offline()) {
      const part = await this.savedBoxFor(run, t, (a) => places.some((p) => areaContains(a, p.lon, p.lat)), extra);
      return part ? fromBox([part]) : null;
    }
    let held = false;
    // 3. The point API: every hour for the missing nodes in one request
    // Asked once more after a per-minute refusal, when the next minute starts.
    for (let tries = 0; tries < 2 && clockNow() > this.apiDownUntil; tries += 1) {
      const missing = places.filter((p) => !isOutside(p) && !has(this.nodes.get(nodeKey(run, p.lat, p.lon))));
      // Ask only for what those nodes lack: switching layers adds the new
      // layer's variables instead of downloading the profile again.
      const lacking = vars.filter((v) => missing.some((p) => this.nodes.get(nodeKey(run, p.lat, p.lon))?.values[v] === undefined));
      const unique = [...new Map(missing.map((p) => [`${p.lat},${p.lon}`, { lat: p.lat, lon: p.lon }])).values()];
      // Nodes another read is already asking for, with these variables, are waited for, not asked again:
      // the requests are then the same whether answers come fast or slow (Dec 5: moving the map while a
      // request was on its way asked for the same nodes twice).
      const slot = (p: { lat: number; lon: number }, v: string) => `${nodeKey(run, p.lat, p.lon)}|${v}`;
      const waits = new Set<Promise<void>>();
      const ask = unique.filter((p) => {
        const on = lacking.map((v) => this.asking.get(slot(p, v)));
        if (on.some((w) => !w)) return true;
        for (const w of on) waits.add(w!);
        return false;
      });
      try {
        const mine = this.askPlaces(run, lacking, ask);
        const own = mine.then(() => undefined, () => undefined);
        for (const p of ask) for (const v of lacking) this.asking.set(slot(p, v), own);
        void own.then(() => { for (const p of ask) for (const v of lacking) if (this.asking.get(slot(p, v)) === own) this.asking.delete(slot(p, v)); });
        await Promise.all([mine, ...waits]);
        const api = stopwatch.time('Forecast points: assemble', fromSeries);
        if (api) return api;
        break;
      } catch (err) {
        // Held back by the phone's own count (nothing was sent): this view reads the map files now,
        // and the service is not marked down, so the pin and the next view still ask it (fix 6, Dec 10).
        if (err instanceof HeldBackError) { held = true; break; }
        this.apiFailed(err);
        const wait = this.minuteWait(err);
        if (wait === null) break;
        await stopwatch.wait('Point service: held back for the free limit', new Promise((res) => setTimeout(res, wait)));
      }
    }
    // 4. The map files, this hour only. A wide view leaves one brief refusal to the service, which is asked again
    // shortly; the phone's own holding back, a long outage or a second failure in a row is not waited for.
    const wide = !!places.length && !closeTogether(places);
    const files = !wide || (!opts.ahead && (held || this.apiLongDown || this.apiFailures > 1));
    const box = files && await stopwatch.wait('Forecast points: from the map files instead', this.fileBox(run, t, places, vars).catch(() => null));
    const fromFiles = box && fromBox(box);
    if (fromFiles) return fromFiles;
    // 5. A saved area that covers part of the view
    const partial = await this.savedBoxFor(run, t, (a) => places.some((p) => areaContains(a, p.lon, p.lat)), extra);
    return partial ? fromBox([partial]) : null;
  }

  /** Whether the point service may be asked now (not over its limits, not cut off). */
  get apiUp(): boolean { return clockNow() > this.apiDownUntil; }

  /** The place the pin was last read for: reading another place's hours from the map files stops there. */
  private pinPlace = '';

  /** Pin series already read, so switching layers does not ask again. */
  private pins = new MemoryStore<PointSeries>(8);

  /**
   * The pin's series: every hour, profile and surface values, from its
   * nearest model cell. `amounts`: also precipitation and its snow part (for
   * models whose amounts are not read from the map files). `profile`: false
   * for a model without pressure levels (they are worked out: ./near-ground.ts). `pastHours`: also that many hours
   * before the run's first hour, from earlier runs (the week's past).
   */
  async pinSeries(run: RunMetadata, lat: number, lon: number, onPartial?: (s: PointSeries) => void, opts: { amounts?: boolean; profile?: boolean; pastHours?: number; extra?: readonly VariableName[] } = {}): Promise<PointSeries> {
    const o = { amounts: false, profile: true, pastHours: 0, extra: [] as readonly VariableName[], ...opts };
    this.pinPlace = placeKey(lat, lon);
    const key = `${run.model}|${run.referenceTime.toISOString()}|${lat.toFixed(4)}|${lon.toFixed(4)}|${o.amounts}|${o.profile}|${o.pastHours}|${o.extra.length}`;
    const hit = this.pins.get(key);
    if (hit) return hit;
    // A second ask while the first is still reading (a layer switch) waits for it.
    const s = await this.once(`pin|${key}`, () => this.readPin(run, lat, lon, onPartial, o));
    this.pins.put(key, s);
    return s;
  }

  private async readPin(run: RunMetadata, lat: number, lon: number, onPartial: ((s: PointSeries) => void) | undefined, o: { amounts: boolean; profile: boolean; pastHours: number; extra: readonly VariableName[] }): Promise<PointSeries> {
    const pinVars = [...new Set([...PIN_VARIABLES, ...o.extra])];
    // Saved first when the run is a saved one (no signal), else the API.
    const fromSaved = await this.savedSeries(run, lat, lon, o.amounts ? [...pinVars, 'precipitation', 'snowfall_water_equivalent'] : pinVars);
    if (fromSaved) return fromSaved;
    if (this.offline()) throw new Error('the pin is outside the saved areas');
    if (clockNow() > this.apiDownUntil) {
      try {
        // A model without pressure levels: its surface values (2 m air, 10 m wind and gusts), never levels it would refuse; those are worked out from its values near the ground.
        const surface = [...SURFACE_VARIABLES, ...o.extra.filter((v) => !LEVEL_VALUE.test(v))];
        const vars: VariableName[] = [...new Set([...(o.profile ? pinVars : surface), ...(o.amounts ? (['precipitation', 'snowfall_water_equivalent'] as VariableName[]) : [])])];
        const first = run.validTimes[0]!.getTime();
        const past = Array.from({ length: o.pastHours }, (_, k) => new Date(first - (o.pastHours - k) * 3_600_000));
        // Past a long model's hourly steps (GDPS after 84 h) an amount is still one hour's: every hour is kept, or two of three went missing from the totals.
        const steps = o.amounts ? everyHour(run.validTimes) : run.validTimes;
        // Timed for ?perf (task 17): the pin's own request, refusals and retries included (a held-back wait is timed in api-cache.ts).
        const times = [...past, ...steps], pinFetch = cachedFetch(run.referenceTime, undefined, true);
        const [[s], levels] = await stopwatch.wait(`Pin forecast: point service (${run.model})`, Promise.all([
          fetchApiSeries(run.model, run.referenceTime, vars, [{ lat, lon }], times, pinFetch),
          o.profile ? null : nearGroundLevels(run, lat, lon, times, pinFetch),
        ]));
        return levels ? joinLevels(s!, levels, times) : s!;
      } catch (err) {
        // The pin outside the model's area: asking again never helps, and the service is not busy (Dec 5).
        if (err instanceof OutsideModelError) throw err;
        this.apiFailed(err);
      }
    }
    // What the service cannot give now the caller reads from the map files itself, hour by hour (nearSeries).
    throw new Error('point API unavailable');
  }

  private async savedBoxFor(run: RunMetadata, t: Date, fits: (a: SavedArea) => boolean, extra: readonly VariableName[] = []): Promise<NativeBox | null> {
    for (const a of this.savedAreas()) {
      if (a.weather.model !== run.model || new Date(a.weather.run).getTime() !== run.referenceTime.getTime()) continue;
      if (!a.weather.files['temperature_850hPa'] || !extra.every((x) => a.weather.files[x]) || !fits(a)) continue;
      const w = await loadSavedWeather(a).catch(() => null);
      const i = w ? w.times.findIndex((x) => x.getTime() === t.getTime()) : -1;
      if (w && i >= 0) return savedStep(w, i);
    }
    return null;
  }

  private async savedSeries(run: RunMetadata, lat: number, lon: number, vars: readonly VariableName[]): Promise<PointSeries | null> {
    for (const a of this.savedAreas()) {
      if (a.weather.model !== run.model || !areaContains(a, lon, lat) || new Date(a.weather.run).getTime() !== run.referenceTime.getTime()) continue;
      // Whatever the area kept of what is asked (a precipitation-only area still gives its amounts).
      if (!vars.some((v) => a.weather.files[v])) continue;
      const w = await loadSavedWeather(a).catch(() => null);
      if (!w) continue;
      // Only what the area kept (a layer not saved reads as missing, never as zero).
      const kept = vars.filter((v) => a.weather.files[v]);
      const values = Object.fromEntries(kept.map((v) => [v, w.times.map((_, i) => sampleNative(savedStep(w, i), v, lat, lon))]));
      return {
        label: { source: a.weather.source, model: a.weather.model, run: new Date(a.weather.run), gridKm: MODELS[a.weather.model]?.gridKm ?? NaN, licence: '', attribution: '', fetchedAt: new Date(a.savedAt), offline: true },
        lat, lon, times: w.times, stepHours: a.weather.stepHours, values,
      };
    }
    return null;
  }

  /** Which run's files hold which of `vars` at `times`: the run's own, and its surface files for what those lack. */
  private filesFor(run: RunMetadata, times: readonly Date[], vars: readonly VariableName[]): { run: RunMetadata; vars: readonly VariableName[] }[] {
    const surface = this.surfaceOf(run);
    const rest = vars.filter((v) => !LEVEL_VALUE.test(v) && !run.variables.includes(v));
    const twoFiles = !!surface && surface.model !== run.model && rest.length > 0
      && surface.referenceTime.getTime() === run.referenceTime.getTime() && times.every((t) => surface.validTimes.some((x) => x.getTime() === t.getTime()));
    return twoFiles ? [{ run, vars: vars.filter((v) => !rest.includes(v)) }, { run: surface, vars: rest }] : [{ run, vars }];
  }

  /** One step's values from the map files: from the run's own files, and what those lack from its surface files. */
  private async stepBoxes(run: RunMetadata, t: Date, vars: readonly VariableName[], places: readonly { lat: number; lon: number }[]): Promise<StepBoxes> {
    const from = (model: string) => (closeTogether(places) ? { ranges: coveringRanges(model, placesBox(places), 0.03) } : { places });
    return Promise.all(this.filesFor(run, [t], vars).map((f) => readStep(f.run, t, f.vars, from(f.run.model))));
  }

  private async fileBox(run: RunMetadata, t: Date, places: readonly { lat: number; lon: number }[], vars: VariableName[]): Promise<StepBoxes | null> {
    if (!places.length) return null;
    const where = closeTogether(places) ? placesBox(places).join(',') : places.map((p) => placeKey(p.lat, p.lon)).join(';');
    const key = `${run.model}|${run.referenceTime.toISOString()}|${t.toISOString()}|${where}|${vars.join(',')}`;
    const hit = this.boxes.get(key);
    if (hit) return hit;
    const boxes = await this.stepBoxes(run, t, vars, places);
    this.boxes.put(key, boxes);
    return boxes;
  }

  /**
   * The pin's next hours from the map files, for a model whose whole reach is
   * days (GDPS, GFS): only the steps up to `hours` from now. The caller asks
   * the point service for the rest when it answers again. Infinity: the
   * whole run, for a model that ends in two days (HRDPS).
   */
  nearSeries(run: RunMetadata, lat: number, lon: number, hours: number, extra: readonly VariableName[], onPartial?: (s: PointSeries) => void): Promise<PointSeries> {
    this.pinPlace = placeKey(lat, lon);
    const now = clockNow();
    const times = !Number.isFinite(hours) ? run.validTimes : run.validTimes.filter((t) => t.getTime() > now - 3 * 3_600_000 && t.getTime() <= now + hours * 3_600_000);
    if (!times.length) return Promise.reject(new Error('no steps near now in the map files'));
    const vars = [...new Set([...PIN_VARIABLES, ...extra])];
    const key = `near|${run.model}|${run.referenceTime.toISOString()}|${lat.toFixed(4)}|${lon.toFixed(4)}|${times[0]!.toISOString()}|${times.length}|${vars.join(',')}`;
    const hit = this.pins.get(key);
    if (hit) return Promise.resolve(hit);
    return this.once(key, async () => {
      const s = await stopwatch.wait('Pin forecast: from the map files', this.fileSeries(run, lat, lon, onPartial, vars, times));
      this.pins.put(key, s);
      return s;
    });
  }

  /** The pin's hours from the map files; one file per hour, reported as they arrive, only where nothing better is to be had. */
  private async fileSeries(run: RunMetadata, lat: number, lon: number, onPartial: ((s: PointSeries) => void) | undefined, vars: readonly VariableName[], times: readonly Date[] = run.validTimes): Promise<PointSeries> {
    const values = Object.fromEntries(vars.map((v) => [v, new Array<number>(times.length).fill(NaN)])) as PointSeries['values'];
    const series: PointSeries = {
      label: { source: 'openmeteo-maps', model: run.model, run: run.referenceTime, gridKm: MODELS[run.model]?.gridKm ?? NaN, licence: 'CC BY 4.0', attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)', fetchedAt: new Date(), offline: true },
      lat, lon, times: [...times], stepHours: 1, values,
    };
    const snapshot = (): PointSeries => ({ ...series, values: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, [...v]])) });
    // All hours at once, from the files that keep them together: some hundred downloads, not some two thousand.
    const whole = await Promise.all(this.filesFor(run, times, vars).map(async (f) => {
      const { read, fromParts } = inFile(f.run, f.vars), got = await readHoursAt(f.run, times, read, lat, lon);
      if (!got) return null;
      const own = Object.fromEntries(Object.entries(got).map(([v, x]) => [v, Float32Array.from(x)]));
      addWinds(own, fromParts);
      return own;
    }));
    if (whole.every((x) => x !== null)) {
      for (const own of whole) for (const v of vars) if (own[v]) values[v] = [...own[v]];
      return snapshot();
    }
    // Else hour by hour, the nearest to now first, so the readout fills in early.
    const now = Date.now();
    const order = times.map((t, i) => ({ i, d: Math.abs(t.getTime() - now) })).sort((a, b) => a.d - b.d).map((x) => x.i);
    let next = 0;
    let lastReport = 0;
    const worker = async () => {
      while (next < order.length) {
        const i = order[next++]!;
        // Minutes of downloads: none of them for a place the pin has left, and none while the app is off the screen.
        await shown();
        if (this.pinPlace !== placeKey(lat, lon)) throw new Error('the pin has moved on');
        const boxes = await this.stepBoxes(run, times[i]!, vars, [{ lat, lon }]);
        for (const v of vars) values[v]![i] = sampleStep(boxes, v, lat, lon);
        // A fresh copy each time: readers may cache by object.
        if (onPartial && Date.now() - lastReport > 500) { lastReport = Date.now(); onPartial(snapshot()); }
      }
    };
    await Promise.all([worker(), worker()]);
    return snapshot();
  }
}

/** The lattice spacing floor: the model's own grid (2.5 km ≈ 0.0225°). */
export const MODEL_SPACING_DEG: Record<string, number> = { cmc_gem_hrdps: 0.0225 };
