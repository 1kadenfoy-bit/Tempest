// The sea at the pin, hour by hour: from the wave models where they reach,
// and worked out from the wind on lakes and inlets where they do not. Handed
// on as soon as the hours round now are in, then as the rest come.
import { fetchWaveGrid, fetchWaveNumber, LAYERS, type SeaRun } from '../../adapters/eccc-geomet/waves';
import type { RunMetadata } from '../../adapters/openmeteo-maps/run-metadata';
import { fetchPlacesWind } from '../../adapters/openmeteo-maps/surface-field';
import { fetchWavePoint, nearestWaves } from '../../adapters/openmeteo-maps/waves';
import { latOf, lonOf } from '../../core/geo/mercator';
import { greatLakes, lakePlace, modelShare, type Lakes } from '../../core/waves/field';
import { along, HOURS_BACK, joined, madeByWind, nearestWet, openWater, type Wind } from '../../core/waves/growth';
import { BEACHES, blendSeas, seaOf, type Sea, type SeaHour } from '../../core/waves/sea';
import { setWaveState, type WaveState } from '../../core/waves/state';
import { fewAtATime } from '../tide/kept';
import { waterAtPlace } from '../tide/water-shape';
import { lakesRound } from './lakes';
import { coastalRun, covers, filesRun, H, windStep } from './sources';

/** Requests under way at once, for each source. */
const AT_ONCE = 6;
/** Hours round now that come first. */
const NEAR_BACK = 3 * H, NEAR_ON = 12 * H;
/** The coastal model's water is looked for this near (km), the global one's this near. */
const COASTAL_KM = 11, GLOBAL_KM = 22;
/** Places down a lake on the card, and the shortest lake that has them (km). */
const PLACES = 5, LONG_LAKE = 6;
/** The surf beaches count for a pin this near (km). */
const SURF_KM = 40;

export const nearBeaches = (lat: number, lon: number): boolean => BEACHES.some((b) => Math.hypot(b.lat - lat, (b.lon - lon) * Math.cos((lat * Math.PI) / 180)) * 111.2 < SURF_KM);

export interface PinJob { lat: number; lon: number; times: readonly number[]; runs: readonly RunMetadata[]; current: () => boolean; changed: () => void }

/** The coastal model's square nearest to a place, and how far (km). */
async function coastalPlace(run: SeaRun, lat: number, lon: number): Promise<{ lat: number; lon: number; km: number } | null> {
  const up = COASTAL_KM / 111.2, side = up / Math.cos((lat * Math.PI) / 180), g = await fetchWaveGrid('coastal', 'all', [lon - side, lat - up, lon + side, lat + up], 9, 9, run.from);
  let best: { lat: number; lon: number; km: number } | null = null;
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    if (!Number.isFinite(g.h[j * g.nx + i]!)) continue;
    const x = g.bbox[0] + ((i + 0.5) / g.nx) * (g.bbox[2] - g.bbox[0]), y = g.bbox[1] + ((j + 0.5) / g.ny) * (g.bbox[3] - g.bbox[1]), km = Math.hypot(y - lat, (x - lon) * Math.cos((lat * Math.PI) / 180)) * 111.2;
    if (km < (best?.km ?? Infinity)) best = { lat: y, lon: x, km };
  }
  return best;
}

async function coastalHour(p: { lat: number; lon: number }, time: number): Promise<Sea | null> {
  const n = LAYERS.coastal, ask = (l: string) => fetchWaveNumber(l, p.lat, p.lon, new Date(time)), three = async (x: { h: string; t: string; from: string }) => { const [h, t, from] = await Promise.all([ask(x.h), ask(x.t), ask(x.from)]); return { h: h!, t: t!, from: from! }; };
  const [all, swell, wind] = await Promise.all([three(n.all), three(n.swell), three(n.wind)]);
  // A second swell is what is left of the energy; its way and its period are read only when it matters.
  const left = Math.sqrt(Math.max(0, all.h ** 2 - (swell.h || 0) ** 2 - (wind.h || 0) ** 2));
  return seaOf({ ...all, swell, wind, ...(left > 0.3 && left > 0.25 * all.h ? { second: { ...(await three(n.second)), h: left } } : {}) });
}

export async function loadPin({ lat, lon, times, runs, current, changed }: PinJob): Promise<void> {
  const water = await waterAtPlace(lat, lon);
  if (!current()) return;
  const none: Partial<WaveState> = { hours: [], places: [], open: null, winds: new Map(), surf: false, coastal: null, global: null, wind: null, coastalTo: null, problem: null };
  if (water === 'land' || water === 'river') { setWaveState({ ...none, water }); changed(); return; }
  const fresh = water === 'lake' && !greatLakes(lon, lat);
  if (fresh) { setWaveState({ water: 'lake' }); changed(); }

  // ---- from the models
  const byCoast = new Map<number, Sea>(), byGlobe = new Map<number, Sea>();
  let coastShare = 0, globeShare = 0, failed: string | null = null, coastal: SeaRun | null = null, files: RunMetadata | null = null;
  let findGlobe: Promise<void> = Promise.resolve(), nearCoast: { lat: number; lon: number } | null = null, nearGlobe: { lat: number; lon: number } | null = null;
  if (!fresh) {
    [coastal, files] = await Promise.all([coastalRun(), filesRun()]);
    const inCoastal = coastal && lon > -152 && lon < -41 && lat > 28 && lat < 70;
    // On the open sea off Canada the coastal model speaks at once; only elsewhere is the global one waited for.
    findGlobe = files ? nearestWaves(files, files.validTimes[Math.floor(files.validTimes.length / 4)]!, lat, lon, GLOBAL_KM).catch(() => null).then((b) => { if (b) { nearGlobe = b; globeShare = modelShare(b.km, 8); } }) : Promise.resolve();
    const a = inCoastal ? await coastalPlace(coastal!, lat, lon).catch(() => { failed = 'The coastal wave forecast did not answer'; return null; }) : null;
    if (!coastal && !files) failed = 'The wave forecasts did not answer';
    if (a) { nearCoast = a; coastShare = modelShare(a.km, 2.5); }
    if (coastShare < 1) await findGlobe;
  }
  if (!current()) return;
  // Salt water with no word from any wave model may be the open sea: the wind here says too little about it.
  if (failed && !nearCoast && !nearGlobe) { setWaveState({ ...none, water: 'sea', problem: failed }); changed(); return; }

  // ---- from the wind
  // A pin the coastal model just misses lies in an inlet for the global one too, whatever its larger squares say.
  if (nearCoast && coastShare < 1) globeShare = Math.min(globeShare, coastShare);
  const wants = fresh || (nearCoast ? coastShare : nearGlobe ? globeShare : 0) < 1;
  const round: Lakes | null = wants ? await lakesRound([lon - 0.02, lat - 0.02, lon + 0.02, lat + 0.02]) : null;
  if (!current()) return;
  let open: Float32Array | null = null;
  const spots: { name: string; lat: number; lon: number; open: Float32Array; hours: SeaHour[] }[] = [];
  if (round) {
    const g = round.water, [x, y] = lakePlace(round, lon, lat), at = nearestWet(g, x, y, 6);
    if (at) open = openWater(g, at[0] + 0.5, at[1] + 0.5);
    const own = fresh ? joined(g, x, y) : null, down = own ? along(g, own.data, PLACES) : [];
    const place = (p: { x: number; y: number }) => ({ lon: lonOf(round.merc[0] + (p.x / g.width) * (round.merc[2] - round.merc[0])), lat: latOf(round.merc[1] + (p.y / g.height) * (round.merc[3] - round.merc[1])) });
    if (down.length === PLACES && Math.hypot(down[4]!.x - down[0]!.x, down[4]!.y - down[0]!.y) * g.km > LONG_LAKE) {
      const upright = Math.abs(down[4]!.y - down[0]!.y) > Math.abs(down[4]!.x - down[0]!.x), names = upright ? ['North end', 'North', 'Middle', 'South', 'South end'] : ['West end', 'West', 'Middle', 'East', 'East end'];
      down.forEach((p, i) => spots.push({ name: names[i]!, ...place(p), open: openWater(g, p.x, p.y), hours: [] }));
    }
  }
  const inlet = !fresh && wants && (nearCoast ? coastShare : globeShare) < 0.5;
  const winds = new Map<number, Wind[]>(), surf = !fresh && nearBeaches(lat, lon), here = [{ lat, lon }, ...spots];

  const windsBack = (t: number, k: number) => Array.from({ length: HOURS_BACK }, (_, q) => winds.get(t - q * H)?.[k] ?? null);
  let told = false;
  function tell(done: boolean) {
    if (!current()) return;
    const hours: SeaHour[] = [];
    for (const time of times) {
      const made = open && winds.has(time) ? madeByWind(windsBack(time, 0), open) : null, c = byCoast.get(time), g = byGlobe.get(time);
      const sea = c ? blendSeas(c, made, coastShare) : g ? blendSeas(g, made, globeShare) : coastShare === 0 && globeShare === 0 ? made : null;
      if (sea) hours.push({ ...sea, time });
    }
    // An hour round now, or nothing yet: the card says it is loading rather than showing a stray one.
    if (!hours.length && !done) return;
    told = true;
    const w = runs[0];
    setWaveState({
      ...none, water: fresh ? 'lake' : inlet ? 'inlet' : 'sea', hours, open: open && (fresh || inlet) ? open : null,
      places: spots.map((s, k) => ({ name: s.name, hours: times.flatMap((time) => { const sea = winds.has(time) ? madeByWind(windsBack(time, k + 1), s.open) : null; return sea ? [{ ...sea, time }] : []; }) })).filter((s) => s.hours.length),
      winds: new Map([...winds].map(([t, l]) => [t, l[0]!])),
      surf,
      coastal: byCoast.size ? coastal!.run : null, coastalTo: byCoast.size ? Math.max(...byCoast.keys()) : null, global: byGlobe.size ? files!.referenceTime : null,
      wind: winds.size && w ? { run: w.referenceTime, model: w.model } : null,
      problem: hours.length ? null : failed ?? (wants && !runs.length ? 'Waiting for the wind forecast' : 'No wave forecast here'),
    });
    changed();
  }

  const now = Date.now(), isNear = (t: number) => t > now - NEAR_BACK && t < now + NEAR_ON;
  const list = (want: (t: number) => boolean) => times.filter(want);
  const loadCoast = async (ts: number[]) => {
    if (!nearCoast || !coastal) return;
    const p = nearCoast, run = coastal;
    await fewAtATime(ts.filter((t) => covers(run, t)), 2, async (t) => { if (!current()) return; const s = await coastalHour(p, t).catch(() => null); if (s) byCoast.set(t, s); });
  };
  const loadGlobe = async (ts: number[]) => {
    await findGlobe;
    if (!nearGlobe || !files) return;
    const have = new Set(files.validTimes.map((v) => v.getTime())), got = await fetchWavePoint(files, ts.filter((t) => have.has(t)).map((t) => new Date(t)), nearGlobe.lat, nearGlobe.lon).catch(() => []);
    for (const { time, ...sea } of got) byGlobe.set(time, sea);
  };
  const loadWind = async (from: number, to: number) => {
    if ((!wants && !surf) || !runs.length) return;
    const hours: number[] = [];
    for (let t = from; t <= to; t += H) if (!winds.has(t)) hours.push(t);
    // Several hours read from one step of a coarse model: asked for once.
    const steps = new Map<string, { run: RunMetadata; time: Date; hours: number[] }>();
    // Every third hour stands for its neighbours, as on the map: the two say the same, and it comes three times sooner.
    const read = (t: number) => Math.round(t / (3 * H)) * 3 * H;
    for (const t of hours) { const s = windStep(runs, read(t)) ?? windStep(runs, t); if (!s) continue; const k = `${s.run.model}|${s.time.getTime()}`, had = steps.get(k); if (had) had.hours.push(t); else steps.set(k, { ...s, hours: [t] }); }
    await fewAtATime([...steps.values()], AT_ONCE, async (s) => { if (!current()) return; const got = await fetchPlacesWind(s.run, s.time, here).catch(() => null); if (got && Number.isFinite(got[0]!.u)) for (const t of s.hours) winds.set(t, got); });
  };
  const near = list(isNear), first = near[0] ?? now, last = near.at(-1) ?? now;
  // The global model and the wind answer first; the coastal one, finer, takes its place as it comes.
  const coast = loadCoast(near);
  await Promise.all([nearCoast ? null : loadGlobe(near), wants && loadWind(first - (HOURS_BACK - 1) * H, last)]);
  if (nearCoast) await coast;
  if (!current()) return;
  tell(false);
  await Promise.all([loadGlobe(list((t) => !isNear(t))).then(() => tell(false)), loadCoast(list((t) => !isNear(t) && t < now + 60 * H)).then(() => { if (told) tell(false); }), nearCoast ? loadGlobe(near) : null, loadWind(times[0]! - (HOURS_BACK - 1) * H, surf && !wants ? now + 72 * H : times.at(-1)!).then(() => tell(false))]);
  tell(true);
}
